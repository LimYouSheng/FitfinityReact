"""Bounded directory pages and direct records share the existing authorized projection."""

import hashlib
import json
from math import ceil
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Query, Request
from pydantic import Field, model_validator
from sqlalchemy import exists, func, select

from app.api import directory
from app.api.dependencies import authorized_transaction
from app.api.portal_snapshot import consistent_read
from app.api.renewal_policy import usable_purchase
from app.api.schemas import ERROR_RESPONSES, Contract, DirectorySnapshot, SessionInfo
from app.auth.errors import AuthError
from app.authorization import can_coach_client
from app.models.people import Client, ClientPerson, Trainer
from app.models.training import AssignmentEvent, PackagePurchase, TrainingSession
from app.trainer_scope import trainer_scope

router = APIRouter(prefix="/api/portal", tags=["Portal reads"], responses=ERROR_RESPONSES)
PAGE_SIZE = 10


class DirectoryChoice(Contract):
    id: UUID
    name: str


class DirectoryScope(Contract):
    coachingNotes: bool
    personalWrite: bool
    personalNameWrite: bool
    rates: bool
    ownAvailability: bool
    authority: Annotated[str, Field(pattern=r"^[0-9a-f]{64}$")]


def subject_scope(session, principal, resource, value):
    if resource == "trainers":
        return DirectoryScope(
            **trainer_scope(
                principal, value.trainers[0], email_corrections=value.trainerEmailCorrections
            )
        )
    record = value.clients[0]
    coaching = can_coach_client(session, principal, record.id)
    personal = principal.manages_operations and record.status == "active"
    facts = [
        str(principal.user_id),
        principal.role,
        str(principal.trainer_id),
        str(record.id),
        record.status,
        coaching,
        personal,
        sorted(
            (
                str(p.id),
                str(p.trainer_id),
                p.status,
                p.stage,
                p.start_date <= value.businessDate,
                p.used < p.total_sessions,
            )
            for p in record.purchases
        ),
    ]
    return DirectoryScope(
        coachingNotes=coaching,
        personalWrite=personal,
        personalNameWrite=personal,
        rates=False,
        ownAvailability=False,
        authority=hashlib.sha256(json.dumps(facts, separators=(",", ":")).encode()).hexdigest(),
    )


class DirectoryPage(Contract):
    identity: SessionInfo
    resource: Literal["clients", "trainers"]
    subject: UUID | None
    page: Annotated[int, Field(ge=1)]
    pageCount: Annotated[int, Field(ge=1)]
    total: Annotated[int, Field(ge=0)]
    query: str
    status: Literal["all", "active", "inactive"]
    kind: str
    gender: str
    trainer: UUID | None
    assigned: bool = Field(default=False, exclude_if=lambda value: not value)
    frequency: Literal[0, 1, 2] = Field(default=0, exclude_if=lambda value: value == 0)
    trainerChoices: list[DirectoryChoice]
    typeChoices: list[str]
    revision: Annotated[str, Field(pattern=r"^[0-9a-f]{64}$")] | None = None
    unchanged: bool = False
    scope: DirectoryScope | None = None
    value: DirectorySnapshot | None

    @model_validator(mode="after")
    def complete_subject(self):
        if self.subject:
            if (
                self.scope is None
                or self.revision is None
                or self.unchanged != (self.value is None)
            ):
                raise ValueError("Direct records require scoped complete representations")
        elif (
            self.scope is not None
            or self.revision is not None
            or self.unchanged
            or self.value is None
        ):
            raise ValueError("List pages must remain complete")
        return self


