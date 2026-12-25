"""Explicit Admin creation input; protected roles and trainer fields are never accepted."""

import re
from datetime import date, datetime
from typing import Literal
from uuid import UUID
from zoneinfo import ZoneInfo

from pydantic import Field, StrictStr, ValidationInfo, field_validator, model_validator

from app.api.schemas import Contract
from app.api.validation import valid_text


def check_birthday(value):
    if value is not None and value > datetime.now(ZoneInfo("Asia/Singapore")).date():
        raise ValueError("Birthday cannot be in the future")
    return value


def check_qualifications(value):
    if not valid_text(value, 10000, multiline=True):
        raise ValueError("Invalid qualifications")
    return value


def contact_email(value):
    if not valid_text(value, 320, required=True):
        raise ValueError("Invalid email address")
    email = value.strip().lower()
    if not valid_text(email, 320) or not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", email):
        raise ValueError("Invalid email address")
    return email


def staff_email(value):
    """Reject empty domain labels only for newly chosen login addresses."""
    email = contact_email(value)
    if not all(email.split("@")[1].split(".")):
        raise ValueError("Invalid email address")
    return email


class StaffContact(Contract):
    name: StrictStr = Field(min_length=1, max_length=200)
    email: StrictStr = Field(min_length=3, max_length=320)
    phone_country_code: StrictStr = Field(pattern=r"^\+[1-9][0-9]{0,2}$")
    phone_number: StrictStr = Field(min_length=6, max_length=32)
    birthday: date
    gender: Literal["Female", "Male", "Other", "Prefer not to say"]

    @field_validator("name", "phone_number", mode="before")
    @classmethod
    def clean(cls, value, info: ValidationInfo):
        if not valid_text(value, 200 if info.field_name == "name" else 32, required=True):
            raise ValueError("Invalid contact value")
        return value.strip()

    _email = field_validator("email", mode="before")(contact_email)

    @field_validator("birthday", mode="before")
    @classmethod
    def birthday_text(cls, value):
        if not isinstance(value, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
            raise ValueError("Use an ISO birthday")
        return value

    @model_validator(mode="after")
    def contact(self):
        number = re.sub(r"\D", "", self.phone_number)
        if (
            not re.fullmatch(r"[0-9 ()-]+", self.phone_number)
            or len(number) < 6
            or len(self.phone_country_code[1:] + number) > 15
        ):
            raise ValueError("Invalid phone number")
        check_birthday(self.birthday)
        return self


class NewAdmin(StaffContact):
    _email = field_validator("email", mode="before")(staff_email)


class AdminCreated(Contract):
    id: UUID
    name: str
    email: str
    role: Literal["admin"]
    invitation: Literal["pending", "sending", "sent", "unknown"]
