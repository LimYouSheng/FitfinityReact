"""Atomic replacement batch, access revocation and immutable command recovery."""

import hashlib
import json
from typing import Literal
from uuid import UUID

from sqlalchemy import Uuid, select

from app.alerts import stage
from app.api.admin_supervision import supervised, supervised_recovery
from app.api.locked_updates import apply_locked
from app.api.notice_delivery import copy_for
from app.api.schemas import Contract
from app.api.session_mutation_journal import journal, remember_locked
from app.api.trainer_deactivation import TrainerDeactivationSelection, inspect
from app.api.transaction_locks import transaction_lock
from app.auth.errors import AuthError
from app.authorization import conflict, unavailable
from app.email_delivery import enqueue
from app.models.api import TrainerDeactivationReceipt
from app.models.communications import Message, SessionEvent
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
    deferred = sum(value is None for value in body.replacements.values())
    for row in viewed.sessions:
        if body.replacements[row.id] is None:
            continue
        selected = next((t for t in row.choices if t.id == body.replacements[row.id]), None)
        if selected is None or selected.error:
            raise conflict()
    assigned = {trainers[tid].user_id for tid in body.replacements.values() if tid is not None}
    recipients = session.execute(
        select(StaffUser.id, StaffUser.role).where(
            StaffUser.status == "active",
            (StaffUser.role == "owner") | StaffUser.id.in_(assigned),
        )
    ).all()
    owners = {uid for uid, role in recipients if role == "owner"}
    active = {uid for uid, _ in recipients if uid in assigned}
    reviewed = {row.id: row for row in viewed.sessions}
    if principal.role == "admin":
        owners.add(principal.user_id)
    messages = []
    transfers = {}
    for booking in bookings:
        replacement_id = body.replacements[booking.id]
        session.add(
            SessionEvent(
                session_id=booking.id,
                session_version=booking.version,
                kind="trainer_deactivation",
                note="Reassigned before Trainer deactivation."
                if replacement_id
                else "Trainer deactivated. Assignment deferred.",
                old_trainer_id=trainer.id,
                new_trainer_id=replacement_id,
                actor_id=principal.user_id,
                actor_name=principal.name,
            )
        )
        if replacement_id is None:
            continue
        replacement_user = trainers[replacement_id].user_id
        if replacement_user in active:
            transfers.setdefault(replacement_id, []).append(reviewed[booking.id])
    for replacement_id, rows in transfers.items():
        count = len(rows)
        messages.append(
            notice_for(
                principal,
                {trainers[replacement_id].user_id},
                kind="assignment",
                title=f"{count} session{'s' if count != 1 else ''} reassigned to you",
                body=f"Assigned by {principal.name}\nReview your upcoming sessions.",
                trainer_id=replacement_id,
                session_id=rows[0].id if count == 1 else None,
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
            note="Remaining sessions reviewed. Application access closed.",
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
    summary = (
        f"{len(bookings) - deferred} reassigned, {deferred} "
        f"{'needs a trainer' if deferred == 1 else 'need a trainer'}."
        if deferred
        else f"{len(bookings)} upcoming session{'s' if len(bookings) != 1 else ''} reassigned."
    )
    messages.append(
        notice_for(
            principal,
            owners,
            kind="trainer_status",
            title=f"Trainer deactivated · {trainer.name}",
            body=f"{summary}\nDeactivated by {principal.name}",
            trainer_id=trainer.id,
        )
    )
    notify(session, messages)
    return result


def notify(session, messages):
    session.add_all(notice for notice, _ in messages)
    session.flush()
    for notice, recipients in messages:
        stage(
            session, notice, "replacement" if notice.kind == "assignment" else "trainer_deactivated"
        )
        for recipient in recipients:
            session.add(copy_for(notice, recipient))


def notice_for(principal, recipients, **values):
    notice = Message(**values, actor_id=principal.user_id, actor_name=principal.name)
    return notice, recipients
