"""Reviewed weekly edits apply atomically or create a durable supervised proposal."""

import hashlib
import json
from datetime import time
from typing import Literal
from uuid import UUID

from sqlalchemy import Date, Time, select

from app.alerts import stage
from app.api.admin_supervision import supervised, supervised_recovery
from app.api.client_weekly_schedule import SaveClientWeeklySchedule, changes, inspect
from app.api.locked_updates import apply_columns
from app.api.pending_slots import pending_slots
from app.api.schemas import Contract
from app.api.session_booking_save import renumber_bookings
from app.api.session_mutation_journal import journal, remember_locked
from app.api.transaction_locks import transaction_lock
from app.auth.errors import AuthError
from app.authorization import unavailable
from app.models.api import ClientWeeklyScheduleReceipt
from app.models.communications import (
    ChangeRequest,
    Message,
    MessageReceipt,
    RequestEvent,
    RequestSlot,
    SessionEvent,
)
from app.models.people import StaffUser
from app.models.training import TrainingSession


class WeeklySavedClient(Contract):
    id: UUID
    version: int


class ClientWeeklyState(Contract):
    outcome: Literal["applied", "requested"]
    client: WeeklySavedClient
    requestId: UUID | None
    updatedSessions: int


def receipt(session, principal, key):
    transaction_lock(session, 714602051)
    return session.scalar(
        select(ClientWeeklyScheduleReceipt).where(
            ClientWeeklyScheduleReceipt.actor_id == principal.user_id,
            ClientWeeklyScheduleReceipt.request_key == key,
        )
    )


@supervised_recovery("client.weekly")
def reconcile(session, principal, key):
    saved = receipt(session, principal, key)
    if saved is None:
        raise unavailable()
    return ClientWeeklyState.model_validate(saved.result)


def slot_values(rows, side=None):
    return sorted(
        [
            [str(s.slot_identity), s.weekday, str(s.starts_at), str(s.ends_at)]
            for s in rows
            if side is None or s.side == side
        ]
    )


def proposal(session, principal, client, purchase, trainer, slots, body):
    before = sorted([[str(s.id), s.weekday, str(s.starts_at), str(s.ends_at)] for s in slots])
    after = sorted(
        [
            [
                str(s.id),
                s.weekday,
                str(time.fromisoformat(s.startsAt)),
                str(time.fromisoformat(s.endsAt)),
            ]
            for s in body.slots
        ]
    )
    for identity, prior in pending_slots(
        session,
        ChangeRequest.kind == "fixed_weekly_schedule",
        ChangeRequest.client_id == client.id,
        ChangeRequest.purchase_id == purchase.id,
        ChangeRequest.trainer_id == trainer.id,
        ChangeRequest.expected_version == purchase.version,
        lock=True,
    ):
        if slot_values(prior, "old") == before and slot_values(prior, "new") == after:
            return identity
    request = ChangeRequest(
        kind="fixed_weekly_schedule",
        client_id=client.id,
        purchase_id=purchase.id,
        trainer_id=trainer.id,
        expected_version=purchase.version,
        actor_id=principal.user_id,
        actor_name=principal.name,
    )
    session.add(request)
    session.flush()
    session.add(
        RequestEvent(
            request_id=request.id,
            sequence=1,
            status="pending",
            actor_id=principal.user_id,
            actor_name=principal.name,
        )
    )
    for side, values in [("old", before), ("new", after)]:
        for identity, weekday, start, end in values:
            session.add(
                RequestSlot(
                    request_id=request.id,
                    side=side,
                    slot_identity=UUID(identity),
                    weekday=weekday,
                    starts_at=time.fromisoformat(start),
                    ends_at=time.fromisoformat(end),
                )
            )
    notify(session, principal, client, trainer, request.id, f"Requested by {principal.name}")
    return request.id


