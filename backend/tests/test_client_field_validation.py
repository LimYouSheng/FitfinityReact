"""Creation and optional edits share field checks before a transaction begins."""

from uuid import uuid4

import pytest
from pydantic import ValidationError

from app.api.client_creation import CreateClient
from app.api.client_details import PersonDetails
from app.api.client_matching import MatchedSlot, Preference, PurchaseRequest
from app.api.client_notes import NotePatch
from app.api.client_weekly_schedule import ClientWeeklySlot
from app.assessment_validation import validate_answers


def person():
    return {
        "name": "Example",
        "email": "",
        "birthday": "1992-02-29",
        "gender": "Other",
        "phone": {"countryCode": "+65", "number": "91234567"},
        "emergencyContact": {
            "countryCode": "+65",
            "number": "98765432",
            "name": "Contact",
            "relationship": "Friend",
        },
        "healthNotes": "",
    }


def test_creation_and_edits_reject_future_dates_control_text_and_invalid_phone():
    value = person()
    create = {"type": "Individual", "remarks": ""}
    for patch in [
        {"birthday": "9999-01-01"},
        {"name": "\u200b "},
        {"email": "x\x00@example.test"},
        {"phone": {"countryCode": "+65", "number": "１２３４５６７８"}},
        {"emergencyContact": {**value["emergencyContact"], "name": "x" * 201}},
        {"healthNotes": "bad\x01note"},
    ]:
        with pytest.raises(ValidationError):
            CreateClient(**create, people=[{**value, **patch, "assessments": []}])
        with pytest.raises(ValidationError):
            PersonDetails(id=uuid4(), expectedVersion=1, **{**value, **patch})


def test_optional_contact_edits_and_unicode_notes_keep_their_actual_limits():
    value = person()
    created = CreateClient(type="Individual", remarks="", people=[{**value, "assessments": []}])
    assert created.people[0].email == ""
    value["phone"]["number"] = ""
    value.update(birthday="", gender="")
    value["emergencyContact"].update(name="", number="", relationship="")
    edited = PersonDetails(id=uuid4(), expectedVersion=1, **value)
    assert edited.birthday is None and edited.emergencyContact.number == ""
    with pytest.raises(ValidationError):
        CreateClient(type="Individual", remarks="", people=[{**value, "assessments": []}])
    text = "🙂" * 9998 + "\n\t"
    assert NotePatch(remarks=text, healthNotes="").remarks == text
    for invalid in [text + "x", "text\x00"]:
        with pytest.raises(ValidationError):
            NotePatch(healthNotes=invalid)


def test_multiline_assessment_answers_allow_line_breaks_and_reject_control_only_text():
    schema = {
        "max_bytes": 65536,
        "fields": {"answer": {"type": "textarea", "max_length": 4000}},
    }
    valid = {"answer": "Free text\nnext line"}
    assert validate_answers(valid, schema, completed=True) == valid
    for text in ["\u200b", "bad\x01text"]:
        with pytest.raises(ValueError):
            validate_answers({"answer": text}, schema, completed=True)


def test_client_dates_and_clock_values_require_ascii_digits_and_valid_intervals():
    with pytest.raises(ValueError):
        PurchaseRequest.calendar_date("２０２７-01-02")
    for clock in ["1０:00", "10:0０", "24:00"]:
        with pytest.raises(ValidationError):
            ClientWeeklySlot(id=uuid4(), weekday=0, startsAt=clock, endsAt="12:00")
        with pytest.raises(ValidationError):
            Preference(days=["Monday"], **{"from": clock, "to": "12:00"})
        with pytest.raises(ValidationError):
            MatchedSlot(day="Monday", **{"from": clock, "to": "12:00"})
    with pytest.raises(ValidationError):
        MatchedSlot(day="Monday", **{"from": "12:00", "to": "12:00"})
