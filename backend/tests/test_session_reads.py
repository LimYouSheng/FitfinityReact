"""Cover opens a read-only profile while calendar labels stay minimal."""

from uuid import uuid4

import pytest
from sqlalchemy import select

from app.api import session_reads
from app.models.people import ClientPerson, Trainer
from app.models.staff import StaffInvitation
from app.models.training import ExercisePlanItem, ExerciseResult, TrainingSession
from app.persistence import acknowledge
from tests.test_admin_api import create_admin, login_admin
from tests.test_admin_api import invitations as invitations
from tests.test_client_reactivation_review import snapshot
from tests.test_directory_api import covered_session
from tests.test_staff_api import api as api
from tests.test_staff_api import trainer_login

pytestmark = pytest.mark.database


def read(api, graph):
    response = api.get(f"/api/sessions/{graph['session_id']}/details")
    assert response.status_code == 200, response.text
    return response.json()


def test_detail_and_prepared_page_show_only_trainer_pending_flag(api, domain_db, graph):
    with domain_db.transaction() as session:
        trainer = session.get(Trainer, graph["trainer_id"])
        user_id = trainer.user_id
        session.add(
            StaffInvitation(
                first_sign_in_pending=True,
                user_id=user_id,
                request_key=uuid4(),
                request_sha256="a" * 64,
                actor_id=graph["owner_id"],
                actor_name="Owner",
            )
        )
    detail = read(api, graph)
    assert detail["trainer"]["onboardingPending"] is True
    assert set(detail["trainer"]) == {"id", "name", "status", "onboardingPending"}
    result = api.get("/api/portal/sessions", params={"period": "all", "prepare": True})
    assert result.status_code == 200, result.text
    page = result.json()
    assert "onboardingPending" not in page["value"]["trainers"][0]
    assert page["details"]
    for item in page["details"]:
        assert item["value"]["trainer"] == detail["trainer"]
    with domain_db.transaction() as session:
        invitation = session.scalar(
            select(StaffInvitation).where(StaffInvitation.user_id == user_id)
        )
        invitation.first_sign_in_pending = False
    assert "onboardingPending" not in read(api, graph)["trainer"]


def test_owner_calendar_is_persisted_scoped_labels_and_read_only(api, domain_db, graph):
    before = snapshot(domain_db)
    response = api.get("/api/session-calendar")
    assert response.status_code == 200, response.text
    data = response.json()
    assert data["viewerId"] == str(graph["owner_id"])
    assert {s["id"] for s in data["sessions"]} == {
        str(graph[k]) for k in ["session_id", "second_session_id"]
    }
    assert data["clients"] == [
        {
            "id": str(graph["client_id"]),
            "name": "Client One",
            "kind": "individual",
            "status": "active",
        }
    ]
    assert data["purchases"][0]["used"] == 0
    assert data["purchases"][0]["total"] == 2
    assert response.headers["cache-control"] == "no-store"
    assert snapshot(domain_db) == before


def test_cover_calendar_keeps_minimal_labels_and_allows_separate_notes_read(
    api, domain_db, graph, auth_settings, auth_service, fake_cognito
):
    covered_client, booking, other_trainer = covered_session(domain_db, graph)
    trainer_login(api, domain_db, graph, auth_settings, auth_service, fake_cognito)
    data = api.get("/api/session-calendar").json()
    assert len(data["sessions"]) == 3
    assert {t["id"] for t in data["trainers"]} == {str(graph["trainer_id"])}
    context = next(c for c in data["clients"] if c["id"] == str(covered_client))
    assert set(context) == {"id", "name", "kind", "status"}
    assert context["name"] == "Covered Couple"
    assert api.get(f"/api/sessions/{booking}/details").status_code == 200
    assert str(covered_client) not in [c["id"] for c in api.get("/api/directory").json()["clients"]]
    assert api.get(f"/api/clients/{covered_client}/notes").status_code == 200
    with domain_db.transaction() as session:
        excluded = session.scalar(
            select(TrainingSession.id).where(
                TrainingSession.client_id == covered_client,
                TrainingSession.trainer_id == other_trainer,
            )
        )
    assert api.get(f"/api/sessions/{excluded}/details").status_code == 404


