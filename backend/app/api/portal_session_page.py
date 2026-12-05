"""Bounded session pages retain the existing role scope and deterministic UI ordering."""

from datetime import UTC, date, datetime
from math import ceil
from typing import Annotated, Literal
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Query, Request
from pydantic import Field
from sqlalchemy import case, func, select

from app.api.dependencies import authorized_transaction
from app.api.portal_snapshot import consistent_read
from app.api.schemas import ERROR_RESPONSES, Contract, SessionInfo
from app.api.session_read_schemas import SessionCalendar
from app.api.session_reads import calendar
from app.auth.errors import AuthError
from app.authorization import client_profile_scope, session_scope, unavailable
from app.models.people import Client, Trainer
from app.models.training import TrainingSession

router = APIRouter(prefix="/api/portal", tags=["Portal reads"], responses=ERROR_RESPONSES)
PAGE_SIZE = 10


class SessionPage(Contract):
    identity: SessionInfo
    client: UUID | None = Field(default=None, exclude_if=lambda value: value is None)
    page: Annotated[int, Field(ge=1)]
    pageCount: Annotated[int, Field(ge=1)]
    total: Annotated[int, Field(ge=0)]
    query: str
    period: Literal["upcoming", "history", "all"]
    status: Literal["", "not_planned", "planned", "completed"]
    start: date | None
    end: date | None
    businessDate: date
    value: SessionCalendar


@router.get("/sessions", response_model=SessionPage, operation_id="readPortalSessionPage")
@consistent_read
def read_page(
    request: Request,
    page: Annotated[int, Query(ge=1, le=100000)] = 1,
    query: Annotated[str, Query(max_length=100)] = "",
    period: Literal["upcoming", "history", "all"] = "upcoming",
    status: Literal["", "not_planned", "planned", "completed"] = "",
    start: date | None = None,
    end: date | None = None,
    client: UUID | None = None,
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
        today = datetime.now(UTC).astimezone(ZoneInfo("Asia/Singapore")).date()
        opened = TrainingSession.schedule_state == "open"
        historical = (~opened) & (
            (TrainingSession.status == "completed") | (TrainingSession.training_date < today)
        )
        statement = select(TrainingSession.id).where(session_scope(principal))
        if client is not None:
            if (
                session.scalar(
                    select(Client.id).where(Client.id == client, client_profile_scope(principal))
                )
                is None
            ):
                raise unavailable()
            statement = statement.where(TrainingSession.client_id == client)
            if principal.role == "trainer":
                statement = statement.where(TrainingSession.trainer_id == principal.trainer_id)
        if period == "history":
            statement = statement.where(historical)
        elif period == "upcoming":
            statement = statement.where(~historical)
        if status:
            statement = statement.where(
                TrainingSession.status == ("scheduled" if status == "not_planned" else status)
            )
        if start:
            statement = statement.where(opened | (TrainingSession.training_date >= start))
        if end:
            statement = statement.where(opened | (TrainingSession.training_date <= end))
        if query.strip():
            search = query.strip().lower()
            statement = (
                statement.join(Client, Client.id == TrainingSession.client_id)
                .join(Trainer, Trainer.id == TrainingSession.trainer_id)
                .where(
                    func.lower(Client.name).contains(search, autoescape=True)
                    | func.lower(Trainer.name).contains(search, autoescape=True)
                )
            )
        count = session.scalar(select(func.count()).select_from(statement.subquery()))
        page_count = max(1, ceil(count / PAGE_SIZE))
        current_page = min(page, page_count)
        dates = (TrainingSession.training_date, TrainingSession.starts_at)
        ordered = statement.order_by(
            case((opened, 0), else_=1),
            *(column.asc() if period == "upcoming" else column.desc() for column in dates),
            TrainingSession.id,
        )
        ids = list(session.scalars(ordered.offset((current_page - 1) * PAGE_SIZE).limit(PAGE_SIZE)))
        return SessionPage(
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
            value=calendar(session, principal, ids=ids),
        )
