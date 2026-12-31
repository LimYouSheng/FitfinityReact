"""Weekly time edits preserve purchased history and enforce current assignment/approval."""

from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, time, timedelta
from types import SimpleNamespace
from uuid import uuid4
from zoneinfo import ZoneInfo

import pytest
from sqlalchemy import func, literal, select, text
from sqlalchemy.exc import DBAPIError

from app.api import client_weekly_schedule as weekly
from app.api import client_weekly_schedule_save as command
from app.models.api import ClientWeeklyScheduleReceipt
from app.models.communications import ChangeRequest, SessionEvent
from app.models.people import Client, Trainer
from app.models.training import PackagePurchase, PurchaseScheduleSlot, TrainingSession
from app.persistence import acknowledge, add_client, add_purchase
from tests.domain_fixtures import person, purchase_parts
from tests.domain_fixtures import weekly_calendar as weekly_calendar
from tests.request_budget import request_budget
from tests.test_admin_api import create_admin, login_admin
from tests.test_admin_api import invitations as invitations
from tests.test_client_assignment_review import add_replacement_trainer
from tests.test_client_assignment_review import replacement as replacement
from tests.test_client_reactivation_review import snapshot
from tests.test_package_reactivation_review import freeze
from tests.test_staff_api import api as api
from tests.test_staff_api import trainer_login

pytestmark = pytest.mark.database


@pytest.fixture
def future(domain_db, graph):
    with domain_db.transaction() as session:
        today = session.scalar(
            text("SELECT (clock_timestamp() AT TIME ZONE 'Asia/Singapore')::date")
        )
        booking = session.get(TrainingSession, graph["second_session_id"])
        slot = session.scalar(
            select(PurchaseScheduleSlot).where(
                PurchaseScheduleSlot.purchase_id == booking.purchase_id
            )
        )
        booking.training_date = today + timedelta(days=(slot.weekday - today.weekday()) % 7 or 7)


def read(api, graph):
    response = api.get(f"/api/clients/{graph['client_id']}/weekly-schedule-review")
    assert response.status_code == 200, response.text
    return response.json()


def payload(api, graph):
    viewed = read(api, graph)
    return {
        "expected": viewed["expected"],
        "slots": [{**s, "startsAt": "11:00", "endsAt": "12:00"} for s in viewed["slots"]],
    }


def save(api, graph, body, key=None):
    return api.post(
        f"/api/clients/{graph['client_id']}/weekly-schedule",
        json=body,
        headers={"Idempotency-Key": str(key or uuid4())},
    )


def test_weekly_change_past_the_last_calendar_date_rejects_preview_and_save(api, domain_db, graph):
    with domain_db.transaction() as session:
        session.get(TrainingSession, graph["second_session_id"]).training_date = date.max
    before = snapshot(domain_db)
    body = payload(api, graph)
    body["slots"][0]["weekday"] = 6
    for endpoint in ["weekly-schedule-review", "weekly-schedule"]:
        response = api.post(
            f"/api/clients/{graph['client_id']}/{endpoint}",
            json=body,
            headers={"Idempotency-Key": str(uuid4())},
        )
        assert response.status_code == 422
        assert response.json()["error"]["code"] == "SCHEDULE_DATE_RANGE"
        assert snapshot(domain_db) == before


