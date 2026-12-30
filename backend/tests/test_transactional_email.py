"""Synthetic SES and real PostgreSQL evidence; never deliver mail to a real recipient."""

import hashlib
import hmac
import json
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from unittest.mock import Mock
from uuid import uuid4

import pytest
from botocore.exceptions import ClientError, ReadTimeoutError
from sqlalchemy import select
from sqlalchemy.exc import DBAPIError

from app.email_delivery import dispatch_one, enqueue
from app.email_dispatch import signing_key, verify_request
from app.email_provider import DeliveryFailure, SesEmail
from app.email_templates import html_body, render
from app.models.email_delivery import EmailDelivery

WELCOME_TERMS = {
    "package": "Starter",
    "used": 0,
    "total": 12,
    "start": "2026-11-28",
    "end": "2027-02-25",
}


def queued(db):
    with db.transaction() as session:
        session.info["transactional_email_enabled"] = True
        return enqueue(
            session,
            "welcome:one",
            "client_welcome",
            "one@example.test",
            {"name": "One", "trainer": "Trainer", **WELCOME_TERMS},
        )


@pytest.mark.database
def test_intent_is_atomic_deduplicated_and_immutable(domain_db):
    first = queued(domain_db)
    assert queued(domain_db) == first
    with pytest.raises(DBAPIError), domain_db.transaction() as session:
        session.get(EmailDelivery, first).recipient = "redirected@example.test"
    with pytest.raises(ValueError), domain_db.transaction() as session:
        session.info["transactional_email_enabled"] = True
        enqueue(
            session,
            "welcome:rollback",
            "client_welcome",
            "two@example.test",
            {"name": "Two", "trainer": "Trainer", **WELCOME_TERMS},
        )
        raise ValueError("business write failed")
    with domain_db.transaction() as session:
        assert len(session.scalars(select(EmailDelivery)).all()) == 1
        assert session.get(EmailDelivery, first).state == "pending"


@pytest.mark.database
def test_disabled_capture_does_not_queue_old_events(domain_db):
    with domain_db.transaction() as session:
        assert (
            enqueue(
                session,
                "disabled",
                "client_welcome",
                "one@example.test",
                {"name": "One", "trainer": "T"},
            )
            is None
        )
        assert session.scalar(select(EmailDelivery)) is None


@pytest.mark.database
def test_provider_acceptance_is_saved_once_and_not_delivery(domain_db):
    identity = queued(domain_db)

    class Provider:
        calls = 0

        def send(self, recipient, content, delivery_id):
            self.calls += 1
            assert delivery_id == identity and recipient == "one@example.test"
            return "ses-accepted-id"

    provider = Provider()
    assert dispatch_one(domain_db, provider)["state"] == "accepted"
    assert dispatch_one(domain_db, provider) is None
    assert provider.calls == 1
    with domain_db.transaction() as session:
        row = session.get(EmailDelivery, identity)
        assert row.provider_id == "ses-accepted-id"
        assert row.attempts == 1


@pytest.mark.database
def test_uncertain_send_and_expired_lease_are_never_resent(domain_db):
    identity = queued(domain_db)

    class Provider:
        calls = 0

        def send(self, *args):
            self.calls += 1
            raise DeliveryFailure("unknown", "transport")

    provider = Provider()
    assert dispatch_one(domain_db, provider)["state"] == "unknown"
    assert dispatch_one(domain_db, provider) is None
    assert provider.calls == 1
    with domain_db.transaction() as session:
        row = session.get(EmailDelivery, identity)
        row.state, row.lease_id = "sending", uuid4()
        row.lease_until = datetime.now(UTC) - timedelta(seconds=1)
    assert dispatch_one(domain_db, provider) is None
    assert provider.calls == 1


@pytest.mark.database
def test_explicit_throttling_retries_boundedly(domain_db):
    identity = queued(domain_db)

    class Provider:
        def send(self, *args):
            raise DeliveryFailure("retry", "ses_throttled")

    now = datetime.now(UTC)
    for attempt in range(5):
        result = dispatch_one(domain_db, Provider(), now=now + timedelta(hours=attempt))
        assert result["state"] == ("failed" if attempt == 4 else "pending")
    assert dispatch_one(domain_db, Provider(), now=now + timedelta(days=1)) is None
    with domain_db.transaction() as session:
        assert session.get(EmailDelivery, identity).attempts == 5


def test_progress_report_has_no_email_template():
    with pytest.raises(ValueError, match="Unsupported email event"):
        render("progress_report", {"name": "One", "report": "Exercise measurements"})


