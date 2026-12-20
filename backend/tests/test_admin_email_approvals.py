"""Email approval reserves only the reviewed address; it never impersonates the Trainer."""

from uuid import uuid4

import pytest
from sqlalchemy import func, select

from app.models.communications import Message
from tests.test_admin_api import invitations as invitations
from tests.test_admin_approvals import identities as identities
from tests.test_admin_domain_approvals import enable
from tests.test_email_changes import email_flow as email_flow
from tests.test_email_changes import managed_mail as managed_mail
from tests.test_email_changes import post, request_email
from tests.test_staff_api import api as api

pytestmark = pytest.mark.database


def test_disabled_admin_cannot_start_email_verification(
    api, graph, domain_db, identities, email_flow
):
    enable(api, identities, "trainerDetails")
    key = uuid4()
    for _ in range(2):
        assert request_email(api, graph, key=key).status_code == 403
    assert api.get("/api/admin-requests").json() == []
    assert api.get(f"/api/trainer-email-requests/{key}").status_code == 404
    with domain_db.transaction() as session:
        assert (
            session.scalar(
                select(func.count())
                .select_from(Message)
                .where(Message.kind == "trainer_email_verification")
            )
            == 0
        )
    assert email_flow["sent"] == email_flow["verified"] == 0


def test_email_correction_approval_rechecks_current_runtime_cutover(
    api, graph, domain_db, identities, email_flow, auth_settings
):
    use = identities[1]
    use("owner")
    old = request_email(api, graph).json()
    auth_settings.staff_email_corrections_enabled = True
    use = enable(api, identities, "trainerDetails")
    key = uuid4()
    pending = api.post(
        f"/api/trainers/{graph['trainer_id']}/email-change",
        json={"expectedVersion": 1, "email": "corrected@example.test", "supersedes": old["id"]},
        headers={"Idempotency-Key": str(key)},
    )
    assert pending.status_code == 403
    assert api.get("/api/admin-requests").json() == []
    assert email_flow["sent"] == email_flow["verified"] == 0


def test_approved_admin_can_verify_without_borrowing_trainer_session(
    api, graph, managed_mail, identities, email_flow
):
    key = uuid4()
    assert not managed_mail
    assert request_email(api, graph, key=key).status_code == 200
    assert request_email(api, graph, key=key).status_code == 200
    assert len(managed_mail) == 1
    change = api.get(f"/api/trainer-email-requests/{key}").json()
    assert change["state"] == "pending"
    assert post(api, change, "verify", code=managed_mail[0][1]).json()["signedOut"] is False
    assert email_flow["verified"] == 1