@supervised(
    "sessionScheduling",
    "client.weekly",
    SaveClientWeeklySchedule,
    receipt=receipt,
    target="identity",
)
@journal("client.weekly")
def save(session, principal, identity, key, body):
    saved = receipt(session, principal, key)
    canonical = body.model_dump(mode="json")
    canonical["slots"].sort(key=lambda row: row["id"])
    digest = hashlib.sha256(
        json.dumps({"id": str(identity), **canonical}, sort_keys=True).encode()
    ).hexdigest()
    if saved:
        if saved.request_sha256 != digest:
            raise AuthError(
                "idempotency_conflict", "Review the original weekly schedule change.", 409
            )
        return ClientWeeklyState.model_validate(saved.result)
    viewed, client, purchase, trainer, slots, bookings, now = inspect(
        session, principal, identity, write=True
    )
    planned = changes(session, viewed, slots, bookings, now, body)
    request_id = None
    if viewed.outcome == "requested":
        request_id = proposal(session, principal, client, purchase, trainer, slots, body)
    else:
        apply_weekly(session, principal, client, purchase, trainer, slots, bookings, planned, body)
    session.flush()
    result = ClientWeeklyState(
        outcome=viewed.outcome,
        client=WeeklySavedClient(id=client.id, version=client.version),
        requestId=request_id,
        updatedSessions=0 if request_id else len(planned),
    )
    session.add(
        ClientWeeklyScheduleReceipt(
            request_key=key,
            request_sha256=digest,
            client_id=client.id,
            purchase_id=purchase.id,
            previous=viewed.model_dump(mode="json"),
            result=result.model_dump(mode="json"),
            actor_id=principal.user_id,
            actor_name=principal.name,
        )
    )
    return result


def describe_slots(slots):
    days = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")
    return ", ".join(
        f"{days[s.weekday]} · {s.starts_at:%H:%M}–{s.ends_at:%H:%M}"
        for s in sorted(slots, key=lambda slot: slot.weekday)
    )


def notify(session, principal, client, trainer, request_id, summary):
    users = session.execute(
        select(StaffUser.id, StaffUser.role).where(
            StaffUser.status == "active",
            (StaffUser.role == "owner") | (StaffUser.id == trainer.user_id),
        )
    ).all()
    owners = {uid for uid, role in users if role == "owner"}
    assigned = {uid for uid, _ in users if uid == trainer.user_id}
    recipients = [owners, assigned] if request_id else [owners | assigned]
    deliveries = []
    for ids in recipients:
        notice = Message(
            kind="schedule_request" if request_id else "schedule_update",
            title=f"Weekly schedule {'change' if request_id else 'updated'} · {client.name}",
            body=summary,
            request_id=request_id,
            client_id=client.id,
            trainer_id=trainer.id,
            actor_id=principal.user_id,
            actor_name=principal.name,
        )
        session.add(notice)
        stage(session, notice, "review_trainer" if request_id else "schedule")
        deliveries.append((notice, ids))
    session.flush()
    for notice, ids in deliveries:
        for user_id in ids:
            session.add(MessageReceipt(message_id=notice.id, user_id=user_id))


def apply_weekly(session, principal, client, purchase, trainer, slots, bookings, planned, body):
    """Apply an already validated change inside the caller-owned transaction."""
    previous = describe_slots(slots)
    remember_locked(session, [client, purchase, *slots])
    after = {s.id: s for s in body.slots}
    for slot in slots:
        start, end = (
            time.fromisoformat(after[slot.id].startsAt),
            time.fromisoformat(after[slot.id].endsAt),
        )
        weekday = after[slot.id].weekday
        if (slot.weekday, slot.starts_at, slot.ends_at) != (weekday, start, end):
            slot.weekday = weekday
            slot.starts_at, slot.ends_at, slot.version = start, end, slot.version + 1
    for booking, day, start, end in planned:
        session.add(
            SessionEvent(
                session_id=booking.id,
                session_version=booking.version,
                kind="fixed_weekly_schedule",
                note="Current purchase weekly schedule changed.",
                old_date=booking.training_date,
                new_date=day,
                old_start=booking.starts_at,
                old_end=booking.ends_at,
                new_start=start,
                new_end=end,
                actor_id=principal.user_id,
                actor_name=principal.name,
            )
        )
    apply_columns(
        session,
        TrainingSession,
        {b: (day, start, end) for b, day, start, end in planned},
        [
            (TrainingSession.training_date, Date),
            (TrainingSession.starts_at, Time),
            (TrainingSession.ends_at, Time),
        ],
    )
    if planned:
        renumber_bookings(session, bookings)
    purchase.version += 1
    client.version += 1
    notify(
        session,
        principal,
        client,
        trainer,
        None,
        f"{previous}\n→ {describe_slots(slots)}\nUpdated by {principal.name}",
    )