def test_owner_review_preview_and_atomic_save_preserve_purchased_terms(
    api, domain_db, graph, future
):
    before = snapshot(domain_db)
    viewed = read(api, graph)
    assert viewed["outcome"] == "applied"
    assert [s["id"] for s in viewed["sessions"]] == [str(graph["second_session_id"])]
    body, key = payload(api, graph), uuid4()
    preview = api.post(
        f"/api/clients/{graph['client_id']}/weekly-schedule-review",
        json=body,
        headers={"Idempotency-Key": str(uuid4())},
    )
    assert preview.json() == {
        "expected": viewed["expected"],
        "outcome": "applied",
        "updatedSessions": 1,
    }
    assert snapshot(domain_db) == before
    response = save(api, graph, body, key)
    assert response.status_code == 200, response.text
    assert response.json() == {
        "outcome": "applied",
        "client": {"id": str(graph["client_id"]), "version": viewed["version"] + 1},
        "requestId": None,
        "updatedSessions": 1,
    }
    assert save(api, graph, body, key).json() == response.json()
    assert api.get(f"/api/client-weekly-schedules/{key}").json() == response.json()
    with domain_db.transaction() as session:
        slot = session.scalar(
            select(PurchaseScheduleSlot).where(
                PurchaseScheduleSlot.purchase_id == graph["purchase_id"]
            )
        )
        assert slot.starts_at == time(11) and slot.purchased_starts_at == time(10)
        assert slot.version == 2
        old = session.get(TrainingSession, graph["session_id"])
        new = session.get(TrainingSession, graph["second_session_id"])
        assert old.starts_at == time(10) and new.starts_at == time(11)
        assert new.training_date.isoformat() == viewed["sessions"][0]["date"]
        assert session.scalar(select(func.count()).select_from(SessionEvent)) == 1
        assert session.scalar(select(func.count()).select_from(ClientWeeklyScheduleReceipt)) == 1
    changed = {**body, "slots": [{**s, "startsAt": "11:30"} for s in body["slots"]]}
    assert save(api, graph, changed, key).status_code == 409


def test_admin_applies_without_financial_or_clinical_projection(
    api, invitations, domain_db, graph, future, auth_service, auth_settings, fake_cognito
):
    admin = create_admin(api).json()["id"]
    login_admin(api, auth_service, auth_settings, fake_cognito, admin)
    viewed = read(api, graph)
    assert set(viewed) == {
        "id",
        "version",
        "name",
        "purchaseId",
        "purchaseVersion",
        "trainerId",
        "trainerVersion",
        "outcome",
        "expected",
        "slots",
        "sessions",
    }
    assert save(api, graph, payload(api, graph)).status_code == 200


@pytest.mark.parametrize("supervised", [True, False])
def test_current_trainer_follows_current_approval_controls(
    api,
    domain_db,
    graph,
    future,
    supervised,
    auth_service,
    auth_settings,
    fake_cognito,
):
    with domain_db.transaction() as session:
        replacement = add_replacement_trainer(session)
        session.get(Trainer, graph["trainer_id"]).approve_weekly_schedule = supervised
        session.get(Client, graph["client_id"]).trainer_id = replacement
    trainer_login(api, domain_db, graph, auth_settings, auth_service, fake_cognito)
    if supervised:
        before = snapshot(domain_db)
        response = api.get(f"/api/clients/{graph['client_id']}/weekly-schedule-review")
        assert response.status_code == 403
        assert snapshot(domain_db) == before
    else:
        assert read(api, graph)["trainerId"] == str(graph["trainer_id"])
        result = save(api, graph, payload(api, graph))
        assert result.status_code == 200
        assert result.json()["outcome"] == "applied"
    with domain_db.transaction() as session:
        assert session.scalar(select(ChangeRequest)) is None
        assert session.get(TrainingSession, graph["second_session_id"]).starts_at == time(
            10 if supervised else 11
        )


def test_inactive_current_purchase_retains_sessions_but_updates_standing_times(
    api, domain_db, graph, future
):
    with domain_db.transaction() as session:
        freeze(session, graph, session.get(PackagePurchase, graph["purchase_id"]))
    before = snapshot(domain_db)["training_sessions"]
    assert read(api, graph)["sessions"] == []
    response = save(api, graph, payload(api, graph))
    assert response.status_code == 200, response.text
    assert response.json()["updatedSessions"] == 0
    assert snapshot(domain_db)["training_sessions"] == before
    with domain_db.transaction() as session:
        assert session.get(PackagePurchase, graph["purchase_id"]).status == "inactive"
        assert session.scalar(select(PurchaseScheduleSlot)).starts_at == time(11)


