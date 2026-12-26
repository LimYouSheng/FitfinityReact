"""Owner-only Admin lifecycle, immutable retries and real stored supervision policy."""

from datetime import date
from uuid import uuid4

import pytest
from sqlalchemy import event, select

from app.models.admin_management import APPROVAL_AREAS, AdminManagementReceipt
from app.models.people import StaffUser
from app.models.staff import AdminProfile
from tests.test_admin_api import create_admin, login_admin
from tests.test_admin_api import invitations as invitations
from tests.test_staff_api import api as api
from tests.test_staff_api import trainer_login

pytestmark = pytest.mark.database


@pytest.fixture
def administrator(domain_db):
    with domain_db.transaction() as session:
        user = StaffUser(
            name="Synthetic Admin", email=f"admin-{uuid4()}@example.test", role="admin"
        )
        session.add(user)
        session.flush()
        session.add(
            AdminProfile(
                user_id=user.id,
                phone_country_code="+65",
                phone_number="81234567",
                birthday=date(1990, 1, 1),
                gender="Other",
            )
        )
        return user.id


def change(api, identity, body, key=None):
    return api.post(
        f"/api/staff/admins/{identity}", json=body, headers={"Idempotency-Key": str(key or uuid4())}
    )


def test_admin_pages_are_bounded_filtered_and_hydrated_without_per_row_queries(api, domain_db):
    with domain_db.transaction() as session:
        for index in reversed(range(12)):
            user = StaffUser(
                name=f"Roster {index:02}",
                email=f"roster-{index}@example.test",
                role="admin",
                status="inactive" if index == 11 else "active",
            )
            session.add(user)
            session.flush()
            session.add(
                AdminProfile(
                    user_id=user.id,
                    phone_country_code="+65",
                    phone_number="81234567",
                    birthday=date(1990, 1, 1),
                    gender="Other",
                )
            )
    statements = []

    def capture(_connection, _cursor, statement, _parameters, _context, _many):
        statements.append(statement)

    event.listen(domain_db.engine, "before_cursor_execute", capture)
    try:
        first = api.get("/api/portal/admins", params={"query": "Roster"})
    finally:
        event.remove(domain_db.engine, "before_cursor_execute", capture)
    assert first.status_code == 200, first.text
    assert first.json()["total"] == 12
    for size, expected_status in ((200, 200), (201, 422)):
        assert (
            api.get("/api/portal/admins", params={"query": "A" * size}).status_code
            == expected_status
        )
    spaced = api.get("/api/portal/admins", params={"query": " Roster  \t 02 "}).json()
    assert [item["details"]["name"] for item in spaced["items"]] == ["Roster 02"]
    assert len(first.json()["items"]) == 10
    assert [row["details"]["name"] for row in first.json()["items"]] == [
        f"Roster {index:02}" for index in range(10)
    ]
    profile_queries = [sql for sql in statements if "admin_profiles" in sql]
    assert len(profile_queries) == 1 and "count(" in profile_queries[0]
    assert sum("admin_approval_requirements" in statement for statement in statements) == 1
    second = api.get("/api/portal/admins", params={"query": "Roster", "page": 2}).json()
    located = api.get(
        "/api/portal/admins", params={"query": "Roster", "locate": second["items"][1]["id"]}
    ).json()
    assert located["page"] == 2 and located["items"] == second["items"]
    assert [row["details"]["name"] for row in second["items"]] == ["Roster 10", "Roster 11"]
    filtered = api.get(
        "/api/portal/admins", params={"query": "Roster", "status": "inactive", "gender": "Other"}
    ).json()
    assert filtered["total"] == 1
    assert filtered["items"][0]["details"]["name"] == "Roster 11"
    assert api.get("/api/portal/admins", params={"query": "%"}).json()["total"] == 0
    assert api.get("/api/portal/admins", headers={"X-CSRF-Token": "f" * 64}).status_code == 403


def test_admin_details_replay_and_stale_review(api, domain_db, administrator):
    path = f"/api/staff/admins/{administrator}"
    before = api.get(path).json()
    body = {
        "expectedVersion": before["version"],
        "operation": "details",
        "details": {**before["details"], "name": "Corrected Admin"},
    }
    key = uuid4()
    saved = change(api, administrator, body, key)
    assert saved.status_code == 200, saved.text
    assert saved.json()["details"]["name"] == "Corrected Admin"
    assert change(api, administrator, body, key).json() == saved.json()
    assert api.get(f"/api/staff/admins/changes/{key}").json() == saved.json()
    assert change(api, administrator, body).status_code == 409
    assert (
        change(
            api, administrator, {**body, "details": {**body["details"], "name": "Different"}}, key
        ).status_code
        == 409
    )
    with domain_db.transaction() as session:
        receipts = session.scalars(
            select(AdminManagementReceipt).where(AdminManagementReceipt.admin_id == administrator)
        ).all()
        assert len(receipts) == 1
        assert receipts[0].previous["details"]["name"] == "Synthetic Admin"


