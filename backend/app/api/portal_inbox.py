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
from app.api.portal_search import SEARCH_PATTERN, contains_search_text
from app.api.portal_snapshot import PAGE_SIZE, consistent_read, page_rows
from app.api.schemas import ERROR_RESPONSES, Contract, SessionInfo
from app.auth.errors import AuthError
from app.email_notices import KIND as EMAIL_NOTICE
from app.models.communications import Message, MessageReceipt
from app.models.email_changes import StaffEmailChange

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


def transfer_search_text(principal, actor, slot, stored):
    """Search the same title, body, heading and sentence as the recipient's copy."""
    client = func.substr(Message.title, len(messages.SESSION_REASSIGNED + " · ") + 1)
    stem = func.concat(actor, " reassigned ", client, "’s session to ")
    incoming = func.split_part(func.split_part(Message.body, "\n", 2), " → ", 2)
    move = func.split_part(Message.body, "\n", 3)
    change = case(
        (move.startswith("Open → "), " and scheduled it"),
        (move.endswith(" → Open"), " and cleared its date and time"),
        (move.contains(" → "), " and rescheduled it"),
        else_="",
    )
    sentence = func.concat(stem, incoming, change, ".")
    full = func.concat(stored, " ", messages.SESSION_REASSIGNED, " ", sentence)
    if principal.role != "trainer":
        return full
    title = func.concat(messages.SESSION_ASSIGNED, " · ", client)
    body = func.concat(slot, "\n", Message.actor_name, messages.ASSIGNED_TO_YOU)
    assigned = func.concat(title, " ", body, " ", messages.SESSION_ASSIGNED, " ", stem, "you.")
    return case((Message.trainer_id == principal.trainer_id, assigned), else_=full)


def booking_search_text(principal, actor):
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
    client = func.substr(Message.title, len("Session details saved: ") + 1)
    postponed_prefix = "Session postponed · "
    rendered = case(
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
    transfer = (Message.kind == "session_transfer") & Message.title.startswith(
        messages.SESSION_REASSIGNED + " · "
    )
    stored = func.concat(Message.title, " ", Message.body)
    return case(
        (transfer, transfer_search_text(principal, actor, first, stored)),
        else_=func.concat(stored, " ", rendered),
    )


def email_search_text(principal):
    """Use the same private reservation and cancellation precedence as notice_states."""
    closed = {kind: " ".join(copy) for kind, copy in messages.CLOSED_EMAIL_NOTICES.items()}
    replaced = closed["trainer_email_superseded"]
    current = (
        select(
            case(
                (StaffEmailChange.cancelled_by.is_not(None), closed["trainer_email_cancelled"]),
                (StaffEmailChange.state == "completed", closed["trainer_email_completed"]),
                (StaffEmailChange.state == "superseded", replaced),
                else_=func.concat(Message.title, " ", Message.body),
            )
        )
        .where(StaffEmailChange.id == Message.id, StaffEmailChange.user_id == principal.user_id)
        .correlate(Message)
        .scalar_subquery()
    )
    return func.coalesce(current, replaced)


def inbox_search_text(principal):
    """Match the recipient's headings before counting pages, omitting replaced fields."""
    stored = func.concat(Message.title, " ", Message.body)
    actor = case((Message.actor_id == principal.user_id, "You"), else_=Message.actor_name)
    # Use the recorded handoff, never the client's current assignment. The departing
    # Trainer's private copy takes precedence over this wording below.
    prefix = "Trainer reassigned · "
    recipient = (
        "you"
        if principal.role == "trainer"
        else func.split_part(func.split_part(Message.body, "\n", 1), " → ", 2)
    )
    common = case(
        (
            (Message.kind == "assignment")
            & Message.title.regexp_match(r"^\d+ sessions? reassigned to you$"),
            func.concat(
                stored,
                " Sessions reassigned ",
                actor,
                " assigned ",
                func.split_part(Message.title, " reassigned", 1),
                " to you.",
            ),
        ),
        (
            (Message.kind == "client_assignment") & Message.title.startswith(prefix),
            func.concat(
                stored,
                " ",
                actor,
                " reassigned ",
                func.substr(Message.title, len(prefix) + 1),
                "’s package to ",
                recipient,
                ".",
            ),
        ),
        (
            (Message.kind == "client_status")
            & Message.title.regexp_match(r" (activated|reactivated|deactivated)$"),
            func.concat(stored, " Client ", func.split_part(Message.title, " ", -1)),
        ),
        else_=booking_search_text(principal, actor),
    )
    if principal.role != "trainer":
        return common
    own = Message.actor_id == principal.user_id
    package = func.split_part(Message.body, messages.PACKAGE_TRAINER, 1)
    return case(
        (
            (Message.kind == "client_assignment")
            & Message.trainer_id.is_distinct_from(principal.trainer_id),
            func.concat(
                messages.ASSIGNMENT_REMOVED,
                " Assignment removed by ",
                Message.actor_name,
                ". This client is no longer assigned to you.",
            ),
        ),
        (
            (Message.kind == "package_updated") & (Message.trainer_id != principal.trainer_id),
            func.concat(
                messages.BOOKINGS_CHANGED,
                " Your bookings changed. Updated by ",
                Message.actor_name,
                ". Your assigned bookings changed.",
            ),
        ),
        (
            Message.kind == "package_added",
            case(
                (
                    own,
                    func.concat(
                        Message.title,
                        " ",
                        func.regexp_replace(package, r"\n[^\n]*$", ""),
                        messages.PACKAGE_ADDED_BY_YOU,
                    ),
                ),
                else_=func.concat(
                    func.regexp_replace(Message.title, "Package added", messages.PACKAGE_ASSIGNED),
                    " ",
                    package,
                ),
            ),
        ),
        (
            Message.kind == "renewal",
            func.concat(Message.title, " ", func.split_part(Message.body, "\nTrainer · ", 1)),
        ),
        (
            Message.kind == "remuneration_approval",
            func.concat(messages.PAY_APPROVED, " ", Message.body),
        ),
        (
            Message.kind == "trainer_rates",
            func.concat(messages.RATES_CHANGED, " ", Message.body, messages.CHECK_RATES),
        ),
        (
            Message.kind == "trainer_permissions",
            func.concat(messages.PERMISSIONS_CHANGED, " ", messages.YOUR_PERMISSIONS, Message.body),
        ),
        (Message.kind == EMAIL_NOTICE, email_search_text(principal)),
        else_=common,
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
        statement = statement.where(contains_search_text(inbox_search_text(principal), query))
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