@pytest.mark.parametrize("locked", ["open", "cancelled", "completed"])
def test_open_cancelled_and_completed_sessions_retain_times(api, domain_db, graph, future, locked):
    identity = graph["session_id"] if locked == "completed" else graph["second_session_id"]
    with domain_db.transaction() as session:
        booking = session.get(TrainingSession, identity)
        if locked == "open":
            booking.schedule_state = "open"
            booking.training_date = booking.starts_at = booking.ends_at = None
            booking.session_number = booking.schedule_slot_id = None
        elif locked == "cancelled":
            booking.status = "cancelled"
        else:
            acknowledge(
                session, booking.id, booking.version, graph["user_id"], method="late_no_show"
            )
    before = next(b for b in snapshot(domain_db)["training_sessions"] if b["id"] == identity)
    assert save(api, graph, payload(api, graph)).status_code == 200
    assert (
        next(b for b in snapshot(domain_db)["training_sessions"] if b["id"] == identity) == before
    )


@pytest.mark.parametrize("changed", ["client", "purchase", "slot", "session", "approval"])
def test_stale_review_cannot_overwrite_new_evidence(api, domain_db, graph, future, changed):
    body = payload(api, graph)
    with domain_db.transaction() as session:
        if changed == "client":
            session.get(Client, graph["client_id"]).remarks = "Changed"
        elif changed == "purchase":
            session.get(PackagePurchase, graph["purchase_id"]).version += 1
        elif changed == "slot":
            session.scalar(select(PurchaseScheduleSlot)).ends_at = time(11, 30)
        elif changed == "session":
            session.get(TrainingSession, graph["second_session_id"]).training_date += timedelta(
                days=1
            )
        else:
            session.get(Trainer, graph["trainer_id"]).approve_weekly_schedule = False
    before = snapshot(domain_db)
    assert save(api, graph, body).status_code == 409
    assert snapshot(domain_db) == before


def test_competing_occupied_booking_blocks_preview_and_save(api, domain_db, graph, future):
    with domain_db.transaction() as session:
        booking = session.get(TrainingSession, graph["second_session_id"])
        client = add_client(
            session,
            Client(name="Other", kind="individual", trainer_id=graph["trainer_id"]),
            [person("Other")],
        )
        purchase, slots, preferences, bookings = purchase_parts(
            graph, booking.training_date, client_id=client.id, stage="current"
        )
        for slot in slots:
            slot.starts_at = slot.purchased_starts_at = time(11)
            slot.ends_at = slot.purchased_ends_at = time(12)
        for row in bookings:
            row.starts_at, row.ends_at = time(11), time(12)
        add_purchase(session, purchase, slots, preferences, bookings, expected_client_version=1)
    before, body = snapshot(domain_db), payload(api, graph)
    response = save(api, graph, body)
    assert response.status_code == 409 and response.json()["error"]["code"] == "SCHEDULE_CONFLICT"
    assert snapshot(domain_db) == before


def test_new_time_cannot_move_today_session_into_elapsed_time(api, domain_db, graph, monkeypatch):
    with domain_db.transaction() as session:
        today = session.scalar(
            text("SELECT (clock_timestamp() AT TIME ZONE 'Asia/Singapore')::date")
        )
    # Keep the proposed interval inside gym hours so the elapsed-time guard runs.
    for clock in (time(5, 1), time(12), time(23, 59, 35)):
        instant = datetime.combine(today, clock, ZoneInfo("Asia/Singapore"))
        with domain_db.transaction() as session:
            booking = session.get(TrainingSession, graph["second_session_id"])
            booking.training_date = today
            booking.starts_at = (instant + timedelta(seconds=1)).time()
            booking.ends_at = (instant + timedelta(seconds=2)).time()
        before = snapshot(domain_db)
        monkeypatch.setattr(
            weekly,
            "func",
            SimpleNamespace(clock_timestamp=lambda instant=instant: literal(instant)),
        )
        viewed = read(api, graph)
        assert [row["id"] for row in viewed["sessions"]] == [str(graph["second_session_id"])]
        body = {
            "expected": viewed["expected"],
            "slots": [
                {**s, "weekday": today.weekday(), "startsAt": "05:00", "endsAt": "05:01"}
                for s in viewed["slots"]
            ],
        }
        response = save(api, graph, body)
        assert response.status_code == 409, response.text
        assert response.json()["error"]["code"] == "state_conflict"
        assert snapshot(domain_db) == before
        with domain_db.transaction() as session:
            assert session.scalar(select(SessionEvent)) is None
            assert session.scalar(select(ClientWeeklyScheduleReceipt)) is None


