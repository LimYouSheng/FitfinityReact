"""Own encrypted daily-factor validation and atomic code consumption under account locks."""

from datetime import timedelta
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert

from app.auth.daily_totp import match_step
from app.auth.errors import AuthError, expired
from app.models.authentication import AuthDailyFactor, AuthSession
from app.models.people import StaffIdentity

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

    def authorize_reset(self, verified, code):
        """Require a fresh code without extending the caller's unlock window."""
        with self.auth.db.transaction() as session:
            current, factor = self._state(session, verified)
            self.auth.require_daily_mfa(session, current)
            error = self._consume(factor, code, self.auth.clock())
        if error:
            raise error

    def _consume(self, factor, code, now):
        if not factor.shared or not factor.credential_id:
            raise AuthError(
                "MFA_RECOVERY_REQUIRED", "Contact support to replace your authenticator.", 403
            )
        if factor.attempt_window_until is None or factor.attempt_window_until <= now:
            factor.attempts = 0
            factor.attempt_window_until = now + ATTEMPT_WINDOW
        if factor.attempts >= MAX_ATTEMPTS:
            raise AuthError("MFA_RATE_LIMITED", "Too many codes. Try again in ten minutes.", 429)
        factor.attempts += 1
        secret = self.auth.vault.open(
            factor.secret_cipher, self._context(factor.user_id, factor.credential_id)
        )
        try:
            factor.last_used_step = match_step(
                secret, code, now, last_used_step=factor.last_used_step
            )
        except AuthError as failure:
            return failure
        factor.attempts = 0
        factor.attempt_window_until = None
        return None

    def verify(self, handle, code, request_id):
        """Consume a code globally and unlock only the verified session."""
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
            error = self._consume(factor, code, now)
            if not error:
                current.daily_mfa_at, current.daily_mfa_request_id = now, request_id
                result = {"verifiedAt": now.isoformat()}
        # Incorrect-code accounting must commit, not roll back with the public error.
        if error:
            raise error
        return result
