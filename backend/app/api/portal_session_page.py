"""Bounded session pages retain the existing role scope and deterministic UI ordering."""

from datetime import UTC, date, datetime
from typing import Annotated, Literal
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Query, Request
from pydantic import Field
from sqlalchemy import case, false, select

from app.api.dependencies import authorized_transaction
from app.api.portal_reads import ViewRead, detail_scope, project_view
from app.api.portal_search import SEARCH_PATTERN, contains_search_text
from app.api.portal_snapshot import PAGE_SIZE, consistent_read, page_rows
from app.api.schemas import ERROR_RESPONSES, Contract, SessionInfo
from app.api.session_read_schemas import SessionCalendar
from app.api.session_reads import calendar_rows, project_calendar, project_details, trainer_label
from app.auth.errors import AuthError
from app.authorization import client_view_scope, package_session_scope, session_scope, unavailable
from app.models.people import Client, Trainer
from app.models.training import Acknowledgement, PackagePurchase, TrainingSession

router = APIRouter(prefix="/api/portal", tags=["Portal reads"], responses=ERROR_RESPONSES)


SessionStatusFilter = Literal["", "not_planned", "planned", "not_completed", "completed"]


class SessionPage(Contract):
    identity: SessionInfo
    client: UUID | None = Field(default=None, exclude_if=lambda value: value is None)
    page: Annotated[int, Field(ge=1)]
    pageCount: Annotated[int, Field(ge=1)]
    total: Annotated[int, Field(ge=0)]
    query: str
    period: Literal["upcoming", "history", "all"]
    status: SessionStatusFilter
    start: date | None
    end: date | None
    businessDate: date
    value: SessionCalendar
    lateNoShowIds: list[UUID] = Field(
        default_factory=list, max_length=PAGE_SIZE, exclude_if=lambda ids: not ids
    )


class PreparedSessionPage(SessionPage):
    details: list[ViewRead] | None = Field(default=None, exclude_if=lambda v: v is None)


def page_details(session, principal, identity, value, joined):
    if not value.sessions:
        return []

    def locked(model, ids):
        return {
            item.id: item
            for item in session.scalars(
                select(model).where(model.id.in_(ids)).order_by(model.id).with_for_update(read=True)
            )
        }

    # Same client -> purchase -> session hierarchy as session_record.
    clients = locked(Client, [c.id for c in value.clients])
    purchases = locked(PackagePurchase, [p.id for p in value.purchases])
    ids = [row.id for row in value.sessions]
    bookings = {
        b.id: b
        for b in session.scalars(
            select(TrainingSession)
            .where(TrainingSession.id.in_(ids), session_scope(principal))
            .order_by(TrainingSession.id)
            .with_for_update(read=True)
        )
    }
    if set(bookings) != set(ids):
        raise unavailable()
    trainers = {
        row[2].id: trainer_label(row[2], row.trainer_pending)
        for row in joined
        if row[2] is not None
    }
    visible = (
        set(clients)
        if principal.manages_operations
        else set(
            session.scalars(
                select(Client.id).where(Client.id.in_(clients.keys()), client_view_scope(principal))
            )
        )
    )
    records = [
        (
            bookings[row.id],
            clients[row.clientId],
            trainers[row.trainerId] if row.trainerId else None,
            purchases[row.purchaseId],
        )
        for row in value.sessions
    ]
    return [
        project_view(
            principal,
            identity,
            "session",
            item,
            detail_scope(session, principal, item, visible_clients=visible),
            item.session.id,
        )
        for item in project_details(
            session,
            principal,
            records,
            usage={
                purchase.id: (used, exhausted, pending)
                for _, _, _, purchase, used, exhausted, pending, _ in joined
            },
        )
    ]


def historical_session(today):
    return (TrainingSession.schedule_state != "open") & (
        (TrainingSession.status == "completed") | (TrainingSession.training_date < today)
    )


def latest_no_show(booking_id):
    """Read only the last attendance decision, so a corrected absence disappears."""
    return (
        select(Acknowledgement.method == "late_no_show")
        .where(Acknowledgement.session_id == booking_id)
        .order_by(Acknowledgement.sequence.desc())
        .limit(1)
        .scalar_subquery()
    )


