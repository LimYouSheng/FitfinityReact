"""Authoritative current-purchase weekly-time review and complete calendar preview."""

import hashlib
import json
from datetime import date, datetime, time, timedelta
from typing import Literal
from uuid import UUID
from zoneinfo import ZoneInfo

from pydantic import Field, StrictInt, StrictStr, model_validator
from sqlalchemy import ARRAY, Uuid, any_, bindparam, func, select
from sqlalchemy.dialects.postgresql import array_agg

from app.api.calendar_conflicts import calendar_conflicts
from app.api.directory import bounded
from app.api.schemas import Contract
from app.auth.errors import AuthError
from app.authorization import client_record, conflict, unavailable
from app.models.people import Trainer
from app.models.training import (
    Acknowledgement,
    CreditDebit,
    PackagePurchase,
    PurchaseScheduleSlot,
    TrainingSession,
)
from app.opening_hours import require_open
from app.schedule_time import format_end, parse_end, valid_interval

CLOCK = r"^(?:[01][0-9]|2[0-3]):[0-5][0-9]$"


class ClientWeeklySlot(Contract):
    id: UUID
    weekday: StrictInt = Field(ge=0, le=6)
    startsAt: StrictStr = Field(pattern=CLOCK)
    endsAt: StrictStr = Field(pattern=CLOCK)


class ClientWeeklySession(Contract):
    id: UUID
    version: int
    trainerId: UUID | None
    date: date
    startsAt: str
    endsAt: str
    slotId: UUID | None


class ClientWeeklyReview(Contract):
    id: UUID
    version: int
    name: str
    purchaseId: UUID
    purchaseVersion: int
    trainerId: UUID
    trainerVersion: int
    outcome: Literal["applied", "requested"]
    expected: str = Field(pattern=r"^[0-9a-f]{64}$")
    slots: list[ClientWeeklySlot]
    sessions: list[ClientWeeklySession]


class SaveClientWeeklySchedule(Contract):
    expected: str = Field(pattern=r"^[0-9a-f]{64}$")
    slots: list[ClientWeeklySlot] = Field(min_length=1, max_length=7)

    @model_validator(mode="after")
    def valid_slots(self):
        if (
            len({s.id for s in self.slots}) != len(self.slots)
            or len({s.weekday for s in self.slots}) != len(self.slots)
            or any(not valid_interval(s.startsAt, s.endsAt) for s in self.slots)
        ):
            raise ValueError("Keep distinct weekly days and valid time intervals")
        return self


class ClientWeeklyPreview(Contract):
    expected: str
    outcome: Literal["applied", "requested"]
    updatedSessions: int


def inspect(session, principal, identity, *, write=False):
    client = client_record(session, principal, identity, write=write)
    if client.status != "active":
        raise conflict()
    purchase = session.scalar(
        select(PackagePurchase)
        .where(PackagePurchase.client_id == client.id, PackagePurchase.stage == "current")
        .with_for_update(read=not write)
    )
    if purchase is None:
        raise conflict()
    if not principal.manages_operations and purchase.trainer_id != principal.trainer_id:
        raise unavailable()
    if not principal.manages_operations and purchase.status != "active":
        raise conflict()
    slots = bounded(
        session,
        select(PurchaseScheduleSlot)
        .where(PurchaseScheduleSlot.purchase_id == purchase.id)
        .order_by(PurchaseScheduleSlot.weekday, PurchaseScheduleSlot.id)
        .with_for_update(read=not write),
        7,
    )
    if not slots:
        raise conflict()
    # Preview needs neither session notes nor mutable ORM objects. Keep the
    # same ordered locks, version evidence and full rows for the save path.
    booking_query = select(TrainingSession)
    if not write:
        booking_query = select(
            TrainingSession.id,
            TrainingSession.trainer_id,
            TrainingSession.version,
            TrainingSession.training_date,
            TrainingSession.starts_at,
            TrainingSession.ends_at,
            TrainingSession.schedule_slot_id,
            TrainingSession.status,
            TrainingSession.schedule_state,
        )
    bookings = bounded(
        session,
        booking_query.where(TrainingSession.purchase_id == purchase.id)
        .order_by(TrainingSession.id)
        .with_for_update(read=not write),
        scalars=write,
    )
    # Serialize conflicts with the assigned trainer and any substitutes in stable order.
    trainer_ids = {purchase.trainer_id, *(b.trainer_id for b in bookings)}
    trainer_query = (
        select(Trainer)
        if write
        else select(Trainer.id, Trainer.version, Trainer.status, Trainer.approve_weekly_schedule)
    )
    trainers = bounded(
        session,
        trainer_query.where(Trainer.id.in_(trainer_ids))
        .order_by(Trainer.id)
        .with_for_update(read=not write),
        scalars=write,
    )
    trainer = next(t for t in trainers if t.id == purchase.trainer_id)
    if trainer.status != "active":
        raise conflict()
    # Take the clock and finality snapshot only after acquiring the calendar locks.
    ids = any_(bindparam("bookings", [b.id for b in bookings], type_=ARRAY(Uuid)))
    clock, signed, debited = session.execute(
        select(
            func.clock_timestamp(),
            *(
                select(array_agg(model.session_id)).where(model.session_id == ids).scalar_subquery()
                for model in (Acknowledgement, CreditDebit)
            ),
        )
    ).one()
    locked = set(signed or ()) | set(debited or ())
    now = clock.astimezone(ZoneInfo("Asia/Singapore")).replace(tzinfo=None)
    eligible = [
        b
        for b in bookings
        if purchase.status == "active"
        and b.status not in {"completed", "cancelled"}
        and b.id not in locked
        and b.schedule_state == "booked"
        and datetime.combine(b.training_date, b.starts_at) > now
    ]
    typed_slots = [
        ClientWeeklySlot(
            id=s.id,
            weekday=s.weekday,
            startsAt=s.starts_at.strftime("%H:%M"),
            endsAt=format_end(s.ends_at),
        )
        for s in slots
    ]
    typed_sessions = [
        ClientWeeklySession(
            id=b.id,
            version=b.version,
            trainerId=b.trainer_id,
            date=b.training_date,
            startsAt=b.starts_at.strftime("%H:%M"),
            endsAt=format_end(b.ends_at),
            slotId=b.schedule_slot_id,
        )
        for b in eligible
    ]
    if not principal.manages_operations and trainer.approve_weekly_schedule:
        raise AuthError("forbidden", "Manage Schedules is disabled.", 403)
    outcome = "applied"
    evidence = {
        "client": [str(client.id), client.version, str(client.trainer_id)],
        "purchase": [str(purchase.id), purchase.version, purchase.status],
        "trainer": [
            str(trainer.id),
            trainer.version,
            trainer.status,
            trainer.approve_weekly_schedule,
        ],
        "slots": [
            [str(s.id), s.version, s.weekday, str(s.starts_at), str(s.ends_at)] for s in slots
        ],
        "sessions": [b.model_dump(mode="json") for b in typed_sessions],
        "outcome": outcome,
    }
    viewed = ClientWeeklyReview(
        id=client.id,
        version=client.version,
        name=client.name,
        purchaseId=purchase.id,
        purchaseVersion=purchase.version,
        trainerId=trainer.id,
        trainerVersion=trainer.version,
        outcome=outcome,
        slots=typed_slots,
        sessions=typed_sessions,
        expected=hashlib.sha256(json.dumps(evidence, sort_keys=True).encode()).hexdigest(),
    )
    return viewed, client, purchase, trainer, slots, bookings, now


