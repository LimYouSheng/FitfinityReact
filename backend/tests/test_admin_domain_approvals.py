"""Approved domain commands retain real PostgreSQL versions, receipts and business guards."""

from uuid import uuid4

import pytest

from tests.test_admin_api import invitations as invitations
from tests.test_admin_approvals import identities as identities
from tests.test_staff_api import api as api

pytestmark = pytest.mark.database


def enable(api, identities, area):
    """Set the legacy restriction bit, blocking this entire group."""
    return set_blocked(api, identities, area, True)


def set_blocked(api, identities, area, blocked):
    from app.models.admin_management import ACTION_GROUPS

    group = next((keys for keys in ACTION_GROUPS if area in keys), (area,))
    admin_id, use = identities
    use("owner")
    path = f"/api/staff/admins/{admin_id}"
    current = api.get(path).json()
    result = api.post(
        path,
        json={
            "expectedVersion": current["version"],
            "operation": "approvals",
            "approvalNeeded": {**current["approvalNeeded"], **dict.fromkeys(group, blocked)},
        },
        headers={"Idempotency-Key": str(uuid4())},
    )
    assert result.status_code == 200, result.text
    use("admin")
    return use


def scenario(api, graph, operation, domain_db=None):
    client, trainer, booking = (
        str(graph[key]) for key in ["client_id", "trainer_id", "session_id"]
    )
    if operation == "trainer.reactivate":
        from tests.test_trainer_reactivation import body, deactivate

        deactivate(domain_db, graph)
        return (
            "trainerLifecycle",
            f"/api/trainers/{trainer}/reactivation",
            body(graph),
            "/api/trainer-reactivations",
            "/api/directory",
        )
    if operation == "assessment.create":
        from tests.test_staff_api import body

        person = next(
            row for row in api.get("/api/directory").json()["clients"] if row["id"] == client
        )["people"][0]
        path = f"/api/people/{person['id']}/assessments"
        return "assessments", path, body(), "/api/assessment-saves", path
    if operation == "client.notes":
        read = f"/api/clients/{client}/notes"
        before = api.get(read).json()
        return (
            "clientDetails",
            read,
            {"expectedVersion": before["version"], "patch": {"remarks": "Reviewed coaching note"}},
            "/api/client-note-saves",
            read,
        )
    if operation == "client.details":
        from tests.test_client_details import payload

        return (
            "clientDetails",
            f"/api/clients/{client}/personal-details",
            payload(api, graph),
            "/api/client-detail-saves",
            "/api/directory",
        )
    if operation == "trainer.details":
        return (
            "trainerDetails",
            f"/api/trainers/{trainer}/personal-details",
            {"expectedVersion": 1, "patch": {"name": "Reviewed Trainer"}},
            "/api/trainer-detail-saves",
            "/api/directory",
        )
    if operation == "trainer.approvals":
        from tests.test_trainer_approvals import CONTROLS

        return (
            "trainerAssignment",
            f"/api/trainers/{trainer}/approvals",
            {"expectedVersion": 1, "approvalNeeded": CONTROLS},
            "/api/trainer-approval-saves",
            "/api/directory",
        )
    if operation == "client.deactivate":
        before = api.get(f"/api/clients/{client}/deactivation").json()
        body = {
            "expectedVersion": before["version"],
            "expectedTrainerId": before["trainerId"],
            "purchases": [
                {k: p[k] for k in ["id", "version", "status"]} for p in before["purchases"]
            ],
        }
        return (
            "clientLifecycle",
            f"/api/clients/{client}/deactivation",
            body,
            "/api/client-deactivations",
            "/api/directory",
        )
    if operation == "session.plan":
        from tests.test_session_plans_api import item

        read = f"/api/sessions/{booking}/plan-review"
        before = api.get(read).json()
        return (
            "sessionContent",
            f"/api/sessions/{booking}/plan",
            {"expected": before["expected"], "items": [item()]},
            "/api/session-plans",
            read,
        )
    if operation == "session.booking":
        from tests.test_session_booking_api import payload

        return (
            "sessionScheduling",
            f"/api/sessions/{booking}/booking",
            payload(api, booking),
            "/api/session-booking-saves",
            f"/api/sessions/{booking}/booking-review",
        )
    if operation == "session.outcome":
        from tests.test_session_outcomes_api import measurement, setup_plan

        _, item_id = setup_plan(api, graph)
        read = f"/api/sessions/{booking}/outcome-review"
        before = api.get(read).json()
        return (
            "sessionContent",
            f"/api/sessions/{booking}/outcome",
            {
                "expected": before["expected"],
                "trainerComments": "Reviewed outcome",
                "measurements": [measurement(item_id)],
            },
            "/api/session-outcomes",
            read,
        )
    if operation == "session.acknowledge":
        from tests.test_session_acknowledgements_api import signed_review

        signed_review(api, domain_db, graph["session_id"])
        read = f"/api/sessions/{booking}/acknowledgement-review"
        before = api.get(read).json()
        return (
            "sessionAcknowledgement",
            f"/api/sessions/{booking}/acknowledgement",
            {"expected": before["expected"], "method": "late_no_show"},
            "/api/session-acknowledgements",
            "/api/directory",
        )
    if operation == "session.summary":
        read = f"/api/sessions/{booking}/summary-review"
        before = api.get(read).json()
        return (
            "sessionContent",
            f"/api/sessions/{booking}/summary",
            {"expected": before["expected"], "summary": "Reviewed summary"},
            "/api/session-summaries",
            read,
        )
    raise AssertionError(operation)


