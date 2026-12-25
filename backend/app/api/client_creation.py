"""Atomic client, people, assessments and first purchased schedule creation."""

import hashlib
import json
from datetime import date
from typing import Literal
from uuid import UUID

from pydantic import Field, StrictInt, StrictStr, field_validator, model_validator
from sqlalchemy import select, text

from app.alerts import stage
from app.api.admin_supervision import require_admin_access, supervised, supervised_recovery
from app.api.assessments import audit, safe_answers
from app.api.client_details import Emergency, Phone, client_birthday, client_email, client_note
from app.api.client_matching import MatchedSlot, Preference, PurchaseRequest
from app.api.notice_delivery import copy_for, purchase_description
from app.api.purchase_creation import persist_purchase, prepare_purchase
from app.api.schemas import Contract
from app.api.validation import valid_text
from app.assessment_persistence import create_assessment, save_assessment
from app.auth.errors import AuthError
from app.authorization import require_client_management, require_package_management, unavailable
from app.email_events import client_welcome
from app.models.api import ClientCreateReceipt
from app.models.communications import Message
from app.models.people import Client, ClientPerson, StaffUser
from app.persistence import add_client


class InitialAssessment(Contract):
    formId: StrictStr
    formVersion: StrictInt = Field(ge=1)
    assessmentDate: date
    answers: dict

    @field_validator("assessmentDate", mode="before")
    @classmethod
    def calendar_date(cls, value):
        return PurchaseRequest.calendar_date(value)


class NewPerson(Contract):
    name: StrictStr = Field(min_length=1, max_length=200)
    email: StrictStr = Field(default="", max_length=320)
    phone: Phone
    birthday: date
    gender: Literal["Female", "Male", "Other", "Prefer not to say"]
    emergencyContact: Emergency
    healthNotes: StrictStr = Field(max_length=10000)
    assessments: list[InitialAssessment] = Field(max_length=11)

    @field_validator("birthday", mode="before")
    @classmethod
    def calendar_date(cls, value):
        return PurchaseRequest.calendar_date(value)

    @model_validator(mode="after")
    def complete_person(self):
        if not valid_text(self.name, 200, required=True):
            raise ValueError("Enter a client name")
        self.name, self.email = self.name.strip(), client_email(self.email)
        client_birthday(self.birthday)
        client_note(self.healthNotes)
        if (
            not self.phone.number
            or not self.emergencyContact.number
            or not valid_text(self.emergencyContact.name, 200, required=True)
            or not self.emergencyContact.relationship
        ):
            raise ValueError("Complete the client phone and emergency contact")
        if len({a.formId for a in self.assessments}) != len(self.assessments):
            raise ValueError("Review each assessment once")
        return self


class CreateClient(PurchaseRequest):
    type: Literal["Individual", "Couple"]
    people: list[NewPerson] = Field(min_length=1, max_length=2)
    packageId: UUID | None = None
    packageVersion: StrictInt | None = Field(default=None, ge=1)
    startDate: date | None = None
    sessionsPerWeek: StrictInt | None = Field(default=None, ge=1, le=7)
    genderPreference: Literal["No gender preference"] = "No gender preference"
    clientPreferences: list[Preference] = Field(default_factory=list, max_length=100)
    trainerId: UUID | None = None
    trainerVersion: StrictInt | None = Field(default=None, ge=1)
    fixedWeeklySchedule: list[MatchedSlot] = Field(default_factory=list, max_length=7)

    @field_validator("startDate", mode="before")
    @classmethod
    def calendar_date(cls, value):
        return None if value is None else PurchaseRequest.calendar_date(value)

    remarks: StrictStr = Field(max_length=10000)

    @model_validator(mode="after")
    def people_and_cadence(self):
        client_note(self.remarks)
        if len(self.people) != (2 if self.type == "Couple" else 1):
            raise ValueError("Review every person's details")
        if len(" & ".join(p.name for p in self.people)) > 400:
            raise ValueError("Shorten the combined client name to 400 characters or fewer.")
        terms = (
            self.packageVersion,
            self.startDate,
            self.sessionsPerWeek,
            self.trainerId,
            self.trainerVersion,
        )
        if self.packageId is None:
            if (
                any(v is not None for v in terms)
                or self.clientPreferences
                or self.fixedWeeklySchedule
            ):
                raise ValueError("Review the complete package or leave it out")
            return self
        if (
            None in terms
            or not self.clientPreferences
            or len(self.fixedWeeklySchedule) != self.sessionsPerWeek
        ):
            raise ValueError("Review the complete weekly cadence")
        return self


class CreatedClient(Contract):
    id: UUID
    version: int
    purchaseId: UUID | None


def receipt(session, principal, key):
    require_client_management(session, principal)
    session.execute(text("SELECT pg_advisory_xact_lock(714602038)"))
    return session.scalar(
        select(ClientCreateReceipt).where(
            ClientCreateReceipt.actor_id == principal.user_id,
            ClientCreateReceipt.request_key == key,
        )
    )


