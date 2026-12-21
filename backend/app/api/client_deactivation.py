"""Reviewed client deactivation freezes active purchases and retains all training history."""

import hashlib
import json
from typing import Literal
from uuid import UUID

from pydantic import Field, StrictInt, model_validator
from sqlalchemy import Uuid, select

from app.alerts import stage
from app.api.admin_supervision import supervised, supervised_recovery
from app.api.client_details import client_trainer_users
from app.api.directory import bounded
from app.api.locked_updates import apply_locked
from app.api.notice_delivery import copy_for
from app.api.schemas import Contract
from app.api.session_mutation_journal import journal, remember_locked
from app.api.transaction_locks import transaction_lock
from app.auth.errors import AuthError
from app.authorization import conflict, unavailable
from app.models.api import ClientDeactivationReceipt
from app.models.communications import Message
from app.models.people import Client, LifecycleEvent, StaffUser
from app.models.training import PackagePurchase


class PurchaseReview(Contract):
    id: UUID
    version: StrictInt = Field(ge=1)
    status: Literal["active", "inactive"]


class PurchaseLabel(PurchaseReview):
    name: str


class DeactivationReview(Contract):
    id: UUID
    version: StrictInt = Field(ge=1)
    name: str
    trainerId: UUID | None
    purchases: list[PurchaseLabel] = Field(max_length=2000)


class DeactivateClient(Contract):
    expectedVersion: StrictInt = Field(ge=1)
    expectedTrainerId: UUID | None
    purchases: list[PurchaseReview] = Field(max_length=2000)

    @model_validator(mode="after")
    def distinct_purchases(self):
        if self.expectedTrainerId is None and self.purchases:
            raise ValueError("Purchased packages require a trainer")
        if len({p.id for p in self.purchases}) != len(self.purchases):
            raise ValueError("Review each purchase once")
        return self


class DeactivationState(Contract):
    id: UUID
    version: StrictInt = Field(ge=1)
    status: Literal["inactive"] = "inactive"


def allowed(principal):
    principal.operations()


def target(session, identity, *, write=False):
    client = session.scalar(
        select(Client).where(Client.id == identity).with_for_update(read=not write)
    )
    if client is None:
        raise unavailable()
    purchases = bounded(
        session,
        select(PackagePurchase)
        .where(PackagePurchase.client_id == identity)
        .order_by(PackagePurchase.id)
        .with_for_update(read=not write),
    )
    return client, purchases


def review(session, principal, identity):
    allowed(principal)
    client, purchases = target(session, identity)
    if client.status != "active":
        raise conflict()
    return DeactivationReview(
        id=client.id,
        version=client.version,
        name=client.name,
        trainerId=client.trainer_id,
        purchases=[
            PurchaseLabel(id=p.id, version=p.version, status=p.status, name=p.name)
            for p in purchases
        ],
    )


def receipt(session, principal, key):
    transaction_lock(session, 714602043)
    return session.scalar(
        select(ClientDeactivationReceipt).where(
            ClientDeactivationReceipt.actor_id == principal.user_id,
            ClientDeactivationReceipt.request_key == key,
        )
    )


@supervised_recovery("client.deactivate")
def reconcile(session, principal, key):
    allowed(principal)
    saved = receipt(session, principal, key)
    if saved is None:
        raise unavailable()
    return DeactivationState.model_validate(saved.result)


@supervised(
    "clientLifecycle", "client.deactivate", DeactivateClient, receipt=receipt, target="identity"
)
@journal("client.deactivate")
def save(session, principal, identity, key, body):
    allowed(principal)
    saved = receipt(session, principal, key)
    canonical = body.model_dump(mode="json")
    canonical["purchases"] = sorted(canonical["purchases"], key=lambda p: p["id"])
    digest = hashlib.sha256(
        json.dumps(
            {"id": str(identity), **canonical}, sort_keys=True, separators=(",", ":")
        ).encode()
    ).hexdigest()
    if saved:
        if saved.request_sha256 != digest:
            raise AuthError("idempotency_conflict", "Review this request before retrying.", 409)
        return DeactivationState.model_validate(saved.result)
    client, purchases = target(session, identity, write=True)
    expected = {p.id: (p.version, p.status) for p in body.purchases}
    current = {p.id: (p.version, p.status) for p in purchases}
    if (
        client.status != "active"
        or client.version != body.expectedVersion
        or client.trainer_id != body.expectedTrainerId
        or expected != current
    ):
        raise conflict()
    previous = {
        "client": {
            "id": str(client.id),
            "version": client.version,
            "status": client.status,
            "lifecycleEventId": str(client.lifecycle_event_id)
            if client.lifecycle_event_id
            else None,
        },
        "purchases": [
            {
                "id": str(p.id),
                "version": p.version,
                "status": p.status,
                "lifecycleEventId": str(p.lifecycle_event_id) if p.lifecycle_event_id else None,
            }
            for p in purchases
        ],
    }
    remember_locked(session, [client])
    cause = LifecycleEvent(
        client_id=identity,
        status="inactive",
        reason="owner",
        actor_id=principal.user_id,
        actor_name=principal.name,
    )
    session.add(cause)
    session.flush()
    client.status, client.lifecycle_event_id = "inactive", cause.id
    client.version += 1
    effects = {}
    for purchase in purchases:
        if purchase.status == "inactive":
            continue
        effect = LifecycleEvent(
            purchase_id=purchase.id,
            status="inactive",
            reason="client",
            cause_id=cause.id,
            actor_id=principal.user_id,
            actor_name=principal.name,
        )
        session.add(effect)
        effects[purchase] = effect
    session.flush()
    apply_locked(
        session,
        PackagePurchase,
        {p: effect.id for p, effect in effects.items()},
        PackagePurchase.lifecycle_event_id,
        Uuid(),
        status="inactive",
    )
    session.flush()
    result = DeactivationState(id=client.id, version=client.version)
    session.add(
        ClientDeactivationReceipt(
            request_key=key,
            request_sha256=digest,
            client_id=identity,
            previous=previous,
            result=result.model_dump(mode="json"),
            actor_id=principal.user_id,
            actor_name=principal.name,
        )
    )
    notify(session, principal, client, [p.id for p in effects])
    return result


def notify(session, principal, client, affected):
    owner = (StaffUser.role == "owner") | (StaffUser.id == principal.user_id)
    assigned = StaffUser.id.in_(client_trainer_users(client, affected))
    users = session.execute(
        select(StaffUser.id, owner, assigned).where(StaffUser.status == "active", owner | assigned)
    ).all()
    deliveries = []
    for body, recipients in [
        (
            f"{client.name} has been deactivated by {principal.name} "
            "and remains available for viewing.",
            [uid for uid, _, is_trainer in users if is_trainer],
        ),
        (
            f"Deactivated by {principal.name}. The client and their packages are inactive. "
            "Retained sessions, credits and history are unchanged.",
            [uid for uid, is_owner, _ in users if is_owner],
        ),
    ]:
        if not recipients:
            continue
        notice = Message(
            kind="client_status",
            title=f"{client.name} deactivated",
            body=body,
            client_id=client.id,
            trainer_id=client.trainer_id,
            actor_id=principal.user_id,
            actor_name=principal.name,
        )
        session.add(notice)
        stage(session, notice, "deactivated")
        deliveries.append((notice, recipients))
    session.flush()
    for notice, recipients in deliveries:
        for user_id in recipients:
            session.add(copy_for(notice, user_id))
