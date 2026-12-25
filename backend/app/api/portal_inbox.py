"""Scoped message pages apply personal receipt order and filters before hydration."""

from datetime import date, datetime, time
from typing import Annotated, Literal
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Query, Request
from pydantic import Field
from sqlalchemy import case, func, select
from sqlalchemy.orm import aliased

from app.api import messages
from app.api.dependencies import authorized_transaction
from app.api.message_schemas import PersonalMessage
from app.api.portal_message_context import MessageContext, context
from app.api.portal_snapshot import PAGE_SIZE, consistent_read, page_rows
from app.api.schemas import ERROR_RESPONSES, Contract, SessionInfo
from app.api.validation import SEARCH_PATTERN
from app.auth.errors import AuthError
from app.models.communications import Message, MessageReceipt

router = APIRouter(prefix="/api/portal", tags=["Portal reads"], responses=ERROR_RESPONSES)
Category = Literal["all", "renewals", "approvals", "sessions", "people", "remuneration", "updates"]


def category_expression():
    """Category priority mirrors the shared notice taxonomy, never title text."""
    return case(
        (Message.kind == "renewal", "renewals"),
        (
            Message.remuneration_id.is_not(None) | Message.kind.startswith("remuneration"),
            "remuneration",
        ),
        (
            Message.request_id.is_not(None)
            | Message.kind.endswith("_request", autoescape=True)
            | Message.kind.in_(["request_decision", "admin_operation_decision"]),
            "approvals",
        ),
        (
            Message.session_id.is_not(None)
            | Message.kind.startswith("session_", autoescape=True)
            | Message.kind.in_(["session", "schedule_update"]),
            "sessions",
        ),
        (
            Message.kind.startswith("client_", autoescape=True)
            | Message.kind.startswith("trainer_", autoescape=True)
            | Message.kind.in_(["assignment", "availability_update"]),
            "people",
        ),
        else_="updates",
    )


class InboxPage(Contract):
    identity: SessionInfo
    observedAt: datetime
    subject: UUID | None
    page: Annotated[int, Field(ge=1)]
    pageCount: Annotated[int, Field(ge=1)]
    total: Annotated[int, Field(ge=0)]
    unread: Annotated[int, Field(ge=0)]
    category: Category
    query: str
    start: date | None
    end: date | None
    items: list[PersonalMessage]
    context: MessageContext | None


@router.get("/inbox", response_model=InboxPage, operation_id="readPortalInbox")
@consistent_read
def read_inbox(
    request: Request,
    page: Annotated[int, Query(ge=1, le=100000)] = 1,
    subject: UUID | None = None,
    category: Category = "all",
    query: Annotated[str, Query(max_length=100, pattern=SEARCH_PATTERN)] = "",
    start: date | None = None,
    end: date | None = None,
    read: bool | None = None,
    pinned: Annotated[str, Query(max_length=4096)] = "",
):
    if (start and end and start > end) or (
        subject
        and (page != 1 or category != "all" or query or start or end or read is not None or pinned)
    ):
        raise AuthError("INVALID_REQUEST", "Choose one message or valid inbox filters.", 422)
    with authorized_transaction(
        request, include_identity=True, require_binding=True, consistent_read=True
    ) as (
        session,
        principal,
        identity,
    ):
        return scoped_read_inbox(
            session,
            principal,
            identity,
            page,
            subject,
            category,
            query,
            start,
            end,
            read=read,
            pinned=pinned,
        )


