"""One session-bound, role-scoped initial read. Clients cannot supply record IDs or routes."""

from datetime import timedelta

from fastapi import APIRouter, Request

from app.api import (
    device_alerts,
    email_changes,
    owner_profile,
    portal_admins,
    portal_catalogue,
    portal_content,
    portal_context,
    portal_directory,
    portal_inbox,
    portal_pay,
    portal_reads,
    portal_session_page,
    session_reads,
)
from app.api.dependencies import authorized_transaction
from app.api.portal_roster import DirectoryResponse
from app.api.portal_snapshot import consistent_read
from app.api.schemas import ERROR_RESPONSES, Contract
from app.auth.errors import AuthError

MAX_INITIAL_BYTES = 4 * 1024 * 1024
router = APIRouter(prefix="/api/portal", tags=["Portal reads"], responses=ERROR_RESPONSES)


class InitialRead(Contract):
    alerts: device_alerts.AlertPage
    context: portal_context.PortalContext
    profile: owner_profile.ProfileView | None
    email: email_changes.PendingEmail | None
    summary: portal_reads.HomeSummary
    weeks: list[portal_reads.ViewRead]
    sessions: portal_session_page.PreparedSessionPage
    clients: DirectoryResponse
    trainers: DirectoryResponse
    pay: portal_pay.PayOverview | None
    packages: portal_catalogue.CataloguePage | None
    exercises: portal_catalogue.CataloguePage | None
    exerciseDetails: list[portal_catalogue.LibraryExercise]
    contentDetails: list[portal_content.ContentState]
    admins: portal_admins.AdminPage | None
    inbox: portal_inbox.InboxPage | None
    approvals: portal_admins.ApprovalPage | None
    content: portal_content.ContentPage | None


@router.get("/initial", response_model=InitialRead, operation_id="readPortalInitial")
@consistent_read
def initial(request: Request):
    with authorized_transaction(
        request,
        include_identity=True,
        require_binding=True,
        consistent_read=True,
        alert_baseline=True,
    ) as (session, principal, identity):
        args = (session, principal, identity)
        context = portal_context.scoped_read_context(*args, request)
        owner = principal.role == "owner"
        manager = principal.manages_operations
        holder = principal.role in ("owner", "trainer")
        weeks = []
        for week, calendar in enumerate(
            session_reads.initial_weeks(session, principal, context.businessDate)
        ):
            start = context.businessDate + timedelta(days=week * 7)
            end = start + timedelta(days=6)
            weeks.append(
                portal_reads.project_view(
                    principal, identity, "calendar", calendar, None, None, start, end
                )
            )
        sessions = portal_session_page.scoped_read_page(*args, prepare=True)
        clients, trainers = portal_directory.initial_pages(*args, request)
        exercise_details, content_details = [], []
        summary = portal_reads.scoped_read_summary(*args)
        result = InitialRead(
            alerts=device_alerts.scoped_alerts(session, principal, request),
            context=context,
            exerciseDetails=exercise_details,
            contentDetails=content_details,
            profile=owner_profile.scoped_read(session, principal) if owner else None,
            email=email_changes.scoped_pending(session, principal)
            if holder or context.trainerEmailWrites
            else None,
            summary=summary,
            weeks=weeks,
            sessions=sessions,
            clients=clients,
            trainers=trainers,
            pay=portal_pay.scoped_read_overview(*args, cycle=context.currentPayCycle)
            if context.remunerationWorkflows and context.currentPayCycle
            else None,
            packages=portal_catalogue.scoped_catalogue(*args, "packages")
            if context.canAddClient or context.canManagePackages
            else None,
            exercises=portal_catalogue.scoped_catalogue(
                *args, "exercises", status="active", details=exercise_details
            )
            if context.exerciseLibraryWorkflows
            else None,
            admins=portal_admins.scoped_read_admins(*args) if owner else None,
            inbox=portal_inbox.scoped_read_inbox(*args, summary=summary)
            if context.personalMessages
            else None,
            approvals=portal_admins.scoped_read_approvals(*args) if manager else None,
            content=portal_content.scoped_read_content(*args, details=content_details)
            if manager and context.contentWorkflows
            else None,
        )
        # Roll back access records before returning a capacity signal for separate pages.
        if len(result.model_dump_json().encode()) > MAX_INITIAL_BYTES:
            raise AuthError("initial_capacity", "Use individual page reads for this account.", 413)
        return result
