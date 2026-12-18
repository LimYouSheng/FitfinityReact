"""Bind a Cognito enrollment to one verified identity and one global replay counter."""

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert

from app.auth.daily_totp import match_step, validate_secret
from app.auth.errors import AuthError, busy, expired
from app.models.authentication import AuthDailyFactor, AuthFlow
from app.models.people import StaffIdentity


def _binding(identity, setup_id):
    return f"setup:{identity.id}:{identity.user_id}:{setup_id}"


def _flow_identity(auth, session, flow):
    account = auth._account(session, flow.user_id)
    current = session.get(AuthFlow, flow.id, with_for_update=True)
    auth._usable(session, account, current)
    identity = session.scalar(
        select(StaffIdentity).where(
            StaffIdentity.user_id == flow.user_id,
            StaffIdentity.issuer == auth.settings.cognito_issuer,
            StaffIdentity.provider_username == flow.username,
            StaffIdentity.status == "active",
        )
    )
    if not identity or current.step not in {"starting", "processing"}:
        raise expired()
    return identity


def reserve(auth, flow):
    """Prevent parallel AssociateSoftwareToken calls from invalidating a displayed key."""
    with auth.db.transaction() as session:
        _flow_identity(auth, session, flow)
        session.execute(
            insert(AuthDailyFactor).values(user_id=flow.user_id).on_conflict_do_nothing()
        )
        factor = session.get(AuthDailyFactor, flow.user_id, with_for_update=True)
        if factor.credential_id:
            raise AuthError(
                "MFA_RECOVERY_REQUIRED", "Contact support to reset your authenticator.", 403
            )
        if factor.setup_until and factor.setup_until > auth.clock():
            raise AuthError(
                "MFA_SETUP_PENDING",
                "Finish setup in the original window or wait five minutes and sign in again.",
                409,
            )
        factor.setup_step = None
        factor.setup_id, factor.setup_until, factor.setup_cipher = flow.id, flow.expires_at, None


def stage(auth, session, flow, secret):
    identity = _flow_identity(auth, session, flow)
    factor = session.get(AuthDailyFactor, flow.user_id, with_for_update=True)
    if not factor or factor.setup_id != flow.id or factor.setup_cipher:
        raise busy()
    try:
        validate_secret(secret)
    except ValueError:
        raise AuthError(
            "MFA_UNAVAILABLE", "Authenticator setup is unavailable. Contact support.", 503
        ) from None
    factor.setup_cipher = auth.vault.seal(secret, _binding(identity, flow.id))


def _pending(auth, factor, identity):
    if not factor.setup_cipher or not factor.setup_until or factor.setup_until <= auth.clock():
        raise expired()
    return auth.vault.open(factor.setup_cipher, _binding(identity, factor.setup_id))


def validate_setup(auth, flow, code, submitted_at):
    """Reject incompatible or stale codes before changing provider registration."""
    with auth.db.transaction() as session:
        identity = _flow_identity(auth, session, flow)
        factor = session.get(AuthDailyFactor, flow.user_id, with_for_update=True)
        if not factor or factor.setup_id != flow.id or factor.credential_id:
            raise expired()
        # Commit before provider I/O. A lost response must not make the same code reusable.
        factor.setup_step = match_step(
            _pending(auth, factor, identity), code, submitted_at, last_used_step=factor.setup_step
        )


def consume_login(auth, session, flow, identity, step, code, submitted_at):
    """Only called after verified provider MFA, under the account/session issuance lock."""
    factor = session.get(AuthDailyFactor, flow.user_id, with_for_update=True)
    if step == "MFA_SETUP" and (not factor or factor.setup_id != flow.id):
        raise expired()
    if not factor:
        return  # Existing provider-only registration. No secret can be exported.
    if factor.shared:
        secret = auth.vault.open(
            factor.secret_cipher, f"daily-mfa:{flow.user_id}:{factor.credential_id}"
        )
        factor.last_used_step = match_step(
            secret, code, submitted_at, last_used_step=factor.last_used_step
        )
    elif factor.setup_id:
        # After a lost provider response a fresh SOFTWARE_TOKEN_MFA login proves
        # possession of the same pending key. Never re-display it or skip MFA.
        secret = _pending(auth, factor, identity)
        if step == "MFA_SETUP":
            if factor.setup_step != match_step(secret, code, submitted_at):
                raise expired()
            factor.last_used_step = factor.setup_step
        else:
            factor.last_used_step = match_step(
                secret, code, submitted_at, last_used_step=factor.setup_step
            )
        factor.setup_step = None
        factor.credential_id = factor.setup_id
        factor.secret_cipher = auth.vault.seal(
            secret, f"daily-mfa:{flow.user_id}:{factor.credential_id}"
        )
        factor.shared = True
        factor.setup_cipher = factor.setup_id = factor.setup_until = None
        factor.pending_cipher = factor.pending_id = factor.pending_session_id = (
            factor.pending_until
        ) = None
