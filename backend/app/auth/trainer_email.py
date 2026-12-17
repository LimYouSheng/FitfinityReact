"""Deliver a request-bound email challenge without borrowing a Trainer session."""

import base64
import hmac
from datetime import UTC
from types import SimpleNamespace

from botocore.exceptions import BotoCoreError, ClientError

from app.auth.errors import AuthError, unavailable
from app.email_provider import DeliveryFailure, SesEmail


class TrainerEmailProvider:
    def __init__(self, settings, directory):
        self.directory = directory
        self.mail = SesEmail(
            settings.aws_region, settings.email_sender, settings.email_configuration_set
        )
        key = base64.urlsafe_b64decode(settings.auth_encryption_keys[0].get_secret_value())
        self._key = hmac.digest(key, b"fitfinity.trainer-email.v1", "sha256")

    def code(self, change):
        """Derive a short-lived code per immutable target and send, never persist it."""
        stamp = change.last_sent_at.astimezone(UTC).isoformat(timespec="microseconds")
        data = f"{change.id}/{change.identity_id}/{stamp}/{change.new_email}".encode()
        digest = hmac.digest(self._key, data, "sha256")
        return f"{int.from_bytes(digest, 'big') % 1000000:06d}"

    def send(self, address, code, attempt):
        content = SimpleNamespace(
            subject="Verify your OneFitfinity email",
            text=f"Your verification code is\n\n{code}\n\n"
            "Enter this code to confirm your new login email. "
            "It expires in 10 minutes.\n\n"
            "If you did not request this change, contact your administrator.\n\nOneFitfinity",
        )
        try:
            self.mail.send(address, content, attempt)
        except DeliveryFailure as exc:
            if exc.state == "unknown":
                raise unavailable() from None
            raise AuthError(
                "EMAIL_SEND_FAILED",
                "Code could not be sent. Check the address or try again later.",
                422,
            ) from None

    def _call(self, operation, username, **kwargs):
        try:
            return self.directory._call(operation, Username=username, **kwargs)
        except (BotoCoreError, ClientError):
            raise unavailable() from None

    def address(self, username, subject):
        """Require the immutable pool subject and a verified address before and after a write."""
        remote = self._call("admin_get_user", username)
        attrs = {a["Name"]: a["Value"] for a in remote.get("UserAttributes", [])}
        if (
            remote.get("Username") != username
            or remote.get("Enabled") is not True
            or attrs.get("sub") != subject
            or attrs.get("email_verified") != "true"
            or remote.get("UserStatus") != "CONFIRMED"
        ):
            raise AuthError("EMAIL_IDENTITY_CONFLICT", "The Trainer account needs review.", 409)
        return attrs.get("email", "").strip().lower()

    def update(self, username, email):
        """Only called after matching the code sent to this exact address."""
        self._call(
            "admin_update_user_attributes",
            username,
            UserAttributes=[
                {"Name": "email", "Value": email},
                {"Name": "email_verified", "Value": "true"},
            ],
        )
