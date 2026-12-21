"""Owner review cannot be bypassed by compensating an earlier session change."""

from uuid import uuid4

import pytest
from sqlalchemy import func, select

from app.models.session_mutations import SessionMutation, SessionMutationUndo
from app.models.training import TrainingSession
from tests.test_admin_api import invitations as invitations
from tests.test_admin_approvals import identities as identities
from tests.test_admin_domain_approvals import enable, set_blocked
from tests.test_package_actions import future as future
from tests.test_session_summaries_api import review, save
from tests.test_session_undo_api import assert_retired, change_booking, undo
from tests.test_session_undo_api import future_booking as future_booking
from tests.test_staff_api import api as api

pytestmark = pytest.mark.database


@pytest.mark.parametrize("outcome", ["approved", "rejected", "stale"])
def test_admin_undo_requires_session_permission_and_preserves_history(
    api, graph, domain_db, future_booking, identities, outcome
):
    use = identities[1]
    use("admin")
    identity, mutation, version = change_booking(api, graph, domain_db)
    use = enable(api, identities, "sessionScheduling")
    assert_retired(api, mutation)
    viewed, key = {"expected": "1" * 64}, uuid4()
    assert undo(api, mutation, viewed, key).status_code == 404
    assert api.get("/api/admin-requests").json() == []
    assert api.get(f"/api/session-undos/{key}").status_code == 404
    with domain_db.transaction() as session:
        assert session.get(TrainingSession, identity).starts_at.hour == 12
        assert session.get(TrainingSession, identity).version == version
        assert session.scalar(select(func.count()).select_from(SessionMutationUndo)) == 0
    if outcome != "rejected":
        set_blocked(api, identities, "sessionScheduling", False)
    if outcome == "stale":
        use("owner")
        assert save(api, identity, review(api, identity), "Later Owner summary").status_code == 200
        use("admin")
    recovered = undo(api, mutation, viewed, key)
    assert recovered.status_code == 404
    with domain_db.transaction() as session:
        row = session.get(TrainingSession, identity)
        assert row.starts_at.hour == 12
        assert row.client_summary == ("Later Owner summary" if outcome == "stale" else "")
        assert session.get(SessionMutation, mutation).operation == "session.details"
        rows = list(session.scalars(select(SessionMutationUndo)))
        assert rows == []


@pytest.mark.parametrize("outcome", ["approved", "rejected"])
def test_package_deletion_undo_requires_purchase_permission(
    api, graph, domain_db, identities, future, outcome
):
    from app.models.training import PackagePurchase
    from tests.test_package_actions import review as package_review
    from tests.test_package_actions import save as package_save

    use = identities[1]
    use("owner")
    purchase_id, bookings = future
    assert package_save(api, graph, package_review(api, graph, purchase_id)).status_code == 200
    deleted = package_save(
        api, graph, package_review(api, graph, purchase_id, "delete_sessions")
    ).json()
    set_blocked(api, identities, "clientPackages", False)
    path = f"/api/package-actions/{deleted['id']}"
    viewed = api.get(path + "/undo-review")
    assert viewed.status_code == 200, viewed.text
    key = uuid4()
    body = {"expected": viewed.json()["expected"]}
    # Revoking access blocks both a fresh review and submission of the old one.
    set_blocked(api, identities, "clientPackages", True)
    assert api.get(path + "/undo-review").status_code == 403
    assert (
        api.post(path + "/undo", json=body, headers={"Idempotency-Key": str(key)}).status_code
        == 403
    )
    assert api.get(f"/api/package-undos/{key}").status_code == 404
    assert api.get("/api/admin-requests").json() == []
    with domain_db.transaction() as session:
        assert all(session.get(TrainingSession, identity) is None for identity in bookings)
    if outcome == "approved":
        set_blocked(api, identities, "clientPackages", False)
    recovered = api.post(path + "/undo", json=body, headers={"Idempotency-Key": str(key)})
    assert recovered.status_code == (200 if outcome == "approved" else 403), recovered.text
    with domain_db.transaction() as session:
        assert session.get(PackagePurchase, purchase_id).status == "inactive"
        assert all(
            (session.get(TrainingSession, identity) is not None) == (outcome == "approved")
            for identity in bookings
        )
        assert session.get(TrainingSession, graph["session_id"]).version == 1
    if outcome == "approved":
        assert (
            api.post(path + "/undo", json=body, headers={"Idempotency-Key": str(key)}).json()
            == recovered.json()
        )
