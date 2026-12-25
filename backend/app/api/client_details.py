"""Contact edits with separate authority for coaching notes and assessments."""

import hashlib
import json
import re
from datetime import date, datetime
from typing import Literal
from uuid import UUID
from zoneinfo import ZoneInfo

from pydantic import Field, StrictInt, StrictStr, field_validator, model_validator
from sqlalchemy import func, or_, select, text

from app.api.admin_supervision import supervised, supervised_recovery
from app.api.notice_delivery import changed_labels, copy_for
from app.api.schemas import Contract
from app.api.validation import valid_text
from app.auth.errors import AuthError
from app.authorization import client_write, conflict, require_client_management, unavailable
from app.models.api import ClientDetailReceipt
from app.models.communications import Message
from app.models.people import ClientPerson, StaffUser, Trainer
from app.models.training import CreditDebit, PackagePurchase

Country = Literal["+65", "+60", "+62", "+63", "+66", "+84", "+86", "+91", "+44", "+61"]


def client_birthday(value: date | None):
    if value is not None and value > datetime.now(ZoneInfo("Asia/Singapore")).date():
        raise ValueError("Choose a birthday on or before today")
    return value


def client_email(value: str):
    if not valid_text(value, 320):
        raise ValueError("Enter a valid email address")
    email = value.strip().lower()
    if email and (
        not valid_text(email, 320, required=True)
        or not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", email)
    ):
        raise ValueError("Enter a valid email address")
    return email


def client_note(value: str):
    if not valid_text(value, 10000, multiline=True):
        raise ValueError("Enter valid notes of up to 10000 characters")
    return value


class Phone(Contract):
    countryCode: Country
    number: StrictStr = Field(max_length=32)

    @model_validator(mode="after")
    def valid_phone(self):
        if not valid_text(self.number, 32):
            raise ValueError("Enter a valid phone number")
        self.number = self.number.strip()
        digits = re.sub(r"\D", "", self.number)
        if self.number and (
            not re.fullmatch(r"[0-9 ()-]+", self.number)
            or len(digits) < 6
            or len(self.countryCode) - 1 + len(digits) > 15
        ):
            raise ValueError("Enter a valid phone number")
        return self


class Emergency(Phone):
    name: StrictStr = Field(max_length=200)
    relationship: Literal[
        "", "Spouse", "Parent", "Sibling", "Child", "Partner", "Friend", "Guardian", "Other"
    ]

    @field_validator("name")
    @classmethod
    def valid_name(cls, value):
        if not valid_text(value, 200):
            raise ValueError("Enter a valid emergency contact name")
        return value.strip()


class PersonDetails(Contract):
    id: UUID
    expectedVersion: StrictInt = Field(ge=1)
    name: StrictStr = Field(min_length=1, max_length=200)
    email: StrictStr = Field(max_length=320)
    healthNotes: StrictStr | None = Field(default=None, max_length=10000)
    birthday: date | None
    gender: Literal["", "Female", "Male", "Other", "Prefer not to say"]
    phone: Phone
    emergencyContact: Emergency

    @field_validator("name")
    @classmethod
    def nonblank(cls, value):
        if not valid_text(value, 200, required=True):
            raise ValueError("A name is required")
        return value.strip()

    @field_validator("email")
    @classmethod
    def valid_email(cls, value):
        return client_email(value)

    @field_validator("healthNotes")
    @classmethod
    def valid_health_notes(cls, value):
        return None if value is None else client_note(value)

    @field_validator("birthday")
    @classmethod
    def valid_birthday(cls, value):
        return client_birthday(value)

    @field_validator("birthday", mode="before")
    @classmethod
    def exact_date(cls, value):
        if value is None or value == "":
            return None
        if not isinstance(value, str) or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value):
            raise ValueError("A calendar date is required")
        return value


class SaveClientDetails(Contract):
    expectedVersion: StrictInt = Field(ge=1)
    people: list[PersonDetails] = Field(min_length=1, max_length=2)
    remarks: StrictStr = Field(max_length=10000)
    genderPreference: Literal[
        "No gender preference", "Female trainer preferred", "Male trainer preferred"
    ]

    @field_validator("remarks")
    @classmethod
    def valid_remarks(cls, value):
        return client_note(value)


class PersonVersion(Contract):
    id: UUID
    version: int


class ClientDetailState(Contract):
    id: UUID
    version: int
    people: list[PersonVersion]


def receipt(session, principal, key):
    session.execute(text("SELECT pg_advisory_xact_lock(714602033)"))
    return session.scalar(
        select(ClientDetailReceipt).where(
            ClientDetailReceipt.actor_id == principal.user_id,
            ClientDetailReceipt.request_key == key,
        )
    )


@supervised_recovery("client.details")
def reconcile(session, principal, key):
    saved = receipt(session, principal, key)
    if saved is None:
        require_client_management(session, principal)
        raise unavailable()
    if not principal.manages_operations:
        client_write(session, principal, saved.client_id)
    return ClientDetailState.model_validate(saved.result)