def test_permanent_relationship_keeps_cover_history_separate_from_assignment(
    api, domain_db, graph, auth_settings, auth_service, fake_cognito
):
    _, _, other_trainer = covered_session(domain_db, graph)
    with domain_db.transaction() as session:
        session.get(TrainingSession, graph["second_session_id"]).trainer_id = other_trainer
    trainer_login(api, domain_db, graph, auth_settings, auth_service, fake_cognito)
    data = api.get("/api/session-calendar").json()
    historical = next(s for s in data["sessions"] if s["id"] == str(graph["second_session_id"]))
    assert historical["readAccess"] == "historical"
    assert (
        api.get(f"/api/sessions/{graph['second_session_id']}/details").json()["session"][
            "readAccess"
        ]
        == "historical"
    )


def test_admin_calendar_and_details_never_include_financial_or_profile_fields(
    api, domain_db, graph, invitations, auth_service, auth_settings, fake_cognito
):
    admin = create_admin(api).json()["id"]
    login_admin(api, auth_service, auth_settings, fake_cognito, admin)
    with domain_db.transaction() as session:
        person = session.scalar(
            select(ClientPerson).where(ClientPerson.client_id == graph["client_id"])
        )
        person.health_notes = "PRIVATE HEALTH SENTINEL"
    for path in ["/api/session-calendar", f"/api/sessions/{graph['session_id']}/details"]:
        response = api.get(path)
        assert response.status_code == 200, response.text
        for private in [
            "PRIVATE HEALTH SENTINEL",
            "peak_rate",
            "off_peak",
            "phone",
            "email",
            "assessments",
            "health_notes",
            "object_key",
            "bucket",
        ]:
            assert private not in response.text


def test_open_session_remains_undated_unnumbered_and_visible(api, domain_db, graph):
    with domain_db.transaction() as session:
        booking = session.get(TrainingSession, graph["session_id"])
        booking.schedule_state = "open"
        booking.training_date = booking.starts_at = booking.ends_at = booking.session_number = (
            booking.schedule_slot_id
        ) = None
    data = read(api, graph)["session"]
    assert data["scheduleState"] == "open"
    assert all(data[k] is None for k in ["date", "startsAt", "endsAt", "sessionNumber"])
    assert str(graph["session_id"]) in {
        s["id"] for s in api.get("/api/session-calendar").json()["sessions"]
    }


def test_cancelled_session_retains_its_real_status_and_dates(api, domain_db, graph):
    with domain_db.transaction() as session:
        session.get(TrainingSession, graph["session_id"]).status = "cancelled"
    data = read(api, graph)["session"]
    assert data["status"] == "cancelled" and data["date"] is not None


def test_plan_results_notes_and_truthful_handoff_are_read_from_storage(api, domain_db, graph):
    with domain_db.transaction() as session:
        plan = ExercisePlanItem(
            session_id=graph["session_id"],
            position=1,
            name="Stored Squat",
            weight="12 kg",
            reps="8",
            rounds="3",
            rest="60s",
            notes="Stored instruction",
        )
        session.add(plan)
        session.flush()
        session.add(
            ExerciseResult(
                session_id=graph["session_id"],
                plan_item_id=plan.id,
                name=plan.name,
                load_kg=12.5,
                reps=8,
                sets=3,
            )
        )
        booking = session.get(TrainingSession, graph["session_id"])
        booking.trainer_comments, booking.client_summary = "Stored outcome", "Stored summary"
        plan_id = plan.id
    data = read(api, graph)
    assert data["exercisePlan"][0]["id"] == str(plan_id)
    assert data["exercisePlan"][0]["notes"] == "Stored instruction"
    assert data["exercisePlan"][0]["videoAttached"] is False
    assert data["exerciseResults"][0]["planItemId"] == str(plan_id)
    assert data["exerciseResults"][0]["loadKg"] == 12.5
    assert data["trainerComments"] == "Stored outcome" and data["clientSummary"] == "Stored summary"
    assert data["whatsappOpenedAt"] is None and data["whatsappOpenCount"] == 0


