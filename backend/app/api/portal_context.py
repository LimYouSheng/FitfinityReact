"""Fixed-size portal bootstrap policy; entity collections belong to scoped read endpoints."""

from datetime import UTC, datetime
from typing import Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Request

from app.api.dependencies import authorized_transaction
from app.api.portal_snapshot import consistent_read
from app.api.remuneration import cycle_for
from app.api.schemas import (
    ERROR_RESPONSES,
    OwnerTrainerOnboardingPolicy,
    PackagePolicy,
    PortalCapabilities,
    ServerClock,
    SessionInfo,
    TrainerOnboardingPolicy,
)
from app.models.admin_management import AdminApprovalRequirement
from app.models.people import Trainer

router = APIRouter(prefix="/api/portal", tags=["Portal reads"], responses=ERROR_RESPONSES)


class PortalContext(PortalCapabilities, ServerClock):
    schemaVersion: Literal[1] = 1
    identity: SessionInfo
    canAddClient: bool
    canManagePackages: bool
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
    approval = (
        session.get(AdminApprovalRequirement, (principal.user_id, "trainerDetails"))
        if principal.role == "admin"
        else None
    )
    return PortalContext(
        trainerEmailApproval=bool(approval and approval.required),
        trainerEmailVerification=bool(getattr(request.app.state, "trainer_email", None)),
        identity=identity,
        canAddClient=can_add,
        canManagePackages=principal.manages_operations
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
        remunerationWorkflows=principal.role in {"owner", "trainer"},
        currentPayCycle=cycle_for(now.astimezone(ZoneInfo("Asia/Singapore")).date()),
        packagePolicy=PackagePolicy(),
        trainerOnboardingPolicy=(
            OwnerTrainerOnboardingPolicy()
            if principal.role == "owner"
            else TrainerOnboardingPolicy()
        ),
    )