@supervised_recovery("client.create")
def reconcile(session, principal, key):
    saved = receipt(session, principal, key)
    if saved is None:
        raise unavailable()
    return CreatedClient.model_validate(saved.result)


@supervised("clientCreation", "client.create", CreateClient, receipt=receipt, target=False)
@safe_answers
def create(session, principal, key, body):
    previous = receipt(session, principal, key)
    digest = hashlib.sha256(
        json.dumps(
            body.model_dump(mode="json", by_alias=True), sort_keys=True, separators=(",", ":")
        ).encode()
    ).hexdigest()
    if previous:
        if previous.request_sha256 != digest:
            raise AuthError("idempotency_conflict", "Review this request before retrying.", 409)
        return CreatedClient.model_validate(previous.result)
    if principal.role == "trainer" and (
        (body.packageId is not None and body.trainerId != principal.trainer_id)
        or any(person.healthNotes.strip() or person.assessments for person in body.people)
    ):
        raise AuthError(
            "forbidden", "Create clients for your own assignment without health records.", 403
        )
    if any(person.assessments for person in body.people):
        require_admin_access(session, principal, "assessments")
    if body.packageId is not None:
        require_admin_access(session, principal, "clientPackages")
        require_package_management(session, principal)
    prepared = prepare_purchase(session, body) if body.packageId is not None else None
    trainer = prepared.trainer if prepared else None
    people = [
        ClientPerson(
            name=p.name,
            email=p.email,
            birthday=p.birthday,
            gender=p.gender,
            phone_country_code=p.phone.countryCode,
            phone_number=p.phone.number,
            emergency_name=p.emergencyContact.name.strip(),
            emergency_relationship=p.emergencyContact.relationship,
            emergency_country_code=p.emergencyContact.countryCode,
            emergency_number=p.emergencyContact.number,
            health_notes=p.healthNotes.strip(),
        )
        for p in body.people
    ]
    client = add_client(
        session,
        Client(
            kind="couple" if body.type == "Couple" else "individual",
            name=" & ".join(p.name for p in people),
            trainer_id=trainer.id if trainer else principal.trainer_id,
            requires_intake=True,
            gender_preference=prepared.gender_preference if prepared else "any",
            remarks=body.remarks.strip(),
        ),
        people,
    )
    purchase = (
        persist_purchase(session, client, body, prepared, stage="current") if prepared else None
    )
    for person, draft in zip(people, body.people, strict=True):
        for assessment in draft.assessments:
            revision = create_assessment(
                session,
                person.id,
                assessment.formId,
                assessment.formVersion,
                principal.user_id,
                assessment.assessmentDate,
                assessment.answers,
            )
            save_assessment(
                session,
                revision.assessment_id,
                revision.revision,
                principal.user_id,
                assessment.assessmentDate,
                assessment.answers,
                event="completed",
            )
            audit(session, principal, person.id, "create", revision.assessment_id)
    if purchase:
        client_welcome(session, client, trainer, purchase)
    notify_created(session, principal, client, trainer, purchase)
    result = CreatedClient(
        id=client.id, version=client.version, purchaseId=purchase.id if purchase else None
    )
    session.add(
        ClientCreateReceipt(
            request_key=key,
            request_sha256=digest,
            client_id=client.id,
            result=result.model_dump(mode="json"),
            actor_id=principal.user_id,
            actor_name=principal.name,
        )
    )
    return result


def notify_created(session, principal, client, trainer, purchase):
    owners = session.scalars(
        select(StaffUser.id).where(StaffUser.role == "owner", StaffUser.status == "active")
    ).all()
    trainer_created = principal.role == "trainer"
    if principal.role == "admin" or (trainer_created and not purchase):
        owners.append(principal.user_id)
    terms = (
        purchase_description(principal, purchase, trainer)
        if purchase
        else (f"Package pending\nCreated by {principal.name} ({principal.role.title()})")
    )
    title = "New client and package" if purchase else "New client"
    notices = [
        (
            "client_created",
            f"{title} · {client.name}",
            terms,
            owners,
            "client_created" if trainer_created else None,
        )
    ]
    if purchase and trainer.user_id:
        personal = terms.split("\nPackage Trainer · ")[0]
        if trainer_created:
            personal = personal.rsplit("\n", 1)[0] + "\nYou added this package"
        notices.append(
            ("client_assignment", f"{title} · {client.name}", personal, [trainer.user_id], "client")
        )
    for kind, title, body, recipients, event in notices:
        notice = Message(
            kind=kind,
            title=title,
            body=body,
            client_id=client.id,
            trainer_id=client.trainer_id,
            actor_id=principal.user_id,
            actor_name=principal.name,
        )
        session.add(notice)
        stage(session, notice, event)
        session.flush()
        for user_id in recipients:
            session.add(copy_for(notice, user_id))
