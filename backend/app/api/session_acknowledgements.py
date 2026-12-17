"""Atomic reviewed completion, permanent signatures and exactly-once package credits."""

import hashlib
import json
from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import Field, StrictStr, model_validator
from sqlalchemy import func, select, text

from app.api import session_outcomes, session_signoffs
from app.api.admin_supervision import supervised, supervised_recovery
from app.api.renewal_policy import renewal_alternative
from app.api.request_cancellation import DECISION_LOCK
from app.api.schemas import Contract
from app.api.transaction_locks import transaction_lock
from app.auth.errors import AuthError
from app.authorization import conflict, unavailable
from app.email_events import session_completed
from app.models.api import SessionAcknowledgementReceipt
from app.models.communications import Message, MessageReceipt, SessionEvent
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
        self.note = self.note.strip()
        if self.trainerSignature is not None:
            signature_evidence(self.trainerSignature)
        if self.method == "signature":
            if not self.signerName or not self.signerName.strip():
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
    now, previous_id, previous_method, used, total = session.execute(
        select(
            text("clock_timestamp() AT TIME ZONE 'Asia/Singapore'"),
            Acknowledgement.id,
            Acknowledgement.method,
            count,
            PackagePurchase.total_sessions,
        )
        .select_from(PackagePurchase)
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
    expected = hashlib.sha256(
        json.dumps(
            [
                outcome.expected,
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


def notify_renewal(session, principal, booking, used):
    """Follow up once at two remaining, or the first debit for smaller packages."""
    purchase = session.get(PackagePurchase, booking.purchase_id)
    remaining = purchase.total_sessions - used
    if used < 1 or remaining != min(2, purchase.total_sessions - 1):
        return
    if session.scalar(
        select(Message.id)
        .where(Message.kind == "renewal", Message.purchase_id == purchase.id)
        .limit(1)
    ):
        return
    if session.scalar(
        select(PackagePurchase.id)
        .where(
            PackagePurchase.client_id == purchase.client_id,
            PackagePurchase.id != purchase.id,
            renewal_alternative(),
        )
        .limit(1)
    ):
        return
    client = session.get(Client, booking.client_id)
    trainer = session.get(Trainer, purchase.trainer_id)
    notice = Message(
        kind="renewal",
        title=f"Renewal follow-up · {client.name}",
        body=f"{used} / {purchase.total_sessions} sessions used\n"
        f"{remaining} session{'s' if remaining != 1 else ''} remaining\n"
        f"Expiry · {purchase.end_date:%d/%m/%Y}\nTrainer · {trainer.name}",
        client_id=client.id,
        purchase_id=purchase.id,
        trainer_id=trainer.id,
        actor_id=principal.user_id,
        actor_name=principal.name,
    )
    session.add(notice)
    session.flush()
    owners = set(
        session.scalars(
            select(StaffUser.id).where(StaffUser.role == "owner", StaffUser.status == "active")
        )
    )
    if trainer.user_id:
        owners.add(trainer.user_id)
    for user_id in owners:
        session.add(MessageReceipt(message_id=notice.id, user_id=user_id))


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
    if not viewed.previousMethod:
        notify_renewal(session, principal, booking, used)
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
