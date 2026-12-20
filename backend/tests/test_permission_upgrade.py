"""Check populated permission migration and fail-closed grouping on PostgreSQL."""

from uuid import UUID

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError

from app.models.people import Trainer
from tests.test_admin_api import create_admin
from tests.test_admin_api import invitations as invitations
from tests.test_admin_approvals import identities as identities
from tests.test_staff_api import api as api

pytestmark = pytest.mark.database


def test_permission_upgrade_preserves_scope_and_blocks_mixed_groups(
    api, invitations, domain_db, graph, migrate
):
    admin = create_admin(api)
    assert admin.status_code == 200, admin.text
    identity = UUID(admin.json()["id"])
    migrate("downgrade", "20261220_0070")
    with domain_db.transaction() as session:
        session.execute(
            text("""
            UPDATE trainers SET approve_session_time = false,
            approve_availability = true, version = version + 1 WHERE id=:id
        """),
            {"id": graph["trainer_id"]},
        )
        session.execute(
            text("""
            INSERT INTO admin_approval_requirements (user_id, area, required)
            VALUES (:id, 'assessments', true), (:id, 'clientCreation', true),
                   (:id, 'sessionContent', true)
        """),
            {"id": identity},
        )
    migrate()
    with domain_db.transaction() as session:
        trainer = session.get(Trainer, graph["trainer_id"])
        assert trainer.can_exchange_health_forms
        assert trainer.approve_session_time and trainer.approve_session_trainer
        assert trainer.approve_weekly_schedule and trainer.approve_availability
        blocked = set(
            session.scalars(
                text("""
            SELECT area FROM admin_approval_requirements
            WHERE user_id = :id AND required
        """),
                {"id": identity},
            )
        )
        assert blocked == {
            "exerciseLibrary",
            "content",
            "clientCreation",
            "clientDetails",
            "sessionScheduling",
            "sessionContent",
            "sessionAcknowledgement",
            "progressReportSharing",
            "sessionPdfSharing",
        }


def test_pending_staff_request_stops_upgrade_without_changing_policy(
    api, identities, domain_db, migrate
):
    from uuid import uuid4

    from tests.test_admin_approvals import historical_request

    historical_request(api, domain_db, identities, uuid4())
    migrate("downgrade", "20261220_0070")
    with pytest.raises(DBAPIError, match="Resolve outstanding staff permission requests"):
        migrate()
    with domain_db.transaction() as session:
        assert session.scalar(text("SELECT version_num FROM alembic_version")) == "20261220_0070"
        assert (
            session.scalar(
                text("SELECT count(*) FROM admin_operation_requests WHERE status='pending'")
            )
            == 1
        )
