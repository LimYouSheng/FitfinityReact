"""Real PostgreSQL compensation retains original effects and independently checks restoration."""

from uuid import uuid4

import pytest
from sqlalchemy import func, select

from app.models.api import SessionSummaryReceipt
from app.models.session_mutations import SessionMutation, SessionMutationUndo
from app.models.training import CreditDebit, ExercisePlanDetail, ExercisePlanItem, TrainingSession
from tests import test_session_postponement_api
from tests.test_session_media_api import recording as recording
from tests.test_session_summaries_api import review, save
from tests.test_staff_api import api as api

pytestmark = pytest.mark.database
future_booking = test_session_postponement_api.future


def change_booking(api, graph, domain_db):
    from tests import test_session_booking_api as booking

    identity = graph["session_id"]
    response = booking.save(api, identity, booking.payload(api, identity))
    assert response.status_code == 200, response.text
    with domain_db.transaction() as session:
        mutation = session.scalar(select(SessionMutation))
        assert mutation.operation == "session.details"
        return identity, mutation.id, session.get(TrainingSession, identity).version


def assert_retired(api, mutation):
    assert mutation is not None
    assert not any(
        row.get("undo", {}).get("id") == str(mutation)
        for row in api.get("/api/messages").json()
        if row.get("undo")
    )
    assert api.get(f"/api/session-changes/{mutation}/undo-review").status_code == 404
    assert undo(api, mutation, {"expected": "0" * 64}).status_code == 404


def undo(api, mutation, viewed, key=None):
    return api.post(
        f"/api/session-changes/{mutation}/undo",
        json={"expected": viewed["expected"]},
        headers={"Idempotency-Key": str(key or uuid4())},
    )


def test_booking_change_keeps_notice_and_history_but_cannot_be_undone(
    api, graph, domain_db, future_booking
):
    with domain_db.transaction() as session:
        second_version = session.get(TrainingSession, graph["second_session_id"]).version
    identity, mutation, version = change_booking(api, graph, domain_db)
    assert_retired(api, mutation)
    with domain_db.transaction() as session:
        message_id = session.get(SessionMutation, mutation).message_id
        row = session.get(TrainingSession, identity)
        assert row.starts_at.hour == 12 and row.version == version
        assert session.scalar(select(func.count()).select_from(SessionMutationUndo)) == 0
        assert session.scalar(select(func.count()).select_from(CreditDebit)) == 0
        assert session.get(TrainingSession, graph["second_session_id"]).version == second_version
    notice = next(row for row in api.get("/api/messages").json() if row["id"] == str(message_id))
    assert not notice.get("undo") and "Undo" not in notice["body"]


def test_later_change_and_foreign_identity_cannot_be_reversed(
    api, graph, domain_db, future_booking
):
    identity, mutation, _ = change_booking(api, graph, domain_db)
    assert save(api, identity, review(api, identity), "Later correction").status_code == 200
    assert_retired(api, mutation)
    assert_retired(api, uuid4())
    with domain_db.transaction() as session:
        assert session.get(TrainingSession, identity).client_summary == "Later correction"
        assert session.scalar(select(func.count()).select_from(SessionMutationUndo)) == 0


def latest(domain_db):
    with domain_db.transaction() as session:
        return session.scalar(
            select(SessionMutation.id)
            .order_by(SessionMutation.created_at.desc(), SessionMutation.id)
            .limit(1)
        )


def plan_save(api, identity, name, details):
    viewed = api.get(f"/api/sessions/{identity}/plan-review").json()
    response = api.post(
        f"/api/sessions/{identity}/plan",
        json={
            "expected": viewed["expected"],
            "items": [
                {
                    "id": "draft-test",
                    "name": name,
                    "weight": "5 kg",
                    "reps": "8",
                    "rounds": "3",
                    "rest": "60s",
                    "customDetails": details,
                }
            ],
        },
        headers={"Idempotency-Key": str(uuid4())},
    )
    assert response.status_code == 200, response.text
    return response.json()


def test_plan_replacement_retains_history_without_undo(api, graph, domain_db):
    identity = graph["session_id"]
    first = plan_save(api, identity, "Original squat", [{"id": "tempo", "value": "Slow descent"}])
    second = plan_save(api, identity, "Replacement press", [])
    assert latest(domain_db) is None
    current = api.get(f"/api/sessions/{identity}/details").json()["exercisePlan"]
    assert [r["id"] for r in current] == [second["items"][0]["id"]]
    assert current[0]["name"] == "Replacement press"
    with domain_db.transaction() as session:
        assert session.get(ExercisePlanItem, first["items"][0]["id"]).retired_at is not None
        assert session.scalar(select(func.count()).select_from(SessionMutation)) == 0


def test_plan_detail_deletion_has_no_undo(api, graph, domain_db):
    identity = graph["session_id"]
    first = plan_save(api, identity, "Squat", [{"id": "tempo", "value": "Slow descent"}])
    with domain_db.transaction() as session:
        detail = session.scalar(select(ExercisePlanDetail))
        detail_id = detail.id
    viewed = api.get(f"/api/sessions/{identity}/plan-review").json()
    item = {k: first["items"][0][k] for k in ["id", "name", "weight", "reps", "rounds", "rest"]}
    response = api.post(
        f"/api/sessions/{identity}/plan",
        json={"expected": viewed["expected"], "items": [{**item, "customDetails": []}]},
        headers={"Idempotency-Key": str(uuid4())},
    )
    assert response.status_code == 200, response.text
    assert latest(domain_db) is None
    with domain_db.transaction() as session:
        assert session.get(ExercisePlanDetail, detail_id) is None


def test_recording_save_and_removal_keep_receipts_without_messages_or_undo(
    api, graph, domain_db, recording
):
    from tests.test_session_media_api import commit, path, publish, reserve

    _, item, _ = recording
    before = api.get("/api/messages").json()
    _, saved = publish(api, graph, item)
    assert saved["media"]["id"]
    assert latest(domain_db) is None
    assert api.get("/api/messages").json() == before
    key, _, response = reserve(api, graph, item, remove=True)
    assert response.status_code == 200
    assert commit(api, key).status_code == 200
    assert api.get(path(graph, item)).json() is None
    assert latest(domain_db) is None
    assert api.get("/api/messages").json() == before
    assert commit(api, key).status_code == 200


def test_summary_quiet_save_retains_receipt_without_undo(api, graph, domain_db):
    identity = graph["session_id"]
    before = api.get("/api/messages").json()
    result = save(api, identity, review(api, identity), "Revised summary")
    assert result.status_code == 200, result.text
    assert api.get("/api/messages").json() == before
    assert latest(domain_db) is None
    with domain_db.transaction() as session:
        assert session.get(TrainingSession, identity).client_summary == "Revised summary"
        assert session.scalar(select(SessionSummaryReceipt)).result["summary"] == "Revised summary"
