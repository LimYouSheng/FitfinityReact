"""Assigned Trainer scheduling commands check permission and apply directly."""

import hashlib
import json
from datetime import date, time
from typing import Literal
from uuid import UUID
from zoneinfo import ZoneInfo

from pydantic import Field, StrictStr, model_validator
from sqlalchemy import func, select

from app.api import session_booking_review as booking_review
from app.api import session_booking_save as booking_save
from app.api.request_cancellation import DECISION_LOCK
from app.api.schemas import Contract
from app.api.session_mutation_journal import journal
from app.api.session_receipts import receipt_with_access
from app.api.transaction_locks import transaction_lock
from app.auth.errors import AuthError
from app.authorization import conflict, unavailable
from app.models.api import SessionChangeReceipt
from app.schedule_time import format_end, parse_end, valid_interval

ChangeKind = Literal["time", "trainer"]


class SessionChangeReview(booking_review.SessionBookingReview):
    kind: ChangeKind
    outcome: Literal["applied", "requested"]


class ChangeTime(Contract):
    expected: StrictStr = Field(pattern=r"^[0-9a-f]{64}$")
    date: StrictStr = Field(pattern=r"^[0-9]{4}-[0-9]{2}-[0-9]{2}$")
    startsAt: StrictStr = Field(pattern=booking_review.CLOCK)
    endsAt: StrictStr = Field(pattern=booking_review.CLOCK)

    @model_validator(mode="after")
    def valid_interval(self):
        date.fromisoformat(self.date)
        if not valid_interval(self.startsAt, self.endsAt):
            raise ValueError("Choose a valid interval")
        return self


class ChangeTrainer(Contract):
    expected: StrictStr = Field(pattern=r"^[0-9a-f]{64}$")
    trainerId: UUID


class SessionChangeState(Contract):
    kind: ChangeKind
    outcome: Literal["applied", "requested"]
    session: booking_review.BookingPosition
    requestId: UUID | None
    messageId: UUID | None


class TransferredSession(Contract):
    id: UUID
    version: int


class SessionTransferConfirmation(Contract):
    """Confirm the actor's own completed handoff without returning the booking."""

    kind: Literal["trainer"]
    outcome: Literal["applied"]
    session: TransferredSession
    requestId: None
    messageId: UUID


def require_trainer(principal):
    if principal.role != "trainer" or principal.trainer_id is None:
        raise AuthError("forbidden", "Only the assigned Trainer can request this change.", 403)


def context(session, principal, identity, kind, *, write=False):
    """Bind current assignment, aggregate versions and approval policy in one review."""
    require_trainer(principal)
    viewed = booking_review.inspect(session, principal, identity, write=write, allow_assigned=True)
    view, booking, _, _, _, trainers, pending, _ = viewed
    trainer = next(t for t in trainers if t.id == booking.trainer_id)
    if trainer.status != "active":
        raise conflict()
    if pending:
        raise AuthError("pending_request", "Resolve the pending session request first.", 409)
    now = None
    if kind == "time":
        now = session.scalar(select(func.clock_timestamp())).astimezone(ZoneInfo("Asia/Singapore"))
        if booking.schedule_state == "booked":
            future_time(now, booking.training_date, booking.starts_at)
    blocked = trainer.approve_session_time if kind == "time" else trainer.approve_session_trainer
    if blocked:
        raise AuthError("forbidden", "Manage Schedules is disabled.", 403)
    outcome = "applied"
    expected = hashlib.sha256(f"{view.expected}/{kind}/{outcome}".encode()).hexdigest()
    reviewed = SessionChangeReview(
        **{**view.model_dump(), "expected": expected}, kind=kind, outcome=outcome
    )
    return reviewed, viewed, trainer, now


def future_time(now, day, start):
    if (day, start) <= (now.date(), now.time().replace(tzinfo=None)):
        raise AuthError(
            "past_booking", "Time changes require an upcoming session and future start.", 409
        )


def review(session, principal, identity, kind):
    return context(session, principal, identity, kind)[0]


def receipt(session, principal, key):
    require_trainer(principal)
    transaction_lock(session, DECISION_LOCK)
    saved, readable = receipt_with_access(session, principal, key, SessionChangeReceipt)
    if saved is None:
        return None, None
    result = SessionChangeState.model_validate(saved.result)
    if readable:
        return saved, result
    if result.kind != "trainer" or result.outcome != "applied" or result.messageId is None:
        raise unavailable()
    return saved, SessionTransferConfirmation(
        kind="trainer",
        outcome="applied",
        session=TransferredSession(id=saved.session_id, version=result.session.version),
        requestId=None,
        messageId=result.messageId,
    )


def reconcile(session, principal, key):
    saved, original_result = receipt(session, principal, key)
    if saved is None:
        raise unavailable()
    return original_result


@journal("session.change")
def save(session, principal, identity, key, kind, body):
    """Commit proposal/application, history, notices and original retry receipt atomically."""
    saved, original_result = receipt(session, principal, key)
    digest = hashlib.sha256(
        json.dumps(
            {"id": str(identity), "kind": kind, **body.model_dump(mode="json")}, sort_keys=True
        ).encode()
    ).hexdigest()
    if saved:
        if saved.request_sha256 != digest:
            raise AuthError("idempotency_conflict", "Check the original session change.", 409)
        return original_result
    reviewed, viewed, original, now = context(session, principal, identity, kind, write=True)
    view, booking, client, purchase, bookings, trainers, pending, previous = viewed
    if reviewed.expected != body.expected:
        raise conflict()
    trainer_id = booking.trainer_id if kind == "time" else body.trainerId
    replacement = next((t for t in trainers if t.id == trainer_id and t.status == "active"), None)
    if replacement is None or (kind == "trainer" and trainer_id == original.id):
        raise AuthError("invalid_trainer", "Choose another active Trainer.", 409)
    day = date.fromisoformat(body.date) if kind == "time" else booking.training_date
    start = time.fromisoformat(body.startsAt) if kind == "time" else booking.starts_at
    end = parse_end(body.endsAt) if kind == "time" else booking.ends_at
    if kind == "time":
        future_time(now, day, start)
    booking_body = None
    changed = True
    if day is not None:
        booking_body = booking_review.SaveSessionBooking(
            expected=view.expected,
            date=day.isoformat(),
            startsAt=start.strftime("%H:%M"),
            endsAt=format_end(end),
            trainerId=trainer_id,
        )
        changed = booking_review.validate_change(
            session, view, booking, trainers, pending, booking_body
        )
    message_id = None
    if changed:
        if booking_body is None:
            booking_save.apply_open_reassignment(
                session, principal, booking, client, purchase, trainer_id
            )
        else:
            message_id = booking_save.apply_booking(
                session, principal, booking, client, purchase, bookings, trainers, booking_body
            )
    if changed and message_id is None:
        message_id = booking_save.notify(session, principal, booking, client, replacement, original)
    session.flush()
    result = SessionChangeState(
        kind=kind,
        outcome="applied",
        session=booking_review.position(booking),
        requestId=None,
        messageId=message_id,
    )
    session.add(
        SessionChangeReceipt(
            request_key=key,
            request_sha256=digest,
            session_id=booking.id,
            client_id=client.id,
            purchase_id=purchase.id,
            message_id=message_id,
            request_id=None,
            previous={"review": reviewed.model_dump(mode="json"), "positions": previous},
            result=result.model_dump(mode="json"),
            actor_id=principal.user_id,
            actor_name=principal.name,
        )
    )
    return result
