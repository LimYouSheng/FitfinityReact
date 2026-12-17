"""One Singapore pay-cycle overview: aggregate globally, hydrate only the visible trainer page."""

from collections import defaultdict
from datetime import date, time
from math import ceil
from typing import Annotated

from fastapi import APIRouter, Query, Request
from pydantic import Field
from sqlalchemy import Integer, case, cast, extract, func, or_, select, true
from sqlalchemy.orm import load_only

from app.api import remuneration as pay
from app.api.dependencies import authorized_transaction
from app.api.portal_snapshot import PAGE_SIZE, consistent_read
from app.api.remuneration_schemas import PayCycle
from app.api.schemas import ERROR_RESPONSES, Contract, SessionInfo
from app.auth.errors import AuthError
from app.authorization import unavailable
from app.models.evidence import RemunerationApproval, RemunerationLine
from app.models.people import Client, Trainer
from app.models.training import Acknowledgement, PackagePurchase, TrainingSession

router = APIRouter(prefix="/api/portal", tags=["Portal reads"], responses=ERROR_RESPONSES)
MAX_SAFE = 9007199254740991


class PaySummary(Contract):
    trainerId: str
    trainerName: str
    sessions: int
    totalSessions: int
    minutes: int
    amountCents: int
    reviewCount: int
    status: str
    changed: bool


class PayTotals(Contract):
    sessions: int
    minutes: int
    amountCents: int
    anyReview: bool


class PayOverview(Contract):
    identity: SessionInfo
    businessDate: date
    cycle: PayCycle
    isCurrent: bool
    totals: PayTotals
    totalTrainers: int
    page: Annotated[int, Field(ge=1)]
    pageCount: Annotated[int, Field(ge=1)]
    trainers: list[PaySummary]


def current_rows(principal, period):
    latest = (
        select(Acknowledgement.session_id, func.max(Acknowledgement.sequence).label("sequence"))
        .join(TrainingSession, TrainingSession.id == Acknowledgement.session_id)
        .where(
            TrainingSession.training_date.between(period.start, period.end),
            True
            if principal.manages("remuneration")
            else TrainingSession.trainer_id == principal.trainer_id,
        )
        .group_by(Acknowledgement.session_id)
        .subquery()
    )
    return (
        select(TrainingSession, Acknowledgement)
        .join(Client, Client.id == TrainingSession.client_id)
        .join(PackagePurchase, PackagePurchase.id == TrainingSession.purchase_id)
        .join(Trainer, Trainer.id == TrainingSession.trainer_id)
        .outerjoin(latest, latest.c.session_id == TrainingSession.id)
        .outerjoin(
            Acknowledgement,
            (Acknowledgement.session_id == TrainingSession.id)
            & (Acknowledgement.sequence == latest.c.sequence),
        )
        .where(
            TrainingSession.training_date.between(period.start, period.end),
            TrainingSession.status != "cancelled",
            or_(
                TrainingSession.status == "completed",
                (Client.status == "active") & (PackagePurchase.status == "active"),
            ),
            True if principal.manages("remuneration") else Trainer.id == principal.trainer_id,
        )
    )


def aggregate_columns(business_date):
    """Share canonical flat-rate and acknowledgement aggregation across bounded pay views."""
    billable = (TrainingSession.status == "completed") & (
        TrainingSession.training_date <= business_date
    )
    peak = (
        extract("dow", TrainingSession.training_date).in_([0, 6])
        | ((TrainingSession.starts_at >= time(6, 30)) & (TrainingSession.starts_at < time(8, 30)))
        | ((TrainingSession.starts_at >= time(18)) & (TrainingSession.starts_at < time(20, 30)))
    )
    minutes = cast(
        extract("hour", TrainingSession.ends_at) * 60
        + extract("minute", TrainingSession.ends_at)
        - extract("hour", TrainingSession.starts_at) * 60
        - extract("minute", TrainingSession.starts_at),
        Integer,
    )
    issues = (
        (TrainingSession.status != "completed")
        | (TrainingSession.training_date > business_date)
        | Acknowledgement.id.is_(None)
    )
    return (
        func.count().label("total"),
        func.count().filter(billable).label("sessions"),
        func.sum(
            case(
                (
                    billable
                    & Acknowledgement.id.is_not(None)
                    & (Acknowledgement.method != "late_no_show"),
                    minutes,
                ),
                else_=0,
            )
        ).label("minutes"),
        func.sum(
            case(
                (
                    billable,
                    case((peak, Trainer.peak_rate_cents), else_=Trainer.off_peak_rate_cents),
                ),
                else_=0,
            )
        ).label("amount"),
        func.count().filter(issues).label("reviews"),
    )


