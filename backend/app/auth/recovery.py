"""Role-scoped staff TOTP replacement, with a durable barrier around Cognito IO."""

from sqlalchemy import select, update

from app.alerts import stage
from app.auth.daily_mfa import DailyMfa
from app.auth.errors import AuthError, busy, expired
from app.email_delivery import enqueue
from app.models.authentication import AuthDailyFactor, AuthenticatorReset, AuthFlow
from app.models.communications import Message, MessageReceipt
from app.models.email_changes import StaffEmailChange
from app.models.people import StaffIdentity, StaffUser, Trainer


def _denied():
    return AuthError("RESET_FORBIDDEN", "You cannot reset this authenticator.", 403)


def _authorize(actor, target_role):
    if actor["role"] == "owner" and target_role in {"admin", "trainer"}:
        return
    if (
        actor["role"] == "admin"
        and target_role == "trainer"
        and actor.get("dangerZone", {}).get("resetTrainerAuthenticators") is True
    ):
        return
    raise _denied()


def _lock_actor(session, actor_id, target_role):
    # Take the same staff row first as the Owner's permission editor. A revoked
    # grant must not survive a provider read or a stale browser session.
    user = session.get(StaffUser, actor_id, with_for_update={"read": True})
    if not user or user.status != "active":
        raise _denied()
    _authorize({"role": user.role, "dangerZone": user.danger_zone}, target_role)
    return user.role


def _uncertain():
    return AuthError(
        "RESET_REVIEW_REQUIRED",
        "Sign-in is suspended. Contact support to check this reset before trying again.",
        409,
    )


def _target(auth, session, body, actor_id, *, restoring=False):
    target_id = body.profileId
    if body.role == "trainer":
        target_id = session.scalar(
            select(Trainer.user_id)
            .where(Trainer.id == body.profileId, Trainer.status == "active")
            .with_for_update()
        )
    if not target_id or target_id == actor_id:
        raise _denied()
    user = session.get(StaffUser, target_id, with_for_update=True)
    if not user or user.role != body.role or user.role not in {"trainer", "admin"}:
        raise _denied()
    if user.status != "active" or user.email != body.email.strip().lower():
        raise AuthError("STALE_PROFILE", "Reload this profile and check the staff email.", 409)
    account = auth._account(session, target_id)
    if account.pending_id or session.scalar(
        select(StaffEmailChange.id).where(
            StaffEmailChange.user_id == target_id,
            StaffEmailChange.state.not_in(["completed", "superseded"]),
        )
    ):
        raise busy()
    identity = session.scalar(
        select(StaffIdentity)
        .where(
            StaffIdentity.user_id == target_id, StaffIdentity.issuer == auth.settings.cognito_issuer
        )
        .with_for_update()
    )
    if not identity or not identity.provider_username:
        raise AuthError("NO_LOGIN", "This staff member has no linked login.", 409)
    if identity.status != ("inactive" if restoring else "active"):
        raise _uncertain()
    return identity, user.email, account.epoch


def _replay(receipt, actor_id, target):
    if receipt.actor_id != actor_id or receipt.identity_id != target:
        raise _denied()
    if not receipt.completed_at:
        raise _uncertain()
    return {"completedAt": receipt.completed_at}


def reset_status(auth, provider, handle, role, profile_id):
    """Report reset eligibility without returning credentials or contacting the target."""
    actor, verified = auth.principal(handle)
    _authorize(actor, role)
    with auth.db.transaction() as session:
        _lock_actor(session, verified.user_id, role)
        user_id = profile_id
        if role == "trainer":
            user_id = session.scalar(
                select(Trainer.user_id).where(Trainer.id == profile_id, Trainer.status == "active")
            )
        if not user_id or user_id == verified.user_id:
            raise _denied()
        linked = session.execute(
            select(StaffIdentity, StaffUser.email)
            .join(StaffUser, StaffUser.id == StaffIdentity.user_id)
            .where(
                StaffUser.id == user_id,
                StaffUser.role == role,
                StaffUser.status == "active",
                StaffIdentity.issuer == auth.settings.cognito_issuer,
            )
        ).one_or_none()
        if not linked:
            return "unavailable"
        identity, email = linked
        if not identity.provider_username:
            return "unavailable"
        if identity.status != "active":
            unfinished = session.scalar(
                select(AuthenticatorReset.id).where(
                    AuthenticatorReset.identity_id == identity.id,
                    AuthenticatorReset.completed_at.is_(None),
                )
            )
            return "unconfirmed" if unfinished else "unavailable"
        # Only a verified shared credential proves enrollment locally. A separate
        # legacy daily key cannot establish that Cognito MFA is registered.
        factor = session.execute(
            select(
                AuthDailyFactor.shared, AuthDailyFactor.credential_id, AuthDailyFactor.setup_id
            ).where(AuthDailyFactor.user_id == user_id)
        ).one_or_none()
        if factor and factor.shared and factor.credential_id:
            return "available"
        if factor and factor.setup_id:
            return "setup_pending"
        completed = session.scalar(
            select(AuthenticatorReset.id)
            .where(
                AuthenticatorReset.identity_id == identity.id,
                AuthenticatorReset.completed_at.is_not(None),
            )
            .limit(1)
        )
        if completed:
            return "setup_pending"
        username, subject = identity.provider_username, identity.subject
    # Do not hold a database transaction during Cognito I/O. No local factor
    # can mean a new invitation or an existing provider-only registration.
    try:
        state = provider.authenticator_state(username, subject, email)
    except AuthError:
        return "unavailable"
    return "available" if state == "enrolled" else "setup_pending"