def test_acknowledgement_correction_retains_both_actors_signature_and_single_credit(
    api, domain_db, graph
):
    def check_history(expected):
        client = str(graph["client_id"])
        history = api.get("/api/portal/sessions", params={"client": client, "period": "history"})
        assert history.status_code == 200, history.text
        assert history.json().get("lateNoShowIds", []) == expected
        assert "Initial note" not in history.text and "signature" not in history.text
        directory = api.get(
            "/api/portal/directory", params={"resource": "clients", "prepare": True}
        )
        assert directory.status_code == 200, directory.text
        records = directory.json()["prepared"]
        pages = next(row["sessions"] for row in records if row["profile"]["subject"] == client)
        assert next(page for page in pages if page["period"] == "history") == history.json()
        assert "lateNoShowIds" not in next(page for page in pages if page["period"] == "upcoming")

    strokes = [[{"x": 10, "y": 10}, {"x": 30, "y": 30}, {"x": 60, "y": 10}]]
    with domain_db.transaction() as session:
        booking = session.get(TrainingSession, graph["session_id"])
        acknowledge(
            session,
            booking.id,
            booking.version,
            graph["owner_id"],
            method="late_no_show",
            note="Initial note",
        )
    check_history([str(graph["session_id"])])
    with domain_db.transaction() as session:
        booking = session.get(TrainingSession, graph["session_id"])
        acknowledge(
            session,
            booking.id,
            booking.version,
            graph["owner_id"],
            method="signature",
            signer_name="Client One",
            strokes=strokes,
            note="Corrected",
        )
    check_history([])
    data = read(api, graph)
    assert data["session"]["status"] == "completed"
    assert [r["method"] for r in data["acknowledgementHistory"]] == ["late_no_show", "signature"]
    assert data["acknowledgementHistory"][1]["signature"] == strokes
    assert data["acknowledgementHistory"][0]["recordedBy"]["id"] == str(graph["owner_id"])
    assert data["purchase"]["used"] == 1
    assert api.get("/api/session-calendar").json()["purchases"][0]["used"] == 1
    assert "signature" not in api.get("/api/session-calendar").text


def test_calendar_capacity_fails_closed_instead_of_truncating(api, monkeypatch):
    monkeypatch.setattr(session_reads, "MAX_SESSIONS", 1)
    response = api.get("/api/session-calendar")
    assert response.status_code == 503 and response.json()["error"]["code"] == "calendar_capacity"


def test_missing_detail_has_no_context(api):
    response = api.get(f"/api/sessions/{uuid4()}/details")
    assert response.status_code == 404
    assert "client" not in response.text


@pytest.mark.parametrize(
    "path", ["/api/session-calendar", "/api/sessions/10000000-0000-4000-8000-000000000001"]
)
def test_signed_out_session_reads_are_rejected(api, path):
    api.cookies.clear()
    assert api.get(path).status_code == 401


def test_completed_cover_keeps_session_evidence_but_not_temporary_profile(
    api, domain_db, graph, auth_settings, auth_service, fake_cognito
):
    client_id, booking_id, _ = covered_session(domain_db, graph)
    with domain_db.transaction() as session:
        booking = session.get(TrainingSession, booking_id)
        acknowledge(session, booking.id, booking.version, graph["user_id"], method="late_no_show")
    trainer_login(api, domain_db, graph, auth_settings, auth_service, fake_cognito)
    data = api.get(f"/api/sessions/{booking_id}/details").json()
    assert data["session"]["status"] == "completed"
    assert data["acknowledgementHistory"][0]["recordedBy"]["id"] == str(graph["user_id"])
    assert set(data["client"]) == {"id", "name", "kind", "status"}
    assert api.get(f"/api/sessions/{booking_id}/client").status_code == 404
    assert api.get(f"/api/clients/{client_id}/notes").status_code == 404

    # An independent relationship never turns completed cover into an editable booking.
    from app.models.people import Client

    with domain_db.transaction() as session:
        session.get(Client, client_id).trainer_id = graph["trainer_id"]
    assert api.get(f"/api/sessions/{booking_id}/summary-review").status_code == 404
    selection = {
        "kind": "session",
        "targetId": str(booking_id),
        "purchaseId": data["purchase"]["id"],
    }
    assert (
        api.post(
            "/api/report-sharing/review", headers={"Idempotency-Key": str(uuid4())}, json=selection
        ).status_code
        == 404
    )


