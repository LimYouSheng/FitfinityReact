"""Directory contracts and scoped subject revision shared by list and direct reads."""

import hashlib
import json
from typing import Annotated, Literal
from uuid import UUID

from pydantic import Field, model_validator

from app.api.schemas import Contract, DirectorySnapshot, SessionInfo
from app.authorization import can_coach_client
from app.trainer_scope import trainer_scope


class DirectoryChoice(Contract):
    id: UUID
    name: str


class DirectoryScope(Contract):
    temporaryCover: bool = False
    coachingNotes: bool
    personalWrite: bool
    personalNameWrite: bool
    rates: bool
    ownAvailability: bool
    authority: Annotated[str, Field(pattern=r"^[0-9a-f]{64}$")]


def subject_scope(session, principal, resource, value, *, coaching=None):
    if resource == "trainers":
        return DirectoryScope(
            **trainer_scope(
                principal, value.trainers[0], email_corrections=value.trainerEmailCorrections
            )
        )
    record = value.clients[0]
    if coaching is None:
        coaching = can_coach_client(session, principal, record.id)
        if not coaching and principal.role == "trainer":
            from sqlalchemy import select

            from app.authorization import active_cover
            from app.models.people import Client

            coaching = bool(
                session.scalar(
                    select(Client.id).where(Client.id == record.id, active_cover(principal))
                )
            )
    granted = principal.role == "trainer" and any(
        t.id == principal.trainer_id and t.status == "active" and t.can_add_client
        for t in value.trainers
    )
    assigned = granted and (
        (
            record.intake_pending
            and not record.purchases
            and record.trainer_id == principal.trainer_id
        )
        or any(
            p.trainer_id == principal.trainer_id
            and p.status == "active"
            and p.used < p.total_sessions
            for p in record.purchases
        )
    )
    personal = record.status == "active" and (principal.manages_operations or assigned)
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
        temporaryCover=principal.role == "trainer"
        and coaching
        and not any(
            p.trainer_id == principal.trainer_id
            and p.status == "active"
            and p.used < p.total_sessions
            and p.start_date <= value.businessDate
            for p in record.purchases
        ),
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
    status: Literal["all", "active", "inactive", "pending"]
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


def subject_revision(resource, subject, value, scope):
    payload = [
        resource,
        str(subject),
        value.model_dump(mode="json", exclude={"serverAt"}),
        scope.model_dump(mode="json"),
    ]
    return hashlib.sha256(
        json.dumps(payload, sort_keys=True, separators=(",", ":")).encode()
    ).hexdigest()