def overview(session, principal, key, page, business_date, *, complete=False):
    page_size = 2000 if complete else PAGE_SIZE
    pay.allowed(principal)
    period = pay.cycle(key)
    if key > pay.cycle_for(business_date):
        raise unavailable()
    if key != pay.cycle_for(business_date):
        bookings = select(TrainingSession.id).where(
            TrainingSession.training_date.between(period.start, period.end),
            TrainingSession.status != "cancelled",
            True
            if principal.manages("remuneration")
            else TrainingSession.trainer_id == principal.trainer_id,
        )
        approvals = select(RemunerationApproval.id).where(
            RemunerationApproval.cycle_key == key,
            True
            if principal.manages("remuneration")
            else RemunerationApproval.trainer_id == principal.trainer_id,
        )
        if not session.scalar(select(bookings.exists() | approvals.exists())):
            raise unavailable()
    closed = business_date > period.end
    current = (
        current_rows(principal, period)
        .with_only_columns(
            TrainingSession.trainer_id.label("trainer_id"), *aggregate_columns(business_date)
        )
        .group_by(TrainingSession.trainer_id)
        .subquery()
    )
    lines = (
        select(RemunerationLine.approval_id, func.count().label("total"))
        .join(RemunerationApproval, RemunerationApproval.id == RemunerationLine.approval_id)
        .where(
            RemunerationApproval.cycle_key == key,
            True
            if principal.manages("remuneration")
            else RemunerationApproval.trainer_id == principal.trainer_id,
        )
        .group_by(RemunerationLine.approval_id)
        .subquery()
    )
    approved = RemunerationApproval.id.is_not(None)
    base = (
        select(
            Trainer.id.label("id"),
            Trainer.name.label("ordering_name"),
            func.coalesce(RemunerationApproval.trainer_name, Trainer.name).label("name"),
            RemunerationApproval.id.label("approval"),
            func.coalesce(current.c.total, 0).label("current_total"),
            func.coalesce(current.c.amount, 0).label("current_amount"),
            func.coalesce(lines.c.total, 0).label("line_total"),
            func.coalesce(RemunerationApproval.session_count, current.c.sessions, 0).label(
                "sessions"
            ),
            case(
                (approved, func.coalesce(lines.c.total, 0)), else_=func.coalesce(current.c.total, 0)
            ).label("total"),
            func.coalesce(RemunerationApproval.total_minutes, current.c.minutes, 0).label(
                "minutes"
            ),
            func.coalesce(RemunerationApproval.amount_cents, current.c.amount, 0).label("amount"),
            case((approved, 0), else_=func.coalesce(current.c.reviews, 0)).label("reviews"),
        )
        .outerjoin(current, current.c.trainer_id == Trainer.id)
        .outerjoin(
            RemunerationApproval,
            (RemunerationApproval.trainer_id == Trainer.id)
            & (RemunerationApproval.cycle_key == key),
        )
        .outerjoin(lines, lines.c.approval_id == RemunerationApproval.id)
        .where(True if principal.manages("remuneration") else Trainer.id == principal.trainer_id)
        .where(
            (Trainer.status == "active")
            | (func.coalesce(current.c.total, 0) > 0)
            | (func.coalesce(lines.c.total, 0) > 0)
        )
        .cte("pay_rows")
    )
    # The totals and bounded page share one materialized set of scoped pay rows.
    totals = (
        select(
            func.count().label("row_count"),
            func.coalesce(func.sum(base.c.sessions), 0).label("overall_sessions"),
            func.coalesce(func.sum(base.c.minutes), 0).label("overall_minutes"),
            func.coalesce(func.sum(base.c.amount), 0).label("overall_amount"),
            func.coalesce(func.max(base.c.reviews), 0).label("overall_reviews"),
            func.coalesce(func.max(base.c.current_total), 0).label("max_current"),
            func.coalesce(func.max(base.c.current_amount), 0).label("max_current_amount"),
            func.coalesce(func.max(base.c.line_total), 0).label("max_lines"),
        )
        .select_from(base)
        .cte("pay_totals")
    )
    last_offset = ((totals.c.row_count - 1) // page_size) * page_size
    offset = select(
        func.greatest(0, func.least((page - 1) * page_size, last_offset))
    ).scalar_subquery()
    selected = (
        select(base)
        .order_by(base.c.ordering_name, base.c.id)
        .offset(offset)
        .limit(page_size)
        .subquery()
    )
    result = (
        session.execute(
            select(totals, selected)
            .select_from(totals.outerjoin(selected, true()))
            .order_by(selected.c.ordering_name, selected.c.id)
        )
        .mappings()
        .all()
    )
    aggregate = result[0]
    if (
        (complete and aggregate.row_count > page_size)
        or aggregate.max_current > 2000
        or aggregate.max_lines > 2000
        or aggregate.overall_amount > MAX_SAFE
        or aggregate.max_current_amount > MAX_SAFE
    ):
        raise AuthError("pay_capacity", "Remuneration could not be loaded completely.", 503)
    page_count = max(1, ceil(aggregate.row_count / page_size))
    page = min(page, page_count)
    rows = [row for row in result if row["id"] is not None]
    approved_ids = [row["id"] for row in rows if row["approval"]]
    current_sources, frozen_sources = defaultdict(dict), defaultdict(dict)
    if approved_ids:
        for booking, ack in session.execute(
            current_rows(principal, period)
            .where(TrainingSession.trainer_id.in_(approved_ids))
            .options(
                load_only(
                    TrainingSession.id,
                    TrainingSession.client_id,
                    TrainingSession.purchase_id,
                    TrainingSession.trainer_id,
                    TrainingSession.training_date,
                    TrainingSession.starts_at,
                    TrainingSession.ends_at,
                    TrainingSession.status,
                    raiseload=True,
                ),
                load_only(Acknowledgement.id, raiseload=True),
            )
        ).yield_per(100):
            current_sources[booking.trainer_id][booking.id] = pay.source(booking, ack)
        for line in session.execute(
            select(
                RemunerationLine.trainer_id,
                RemunerationLine.session_id,
                RemunerationLine.source_sha256,
            ).where(
                RemunerationLine.approval_id.in_(
                    [row["approval"] for row in rows if row["approval"]]
                )
            )
        ).yield_per(100):
            frozen_sources[line.trainer_id][line.session_id] = line.source_sha256
    trainers = [
        PaySummary(
            trainerId=str(row["id"]),
            trainerName=row["name"],
            sessions=row["sessions"],
            totalSessions=row["total"],
            minutes=row["minutes"],
            amountCents=row["amount"],
            reviewCount=row["reviews"],
            status="Approved"
            if row["approval"]
            else "In progress"
            if not closed
            else "No sessions"
            if not row["total"]
            else "Pending review"
            if row["reviews"]
            else "Pending approval",
            changed=bool(
                row["approval"] and current_sources[row["id"]] != frozen_sources[row["id"]]
            ),
        )
        for row in rows
    ]
    return dict(
        cycle=period,
        isCurrent=key == pay.cycle_for(business_date),
        totals=PayTotals(
            sessions=aggregate.overall_sessions,
            minutes=aggregate.overall_minutes,
            amountCents=aggregate.overall_amount,
            anyReview=aggregate.overall_reviews > 0,
        ),
        totalTrainers=aggregate.row_count,
        page=page,
        pageCount=page_count,
        trainers=trainers,
    )


@router.get("/remuneration", response_model=PayOverview, operation_id="readPortalPayOverview")
@consistent_read
def read_overview(
    request: Request,
    cycle: str | None = None,
    page: Annotated[int, Query(ge=1, le=100000)] = 1,
    complete: bool = False,
):
    with authorized_transaction(
        request, include_identity=True, require_binding=True, consistent_read=True
    ) as (session, principal, identity):
        return scoped_read_overview(session, principal, identity, cycle, page, complete=complete)


def scoped_read_overview(session, principal, identity, cycle=None, page=1, *, complete=False):
    pay.allowed(principal)
    business_date = pay.today(session)
    return PayOverview(
        identity=identity,
        businessDate=business_date,
        **overview(
            session,
            principal,
            cycle or pay.cycle_for(business_date),
            page,
            business_date,
            complete=complete,
        ),
    )