@router.get("/sessions", response_model=PreparedSessionPage, operation_id="readPortalSessionPage")
@consistent_read
def read_page(
    request: Request,
    page: Annotated[int, Query(ge=1, le=100000)] = 1,
    query: Annotated[str, Query(max_length=100, pattern=SEARCH_PATTERN)] = "",
    period: Literal["upcoming", "history", "all"] = "upcoming",
    status: SessionStatusFilter = "",
    start: date | None = None,
    end: date | None = None,
    client: UUID | None = None,
    prepare: bool = False,
):
    if start and end and start > end:
        raise AuthError("INVALID_REQUEST", "Choose an ordered date range.", 422)
    with authorized_transaction(
        request, include_identity=True, require_binding=True, consistent_read=True
    ) as (
        session,
        principal,
        identity,
    ):
        return scoped_read_page(
            session, principal, identity, page, query, period, status, start, end, client, prepare
        )


def scoped_read_page(
    session,
    principal,
    identity,
    page=1,
    query="",
    period="upcoming",
    status="",
    start=None,
    end=None,
    client=None,
    prepare=False,
):
    today = datetime.now(UTC).astimezone(ZoneInfo("Asia/Singapore")).date()
    opened = TrainingSession.schedule_state == "open"
    historical = historical_session(today)
    statement = select(TrainingSession.id).where(session_scope(principal))
    if client is not None:
        if (
            session.scalar(
                select(Client.id).where(Client.id == client, client_view_scope(principal))
            )
            is None
        ):
            raise unavailable()
        statement = statement.where(TrainingSession.client_id == client)
        if principal.role == "trainer":
            statement = statement.where(
                (TrainingSession.trainer_id == principal.trainer_id)
                | package_session_scope(principal)
            )
    if period == "history":
        statement = statement.where(historical)
    elif period == "upcoming":
        statement = statement.where(~historical)
    unfinished = TrainingSession.status.in_(("scheduled", "planned"))
    if status == "not_completed":
        statement = statement.where(unfinished)
    elif status:
        statement = statement.where(
            TrainingSession.status == ("scheduled" if status == "not_planned" else status)
        )
    if start:
        statement = statement.where(opened | (TrainingSession.training_date >= start))
    if end:
        statement = statement.where(opened | (TrainingSession.training_date <= end))
    if query.strip():
        statement = (
            statement.join(Client, Client.id == TrainingSession.client_id)
            .outerjoin(Trainer, Trainer.id == TrainingSession.trainer_id)
            .where(
                contains_search_text(Client.name, query) | contains_search_text(Trainer.name, query)
            )
        )
    dates = (TrainingSession.training_date, TrainingSession.starts_at)
    ordered = statement.order_by(case((opened, 0), else_=1))
    if period == "all":
        # Group before pagination. Past unfinished sessions still need attention.
        ordered = ordered.order_by(
            case((unfinished, 0), else_=1),
            *(case((unfinished, column)).asc() for column in dates),
            *(column.desc() for column in dates),
        )
    else:
        ordered = ordered.order_by(
            *(column.asc() if period == "upcoming" else column.desc() for column in dates)
        )
    ordered = ordered.order_by(TrainingSession.id)
    missed = latest_no_show(TrainingSession.id) if client and period == "history" else false()
    ordered = ordered.add_columns(missed.label("missed"))
    rows, count, current_page, page_count = page_rows(
        session, ordered, page, PAGE_SIZE, count_source=statement
    )
    ids = [r[0] for r in rows]
    joined = (
        calendar_rows(session, principal, None, None, ids, PAGE_SIZE, prepare=prepare)
        if ids
        else []
    )
    value = project_calendar(principal, joined)
    return PreparedSessionPage(
        details=page_details(session, principal, identity, value, joined) if prepare else None,
        identity=identity,
        client=client,
        page=current_page,
        pageCount=page_count,
        total=count,
        query=query,
        period=period,
        status=status,
        start=start,
        end=end,
        businessDate=today,
        value=value,
        lateNoShowIds=[row.id for row in rows if row.missed],
    )
