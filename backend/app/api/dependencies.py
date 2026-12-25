"""Verify provider credentials outside the transaction; recheck local authority inside it."""

from contextlib import contextmanager

from fastapi import Request
from sqlalchemy import select, text

from app.api.admin_supervision import SUPERVISION_LOCK
from app.api.schemas import SessionInfo
from app.api.staff_authority import lock_authority
from app.api.transaction_locks import transaction_lock
from app.auth.errors import AuthError, expired
from app.auth.routes import _handle
from app.auth.security import csrf_token
from app.auth.service import staff_view
from app.authorization import Principal
from app.models.authentication import AuthSession
from app.models.people import StaffIdentity, StaffUser, Trainer


@contextmanager
def authorized_transaction(
    request: Request,
    *,
    exclusive_user=False,
    advisory_lock=None,
    include_identity=False,
    require_binding=False,
    consistent_read=False,
    alert_baseline=False,
    email_change=False,
    staff_write=False,
    staff_read=False,
):
    auth = request.app.state.auth
    handle = _handle(
        request,
        csrf=require_binding or request.method == "POST" or "x-csrf-token" in request.headers,
    )
    # Staff commands and snapshots check provider claims against locked local
    # authority below. No provider action runs inside the transaction.
    checked_write = email_change or staff_write
    check_authority = checked_write or staff_read
    if check_authority:
        if staff_read:
            if request.method != "GET" or checked_write or exclusive_user:
                raise ValueError("Invalid staff read transaction")
        elif request.method != "POST" or (email_change and not exclusive_user):
            raise ValueError("Invalid staff write transaction")
        verified, claims, address, role = auth.verified_credentials(handle, include_address=True)
    elif consistent_read:
        verified, claims = auth.verified_credentials(handle)
    else:
        _, verified = auth.principal(handle)
    with auth.db.transaction() as session:
        if consistent_read:
            if request.method != "GET":
                raise ValueError("Consistent portal snapshots are restricted to GET reads")
            # Local authority locks need READ WRITE. Scope isolation only to this transaction;
            # a serialization conflict retries the whole authorized GET, never a command.
            session.connection(execution_options={"isolation_level": "REPEATABLE READ"})
        # Supervised Admin writes and Owner approval/policy changes share an ordering
        # barrier before actor locks, so deactivation cannot deadlock a decision.
        if request.method == "POST" and (
            request.url.path.startswith(("/api/admin-requests", "/api/staff/admins"))
            or (
                role
                if checked_write
                else session.scalar(select(StaffUser.role).where(StaffUser.id == verified.user_id))
            )
            == "admin"
        ):
            transaction_lock(session, SUPERVISION_LOCK)
        # Competing request decisions serialize before actor/Trainer row locks. Taking
        # this later could deadlock cancellation against approval's domain locks.
        if advisory_lock is not None:
            transaction_lock(session, advisory_lock)
        # Identity/status writers lock their row before invalidating AuthAccount. Match that
        # order, then hold the account barrier through the business commit. No AWS calls here.
        if check_authority:
            user, identity, account, current, trainer = lock_authority(
                session, verified, role, exclusive_user
            )
        else:
            user = session.scalar(
                select(StaffUser)
                .where(StaffUser.id == verified.user_id)
                .with_for_update(read=not exclusive_user)
            )
            trainer = None
            if user and user.role == "trainer":
                trainer = session.scalar(
                    select(Trainer)
                    .where(Trainer.user_id == user.id)
                    .with_for_update(read=not exclusive_user)
                )
            identity = session.scalar(
                select(StaffIdentity)
                .where(StaffIdentity.id == verified.identity_id)
                .with_for_update(read=True)
            )
            account = auth._account(session, verified.user_id)
            lock = (
                select(AuthSession).where(AuthSession.id == verified.id).with_for_update(read=True)
            )
            if alert_baseline:
                current, session.info["alert_snapshot"] = session.execute(
                    lock.add_columns(text("pg_current_snapshot()::text"))
                ).one_or_none() or (None, None)
            else:
                current = session.scalar(lock)
        auth._usable(session, account, current, trainer=trainer if check_authority else None)
        if consistent_read or check_authority:
            auth.match_identity(current, identity, claims)
        daily = auth.require_daily_mfa(session, current)
        if (
            not identity
            or identity.status != "active"
            or identity.user_id != user.id
            or current.identity_id != verified.identity_id
            or current.epoch != verified.epoch
        ):
            raise expired()
        if user.role == "trainer" and (trainer is None or trainer.status != "active"):
            raise expired()
        # The short-lived access token can expire while waiting for the locks.
        # Only a still-authorized session may proceed to the normal refresh flow.
        if current.access_expires_at <= auth.clock():
            raise AuthError("TOKEN_EXPIRED", "Refresh your session to continue.")
        principal = Principal.from_staff(user, trainer.id if trainer else None)
        session.info.update(initiator_id=user.id, auth_session_id=current.id)
        if email_change:
            yield session, principal, verified, address
        elif include_identity:
            info = SessionInfo.model_validate(
                {
                    "user": staff_view(user, trainer.id if trainer else None, trainer=trainer),
                    "csrfToken": csrf_token(handle),
                    "expiresAt": current.expires_at,
                    "accessExpiresAt": current.access_expires_at,
                    **({"dailyMfa": daily} if daily else {}),
                }
            )
            yield session, principal, info
        else:
            yield session, principal
