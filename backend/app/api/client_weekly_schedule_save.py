"""Reviewed weekly edits apply atomically within the current permission."""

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
from app.api.notice_delivery import copy_for
from app.api.schemas import Contract
from app.api.session_booking_save import renumber_bookings
from app.api.session_mutation_journal import journal, remember_locked
from app.api.transaction_locks import transaction_lock
from app.auth.errors import AuthError
from app.authorization import unavailable
from app.models.api import ClientWeeklyScheduleReceipt
from app.models.communications import (
    Message,
    SessionEvent,
)
from app.models.people import StaffUser
from app.models.training import TrainingSession
from app.schedule_time import format_end, parse_end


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
    apply_weekly(session, principal, client, purchase, trainer, slots, bookings, planned, body)
    session.flush()
    result = ClientWeeklyState(
        outcome=viewed.outcome,
        client=WeeklySavedClient(id=client.id, version=client.version),
        requestId=None,
        updatedSessions=len(planned),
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
        f"{days[s.weekday]} · {s.starts_at:%H:%M}–{format_end(s.ends_at)}"
        for s in sorted(slots, key=lambda slot: slot.weekday)
    )


def notify(session, principal, client, trainer, summary):
    recipients = session.scalars(
        select(StaffUser.id).where(
            StaffUser.status == "active",
            (
                (StaffUser.role == "owner")
                | ((StaffUser.role == "admin") & (StaffUser.id == principal.user_id))
            )
            | (StaffUser.id == trainer.user_id),
        )
    ).all()
    notice = Message(
        kind="schedule_update",
        title=f"Weekly schedule updated · {client.name}",
        body=summary,
        client_id=client.id,
        trainer_id=trainer.id,
        actor_id=principal.user_id,
        actor_name=principal.name,
    )
    session.add(notice)
    stage(session, notice, "schedule")
    session.flush()
    for user_id in recipients:
        session.add(copy_for(notice, user_id))


def apply_weekly(session, principal, client, purchase, trainer, slots, bookings, planned, body):
    """Apply an already validated change inside the caller-owned transaction."""
    previous = describe_slots(slots)
    remember_locked(session, [client, purchase, *slots])
    after = {s.id: s for s in body.slots}
    for slot in slots:
        start, end = (
            time.fromisoformat(after[slot.id].startsAt),
            parse_end(after[slot.id].endsAt),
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
        f"{previous}\n→ {describe_slots(slots)}\n"
        f"{len(planned)} session{'s' if len(planned) != 1 else ''} moved.\n"
        f"Updated by {principal.name}",
    )