@pytest.mark.parametrize("invalid", ["unchanged", "foreign", "duplicate"])
def test_weekly_edit_requires_changed_values_and_original_slot_ids(api, graph, future, invalid):
    viewed = read(api, graph)
    body = payload(api, graph)
    if invalid == "unchanged":
        body["slots"] = viewed["slots"]
    if invalid == "foreign":
        body["slots"][0]["id"] = str(uuid4())
    if invalid == "duplicate":
        body["slots"].append(body["slots"][0])
    assert save(api, graph, body).status_code == (
        422 if invalid in {"unchanged", "duplicate"} else 409
    )


def test_failed_notice_rolls_back_times_history_and_receipt(
    api, domain_db, graph, future, monkeypatch
):
    before, body = snapshot(domain_db), payload(api, graph)

    def fail(*args):
        raise RuntimeError("notice failed")

    monkeypatch.setattr(command, "notify", fail)
    assert save(api, graph, body).status_code == 500
    assert snapshot(domain_db) == before
    with domain_db.transaction() as session:
        assert session.scalar(select(SessionEvent)) is None
        assert session.scalar(select(ClientWeeklyScheduleReceipt)) is None


def test_concurrent_identical_request_has_one_effect(api, domain_db, graph, future):
    body, key = payload(api, graph), uuid4()
    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(lambda _: save(api, graph, body, key), range(2)))
    assert all(r.status_code == 200 for r in results)
    assert results[0].json() == results[1].json()
    with domain_db.transaction() as session:
        assert session.scalar(select(func.count()).select_from(ClientWeeklyScheduleReceipt)) == 1


def test_receipt_privacy_and_immutable_populated_downgrade(
    api, invitations, domain_db, graph, future, auth_service, auth_settings, fake_cognito, migrate
):
    admin = create_admin(api).json()["id"]
    key = uuid4()
    assert save(api, graph, payload(api, graph), key).status_code == 200
    login_admin(api, auth_service, auth_settings, fake_cognito, admin)
    assert api.get(f"/api/client-weekly-schedules/{key}").status_code == 404
    with pytest.raises(DBAPIError, match="immutable"), domain_db.transaction() as session:
        session.delete(session.scalar(select(ClientWeeklyScheduleReceipt)))
    # Newly created Admins retain default approval selections. Their newer migration
    # must reject downgrade before the older attribution/weekly receipt boundary.
    with pytest.raises(DBAPIError, match="Admin management downgrade refused"):
        migrate("downgrade", "20261013_0029")
    with domain_db.transaction() as session:
        assert session.scalar(select(func.count()).select_from(ClientWeeklyScheduleReceipt)) == 1


def test_unassigned_trainer_cannot_review_preview_or_save_another_client(
    api, domain_db, graph, replacement, auth_service, auth_settings, fake_cognito
):
    body = payload(api, graph)
    with domain_db.transaction() as session:
        client = add_client(
            session,
            Client(name="Other", kind="individual", trainer_id=replacement),
            [person("Other")],
        )
        identity = client.id
    trainer_login(api, domain_db, graph, auth_settings, auth_service, fake_cognito)
    with domain_db.transaction() as session:
        session.get(PackagePurchase, graph["purchase_id"]).trainer_id = replacement
    own_identity = graph["client_id"]
    assert api.get(f"/api/clients/{own_identity}/weekly-schedule-review").status_code == 404
    assert save(api, graph, body).status_code == 404
    assert (
        api.post(
            f"/api/clients/{own_identity}/weekly-schedule-review",
            json=body,
            headers={"Idempotency-Key": str(uuid4())},
        ).status_code
        == 404
    )
    other = {**graph, "client_id": identity}
    assert api.get(f"/api/clients/{identity}/weekly-schedule-review").status_code == 404
    assert save(api, other, body).status_code == 404
    assert (
        api.post(
            f"/api/clients/{identity}/weekly-schedule-review",
            json=body,
            headers={"Idempotency-Key": str(uuid4())},
        ).status_code
        == 404
    )


