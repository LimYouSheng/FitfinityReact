"""Reserve reviewed login addresses and confirm them against the correct identity."""

import re
from datetime import timedelta
from functools import partial
from typing import Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Request
from pydantic import Field, SecretStr, StrictInt, StrictStr, field_validator
from sqlalchemy import select, text, true

from app.api import trainer_email_verification as trainer_codes
from app.api.admin_supervision import ApprovalPending, supervised, supervised_recovery
from app.api.dependencies import authorized_transaction
from app.api.routes import RequestKey
from app.api.schemas import ERROR_RESPONSES, Contract
from app.api.staff_authority import lock_trainer_pair
from app.auth.errors import AuthError, busy
from app.authorization import conflict, unavailable
from app.email_delivery import enqueue
from app.email_notices import close_notice, notify_trainer
from app.models.email_changes import StaffEmailChange
from app.models.people import StaffIdentity, StaffUser, Trainer

router = APIRouter(tags=["staff email verification"], responses=ERROR_RESPONSES)


class EmailRequest(Contract):
    supersedes: UUID | None = None
    expectedVersion: StrictInt = Field(ge=1)
    email: StrictStr = Field(min_length=3, max_length=320)

    @field_validator("email")
    @classmethod
    def email_address(cls, value):
        if any(ord(char) < 32 for char in value):
            raise ValueError("Invalid email address")
        value = value.strip().lower()
        if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", value):
            raise ValueError("Invalid email address")
        return value


class EmailState(Contract):
    id: UUID
    email: str
    state: Literal["requested", "sending", "pending", "verifying", "completed", "superseded"]
    signedOut: bool = False


class PendingEmail(Contract):
    change: EmailState | None


class EmailCode(Contract):
    code: SecretStr = Field(min_length=6, max_length=6)


def result(change, *, signed_out=False):
    return EmailState(
        id=change.id, email=change.new_email, state=change.state, signedOut=signed_out
    )


@router.post(
    "/api/trainers/{trainer_id}/email-change",
    response_model=EmailState,
    operation_id="requestTrainerEmailChange",
    responses={202: {"model": ApprovalPending}},
)
def request_change(trainer_id: UUID, body: EmailRequest, request: Request, key: RequestKey):
    """A new committed reservation sends once. A replay or proposal never sends."""
    with authorized_transaction(request, exclusive_user=True, staff_write=True) as (
        session,
        principal,
    ):
        bind_request_context(session, request)
        response = reserve(session, principal, trainer_id, key, body)
        initial = session.info.get("new_trainer_email")
        if not initial or not trainer_codes.provider(request):
            return response
        # Keep a rate-limited reservation recoverable even when it cannot send.
        if initial.sends >= 6:
            action = partial(trainer_codes.send, request, initial.id, initial=True)
        else:
            action = trainer_codes.prepare_send(request, initial, initial=True)
    return action() if callable(action) else action


def bind_request_context(session, request):
    """Trusted runtime configuration is supplied again at approval, never by a proposal."""
    session.info["email_change_context"] = {
        "corrections_enabled": request.app.state.auth_settings.staff_email_corrections_enabled,
        "issuer": request.app.state.auth_settings.cognito_issuer,
        "clock": request.app.state.auth.clock,
    }


def email_receipt(session, principal, key):
    # The supervision barrier serializes this Admin key. Do not take the email
    # lock ahead of target user/Trainer rows; reservation uses their established order.
    return session.scalar(
        select(StaffEmailChange).where(
            StaffEmailChange.actor_id == principal.user_id, StaffEmailChange.request_key == key
        )
    )


@supervised(
    "trainerDetails", "trainer.email", EmailRequest, receipt=email_receipt, target="trainer_id"
)
def reserve(session, principal, trainer_id, key, body):
    """Reserve an address after any required Owner approval."""
    return reserve_account(session, principal, trainer_id, key, body)


