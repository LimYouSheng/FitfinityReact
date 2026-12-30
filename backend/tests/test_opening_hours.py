"""Singapore wall times are enforced at the point a new interval is reserved."""

from datetime import time, timedelta
from uuid import uuid4

import pytest
from sqlalchemy import text

from app import opening_hours as gym
from app.api.session_outcomes import duration
from app.models.training import TrainingSession
from tests import test_client_creation as clients
from tests import test_client_matching as matching
from tests import test_client_reactivation_review as reactivation
from tests import test_client_weekly_schedule as weekly
from tests import test_remuneration_api as pay
from tests import test_session_booking_api as bookings
from tests import test_trainer_availability as availability
from tests import test_trainer_creation as trainers
from tests.test_admin_api import invitations as invitations
from tests.test_staff_api import api as api
from tests.test_trainer_availability import trainer_api as trainer_api


def configure(monkeypatch, hours):
    monkeypatch.setattr(gym, "WEEK", gym.read_week(dict.fromkeys(gym.DAYS, hours)))


@pytest.mark.parametrize(
    "hours", [["23:00", "07:00"], ["07:00", "07:00"], ["7:00", "22:00"], [], ""]
)
def test_bad_interval_does_not_disable_checks(hours):
    with pytest.raises(ValueError):
        gym.read_week(dict.fromkeys(gym.DAYS, hours))


def test_unset_closed_and_boundary_hours_are_distinct(monkeypatch):
    for day, hours in enumerate(gym.WEEK):
        assert hours == ["05:00", "24:00"]
        assert "05:00–midnight SGT" in gym.outside_hours(day, time(4, 59), time(6))
        assert gym.intersect(day, time(4), time(23, 59)) == (time(5), time(23, 59))
    with pytest.raises(ValueError):
        gym.read_week({"Monday": None})
    monkeypatch.setattr(gym, "WEEK", gym.read_week(None))
    assert gym.outside_hours(0, time(0), time(23, 59)) is None
    days = dict.fromkeys(gym.DAYS, ["07:30", "21:30"])
    days.update(Saturday=["00:00", "24:00"], Sunday=None)
    monkeypatch.setattr(gym, "WEEK", gym.read_week(days))
    assert gym.outside_hours(0, time(7, 30), time(21, 30)) is None
    assert gym.outside_hours(0, time(7, 29), time(12))
    assert gym.outside_hours(4, time(20), time(21, 31))
    assert gym.intersect(5, time(0), time(23, 59)) == (time(0), time(23, 59))
    assert gym.intersect(6, time(10), time(11)) is None
    assert "closed on Sunday" in gym.outside_hours(6, time(10), time(11))


def rejected(response):
    assert response.status_code == 422, response.text
    assert response.json()["error"]["code"] == "outside_opening_hours"


@pytest.mark.database
def test_trainer_creation_checks_before_invitation(api, graph, invitations, domain_db, monkeypatch):
    configure(monkeypatch, ["10:00", "20:00"])
    before = trainers.counts(domain_db)
    rejected(trainers.create(api))
    assert trainers.counts(domain_db) == before
    assert "send" not in invitations.calls


@pytest.mark.database
def test_trainer_hours_preserve_original_receipt(trainer_api, graph, domain_db, monkeypatch):
    version, key = availability.direct(domain_db, graph), uuid4()
    configure(monkeypatch, ["09:00", "11:00"])
    result = availability.save(trainer_api, graph, version, key=key)
    assert result.status_code == 200
    configure(monkeypatch, None)
    assert availability.save(trainer_api, graph, version, key=key).json() == result.json()
    rejected(availability.save(trainer_api, graph, version + 1, availability.SLOTS[:1]))
    with domain_db.transaction() as session:
        assert availability.windows(session, graph) == availability.SLOTS


@pytest.mark.database
@pytest.mark.parametrize("graph", ["future"], indirect=True)
def test_matching_clips_old_hours_and_purchase_rechecks(api, domain_db, graph, monkeypatch):
    matching.declared_hours(domain_db, graph)
    configure(monkeypatch, ["11:30", "16:00"])
    day = gym.DAYS[graph["start_date"].weekday()]
    preference = {"days": [day], "from": "09:00", "to": "18:00"}
    result = matching.preview(api, graph, includeWindows=True, clientPreferences=[preference])
    assert result.json()["matches"][0]["windows"] == [
        [{"day": day, "from": "11:30", "to": "16:00"}]
    ]
    rejected(clients.post(api, graph))
    configure(monkeypatch, None)
    assert matching.preview(api, graph, clientPreferences=[preference]).json()["matches"] == []


@pytest.mark.database
def test_rescheduling_checks_both_single_and_weekly_changes(api, graph, monkeypatch):
    configure(monkeypatch, ["07:00", "11:30"])
    identity = graph["second_session_id"]
    prior = bookings.review(api, identity)
    rejected(bookings.save(api, identity, bookings.payload(api, identity)))
    rejected(weekly.save(api, graph, weekly.payload(api, graph)))
    assert bookings.review(api, identity) == prior


