"""Commit the exact reviewed retained calendar and lifecycle, with immutable recovery."""

import hashlib
import json
from typing import Literal
from uuid import UUID

from pydantic import Field, StrictInt
from sqlalchemy import (
    ARRAY,
    Date,
    Integer,
    Uuid,
    bindparam,
    column,
    func,
    insert,
    literal,
    select,
    update,
)

from app.api.admin_supervision import supervised, supervised_recovery
from app.api.client_reactivation import ReactivationDates, prepare
from app.api.schemas import Contract
from app.api.session_mutation_journal import journal, remember_locked
from app.api.transaction_locks import transaction_lock
from app.auth.errors import AuthError
from app.authorization import conflict, unavailable
from app.models.api import ClientReactivationReceipt
from app.models.communications import Message, MessageReceipt, SessionEvent
from app.models.people import LifecycleEvent, StaffUser, Trainer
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
        body=f"{client.name} is active again and has returned to your assigned client list.",
        client_id=client.id,
        trainer_id=client.trainer_id,
        actor_id=principal.user_id,
        actor_name=principal.name,
    )
    session.add(notice)
    session.flush()
    # Keep the ORM notice visible to the Undo journal. Resolve its single
    # active Trainer recipient in the INSERT instead of a separate lookup.
    recipient = (
        select(func.gen_random_uuid(), literal(notice.id), StaffUser.id)
        .join_from(StaffUser, Trainer, Trainer.user_id == StaffUser.id)
        .where(Trainer.id == client.trainer_id, StaffUser.status == "active")
    )
    session.execute(
        insert(MessageReceipt.__table__).from_select(["id", "message_id", "user_id"], recipient)
    )


def apply_locked(session, model, changes, field, kind, **fixed):
    """Apply the locked rows with one version predicate per ID and refresh the identity map."""
    if not changes:
        return
    remember_locked(session, changes)
    if len(changes) == 1:
        row, value = next(iter(changes.items()))
        setattr(row, field.key, value)
        for name, data in fixed.items():
            setattr(row, name, data)
        row.version += 1
        return
    inputs = (
        func.unnest(
            bindparam("row_ids", [row.id for row in changes], type_=ARRAY(Uuid)),
            bindparam("prior_versions", [row.version for row in changes], type_=ARRAY(Integer)),
            bindparam("replacements", list(changes.values()), type_=ARRAY(kind)),
        )
        .table_valued(column("id", Uuid), column("version", Integer), column("replacement", kind))
        .render_derived()
    )
    command = (
        update(model)
        .where(model.id == inputs.c.id, model.version == inputs.c.version)
        .values({field: inputs.c.replacement, model.version: model.version + 1, **fixed})
        .returning(model)
        .execution_options(synchronize_session=False, populate_existing=True)
    )
    updated = session.scalars(command).all()
    if {row.id for row in updated} != {row.id for row in changes}:
        raise conflict()


def apply_dates(session, principal, rows, kind, bookings):
    """Apply only reviewed date changes, preserving all other booking terms."""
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