def booking_search_text(principal):
    """Match the rendered booking headline and action before paging personal receipts."""
    first = func.split_part(Message.body, "\n", 1)
    previous = func.split_part(first, " → ", 1)
    following = func.split_part(first, " → ", 2)
    # Use the same persisted slot fragments as the recipient's booking copy.
    before_date, after_date = func.left(previous, 10), func.left(following, 10)
    before_start, after_start = func.substr(previous, 14, 5), func.substr(following, 14, 5)
    before_end, after_end = func.substr(previous, 20, 5), func.substr(following, 20, 5)
    same_start = (before_date == after_date) & (before_start == after_start)
    verb = case(
        (previous == "Open", "scheduled"),
        (following == "Open", "postponed"),
        (following == "", "updated"),
        (same_start, "changed the end of"),
        else_="moved",
    )
    timing = case(
        (previous == "Open", func.concat(" for ", after_date, " at ", after_start, ".")),
        (following == "Open", " without setting a new date."),
        (following == "", "."),
        (
            before_date != after_date,
            func.concat(
                " from ",
                before_date,
                " at ",
                before_start,
                " to ",
                after_date,
                " at ",
                after_start,
                ".",
            ),
        ),
        (
            same_start,
            func.concat(" on ", after_date, " from ", before_end, " to ", after_end, "."),
        ),
        else_=func.concat(" from ", before_start, " to ", after_start, " on ", after_date, "."),
    )
    heading = case((previous == "Open", "Session scheduled"), else_="Session updated")
    actor = case((Message.actor_id == principal.user_id, "You"), else_=Message.actor_name)
    client = func.substr(Message.title, len("Session details saved: ") + 1)
    postponed_prefix = "Session postponed · "
    return case(
        (
            (Message.kind == "session_update")
            & Message.title.startswith(postponed_prefix)
            & (following == "Open"),
            func.concat(
                actor,
                " postponed ",
                func.substr(Message.title, len(postponed_prefix) + 1),
                "’s session without setting a new date.",
            ),
        ),
        (
            (Message.kind == "session_update")
            & Message.title.startswith("Session details saved: "),
            func.concat(heading, " ", actor, " ", verb, " ", client, "’s session", timing),
        ),
        else_="",
    )


def scoped_read_inbox(
    session,
    principal,
    identity,
    page=1,
    subject=None,
    category="all",
    query="",
    start=None,
    end=None,
    *,
    summary=None,
    read=None,
    pinned="",
):
    own_receipt = aliased(MessageReceipt)
    statement = (
        select(Message, own_receipt)
        .outerjoin(
            own_receipt,
            (own_receipt.message_id == Message.id) & (own_receipt.user_id == principal.user_id),
        )
        .where(messages.scope(principal))
    )
    if summary is not None:
        observed, unread = summary.observedAt, summary.unread
    else:
        observed, unread = session.execute(
            select(func.transaction_timestamp(), func.count()).select_from(
                statement.where(own_receipt.read_at.is_(None)).subquery()
            )
        ).one()
    if read is not None:
        statement = statement.where(
            own_receipt.read_at.is_not(None) if read else own_receipt.read_at.is_(None)
        )
    try:
        pins = [UUID(value) for value in pinned.split(",") if value]
    except ValueError as error:
        raise AuthError("INVALID_REQUEST", "Invalid message flag.", 422) from error
    if subject:
        statement = statement.where(Message.id == subject)
    if category != "all":
        statement = statement.where(category_expression() == category)
        if category == "renewals":
            statement = statement.where(messages.active_renewal_scope())
    if query.strip():
        statement = statement.where(
            func.lower(
                Message.title + " " + Message.body + " " + booking_search_text(principal)
            ).contains(query.strip().lower(), autoescape=True)
        )
    zone = ZoneInfo("Asia/Singapore")
    if start:
        statement = statement.where(Message.created_at >= datetime.combine(start, time.min, zone))
    if end:
        statement = statement.where(Message.created_at <= datetime.combine(end, time.max, zone))
    rows, total, current_page, page_count = page_rows(
        session,
        statement.order_by(
            *([Message.id.in_(pins).desc()] if pins else []),
            Message.created_at.desc(),
            Message.id,
        ),
        page,
        PAGE_SIZE,
    )
    if subject and total != 1:
        raise AuthError("not_found", "This message is unavailable for your account.", 404)
    items = messages.project_inbox(
        session,
        principal,
        [row[0] for row in rows],
        {row[0].id: row[1] for row in rows if row[1] is not None},
    )
    return InboxPage(
        observedAt=observed,
        identity=identity,
        subject=subject,
        page=current_page,
        pageCount=page_count,
        total=total,
        unread=unread,
        category=category,
        query=query,
        start=start,
        end=end,
        items=items,
        context=context(session, principal, items[0]) if subject else None,
    )
