"""Save Trainer availability directly after a current permission check."""

import hashlib
import json
from datetime import time
from typing import Literal
from uuid import UUID

from pydantic import Field, StrictInt, StrictStr, model_validator
from sqlalchemy import delete, select

from app.alerts import stage
from app.api.notice_delivery import copy_for
from app.api.schemas import Contract
from app.api.transaction_locks import transaction_lock
from app.auth.errors import AuthError
from app.authorization import conflict, unavailable
from app.models.api import TrainerAvailabilityReceipt
from app.models.communications import (
    Message,
)
from app.models.people import StaffUser, Trainer, TrainerAvailability
from app.opening_hours import require_open
from app.schedule_time import format_end, parse_end, valid_interval

CLOCK = r"^(?:[01][0-9]|2[0-3]):[0-5][0-9]$"


class AvailabilityWindow(Contract):
    weekday: StrictInt = Field(ge=0, le=6)
    startsAt: StrictStr = Field(pattern=CLOCK)
    endsAt: StrictStr = Field(pattern=CLOCK)


class SaveAvailability(Contract):
    expectedVersion: StrictInt = Field(ge=1)
    slots: list[AvailabilityWindow] = Field(max_length=10080)

    @model_validator(mode="after")
    def nonoverlapping(self):
        previous = None
        for slot in sorted(self.slots, key=lambda row: (row.weekday, row.startsAt, row.endsAt)):
            if not valid_interval(slot.startsAt, slot.endsAt) or (
                previous
                and previous.weekday == slot.weekday
                and parse_end(previous.endsAt) > time.fromisoformat(slot.startsAt)
            ):
                raise ValueError("Availability windows must be valid and nonoverlapping")
            previous = slot
        return self


class AvailabilityTrainer(Contract):
    id: UUID
    version: StrictInt = Field(ge=1)


class AvailabilityState(Contract):
    outcome: Literal["applied", "requested"]
    trainer: AvailabilityTrainer
    requestId: UUID | None


def allowed(principal):
    if principal.role != "trainer" or principal.trainer_id is None:
        raise AuthError(
            "forbidden", "Only the active Trainer can change their own availability.", 403
        )


def receipt(session, principal, key):
    allowed(principal)
    transaction_lock(session, 714602046)
    return session.scalar(
        select(TrainerAvailabilityReceipt).where(
            TrainerAvailabilityReceipt.actor_id == principal.user_id,
            TrainerAvailabilityReceipt.request_key == key,
        )
    )


def reconcile(session, principal, key):
    saved = receipt(session, principal, key)
    if saved is None:
        raise unavailable()
    return AvailabilityState.model_validate(saved.result)


def snapshot(rows):
    return sorted(
        [
            {
                "weekday": row.weekday,
                "startsAt": row.starts_at.strftime("%H:%M"),
                "endsAt": format_end(row.ends_at),
            }
            for row in rows
        ],
        key=lambda row: (row["weekday"], row["startsAt"], row["endsAt"]),
    )


def save(session, principal, trainer_id, key, body):
    saved = receipt(session, principal, key)
    after = sorted(
        [row.model_dump() for row in body.slots],
        key=lambda row: (row["weekday"], row["startsAt"], row["endsAt"]),
    )
    digest = hashlib.sha256(
        json.dumps(
            {"id": str(trainer_id), "expectedVersion": body.expectedVersion, "slots": after},
            sort_keys=True,
        ).encode()
    ).hexdigest()
    if saved:
        if saved.request_sha256 != digest:
            raise AuthError(
                "idempotency_conflict",
                "Review the original availability save before retrying.",
                409,
            )
        return AvailabilityState.model_validate(saved.result)
    trainer = session.scalar(
        select(Trainer)
        .where(
            Trainer.id == trainer_id,
            Trainer.id == principal.trainer_id,
            Trainer.user_id == principal.user_id,
            Trainer.status == "active",
        )
        .with_for_update()
    )
    if trainer is None:
        raise unavailable()
    if trainer.version != body.expectedVersion:
        raise conflict()
    before = snapshot(
        session.scalars(
            select(TrainerAvailability)
            .where(TrainerAvailability.trainer_id == trainer.id)
            .with_for_update()
        ).all()
    )
    if before == after:
        raise AuthError("AVAILABILITY_UNCHANGED", "Change your availability before saving.", 422)
    if trainer.approve_availability:
        raise AuthError("forbidden", "Manage Schedules is disabled.", 403)
    apply_availability(session, principal, trainer, after, before)
    result = AvailabilityState(
        outcome="applied",
        trainer=AvailabilityTrainer(id=trainer.id, version=trainer.version),
        requestId=None,
    )
    session.add(
        TrainerAvailabilityReceipt(
            request_key=key,
            request_sha256=digest,
            trainer_id=trainer.id,
            previous={"slots": before},
            result=result.model_dump(mode="json"),
            actor_id=principal.user_id,
            actor_name=principal.name,
        )
    )
    return result


def notify(session, principal, trainer, before, after, initial):
    def describe(slots):
        days = ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")
        return (
            ", ".join(f"{days[s['weekday']]} {s['startsAt']}–{s['endsAt']}" for s in slots)
            or "None"
        )

    owners = session.scalars(
        select(StaffUser.id).where(StaffUser.role == "owner", StaffUser.status == "active")
    ).all()
    notice = Message(
        kind="availability_update",
        title=f"Availability updated · {trainer.name}",
        body=f"{describe(before)} → {describe(after)}\n"
        f"Updated by {principal.name}\nExisting bookings keep their scheduled times.",
        trainer_id=trainer.id,
        actor_id=principal.user_id,
        actor_name=principal.name,
    )
    session.add(notice)
    stage(session, notice, "availability_initial" if initial else "availability_changed")
    session.flush()
    for identity in {*owners, principal.user_id}:
        session.add(copy_for(notice, identity))


def apply_availability(session, principal, trainer, after, before=()):
    """Replace the slots and advance the reviewed Trainer version exactly once."""
    for slot in after:
        require_open(
            slot["weekday"],
            time.fromisoformat(slot["startsAt"]),
            parse_end(slot["endsAt"]),
        )
    initial = trainer.awaiting_availability
    # DELETE autoflushes. Clear the first-availability flag only afterwards so
    # it shares the single versioned Trainer update with the schedule change.
    session.execute(delete(TrainerAvailability).where(TrainerAvailability.trainer_id == trainer.id))
    if after:
        trainer.awaiting_availability = False
    for slot in after:
        session.add(
            TrainerAvailability(
                trainer_id=trainer.id,
                weekday=slot["weekday"],
                starts_at=time.fromisoformat(slot["startsAt"]),
                ends_at=parse_end(slot["endsAt"]),
            )
        )
    trainer.version += 1
    notify(session, principal, trainer, before, after, initial)