def domain_state(api, path):
    response = api.get(path)
    assert response.status_code == 200, response.text
    state = response.json()
    if path == "/api/directory":
        state.pop("serverAt")
    return state


def test_assignment_supervision_cannot_authorize_trainer_permissions(api, graph, identities):
    area, path, body, recovery, read = scenario(api, graph, "trainer.approvals")
    enable(api, identities, area)
    key = uuid4()
    before = domain_state(api, read)
    assert api.post(path, json=body, headers={"Idempotency-Key": str(key)}).status_code == 403
    assert api.get(f"{recovery}/{key}").status_code == 403
    assert api.get("/api/admin-requests").json() == []
    assert domain_state(api, read) == before


@pytest.mark.parametrize(
    "operation",
    [
        "client.notes",
        "client.details",
        "trainer.details",
        "client.deactivate",
        "session.plan",
        "session.summary",
        "session.booking",
        "session.outcome",
        "session.acknowledge",
        "trainer.reactivate",
        "assessment.create",
    ],
)
def test_blocked_domain_changes_only_apply_after_an_explicit_grant(
    api, graph, identities, operation, domain_db
):
    area, path, body, recovery, read = scenario(api, graph, operation, domain_db)
    use = enable(api, identities, area)
    before = domain_state(api, read)
    key = uuid4()
    result = api.post(path, json=body, headers={"Idempotency-Key": str(key)})
    assert result.status_code == 403, result.text
    assert domain_state(api, read) == before
    assert api.get("/api/admin-requests").json() == []
    assert api.get(f"{recovery}/{key}").status_code in {403, 404}
    use("owner")
    assert api.get("/api/admin-requests").json() == []
    set_blocked(api, identities, area, False)
    permitted = api.post(path, json=body, headers={"Idempotency-Key": str(key)})
    assert permitted.status_code == 200, permitted.text
    original = api.get(f"{recovery}/{key}")
    assert original.status_code == 200, original.text
    replay = api.post(path, json=body, headers={"Idempotency-Key": str(key)})
    assert replay.status_code == 200 and replay.json() == original.json(), replay.text
    after = domain_state(api, read)
    assert after != before
    if operation == "client.notes":
        assert after["remarks"] == "Reviewed coaching note"
        assert after["healthNotes"] == before["healthNotes"]
    if operation == "session.summary":
        assert after["summary"] == "Reviewed summary"
    if operation == "assessment.create":
        assert len(after["items"]) == 1
        assert after["items"][0]["answers"] == {"eyes_open_1": 0}
    if operation == "trainer.reactivate":
        trainer = next(row for row in after["trainers"] if row["id"] == str(graph["trainer_id"]))
        assert trainer["status"] == "active" and trainer["version"] == 3
        assert after["clients"] == before["clients"]
    if operation == "session.acknowledge":
        client = next(row for row in after["clients"] if row["id"] == str(graph["client_id"]))
        purchase = next(
            row for row in client["purchases"] if row["id"] == str(graph["purchase_id"])
        )
        assert purchase["used"] == 1
    if operation == "session.outcome":
        assert after["trainerComments"] == "Reviewed outcome"
        assert after["rows"][0]["loadKg"] == 20
    if operation == "session.booking":
        assert after["session"]["startsAt"] == "12:00"
    assert api.get("/api/admin-requests").json() == []


