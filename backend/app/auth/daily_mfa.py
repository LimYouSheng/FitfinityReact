"""Own encrypted daily-factor enrollment and atomic code consumption under account locks."""

from datetime import timedelta
from uuid import UUID, uuid4

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert

from app.auth.daily_totp import match_step, new_secret, provisioning_uri
from app.auth.errors import AuthError, busy, expired
from app.models.authentication import AuthDailyFactor, AuthSession
from app.models.people import StaffIdentity

ENROLLMENT_WINDOW = timedelta(minutes=5)
ATTEMPT_WINDOW = timedelta(minutes=10)
MAX_ATTEMPTS = 6


class DailyMfa:
    def __init__(self, auth):
        self.auth = auth

    def _context(self, user_id, credential_id):
        return f"daily-mfa:{user_id}:{credential_id}"

    def _state(self, session, verified):
        account = self.auth._account(session, verified.user_id)
        current = session.scalar(
            select(AuthSession).where(AuthSession.id == verified.id).with_for_update()
        )
        self.auth._usable(session, account, current)
        identity = session.get(StaffIdentity, current.identity_id)
        if not identity or identity.status != "active" or identity.user_id != current.user_id:
            raise expired()
        session.execute(
            insert(AuthDailyFactor).values(user_id=current.user_id).on_conflict_do_nothing()
        )
        factor = session.scalar(
            select(AuthDailyFactor)
            .where(AuthDailyFactor.user_id == current.user_id)
            .with_for_update()
        )
        return current, factor

    def _recent(self, current):
        if current.authenticated_at + ENROLLMENT_WINDOW <= self.auth.clock():
            raise AuthError("FRESH_MFA_REQUIRED", "Sign in again before authenticator setup.", 403)

    def begin(self, handle):
        """Return session-bound enrollment material only after recent full provider MFA."""
        user, verified = self.auth._principal(handle, allow_daily_lock=True)
        with self.auth.db.transaction() as session:
            current, factor = self._state(session, verified)
            self._recent(current)
            if factor.credential_id:
                raise AuthError(
                    "MFA_ALREADY_ENROLLED", "Daily authenticator is already set up.", 409
                )
            now = self.auth.clock()
            if factor.pending_until and factor.pending_until > now:
                if factor.pending_session_id != current.id:
                    raise busy()
                secret = self.auth.vault.open(
                    factor.pending_cipher, self._context(current.user_id, factor.pending_id)
                )
            else:
                secret = new_secret()
                factor.pending_id = uuid4()
                factor.pending_cipher = self.auth.vault.seal(
                    secret, self._context(current.user_id, factor.pending_id)
                )
                factor.pending_session_id = current.id
                factor.pending_until = now + ENROLLMENT_WINDOW
            return {
                "secretCode": secret,
                "provisioningUri": provisioning_uri(secret, user["email"]),
                "expiresAt": factor.pending_until.isoformat(),
            }

    def confirm(self, handle, code, request_id):
        """Activate the pending secret and consume its code in the same transaction."""
        return self._verify(handle, code, request_id, enrolling=True)

    def verify(self, handle, code, request_id):
        """Consume a code globally and unlock only the verified session."""
        return self._verify(handle, code, request_id, enrolling=False)

    def _verify(self, handle, code, request_id, *, enrolling):
        if not isinstance(request_id, UUID):
            raise AuthError(
                "REQUEST_REJECTED", "An authentication request identifier is required.", 400
            )
        _, verified = self.auth._principal(handle, allow_daily_lock=True)
        error = None
        with self.auth.db.transaction() as session:
            current, factor = self._state(session, verified)
            if current.daily_mfa_request_id == request_id and current.daily_mfa_at:
                return {"verifiedAt": current.daily_mfa_at.isoformat()}
            now = self.auth.clock()
            if enrolling:
                self._recent(current)
                if factor.credential_id:
                    raise AuthError(
                        "MFA_ALREADY_ENROLLED", "Daily authenticator is already set up.", 409
                    )
                if (
                    factor.pending_session_id != current.id
                    or factor.pending_until is None
                    or factor.pending_until <= now
                ):
                    raise AuthError("MFA_SETUP_EXPIRED", "Start authenticator setup again.", 400)
                credential_id, cipher = factor.pending_id, factor.pending_cipher
            else:
                if factor.credential_id is None:
                    raise AuthError(
                        "MFA_SETUP_REQUIRED", "Set up your daily authenticator first.", 403
                    )
                credential_id, cipher = factor.credential_id, factor.secret_cipher
            if factor.attempt_window_until is None or factor.attempt_window_until <= now:
                factor.attempts = 0
                factor.attempt_window_until = now + ATTEMPT_WINDOW
            if factor.attempts >= MAX_ATTEMPTS:
                raise AuthError(
                    "MFA_RATE_LIMITED", "Too many codes. Try again in ten minutes.", 429
                )
            factor.attempts += 1
            secret = self.auth.vault.open(cipher, self._context(current.user_id, credential_id))
            try:
                step = match_step(secret, code, now, last_used_step=factor.last_used_step)
            except AuthError as failure:
                error = failure
            else:
                factor.credential_id, factor.secret_cipher = credential_id, cipher
                factor.last_used_step = step
                factor.pending_id = factor.pending_cipher = None
                factor.pending_session_id = factor.pending_until = None
                factor.attempts = 0
                factor.attempt_window_until = None
                current.daily_mfa_at, current.daily_mfa_request_id = now, request_id
                result = {"verifiedAt": now.isoformat()}
        # Incorrect-code accounting must commit, not roll back with the public error.
        if error:
            raise error
        return result
