"""Owner-authorized Admin provisioning; durable retries and bounded external calls."""

import hashlib
from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

from fastapi import APIRouter, Request
from sqlalchemy import select, text
from sqlalchemy.orm import aliased

from app.api import trainer_creation
from app.api.admin_supervision import ApprovalPending
from app.api.dependencies import authorized_transaction
from app.api.notice_delivery import account_notice
from app.api.routes import RequestKey
from app.api.schemas import ERROR_RESPONSES
from app.api.staff_provisioning import (
    provision,
    reserve_invitation,
    staff_transaction,
    verify_invitation,
)
from app.api.staff_schemas import AdminCreated, NewAdmin
from app.auth.errors import AuthError
from app.authorization import unavailable
from app.models.admin_management import DEFAULT_APPROVAL_AREAS, AdminApprovalRequirement
from app.models.people import StaffUser
from app.models.staff import AdminProfile, StaffInvitation

router = APIRouter(prefix="/api/staff", tags=["staff access"], responses=ERROR_RESPONSES)


def result(user, invitation):
    return AdminCreated(
        id=user.id, name=user.name, email=user.email, role="admin", invitation=invitation.status
    )


def locked_admin(session, key, actor_id, digest):
    """Lock the invitation first, then read-lock its target in the same round trip."""
    reserved = (
        select(StaffInvitation)
        .where(StaffInvitation.request_key == key)
        .with_for_update()
        .cte("reserved")
    )
    invitation, user = session.execute(
        select(aliased(StaffInvitation, reserved), StaffUser)
        .select_from(reserved)
        .join(StaffUser, StaffUser.id == reserved.c.user_id)
        .with_for_update(of=StaffUser, read=True)
    ).one()
    return verify_invitation(invitation, actor_id, digest), active_admin(user)


def active_admin(user):
    if user is None or user.role != "admin" or user.status != "active":
        raise AuthError("STAFF_INACTIVE", "This account is unavailable for invitation.", 409)
    return user


@router.get(
    "/admin-creations/{request_key}",
    response_model=AdminCreated,
    operation_id="reconcileAdminCreation",
)
def reconcile_admin_creation(request_key: UUID, request: Request):
    """Read this Owner's Admin invitation without provisioning or sending another email."""
    with authorized_transaction(request) as (session, principal):
        principal.owner()
        receipt = session.execute(
            select(StaffUser, StaffInvitation)
            .join(StaffInvitation, StaffInvitation.user_id == StaffUser.id)
            .where(
                StaffInvitation.request_key == request_key,
                StaffInvitation.actor_id == principal.user_id,
                StaffUser.role == "admin",
            )
        ).one_or_none()
        if receipt is None:
            raise unavailable()
        return result(*receipt)


@router.post("/admins", response_model=AdminCreated, operation_id="createAdmin")
def create_admin(body: NewAdmin, request: Request, key: RequestKey):
    """Create one Admin and request its access email. Reuse key and body after an interruption.

    Unknown email delivery is never resent automatically. No role selection, pay fields,
    provider identifiers or temporary password can be supplied or returned by this endpoint.
    """
    with staff_transaction(request) as (session, principal):
        principal.owner()
        if not request.app.state.auth_settings.staff_invitations_enabled:
            raise AuthError(
                "INVITATIONS_UNAVAILABLE", "Staff invitations are not ready. Contact support.", 503
            )
    provider = request.app.state.invitations
    provider.check_configuration()
    digest = hashlib.sha256(body.model_dump_json().encode()).hexdigest()
    now, lease = datetime.now(UTC), uuid4()
    with staff_transaction(request) as (session, principal):
        principal.owner()
        # Serialize account allocation/retries for this Owner; duplicate emails also have a
        # unique database constraint. Lock scope ends before any provider request begins.
        session.execute(
            text("SELECT pg_advisory_xact_lock(hashtextextended(:actor, 0))"),
            {"actor": str(principal.user_id)},
        )
        invitation = reserve_invitation(session, key, principal.user_id, digest, body.email, now)
        if invitation is None:
            user = StaffUser(name=body.name, email=body.email, role="admin")
            session.add(user)
            session.flush()
            session.add(
                AdminProfile(
                    user_id=user.id,
                    phone_country_code=body.phone_country_code,
                    phone_number=body.phone_number,
                    birthday=body.birthday,
                    gender=body.gender,
                )
            )
            session.flush()
            session.add_all(
                AdminApprovalRequirement(user_id=user.id, area=area, required=True)
                for area in DEFAULT_APPROVAL_AREAS
            )
            invitation = StaffInvitation(
                user_id=user.id,
                request_key=key,
                request_sha256=digest,
                actor_id=principal.user_id,
                actor_name=principal.name,
                status="pending",
                lease_id=lease,
                lease_until=now + timedelta(seconds=60),
            )
            session.add(invitation)
            account_notice(session, principal, user, "created")
        else:
            user = active_admin(
                session.get(StaffUser, invitation.user_id, with_for_update={"read": True})
            )
            if invitation.status == "sending" and invitation.lease_until <= now:
                invitation.status = "unknown"
                invitation.lease_id = invitation.lease_until = None
            if invitation.status in {"sent", "unknown", "sending"}:
                return result(user, invitation)
            if invitation.lease_until and invitation.lease_until > now:
                raise AuthError(
                    "INVITATION_BUSY", "Account setup is in progress. Try again shortly.", 409
                )
            invitation.lease_id, invitation.lease_until = lease, now + timedelta(seconds=60)
        user_id = user.id
    return provision(
        request,
        key,
        digest,
        lease,
        user_id,
        body.name,
        body.email,
        authorize=lambda principal: principal.owner(),
        lock_target=locked_admin,
        project=lambda session, user, invitation: result(user, invitation),
    )


@router.post(
    "/trainers",
    response_model=trainer_creation.TrainerCreated,
    operation_id="createTrainer",
    responses={202: {"model": ApprovalPending}},
)
def create_trainer(body: trainer_creation.NewTrainer, request: Request, key: RequestKey):
    return trainer_creation.create(body, request, key)


@router.get(
    "/trainer-creations/{request_key}",
    response_model=trainer_creation.TrainerCreated,
    operation_id="reconcileTrainerCreation",
    responses={202: {"model": ApprovalPending}},
)
def reconcile_trainer_creation(request_key: UUID, request: Request):
    return trainer_creation.reconcile(request, request_key)