@router.get("/directory", response_model=DirectoryPage, operation_id="readPortalDirectoryPage")
@consistent_read
def read_page(
    request: Request,
    resource: Literal["clients", "trainers"],
    page: Annotated[int, Query(ge=1, le=100000)] = 1,
    subject: UUID | None = None,
    revision: Annotated[str | None, Query(pattern=r"^[0-9a-f]{64}$")] = None,
    query: Annotated[str, Query(max_length=100)] = "",
    status: Literal["all", "active", "inactive"] = "all",
    kind: Annotated[str, Query(max_length=100)] = "",
    gender: Annotated[str, Query(max_length=100)] = "",
    trainer: UUID | None = None,
    assigned: bool = False,
    frequency: Literal[0, 1, 2] = 0,
):
    if (assigned and (resource != "clients" or not trainer or subject)) or (
        frequency and not assigned
    ):
        raise AuthError("INVALID_REQUEST", "Choose a Trainer's assigned Client list.", 422)
    if revision and subject is None:
        raise AuthError(
            "INVALID_REQUEST", "Choose a direct record for conditional validation.", 422
        )
    if subject is not None and (page != 1 or query or status != "all" or kind or gender or trainer):
        raise AuthError("INVALID_REQUEST", "Open one directory record without list filters.", 422)
    if (resource == "clients" and (gender or kind not in {"", "Individual", "Couple"})) or (
        resource == "trainers" and trainer
    ):
        raise AuthError("INVALID_REQUEST", "Choose filters for this directory.", 422)
    with authorized_transaction(
        request, include_identity=True, require_binding=True, consistent_read=True
    ) as (
        session,
        principal,
        identity,
    ):
        if assigned and not principal.manages_operations:
            raise AuthError(
                "forbidden", "Assigned Client lists are available to Owner or Admin.", 403
            )
        if assigned and session.get(Trainer, trainer) is None:
            raise AuthError("not_found", "This Trainer is unavailable.", 404)
        clients = directory.client_records(principal)
        trainers = directory.trainer_records(principal)
        search = query.strip().lower()
        trainer_choices, type_choices = [], []
        if resource == "clients":
            assignment = select(PackagePurchase.id).where(
                PackagePurchase.client_id == Client.id, usable_purchase()
            )
            statement = clients
            if search:
                named_assignment = assignment.join(
                    Trainer, Trainer.id == PackagePurchase.trainer_id
                ).where(func.lower(Trainer.name).contains(search, autoescape=True))
                match = (
                    exists(
                        select(ClientPerson.id).where(
                            ClientPerson.client_id == Client.id,
                            func.lower(ClientPerson.email).contains(search, autoescape=True),
                        )
                    )
                    if assigned
                    else exists(named_assignment)
                )
                statement = statement.where(
                    func.lower(Client.name).contains(search, autoescape=True) | match
                )
            if kind:
                statement = statement.where(Client.kind == kind.lower())
            if assigned:
                statement = statement.where(
                    (Client.trainer_id == trainer)
                    | exists(
                        select(PackagePurchase.id).where(
                            PackagePurchase.client_id == Client.id,
                            PackagePurchase.trainer_id == trainer,
                        )
                    )
                    | exists(
                        select(TrainingSession.id).where(
                            TrainingSession.client_id == Client.id,
                            TrainingSession.trainer_id == trainer,
                        )
                    )
                    | exists(
                        select(AssignmentEvent.id).where(
                            AssignmentEvent.client_id == Client.id,
                            (AssignmentEvent.old_trainer_id == trainer)
                            | (AssignmentEvent.new_trainer_id == trainer),
                        )
                    )
                )
                if frequency:
                    statement = statement.where(
                        exists(
                            select(PackagePurchase.id).where(
                                PackagePurchase.client_id == Client.id,
                                PackagePurchase.stage == "current",
                                PackagePurchase.sessions_per_week == frequency,
                            )
                        )
                    )
            elif trainer:
                statement = statement.where(
                    exists(assignment.where(PackagePurchase.trainer_id == trainer))
                )
            options = (
                select(Trainer.id, Trainer.name)
                .join(PackagePurchase, PackagePurchase.trainer_id == Trainer.id)
                .where(
                    PackagePurchase.client_id.in_(clients.with_only_columns(Client.id)),
                    usable_purchase(),
                )
                .distinct()
                .order_by(Trainer.name, Trainer.id)
                .limit(directory.MAX_RECORDS + 1)
            )
            choices = [] if subject or assigned else session.execute(options).all()
            if len(choices) > directory.MAX_RECORDS:
                raise AuthError("directory_capacity", "Directory filters are unavailable.", 503)
            trainer_choices = [DirectoryChoice(id=row.id, name=row.name) for row in choices]
            entity = Client
        else:
            statement = trainers
            if search:
                statement = statement.where(
                    func.lower(Trainer.name).contains(search, autoescape=True)
                    | func.lower(Trainer.trainer_type).contains(search, autoescape=True)
                )
            if kind:
                statement = statement.where(Trainer.trainer_type == kind)
            if gender:
                statement = statement.where(Trainer.gender == gender)
            type_choices = (
                []
                if subject
                else sorted(
                    {
                        value
                        for value in directory.bounded(
                            session, trainers.with_only_columns(Trainer.trainer_type).distinct()
                        )
                        if value
                    }
                )
            )
            entity = Trainer
        if status != "all":
            statement = statement.where(entity.status == status)
        if subject:
            statement = statement.where(entity.id == subject)
        total = session.scalar(select(func.count()).select_from(statement.subquery()))
        if subject and total != 1:
            raise AuthError("not_found", "This record is unavailable for your account.", 404)
        page_count = max(1, ceil(total / PAGE_SIZE))
        current_page = min(page, page_count)
        ordering = [(entity.status != "active").asc()]
        if resource == "clients":
            first_start = (
                select(PackagePurchase.start_date)
                .where(PackagePurchase.client_id == Client.id)
                .order_by(
                    PackagePurchase.created_at, PackagePurchase.start_date, PackagePurchase.id
                )
                .limit(1)
                .scalar_subquery()
            )
            ordering.append(first_start.desc().nulls_last())
        ordering.extend([func.lower(entity.name), entity.name, entity.id])
        ids = list(
            session.scalars(
                statement.with_only_columns(entity.id)
                .order_by(*ordering)
                .offset((current_page - 1) * PAGE_SIZE)
                .limit(PAGE_SIZE)
            )
        )
        client_ids = ids if resource == "clients" else []
        trainer_ids = (
            ids
            if resource == "trainers"
            else list(session.scalars(select(Client.trainer_id).where(Client.id.in_(client_ids))))
        )
        if resource == "clients":
            trainer_ids.extend(
                session.scalars(
                    select(PackagePurchase.trainer_id)
                    .where(PackagePurchase.client_id.in_(client_ids))
                    .distinct()
                )
            )
        value = directory.snapshot(
            session,
            principal,
            client_ids=client_ids,
            trainer_ids=trainer_ids,
            include_packages=False,
            email_corrections=request.app.state.auth_settings.staff_email_corrections_enabled,
        )
        # The canonical projection hydrates by ID; retain the selected global page order.
        positions = {identity: index for index, identity in enumerate(ids)}
        getattr(value, resource).sort(key=lambda record: positions[record.id])
        scope = subject_scope(session, principal, resource, value) if subject else None
        fingerprint = None
        if subject:
            payload = [
                resource,
                str(subject),
                value.model_dump(mode="json", exclude={"serverAt"}),
                scope.model_dump(mode="json"),
            ]
            fingerprint = hashlib.sha256(
                json.dumps(payload, sort_keys=True, separators=(",", ":")).encode()
            ).hexdigest()
        unchanged = bool(subject and revision == fingerprint)
        return DirectoryPage(
            identity=identity,
            resource=resource,
            subject=subject,
            page=current_page,
            pageCount=page_count,
            total=total,
            query=query,
            status=status,
            kind=kind,
            gender=gender,
            trainer=trainer,
            assigned=assigned,
            frequency=frequency,
            trainerChoices=trainer_choices,
            typeChoices=type_choices,
            revision=fingerprint,
            unchanged=unchanged,
            scope=scope,
            value=None if unchanged else value,
        )
