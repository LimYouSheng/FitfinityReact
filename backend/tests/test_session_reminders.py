"""Exercise scheduled delivery against isolated PostgreSQL, with no external mail."""

from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from datetime import UTC, datetime, time, timedelta
from threading import Barrier
from unittest.mock import Mock

import pytest
from sqlalchemy import select

from app.database import Database
from app.email_delivery import dispatch_one
from app.email_provider import DeliveryFailure
from app.email_templates import html_body
from app.models.email_delivery import EmailDelivery
from app.models.people import Client, ClientPerson
from app.models.training import TrainingSession
from app.persistence import add_client, add_purchase
from tests.domain_fixtures import person, purchase_parts
from tests.test_client_reactivation_review import deactivate
from tests.test_client_renewal_review import another_trainer
from tests.test_open_sessions import make_open
from tests.test_staff_api import api as api

pytestmark = pytest.mark.database


@pytest.fixture
def evening(graph, domain_db):
    domain_db.sessions.configure(info={"transactional_email_enabled": True})
    return datetime.combine(graph["start_date"] - timedelta(days=1), time(10), UTC)


def test_first_evening_tick_uses_singapore_date_and_sends_once(domain_db, graph, evening):
    provider = Mock()
    provider.send.return_value = "accepted"
    assert dispatch_one(domain_db, provider, now=evening - timedelta(seconds=1)) is None
    provider.send.assert_not_called()
    result = dispatch_one(domain_db, provider, now=evening)
    assert result and result["state"] == "accepted"
    assert dispatch_one(domain_db, provider, now=evening + timedelta(minutes=1)) is None
    provider.send.assert_called_once()
    recipient, content, _ = provider.send.call_args.args
    assert recipient == "client@example.test"
    assert content.subject == "Your OneFitfinity session is tomorrow"
    assert content.text == (
        "Hi Client One,\n\nYour training session is tomorrow.\n\n"
        f"Date: {graph['start_date']:%d/%m/%Y}\nTime: 10:00 – 11:00 SGT\n"
        "Trainer: Trainer One\n\nOneFitfinity\n"
    )


@pytest.mark.parametrize("case", ["disabled", "open", "cancelled", "missing", "midnight"])
def test_no_unwanted_reminder(domain_db, graph, evening, case):
    if case == "disabled":
        domain_db.sessions.configure(info={"transactional_email_enabled": False})
    with domain_db.transaction() as session:
        if case == "open":
            make_open(session, graph["session_id"])
        elif case == "cancelled":
            session.get(TrainingSession, graph["session_id"]).status = "cancelled"
        elif case == "missing":
            session.scalar(select(ClientPerson)).email = ""
        elif case == "midnight":
            evening += timedelta(hours=6)
    provider = Mock()
    assert dispatch_one(domain_db, provider, now=evening) is None
    provider.send.assert_not_called()
    with domain_db.transaction() as session:
        assert session.scalar(select(EmailDelivery)) is None


def test_moved_session_uses_new_evening_and_current_details(domain_db, graph, evening):
    with domain_db.transaction() as session:
        booking = session.get(TrainingSession, graph["session_id"])
        booking.training_date += timedelta(days=1)
        booking.starts_at, booking.ends_at = time(14), time(15)
        cover = another_trainer(session)
        cover.name = "Coach <One>"
        booking.trainer_id = cover.id
        session.scalar(select(ClientPerson)).email = "new@example.test"
    provider = Mock()
    provider.send.return_value = "accepted"
    assert dispatch_one(domain_db, provider, now=evening) is None
    moved = evening + timedelta(days=1, hours=5, minutes=59)
    assert dispatch_one(domain_db, provider, now=moved)["state"] == "accepted"
    recipient, content, _ = provider.send.call_args.args
    assert recipient == "new@example.test"
    assert "14:00 – 15:00 SGT" in content.text
    assert "Coach &lt;One&gt;" in html_body(content)
    with domain_db.transaction() as session:
        session.scalar(select(ClientPerson)).email = "again@example.test"
    assert dispatch_one(domain_db, provider, now=moved) is None
    provider.send.assert_called_once()


