"""Release a current booking after verifying scheduling permission and the reviewed dates."""

import hashlib
import json
from typing import Literal
from uuid import UUID
from zoneinfo import ZoneInfo

from pydantic import Field, StrictStr
from sqlalchemy import func, select

from app.alerts import stage
from app.api.admin_supervision import supervised, supervised_recovery
from app.api.notice_delivery import copy_for, slot_text
from app.api.schemas import Contract
from app.api.session_booking_review import BookingPosition, inspect, position
from app.api.session_booking_save import renumber_bookings
from app.api.session_mutation_journal import journal, remember_locked
from app.api.transaction_locks import transaction_lock
from app.auth.errors import AuthError
from app.authorization import conflict, unavailable
from app.models.api import SessionPostponementReceipt
from app.models.communications import (
    ChangeRequest,
    Message,
    SessionEvent,
)
from app.models.people import StaffUser


class PostponementReview(Contract):
    id: UUID
    version: int
    expected: str
    outcome: Literal["applied", "requested"]
    session: BookingPosition


class PostponeSession(Contract):
    expected: StrictStr = Field(pattern=r"^[0-9a-f]{64}$")


class PostponementState(Contract):
    outcome: Literal["applied", "requested"]
    session: BookingPosition
    requestId: UUID | None
    messageId: UUID
    changedPositions: int


def review_context(session, principal, identity, *, write=False, resolving=None):
    """Only operations staff or the current assigned Trainer may release this booking."""
    view, booking, client, purchase, bookings, trainers, pending, previous = inspect(
        session, principal, identity, write=write, allow_assigned=True
    )
    trainer = next(t for t in trainers if t.id == booking.trainer_id)
    now = session.scalar(select(func.clock_timestamp())).astimezone(ZoneInfo("Asia/Singapore"))
    if (
        booking.schedule_state != "booked"
        or trainer.status != "active"
        or (booking.training_date, booking.starts_at)
        <= (now.date(), now.time().replace(tzinfo=None))
    ):
        raise AuthError(
            "postponement_unavailable",
            "Only an upcoming booking can be postponed.",
            409,
        )
    weekly = session.scalar(
        select(ChangeRequest.id)
        .where(
            ChangeRequest.client_id == client.id,
            ChangeRequest.kind == "fixed_weekly_schedule",
            ChangeRequest.status == "pending",
        )
        .limit(1)
        .with_for_update(read=not write)
    )
    if any(row.id != resolving for row in pending) or weekly:
        raise AuthError(
            "pending_request", "Resolve the pending schedule or Trainer request first.", 409
        )
    if not principal.manages_operations and trainer.approve_session_time:
        raise AuthError("forbidden", "Manage Schedules is disabled.", 403)
    outcome = "applied"
    reviewed = PostponementReview(
        id=booking.id,
        version=booking.version,
        expected=view.expected,
        outcome=outcome,
        session=position(booking),
    )
    return reviewed, booking, client, purchase, trainer, previous, bookings


def review(session, principal, identity):
    return review_context(session, principal, identity)[0]


def receipt(session, principal, key):
    transaction_lock(session, 714602053)
    return session.scalar(
        select(SessionPostponementReceipt).where(
            SessionPostponementReceipt.actor_id == principal.user_id,
            SessionPostponementReceipt.request_key == key,
        )
    )


@supervised_recovery("session.postpone")
def reconcile(session, principal, key):
    saved = receipt(session, principal, key)
    if saved is None:
        raise unavailable()
    return PostponementState.model_validate(saved.result)


def notify(session, principal, booking, client, trainer, earlier):
    recipients = set(
        session.scalars(
            select(StaffUser.id).where(
                StaffUser.status == "active",
                (StaffUser.role == "owner")
                | (StaffUser.id == trainer.user_id)
                | (StaffUser.id == principal.user_id),
            )
        )
    )
    notice = Message(
        kind="session_update",
        title=f"Session postponed · {client.name}",
        body=f"{earlier} → Open\n"
        f"Postponed by {principal.name}\nOther bookings, credits and validity stay unchanged.",
        client_id=client.id,
        purchase_id=booking.purchase_id,
        session_id=booking.id,
        trainer_id=trainer.id,
        request_id=None,
        actor_id=principal.user_id,
        actor_name=principal.name,
    )
    session.add(notice)
    stage(session, notice, "schedule")
    session.flush()
    for identity in recipients:
        session.add(copy_for(notice, identity))
    return notice.id


@supervised(
    "sessionScheduling", "session.postpone", PostponeSession, receipt=receipt, target="identity"
)
@journal("session.postpone")
def save(session, principal, identity, key, body):
    """Receipt, booking, history and notices share one transaction."""
    saved = receipt(session, principal, key)
    digest = hashlib.sha256(
        json.dumps({"id": str(identity), **body.model_dump()}, sort_keys=True).encode()
    ).hexdigest()
    if saved:
        if saved.request_sha256 != digest:
            raise AuthError("idempotency_conflict", "Check the original postponement request.", 409)
        return PostponementState.model_validate(saved.result)
    viewed, booking, client, purchase, trainer, previous, bookings = review_context(
        session, principal, identity, write=True
    )
    if viewed.expected != body.expected:
        raise conflict()
    earlier = slot_text(booking)
    changed = apply_postponement(session, principal, booking, client, purchase, bookings)
    message_id = notify(session, principal, booking, client, trainer, earlier)
    session.flush()
    result = PostponementState(
        outcome=viewed.outcome,
        session=position(booking),
        requestId=None,
        messageId=message_id,
        changedPositions=len(changed),
    )
    session.add(
        SessionPostponementReceipt(
            request_key=key,
            request_sha256=digest,
            session_id=booking.id,
            client_id=client.id,
            purchase_id=purchase.id,
            message_id=message_id,
            request_id=None,
            previous={"review": viewed.model_dump(mode="json"), "positions": previous},
            result=result.model_dump(mode="json"),
            actor_id=principal.user_id,
            actor_name=principal.name,
        )
    )
    return result


def apply_postponement(session, principal, booking, client, purchase, bookings):
    """Apply an already validated change inside the caller-owned transaction."""
    remember_locked(session, [booking, client, purchase])
    session.add(
        SessionEvent(
            session_id=booking.id,
            session_version=booking.version,
            kind="session_postpone",
            note="Booking released; the same session remains open without a date or time.",
            old_date=booking.training_date,
            old_start=booking.starts_at,
            old_end=booking.ends_at,
            old_trainer_id=booking.trainer_id,
            new_trainer_id=booking.trainer_id,
            actor_id=principal.user_id,
            actor_name=principal.name,
        )
    )
    booking.schedule_state = "open"
    booking.training_date = booking.starts_at = booking.ends_at = None
    booking.session_number = booking.schedule_slot_id = None
    booking.version += 1
    client.version += 1
    purchase.version += 1
    return renumber_bookings(session, bookings)
