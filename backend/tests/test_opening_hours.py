"""Singapore wall times are enforced at the point a new interval is reserved."""

from datetime import time, timedelta
from uuid import uuid4

import pytest

from app import opening_hours as gym
from tests import test_client_creation as clients
from tests import test_client_matching as matching
from tests import test_client_reactivation_review as reactivation
from tests import test_client_weekly_schedule as weekly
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