@pytest.mark.database
def test_reactivation_preserves_existing_times_and_checks_moves(api, graph, monkeypatch):
    reactivation.deactivate(api, graph)
    configure(monkeypatch, None)
    before = reactivation.read(api, graph)
    assert all(not row["error"] for row in before["rows"])
    moved = {str(graph["session_id"]): str(graph["end_date"] + timedelta(days=100))}
    response = reactivation.preview(api, graph, before["expected"], moved)
    row = next(r for r in response.json()["rows"] if r["id"] in moved)
    assert "closed" in row["error"]


@pytest.mark.database
def test_midnight_booking_keeps_its_day_duration_and_pay(api, domain_db, graph):
    identity = graph["session_id"]
    body = bookings.payload(api, identity, startsAt="23:00", endsAt="00:00")
    key = uuid4()
    response = bookings.save(api, identity, body, key)
    assert response.status_code == 200, response.text
    assert bookings.save(api, identity, body, key).json() == response.json()
    saved = bookings.review(api, identity)["session"]
    assert (saved["date"], saved["startsAt"], saved["endsAt"]) == (body["date"], "23:00", "00:00")
    with domain_db.transaction() as session:
        assert duration(session.get(TrainingSession, identity)) == 60
        assert (
            session.scalar(
                text("select ends_at::text from training_sessions where id = :id"), {"id": identity}
            )
            == "24:00:00"
        )
    other = graph["second_session_id"]
    overlap = bookings.payload(api, other, date=body["date"], startsAt="23:59", endsAt="00:00")
    assert bookings.save(api, other, overlap).status_code == 409
    for start, end in [("23:00", "00:01"), ("00:00", "00:00"), ("22:00", "21:00")]:
        invalid = bookings.payload(api, other, startsAt=start, endsAt=end)
        assert bookings.save(api, other, invalid).status_code == 422
    cycle = pay.complete(domain_db, graph)
    viewed = pay.detail(api, graph, cycle)
    assert viewed["minutes"] == 120
    assert pay.save(api, graph, cycle, viewed).status_code == 200
    assert pay.detail(api, graph, cycle)["minutes"] == 120


@pytest.mark.database
def test_midnight_trainer_availability_and_earlier_closing(
    trainer_api, graph, domain_db, monkeypatch
):
    version = availability.direct(domain_db, graph)
    slots = [{"weekday": 2, "startsAt": "21:00", "endsAt": "00:00"}]
    configure(monkeypatch, ["05:00", "23:59"])
    rejected(availability.save(trainer_api, graph, version, slots))
    configure(monkeypatch, ["05:00", "24:00"])
    overlap = slots + [{"weekday": 2, "startsAt": "23:00", "endsAt": "23:59"}]
    assert availability.save(trainer_api, graph, version, overlap).status_code == 422
    result = availability.save(trainer_api, graph, version, slots)
    assert result.status_code == 200, result.text
    with domain_db.transaction() as session:
        assert availability.windows(session, graph) == slots


@pytest.mark.database
@pytest.mark.parametrize("graph", ["future"], indirect=True)
def test_midnight_matching_and_fixed_weekly_schedule(api, graph, domain_db):
    declare_midnight_hours(domain_db, graph)
    day = gym.DAYS[graph["start_date"].weekday()]
    preference = {"days": [day], "from": "23:00", "to": "00:00"}
    match = matching.preview(api, graph, includeWindows=True, clientPreferences=[preference])
    assert match.status_code == 200, match.text
    slot = {"day": day, "from": "23:00", "to": "00:00"}
    assert match.json()["matches"][0]["windows"] == [[slot]]
    assert match.json()["matches"][0]["schedule"] == [slot]
    body = weekly.payload(api, graph)
    body["slots"][0].update(startsAt="23:00", endsAt="00:00")
    result = weekly.save(api, graph, body)
    assert result.status_code == 200, result.text
    assert weekly.read(api, graph)["slots"] == body["slots"]
    assert not matching.preview(api, graph, clientPreferences=[preference]).json()["matches"]


def declare_midnight_hours(domain_db, graph):
    matching.declared_hours(domain_db, graph)
    with domain_db.transaction() as session:
        session.execute(
            text(
                "UPDATE trainer_availability SET ends_at = '24:00', version = version + 1 "
                "WHERE trainer_id = :id"
            ),
            {"id": graph["trainer_id"]},
        )


@pytest.mark.database
@pytest.mark.parametrize("graph", ["future"], indirect=True)
def test_midnight_purchase_reopens_in_directory_and_calendar(api, domain_db, graph):
    declare_midnight_hours(domain_db, graph)
    payload = clients.body(graph)
    for field in ("clientPreferences", "fixedWeeklySchedule"):
        payload[field][0].update({"from": "23:00", "to": "00:00"})
    response = clients.post(api, graph, payload)
    assert response.status_code == 200, response.text
    identity = response.json()["id"]
    directory = api.get("/api/directory").json()
    client = next(c for c in directory["clients"] if c["id"] == identity)
    assert client["purchases"][0]["schedule"][0]["ends_at"] == "00:00:00"
    calendar = api.get("/api/session-calendar").json()
    sessions = [s for s in calendar["sessions"] if s["clientId"] == identity]
    assert sessions and all(s["endsAt"] == "00:00" for s in sessions)
    detail = api.get(f"/api/sessions/{sessions[0]['id']}/details").json()
    assert detail["session"]["endsAt"] == "00:00"