def reserve_account(session, principal, trainer_id, key, body, *, personal=False, admin_id=None):
    """Bind the verified identity and reviewed target revision before reserving email."""
    context = session.info["email_change_context"]
    if personal or principal.role != "trainer" or principal.trainer_id != trainer_id:
        principal.operations()
    if body.supersedes is not None and not context["corrections_enabled"]:
        raise AuthError(
            "EMAIL_CORRECTION_UNAVAILABLE", "Pending email correction is not enabled.", 409
        )
    if admin_id is not None:
        principal.owner()
        user = session.get(StaffUser, admin_id, with_for_update=True)
        if not user or user.role != "admin":
            raise unavailable()
        trainer = None
    elif personal:
        # The caller already holds the exclusive actor lock.
        user = session.get(StaffUser, principal.user_id)
        trainer = None
    else:
        target = select(Trainer.user_id).where(Trainer.id == trainer_id).scalar_subquery()
        user, trainer = lock_trainer_pair(session, target)
        if not trainer or trainer.id != trainer_id or trainer.status != "active":
            raise unavailable()
    if not user or user.status != "active":
        raise unavailable()
    session.execute(text("SELECT pg_advisory_xact_lock(714602036)"))
    prior = email_receipt(session, principal, key)
    if prior:
        if (prior.user_id, prior.new_email, prior.trainer_version, prior.supersedes_id) != (
            user.id,
            body.email,
            body.expectedVersion,
            body.supersedes,
        ):
            raise conflict()
        return result(prior)
    if (trainer.version if trainer else user.version) != body.expectedVersion or (
        trainer and trainer.email != user.email
    ):
        raise conflict()
    # A cancelled request releases the address, not the send budget. Read just
    # the two counters for the active identity under the existing target lock.
    cancelled = (
        select(StaffEmailChange.sends, StaffEmailChange.last_sent_at)
        .where(
            StaffEmailChange.user_id == user.id,
            StaffEmailChange.identity_id == StaffIdentity.id,
            StaffEmailChange.cancelled_by.is_not(None),
            StaffEmailChange.last_sent_at > context["clock"]() - timedelta(hours=1),
        )
        .order_by(StaffEmailChange.superseded_at.desc(), StaffEmailChange.sends.desc())
        .limit(1)
        .lateral()
    )
    row = session.execute(
        select(StaffIdentity, cancelled.c.sends, cancelled.c.last_sent_at)
        .outerjoin(cancelled, true())
        .where(
            StaffIdentity.user_id == user.id,
            StaffIdentity.issuer == context["issuer"],
            StaffIdentity.status == "active",
        )
        .with_for_update(of=StaffIdentity, read=True)
    ).one_or_none()
    if not row:
        raise conflict()
    identity, sends, last_sent_at = row
    if not identity.provider_username:
        raise conflict()
    if body.email == user.email:
        raise AuthError("EMAIL_UNCHANGED", "Enter a different email address.", 422)
    pending = session.scalar(
        select(StaffEmailChange)
        .where(
            StaffEmailChange.user_id == user.id,
            StaffEmailChange.state.not_in(["completed", "superseded"]),
        )
        .with_for_update()
    )
    if pending:
        if admin_id is not None and pending.actor_id == pending.user_id:
            raise AuthError(
                "EMAIL_CHANGE_PENDING",
                "The Admin must finish or cancel their current email change first.",
                409,
            )
        if body.supersedes != pending.id:
            raise AuthError(
                "EMAIL_CHANGE_PENDING",
                "Review the pending verification before correcting it.",
                409,
            )
        if pending.state not in {"requested", "pending"} or pending.lease_id is not None:
            raise AuthError(
                "EMAIL_CHANGE_UNCERTAIN",
                "The account holder must reconcile the current provider action before correction.",
                409,
            )
        if pending.new_email == body.email:
            raise AuthError("EMAIL_UNCHANGED", "Enter a different pending email address.", 422)
        pending.state, pending.superseded_at = "superseded", context["clock"]()
        if not personal or pending.actor_id != pending.user_id:
            close_notice(session, pending, pending.superseded_at)
        session.flush()
    elif body.supersedes is not None:
        raise conflict()
    change = StaffEmailChange(
        request_key=key,
        supersedes_id=body.supersedes,
        sends=pending.sends if pending else (sends or 0),
        attempts=pending.attempts if pending else 0,
        last_sent_at=pending.last_sent_at if pending else last_sent_at,
        trainer_version=body.expectedVersion,
        user_id=user.id,
        identity_id=identity.id,
        old_email=user.email,
        new_email=body.email,
        actor_id=principal.user_id,
        actor_name=principal.name,
    )
    session.add(change)
    session.flush()
    if admin_id is not None:
        session.info["new_managed_admin_email"] = change
    elif personal:
        session.info["new_personal_email"] = change
    else:
        notify_trainer(session, change)
        session.info["new_trainer_email"] = change
    return result(change)


