"""Check the query types bound to the routes before any database access."""

from typing import get_type_hints

import pytest
from pydantic import TypeAdapter, ValidationError

from app.api import (
    portal_admins,
    portal_catalogue,
    portal_content,
    portal_directory,
    portal_inbox,
    portal_session_page,
)
from app.api.validation import valid_text


def test_shared_text_preserves_valid_unicode_and_multiline_content():
    assert valid_text("李🏋", 2, required=True)
    assert not valid_text("李🏋a", 2)
    assert valid_text("", 2)
    for value in (None, {}, " \u200b", "\x00", "\ud800", "a\nb", "a\tb"):
        assert not valid_text(value, 3, required=True)
    assert valid_text("a\r\nb\tc", 6, multiline=True)
    assert not valid_text("a\x00", 2, multiline=True)


@pytest.mark.parametrize(
    ("handler", "limit"),
    [
        (portal_directory.read_page, 400),
        (portal_admins.read_admins, 200),
        (portal_inbox.read_inbox, 100),
        (portal_session_page.read_page, 100),
        (portal_content.read_content, 180),
        (portal_catalogue.catalogue, 180),
    ],
)
def test_list_queries_reject_control_characters_and_preserve_the_limit(handler, limit):
    """BR-051 treats pasted tabs as search separators, never as exact filter values."""
    hints = get_type_hints(handler, include_extras=True)
    query = TypeAdapter(hints["query"])
    for valid in ("", "李" * limit, "A\tB", "A \t B", "🏋" * (limit - 2) + "\tB"):
        assert query.validate_python(valid) == valid

    controls = [chr(code) for code in (*range(32), *range(127, 160))]
    for control in controls:
        if control != "\t":
            with pytest.raises(ValidationError):
                query.validate_python(f"A{control}B")
    for invalid in ("a" * (limit + 1), "李" * (limit - 1) + "\tB"):
        with pytest.raises(ValidationError):
            query.validate_python(invalid)

    filters = {
        portal_directory.read_page: ("kind", "gender"),
        portal_admins.read_admins: ("gender",),
        portal_catalogue.catalogue: ("category",),
    }
    for field in filters.get(handler, ()):
        exact = TypeAdapter(hints[field])
        assert exact.validate_python("A B") == "A B"
        for control in controls:
            with pytest.raises(ValidationError):
                exact.validate_python(f"A{control}B")


def test_new_staff_addresses_reject_empty_domain_labels_without_blocking_existing_contacts():
    from app.api.email_changes import EmailRequest
    from app.api.owner_profile import ProfileSave
    from app.api.staff_schemas import NewAdmin

    details = dict(
        name="Staff",
        email="staff@studio..example",
        phone_country_code="+65",
        phone_number="91234567",
        birthday="1980-08-01",
        gender="Other",
    )
    ProfileSave(expectedVersion=1, details=details)
    with pytest.raises(ValidationError):
        NewAdmin(**details)
    with pytest.raises(ValidationError):
        EmailRequest(expectedVersion=1, email=details["email"])
    assert NewAdmin(**{**details, "email": "a@studio.example.sg"}).email == "a@studio.example.sg"
