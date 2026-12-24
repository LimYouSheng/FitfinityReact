"""Small current-authority link and renewal-action context for one opened notice."""

from typing import Literal

from sqlalchemy import select

from app.api.schemas import Contract
from app.authorization import client_view_scope, session_scope
from app.models.media import ContentEntry
from app.models.people import Client, Trainer
from app.models.training import (
    Exercise,
    PackagePurchase,
    PackageTemplate,
    PackageTemplateRevision,
    TrainingSession,
)


class MessageLink(Contract):
    type: Literal["session", "client", "trainer", "exercise", "package", "content", "remuneration"]
    id: str
    label: str


class MessageContext(Contract):
    links: list[MessageLink]
    renewalClientVersion: int | None
    canDismissRenewal: bool


def context(session, principal, notice):
    links = []
    request = notice.request
    session_id = notice.sessionId or (request.session_id if request else None)
    client_ids = {
        value for value in [notice.clientId, request.client_id if request else None] if value
    }
    trainer_ids = {
        value
        for value in [
            notice.trainerId,
            request.trainer_id if request else None,
            request.replacement_trainer_id if request else None,
        ]
        if value
    }
    if session_id:
        row = session.scalar(
            select(TrainingSession).where(
                TrainingSession.id == session_id, session_scope(principal)
            )
        )
        if row:
            client = session.get(Client, row.client_id)
            links.append(
                MessageLink(
                    type="session",
                    id=str(row.id),
                    label=(
                        f"Session · {client.name} · {row.training_date:%d/%m/%Y}"
                        if row.training_date
                        else f"Open session · {client.name} · Date/time not set"
                    ),
                )
            )
            client_ids.add(row.client_id)
            # Keep historical recipients stable even when the booking changes hands.
            if not trainer_ids and notice.kind != "session_transfer":
                trainer_ids.add(row.trainer_id)
    if notice.kind != "session":
        for client in session.scalars(
            select(Client)
            .where(Client.id.in_(client_ids), client_view_scope(principal))
            .order_by(Client.id)
        ):
            links.append(
                MessageLink(type="client", id=str(client.id), label=f"Client · {client.name}")
            )
        trainer_query = select(Trainer).where(Trainer.id.in_(trainer_ids))
        if not principal.manages_operations:
            trainer_query = trainer_query.where(Trainer.id == principal.trainer_id)
        for trainer in session.scalars(trainer_query.order_by(Trainer.id)):
            links.append(
                MessageLink(type="trainer", id=str(trainer.id), label=f"Trainer · {trainer.name}")
            )
        if (
            notice.remunerationCycle
            and notice.trainerId
            and (
                principal.manages("remuneration")
                or (principal.role == "trainer" and notice.trainerId == principal.trainer_id)
            )
        ):
            links.insert(
                0,
                MessageLink(
                    type="remuneration",
                    id=f"{notice.remunerationCycle}/{notice.trainerId}",
                    label=f"Remuneration · {notice.remunerationCycle}",
                ),
            )
        if (
            notice.kind == "remuneration_batch"
            and notice.remunerationCycle
            and principal.manages("remuneration")
        ):
            links.insert(
                0,
                MessageLink(
                    type="remuneration", id=notice.remunerationCycle, label="View Remuneration"
                ),
            )
        if principal.manages_operations:
            for kind, identity, model, attribute in [
                ("exercise", notice.exerciseId, Exercise, "name"),
                ("content", notice.contentId, ContentEntry, "title"),
            ]:
                if identity and (row := session.get(model, identity)):
                    links.insert(
                        0,
                        MessageLink(
                            type=kind,
                            id=str(row.id),
                            label=f"{kind.title()} · {getattr(row, attribute)}",
                        ),
                    )
            if notice.packageId and session.get(PackageTemplate, notice.packageId):
                terms = session.scalar(
                    select(PackageTemplateRevision)
                    .where(PackageTemplateRevision.template_id == notice.packageId)
                    .order_by(PackageTemplateRevision.revision.desc())
                    .limit(1)
                )
                if terms:
                    links.insert(
                        0,
                        MessageLink(
                            type="package",
                            id=str(notice.packageId),
                            label=f"Package · {terms.name}",
                        ),
                    )
    renewal_version = None
    if (
        notice.kind == "renewal"
        and notice.renewalStatus == "active"
        and notice.clientId
        and notice.purchaseId
    ):
        purchase = session.get(PackagePurchase, notice.purchaseId)
        if (
            purchase
            and purchase.client_id == notice.clientId
            and (principal.manages_operations or purchase.trainer_id == principal.trainer_id)
        ):
            client = session.get(Client, notice.clientId)
            if client:
                renewal_version = client.version
    return MessageContext(
        links=links,
        renewalClientVersion=renewal_version,
        canDismissRenewal=renewal_version is not None,
    )
