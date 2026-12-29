"""Capture synthetic deliveries at the provider boundary of the signed browser-test scheduler."""

from datetime import datetime
from unittest.mock import patch
from zoneinfo import ZoneInfo

from app.email_delivery import dispatch_one


class BrowserEmail:
    """Accept a single outbound synthetic envelope per dispatcher invocation."""

    @classmethod
    def from_settings(cls, _settings):
        return cls()

    def __init__(self):
        self.envelope = None

    def send(self, recipient, content, identity):
        if self.envelope is not None or not recipient.endswith("@example.test"):
            raise ValueError("Expected one synthetic browser delivery")
        self.envelope = {
            "id": str(identity),
            "recipient": recipient,
            "subject": content.subject,
            "text": content.text,
        }
        return f"browser-{identity}"

    def close(self):
        self.envelope = None


def dispatch_with_evidence(database, provider):
    """Report what the local provider received alongside the committed dispatch result."""
    # Exercise the evening worker regardless of CI time. Keep the real lease and queue.
    now = datetime.now(ZoneInfo("Asia/Singapore"))
    evening = now.replace(hour=18, minute=0, second=0, microsecond=0)
    result = dispatch_one(database, provider, now=max(now, evening))
    if result is None:
        return None
    if result["id"] != provider.envelope["id"] or result["state"] != "accepted":
        raise AssertionError("Recorded delivery does not match the committed outbox result")
    return {**result, "testEnvelope": provider.envelope}


def isolated_mail():
    """Replace AWS calls only in the test executable; keep real request and lease checks."""
    return patch.multiple(
        "app.email_dispatch",
        signing_key=lambda _settings: b"B" * 32,
        SesEmail=BrowserEmail,
        dispatch_one=dispatch_with_evidence,
    )
