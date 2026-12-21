"""Sharing approval binds persisted content and never performs a device/provider action."""

from uuid import uuid4

import pytest
from sqlalchemy import func, select

from app.models.evidence import ReportAudit
from tests.test_admin_api import invitations as invitations
from tests.test_admin_approvals import identities as identities
from tests.test_admin_domain_approvals import enable, set_blocked
from tests.test_session_media_api import recording as recording
from tests.test_session_summaries_api import review, save
from tests.test_staff_api import api as api

pytestmark = pytest.mark.database


def selection(graph):
    return {
        "kind": "session",
        "targetId": str(graph["session_id"]),
        "purchaseId": str(graph["purchase_id"]),
        "includeSummary": True,
        "videoIds": [],
    }


def prepare(api, graph):
    body = selection(graph)
    response = api.post(
        "/api/report-sharing/review", headers={"Idempotency-Key": str(uuid4())}, json=body
    )
    assert response.status_code == 200, response.text
    return {**body, "expected": response.json()["expected"], "at": "2026-11-01T00:00:00Z"}


@pytest.mark.parametrize("outcome", ["approved", "rejected", "stale"])
def test_report_permission_is_live_and_has_no_delivery_effect(
    api, graph, domain_db, identities, outcome
):
    body, key = prepare(api, graph), uuid4()

    def submit():
        return api.post("/api/report-sharing", json=body, headers={"Idempotency-Key": str(key)})

    use = enable(api, identities, "sessionPdfSharing")
    assert submit().status_code == 403
    assert (
        api.post(
            "/api/report-sharing/review",
            json=selection(graph),
            headers={"Idempotency-Key": str(uuid4())},
        ).status_code
        == 403
    )
    assert api.get("/api/admin-requests").json() == []
    if outcome != "rejected":
        set_blocked(api, identities, "sessionContent", False)
    use("owner")
    assert api.get(f"/api/report-sharing/{key}").status_code == 404
    if outcome == "stale":
        assert (
            save(
                api, graph["session_id"], review(api, graph["session_id"]), "Later reviewed text"
            ).status_code
            == 200
        )
    use("admin")
    recovered = submit()
    assert recovered.status_code == {"approved": 200, "rejected": 403, "stale": 409}[outcome], (
        recovered.text
    )
    if outcome == "approved":
        frozen = recovered.json()["inputs"]
        assert frozen["summary"].startswith("Session duration: 60 minutes")
        assert "No exercises planned." in frozen["summary"]
        assert "acknowledgementHistory" not in frozen
        assert "trainerComments" not in frozen
        assert (
            api.post("/api/report-sharing", json=body, headers={"Idempotency-Key": str(key)}).json()
            == recovered.json()
        )
        use("owner")
        assert (
            save(
                api, graph["session_id"], review(api, graph["session_id"]), "Changed after approval"
            ).status_code
            == 200
        )
        use("admin")
        assert submit().status_code == 409
    with domain_db.transaction() as session:
        assert session.scalar(select(func.count()).select_from(ReportAudit)) == 0


def test_report_authorization_without_policy_is_read_only_and_rejects_foreign_selection(
    api, graph, identities
):
    identities[1]("admin")
    body = prepare(api, graph)
    result = api.post("/api/report-sharing", json=body, headers={"Idempotency-Key": str(uuid4())})
    assert result.status_code == 200, result.text
    assert api.get("/api/admin-requests").json() == []
    assert (
        api.post(
            "/api/report-sharing/review",
            headers={"Idempotency-Key": str(uuid4())},
            json={**selection(graph), "purchaseId": str(uuid4())},
        ).status_code
        == 404
    )
    assert (
        api.post(
            "/api/report-sharing/review",
            headers={"Idempotency-Key": str(uuid4())},
            json={**selection(graph), "videoIds": [str(uuid4())]},
        ).status_code
        == 409
    )
    assert (
        api.post(
            "/api/report-sharing/review",
            headers={"Idempotency-Key": str(uuid4())},
            json={**selection(graph), "includeSummary": False},
        ).status_code
        == 409
    )


