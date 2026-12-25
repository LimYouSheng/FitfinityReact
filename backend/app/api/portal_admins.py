"""Owner-only bounded Admin pages hydrate profile and approval policy in sets."""

from collections import defaultdict
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Query, Request
from pydantic import Field
from sqlalchemy import func, select

from app.api.admin_management import AdminDetails, project
from app.api.admin_requests import AdminRequestView, private_query
from app.api.admin_requests import project as project_request
from app.api.dependencies import authorized_transaction
from app.api.portal_snapshot import PAGE_SIZE, consistent_read, page_rows, record_page
from app.api.schemas import ERROR_RESPONSES, Contract, SessionInfo
from app.api.validation import SEARCH_PATTERN
from app.auth.errors import AuthError
from app.authorization import unavailable
from app.models.admin_management import AdminApprovalRequirement
from app.models.admin_requests import AdminOperationRequest
from app.models.people import StaffUser
from app.models.staff import AdminProfile

router = APIRouter(prefix="/api/portal", tags=["Portal reads"], responses=ERROR_RESPONSES)


class AdminPage(Contract):
    identity: SessionInfo
    page: Annotated[int, Field(ge=1)]
    pageCount: Annotated[int, Field(ge=1)]
    total: Annotated[int, Field(ge=0)]
    query: str
    status: Literal["all", "active", "inactive"]
    gender: str
    items: list[AdminDetails]


@router.get("/admins", response_model=AdminPage, operation_id="readPortalAdminPage")
@consistent_read
def read_admins(
    request: Request,
    page: Annotated[int, Query(ge=1, le=100000)] = 1,
    locate: UUID | None = None,
    query: Annotated[str, Query(max_length=200, pattern=SEARCH_PATTERN)] = "",
    status: Literal["all", "active", "inactive"] = "all",
    gender: Annotated[str, Query(max_length=40, pattern=SEARCH_PATTERN)] = "",
):
    with authorized_transaction(
        request, include_identity=True, require_binding=True, consistent_read=True
    ) as (
        session,
        principal,
        identity,
    ):
        return scoped_read_admins(session, principal, identity, page, query, status, gender, locate)


def scoped_read_admins(
    session, principal, identity, page=1, query="", status="all", gender="", locate=None
):
    principal.owner()
    statement = (
        select(StaffUser, AdminProfile)
        .outerjoin(AdminProfile, AdminProfile.user_id == StaffUser.id)
        .where(StaffUser.role == "admin")
    )
    if query.strip():
        statement = statement.where(
            func.lower(StaffUser.name + " " + StaffUser.email).contains(
                query.strip().lower(), autoescape=True
            )
        )
    if status != "all":
        statement = statement.where(StaffUser.status == status)
    if gender:
        statement = statement.where(AdminProfile.gender == gender)
    ordering = [
        StaffUser.status != "active",
        func.lower(StaffUser.name),
        StaffUser.name,
        StaffUser.id,
    ]
    page = record_page(session, statement, StaffUser.id, ordering, locate, page)
    selected, total, current_page, page_count = page_rows(
        session, statement.order_by(*ordering), page, PAGE_SIZE
    )
    rows = [record[:2] for record in selected]
    if any(profile is None for _, profile in rows):
        raise unavailable()
    requirements = defaultdict(dict)
    for user_id, area, required in session.execute(
        select(
            AdminApprovalRequirement.user_id,
            AdminApprovalRequirement.area,
            AdminApprovalRequirement.required,
        ).where(AdminApprovalRequirement.user_id.in_([user.id for user, _ in rows]))
    ):
        requirements[user_id][area] = required
    return AdminPage(
        identity=identity,
        page=current_page,
        pageCount=page_count,
        total=total,
        query=query,
        status=status,
        gender=gender,
        items=[
            project(session, user, profile, requirements=requirements[user.id])
            for user, profile in rows
        ],
    )


class ApprovalPage(Contract):
    identity: SessionInfo
    page: Annotated[int, Field(ge=1)]
    pageCount: Annotated[int, Field(ge=1)]
    total: Annotated[int, Field(ge=0)]
    subject: UUID | None
    items: list[AdminRequestView]


@router.get("/approvals", response_model=ApprovalPage, operation_id="readPortalApprovalPage")
@consistent_read
def read_approvals(
    request: Request,
    page: Annotated[int, Query(ge=1, le=100000)] = 1,
    subject: UUID | None = None,
):
    """Page the actual Admin proposals; direct recovery observes identical actor scope."""
    with authorized_transaction(
        request, include_identity=True, require_binding=True, consistent_read=True
    ) as (session, principal, identity):
        return scoped_read_approvals(session, principal, identity, page, subject)


def scoped_read_approvals(session, principal, identity, page=1, subject=None):
    statement = private_query(principal)
    if subject is not None:
        statement = statement.where(AdminOperationRequest.id == subject)
    rows, total, current_page, page_count = page_rows(
        session,
        statement.order_by(AdminOperationRequest.created_at.desc(), AdminOperationRequest.id),
        page,
        PAGE_SIZE,
    )
    if subject is not None and not total:
        raise AuthError("not_found", "This approval request is unavailable.", 404)
    return ApprovalPage(
        identity=identity,
        page=current_page,
        pageCount=page_count,
        total=total,
        subject=subject,
        items=[project_request(row[0], principal) for row in rows],
    )