@pytest.mark.parametrize("expired", [False, True])
def test_video_presence_respects_expiry_without_exposing_storage_or_mutating_media(
    api, domain_db, graph, expired, monkeypatch
):
    from datetime import UTC, datetime, timedelta

    from app.models.media import MediaAsset

    now = datetime.now(UTC)
    with domain_db.transaction() as session:
        plan = ExercisePlanItem(session_id=graph["session_id"], position=1, name="Recorded Squat")
        session.add(plan)
        session.flush()
        media = MediaAsset(
            purpose="session_video",
            status="ready",
            bucket="private-fixture",
            object_key="private-object",
            original_filename="clip.mp4",
            content_type="video/mp4",
            size_bytes=1024,
            content_sha256="a" * 64,
            uploaded_by=graph["user_id"],
            client_id=graph["client_id"],
            purchase_id=graph["purchase_id"],
            session_id=graph["session_id"],
            original_session_id=graph["session_id"],
            original_plan_item_id=plan.id,
            expires_at=now + timedelta(days=1),
        )
        session.add(media)
        session.flush()
        media_id = media.id
    if expired:

        class FutureClock(datetime):
            @classmethod
            def now(cls, tz=None):
                return now + timedelta(days=3)

        monkeypatch.setattr(session_reads, "datetime", FutureClock)
    response = api.get(f"/api/sessions/{graph['session_id']}/details")
    assert response.status_code == 200, response.text
    assert response.json()["exercisePlan"][0]["videoAttached"] is (not expired)
    assert "private-fixture" not in response.text and "private-object" not in response.text
    with domain_db.transaction() as session:
        assert session.get(MediaAsset, media_id).status == "ready"


def test_conditional_calendar_returns_complete_bounded_values_and_fresh_identity(api, graph):
    assert api.get("/me").json()["readCaching"] is True
    all_rows = api.get("/api/session-calendar").json()["sessions"]
    first_date = min(row["date"] for row in all_rows)
    params = {"view": "calendar", "start": first_date, "end": first_date}
    first = api.get("/api/portal/view", params=params)
    assert first.status_code == 200, first.text
    result = first.json()
    assert result["identity"]["user"]["id"] == str(graph["owner_id"])
    assert result["unchanged"] is False
    assert len(result["value"]["sessions"]) == 1
    assert all(row["date"] == first_date for row in result["value"]["sessions"])
    second = api.get("/api/portal/view", params={**params, "revision": result["revision"]})
    assert second.status_code == 200, second.text
    assert second.json()["unchanged"] is True
    assert second.json()["value"] is None
    assert second.json()["identity"]["csrfToken"] == result["identity"]["csrfToken"]
    assert api.get("/api/portal/view", params={**params, "end": "2099-01-01"}).status_code == 422
    assert api.get("/api/portal/view", params={"view": "calendar"}).status_code == 422


def test_conditional_session_includes_child_changes_without_parent_version(api, domain_db, graph):
    with domain_db.transaction() as session:
        session.add(
            ExercisePlanItem(session_id=graph["session_id"], position=1, name="Original child")
        )
    params = {"view": "session", "subject": str(graph["session_id"])}
    first = api.get("/api/portal/view", params=params)
    assert first.status_code == 200, first.text
    first = first.json()
    with domain_db.transaction() as session:
        plan = session.scalar(
            select(ExercisePlanItem).where(ExercisePlanItem.session_id == graph["session_id"])
        )
        plan.name = "Updated child without parent bump"
    second = api.get("/api/portal/view", params={**params, "revision": first["revision"]})
    assert second.status_code == 200, second.text
    second = second.json()
    assert second["unchanged"] is False
    assert second["value"]["session"]["version"] == first["value"]["session"]["version"]
    assert second["revision"] != first["revision"]
    assert second["scope"]["authority"] == first["scope"]["authority"]
    assert any(
        row["name"] == "Updated child without parent bump"
        for row in second["value"]["exercisePlan"]
    )


