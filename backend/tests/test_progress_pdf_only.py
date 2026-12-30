"""Verify PDF-only progress sharing and the separate transactional mail dispatcher."""

from datetime import UTC, datetime, timedelta
from unittest.mock import Mock
from uuid import uuid4

import pytest
from sqlalchemy import select

from app.email_delivery import dispatch_one
from app.models.email_delivery import EmailDelivery, LegacyEmailReportReceipt
from app.models.people import ClientPerson
from app.models.training import TrainingSession
from app.persistence import acknowledge
from tests.request_budget import request_budget
from tests.test_session_outcomes_api import STROKES, measurement, setup_plan
from tests.test_session_outcomes_api import review as outcome_review
from tests.test_session_outcomes_api import save as outcome_save
from tests.test_staff_api import api as api

pytestmark = pytest.mark.database


def post(api, path, body, key=None):
    return api.post(path, json=body, headers={"Idempotency-Key": str(key or uuid4())})


@pytest.fixture
def progress_selection(api, graph, domain_db):
    identity, plan_id = setup_plan(api, graph)
    result = outcome_save(api, identity, outcome_review(api, identity), [measurement(plan_id)])
    assert result.status_code == 200, result.text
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
        person = session.scalar(
            select(ClientPerson).where(ClientPerson.client_id == graph["client_id"])
        )
        person.email = "synthetic-client@example.test"
    api.app.state.auth_settings.transactional_email_enabled = True
    domain_db.sessions.configure(info={"transactional_email_enabled": True})
    return {
        "kind": "progress",
        "targetId": str(graph["client_id"]),
        "purchaseId": str(graph["purchase_id"]),
        "includeSummary": True,
        "videoIds": [],
    }


def test_progress_review_share_and_history_never_queue_mail(
    api, domain_db, progress_selection, fake_cognito
):
    route = "/api/report-sharing"
    with request_budget(domain_db, fake_cognito, reads=1, statements=7):
        report = post(api, route + "/review", progress_selection).json()
    share = dict(progress_selection, expected=report["expected"], at="2026-12-12T12:00:00+00:00")
    with request_budget(domain_db, fake_cognito, reads=1, statements=7):
        authorized = post(api, route, share)
    assert authorized.status_code == 200, authorized.text
    assert authorized.json()["expected"] == report["expected"]
    assert authorized.json()["inputs"]["client"] == report["inputs"]["client"]
    path = f"/api/clients/{progress_selection['targetId']}/report-actions"
    action = {"purchaseId": progress_selection["purchaseId"], "kind": "pdf_share_opened"}
    key = uuid4()
    first = post(api, path, action, key)
    assert first.status_code == 200, first.text
    assert first.json()["kind"] == "pdf_share_opened"
    assert post(api, path, action, key).json() == first.json()
    assert api.get(f"/api/report-actions/{key}").json() == first.json()
    with domain_db.transaction() as session:
        assert session.scalar(select(EmailDelivery)) is None
        assert session.scalar(select(LegacyEmailReportReceipt)) is None


@pytest.mark.parametrize("action", ["review", "send", "receipt"])
def test_retired_report_routes_are_absent_even_with_mail_enabled(
    api, domain_db, graph, progress_selection, action
):
    path = "/api/report-email"
    if action == "review":
        result = post(api, path + "/review", progress_selection)
    elif action == "send":
        result = post(api, path, {**progress_selection, "expected": "0" * 64})
    else:
        # Even the original actor with a valid pre-retirement receipt gets no route.
        key = uuid4()
        receipt = {"requestId": str(key), "queued": 1}
        with domain_db.transaction() as session:
            session.add(
                LegacyEmailReportReceipt(
                    actor_id=graph["owner_id"],
                    request_key=key,
                    request_sha256="a" * 64,
                    result=receipt,
                )
            )
        result = api.get(f"{path}/{key}")
        with domain_db.transaction() as session:
            assert session.scalar(select(LegacyEmailReportReceipt.result)) == receipt
    assert result.status_code == 404, result.text
    with domain_db.transaction() as session:
        assert session.scalar(select(EmailDelivery)) is None


@pytest.mark.parametrize("attempts", [0, 2])
def test_old_report_waiting_for_dispatch_or_retry_is_never_sent(domain_db, attempts):
    from tests.test_transactional_email import queued

    now = datetime.now(UTC)
    identity = uuid4()
    with domain_db.transaction() as session:
        session.add(
            EmailDelivery(
                id=identity,
                created_at=now - timedelta(days=1),
                event_key=f"report.email:{identity}",
                kind="progress_report",
                recipient="former@example.test",
                subject="Historical report",
                body="Frozen body",
                attempts=attempts,
                available_at=now - timedelta(minutes=1),
            )
        )
    welcome = queued(domain_db)
    provider = Mock()
    provider.send.return_value = "synthetic-ses-id"
    assert dispatch_one(domain_db, provider)["state"] == "failed"
    provider.send.assert_not_called()
    assert dispatch_one(domain_db, provider) == {"id": str(welcome), "state": "accepted"}
    assert dispatch_one(domain_db, provider) is None
    provider.send.assert_called_once()
    assert provider.send.call_args.args[2] == welcome
    with domain_db.transaction() as session:
        retired = session.get(EmailDelivery, identity)
        assert (retired.state, retired.error_code) == ("failed", "event_retired")
        assert retired.attempts == attempts and retired.provider_id is None
        assert retired.body == "Frozen body"


def test_dispatch_requires_purpose_bound_signature_and_never_accepts_mail_content(
    api, domain_db, monkeypatch
):
    import hashlib
    import hmac
    import json
    import time

    from app import email_dispatch
    from tests.test_transactional_email import queued

    identity = queued(domain_db)
    calls = []

    class Provider:
        @classmethod
        def from_settings(cls, _settings):
            return cls()

        def send(self, recipient, content, delivery_id):
            calls.append((recipient, delivery_id))
            return "synthetic-ses-id"

        def close(self):
            pass

    key = bytes(range(32))
    monkeypatch.setattr(email_dispatch, "signing_key", lambda settings: key)
    monkeypatch.setattr(email_dispatch, "SesEmail", Provider)
    api.app.state.auth_settings.transactional_email_enabled = True
    api.cookies.clear()
    api.headers.pop("X-CSRF-Token", None)
    body = json.dumps({"at": int(time.time()), "id": str(uuid4())}).encode()
    assert api.post("/internal/email-dispatch", content=body).status_code == 403

    def signed(value):
        signature = hmac.new(
            key, b"fitfinity.email.dispatch.v1\n" + value, hashlib.sha256
        ).hexdigest()
        return api.post(
            "/internal/email-dispatch",
            content=value,
            headers={"x-fitfinity-email-signature": signature},
        )

    injected = json.dumps(
        {"at": int(time.time()), "id": str(uuid4()), "recipient": "other@example.test"}
    ).encode()
    assert signed(injected).status_code == 403
    assert calls == []
    response = signed(body)
    assert response.status_code == 200, response.text
    assert response.json() == {"delivery": {"id": str(identity), "state": "accepted"}}
    assert signed(body).json() == {"delivery": None}
    assert calls == [("one@example.test", identity)]