def changes(session, viewed, slots, bookings, now, body):
    if body.expected != viewed.expected or {s.id for s in body.slots} != {s.id for s in slots}:
        raise conflict()
    after = {s.id: s for s in body.slots}
    if all(
        after[s.id].weekday == s.weekday
        and after[s.id].startsAt == s.starts_at.strftime("%H:%M")
        and after[s.id].endsAt == format_end(s.ends_at)
        for s in slots
    ):
        raise AuthError("SCHEDULE_UNCHANGED", "Change a weekly day or time before saving.", 422)
    for old in slots:
        new = after[old.id]
        start, end = time.fromisoformat(new.startsAt), parse_end(new.endsAt)
        if (new.weekday, start, end) != (old.weekday, old.starts_at, old.ends_at):
            require_open(new.weekday, start, end)
    eligible = {row.id for row in viewed.sessions}
    upcoming = sorted(
        (b for b in bookings if b.id in eligible),
        key=lambda b: (b.training_date, b.starts_at, b.id),
    )
    changed = []
    last_date = {}
    for booking in upcoming:
        # Match against the old schedule, including when two weekdays swap.
        selected = after.get(booking.schedule_slot_id)
        if selected is None:
            previous = next(
                (s for s in slots if s.weekday == booking.training_date.weekday()), None
            )
            if previous is None:
                matching = [
                    s
                    for s in slots
                    if s.starts_at == booking.starts_at and s.ends_at == booking.ends_at
                ]
                if len(slots) == 1:
                    previous = slots[0]
                elif len(matching) == 1:
                    previous = matching[0]
            if previous is None:
                raise AuthError(
                    "SCHEDULE_UNMAPPED",
                    "Review the unmatched booking before changing the weekly schedule.",
                    409,
                )
            selected = after[previous.id]
        start, end = time.fromisoformat(selected.startsAt), parse_end(selected.endsAt)
        try:
            day = booking.training_date + timedelta(
                days=selected.weekday - booking.training_date.weekday()
            )
            # Keep the calendar week where possible. A weekday that has passed
            # rolls forward, preserving distinct occurrences of the same slot.
            if day < now.date():
                day += timedelta(days=7)
            if selected.id in last_date:
                day = max(day, last_date[selected.id] + timedelta(days=7))
        except OverflowError:
            raise AuthError(
                "SCHEDULE_DATE_RANGE",
                "Choose a weekly day that keeps all sessions within the calendar.",
                422,
            ) from None
        last_date[selected.id] = day
        if datetime.combine(day, start) <= now:
            raise conflict()
        if (day, start, end) != (booking.training_date, booking.starts_at, booking.ends_at):
            require_open(day.weekday(), start, end)
            changed.append((booking, day, start, end))
    proposed = sorted((day, start, end, b.id, b.trainer_id) for b, day, start, end in changed)
    conflicts, occupied = calendar_conflicts(viewed.id, proposed, moving=True)
    if conflicts or (occupied is not None and session.scalar(occupied.limit(1)) is not None):
        raise AuthError(
            "SCHEDULE_CONFLICT",
            "The weekly change conflicts with another session. Choose another time.",
            409,
        )
    return changed


def review(session, principal, identity):
    return inspect(session, principal, identity)[0]


def preview(session, principal, identity, body):
    viewed, _, _, _, slots, bookings, now = inspect(session, principal, identity)
    planned = changes(session, viewed, slots, bookings, now, body)
    return ClientWeeklyPreview(
        expected=viewed.expected, outcome=viewed.outcome, updatedSessions=len(planned)
    )
