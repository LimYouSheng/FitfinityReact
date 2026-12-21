"""Independent PostgreSQL writers, current permission and immutable media/history boundaries."""

from uuid import uuid4

import pytest
from sqlalchemy import func, select

from app.models.session_mutations import SessionMutation, SessionMutationUndo
from app.models.training import Acknowledgement, CreditDebit, PackagePurchase, TrainingSession
from app.persistence import acknowledge
from tests.test_package_actions import future as future
from tests.test_session_changes_api import trainer_api as trainer_api
from tests.test_session_undo_api import assert_retired
from tests.test_session_undo_api import future_booking as future_booking
from tests.test_staff_api import api as api

pytestmark = pytest.mark.database


def test_post_completion_summary_never_reverses_acknowledgement_or_credit(api, graph, domain_db):
    identity = graph["session_id"]
    with domain_db.transaction() as session:
        row = session.get(TrainingSession, identity)
        acknowledge(session, identity, row.version, graph["owner_id"], method="late_no_show")
        session.flush()
        ack = session.scalar(select(Acknowledgement)).id
        debit = session.scalar(select(CreditDebit)).id
    from tests.test_session_summaries_api import review, save

    assert save(api, identity, review(api, identity), "Correction").status_code == 200
    with domain_db.transaction() as session:
        assert session.get(TrainingSession, identity).status == "completed"
        assert session.scalar(select(Acknowledgement)).id == ack
        assert session.scalar(select(CreditDebit)).id == debit
        assert session.scalar(select(func.count()).select_from(SessionMutation)) == 0


def test_original_trainer_cannot_undo_own_booking(
    api, graph, domain_db, future_booking, trainer_api
):
    from tests import test_session_changes_api as changes

    identity = graph["session_id"]
    viewed = changes.review(trainer_api, graph, "time")
    assert (
        changes.save(trainer_api, graph, "time", changes.body_for(viewed, None)).status_code == 200
    )
    with domain_db.transaction() as session:
        mutation = session.scalar(select(SessionMutation.id))
    assert_retired(api, mutation)
    with domain_db.transaction() as session:
        assert session.get(TrainingSession, identity).starts_at.hour == 12
        assert session.scalar(select(func.count()).select_from(SessionMutationUndo)) == 0


@pytest.mark.parametrize("combined", [True, False])
def test_restore_failure_is_atomic_and_same_key_recovers(
    api, domain_db, graph, future, monkeypatch, combined
):
    from app.api import package_action_undo
    from app.auth.errors import AuthError
    from tests import test_package_actions as actions

    purchase, ids = future
    action = actions.save(api, graph, actions.review(api, graph, purchase), delete=combined)
    if not combined:
        action = actions.save(api, graph, actions.review(api, graph, purchase, "delete_sessions"))
    path = f"/api/package-actions/{action.json()['id']}"
    expected = api.get(path + "/undo-review").json()["expected"]
    key = str(uuid4())

    def restore():
        return api.post(
            path + "/undo", json={"expected": expected}, headers={"Idempotency-Key": key}
        )

    def interrupted(*args):
        raise AuthError("injected_failure", "Interrupted restoration", 503)

    before = api.get("/api/messages").json()
    with monkeypatch.context() as patch:
        patch.setattr(package_action_undo, "renumber_locked", interrupted)
        assert restore().status_code == 503
    assert api.get("/api/messages").json() == before
    with domain_db.transaction() as session:
        assert session.get(PackagePurchase, purchase).status == "inactive"
        assert all(session.get(TrainingSession, identity) is None for identity in ids)
    result = restore()
    assert result.status_code == 200, result.text
    assert restore().json() == result.json()
    with domain_db.transaction() as session:
        assert session.get(PackagePurchase, purchase).status == (
            "active" if combined else "inactive"
        )
        assert all(session.get(TrainingSession, identity) is not None for identity in ids)