def test_admin_status_retains_profile_and_policy(api, domain_db, administrator):
    path = f"/api/staff/admins/{administrator}"
    before = api.get(path).json()
    settings = {area: True for area in APPROVAL_AREAS}
    updated = change(
        api,
        administrator,
        {
            "expectedVersion": before["version"],
            "operation": "approvals",
            "approvalNeeded": settings,
        },
    )
    assert updated.status_code == 200, updated.text
    assert api.get(path).json()["approvalNeeded"] == settings
    for malformed in (
        {"trainerRates": True},
        {"trainerRates": False, "trainerGrants": False, "remuneration": False},
        {
            "trainerRates": False,
            "trainerGrants": False,
            "remuneration": False,
            "resetTrainerAuthenticators": 1,
        },
        {"trainerRates": 1, "trainerGrants": True, "remuneration": False},
        None,
    ):
        denied = change(
            api,
            administrator,
            {
                "operation": "approvals",
                "expectedVersion": updated.json()["version"],
                "approvalNeeded": settings,
                "dangerZone": malformed,
            },
        )
        assert denied.status_code == 422
    assert api.get(path).json() == updated.json()
    disabled = change(
        api,
        administrator,
        {"expectedVersion": updated.json()["version"], "operation": "deactivate"},
    )
    assert disabled.status_code == 200, disabled.text
    assert disabled.json()["status"] == "inactive"
    enabled = change(
        api,
        administrator,
        {"expectedVersion": disabled.json()["version"], "operation": "reactivate"},
    )
    assert enabled.status_code == 200, enabled.text
    assert enabled.json()["status"] == "active"
    assert enabled.json()["details"] == before["details"]
    assert enabled.json()["approvalNeeded"] == settings
    with domain_db.transaction() as session:
        assert session.get(StaffUser, administrator).status == "active"


def test_admin_cannot_change_email_or_inject_role(api, administrator):
    before = api.get(f"/api/staff/admins/{administrator}").json()
    body = {
        "expectedVersion": before["version"],
        "operation": "details",
        "details": {**before["details"], "email": "different@example.test"},
    }
    assert change(api, administrator, body).status_code == 422
    assert change(api, administrator, {**body, "role": "owner"}).status_code == 422
    assert api.get(f"/api/staff/admins/{administrator}").json() == before


def test_admin_rejects_unknown_or_partial_approval_policy(api, administrator):
    before = api.get(f"/api/staff/admins/{administrator}").json()
    body = {
        "expectedVersion": before["version"],
        "operation": "approvals",
        "approvalNeeded": {"clientCreation": True},
    }
    assert change(api, administrator, body).status_code == 422
    body["approvalNeeded"] = {**before["approvalNeeded"], "financialAccess": True}
    assert change(api, administrator, body).status_code == 422
    assert api.get(f"/api/staff/admins/{administrator}").json() == before


@pytest.mark.parametrize("area", ["reports", "progressReports", "sessionReports"])
def test_report_export_approval_is_not_a_supported_policy(api, administrator, area):
    before = api.get(f"/api/staff/admins/{administrator}").json()
    assert not {"reports", "progressReports", "sessionReports"}.intersection(
        before["approvalNeeded"]
    )
    body = {
        "expectedVersion": before["version"],
        "operation": "approvals",
        "approvalNeeded": {**before["approvalNeeded"], area: True},
    }
    assert change(api, administrator, body).status_code == 422
    assert api.get(f"/api/staff/admins/{administrator}").json() == before


def test_trainer_cannot_read_manage_or_recover_admin_accounts(
    api,
    administrator,
    domain_db,
    graph,
    auth_settings,
    auth_service,
    fake_cognito,
):
    before = api.get(f"/api/staff/admins/{administrator}").json()
    trainer_login(api, domain_db, graph, auth_settings, auth_service, fake_cognito)
    assert api.get("/api/portal/admins").status_code == 403
    assert api.get("/api/staff/admins").status_code == 403
    assert api.get(f"/api/staff/admins/{administrator}").status_code == 403
    assert api.get(f"/api/staff/admins/changes/{uuid4()}").status_code == 403
    assert (
        change(
            api, administrator, {"expectedVersion": before["version"], "operation": "deactivate"}
        ).status_code
        == 403
    )
    with domain_db.transaction() as session:
        assert session.get(StaffUser, administrator).status == "active"
        assert session.scalars(select(AdminManagementReceipt)).all() == []


