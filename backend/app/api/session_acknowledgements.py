"""Atomic reviewed completion, permanent signatures and exactly-once package credits."""

import hashlib
import json
from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import Field, StrictStr, model_validator
from sqlalchemy import false, func, select, text
from sqlalchemy.orm import aliased

from app.alerts import ATTENDANCE, stage
from app.api import session_outcomes, session_signoffs
from app.api.admin_supervision import supervised, supervised_recovery
from app.api.notice_delivery import copy_for, slot_text
from app.api.renewal_policy import renewal_alternative
from app.api.request_cancellation import DECISION_LOCK
from app.api.schemas import Contract
from app.api.transaction_locks import transaction_lock
from app.api.validation import valid_text
from app.auth.errors import AuthError
from app.authorization import conflict, unavailable
from app.count import quantity
from app.email_events import session_completed
from app.models.api import SessionAcknowledgementReceipt
from app.models.communications import Message, SessionEvent
from app.models.people import Client, StaffUser, Trainer
from app.models.session_signoffs import SessionSignoff
from app.models.training import Acknowledgement, CreditDebit, ExerciseResult, PackagePurchase
from app.persistence import acknowledge, signature_evidence


class SaveAcknowledgement(Contract):
    expected: StrictStr = Field(pattern=r"^[0-9a-f]{64}$")
    method: Literal["signature", "late_no_show"]
    signerName: StrictStr | None = Field(default=None, max_length=200)
    signature: list | None = None
    trainerSignature: list | None = None
    note: StrictStr = Field(default="", max_length=10000)

    @model_validator(mode="after")
    def evidence(self):
        if not valid_text(self.note, 10000, multiline=True):
            raise ValueError("Enter a valid acknowledgement note")
        self.note = self.note.strip()
        if self.trainerSignature is not None:
            signature_evidence(self.trainerSignature)
        if self.method == "signature":
            if not valid_text(self.signerName, 200, required=True):
                raise ValueError("Enter the signer name")
            self.signerName = self.signerName.strip()
            signature_evidence(self.signature)
        elif self.signerName is not None or self.signature is not None:
            raise ValueError("No-show acknowledgement cannot contain a client signature")
        return self


class AcknowledgementReview(Contract):
    sessionId: UUID
    version: int
    expected: str
    previousMethod: Literal["signature", "late_no_show"] | None
    used: int
    total: int
    signoffs: list[session_signoffs.SignoffRead] = Field(default_factory=list)


class AcknowledgementSaved(Contract):
    sessionId: UUID
    version: int
    acknowledgementId: UUID
    method: Literal["signature", "late_no_show"]
    sequence: int
    used: int
    savedAt: datetime


def inspect(session, principal, identity, *, signing=False):
    """Lock current scope and bind completion to the reviewed plan, results and credit balance."""
    outcome, booking, _, results = session_outcomes.inspect(session, principal, identity)
    if booking.trainer_id is None:
        raise AuthError(
            "trainer_required", "Assign a trainer before signing off this session.", 409
        )
    previous_row = (
        select(Acknowledgement.id)
        .where(Acknowledgement.session_id == identity)
        .order_by(Acknowledgement.sequence.desc())
        .limit(1)
        .scalar_subquery()
    )
    count = (
        select(func.count())
        .select_from(CreditDebit)
        .where(CreditDebit.purchase_id == booking.purchase_id)
        .scalar_subquery()
    )
    now, previous_id, previous_method, used, total, trainer_name = session.execute(
        select(
            text("clock_timestamp() AT TIME ZONE 'Asia/Singapore'"),
            Acknowledgement.id,
            Acknowledgement.method,
            count,
            PackagePurchase.total_sessions,
            Trainer.name,
        )
        .select_from(PackagePurchase)
        .join(Trainer, Trainer.id == booking.trainer_id)
        .outerjoin(Acknowledgement, Acknowledgement.id == previous_row.correlate(None))
        .where(PackagePurchase.id == booking.purchase_id)
    ).one()
    today = now.date()
    if (
        booking.schedule_state == "open"
        or booking.starts_at is None
        or (booking.training_date, booking.starts_at) > (today, now.time())
        or booking.status == "cancelled"
        or (previous_method == "signature" and not signing)
    ):
        raise conflict()
    if previous_id is None and used >= total:
        raise conflict()
    # A profile correction retires an open review without changing saved sign-off evidence.
    expected = hashlib.sha256(
        json.dumps(
            [
                outcome.expected,
                trainer_name,
                str(today),
                str(previous_id) if previous_id else None,
                used,
            ]
        ).encode()
    ).hexdigest()
    signatures = session_signoffs.current(session, booking, outcome.expected)
    return (
        AcknowledgementReview(
            sessionId=identity,
            version=booking.version,
            expected=expected,
            previousMethod=previous_method,
            used=used,
            total=total,
            signoffs=[session_signoffs.project(row) for row in signatures.values()],
        ),
        booking,
        outcome,
        results,
        signatures,
    )


