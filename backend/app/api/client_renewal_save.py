"""Add a reviewed future purchase without replacing the client's current settings."""

import hashlib
import json
from uuid import UUID

from pydantic import Field, StrictInt, model_validator
from sqlalchemy import select, text

from app.alerts import stage
from app.api.admin_supervision import supervised, supervised_recovery
from app.api.client_matching import MatchedSlot, PurchaseRequest
from app.api.client_renewal import RenewalMatchRequest, review
from app.api.purchase_creation import persist_purchase, prepare_purchase
from app.api.schemas import Contract
from app.auth.errors import AuthError
from app.authorization import conflict, require_package_management, unavailable
from app.email_events import package_notice
from app.models.api import ClientRenewalReceipt
from app.models.communications import Message, MessageReceipt
from app.models.people import Client, StaffUser, Trainer
from app.persistence import PersistenceConflict


class RenewPackage(PurchaseRequest):
    expected: str = Field(pattern=r"^[0-9a-f]{64}$")
    trainerId: UUID
    trainerVersion: StrictInt = Field(ge=1)
    fixedWeeklySchedule: list[MatchedSlot] = Field(min_length=1, max_length=7)

    @model_validator(mode="after")
    def complete_schedule(self):
        RenewalMatchRequest.model_validate(
            self.model_dump(mode="json", by_alias=True, exclude={"trainerVersion"})
        )
        if len(self.fixedWeeklySchedule) != self.sessionsPerWeek:
            raise ValueError("Review the complete weekly cadence")
        return self


class ClientRenewalState(Contract):
    id: UUID
    version: StrictInt = Field(ge=1)
    purchaseId: UUID


def receipt(session, principal, key):
    session.execute(text("SELECT pg_advisory_xact_lock(714602047)"))
    return session.scalar(
        select(ClientRenewalReceipt).where(
            ClientRenewalReceipt.actor_id == principal.user_id,
            ClientRenewalReceipt.request_key == key,
        )
    )


@supervised_recovery("client.purchase")
def reconcile(session, principal, key):
    require_package_management(session, principal)
    saved = receipt(session, principal, key)
    if saved is None:
        raise unavailable()
    return ClientRenewalState.model_validate(saved.result)


@supervised("clientPackages", "client.purchase", RenewPackage, receipt=receipt, target="identity")
def save(session, principal, identity, key, body):
    require_package_management(session, principal)
    if not principal.manages_operations and body.trainerId != principal.trainer_id:
        raise unavailable()
    saved = receipt(session, principal, key)
    digest = hashlib.sha256(
        json.dumps(
            {"id": str(identity), **body.model_dump(mode="json", by_alias=True)},
            sort_keys=True,
            separators=(",", ":"),
        ).encode()
    ).hexdigest()
    if saved:
        if saved.request_sha256 != digest:
            raise AuthError("idempotency_conflict", "Review this request before retrying.", 409)
        return ClientRenewalState.model_validate(saved.result)
    viewed = review(session, principal, identity, write=True)
    if viewed.expected != body.expected:
        raise conflict()
    if body.startDate < viewed.minimumStartDate:
        raise AuthError("invalid_request", "Choose a future availability date.", 422)
    client = session.get(Client, identity)
    prepared = prepare_purchase(session, body)
    try:
        purchase = persist_purchase(
            session, client, body, prepared, stage="current" if viewed.package is None else "queued"
        )
    except PersistenceConflict:
        raise conflict() from None
    package_notice(session, purchase, f"package.added:{purchase.id}")
    notify(session, principal, client, purchase)
    result = ClientRenewalState(id=client.id, version=client.version, purchaseId=purchase.id)
    session.add(
        ClientRenewalReceipt(
            request_key=key,
            request_sha256=digest,
            client_id=client.id,
            purchase_id=purchase.id,
            result=result.model_dump(mode="json"),
            actor_id=principal.user_id,
            actor_name=principal.name,
        )
    )
    return result


def notify(session, principal, client, purchase):
    recipient = purchase.trainer_id
    trainer = session.get(Trainer, recipient)
    owners = session.scalars(
        select(StaffUser.id).where(
            StaffUser.role == "owner",
            StaffUser.status == "active",
        )
    ).all()
    notice = Message(
        kind="saved_edit",
        title=f"Package added · {client.name}",
        body=f"{purchase.total_sessions} session{'s' if purchase.total_sessions != 1 else ''} · "
        f"{purchase.validity_days} days\n"
        f"{purchase.start_date:%d/%m/%Y} – {purchase.end_date:%d/%m/%Y}\n"
        f"Added by {principal.name}",
        client_id=client.id,
        trainer_id=recipient,
        actor_id=principal.user_id,
        actor_name=principal.name,
    )
    session.add(notice)
    stage(session, notice, "package")
    session.flush()
    for user_id in set(owners + ([trainer.user_id] if trainer.user_id else [])):
        session.add(MessageReceipt(message_id=notice.id, user_id=user_id))