@router.post(
    "/api/staff/admins/{admin_id}/email-change",
    response_model=EmailState,
    operation_id="requestManagedAdminEmailChange",
)
def request_managed_admin_change(
    admin_id: UUID, body: EmailRequest, request: Request, key: RequestKey
):
    """The Owner may start verification for an active Admin without impersonating them."""
    with authorized_transaction(request, exclusive_user=True, staff_write=True) as (session, actor):
        actor.owner()
        if not trainer_codes.provider(request):
            raise unavailable()
        bind_request_context(session, request)
        response = reserve_account(session, actor, None, key, body, admin_id=admin_id)
        initial = session.info.get("new_managed_admin_email")
        if not initial:
            return response
        action = (
            partial(trainer_codes.send, request, initial.id, initial=True)
            if initial.sends >= 6
            else trainer_codes.prepare_send(request, initial, initial=True)
        )
    return action() if callable(action) else action


@router.get(
    "/api/staff/admins/{admin_id}/email-change",
    response_model=PendingEmail,
    operation_id="pendingManagedAdminEmailChange",
)
def pending_managed_admin_change(admin_id: UUID, request: Request):
    """The Owner sees only a managed reservation, never a private Admin request."""
    with authorized_transaction(request) as (session, actor):
        actor.owner()
        user = session.get(StaffUser, admin_id)
        if not user or user.role != "admin" or user.status != "active":
            raise unavailable()
        change = session.scalar(
            select(StaffEmailChange).where(
                StaffEmailChange.user_id == admin_id,
                StaffEmailChange.actor_id != admin_id,
                StaffEmailChange.state.not_in(["completed", "superseded"]),
            )
        )
        return PendingEmail(change=result(change) if change else None)


@router.get(
    "/api/managed-admin-email-requests/{key}",
    response_model=EmailState,
    operation_id="managedAdminEmailRequestReceipt",
)
def managed_admin_receipt(key: UUID, request: Request):
    with authorized_transaction(request) as (session, actor):
        actor.owner()
        change = email_receipt(session, actor, key)
        target = session.get(StaffUser, change.user_id) if change else None
        if not target or target.role != "admin" or target.status != "active":
            raise unavailable()
        return result(change)


@router.post(
    "/api/owner-profile/email-change",
    response_model=EmailState,
    operation_id="requestOwnerEmailChange",
)
def request_owner_change(body: EmailRequest, request: Request, key: RequestKey):
    """Send only after committing a new reservation for this Owner."""
    return request_personal_change(body, request, key, "owner")


@router.post(
    "/api/admin-profile/email-change",
    response_model=EmailState,
    operation_id="requestAdminEmailChange",
)
def request_admin_change(body: EmailRequest, request: Request, key: RequestKey):
    return request_personal_change(body, request, key, "admin")


def require_personal_role(principal, role):
    if role == "owner":
        principal.owner()
    elif principal.role != role:
        raise unavailable()


