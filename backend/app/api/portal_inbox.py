"""Scoped message pages apply personal receipt order and filters before hydration."""

from datetime import date, datetime, time
from math import ceil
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
from app.api.portal_snapshot import consistent_read
from app.api.schemas import ERROR_RESPONSES, Contract, SessionInfo
from app.auth.errors import AuthError
from app.models.communications import Message, MessageReceipt

router = APIRouter(prefix="/api/portal", tags=["Portal reads"], responses=ERROR_RESPONSES)
PAGE_SIZE = 10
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
    query: Annotated[str, Query(max_length=100)] = "",
    start: date | None = None,
    end: date | None = None,
):
    if (start and end and start > end) or (
        subject and (page != 1 or category != "all" or query or start or end)
    ):
        raise AuthError("INVALID_REQUEST", "Choose one message or valid inbox filters.", 422)
    with authorized_transaction(
        request, include_identity=True, require_binding=True, consistent_read=True
    ) as (
        session,
        principal,
        identity,
    ):
        own_receipt = aliased(MessageReceipt)
        statement = (
            select(Message.id)
            .outerjoin(
                own_receipt,
                (own_receipt.message_id == Message.id) & (own_receipt.user_id == principal.user_id),
            )
            .where(messages.scope(principal))
        )
        unread = session.scalar(
            select(func.count()).select_from(
                statement.where(own_receipt.read_at.is_(None)).subquery()
            )
        )
        if subject:
            statement = statement.where(Message.id == subject)
        if category != "all":
            statement = statement.where(category_expression() == category)
            if category == "renewals":
                statement = statement.where(messages.active_renewal_scope())
        if query.strip():
            statement = statement.where(
                func.lower(Message.title + " " + Message.body).contains(
                    query.strip().lower(), autoescape=True
                )
            )
        zone = ZoneInfo("Asia/Singapore")
        if start:
            statement = statement.where(
                Message.created_at >= datetime.combine(start, time.min, zone)
            )
        if end:
            statement = statement.where(Message.created_at <= datetime.combine(end, time.max, zone))
        total = session.scalar(select(func.count()).select_from(statement.subquery()))
        if subject and total != 1:
            raise AuthError("not_found", "This message is unavailable for your account.", 404)
        page_count = max(1, ceil(total / PAGE_SIZE))
        current_page = min(page, page_count)
        ids = list(
            session.scalars(
                statement.order_by(
                    own_receipt.read_at.is_not(None),
                    func.coalesce(own_receipt.read_at, Message.created_at).desc(),
                    Message.created_at.desc(),
                    Message.id,
                )
                .offset((current_page - 1) * PAGE_SIZE)
                .limit(PAGE_SIZE)
            )
        )
        items = messages.records(session, principal, ids=ids)
        return InboxPage(
            observedAt=session.scalar(select(func.transaction_timestamp())),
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