@supervised(
    "clientDetails", "client.details", SaveClientDetails, receipt=receipt, target="client_id"
)
def save(session, principal, client_id, key, body):
    previous = receipt(session, principal, key)
    digest = hashlib.sha256(
        json.dumps(
            {"id": str(client_id), **body.model_dump(mode="json")},
            sort_keys=True,
            separators=(",", ":"),
        ).encode()
    ).hexdigest()
    if previous:
        if not principal.manages_operations:
            client_write(session, principal, previous.client_id)
        if previous.request_sha256 != digest:
            raise AuthError("idempotency_conflict", "Review this request before retrying.", 409)
        return ClientDetailState.model_validate(previous.result)
    client = client_write(session, principal, client_id)
    # The legacy request requires remarks, even when the directory redacts them.
    # A Trainer's contact save must never replace those private fields.
    if not principal.manages_operations and (
        body.remarks or any(person.healthNotes is not None for person in body.people)
    ):
        raise AuthError("forbidden", "Use the separate coaching notes editor.", 403)
    people = session.scalars(
        select(ClientPerson)
        .where(ClientPerson.client_id == client_id)
        .order_by(ClientPerson.position)
        .with_for_update()
    ).all()
    if (
        client.version != body.expectedVersion
        or len(people) != (2 if client.kind == "couple" else 1)
        or len(body.people) != len(people)
        or any(
            p.id != draft.id or p.version != draft.expectedVersion
            for p, draft in zip(people, body.people, strict=True)
        )
    ):
        raise conflict()
    notes_changed = False
    for person, draft in zip(people, body.people, strict=True):
        if draft.healthNotes is not None and draft.healthNotes.strip() != person.health_notes:
            person.health_notes = draft.healthNotes.strip()
            notes_changed = True
        person.name, person.email = draft.name, draft.email
        person.birthday, person.gender = draft.birthday, draft.gender
        person.phone_country_code, person.phone_number = draft.phone.countryCode, draft.phone.number
        person.emergency_name = draft.emergencyContact.name.strip()
        person.emergency_relationship = draft.emergencyContact.relationship
        person.emergency_country_code = draft.emergencyContact.countryCode
        person.emergency_number = draft.emergencyContact.number
        person.version += 1
    if notes_changed:
        # A couple's separately saved coaching note belongs to the account.
        # project_notes derives a summary only if that shared note has never been set.
        if client.kind == "individual":
            client.health_notes = people[0].health_notes
        from app.api.client_notes import audit

        audit(session, principal, client.id, "save")
    client.name = " & ".join(p.name for p in people)
    if len(client.name) > 400:
        raise AuthError("invalid_request", "The combined client name is too long.", 422)
    if principal.manages_operations:
        client.remarks = body.remarks
    labels = {
        key: "Emergency contact"
        for key in (
            "emergency_name",
            "emergency_number",
            "emergency_relationship",
            "emergency_country_code",
        )
    }
    labels.update(
        {"phone_number": "Phone", "phone_country_code": "Phone", "health_notes": "Health notes"}
    )
    changes = {name for row in [client, *people] for name in changed_labels(row, labels)}
    client.version += 1
    session.flush()
    result = ClientDetailState(
        id=client.id,
        version=client.version,
        people=[PersonVersion(id=p.id, version=p.version) for p in people],
    )
    session.add(
        ClientDetailReceipt(
            request_key=key,
            request_sha256=digest,
            client_id=client.id,
            result=result.model_dump(mode="json"),
            actor_id=principal.user_id,
            actor_name=principal.name,
        )
    )
    if changes:
        notify_saved(session, principal, client, "Changed · " + ", ".join(sorted(changes)))
    return result


def notify_saved(session, principal, client, body, *, kind="client_details", management=True):
    notice = Message(
        kind=kind,
        title=f"Client details saved: {client.name}"
        if kind == "client_details"
        else f"{body} · {client.name}",
        body=(body + "\n" if kind == "client_details" else "") + f"Updated by {principal.name}",
        client_id=client.id,
        trainer_id=client.trainer_id,
        actor_id=principal.user_id,
        actor_name=principal.name,
    )
    session.add(notice)
    session.flush()
    trainer_users = client_trainer_users(client)
    for user_id in session.scalars(
        select(StaffUser.id).where(
            StaffUser.status == "active",
            or_(
                StaffUser.id.in_(trainer_users),
                (
                    (StaffUser.role == "owner")
                    | ((StaffUser.role == "admin") & (StaffUser.id == principal.user_id))
                )
                if management
                else False,
            ),
        )
    ):
        session.add(copy_for(notice, user_id))


def client_trainer_users(client, frozen_ids=None):
    # Mirror the profile's distinct assignments. The legacy default is for intake only.
    used = (
        select(func.count(CreditDebit.id))
        .where(CreditDebit.purchase_id == PackagePurchase.id)
        .correlate(PackagePurchase)
        .scalar_subquery()
    )
    assigned = select(PackagePurchase.trainer_id).where(
        PackagePurchase.client_id == client.id,
        PackagePurchase.status == "active"
        if frozen_ids is None
        else PackagePurchase.id.in_(frozen_ids),
        used < PackagePurchase.total_sessions,
    )
    intake = (Trainer.id == client.trainer_id) & ~select(PackagePurchase.id).where(
        PackagePurchase.client_id == client.id
    ).exists()
    return select(Trainer.user_id).where(
        Trainer.status == "active", Trainer.id.in_(assigned) | intake
    )