def test_queued_purchase_schedule_and_bookings_are_unchanged(api, domain_db, graph, future):
    with domain_db.transaction() as session:
        today = session.scalar(
            text("SELECT (clock_timestamp() AT TIME ZONE 'Asia/Singapore')::date")
        )
        purchase, slots, preferences, bookings = purchase_parts(
            graph, max(today + timedelta(days=30), graph["end_date"] + timedelta(days=1))
        )
        add_purchase(
            session,
            purchase,
            slots,
            preferences,
            bookings,
            expected_client_version=session.get(Client, graph["client_id"]).version,
        )
        queued = purchase.id
    with domain_db.transaction() as session:
        before = [
            (b.id, b.version, b.training_date, b.starts_at, b.ends_at)
            for b in session.scalars(
                select(TrainingSession)
                .where(TrainingSession.purchase_id == queued)
                .order_by(TrainingSession.id)
            )
        ]
    assert save(api, graph, payload(api, graph)).status_code == 200
    with domain_db.transaction() as session:
        after = [
            (b.id, b.version, b.training_date, b.starts_at, b.ends_at)
            for b in session.scalars(
                select(TrainingSession)
                .where(TrainingSession.purchase_id == queued)
                .order_by(TrainingSession.id)
            )
        ]
        assert before == after
        assert session.scalar(
            select(PurchaseScheduleSlot).where(PurchaseScheduleSlot.purchase_id == queued)
        ).starts_at == time(10)


def test_weekly_change_on_shared_calendar_checks_conflict_and_keeps_exact_times(
    api, domain_db, fake_cognito, weekly_calendar
):
    from tests.test_session_undo_api import assert_retired, latest

    target = weekly_calendar[0]
    with request_budget(domain_db, fake_cognito, reads=1, statements=9):
        body = payload(api, target)
    path = f"/api/clients/{target['client_id']}/weekly-schedule-review"

    def preview(data):
        return api.post(path, json=data, headers={"Idempotency-Key": str(uuid4())})

    def calendar():
        with domain_db.transaction() as session:
            return session.execute(
                select(
                    TrainingSession.id,
                    TrainingSession.client_id,
                    TrainingSession.training_date,
                    TrainingSession.starts_at,
                    TrainingSession.ends_at,
                    TrainingSession.trainer_id,
                ).order_by(TrainingSession.id)
            ).all()

    original = calendar()
    conflict_body = dict(body, slots=[dict(body["slots"][0], startsAt="09:30", endsAt="10:30")])
    assert preview(conflict_body).status_code == 409
    assert save(api, target, conflict_body).status_code == 409
    assert calendar() == original
    with request_budget(domain_db, fake_cognito, reads=1, statements=10):
        reviewed = preview(body)
    assert reviewed.json()["updatedSessions"] == 12
    key = uuid4()
    with request_budget(domain_db, fake_cognito, reads=1, statements=36):
        result = save(api, target, body, key)
    assert result.status_code == 200, result.text
    assert result.json()["updatedSessions"] == 12
    with request_budget(domain_db, fake_cognito, reads=1, statements=6):
        assert save(api, target, body, key).json() == result.json()
    assert calendar() == [
        (r.id, r.client_id, r.training_date, time(11), time(12), r.trainer_id)
        if r.client_id == target["client_id"]
        else r
        for r in original
    ]
    changed = calendar()
    assert_retired(api, latest(domain_db))
    assert calendar() == changed


def test_weekly_revocation_between_review_and_save(
    api, graph, domain_db, fake_cognito, auth_service, auth_settings, future
):
    with domain_db.transaction() as session:
        session.get(Trainer, graph["trainer_id"]).approve_weekly_schedule = False
    trainer_login(api, domain_db, graph, auth_settings, auth_service, fake_cognito)
    data = payload(api, graph)
    with domain_db.transaction() as session:
        session.get(Trainer, graph["trainer_id"]).approve_weekly_schedule = True
    before = snapshot(domain_db)
    for hour in [11, 12, 13, 14]:
        data["slots"][0].update(startsAt=f"{hour}:00", endsAt=f"{hour + 1}:00")
        with request_budget(domain_db, fake_cognito, reads=1, statements=25):
            assert save(api, graph, data).status_code == 403
    assert snapshot(domain_db) == before