def request_personal_change(body, request, key, role):
    """Only the signed-in holder can reserve their own address on their role's route."""
    with authorized_transaction(request, exclusive_user=True, email_change=True) as (
        session,
        principal,
        record,
        address,
    ):
        bind_request_context(session, request)
        require_personal_role(principal, role)
        response = reserve_account(session, principal, None, key, body, personal=True)
        initial = session.info.get("new_personal_email")
        if not initial:
            return response
        # Persist the request before handling exceptional identity or budget states.
        if (
            initial.sends >= 6
            or address != initial.old_email
            or record.identity_id != initial.identity_id
        ):
            action = partial(send_code, initial.id, request)
        else:
            action = prepare_personal(
                request, session, principal, record, address, initial, "send", None
            )
    return action() if callable(action) else action


@router.get(
    "/api/owner-email-requests/{key}",
    response_model=EmailState,
    operation_id="ownerEmailRequestReceipt",
)
def owner_request_receipt(key: UUID, request: Request):
    return personal_request_receipt(key, request, "owner")


@router.get(
    "/api/admin-email-requests/{key}",
    response_model=EmailState,
    operation_id="adminEmailRequestReceipt",
)
def admin_request_receipt(key: UUID, request: Request):
    return personal_request_receipt(key, request, "admin")


def personal_request_receipt(key, request, role):
    with authorized_transaction(request) as (session, principal):
        require_personal_role(principal, role)
        change = email_receipt(session, principal, key)
        if change is None or change.user_id != principal.user_id:
            raise unavailable()
        return result(change)


@router.get(
    "/auth/email-change", response_model=PendingEmail, operation_id="pendingStaffEmailChange"
)
def pending(request: Request):
    """Read only this account holder's pending change. General directories omit it."""
    with authorized_transaction(request) as (session, principal):
        return scoped_pending(session, principal)


def scoped_pending(session, principal):
    change = session.scalar(
        select(StaffEmailChange).where(
            StaffEmailChange.user_id == principal.user_id,
            StaffEmailChange.state.not_in(["completed", "superseded"]),
        )
    )
    return PendingEmail(change=result(change) if change else None)


@router.get(
    "/api/trainer-email-requests/{key}",
    response_model=EmailState,
    operation_id="reconcileTrainerEmailRequest",
    responses={202: {"model": ApprovalPending}},
)
def request_receipt(key: UUID, request: Request):
    """Read a serialized actor-scoped request receipt without sending a verification code."""
    with authorized_transaction(request) as (session, principal):
        return reconcile_request(session, principal, key)


@supervised_recovery("trainer.email")
def reconcile_request(session, principal, key):
    if principal.role != "trainer":
        principal.operations()
    session.execute(text("SELECT pg_advisory_xact_lock(714602036)"))
    change = email_receipt(session, principal, key)
    if change is None or (principal.role == "trainer" and change.user_id != principal.user_id):
        raise unavailable()
    return result(change)


@router.get(
    "/api/trainers/{trainer_id}/email-change",
    response_model=PendingEmail,
    operation_id="pendingTrainerEmailChange",
)
def trainer_pending(trainer_id: UUID, request: Request):
    """Managers can inspect a trainer's pending verification after reload."""
    with authorized_transaction(request) as (session, principal):
        principal.operations()
        trainer = session.get(Trainer, trainer_id)
        if not trainer:
            raise unavailable()
        change = session.scalar(
            select(StaffEmailChange).where(
                StaffEmailChange.user_id == trainer.user_id,
                StaffEmailChange.state.not_in(["completed", "superseded"]),
            )
        )
        return PendingEmail(change=result(change) if change else None)


def own_change(session, principal, identity_id, change_id, *, cancelling=False):
    change = session.scalar(
        select(StaffEmailChange)
        .where(StaffEmailChange.id == change_id, StaffEmailChange.user_id == principal.user_id)
        .with_for_update()
    )
    if not change:
        raise unavailable()
    if change.state == "superseded" and not (
        cancelling and change.cancelled_by == principal.user_id
    ):
        raise AuthError(
            "EMAIL_CHANGE_SUPERSEDED",
            "This request was corrected. Reload the current verification.",
            409,
        )
    if change.identity_id != identity_id:
        raise conflict()
    return change