def review(session, principal, identity, *, signing=False):
    return inspect(session, principal, identity, signing=signing)[0]


def receipt(session, principal, key):
    transaction_lock(session, DECISION_LOCK)
    return session.scalar(
        select(SessionAcknowledgementReceipt).where(
            SessionAcknowledgementReceipt.actor_id == principal.user_id,
            SessionAcknowledgementReceipt.request_key == key,
        )
    )


@supervised_recovery("session.acknowledge")
def reconcile(session, principal, key):
    found = receipt(session, principal, key)
    if found is None:
        raise unavailable()
    return AcknowledgementSaved.model_validate(found.result)


def renewal_due(booking, used, total):
    """Only check alternatives at the first low-credit threshold."""
    if used < 1 or total - used != min(2, total - 1):
        return false()
    already_sent = select(Message.id).where(
        Message.kind == "renewal", Message.purchase_id == booking.purchase_id
    )
    alternative = (
        select(PackagePurchase.id)
        .where(
            PackagePurchase.client_id == booking.client_id,
            PackagePurchase.id != booking.purchase_id,
            renewal_alternative(),
        )
        .correlate(None)
    )
    return ~already_sent.exists() & ~alternative.exists()


def notify_attendance(session, principal, booking, method, correction, used, total):
    """Batch independent notices while the client and purchase are locked."""
    event = "session_completed"
    if correction:
        event = "session_corrected"
    elif method == "late_no_show":
        event = "session_no_show"
    owners = select(func.array_agg(StaffUser.id)).where(
        (
            (StaffUser.role == "owner")
            | ((StaffUser.role == "admin") & (StaffUser.id == principal.user_id))
        ),
        StaffUser.status == "active",
    )
    # A substitute can run the session. Renewal still belongs to the package Trainer.
    assigned = aliased(Trainer)
    due = false() if correction else renewal_due(booking, used, total)
    client, trainer, package_trainer, end_date, owner_ids, renew = session.execute(
        select(
            Client.name, Trainer, assigned, PackagePurchase.end_date, owners.scalar_subquery(), due
        )
        .select_from(PackagePurchase)
        .join(Client, Client.id == PackagePurchase.client_id)
        .join(Trainer, Trainer.id == booking.trainer_id)
        .join(assigned, assigned.id == PackagePurchase.trainer_id)
        .where(PackagePurchase.id == booking.purchase_id)
    ).one()
    slot = slot_text(booking)
    lines = [slot, f"Trainer · {trainer.name}", f"Session · {booking.session_number}"]
    if correction:
        lines.append("Late / No-show changed to Completed.")
    common = dict(
        client_id=booking.client_id,
        purchase_id=booking.purchase_id,
        actor_id=principal.user_id,
        actor_name=principal.name,
    )
    attendance = Message(
        kind=event,
        title=f"{ATTENDANCE[event][0]} · {client}",
        body="\n".join(lines),
        session_id=booking.id,
        trainer_id=trainer.id,
        **common,
    )
    notices = [(attendance, trainer.user_id)]
    if renew:
        remaining = total - used
        reminder = Message(
            kind="renewal",
            title=f"Renewal follow-up · {client}",
            body=f"{used} / {quantity(total, 'session')} used\n"
            f"{quantity(remaining, 'session')} remaining\n"
            f"Expiry · {end_date:%d/%m/%Y}\nTrainer · {package_trainer.name}",
            trainer_id=package_trainer.id,
            **common,
        )
        notices.append((reminder, package_trainer.user_id))
    for notice, _ in notices:
        session.add(notice)
        stage(session, notice, notice.kind)
    session.flush()
    for notice, trainer_user in notices:
        recipients = set(owner_ids or ())
        if trainer_user:
            recipients.add(trainer_user)
        if notice is attendance and package_trainer.status == "active" and package_trainer.user_id:
            recipients.add(package_trainer.user_id)
        for user_id in recipients:
            session.add(copy_for(notice, user_id))


