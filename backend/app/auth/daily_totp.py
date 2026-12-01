"""Verify daily-unlock codes; durable replay and session updates belong to the transaction."""

import base64
import re
import secrets
from datetime import datetime

from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.twofactor import InvalidToken
from cryptography.hazmat.primitives.twofactor.totp import TOTP

from app.auth.errors import AuthError

TIME_STEP_SECONDS = 30
ISSUER = "OneFitfinity Staff — Daily unlock"


def new_secret():
    """Generate a 160-bit authenticator secret for encrypted pending enrollment."""
    return base64.b32encode(secrets.token_bytes(20)).decode("ascii")


def _totp(secret):
    if not isinstance(secret, str) or not re.fullmatch(r"[A-Z2-7]{32}", secret):
        raise ValueError("Invalid daily authenticator credential.")
    return TOTP(base64.b32decode(secret), 6, hashes.SHA1(), TIME_STEP_SECONDS)


def provisioning_uri(secret, account_name):
    """Build enrollment content; callers must never log or persist this URI in the browser."""
    return _totp(secret).get_provisioning_uri(account_name, ISSUER)


def match_step(secret, code, now: datetime, *, last_used_step=None):
    """Return an unused matching step within one interval of server time.

    The caller must hold the credential lock and atomically store this step with
    session unlock. This function alone does not provide durable replay protection.
    """
    if not isinstance(code, str) or not re.fullmatch(r"[0-9]{6}", code):
        raise AuthError("INVALID_CODE", "Enter a valid six-digit authenticator code.", 400)
    if now.tzinfo is None or now.utcoffset() is None or now.timestamp() < 0:
        raise ValueError("Daily authentication requires timezone-aware server time.")
    current = int(now.timestamp()) // TIME_STEP_SECONDS
    verifier = _totp(secret)
    matches = []
    for step in range(max(0, current - 1), current + 2):
        try:
            verifier.verify(code.encode("ascii"), step * TIME_STEP_SECONDS)
        except InvalidToken:
            continue
        matches.append(step)
    if not matches or (last_used_step is not None and max(matches) <= last_used_step):
        raise AuthError("INVALID_CODE", "The authenticator code is invalid or already used.", 400)
    return max(matches)