def test_couple_get_separate_private_envelopes(domain_db, graph, evening):
    with domain_db.transaction() as session:
        first, second = person("Alice"), person("Bob")
        first.email, second.email = "alice@example.test", "bob@example.test"
        client = add_client(
            session,
            Client(kind="couple", name="Alice and Bob", trainer_id=graph["trainer_id"]),
            [first, second],
        )
        purchase, slots, preferences, bookings = purchase_parts(
            graph, graph["start_date"] + timedelta(days=1), client_id=client.id, stage="current"
        )
        add_purchase(session, purchase, slots, preferences, bookings, expected_client_version=1)
        # One invalid historical contact must not stall other recipients.
        session.scalar(
            select(ClientPerson).where(ClientPerson.client_id == graph["client_id"])
        ).email = "bad@example.test\nextra"
        row = session.get(TrainingSession, graph["session_id"])
        row.training_date += timedelta(days=1)
        row.starts_at, row.ends_at = time(8), time(9)
    provider = Mock()
    provider.send.return_value = "accepted"
    tick = evening + timedelta(days=1)
    for name, other in [("Alice", "Bob"), ("Bob", "Alice")]:
        assert dispatch_one(domain_db, provider, now=tick)["state"] == "accepted"
        recipient, content, _ = provider.send.call_args.args
        assert recipient == f"{name.lower()}@example.test"
        assert content.text.startswith(f"Hi {name},") and other not in content.text
    assert dispatch_one(domain_db, provider, now=tick) is None
    assert provider.send.call_count == 2


@pytest.mark.parametrize("change", ["none", "postponed", "contact", "time", "midnight"])
def test_throttle_rechecks_delivery_before_retry(domain_db, graph, evening, change):
    provider = Mock()
    provider.send.side_effect = [DeliveryFailure("retry", "ses_throttled"), "accepted"]
    first = dispatch_one(domain_db, provider, now=evening)
    assert first["state"] == "pending"
    assert dispatch_one(domain_db, provider, now=evening + timedelta(minutes=1)) is None
    with domain_db.transaction() as session:
        if change == "postponed":
            make_open(session, graph["session_id"])
        elif change == "contact":
            session.scalar(select(ClientPerson)).email = "other@example.test"
        elif change == "time":
            session.get(TrainingSession, graph["session_id"]).starts_at = time(10, 30)
    tick = evening + timedelta(minutes=360 if change == "midnight" else 2)
    outcome = dispatch_one(domain_db, provider, now=tick)
    assert first["id"] == outcome["id"]
    if change == "none":
        assert outcome["state"] == "accepted"
        assert provider.send.call_count == 2
    else:
        assert outcome["state"] == "failed"
        provider.send.assert_called_once()
        with domain_db.transaction() as session:
            delivery = session.scalar(select(EmailDelivery))
            assert delivery.error_code == "reminder_superseded" and delivery.attempts == 1


@pytest.fixture
def other_worker(database_settings):
    # Each worker uses its own single-connection pool, as in separate invocations.
    with closing(Database(database_settings)) as worker:
        worker.sessions.configure(info={"transactional_email_enabled": True})
        yield worker


def test_concurrent_ticks_and_uncertain_result_cannot_duplicate(domain_db, other_worker, evening):
    provider = Mock()
    provider.send.side_effect = DeliveryFailure("unknown", "transport")
    ready = Barrier(2)

    def tick(worker):
        ready.wait(timeout=5)
        return dispatch_one(worker, provider, now=evening)

    with ThreadPoolExecutor(max_workers=2) as pool:
        outcomes = [pool.submit(tick, worker) for worker in (domain_db, other_worker)]
        assert [r["state"] for f in outcomes if (r := f.result())] == ["unknown"]
    assert dispatch_one(domain_db, provider, now=evening + timedelta(minutes=30)) is None
    provider.send.assert_called_once()


def test_queued_package_with_planned_session(domain_db, graph, evening, future_purchase):
    _, bookings = future_purchase
    with domain_db.transaction() as session:
        booking = session.get(TrainingSession, bookings[0])
        booking.status = "planned"
    provider = Mock()
    provider.send.return_value = "accepted"
    tick = evening + timedelta(days=90)
    assert dispatch_one(domain_db, provider, now=tick)["state"] == "accepted"
    provider.send.assert_called_once()


def test_retained_booking_of_inactive_client_is_skipped(api, graph, domain_db, evening):
    deactivate(api, graph)
    provider = Mock()
    assert dispatch_one(domain_db, provider, now=evening) is None
    provider.send.assert_not_called()


def test_edit_in_progress_defers_reminder_until_commit(domain_db, other_worker, graph, evening):
    provider = Mock()
    provider.send.return_value = "accepted"
    with other_worker.transaction() as session:
        booking = session.get(TrainingSession, graph["session_id"], with_for_update=True)
        booking.starts_at = time(10, 15)
        assert dispatch_one(domain_db, provider, now=evening) is None
        provider.send.assert_not_called()
    outcome = dispatch_one(domain_db, provider, now=evening + timedelta(minutes=1))
    assert outcome["state"] == "accepted"
    assert "10:15 – 11:00 SGT" in provider.send.call_args.args[1].text