@supervised(
    "sessionAcknowledgement",
    "session.acknowledge",
    SaveAcknowledgement,
    receipt=receipt,
    target="identity",
)
def save(session, principal, identity, key, body):
    """A receipt failure rolls back signature, measurements, credit, notice and completion."""
    found = receipt(session, principal, key)
    intent = body.model_dump(mode="json")
    if body.trainerSignature is None:
        intent.pop("trainerSignature")
    digest = hashlib.sha256(
        json.dumps({"session": str(identity), **intent}, sort_keys=True).encode()
    ).hexdigest()
    if found:
        if found.request_sha256 != digest:
            raise AuthError("idempotency_conflict", "This key belongs to another completion.", 409)
        return AcknowledgementSaved.model_validate(found.result)
    inspected = inspect(session, principal, identity)
    viewed, booking, outcome, results, signatures = inspected
    if viewed.expected != body.expected:
        raise conflict()
    if body.method == "late_no_show" and (viewed.previousMethod or "client" in signatures):
        raise conflict()
    if viewed.previousMethod == "late_no_show":
        # Completion advanced the content versions. Keep the original trainer evidence
        # and write only the correcting client signature under this same transaction.
        if body.trainerSignature is not None:
            raise conflict()
        original = session.scalar(
            select(SessionSignoff)
            .join(Acknowledgement, Acknowledgement.session_id == SessionSignoff.session_id)
            .where(
                SessionSignoff.session_id == identity,
                SessionSignoff.trainer_id == booking.trainer_id,
                SessionSignoff.kind == "trainer",
                Acknowledgement.method == "late_no_show",
                SessionSignoff.created_at <= Acknowledgement.created_at,
            )
            .order_by(SessionSignoff.created_at.desc(), SessionSignoff.id.desc())
            .limit(1)
        )
        if original is None:
            raise AuthError("signatures_required", "Original trainer signature unavailable.", 409)
        session_signoffs.project(original)
        session_signoffs.save(
            session,
            principal,
            identity,
            key,
            session_signoffs.SaveSignoff(
                expected=body.expected,
                kind="client",
                signerName=body.signerName,
                signature=body.signature,
            ),
            inspected=inspected,
        )
        signatures = session_signoffs.current(session, booking, outcome.expected)
        signatures["trainer"] = original
    elif body.trainerSignature is not None:
        if body.method == "signature" and "client" not in signatures:
            raise AuthError("signatures_required", "Save the client signature first.", 409)
        session_signoffs.save(
            session,
            principal,
            identity,
            key,
            session_signoffs.SaveSignoff(
                expected=body.expected,
                kind="trainer",
                signerName=principal.name,
                signature=body.trainerSignature,
            ),
            inspected=inspected,
        )
        signatures = session_signoffs.current(session, booking, outcome.expected)
    if "trainer" not in signatures or (body.method == "signature" and "client" not in signatures):
        raise AuthError(
            "signatures_required", "Save the required session signatures before completion.", 409
        )
    if body.method == "signature":
        client_signature = signatures["client"]
        _, digest_signature = signature_evidence(body.signature)
        if (
            client_signature.signer_name != body.signerName
            or client_signature.signature_sha256 != digest_signature
        ):
            raise conflict()
    # Draft rows already suppress prescription fallback after any explicitly saved outcome.
    if body.method == "signature" and not results:
        for row in outcome.draftRows:
            if row.loadKg is not None and row.reps is not None and row.sets is not None:
                session.add(
                    ExerciseResult(
                        session_id=identity,
                        plan_item_id=row.planItemId,
                        name=row.name,
                        load_kg=row.loadKg,
                        reps=row.reps,
                        sets=row.sets,
                    )
                )
    evidence = acknowledge(
        session,
        identity,
        booking.version,
        principal.user_id,
        method=body.method,
        signer_name=body.signerName,
        strokes=body.signature,
        note=body.note,
    )
    used = viewed.used + (0 if viewed.previousMethod else 1)
    session_completed(
        session,
        booking,
        key,
        used,
        correction=viewed.previousMethod == "late_no_show",
        method=body.method,
    )
    notify_attendance(
        session,
        principal,
        booking,
        body.method,
        viewed.previousMethod == "late_no_show",
        used,
        viewed.total,
    )
    session.add(
        SessionEvent(
            session_id=identity,
            session_version=viewed.version,
            kind="session_acknowledgement",
            note="Session acknowledgement saved.",
            actor_id=principal.user_id,
            actor_name=principal.name,
        )
    )
    result = AcknowledgementSaved(
        sessionId=identity,
        version=booking.version,
        acknowledgementId=evidence.id,
        method=evidence.method,
        sequence=evidence.sequence,
        used=used,
        savedAt=evidence.created_at,
    )
    session.add(
        SessionAcknowledgementReceipt(
            request_key=key,
            request_sha256=digest,
            session_id=identity,
            previous=viewed.model_dump(mode="json"),
            result=result.model_dump(mode="json"),
            actor_id=principal.user_id,
            actor_name=principal.name,
        )
    )
    return result