def reconcile_locked(session, principal, change, address, auth, lease=None):
    """Use the address from this transition's verified GetUser response only."""
    completed = False
    if change.state == "completed":
        return result(change)
    if lease is not None and change.lease_id != lease:
        raise busy()
    if lease is None and change.lease_until and change.lease_until > auth.clock():
        raise busy()
    user = session.get(StaffUser, principal.user_id)
    trainer = session.get(Trainer, principal.trainer_id) if principal.trainer_id else None
    if user.email != change.old_email or (
        user.role == "trainer" and (not trainer or trainer.email != change.old_email)
    ):
        raise conflict()
    if address == change.new_email and change.state in {"sending", "pending", "verifying"}:
        # Existing staff-email trigger revokes every session atomically with the
        # local address switch. Completed evidence survives a lost HTTP response.
        user.email = address
        if trainer is not None:
            trainer.email = address
        change.state, change.completed_at = "completed", auth.clock()
        change.reservation_released_at = change.completed_at
        change.lease_id = change.lease_until = None
        completed = True
        enqueue(
            session,
            f"login.email.changed:{change.id}",
            "login_email_changed",
            change.old_email,
            {},
            initiator=change.actor_id,
        )
        session.flush()
        if user.role == "trainer":
            close_notice(session, change, change.completed_at)
    elif address != change.old_email:
        raise AuthError(
            "EMAIL_IDENTITY_CONFLICT", "Account email needs review. Contact support.", 409
        )
    elif lease is None and change.state == "verifying":
        # An expired operation has now been checked against the provider.
        change.state, change.lease_id, change.lease_until = "pending", None, None
    return result(change, signed_out=completed)


def prepare_personal(request, session, principal, record, address, change, action, code):
    """Use this transaction's newly reserved or locked personal change."""
    auth = request.app.state.auth
    response = reconcile_locked(session, principal, change, address, auth)
    if response.state == "completed" or action == "reconcile":
        return response
    now = auth.clock()
    lease = uuid4()
    if action == "send":
        if (
            (principal.role == "trainer" or change.state != "requested")
            and change.last_sent_at
            and change.last_sent_at > now - timedelta(seconds=60)
        ):
            raise AuthError("AUTH_RATE_LIMITED", "Wait before requesting another code.", 429)
        if change.last_sent_at and change.last_sent_at <= now - timedelta(hours=1):
            change.sends = 0
        if change.sends >= 6:
            raise AuthError("AUTH_RATE_LIMITED", "Too many codes. Try again later.", 429)
        change.state, change.lease_id, change.lease_until = (
            "sending",
            lease,
            now + timedelta(seconds=30),
        )
        change.sends += 1
        change.last_sent_at = now
    else:
        if change.state == "requested" or not change.sends:
            raise conflict()
        if change.attempts >= 6:
            raise AuthError("AUTH_RATE_LIMITED", "Request a new code before trying again.", 429)
        change.state, change.lease_id = "verifying", lease
        change.lease_until = now + timedelta(seconds=30)
        change.attempts += 1
    return partial(submit_personal, request, record, change.id, lease, change.new_email, code)


def submit_personal(request, record, change_id, lease, email, code):
    # The lease and attempt counter are committed before any irreversible operation.
    auth = request.app.state.auth
    access = auth.vault.open(record.access_cipher, f"{record.handle_hash}:access")
    if code is None:
        auth.provider.request_email_change(access, email)
    else:
        try:
            auth.provider.verify_email_change(access, code)
        except AuthError as error:
            if error.status in {400, 422, 429}:
                with authorized_transaction(request, exclusive_user=True, email_change=True) as (
                    session,
                    principal,
                    _,
                    _,
                ):
                    change = own_change(session, principal, record.identity_id, change_id)
                    if change.lease_id == lease:
                        change.state = "pending"
                        change.lease_id = change.lease_until = None
            raise
    with authorized_transaction(request, exclusive_user=True, email_change=True) as (
        session,
        principal,
        _,
        address,
    ):
        change = own_change(session, principal, record.identity_id, change_id)
        if code is not None:
            return reconcile_locked(session, principal, change, address, auth, lease)
        if change.lease_id != lease:
            raise busy()
        change.state, change.attempts = "pending", 0
        change.lease_id = change.lease_until = None
        return result(change)


