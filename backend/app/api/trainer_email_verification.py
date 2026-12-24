"""Managed email verification shared by the account holder and authorized staff."""

import hmac
from contextlib import contextmanager
from datetime import timedelta
from functools import partial
from uuid import uuid4

from sqlalchemy import select

from app.api.dependencies import authorized_transaction
from app.api.staff_authority import lock_trainer_pair
from app.auth.errors import AuthError, busy
from app.authorization import conflict, unavailable
from app.email_delivery import enqueue
from app.email_notices import close_notice
from app.models.email_changes import StaffEmailChange
from app.models.people import StaffIdentity, StaffUser


def provider(request):
    return getattr(request.app.state, "trainer_email", None)


def target_id(session, change_id):
    target = session.scalar(
        select(StaffEmailChange.user_id).where(StaffEmailChange.id == change_id)
    )
    if not target:
        raise unavailable()
    return target


@contextmanager
def locked(request, change_id):
    """Recheck local authority and the target after every provider operation."""
    with authorized_transaction(request, exclusive_user=True, email_change=True) as (
        session,
        actor,
        _,
        _,
    ):
        yield lock_target(request, session, actor, change_id, target_id(session, change_id))


def lock_target(request, session, actor, change_id, target, *, cancelling=False):
    if not target or (not actor.manages_operations and actor.user_id != target):
        raise unavailable()
    user, trainer = lock_trainer_pair(session, target)
    if not user and (actor.role == "owner" or actor.user_id == target):
        user = session.get(StaffUser, target, with_for_update=True)
    if not user or user.status != "active":
        raise unavailable()
    row = session.get(StaffEmailChange, change_id, with_for_update=True)
    if not row or row.user_id != target:
        raise unavailable()
    if user.role == "admin":
        if row.actor_id == target or not (actor.role == "owner" or actor.user_id == target):
            raise unavailable()
    elif (
        user.role != "trainer"
        or not trainer
        or trainer.status != "active"
        or (actor.role == "admin" and actor.user_id != row.actor_id)
    ):
        raise unavailable()
    if row.state == "superseded" and not (cancelling and row.cancelled_by == actor.user_id):
        raise AuthError(
            "EMAIL_CHANGE_SUPERSEDED", "This request was replaced. Review the new address.", 409
        )
    identity = session.get(StaffIdentity, row.identity_id, with_for_update={"read": True})
    if (
        not identity
        or identity.user_id != target
        or identity.status != "active"
        or identity.issuer != request.app.state.auth_settings.cognito_issuer
        or not identity.provider_username
        or (trainer and user.email != trainer.email)
        or (row.state != "completed" and user.email != row.old_email)
    ):
        raise conflict()
    return session, row, user, trainer, identity, actor.user_id == target


def send(request, change_id, *, initial=False):
    with locked(request, change_id) as (_, row, _, _, _, _):
        action = prepare_send(request, row, initial=initial)
    return action() if callable(action) else action


def prepare_send(request, row, *, initial=False):
    from app.api.email_changes import result

    mail = provider(request)
    now = request.app.state.auth.clock()
    if row.state == "completed" or initial and row.state != "requested":
        return result(row)
    if row.state in {"sending", "verifying"} or row.lease_id:
        raise busy()
    if row.last_sent_at and row.last_sent_at <= now - timedelta(hours=1):
        row.sends = 0
    if row.sends >= 6 or (
        row.last_sent_at
        and row.state != "requested"
        and row.last_sent_at > now - timedelta(seconds=60)
    ):
        raise AuthError("AUTH_RATE_LIMITED", "Wait before requesting another code.", 429)
    lease = uuid4()
    row.state, row.lease_id, row.lease_until = "sending", lease, now + timedelta(seconds=30)
    row.last_sent_at, row.sends, row.attempts = now, row.sends + 1, 0
    address, code = row.new_email, mail.code(row)
    return partial(deliver, request, row.id, address, code, lease, initial)


def deliver(request, change_id, address, code, lease, initial):
    from app.api.email_changes import result

    mail = provider(request)
    # A new reservation or an explicit resend is the only mail-producing action.
    try:
        mail.send(address, code, lease)
    except AuthError as error:
        if error.status >= 500:
            raise
        with locked(request, change_id) as (_, row, _, _, _, _):
            if row.lease_id != lease:
                raise busy() from None
            row.state, row.lease_id, row.lease_until = "requested", None, None
            if initial:
                return result(row)
        raise
    with locked(request, change_id) as (_, row, _, _, _, _):
        if row.lease_id != lease:
            raise busy()
        row.state, row.lease_id, row.lease_until = "pending", None, None
        return result(row)


def prepare_verify(request, row, identity, code):
    from app.api.email_changes import result

    auth = request.app.state.auth
    mail = provider(request)
    lease = None
    now = auth.clock()
    if row.state == "completed":
        return result(row)
    if row.lease_until and row.lease_until > now:
        raise busy()
    if code is None and row.state != "verifying":
        if row.state == "sending":
            row.state, row.lease_id, row.lease_until = "pending", None, None
        return result(row)
    username, subject = identity.provider_username, identity.subject
    old, new = row.old_email, row.new_email
    if code is not None:
        if row.state != "pending" or not row.last_sent_at:
            raise conflict()
        if row.last_sent_at + timedelta(minutes=10) <= now:
            raise AuthError("EMAIL_CODE_EXPIRED", "Code expired. Request a new code.", 422)
        if row.attempts >= 6:
            raise AuthError("AUTH_RATE_LIMITED", "Request a new code before trying again.", 429)
        row.attempts += 1
        if hmac.compare_digest(mail.code(row), code):
            lease = uuid4()
            row.state, row.lease_id, row.lease_until = (
                "verifying",
                lease,
                now + timedelta(seconds=30),
            )
    else:
        lease = row.lease_id
    return partial(confirm, request, row.id, username, subject, old, new, lease, code is not None)


def confirm(request, change_id, username, subject, old, new, lease, verifying):
    from app.api.email_changes import result

    auth = request.app.state.auth
    mail = provider(request)
    # Count rejected guesses in a committed transaction.
    if verifying and not lease:
        raise AuthError("INVALID_CODE", "Incorrect code. Try again.", 400)
    address = mail.address(username, subject)
    if verifying and address == old:
        mail.update(username, new)
        address = mail.address(username, subject)
    if address not in (old, new):
        raise conflict()
    with locked(request, change_id) as (session, row, user, trainer, identity, own):
        if (
            row.state != "verifying"
            or row.lease_id != lease
            or (identity.provider_username, identity.subject) != (username, subject)
        ):
            raise busy()
        if address != new:
            if verifying:
                raise busy()
            row.state, row.lease_id, row.lease_until = "pending", None, None
            return result(row)
        row.lease_id = row.lease_until = None
        row.state, row.completed_at = "completed", auth.clock()
        row.reservation_released_at = row.completed_at
        user.email = new
        if trainer:
            trainer.email = new
        target = user.id
        enqueue(
            session,
            f"login.email.changed:{row.id}",
            "login_email_changed",
            row.old_email,
            {},
            initiator=row.actor_id,
        )
        session.flush()
        close_notice(session, row, row.completed_at)
        response = result(row, signed_out=own)
    auth.drain_revocations(user_id=target)
    return response
