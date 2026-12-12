"""Content pages omit bodies; authorized direct entry reads return the complete editor record."""

from datetime import datetime
from math import ceil
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Query, Request
from pydantic import Field
from sqlalchemy import func, select

from app.api.content import ContentState
from app.api.dependencies import authorized_transaction
from app.api.portal_snapshot import consistent_read
from app.api.schemas import ERROR_RESPONSES, Contract, SessionInfo
from app.auth.errors import AuthError
from app.models.media import ContentEntry

router = APIRouter(prefix="/api/portal", tags=["Portal reads"], responses=ERROR_RESPONSES)
PAGE_SIZE = 10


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
    subject: UUID | None = None,
    query: Annotated[str, Query(max_length=100)] = "",
    status: Literal["", "draft", "ready", "archived"] = "",
):
    if subject and (page != 1 or query or status):
        raise AuthError("INVALID_REQUEST", "Open one content entry without list filters.", 422)
    with authorized_transaction(
        request, include_identity=True, require_binding=True, consistent_read=True
    ) as (
        session,
        principal,
        identity,
    ):
        return scoped_read_content(session, principal, identity, page, subject, query, status)


def scoped_read_content(
    session, principal, identity, page=1, subject=None, query="", status="", *, details=None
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
    total = session.scalar(select(func.count()).select_from(statement.subquery()))
    if subject and total != 1:
        raise AuthError("not_found", "This content entry is unavailable.", 404)
    page_count = max(1, ceil(total / PAGE_SIZE))
    current_page = min(page, page_count)
    statement = (
        statement.order_by(ContentEntry.created_at.desc(), ContentEntry.id)
        .offset((current_page - 1) * PAGE_SIZE)
        .limit(PAGE_SIZE)
    )
    if subject:
        items = [ContentState.model_validate(row) for row in session.scalars(statement)]
    elif details is not None:
        items = []
        for row in session.scalars(statement):
            details.append(ContentState.model_validate(row))
            items.append(ContentSummary.model_validate(row))
    else:
        statement = statement.with_only_columns(
            *[getattr(ContentEntry, key) for key in ContentSummary.model_fields]
        )
        items = [
            ContentSummary.model_validate(row) for row in session.execute(statement).mappings()
        ]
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