def transition(request, change_id, action, code=None):
    """Authorize and reserve together. Only run the prepared operation after commit."""
    with authorized_transaction(request, exclusive_user=True, email_change=True) as (
        session,
        actor,
        record,
        address,
    ):
        target = (
            trainer_codes.target_id(session, change_id) if trainer_codes.provider(request) else None
        )
        # An Admin may finish an Owner-started request using the same managed
        # code. A personal Admin request still uses that holder's Cognito session.
        managed_admin = (
            actor.role == "admin"
            and session.scalar(
                select(StaffEmailChange.id).where(
                    StaffEmailChange.id == change_id,
                    StaffEmailChange.user_id == actor.user_id,
                    StaffEmailChange.actor_id != actor.user_id,
                )
            )
            is not None
        )
        if managed_admin and target is None:
            raise unavailable()
        managed = target is not None and (
            actor.role == "trainer" or actor.user_id != target or managed_admin
        )
        if managed:
            _, row, _, _, identity, _ = trainer_codes.lock_target(
                request, session, actor, change_id, target
            )
            pending = (
                trainer_codes.prepare_send(request, row)
                if action == "send"
                else trainer_codes.prepare_verify(request, row, identity, code)
            )
        else:
            change = own_change(session, actor, record.identity_id, change_id)
            pending = prepare_personal(
                request, session, actor, record, address, change, action, code
            )
    response = pending() if callable(pending) else pending
    if not managed and response.signedOut:
        request.app.state.auth.drain_revocations(user_id=record.user_id)
    return response


@router.post(
    "/auth/email-change/{change_id}/reconcile",
    response_model=EmailState,
    operation_id="reconcileStaffEmailChange",
)
def reconcile(change_id: UUID, request: Request):
    """Read back provider verification before reconciling an interrupted address switch."""
    return transition(request, change_id, "reconcile")


@router.post(
    "/auth/email-change/{change_id}/send",
    response_model=EmailState,
    operation_id="sendStaffEmailCode",
)
def send_code(change_id: UUID, request: Request):
    """Explicitly resend without replaying uncertain sends."""
    return transition(request, change_id, "send")


@router.post(
    "/auth/email-change/{change_id}/verify",
    response_model=EmailState,
    operation_id="verifyStaffEmailChange",
)
def verify_code(change_id: UUID, body: EmailCode, request: Request):
    """Require verification and provider readback before local commit."""
    code = body.code.get_secret_value()
    if not re.fullmatch(r"[0-9]{6}", code):
        raise AuthError("INVALID_CODE", "Enter the six-digit verification code.", 422)
    return transition(request, change_id, "verify", code)


@router.post(
    "/auth/email-change/{change_id}/cancel",
    response_model=EmailState,
    operation_id="cancelStaffEmailChange",
)
def cancel_change(change_id: UUID, request: Request):
    """Withdraw this exact request and release its addresses without changing the login."""
    with authorized_transaction(request, exclusive_user=True, email_change=True) as (
        session,
        actor,
        record,
        address,
    ):
        target = trainer_codes.target_id(session, change_id)
        if target == actor.user_id:
            row = own_change(session, actor, record.identity_id, change_id, cancelling=True)
            if address != row.old_email:
                raise conflict()
        else:
            _, row, *_ = trainer_codes.lock_target(
                request, session, actor, change_id, target, cancelling=True
            )
        if row.cancelled_by == actor.user_id:
            return result(row)
        if row.state == "verifying":
            raise busy()
        if row.state not in {"requested", "pending", "sending"}:
            raise conflict()
        row.state, row.cancelled_by = "superseded", actor.user_id
        row.lease_id = row.lease_until = None
        row.superseded_at = row.reservation_released_at = request.app.state.auth.clock()
        session.flush()
        close_notice(session, row, row.superseded_at)
        return result(row)