def test_plain_templates_exclude_private_fields_and_credentials():
    value = render(
        "client_welcome",
        {
            "name": "One",
            "trainer": "T",
            "health_notes": "PRIVATE",
            "password": "SECRET",
            **WELCOME_TERMS,
        },
    )
    assert "No app login is required" in value.text
    assert "Package: Starter" in value.text and "Sessions remaining: 12" in value.text
    assert "Validity: 28/11/2026 – 25/02/2027" in value.text
    assert "PRIVATE" not in value.text and "SECRET" not in value.text
    credit = render(
        "session_complete",
        {
            "name": "One",
            "package": "12 sessions",
            "trainer": "T",
            "date": "2026-12-03",
            "time": "12:00 – 13:00",
            "used": 1,
            "total": 12,
            "start": "2026-11-28",
            "end": "2027-02-25",
        },
    )
    assert "Sessions remaining: 11" in credit.text and "25/02/2027" in credit.text
    assert "Date: 03/12/2026" in credit.text and "Trainer: T" in credit.text
    sample = {
        **WELCOME_TERMS,
        "name": "One",
        "trainer": "T",
        "date": "2026-12-03",
        "time": "12:00 – 13:00",
    }
    for kind in (
        "client_welcome",
        "session_reminder",
        "session_complete",
        "session_no_show",
        "session_correction",
        "package_added",
        "package_update",
        "trainer_termination",
        "authenticator_reset",
        "password_changed",
        "login_email_changed",
    ):
        email = render(kind, sample)
        for copy in (email.subject, email.text, html_body(email)):
            assert "OneFitfinity" in copy, kind
            assert "fitfinity" not in copy.replace("OneFitfinity", "").casefold(), kind
        branded = html_body(email, "https://staff.example.test")
        assert branded.count('<img src="https://staff.example.test/') == 2
        assert "105 Clementi Street 12, #01-26<br>Singapore 120105" in branded
        html = html_body(email)
        assert "border:1px solid" in html
        if kind.startswith("session_"):
            assert html.count(">Session details<") == 1
        if kind in {"client_welcome", "package_added", "package_update"}:
            assert html.count(">Package details<") == 1
            assert html.count(">Package balance<") == 1
        if kind.endswith(("_changed", "_reset", "_termination")):
            assert ">Account update<" in html and ">Need help?<" in html
    code = SimpleNamespace(subject="Verify your OneFitfinity email", text="123456")
    assert ">Verification code<" in html_body(code) and ">123456<" in html_body(code)
    unsafe = render("package_added", {**sample, "package": "<script>alert(1)</script>"})
    assert "&lt;script&gt;" in html_body(unsafe) and "<script>" not in html_body(unsafe)
    with pytest.raises(ValueError):
        render("unknown", {"name": "One"})


def test_ses_uses_one_recipient_and_truthful_error_categories():
    class Client:
        failure = None

        def send_email(self, **request):
            assert request["Destination"] == {"ToAddresses": ["one@example.test"]}
            assert request["Content"]["Simple"]["Body"]["Text"]["Charset"] == "UTF-8"
            html = request["Content"]["Simple"]["Body"]["Html"]["Data"]
            assert 'role="presentation"' in html and "#502698" in html
            assert html.count("<img") == 2
            assert 'src="https://staff.example.test/assets/images/fitfinity-logo.jpg"' in html
            assert 'src="https://staff.example.test/icons/icon-192.png"' in html
            assert "105 Clementi Street 12, #01-26<br>Singapore 120105" in html
            assert "Singapore 120105" in request["Content"]["Simple"]["Body"]["Text"]["Data"]
            assert "&lt;b&gt;Test&lt;/b&gt;" in html and "<b>Test</b>" not in html
            if self.failure:
                raise self.failure
            return {"MessageId": "accepted"}

    client = Client()
    settings = SimpleNamespace(
        aws_region="ap-southeast-1",
        email_sender="sender@example.test",
        email_configuration_set="",
        staff_invitations_enabled=True,
        staff_portal_url="https://staff.example.test/",
    )
    provider = SesEmail.from_settings(settings)
    provider.client = client
    content = render("trainer_termination", {"name": "One <b>Test</b>"})
    assert "<img" not in html_body(content)
    assert provider.send("one@example.test", content, uuid4()) == "accepted"
    client.failure = ReadTimeoutError(endpoint_url="https://example.test")
    with pytest.raises(DeliveryFailure) as caught:
        provider.send("one@example.test", content, uuid4())
    assert caught.value.state == "unknown"
    for code, expected in (
        ("MessageRejected", "MessageRejected"),
        ("AccessDeniedException", "AccessDeniedException"),
        ("private@example.test", "ses_rejected"),
    ):
        client.failure = ClientError(
            {"Error": {"Code": code}, "ResponseMetadata": {"HTTPStatusCode": 400}}, "SendEmail"
        )
        with pytest.raises(DeliveryFailure) as caught:
            provider.send("one@example.test", content, uuid4())
        assert (caught.value.state, caught.value.code) == ("failed", expected)


def test_dispatch_signature_rejects_wrong_key_body_expiry_and_purpose(monkeypatch):
    key = b"k" * 32
    client = Mock()
    client.get_secret_value.return_value = {"SecretString": json.dumps({"dispatch_key": key.hex()})}
    monkeypatch.setattr("app.email_dispatch.boto3.client", lambda *args, **kwargs: client)
    settings = SimpleNamespace(aws_region="ap-southeast-1", email_dispatch_secret_arn="test-secret")
    assert signing_key(settings) == key
    client.get_secret_value.assert_called_once_with(
        SecretId="test-secret", VersionStage="AWSCURRENT"
    )
    client.close.assert_called_once_with()
    body = json.dumps({"at": 1000, "id": str(uuid4())}).encode()
    signature = hmac.new(key, b"fitfinity.email.dispatch.v1\n" + body, hashlib.sha256).hexdigest()
    assert verify_request(body, signature, key, now=1000)
    assert not verify_request(body, signature, b"x" * 32, now=1000)
    assert not verify_request(body + b" ", signature, key, now=1000)
    assert not verify_request(body, signature, key, now=1061)
    assert not verify_request(body, "0" * 64, key, now=1000)
