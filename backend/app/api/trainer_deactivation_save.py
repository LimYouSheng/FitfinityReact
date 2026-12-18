"""Atomic replacement batch, access revocation and immutable command recovery."""

import hashlib
import json
from typing import Literal
from uuid import UUID

from sqlalchemy import Uuid, select

from app.alerts import stage
from app.api.admin_supervision import supervised, supervised_recovery
from app.api.locked_updates import apply_locked
from app.api.schemas import Contract
from app.api.session_mutation_journal import journal, remember_locked
from app.api.trainer_deactivation import TrainerDeactivationSelection, inspect
from app.api.transaction_locks import transaction_lock
from app.auth.errors import AuthError
from app.authorization import conflict, unavailable
from app.email_delivery import enqueue
from app.models.api import TrainerDeactivationReceipt
from app.models.communications import Message, MessageReceipt, SessionEvent
from app.models.people import LifecycleEvent, StaffUser
from app.models.training import TrainingSession


class TrainerDeactivationState(Contract):
    id: UUID
    version: int
    status: Literal["inactive"] = "inactive"


def receipt(session, principal, key):
    transaction_lock(session, 714602050)
    return session.scalar(
        select(TrainerDeactivationReceipt).where(
            TrainerDeactivationReceipt.actor_id == principal.user_id,
            TrainerDeactivationReceipt.request_key == key,
        )
    )


@supervised_recovery("trainer.deactivate")
def reconcile(session, principal, key):
    principal.operations()
    saved = receipt(session, principal, key)
    if saved is None:
        raise unavailable()
    return TrainerDeactivationState.model_validate(saved.result)


@supervised(
    "trainerLifecycle",
    "trainer.deactivate",
    TrainerDeactivationSelection,
    receipt=receipt,
    target="identity",
)
@journal("trainer.deactivate")
def save(session, principal, identity, key, body):
    principal.operations()
    saved = receipt(session, principal, key)
    digest = hashlib.sha256(
        json.dumps({"id": str(identity), **body.model_dump(mode="json")}, sort_keys=True).encode()
    ).hexdigest()
    if saved:
        if saved.request_sha256 != digest:
            raise AuthError("idempotency_conflict", "Review the original deactivation.", 409)
        return TrainerDeactivationState.model_validate(saved.result)
    viewed, trainer, user, bookings, trainers = inspect(
        session, principal, identity, body.replacements, write=True
    )
    if body.expected != viewed.expected or set(body.replacements) != {b.id for b in bookings}:
        raise conflict()
    for row in viewed.sessions:
        selected = next((t for t in row.choices if t.id == body.replacements[row.id]), None)
        if selected is None or selected.error:
            raise conflict()
    assigned = {trainers[tid].user_id for tid in body.replacements.values()}
    recipients = session.execute(
        select(StaffUser.id, StaffUser.role).where(
            StaffUser.status == "active",
            (StaffUser.role == "owner") | StaffUser.id.in_(assigned),
        )
    ).all()
    owners = {uid for uid, role in recipients if role == "owner"}
    active = {uid for uid, _ in recipients if uid in assigned}
    reviewed = {row.id: row for row in viewed.sessions}
    messages = []
    for booking in bookings:
        replacement_id = body.replacements[booking.id]
        session.add(
            SessionEvent(
                session_id=booking.id,
                session_version=booking.version,
                kind="trainer_deactivation",
                note="Reassigned before Trainer deactivation.",
                old_trainer_id=trainer.id,
                new_trainer_id=replacement_id,
                actor_id=principal.user_id,
                actor_name=principal.name,
            )
        )
        replacement_user = trainers[replacement_id].user_id
        if replacement_user in active:
            row = reviewed[booking.id]
            when = (
                "Open session"
                if row.scheduleState == "open"
                else (f"{row.date} · {row.startsAt}–{row.endsAt}")
            )
            messages.append(
                notice_for(
                    principal,
                    {replacement_user},
                    kind="assignment",
                    title="Session reassigned to you",
                    body=f"{row.clientName} · {when}",
                    trainer_id=replacement_id,
                    client_id=booking.client_id,
                    session_id=booking.id,
                )
            )
    apply_locked(
        session,
        TrainingSession,
        {booking: body.replacements[booking.id] for booking in bookings},
        TrainingSession.trainer_id,
        Uuid(),
    )
    remember_locked(session, [trainer, user] if user else [trainer])
    trainer.status, trainer.version = "inactive", trainer.version + 1
    if user:
        user.status, user.version = "inactive", user.version + 1
    # Epoch triggers revoke application sessions in this transaction.
    session.add(
        LifecycleEvent(
            trainer_id=trainer.id,
            status="inactive",
            reason="owner",
            actor_id=principal.user_id,
            actor_name=principal.name,
            note="Remaining sessions reassigned; application access closed.",
        )
    )
    session.flush()
    enqueue(
        session,
        f"trainer.deactivated:{key}",
        "trainer_termination",
        trainer.email,
        {"name": trainer.name},
    )
    result = TrainerDeactivationState(id=trainer.id, version=trainer.version)
    session.add(
        TrainerDeactivationReceipt(
            request_key=key,
            request_sha256=digest,
            trainer_id=trainer.id,
            previous=viewed.model_dump(mode="json"),
            replacements=body.model_dump(mode="json")["replacements"],
            result=result.model_dump(mode="json"),
            actor_id=principal.user_id,
            actor_name=principal.name,
        )
    )
    messages.append(
        notice_for(
            principal,
            owners,
            kind="trainer_status",
            title=f"Trainer deactivated · {trainer.name}",
            body=f"{len(bookings)} upcoming session{'s' if len(bookings) != 1 else ''} "
            f"reassigned.\nDeactivated by {principal.name}",
            trainer_id=trainer.id,
        )
    )
    notify(session, messages)
    return result


def notify(session, messages):
    session.add_all(notice for notice, _ in messages)
    session.flush()
    for notice, recipients in messages:
        if notice.kind == "assignment":
            stage(session, notice, "assigned")
        for recipient in recipients:
            session.add(MessageReceipt(message_id=notice.id, user_id=recipient))


def notice_for(principal, recipients, **values):
    notice = Message(**values, actor_id=principal.user_id, actor_name=principal.name)
    return notice, recipients