def test_conditional_foreign_session_does_not_accept_an_old_revision(
    api, domain_db, graph, auth_settings, auth_service, fake_cognito
):
    _, _, other_trainer = covered_session(domain_db, graph)
    params = {"view": "session", "subject": str(graph["session_id"])}
    with domain_db.transaction() as session:
        session.get(TrainingSession, graph["session_id"]).trainer_id = other_trainer
    trainer_login(api, domain_db, graph, auth_settings, auth_service, fake_cognito)
    response = api.get("/api/portal/view", params={**params, "revision": "0" * 64})
    assert response.status_code == 200, response.text
    # Historical read is legitimate; it must not grant current cover or editing.
    assert response.json()["scope"]["limitedClient"] is False
    assert response.json()["scope"]["outcomeCorrection"] is False
    missing = api.get(
        "/api/portal/view",
        params={
            "view": "session",
            "subject": str(uuid4()),
            "revision": response.json()["revision"],
        },
    )
    assert missing.status_code == 404


def test_conditional_view_requires_current_session_binding(api, graph):
    params = {"view": "session", "subject": str(graph["session_id"])}
    revision = api.get("/api/portal/view", params=params).json()["revision"]
    token = api.headers.pop("X-CSRF-Token")
    try:
        for headers in ({}, {"X-CSRF-Token": "0" * 64}):
            response = api.get(
                "/api/portal/view", params={**params, "revision": revision}, headers=headers
            )
            assert response.status_code == 403, response.text
            assert response.json()["error"]["code"] == "CSRF_REJECTED"
    finally:
        api.headers["X-CSRF-Token"] = token
    security = api.app.openapi()["paths"]["/api/portal/view"]["get"]["security"]
    assert security == [{"StaffSession": [], "SessionCSRF": []}]


def test_bounded_calendar_never_silently_truncates(api, monkeypatch):
    rows = api.get("/api/session-calendar").json()["sessions"]
    monkeypatch.setattr(session_reads, "MAX_RECORDS", 1)
    response = api.get(
        "/api/portal/view",
        params={
            "view": "calendar",
            "start": min(row["date"] for row in rows),
            "end": max(row["date"] for row in rows),
        },
    )
    assert response.status_code == 503, response.text
    assert response.json()["error"]["code"] == "calendar_capacity"
    assert "value" not in response.json()