@pytest.mark.parametrize("action", ["preview", "save", "availability"])
def test_scheduling_loses_authority_on_signout_during_provider_check(
    api, graph, domain_db, fake_cognito, auth_settings, auth_service, monkeypatch, future, action
):
    from tests import test_trainer_availability as availability

    if action == "availability":
        trainer_login(api, domain_db, graph, auth_settings, auth_service, fake_cognito)
    else:
        body = payload(api, graph)
    before = snapshot(domain_db)
    handle = api.cookies.get(auth_settings.session_cookie)
    user = fake_cognito.user

    def signout(access):
        result = user(access)
        auth_service.sign_out(handle)
        return result

    monkeypatch.setattr(fake_cognito, "user", signout)
    if action == "availability":
        result = availability.save(api, graph)
    elif action == "preview":
        result = api.post(
            f"/api/clients/{graph['client_id']}/weekly-schedule-review",
            json=body,
            headers={"Idempotency-Key": str(uuid4())},
        )
    else:
        result = save(api, graph, body)
    assert result.status_code == 401
    assert snapshot(domain_db) == before
    with domain_db.transaction() as session:
        assert session.scalar(select(func.count()).select_from(ChangeRequest)) == 0


def test_weekday_only_edit_includes_a_manually_moved_booking_without_undo(
    api, domain_db, graph, future
):
    from tests.test_session_undo_api import assert_retired, latest

    with domain_db.transaction() as session:
        booking = session.get(TrainingSession, graph["second_session_id"])
        old_day = booking.training_date.weekday()
        new_day = (old_day + 1) % 7
        manual = booking.training_date + timedelta(days=10)
        booking.training_date = manual
        booking.starts_at, booking.ends_at = time(15), time(16)
    view = read(api, graph)
    body = {"expected": view["expected"], "slots": [{**view["slots"][0], "weekday": new_day}]}
    preview = api.post(
        f"/api/clients/{graph['client_id']}/weekly-schedule-review",
        json=body,
        headers={"Idempotency-Key": str(uuid4())},
    )
    assert preview.json()["updatedSessions"] == 1
    assert save(api, graph, body).json()["updatedSessions"] == 1
    with domain_db.transaction() as session:
        booking = session.get(TrainingSession, graph["second_session_id"])
        assert booking.training_date == manual + timedelta(days=new_day - manual.weekday())
        assert (booking.starts_at, booking.ends_at) == (time(10), time(11))
        slot = session.get(PurchaseScheduleSlot, booking.schedule_slot_id)
        assert (slot.weekday, slot.purchased_weekday) == (new_day, old_day)
        event = session.scalar(select(SessionEvent))
        assert (event.old_date, event.new_date) == (manual, booking.training_date)
    assert_retired(api, latest(domain_db))
    with domain_db.transaction() as session:
        booking = session.get(TrainingSession, graph["second_session_id"])
        assert booking.training_date != manual
        assert session.get(PurchaseScheduleSlot, booking.schedule_slot_id).weekday == new_day


def test_weekly_schedule_does_not_fill_a_deferred_cover(api, domain_db, graph, future, replacement):
    from tests.test_trainer_deactivation import read as review_deactivation
    from tests.test_trainer_deactivation import save as deactivate

    booking_id = graph["second_session_id"]
    with domain_db.transaction() as session:
        session.get(TrainingSession, booking_id).trainer_id = replacement
    cover = {**graph, "trainer_id": replacement}
    batch = review_deactivation(api, cover)
    choice = {"expected": batch["expected"], "replacements": {str(booking_id): None}}
    assert deactivate(api, cover, choice).status_code == 200
    viewed = read(api, graph)
    assert viewed["trainerId"] == str(graph["trainer_id"])
    assert viewed["sessions"][0]["trainerId"] is None
    saved = save(api, graph, payload(api, graph))
    assert saved.status_code == 200, saved.text
    with domain_db.transaction() as session:
        booked = session.get(TrainingSession, booking_id)
        assert booked.trainer_id is None
        assert booked.starts_at == time(11)
