"""Content pages omit bodies; authorized direct entry reads return the complete editor record."""

from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Query, Request
from pydantic import Field
from sqlalchemy import func, select

from app.api.content import ContentState
from app.api.dependencies import authorized_transaction
from app.api.portal_snapshot import PAGE_SIZE, consistent_read, page_rows, record_page
from app.api.schemas import ERROR_RESPONSES, Contract, SessionInfo
from app.api.validation import SEARCH_PATTERN
from app.auth.errors import AuthError
from app.models.media import ContentEntry

router = APIRouter(prefix="/api/portal", tags=["Portal reads"], responses=ERROR_RESPONSES)


class ContentSummary(Contract):
    id: UUID
    version: Annotated[int, Field(ge=1)]
    key: str
    title: str
    status: Literal["draft", "ready", "archived"]
    created_at: datetime
    updated_at: datetime


class ContentPage(Contract):
    identity: SessionInfo
    subject: UUID | None
    page: Annotated[int, Field(ge=1)]
    pageCount: Annotated[int, Field(ge=1)]
    total: Annotated[int, Field(ge=0)]
    query: str
    status: Literal["", "draft", "ready", "archived"]
    items: list[ContentState | ContentSummary]


@router.get("/content", response_model=ContentPage, operation_id="readPortalContentPage")
@consistent_read
def read_content(
    request: Request,
    page: Annotated[int, Query(ge=1, le=100000)] = 1,
    locate: UUID | None = None,
    subject: UUID | None = None,
    query: Annotated[str, Query(max_length=180, pattern=SEARCH_PATTERN)] = "",
    status: Literal["", "draft", "ready", "archived"] = "",
):
    if subject and (page != 1 or query or status or locate):
        raise AuthError("INVALID_REQUEST", "Open one content entry without list filters.", 422)
    with authorized_transaction(
        request, include_identity=True, require_binding=True, consistent_read=True
    ) as (
        session,
        principal,
        identity,
    ):
        return scoped_read_content(
            session, principal, identity, page, subject, query, status, locate=locate
        )


def scoped_read_content(
    session,
    principal,
    identity,
    page=1,
    subject=None,
    query="",
    status="",
    *,
    details=None,
    locate=None,
):
    principal.operations()
    statement = select(ContentEntry)
    if subject:
        statement = statement.where(ContentEntry.id == subject)
    if query.strip():
        statement = statement.where(
            func.lower(
                ContentEntry.title + " " + ContentEntry.key + " " + ContentEntry.body
            ).contains(query.strip().lower(), autoescape=True)
        )
    if status:
        statement = statement.where(ContentEntry.status == status)
    full = subject or details is not None
    if not full:
        statement = statement.with_only_columns(
            *[getattr(ContentEntry, key) for key in ContentSummary.model_fields]
        )
    ordering = [ContentEntry.created_at.desc(), ContentEntry.id]
    page = record_page(session, statement, ContentEntry.id, ordering, locate, page)
    rows, total, current_page, page_count = page_rows(
        session,
        statement.order_by(*ordering),
        page,
        PAGE_SIZE,
    )
    if subject and total != 1:
        raise AuthError("not_found", "This content entry is unavailable.", 404)
    if subject:
        items = [ContentState.model_validate(row[0]) for row in rows]
    elif details is not None:
        details.extend(ContentState.model_validate(row[0]) for row in rows)
        items = [ContentSummary.model_validate(row[0]) for row in rows]
    else:
        items = [ContentSummary.model_validate(row) for row in rows]
    return ContentPage(
        identity=identity,
        subject=subject,
        page=current_page,
        pageCount=page_count,
        total=total,
        query=query,
        status=status,
        items=items,
    )