@pytest.mark.parametrize("uncertain", [False, True])
def test_disabled_invitation_never_reaches_provider(api, identities, invitations, uncertain):
    from tests.test_trainer_creation import ADMIN_TRAINER_BODY, create

    enable(api, identities, "trainerCreation")
    calls = list(invitations.calls)
    key = uuid4()
    for _ in range(2 if uncertain else 1):
        assert create(api, ADMIN_TRAINER_BODY, key).status_code == 403
    assert all(call == "config" for call in invitations.calls[len(calls) :])
    assert api.get("/api/admin-requests").json() == []
    set_blocked(api, identities, "trainerCreation", False)
    created = create(api, ADMIN_TRAINER_BODY, key)
    assert created.status_code == 200, created.text
    after = list(invitations.calls)
    assert create(api, ADMIN_TRAINER_BODY, key).json() == created.json()
    assert all(call == "config" for call in invitations.calls[len(after) :])


@pytest.mark.parametrize("media", [True, False])
def test_disabled_library_blocks_before_upload_and_publication(
    api, identities, media_store, domain_db, media
):
    from sqlalchemy import select

    from app.models.media import LibrarySaveIntent
    from tests.test_exercise_library_api import attach_store, commit, media_input, reserve, upload

    attach_store(api, media_store)
    before = api.get("/api/exercise-library").json()
    options = {"upload": media_input()} if media else {}
    key, result = reserve(api, **options)
    assert result.status_code == 403
    with domain_db.transaction() as session:
        assert (
            session.scalar(select(LibrarySaveIntent).where(LibrarySaveIntent.request_key == key))
            is None
        )
    set_blocked(api, identities, "exerciseLibrary", False)
    _, result = reserve(api, key=key, **options)
    assert result.status_code == 200
    if media:
        upload(api, key)
    enable(api, identities, "exerciseLibrary")
    assert commit(api, key).status_code == 403
    assert api.get("/api/exercise-library").json() == before
    assert api.get("/api/admin-requests").json() == []
    set_blocked(api, identities, "exerciseLibrary", False)
    saved = commit(api, key)
    assert saved.status_code == 200, saved.text
    assert commit(api, key).json() == saved.json()


def test_admin_profile_probe_preserves_owner_target_then_receipt_lock_order(
    api, graph, domain_db, identities, database_settings
):
    """An Owner holding the target must not wait on an Admin blocked by that same row."""
    from concurrent.futures import ThreadPoolExecutor
    from contextlib import ExitStack
    from threading import Event
    from uuid import UUID

    from sqlalchemy import event, select, text

    from app.api.trainer_details import SaveTrainerDetails, save
    from app.auth.errors import AuthError
    from app.authorization import Principal
    from app.database import Database
    from app.models.people import StaffUser, Trainer

    waiting = Event()
    peer = Database(database_settings)
    admin = Principal(UUID(identities[0]), "Admin", "admin", None)
    owner = Principal(graph["owner_id"], "Owner", "owner", None)
    body = SaveTrainerDetails(expectedVersion=1, patch={"name": "Admin competing name"})

    def observe(connection, cursor, statement, parameters, context, many):
        if "FROM staff_users" in statement and "FOR UPDATE" in statement:
            waiting.set()

    def competing():
        try:
            with peer.transaction() as session:
                save(session, admin, graph["trainer_id"], uuid4(), body)
        except AuthError as failure:
            return failure.code
        return "unexpected_success"

    with ExitStack() as resources, ThreadPoolExecutor(max_workers=1) as pool:
        resources.callback(peer.close)
        with domain_db.transaction() as session:
            session.scalar(
                select(StaffUser).where(StaffUser.id == graph["user_id"]).with_for_update()
            )
            event.listen(peer.engine, "before_cursor_execute", observe)
            try:
                work = pool.submit(competing)
                assert waiting.wait(5), "Admin did not reach the held target row"
                assert session.scalar(text("SELECT pg_try_advisory_xact_lock(714602037)")), (
                    "Admin reversed the target/receipt lock order"
                )
                saved = save(
                    session,
                    owner,
                    graph["trainer_id"],
                    uuid4(),
                    SaveTrainerDetails(expectedVersion=1, patch={"name": "Owner winning name"}),
                )
                assert saved.version == 2
            finally:
                event.remove(peer.engine, "before_cursor_execute", observe)
        assert work.result(timeout=5) == "state_conflict"
    with domain_db.transaction() as session:
        assert session.get(Trainer, graph["trainer_id"]).name == "Owner winning name"
