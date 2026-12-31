"""Atomic booking changes, chronology and notices with actor-scoped retry receipts."""

import hashlib
import json
from datetime import date, time
from uuid import UUID

from sqlalchemy import Integer, select, text

from app.alerts import stage
from app.api.admin_supervision import supervised, supervised_recovery
from app.api.locked_updates import apply_locked
from app.api.notice_delivery import copy_for, slot_text
from app.api.schemas import Contract
from app.api.session_booking_review import (
    BookingPosition,
    SaveSessionBooking,
    inspect,
    position,
    validate_change,
)
from app.api.session_mutation_journal import journal, remember_locked
from app.auth.errors import AuthError
from app.authorization import unavailable
from app.models.api import SessionBookingReceipt
from app.models.communications import Message, SessionEvent
from app.models.people import StaffUser, Trainer
from app.models.training import PackagePurchase, TrainingSession
from app.schedule_time import parse_end
from app.session_numbering import position_changes


class BookingSavedVersion(Contract):
    id: UUID
    version: int


class SessionBookingState(Contract):
    session: BookingPosition
    client: BookingSavedVersion
    purchase: BookingSavedVersion
    positions: list[BookingPosition]
    messageId: UUID | None


def receipt(session, principal, key):
    # Serialize retry identity before taking aggregate locks, matching other domain writers.
    session.execute(text("SELECT pg_advisory_xact_lock(714602052)"))
    return session.scalar(
        select(SessionBookingReceipt).where(
            SessionBookingReceipt.actor_id == principal.user_id,
            SessionBookingReceipt.request_key == key,
        )
    )


@supervised_recovery("session.booking")
def reconcile(session, principal, key):
    principal.operations()
    saved = receipt(session, principal, key)
    if saved is None:
        raise unavailable()
    return SessionBookingState.model_validate(saved.result)


def notify(
    session, principal, booking, client, trainer, previous=None, earlier=None, *, deferred=False
):
    """Store a notice and private recipient states in the same booking transaction."""
    transfer = previous is not None or deferred
    prior_name = previous.name if previous else "Needs trainer"
    outgoing = previous.user_id if previous and previous.status == "active" else None
    main = (
        select(Trainer.user_id)
        .join(PackagePurchase, PackagePurchase.trainer_id == Trainer.id)
        .where(PackagePurchase.id == booking.purchase_id, Trainer.status == "active")
        .scalar_subquery()
    )
    audience = dict(
        session.execute(
            select(StaffUser.id, (StaffUser.id == main).label("is_main")).where(
                StaffUser.status == "active",
                (StaffUser.role == "owner")
                | (StaffUser.id == trainer.user_id)
                | ((StaffUser.id == main) if transfer else False)
                | ((StaffUser.id == outgoing) & (StaffUser.role == "trainer"))
                | ((StaffUser.id == principal.user_id) & (StaffUser.role == "admin")),
            )
        ).all()
    )
    recipients = set(audience)
    slot = slot_text(booking)
    timing = f"{earlier} → {slot}" if earlier and earlier != slot else slot
    notice = Message(
        kind="session_transfer" if transfer else "session_update",
        title=f"Session reassigned · {client.name}"
        if transfer
        else f"Session details saved: {client.name}",
        body=(
            f"{slot}\n{prior_name} → {trainer.name}\n{timing}"
            if transfer and timing != slot
            else f"{slot}\n{prior_name} → {trainer.name}"
            if transfer
            else timing
        )
        + f"\nUpdated by {principal.name}",
        client_id=client.id,
        purchase_id=booking.purchase_id,
        session_id=booking.id,
        trainer_id=trainer.id,
        actor_id=principal.user_id,
        actor_name=principal.name,
    )
    session.add(notice)
    stage(session, notice, "assigned" if transfer else "schedule")
    removal = None
    if outgoing in recipients and not audience[outgoing]:
        recipients.remove(outgoing)
        removal = Message(
            kind="session_reassigned",
            title="Session reassigned",
            body=f"{earlier}\nThis session is no longer assigned to you."
            if earlier and earlier != "Open"
            else "An open session is no longer assigned to you.",
            actor_id=principal.user_id,
            actor_name=principal.name,
        )
        session.add(removal)
        stage(session, removal, "removed")
    session.flush()
    if removal:
        session.add(copy_for(removal, outgoing))
    for user_id in recipients:
        session.add(copy_for(notice, user_id))
    return removal.id if removal and principal.user_id == outgoing else notice.id


