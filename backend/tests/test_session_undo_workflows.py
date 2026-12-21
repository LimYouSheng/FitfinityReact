"""Compensation across real scheduling, assignment and lifecycle owners."""

from datetime import timedelta

import pytest
from sqlalchemy import func, select

from app.models.people import Client, LifecycleEvent, StaffUser, Trainer
from app.models.training import AssignmentEvent, CreditDebit, PackagePurchase, TrainingSession
from tests import test_client_assignment_save as assignment
from tests import test_client_deactivation_api as deactivation
from tests import test_client_reactivation_save as reactivation
from tests import test_session_booking_api as booking
from tests import test_session_postponement_api as postponement
from tests import test_trainer_reactivation as trainer_reactivation
from tests.test_client_assignment_review import replacement as replacement
from tests.test_session_postponement_api import future as future
from tests.test_session_undo_api import assert_retired, latest
from tests.test_staff_api import api as api

pytestmark = pytest.mark.database


@pytest.mark.parametrize("kind", ["booking", "postpone"])
def test_scheduling_preserves_ids_and_credits_without_undo(api, graph, domain_db, future, kind):
    with domain_db.transaction() as session:
        before = {
            row.id: (row.training_date, row.starts_at, row.ends_at, row.session_number, row.version)
            for row in session.scalars(select(TrainingSession))
        }
    if kind == "booking":
        result = booking.save(api, graph["session_id"], booking.payload(api, graph["session_id"]))
    else:
        result = postponement.save(api, graph, postponement.review(api, graph))
    assert result.status_code == 200, result.text
    mutation = latest(domain_db)
    assert_retired(api, mutation)
    with domain_db.transaction() as session:
        rows = session.scalars(select(TrainingSession)).all()
        assert {r.id for r in rows} == set(before)
        changed = session.get(TrainingSession, graph["session_id"])
        assert changed.version > before[changed.id][4]
        if kind == "booking":
            assert changed.starts_at.hour == 12
        else:
            assert changed.schedule_state == "open"
        assert session.scalar(select(func.count()).select_from(CreditDebit)) == 0


@pytest.mark.parametrize("reactivate", [False, True])
def test_client_lifecycle_preserves_cause_history_and_purchase_terms(
    api, graph, domain_db, reactivate
):
    with domain_db.transaction() as session:
        purchase = session.get(PackagePurchase, graph["purchase_id"])
        terms = (
            purchase.start_date,
            purchase.end_date,
            purchase.total_sessions,
            purchase.purchased_trainer_id,
        )
    result = deactivation.save(api, graph, deactivation.command(deactivation.review(api, graph)))
    assert result.status_code == 200, result.text
    if reactivate:
        result = reactivation.save(api, graph, reactivation.body(api, graph))
        assert result.status_code == 200, result.text
    mutation = latest(domain_db)
    assert_retired(api, mutation)
    with domain_db.transaction() as session:
        client, purchase = (
            session.get(Client, graph["client_id"]),
            session.get(PackagePurchase, graph["purchase_id"]),
        )
        assert client.status == purchase.status == ("active" if reactivate else "inactive")
        assert (
            purchase.start_date,
            purchase.end_date,
            purchase.total_sessions,
            purchase.purchased_trainer_id,
        ) == terms
        effect = session.get(LifecycleEvent, purchase.lifecycle_event_id)
        assert effect.cause_id == client.lifecycle_event_id
        assert effect.reason == ("client_reactivated" if reactivate else "client")
        assert session.scalar(select(func.count()).select_from(LifecycleEvent)) == (
            4 if reactivate else 2
        )


def test_assignment_preserves_original_history_without_undo(api, graph, domain_db, replacement):
    result = assignment.save(api, graph, assignment.payload(api, graph, replacement))
    assert result.status_code == 200, result.text
    mutation = latest(domain_db)
    assert_retired(api, mutation)
    attribution = api.get(f"/api/sessions/{graph['second_session_id']}/attribution")
    assert attribution.status_code == 200, attribution.text
    assert attribution.json()["original"]["id"] == str(graph["trainer_id"])
    assert attribution.json()["assigned"]["id"] == str(replacement)
    assert [
        (row["oldTrainerId"], row["newTrainerId"]) for row in attribution.json()["history"]
    ] == [
        (str(graph["trainer_id"]), str(replacement)),
    ]
    with domain_db.transaction() as session:
        assert session.get(Client, graph["client_id"]).trainer_id == replacement
        assert session.get(PackagePurchase, graph["purchase_id"]).trainer_id == replacement
        history = session.scalars(
            select(AssignmentEvent).order_by(AssignmentEvent.created_at)
        ).all()
        assert [(r.old_trainer_id, r.new_trainer_id) for r in history] == [
            (graph["trainer_id"], replacement),
        ]