def test_session_pages_filter_before_pagination_and_keep_complete_minimal_labels(
    api, domain_db, graph
):
    from datetime import timedelta

    from app.models.people import Client
    from app.persistence import add_purchase
    from tests.domain_fixtures import purchase_parts
    from tests.test_open_sessions import make_open

    for index in range(5):
        with domain_db.transaction() as session:
            client = session.get(Client, graph["client_id"])
            purchase, slots, preferences, bookings = purchase_parts(
                graph, graph["end_date"] + timedelta(days=1 + index * 100)
            )
            add_purchase(
                session,
                purchase,
                slots,
                preferences,
                bookings,
                expected_client_version=client.version,
            )
    params = {"period": "all", "status": "not_planned", "query": "Client One"}
    first = api.get("/api/portal/sessions", params=params)
    assert first.status_code == 200, first.text
    second = api.get("/api/portal/sessions", params={**params, "page": 2})
    assert second.status_code == 200, second.text
    a, b = first.json(), second.json()
    spaced = api.get(
        "/api/portal/sessions", params={**params, "page": 2, "query": " Client\t   One "}
    ).json()
    assert spaced["value"]["sessions"] == b["value"]["sessions"]
    assert spaced["total"] == a["total"] == b["total"] == 12
    assert a["pageCount"] == b["pageCount"] == 2
    assert len(a["value"]["sessions"]) == 10
    assert len(b["value"]["sessions"]) == 2
    rows = a["value"]["sessions"] + b["value"]["sessions"]
    assert len({row["id"] for row in rows}) == 12
    assert [row["date"] for row in rows] == sorted(row["date"] for row in rows)
    for envelope in [a, b]:
        assert envelope["identity"]["user"]["id"] == str(graph["owner_id"])
        assert {c["id"] for c in envelope["value"]["clients"]} == {
            r["clientId"] for r in envelope["value"]["sessions"]
        }
    assert api.get("/api/portal/sessions", params={**params, "query": "%"}).json()["total"] == 0
    assert api.get("/api/portal/sessions", params={**params, "page": 999}).json()["page"] == 2
    assert (
        api.get(
            "/api/portal/sessions", params={"start": "2027-02-01", "end": "2027-01-01"}
        ).status_code
        == 422
    )

    # Finish the two oldest bookings and postpone the last. The order must
    # apply across page boundaries, even for a filtered, prepared page.
    with domain_db.transaction() as session:
        for key in ("session_id", "second_session_id"):
            booking = session.get(TrainingSession, graph[key])
            acknowledge(
                session, booking.id, booking.version, graph["owner_id"], method="late_no_show"
            )
        make_open(session, bookings[1].id)
    filters = {"period": "all", "query": "Client One", "prepare": True}
    ordered = []
    for number in (1, 2):
        page = api.get("/api/portal/sessions", params={**filters, "page": number})
        assert page.status_code == 200, page.text
        ordered.extend(page.json()["value"]["sessions"])
    expected = [rows[-1], *rows[2:-1], rows[1], rows[0]]
    assert [row["id"] for row in ordered] == [row["id"] for row in expected]
    assert ordered[0]["scheduleState"] == "open"
    unfinished = api.get("/api/portal/sessions", params={**filters, "status": "not_completed"})
    assert unfinished.status_code == 200, unfinished.text
    assert unfinished.json()["total"] == 10
    assert unfinished.json()["pageCount"] == 1
    assert unfinished.json()["value"]["sessions"] == ordered[:10]
    assert [row["status"] for row in ordered[10:]] == ["completed", "completed"]
    filtered = api.get(
        "/api/portal/sessions",
        params={**filters, "start": rows[2]["date"], "end": rows[4]["date"]},
    ).json()["value"]["sessions"]
    assert [row["id"] for row in filtered] == [row["id"] for row in ordered[:4]]


def test_session_page_retains_role_scope_and_requires_binding(
    api, domain_db, graph, auth_settings, auth_service, fake_cognito
):
    covered_session(domain_db, graph)
    trainer_login(api, domain_db, graph, auth_settings, auth_service, fake_cognito)
    expected = api.get("/api/session-calendar").json()
    response = api.get("/api/portal/sessions", params={"period": "all"})
    assert response.status_code == 200, response.text
    value = response.json()["value"]
    assert {r["id"] for r in value["sessions"]} == {r["id"] for r in expected["sessions"]}
    assert all(set(client) == {"id", "name", "kind", "status"} for client in value["clients"])
    assert api.get("/api/portal/sessions", headers={"X-CSRF-Token": "f" * 64}).status_code == 403


def test_client_session_pages_require_full_profile_scope_and_keep_foreign_rows_out(
    api, domain_db, graph, auth_settings, auth_service, fake_cognito
):
    covered_client, _, _ = covered_session(domain_db, graph)
    params = {"period": "all", "client": str(graph["client_id"])}
    response = api.get("/api/portal/sessions", params=params)
    assert response.status_code == 200, response.text
    rows = response.json()["value"]["sessions"]
    assert rows and all(row["clientId"] == str(graph["client_id"]) for row in rows)
    assert response.json()["client"] == str(graph["client_id"])
    assert (
        api.get("/api/portal/sessions", params={**params, "client": str(covered_client)}).json()[
            "total"
        ]
        > 0
    )
    trainer_login(api, domain_db, graph, auth_settings, auth_service, fake_cognito)
    response = api.get("/api/portal/sessions", params=params)
    assert response.status_code == 200, response.text
    assert response.json()["value"]["sessions"]
    assert all(
        row["trainerId"] == str(graph["trainer_id"]) for row in response.json()["value"]["sessions"]
    )
    covered = api.get("/api/portal/sessions", params={**params, "client": str(covered_client)})
    assert covered.status_code == 200, covered.text
    [row] = covered.json()["value"]["sessions"]
    assert row["trainerId"] == str(graph["trainer_id"])
