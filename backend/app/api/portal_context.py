"""Fixed-size portal bootstrap policy; entity collections belong to scoped read endpoints."""

from datetime import UTC, date, datetime
from typing import Literal
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Request
from pydantic import Field
from sqlalchemy import select

from app.api.dependencies import authorized_transaction
from app.api.portal_snapshot import consistent_read
from app.api.remuneration import cycle_for
from app.api.schemas import (
    ERROR_RESPONSES,
    Contract,
    OwnerTrainerOnboardingPolicy,
    PackagePolicy,
    PortalCapabilities,
    ServerClock,
    SessionInfo,
    TrainerDefaultRates,
    TrainerOnboardingPolicy,
)
from app.models.admin_management import AdminApprovalRequirement
from app.models.people import Trainer
from app.models.staff import AdminProfile

router = APIRouter(prefix="/api/portal", tags=["Portal reads"], responses=ERROR_RESPONSES)


class AdminContact(Contract):
    id: UUID
    phone_country_code: str
    phone_number: str
    birthday: date
    gender: str


class PortalContext(PortalCapabilities, ServerClock):
    adminContact: AdminContact | None = Field(default=None, exclude_if=lambda value: value is None)
    schemaVersion: Literal[1] = 1
    identity: SessionInfo
    canAddClient: bool
    canManagePackages: bool
    canExchangeHealthForms: bool
    blockedActions: list[str] = Field(default_factory=list)
    canManageSchedules: bool = False
    trainerEmailApproval: bool = False
    trainerEmailVerification: bool = False


@router.get("/context", response_model=PortalContext, operation_id="readPortalContext")
@consistent_read
def read_context(request: Request):
    with authorized_transaction(
        request, include_identity=True, require_binding=True, consistent_read=True
    ) as (
        session,
        principal,
        identity,
    ):
        return scoped_read_context(session, principal, identity, request)


def scoped_read_context(session, principal, identity, request):
    trainer = session.get(Trainer, principal.trainer_id) if principal.trainer_id else None
    can_add = principal.manages_operations or bool(
        principal.role == "trainer"
        and trainer
        and trainer.status == "active"
        and trainer.can_add_client
    )
    now = datetime.now(UTC)
    contact = None
    blocked = []
    exchange = principal.role == "owner" or bool(
        principal.role == "trainer"
        and trainer
        and trainer.status == "active"
        and trainer.can_exchange_health_forms
    )
    if principal.role == "admin":
        # Keep this bound to the signed-in Admin and the existing single policy query.
        rows = session.execute(
            select(AdminProfile, AdminApprovalRequirement.area, AdminApprovalRequirement.required)
            .outerjoin(
                AdminApprovalRequirement, AdminApprovalRequirement.user_id == AdminProfile.user_id
            )
            .where(AdminProfile.user_id == principal.user_id)
        ).all()
        if rows:
            profile = rows[0][0]
            blocked = [area for _, area, required in rows if required]
            can_add = "clientCreation" not in blocked
            exchange = "assessments" not in blocked
            contact = AdminContact(
                id=profile.user_id,
                phone_country_code=profile.phone_country_code,
                phone_number=profile.phone_number,
                birthday=profile.birthday,
                gender=profile.gender,
            )
    return PortalContext(
        adminContact=contact,
        blockedActions=sorted(blocked),
        canManageSchedules=(principal.manages_operations and "sessionScheduling" not in blocked)
        or bool(trainer and trainer.status == "active" and not trainer.approve_availability),
        trainerEmailApproval=False,
        trainerEmailVerification=bool(getattr(request.app.state, "trainer_email", None)),
        identity=identity,
        canAddClient=can_add,
        canExchangeHealthForms=exchange,
        canManagePackages=(principal.manages_operations and "clientPackages" not in blocked)
        or bool(
            principal.role == "trainer"
            and trainer
            and trainer.status == "active"
            and trainer.can_manage_packages
        ),
        serverAt=now,
        businessDate=now.astimezone(ZoneInfo("Asia/Singapore")).date(),
        timeZone="Asia/Singapore",
        trainerEmailCorrections=request.app.state.auth_settings.staff_email_corrections_enabled,
        remunerationWorkflows=principal.role == "trainer" or principal.manages("remuneration"),
        currentPayCycle=cycle_for(now.astimezone(ZoneInfo("Asia/Singapore")).date()),
        packagePolicy=PackagePolicy(),
        trainerOnboardingPolicy=(
            OwnerTrainerOnboardingPolicy()
            if principal.role == "owner"
            else TrainerOnboardingPolicy(
                trainerRates=TrainerDefaultRates() if principal.manages("trainerRates") else None
            )
        ),
    )
