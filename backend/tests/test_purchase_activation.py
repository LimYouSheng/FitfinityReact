"""Directory reads never promote purchases or replace package trainer assignments."""

from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta

import pytest
from sqlalchemy import event, select, text

from app.models.people import Client, ClientPerson, LifecycleEvent
from app.models.training import PackagePurchase, TrainingSession
from app.persistence import add_purchase
from tests.domain_fixtures import purchase_parts
from tests.test_client_deactivation_api import row_values
from tests.test_client_renewal_review import another_trainer
from tests.test_staff_api import api as api
from tests.test_staff_api import trainer_login

pytestmark = pytest.mark.database


def snapshot(domain_db):
    with domain_db.transaction() as session:
        return {
            model.__tablename__: [
                row_values(row) for row in session.scalars(select(model).order_by(model.id))
            ]
            for model in [Client, ClientPerson, PackagePurchase, TrainingSession]
        }


def queued(domain_db, graph, days_from_today=0, trainer_id=None):
    with domain_db.transaction() as session:
        today = session.scalar(
            text("SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Singapore')::date")
        )
        parts = purchase_parts(graph, today + timedelta(days=days_from_today))
        purchase, _, _, bookings = parts
        if trainer_id:
            purchase.trainer_id = purchase.purchased_trainer_id = trainer_id
            for booking in bookings:
                booking.trainer_id = trainer_id
        client = session.get(Client, graph["client_id"])
        add_purchase(session, *parts, expected_client_version=client.version)
        return purchase.id


def freeze_current(domain_db, graph):
    with domain_db.transaction() as session:
        current = session.get(PackagePurchase, graph["purchase_id"])
        effect = LifecycleEvent(
            purchase_id=current.id,
            status="inactive",
            reason="owner",
            actor_id=graph["owner_id"],
            actor_name="Owner Original",
        )
        session.add(effect)
        session.flush()
        current.status, current.lifecycle_event_id = "inactive", effect.id


@pytest.mark.parametrize("days", [1, 0, -120])
def test_future_started_and_expired_purchases_do_not_promote(api, domain_db, graph, days):
    identity = queued(domain_db, graph, days)
    freeze_current(domain_db, graph)
    before = snapshot(domain_db)
    for _ in range(2):
        response = api.get("/api/directory")
        assert response.status_code == 200, response.text
        assert snapshot(domain_db) == before
        client = next(c for c in response.json()["clients"] if c["id"] == str(graph["client_id"]))
        assert {p["id"] for p in client["purchases"]} == {str(identity), str(graph["purchase_id"])}


def test_new_purchase_keeps_its_trainer_without_replacing_existing_assignment(
    api, domain_db, graph
):
    with domain_db.transaction() as session:
        trainer = another_trainer(session)
        trainer.gender = "Female"
        trainer_id = trainer.id
    identity = queued(domain_db, graph, trainer_id=trainer_id)
    freeze_current(domain_db, graph)
    before = snapshot(domain_db)
    response = api.get("/api/directory")
    assert response.status_code == 200, response.text
    client = next(c for c in response.json()["clients"] if c["id"] == str(graph["client_id"]))
    purchases = {p["id"]: p for p in client["purchases"]}
    assert purchases[str(identity)]["trainer_id"] == str(trainer_id)
    assert purchases[str(graph["purchase_id"])]["trainer_id"] == str(graph["trainer_id"])
    assert purchases[str(identity)]["schedule"][0]["starts_at"] == "10:00:00"
    assert snapshot(domain_db) == before


def test_multiple_started_purchases_are_preserved_independently(api, domain_db, graph):
    first = queued(domain_db, graph, -30)
    second = queued(domain_db, graph)
    assert first != second
    freeze_current(domain_db, graph)
    before = snapshot(domain_db)
    assert api.get("/api/directory").status_code == 200
    assert snapshot(domain_db) == before


def test_concurrent_directory_reads_do_not_mutate_packages(api, domain_db, graph):
    queued(domain_db, graph)
    freeze_current(domain_db, graph)
    before = snapshot(domain_db)
    with ThreadPoolExecutor(max_workers=2) as executor:
        responses = list(executor.map(lambda _: api.get("/api/directory"), range(2)))
    assert [r.status_code for r in responses] == [200, 200]
    assert snapshot(domain_db) == before


def test_directory_does_not_attempt_package_updates(api, domain_db, graph):
    queued(domain_db, graph)
    freeze_current(domain_db, graph)
    before = snapshot(domain_db)

    def reject_update(*args):
        raise AssertionError("A directory read attempted to update a package")

    event.listen(PackagePurchase, "before_update", reject_update)
    try:
        assert api.get("/api/directory").status_code == 200
    finally:
        event.remove(PackagePurchase, "before_update", reject_update)
    assert snapshot(domain_db) == before


def test_existing_trainer_keeps_assignment_when_another_purchase_starts(
    api, domain_db, graph, auth_settings, auth_service, fake_cognito
):
    queued(domain_db, graph)
    trainer_login(api, domain_db, graph, auth_settings, auth_service, fake_cognito)
    before = snapshot(domain_db)
    assert api.get(f"/api/clients/{graph['client_id']}/notes").status_code == 200
    assert api.get(f"/api/clients/{graph['client_id']}").status_code == 200
    response = api.get("/api/directory")
    assert response.status_code == 200, response.text
    assert [row["id"] for row in response.json()["clients"]] == [str(graph["client_id"])]
    assert snapshot(domain_db) == before
