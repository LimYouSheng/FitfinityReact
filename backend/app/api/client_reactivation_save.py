"""Commit the exact reviewed retained calendar and lifecycle, with immutable recovery."""

import hashlib
import json
from collections import defaultdict
from typing import Literal
from uuid import UUID

from pydantic import Field, StrictInt
from sqlalchemy import Date, Uuid, case, func, insert, literal, select

from app.alerts import stage
from app.api.admin_supervision import supervised, supervised_recovery
from app.api.client_details import client_trainer_users
from app.api.client_reactivation import ReactivationDates, prepare
from app.api.locked_updates import apply_locked
from app.api.schemas import Contract
from app.api.session_booking_save import renumber_bookings
from app.api.session_mutation_journal import journal, remember_locked
from app.api.transaction_locks import transaction_lock
from app.auth.errors import AuthError
from app.authorization import conflict, unavailable
from app.models.api import ClientReactivationReceipt
from app.models.communications import Message, MessageReceipt, SessionEvent
from app.models.people import LifecycleEvent, StaffUser
from app.models.training import PackagePurchase, TrainingSession


class ClientReactivationState(Contract):
    id: UUID
    version: StrictInt = Field(ge=1)
    status: Literal["active"] = "active"


def receipt(session, principal, key):
    transaction_lock(session, 714602044)
    return session.scalar(
        select(ClientReactivationReceipt).where(
            ClientReactivationReceipt.actor_id == principal.user_id,
            ClientReactivationReceipt.request_key == key,
        )
    )


@supervised_recovery("client.reactivate")
def reconcile(session, principal, key):
    principal.operations()
    saved = receipt(session, principal, key)
    if saved is None:
        raise unavailable()
    return ClientReactivationState.model_validate(saved.result)


@supervised(
    "clientLifecycle", "client.reactivate", ReactivationDates, receipt=receipt, target="identity"
)
@journal("client.reactivate")
def save(session, principal, identity, key, body):
    principal.operations()
    saved = receipt(session, principal, key)
    digest = hashlib.sha256(
        json.dumps({"id": str(identity), **body.model_dump(mode="json")}, sort_keys=True).encode()
    ).hexdigest()
    if saved:
        if saved.request_sha256 != digest:
            raise AuthError("idempotency_conflict", "Review this request before retrying.", 409)
        return ClientReactivationState.model_validate(saved.result)
    # Lock order matches purchase creation: client, retained aggregate, sorted trainers.
    # Competing creators wait on the trainer barrier, then recheck committed occupancy.
    viewed, client, restoring, bookings = prepare(session, principal, identity, body, write=True)
    if viewed.packageError or any(row.error for row in viewed.rows):
        raise conflict()
    remember_locked(session, [client])
    cause = LifecycleEvent(
        client_id=identity,
        status="active",
        reason="owner",
        actor_id=principal.user_id,
        actor_name=principal.name,
    )
    session.add(cause)
    session.flush()
    client.status, client.lifecycle_event_id = "active", cause.id
    client.version += 1
    effects = {}
    for purchase in restoring:
        effect = LifecycleEvent(
            purchase_id=purchase.id,
            status="active",
            reason="client_reactivated",
            cause_id=cause.id,
            actor_id=principal.user_id,
            actor_name=principal.name,
        )
        session.add(effect)
        effects[purchase] = effect
    session.flush()
    if effects:
        apply_locked(
            session,
            PackagePurchase,
            {row: event.id for row, event in effects.items()},
            PackagePurchase.lifecycle_event_id,
            Uuid(),
            status="active",
        )
    apply_dates(session, principal, viewed.rows, "client_reactivation_date", bookings)
    session.flush()
    result = ClientReactivationState(id=client.id, version=client.version)
    session.add(
        ClientReactivationReceipt(
            request_key=key,
            request_sha256=digest,
            client_id=identity,
            previous=viewed.model_dump(mode="json"),
            result=result.model_dump(mode="json"),
            actor_id=principal.user_id,
            actor_name=principal.name,
        )
    )
    notify(session, principal, client)
    return result


def notify(session, principal, client):
    notice = Message(
        kind="client_status",
        title=f"{client.name} reactivated",
        body=f"Reactivated by {principal.name}",
        client_id=client.id,
        trainer_id=client.trainer_id,
        actor_id=principal.user_id,
        actor_name=principal.name,
    )
    session.add(notice)
    stage(session, notice, "restored")
    session.flush()
    # Keep the ORM notice visible to the Undo journal. Resolve all active
    # Trainer recipients in the INSERT instead of a separate lookup.
    recipient = select(
        func.gen_random_uuid(),
        literal(notice.id),
        StaffUser.id,
        case((StaffUser.id == principal.user_id, func.now())),
    ).where(
        (
            StaffUser.id.in_(client_trainer_users(client))
            | (StaffUser.role == "owner")
            | (StaffUser.id == principal.user_id)
        ),
        StaffUser.status == "active",
    )
    session.execute(
        insert(MessageReceipt.__table__).from_select(
            ["id", "message_id", "user_id", "read_at"], recipient
        )
    )


def apply_dates(session, principal, rows, kind, bookings):
    """Restore chronological positions within each purchase whose dates changed."""
    changes = {}
    for row in rows:
        if row.date == row.originalDate:
            continue
        booking = bookings[row.id]
        session.add(
            SessionEvent(
                session_id=booking.id,
                session_version=booking.version,
                kind=kind,
                old_date=booking.training_date,
                new_date=row.date,
                actor_id=principal.user_id,
                actor_name=principal.name,
            )
        )
        changes[booking] = row.date
    apply_locked(session, TrainingSession, changes, TrainingSession.training_date, Date())
    if changes:
        # The review locks all bookings, including completed sessions omitted
        # from the editable calendar. Their display positions count as well.
        affected = {booking.purchase_id for booking in changes}
        purchases = defaultdict(list)
        for booking in bookings.values():
            if booking.purchase_id in affected:
                purchases[booking.purchase_id].append(booking)
        for purchase in purchases.values():
            renumber_bookings(session, purchase)
