"""Undo restores current projections while preserving original immutable evidence."""

from uuid import uuid4

import pytest
from sqlalchemy import func, select

from app.models.api import SessionHandoffReceipt, SessionPlanReceipt
from app.models.communications import ChangeRequest, RequestEvent
from app.models.training import ExercisePlanItem, ExerciseResultRevision, TrainingSession
from tests import test_previous_session_plan_api as copy_plan
from tests import test_request_resolution as resolution
from tests import test_session_handoffs_api as handoff
from tests import test_session_outcomes_api as outcome
from tests.test_session_postponement_api import future as future
from tests.test_session_undo_api import assert_retired, latest
from tests.test_staff_api import api as api

pytestmark = pytest.mark.database


def test_outcome_keeps_measurement_identity_and_revisions_without_messages_or_undo(
    api, graph, domain_db
):
    identity, plan = outcome.setup_plan(api, graph)
    before = api.get("/api/messages").json()
    first = outcome.save(
        api, identity, outcome.review(api, identity), [outcome.measurement(plan, 20)]
    )
    assert first.status_code == 200, first.text
    second = outcome.save(
        api,
        identity,
        outcome.review(api, identity),
        [outcome.measurement(plan, 35)],
        comments="Later measurement",
    )
    assert second.status_code == 200, second.text
    assert latest(domain_db) is None
    assert api.get("/api/messages").json() == before
    restored = outcome.review(api, identity)
    assert restored["rows"][0]["resultId"] == first.json()["rows"][0]["resultId"]
    assert restored["rows"][0]["loadKg"] == 35
    with domain_db.transaction() as session:
        revisions = session.scalars(
            select(ExerciseResultRevision).order_by(ExerciseResultRevision.result_version)
        ).all()
        assert [row.load_kg for row in revisions] == [20]
        assert session.get(TrainingSession, identity).trainer_comments == "Later measurement"


def test_copy_persists_source_pointer_and_history_without_undo(api, graph, domain_db):
    source, target, original = copy_plan.prepare(api, graph)
    result = copy_plan.confirm(api, target, copy_plan.preview(api, target))
    assert result.status_code == 200, result.text
    assert latest(domain_db) is None
    assert copy_plan.review(api, source)["items"] == original["items"]
    assert copy_plan.review(api, target)["items"] == result.json()["items"]
    with domain_db.transaction() as session:
        assert session.get(TrainingSession, target).copied_from_session_id == source
        assert session.get(ExercisePlanItem, result.json()["items"][0]["id"]).retired_at is None
        assert session.scalar(select(func.count()).select_from(SessionPlanReceipt)) == 2


def test_handoff_preserves_opening_receipt_without_messages_or_undo(api, graph, domain_db):
    identity = graph["session_id"]
    before = api.get("/api/messages").json()
    result = handoff.mark(api, identity, handoff.review(api, identity))
    assert result.status_code == 200, result.text
    assert api.get("/api/messages").json() == before
    assert latest(domain_db) is None
    with domain_db.transaction() as session:
        booking = session.get(TrainingSession, identity)
        assert booking.whatsapp_open_count == 1 and booking.whatsapp_opened_at is not None
        assert session.scalar(select(func.count()).select_from(SessionHandoffReceipt)) == 1


def test_approved_request_keeps_schedule_and_original_decision(api, graph, domain_db, future):
    with domain_db.transaction() as session:
        booking = session.get(TrainingSession, graph["session_id"])
        original = (booking.training_date, booking.starts_at, booking.ends_at)
    request = resolution.seed(domain_db, graph, "session_time")
    result = resolution.resolve(api, request)
    assert result.status_code == 200, result.text
    mutation = latest(domain_db)
    assert_retired(api, mutation)
    with domain_db.transaction() as session:
        booking = session.get(TrainingSession, graph["session_id"])
        assert (booking.training_date, booking.starts_at, booking.ends_at) != original
        assert session.get(ChangeRequest, request).status == "approved"
        decisions = session.scalars(
            select(RequestEvent)
            .where(RequestEvent.request_id == request)
            .order_by(RequestEvent.sequence)
        ).all()
        assert [row.status for row in decisions] == ["pending", "approved"]


def test_later_plan_blocks_stale_booking_undo_without_a_plan_undo(api, graph, domain_db, future):
    from tests.test_session_undo_api import change_booking, plan_save

    identity, earlier, _ = change_booking(api, graph, domain_db)
    assert_retired(api, earlier)
    plan_save(api, identity, "Later added exercise", [])
    assert_retired(api, earlier)
    assert latest(domain_db) == earlier
    with domain_db.transaction() as session:
        assert session.get(TrainingSession, identity).starts_at.hour == 12
        assert session.scalar(select(func.count()).select_from(ExercisePlanItem)) == 1


def test_batched_snapshots_keep_persisted_types_missing_rows_and_multiple_bookings(
    domain_db, graph
):
    from app.api.session_mutation_journal import snapshots, values
    from app.models.people import Client
    from app.models.training import PackagePurchase

    with domain_db.transaction() as session:
        first = session.get(TrainingSession, graph["session_id"])
        original = first.version
        first.version += 1
        groups = {
            TrainingSession: [first.id],
            Client: [graph["client_id"]],
            PackagePurchase: [graph["purchase_id"]],
            ChangeRequest: [uuid4()],
        }
        for ids in (
            [first.id],
            [graph["second_session_id"]],
            [first.id, graph["second_session_id"]],
        ):
            groups[TrainingSession] = ids
            actual = snapshots(session, groups)
            assert actual == {model: values(session, model, keys) for model, keys in groups.items()}
            assert actual[ChangeRequest] == {}
            if first.id in ids:
                assert actual[TrainingSession][first.id]["version"] == original
        first.version = original


def test_client_digest_partitions_plans_and_finality_by_booking(api, domain_db, graph):
    from app.api.session_mutation_journal import scope_digest
    from app.persistence import acknowledge
    from tests.test_session_undo_api import plan_save

    first, second = graph["session_id"], graph["second_session_id"]
    plan_save(api, first, "Initial", [dict(id="tempo", value="slow")])
    with domain_db.transaction() as session:
        acknowledge(
            session,
            first,
            session.get(TrainingSession, first).version,
            graph["owner_id"],
            method="late_no_show",
        )
        session.flush()
        parts = {first: None, second: None}
        client = scope_digest(session, client_id=graph["client_id"], booking_hashes=parts)
        assert client == scope_digest(session, client_id=graph["client_id"])
        assert parts == {key: scope_digest(session, session_id=key) for key in parts}