@supervised(
    "sessionScheduling", "session.booking", SaveSessionBooking, receipt=receipt, target="identity"
)
@journal("session.details")
def save(session, principal, identity, key, body):
    """Retain the original result on replay; any failure rolls back the complete write."""
    principal.operations()
    saved = receipt(session, principal, key)
    digest = hashlib.sha256(
        json.dumps({"id": str(identity), **body.model_dump(mode="json")}, sort_keys=True).encode()
    ).hexdigest()
    if saved:
        if saved.request_sha256 != digest:
            raise AuthError("idempotency_conflict", "Review the original booking change.", 409)
        return SessionBookingState.model_validate(saved.result)
    view, booking, client, purchase, bookings, trainers, pending, previous = inspect(
        session, principal, identity, write=True
    )
    changed = validate_change(session, view, booking, trainers, pending, body)
    message_id = None
    if changed:
        message_id = apply_booking(
            session, principal, booking, client, purchase, bookings, trainers, body
        )
    session.flush()
    result = SessionBookingState(
        session=position(booking),
        client=BookingSavedVersion(id=client.id, version=client.version),
        purchase=BookingSavedVersion(id=purchase.id, version=purchase.version),
        positions=[position(row) for row in bookings],
        messageId=message_id,
    )
    session.add(
        SessionBookingReceipt(
            request_key=key,
            request_sha256=digest,
            session_id=booking.id,
            client_id=client.id,
            purchase_id=purchase.id,
            message_id=message_id,
            previous={"review": view.model_dump(mode="json"), "positions": previous},
            result=result.model_dump(mode="json"),
            actor_id=principal.user_id,
            actor_name=principal.name,
        )
    )
    return result


def renumber_bookings(session, bookings):
    """Persist the reviewed date before applying versioned position changes."""
    session.flush()
    changes = position_changes(bookings)
    apply_locked(session, TrainingSession, changes, TrainingSession.session_number, Integer)
    session.flush()
    return [booking.id for booking in changes]


def apply_booking(
    session, principal, booking, client, purchase, bookings, trainers, body, *, request_id=None
):
    """Apply an already validated change inside the caller-owned transaction."""
    remember_locked(session, [booking, client, purchase])
    session.add(
        SessionEvent(
            session_id=booking.id,
            session_version=booking.version,
            kind="session_details",
            request_id=request_id,
            note="Session date, time or assigned Trainer changed.",
            old_date=booking.training_date,
            new_date=date.fromisoformat(body.date),
            old_start=booking.starts_at,
            old_end=booking.ends_at,
            new_start=time.fromisoformat(body.startsAt),
            new_end=parse_end(body.endsAt),
            old_trainer_id=booking.trainer_id,
            new_trainer_id=body.trainerId,
            actor_id=principal.user_id,
            actor_name=principal.name,
        )
    )
    if booking.schedule_state == "open":
        booking.session_number = 1 + sum(row.schedule_state == "booked" for row in bookings)
    earlier = slot_text(booking)
    booking.schedule_state = "booked"
    booking.training_date = date.fromisoformat(body.date)
    booking.starts_at, booking.ends_at = (
        time.fromisoformat(body.startsAt),
        parse_end(body.endsAt),
    )
    previous = None
    deferred = booking.trainer_id is None
    if not deferred and not request_id and booking.trainer_id != body.trainerId:
        previous = next(t for t in trainers if t.id == booking.trainer_id)
    booking.trainer_id = body.trainerId
    booking.version += 1
    client.version += 1
    purchase.version += 1
    renumber_bookings(session, bookings)
    trainer = next(t for t in trainers if t.id == body.trainerId)
    message_id = notify(
        session, principal, booking, client, trainer, previous, earlier, deferred=deferred
    )
    return message_id


def apply_open_reassignment(
    session, principal, booking, client, purchase, trainer_id, *, request_id=None
):
    """Retain undated identity and credit history when changing an Open session Trainer."""
    remember_locked(session, [booking, client, purchase])
    session.add(
        SessionEvent(
            session_id=booking.id,
            session_version=booking.version,
            kind="session_trainer",
            request_id=request_id,
            note="Reassignment of an undated Open session.",
            old_trainer_id=booking.trainer_id,
            new_trainer_id=trainer_id,
            actor_id=principal.user_id,
            actor_name=principal.name,
        )
    )
    booking.trainer_id = trainer_id
    booking.version += 1
    client.version += 1
    purchase.version += 1