def test_trainer_reactivation_preserves_account_identity_and_status_history(api, graph, domain_db):
    with domain_db.transaction() as session:
        for row in session.scalars(select(TrainingSession)):
            row.status = "cancelled"
    trainer_reactivation.deactivate(domain_db, graph)
    result = trainer_reactivation.save(api, graph)
    assert result.status_code == 200, result.text
    mutation = latest(domain_db)
    assert_retired(api, mutation)
    with domain_db.transaction() as session:
        trainer, user = (
            session.get(Trainer, graph["trainer_id"]),
            session.get(StaffUser, graph["user_id"]),
        )
        assert trainer.status == user.status == "active"
        assert trainer.user_id == user.id and trainer.version >= 3 and user.version >= 3
        assert session.scalar(select(func.count()).select_from(LifecycleEvent)) == 1


def test_weekly_edit_keeps_changed_slots(
    api, graph, domain_db, future, auth_settings, auth_service, fake_cognito
):
    from app.models.training import PurchaseScheduleSlot
    from tests import test_client_weekly_schedule as weekly
    from tests.test_staff_api import trainer_login

    with domain_db.transaction() as session:
        trainer = session.get(Trainer, graph["trainer_id"])
        trainer.approve_weekly_schedule = False
        trainer.approve_session_time = True
        before = {
            r.id: (r.weekday, r.starts_at, r.ends_at)
            for r in session.scalars(select(PurchaseScheduleSlot))
        }
    trainer_login(api, domain_db, graph, auth_settings, auth_service, fake_cognito)
    result = weekly.save(api, graph, weekly.payload(api, graph))
    assert result.status_code == 200 and result.json()["outcome"] == "applied", result.text
    mutation = latest(domain_db)
    assert_retired(api, mutation)
    with domain_db.transaction() as session:
        assert {
            r.id: (r.weekday, r.starts_at, r.ends_at)
            for r in session.scalars(select(PurchaseScheduleSlot))
        } != before


def test_trainer_deactivation_keeps_identity_and_replacement_bookings(
    api, graph, domain_db, replacement, future
):
    from tests import test_trainer_deactivation as deactivation

    result = deactivation.save(api, graph, deactivation.payload(api, graph, replacement))
    assert result.status_code == 200, result.text
    mutation = latest(domain_db)
    assert_retired(api, mutation)
    with domain_db.transaction() as session:
        trainer = session.get(Trainer, graph["trainer_id"])
        assert trainer.status == session.get(StaffUser, trainer.user_id).status == "inactive"
        assert trainer.user_id == graph["user_id"]
        assert all(r.trainer_id == replacement for r in session.scalars(select(TrainingSession)))
        assert session.scalar(select(func.count()).select_from(LifecycleEvent)) == 1


def test_neither_postponement_nor_rebooking_can_be_reversed(api, graph, domain_db, future):
    identity = graph["session_id"]
    with domain_db.transaction() as session:
        original = session.get(TrainingSession, identity).training_date
    assert postponement.save(api, graph, postponement.review(api, graph)).status_code == 200
    postponed = latest(domain_db)

    def available():
        return {
            row["undo"]["id"]
            for row in api.get("/api/messages").json()
            if row.get("undo") and row["undo"]["status"] == "available"
        }

    assert str(postponed) not in available()
    body = booking.payload(api, identity, date=(original + timedelta(days=1)).isoformat())
    assert booking.save(api, identity, body).status_code == 200
    rebooked = latest(domain_db)
    assert str(postponed) not in available()
    assert str(rebooked) not in available()
    assert_retired(api, postponed)
    assert_retired(api, rebooked)