def test_progress_sharing_uses_the_session_permission_and_rechecks_signed_measurements(
    api, graph, domain_db, identities
):
    from app.models.training import TrainingSession
    from app.persistence import acknowledge
    from tests.test_session_outcomes_api import STROKES, measurement, setup_plan
    from tests.test_session_outcomes_api import review as outcome_review
    from tests.test_session_outcomes_api import save as outcome_save

    identities[1]("owner")
    identity, plan_id = setup_plan(api, graph)

    def summary():
        reviewed = api.post(
            "/api/report-sharing/review",
            headers={"Idempotency-Key": str(uuid4())},
            json=selection(graph),
        )
        assert reviewed.status_code == 200, reviewed.text
        return reviewed.json()["inputs"]["summary"]

    before = summary()
    assert "Planned exercises (1)." in before
    assert "completed" not in before
    assert (
        outcome_save(
            api, identity, outcome_review(api, identity), [measurement(plan_id)]
        ).status_code
        == 200
    )
    with domain_db.transaction() as session:
        booking = session.get(TrainingSession, identity)
        acknowledge(
            session,
            identity,
            booking.version,
            graph["owner_id"],
            method="signature",
            signer_name="Client One",
            strokes=STROKES,
        )
    assert summary() == before.replace("Planned exercises", "Exercises completed")
    _, use = identities
    use("admin")
    body = {
        "kind": "progress",
        "targetId": str(graph["client_id"]),
        "purchaseId": str(graph["purchase_id"]),
    }
    viewed = api.post(
        "/api/report-sharing/review", headers={"Idempotency-Key": str(uuid4())}, json=body
    )
    assert viewed.status_code == 200, viewed.text
    assert viewed.json()["inputs"]["client"]["strengthProgress"][0]["points"][0]["load"] == 20
    key = uuid4()

    def submit():
        return api.post(
            "/api/report-sharing",
            json={**body, "expected": viewed.json()["expected"], "at": "2026-11-01T00:00:00Z"},
            headers={"Idempotency-Key": str(key)},
        )

    enable(api, identities, "progressReportSharing")
    assert submit().status_code == 403
    assert (
        api.post(
            "/api/report-sharing/review",
            json=selection(graph),
            headers={"Idempotency-Key": str(uuid4())},
        ).status_code
        == 403
    )
    assert api.get("/api/admin-requests").json() == []
    set_blocked(api, identities, "sessionPdfSharing", False)
    assert submit().status_code == 200
    use("owner")
    assert (
        outcome_save(
            api, identity, outcome_review(api, identity), [measurement(plan_id, 35)]
        ).status_code
        == 200
    )
    use("admin")
    assert submit().status_code == 409


def test_admin_recordings_bind_current_files_and_checks_access_for_captions(
    api, graph, identities, recording
):
    from tests.test_session_media_api import publish

    _, item, _ = recording
    _, use = identities
    use("owner")
    _, clip = publish(api, graph, item)
    captions = {**selection(graph), "videoIds": [str(item)]}
    files = {**captions, "recordingVersion": clip["version"]}

    def preview(payload):
        return api.post(
            "/api/report-sharing/review",
            headers={"Idempotency-Key": str(uuid4())},
            json=payload,
        )

    use("admin")
    direct = preview(files)
    assert direct.status_code == 200, direct.text
    assert direct.json()["directRecordingShare"] is True
    assert api.get("/api/admin-requests").json() == []
    reviewed = direct.json()
    assert reviewed["expected"] != preview(captions).json()["expected"]
    key = uuid4()

    def submit():
        return api.post(
            "/api/report-sharing",
            json={**files, "expected": reviewed["expected"], "at": "2026-11-01T00:00:00Z"},
            headers={"Idempotency-Key": str(key)},
        )

    enable(api, identities, "sessionPdfSharing")
    assert (
        preview(files).status_code == preview(captions).status_code == submit().status_code == 403
    )
    assert api.get("/api/admin-requests").json() == []
    set_blocked(api, identities, "sessionPdfSharing", False)
    assert submit().json()["inputs"] == reviewed["inputs"]
    use("owner")
    publish(api, graph, item)
    use("admin")
    assert preview(files).status_code == 409
    assert submit().status_code == 409
