"""Restore one reviewed purchase without changing other purchase or client lifecycle state."""

import hashlib
import json
from typing import Literal
from uuid import UUID

from pydantic import Field, StrictInt
from sqlalchemy import select

from app.api.admin_supervision import supervised, supervised_recovery
from app.api.client_reactivation import ReactivationDates, prepare
from app.api.client_reactivation_save import apply_dates
from app.api.package_notice import package_notice
from app.api.schemas import Contract
from app.api.transaction_locks import transaction_lock
from app.auth.errors import AuthError
from app.authorization import conflict, require_package_management, unavailable
from app.models.api import PackageReactivationReceipt
from app.models.people import LifecycleEvent, StaffUser, Trainer


class PackageReactivationState(Contract):
    id: UUID
    version: StrictInt = Field(ge=1)
    packageId: UUID
    status: Literal["active"] = "active"


def receipt(session, principal, key):
    transaction_lock(session, 714602048)
    return session.scalar(
        select(PackageReactivationReceipt).where(
            PackageReactivationReceipt.actor_id == principal.user_id,
            PackageReactivationReceipt.request_key == key,
        )
    )


@supervised_recovery("purchase.reactivate")
def reconcile(session, principal, key):
    require_package_management(session, principal)
    saved = receipt(session, principal, key)
    if saved is None:
        raise unavailable()
    return PackageReactivationState.model_validate(saved.result)


@supervised(
    "clientPackages",
    "purchase.reactivate",
    ReactivationDates,
    receipt=receipt,
    target=("identity", "purchase_id"),
)
def save(session, principal, identity, purchase_id, key, body):
    require_package_management(session, principal)
    saved = receipt(session, principal, key)
    digest = hashlib.sha256(
        json.dumps(
            {"id": str(identity), "packageId": str(purchase_id), **body.model_dump(mode="json")},
            sort_keys=True,
        ).encode()
    ).hexdigest()
    if saved:
        if saved.request_sha256 != digest:
            raise AuthError("idempotency_conflict", "Review this request before retrying.", 409)
        return PackageReactivationState.model_validate(saved.result)
    viewed, client, restoring, bookings = prepare(
        session, principal, identity, body, write=True, package_id=purchase_id
    )
    if viewed.packageError or any(row.error for row in viewed.rows):
        raise conflict()
    (purchase,) = restoring
    effect = LifecycleEvent(
        purchase_id=purchase_id,
        status="active",
        reason="owner",
        actor_id=principal.user_id,
        actor_name=principal.name,
    )
    session.add(effect)
    session.flush()
    purchase.status, purchase.lifecycle_event_id = "active", effect.id
    purchase.version += 1
    client.version += 1
    apply_dates(session, principal, viewed.rows, "package_reactivation_date", bookings)
    session.flush()
    result = PackageReactivationState(id=identity, version=client.version, packageId=purchase_id)
    session.add(
        PackageReactivationReceipt(
            request_key=key,
            request_sha256=digest,
            client_id=identity,
            purchase_id=purchase_id,
            previous=viewed.model_dump(mode="json"),
            result=result.model_dump(mode="json"),
            actor_id=principal.user_id,
            actor_name=principal.name,
        )
    )
    notify(session, principal, client, purchase)
    return result


def notify(session, principal, client, purchase):
    trainer_user = (
        select(Trainer.user_id).where(Trainer.id == purchase.trainer_id).scalar_subquery()
    )
    recipients = select(StaffUser.id).where(
        ((StaffUser.role == "owner") & (StaffUser.status == "active"))
        | (StaffUser.id == trainer_user)
        | (StaffUser.id == principal.user_id)
    )
    package_notice(
        session,
        recipients,
        event="restored",
        kind="package_updated",
        purchase_id=purchase.id,
        title=f"Package reactivated · {client.name}",
        body="Credits and expiry remain unchanged.\nDeleted sessions were not restored.\n"
        f"Reactivated by {principal.name} · Valid until {purchase.end_date:%d/%m/%Y}",
        client_id=client.id,
        trainer_id=purchase.trainer_id,
        actor_id=principal.user_id,
        actor_name=principal.name,
    )
