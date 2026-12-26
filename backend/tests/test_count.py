"""Shared count labels in package notices and exercise reports."""

from datetime import date
from types import SimpleNamespace

from app.api.notice_delivery import purchase_description
from app.count import quantity


def test_formatted_and_ranged_quantities_preserve_input():
    assert quantity(0, "session") == "0 sessions"
    assert quantity(1, "session") == "1 session"
    assert quantity(2, "session") == "2 sessions"
    assert quantity("01", "rep") == "01 rep"
    assert quantity("1.00", "round") == "1.00 round"
    assert quantity("1–3", "rep") == "1–3 reps"


def test_assigned_purchase_description_uses_both_singular_units():
    purchase = SimpleNamespace(
        total_sessions=1, validity_days=1, start_date=date(2026, 4, 5), end_date=date(2026, 4, 5)
    )
    principal = SimpleNamespace(name="Studio Owner", role="owner")
    message = purchase_description(principal, purchase, SimpleNamespace(name="Trainer"))
    assert message.splitlines()[0] == "1 session · 1 day"
