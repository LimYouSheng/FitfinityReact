"""Undo of supervised proposals cancels only pending requests, retaining their events."""

import pytest
from sqlalchemy import select

from app.models.communications import ChangeRequest, RequestEvent
from app.models.people import Trainer
from app.models.training import TrainingSession
from tests.test_session_changes_api import candidate as candidate
from tests.test_session_changes_api import replacement as replacement
from tests.test_session_postponement_api import future as future
from tests.test_staff_api import api as api
from tests.test_staff_api import trainer_login

pytestmark = pytest.mark.database


@pytest.mark.parametrize("kind", ["time", "trainer", "postpone", "weekly"])
def test_blocked_changes_create_no_request_or_undo_and_leave_bookings_unchanged(
    api, graph, domain_db, future, replacement, auth_settings, auth_service, fake_cognito, kind
):
    with domain_db.transaction() as session:
        trainer = session.get(Trainer, graph["trainer_id"])
        trainer.approve_session_time = trainer.approve_session_trainer = (
            trainer.approve_weekly_schedule
        ) = True
        before = {
            row.id: (row.training_date, row.starts_at, row.ends_at, row.trainer_id, row.version)
            for row in session.scalars(select(TrainingSession))
        }
    trainer_login(api, domain_db, graph, auth_settings, auth_service, fake_cognito)
    if kind in {"time", "trainer"}:
        response = api.get(
            f"/api/sessions/{graph['session_id']}/change-review", params={"kind": kind}
        )
    elif kind == "postpone":
        response = api.get(f"/api/sessions/{graph['session_id']}/postponement-review")
    else:
        response = api.get(f"/api/clients/{graph['client_id']}/weekly-schedule-review")
    assert response.status_code == 403
    with domain_db.transaction() as session:
        assert session.scalar(select(ChangeRequest)) is None
        assert session.scalar(select(RequestEvent)) is None
        assert {
            row.id: (row.training_date, row.starts_at, row.ends_at, row.trainer_id, row.version)
            for row in session.scalars(select(TrainingSession))
        } == before