def test_admin_lifecycle_revokes_old_login_and_requires_new_login_after_reactivation(
    api,
    invitations,
    auth_service,
    auth_settings,
    fake_cognito,
):
    created = create_admin(api)
    assert created.status_code == 200, created.text
    identity = created.json()["id"]
    before = api.get(f"/api/staff/admins/{identity}").json()
    owner_cookies, owner_csrf = dict(api.cookies), api.headers["X-CSRF-Token"]
    owner_claims, owner_attributes = dict(fake_cognito.claims), dict(fake_cognito.user_changes)
    login_admin(api, auth_service, auth_settings, fake_cognito, identity)
    assert api.get("/api/portal/admins").status_code == 403
    admin_cookies, admin_csrf = dict(api.cookies), api.headers["X-CSRF-Token"]
    admin_claims, admin_attributes = dict(fake_cognito.claims), dict(fake_cognito.user_changes)
    assert api.get("/api/staff/admins").status_code == 403
    assert (
        change(
            api, identity, {"expectedVersion": before["version"], "operation": "deactivate"}
        ).status_code
        == 403
    )

    def use(cookies, csrf):
        api.cookies.clear()
        api.cookies.update(cookies)
        api.headers["X-CSRF-Token"] = csrf
        fake_cognito.claims, fake_cognito.user_changes = (
            (owner_claims, owner_attributes)
            if cookies == owner_cookies
            else (admin_claims, admin_attributes)
        )

    use(owner_cookies, owner_csrf)
    disabled = change(
        api, identity, {"expectedVersion": before["version"], "operation": "deactivate"}
    )
    assert disabled.status_code == 200, disabled.text
    use(admin_cookies, admin_csrf)
    assert api.get("/api/staff/admins").status_code == 401
    use(owner_cookies, owner_csrf)
    enabled = change(
        api, identity, {"expectedVersion": disabled.json()["version"], "operation": "reactivate"}
    )
    assert enabled.status_code == 200, enabled.text
    use(admin_cookies, admin_csrf)
    assert api.get("/api/staff/admins").status_code == 401
    login_admin(api, auth_service, auth_settings, fake_cognito, identity)
    # Authenticated again, but fixed Admin authority still cannot manage accounts.
    assert api.get("/api/staff/admins").status_code == 403


def test_new_admin_defaults_require_library_and_content_only(api, invitations, domain_db):
    from app.models.admin_management import AdminApprovalRequirement

    created = create_admin(api)
    assert created.status_code == 200, created.text
    identity = created.json()["id"]
    response = api.get(f"/api/staff/admins/{identity}")
    assert response.status_code == 200, response.text
    assert response.json()["dangerZone"] == {
        "trainerRates": False,
        "remuneration": False,
        "trainerGrants": False,
        "resetTrainerAuthenticators": False,
    }
    assert response.json()["approvalNeeded"] == {
        area: area in {"exerciseLibrary", "content"} for area in APPROVAL_AREAS
    }
    with domain_db.transaction() as session:
        policies = session.scalars(
            select(AdminApprovalRequirement).where(AdminApprovalRequirement.user_id == identity)
        ).all()
        assert {row.area for row in policies if row.required} == {"exerciseLibrary", "content"}


def test_owner_can_grant_and_revoke_only_trainer_recovery(
    api, invitations, auth_service, auth_settings, fake_cognito
):
    identity = create_admin(api).json()["id"]
    owner_cookies, owner_csrf = dict(api.cookies), api.headers["X-CSRF-Token"]
    claims, attributes = fake_cognito.claims, fake_cognito.user_changes
    path = f"/api/staff/admins/{identity}"
    granted_session = None
    for enabled in (True, False):
        record = api.get(path).json()
        grants = record["dangerZone"]
        assert grants["resetTrainerAuthenticators"] is not enabled
        assert sum(grants.values()) == int(not enabled)
        grants["resetTrainerAuthenticators"] = enabled
        body = {
            "expectedVersion": record["version"],
            "operation": "approvals",
            "approvalNeeded": record["approvalNeeded"],
            "dangerZone": grants,
        }
        key = uuid4()
        saved = change(api, identity, body, key)
        assert saved.status_code == 200, saved.text
        assert change(api, identity, body, key).json() == saved.json()
        assert api.get(path).json()["dangerZone"] == grants
        if granted_session is not None:
            api.cookies.clear()
            api.cookies.update(granted_session[0])
            api.headers["X-CSRF-Token"] = granted_session[1]
            assert api.get("/me").status_code == 401
        login_admin(api, auth_service, auth_settings, fake_cognito, identity)
        assert api.get("/me").json()["user"]["dangerZone"] == grants
        assert change(api, identity, body).status_code == 403
        granted_session = dict(api.cookies), api.headers["X-CSRF-Token"]
        api.cookies.clear()
        api.cookies.update(owner_cookies)
        api.headers["X-CSRF-Token"] = owner_csrf
        fake_cognito.claims, fake_cognito.user_changes = claims, attributes
