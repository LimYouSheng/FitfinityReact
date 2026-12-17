"""Page historical pay cycles without constructing every trainer's line report."""

from datetime import date
from math import ceil
from types import SimpleNamespace
from typing import Annotated, Literal

from fastapi import APIRouter, Query, Request
from pydantic import Field
from sqlalchemy import case, extract, func, literal, select, text, union

from app.api import remuneration as pay
from app.api.dependencies import authorized_transaction
from app.api.portal_pay import MAX_SAFE, PayTotals, aggregate_columns, current_rows
from app.api.portal_snapshot import PAGE_SIZE, consistent_read
from app.api.remuneration_schemas import PayCycle
from app.api.schemas import ERROR_RESPONSES, Contract, SessionInfo
from app.auth.errors import AuthError
from app.models.evidence import RemunerationApproval, RemunerationLine
from app.models.training import TrainingSession

router = APIRouter(prefix="/api/portal", tags=["Portal reads"], responses=ERROR_RESPONSES)


class CycleSummary(Contract):
    key: str
    cycle: PayCycle
    isCurrent: bool
    totals: PayTotals


class CyclePage(Contract):
    identity: SessionInfo
    businessDate: date
    total: int
    page: Annotated[int, Field(ge=1)]
    pageCount: Annotated[int, Field(ge=1)]
    years: list[str]
    items: list[CycleSummary]


def booking_cycle():
    return func.to_char(
        TrainingSession.training_date
        + case(
            (extract("day", TrainingSession.training_date) > 15, text("interval '1 month'")),
            else_=text("interval '0 months'"),
        ),
        "YYYY-MM",
    )


def cycle_page(session, principal, page, business_date, *, year=None, month=None, status=None):
    """Aggregate one page in SQL, preserving approval totals and per-trainer capacity."""
    current_key = pay.cycle_for(business_date)
    key_expression = booking_cycle()
    own_bookings = (
        True
        if principal.manages("remuneration")
        else TrainingSession.trainer_id == principal.trainer_id
    )
    own_approvals = (
        True
        if principal.manages("remuneration")
        else RemunerationApproval.trainer_id == principal.trainer_id
    )
    keys = union(
        select(literal(current_key).label("key")),
        select(key_expression.label("key")).where(
            own_bookings,
            TrainingSession.status != "cancelled",
            TrainingSession.training_date.is_not(None),
            key_expression <= current_key,
        ),
        select(RemunerationApproval.cycle_key.label("key")).where(
            own_approvals,
            RemunerationApproval.cycle_key <= current_key,
        ),
    ).subquery()
    # Derive options from the same scoped history, independent of the selected page.
    year_key = func.substr(keys.c.key, 1, 4)
    years = list(session.scalars(select(year_key).distinct().order_by(year_key.desc())))
    filtered = select(keys.c.key)
    if year:
        filtered = filtered.where(year_key == year)
    if month:
        filtered = filtered.where(func.substr(keys.c.key, 6, 2) == month)
    if status == "current":
        filtered = filtered.where(keys.c.key == current_key)
    elif status == "closed":
        filtered = filtered.where(keys.c.key < current_key)
    total = session.scalar(select(func.count()).select_from(filtered.subquery()))
    if not total:
        return dict(total=0, page=1, pageCount=1, years=years, items=[])
    page_count = max(1, ceil(total / PAGE_SIZE))
    page = min(page, page_count)
    selected = list(
        session.scalars(
            filtered.order_by(keys.c.key.desc()).offset((page - 1) * PAGE_SIZE).limit(PAGE_SIZE)
        )
    )
    period = SimpleNamespace(start=pay.cycle(min(selected)).start, end=pay.cycle(max(selected)).end)
    draft = (
        current_rows(principal, period)
        .where(key_expression.in_(selected))
        .with_only_columns(
            key_expression.label("key"),
            TrainingSession.trainer_id.label("trainer_id"),
            *aggregate_columns(business_date),
        )
        .group_by(key_expression, TrainingSession.trainer_id)
        .subquery()
    )
    line_counts = (
        select(RemunerationLine.approval_id, func.count().label("total"))
        .join(RemunerationApproval, RemunerationApproval.id == RemunerationLine.approval_id)
        .where(own_approvals, RemunerationApproval.cycle_key.in_(selected))
        .group_by(RemunerationLine.approval_id)
        .subquery()
    )
    approved = (
        select(
            RemunerationApproval.cycle_key.label("key"),
            RemunerationApproval.trainer_id,
            RemunerationApproval.session_count.label("sessions"),
            RemunerationApproval.total_minutes.label("minutes"),
            RemunerationApproval.amount_cents.label("amount"),
            func.coalesce(line_counts.c.total, 0).label("total"),
        )
        .outerjoin(line_counts, line_counts.c.approval_id == RemunerationApproval.id)
        .where(own_approvals, RemunerationApproval.cycle_key.in_(selected))
        .subquery()
    )
    joined = draft.join(
        approved,
        (draft.c.key == approved.c.key) & (draft.c.trainer_id == approved.c.trainer_id),
        full=True,
    )
    cycle_key = func.coalesce(approved.c.key, draft.c.key)
    rows = session.execute(
        select(
            cycle_key.label("key"),
            func.sum(func.coalesce(approved.c.sessions, draft.c.sessions, 0)).label("sessions"),
            func.sum(func.coalesce(approved.c.minutes, draft.c.minutes, 0)).label("minutes"),
            func.sum(func.coalesce(approved.c.amount, draft.c.amount, 0)).label("amount"),
            func.max(case((approved.c.key.is_not(None), 0), else_=draft.c.reviews)).label(
                "reviews"
            ),
            func.max(func.coalesce(draft.c.total, 0)).label("max_current"),
            func.max(func.coalesce(draft.c.amount, 0)).label("max_current_amount"),
            func.max(func.coalesce(approved.c.total, 0)).label("max_lines"),
        )
        .select_from(joined)
        .group_by(cycle_key)
    ).all()
    totals = {}
    for row in rows:
        if (
            row.max_current > 2000
            or row.max_lines > 2000
            or row.amount > MAX_SAFE
            or row.max_current_amount > MAX_SAFE
        ):
            raise AuthError("pay_capacity", "Remuneration could not be loaded completely.", 503)
        totals[row.key] = PayTotals(
            sessions=row.sessions,
            minutes=row.minutes,
            amountCents=row.amount,
            anyReview=bool(row.reviews),
        )
    empty = PayTotals(sessions=0, minutes=0, amountCents=0, anyReview=False)
    return dict(
        total=total,
        years=years,
        page=page,
        pageCount=page_count,
        items=[
            CycleSummary(
                key=key,
                cycle=pay.cycle(key),
                isCurrent=key == current_key,
                totals=totals.get(key, empty),
            )
            for key in selected
        ],
    )


@router.get("/remuneration-cycles", response_model=CyclePage, operation_id="readPortalPayCycles")
@consistent_read
def read_cycles(
    request: Request,
    page: Annotated[int, Query(ge=1, le=100000)] = 1,
    year: Annotated[str | None, Query(pattern=r"^[0-9]{4}$")] = None,
    month: Annotated[str | None, Query(pattern=r"^(0[1-9]|1[0-2])$")] = None,
    status: Literal["current", "closed"] | None = None,
):
    with authorized_transaction(
        request, include_identity=True, require_binding=True, consistent_read=True
    ) as (session, principal, identity):
        pay.allowed(principal)
        business_date = pay.today(session)
        return CyclePage(
            identity=identity,
            businessDate=business_date,
            **cycle_page(
                session, principal, page, business_date, year=year, month=month, status=status
            ),
        )