def reset_authenticator(auth, provider, handle, body):
    """Commit revocation before the first remote write. Never replay an uncertain reset."""
    actor, verified = auth.principal(handle)
    _authorize(actor, body.role)
    mfa = DailyMfa(auth)
    with auth.db.transaction() as session:
        _lock_actor(session, verified.user_id, body.role)
        identity, email, epoch = _target(auth, session, body, verified.user_id)
        receipt = session.get(AuthenticatorReset, body.requestId)
        if receipt:
            return _replay(receipt, verified.user_id, identity.id)
        if not session.info.get("transactional_email_enabled", False):
            raise AuthError(
                "RESET_UNAVAILABLE", "Security email is unavailable. Contact support.", 503
            )
        reviewed_epoch = epoch
        target_id, username, subject = identity.id, identity.provider_username, identity.subject
    # This account-bound challenge does not renew the caller's daily login.
    mfa.authorize_reset(verified, body.code.get_secret_value())
    provider.check_reset_target(username, subject, email, enrolled=True)
    with auth.db.transaction() as session:
        actor_role = _lock_actor(session, verified.user_id, body.role)
        current, factor = mfa._state(session, verified)
        auth.require_daily_mfa(session, current)
        if actor_role != actor["role"] or not factor.shared:
            raise _denied()
        identity, email, epoch = _target(auth, session, body, verified.user_id)
        receipt = session.get(AuthenticatorReset, body.requestId)
        if receipt:
            return _replay(receipt, verified.user_id, identity.id)
        if (identity.id, identity.provider_username, identity.subject, epoch) != (
            target_id,
            username,
            subject,
            reviewed_epoch,
        ):
            raise expired()
        session.add(
            AuthenticatorReset(id=body.requestId, actor_id=verified.user_id, identity_id=target_id)
        )
        # The identity trigger bumps the account epoch and closes all sessions.
        identity.status = "inactive"
        session.execute(
            update(AuthFlow)
            .where(AuthFlow.user_id == identity.user_id)
            .values(step="ended", provider_state=None)
        )
        session.execute(
            update(AuthDailyFactor)
            .where(AuthDailyFactor.user_id == identity.user_id)
            .values(
                shared=False,
                credential_id=None,
                secret_cipher=None,
                last_used_step=None,
                setup_step=None,
                setup_id=None,
                setup_cipher=None,
                setup_until=None,
                pending_id=None,
                pending_cipher=None,
                pending_session_id=None,
                pending_until=None,
                attempts=0,
                attempt_window_until=None,
            )
        )
        enqueue(
            session,
            f"authenticator.reset:{body.requestId}",
            "authenticator_reset",
            email,
            {"actor_role": actor_role},
            initiator=verified.user_id,
        )
    try:
        provider.remove_authenticator(username)
        provider.check_reset_target(username, subject, email, enrolled=False)
        with auth.db.transaction() as session:
            identity, _, epoch = _target(auth, session, body, verified.user_id, restoring=True)
            receipt = session.get(AuthenticatorReset, body.requestId, with_for_update=True)
            if (
                epoch != reviewed_epoch + 1
                or identity.id != target_id
                or not receipt
                or receipt.completed_at
                or receipt.identity_id != target_id
            ):
                raise _uncertain()
            identity.status = "active"
            receipt.completed_at = auth.clock()
            reset_notice(
                session, verified.user_id, identity.user_id, body.role, receipt.completed_at
            )
            return {"completedAt": receipt.completed_at}
    except Exception:
        # Even lost database acknowledgements must never trigger another provider deletion.
        raise _uncertain() from None


def reset_notice(session, actor_id, target_id, role, now):
    """Only publish after both the provider and local reset succeed."""
    actor = session.get(StaffUser, actor_id)
    target = session.get(StaffUser, target_id)
    recipients = set(
        session.scalars(
            select(StaffUser.id).where(StaffUser.role == "owner", StaffUser.status == "active")
        )
    )
    recipients.update([actor_id, target_id])
    notice = Message(
        kind="authenticator_reset",
        title=f"Authenticator reset · {target.name}",
        body=f"Reset by {actor.name}. Set up an authenticator at the next sign-in.",
        actor_id=actor_id,
        actor_name=actor.name,
    )
    session.add(notice)
    session.flush()
    for uid in recipients:
        session.add(
            MessageReceipt(
                message_id=notice.id, user_id=uid, read_at=now if uid == actor_id else None
            )
        )
    if role == "trainer":
        stage(session, notice, "trainer_reset")
