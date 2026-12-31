"""Revalidate a bounded authorized representation and identity in one read transaction."""

import hashlib
import json
from datetime import date, datetime
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Query, Request
from pydantic import Field, model_validator
from sqlalchemy import exists, func, literal, select
from sqlalchemy.orm import aliased

from app.api import messages, session_reads
from app.api.admin_requests import private_query as admin_request_query
from app.api.dependencies import authorized_transaction
from app.api.message_schemas import PersonalMessage
from app.api.portal_snapshot import consistent_read
from app.api.schemas import ERROR_RESPONSES, Contract, SessionInfo
from app.api.session_read_schemas import SessionCalendar, SessionDetailRead
from app.auth.errors import AuthError
from app.authorization import (
    client_view_scope,
    limited_session_client,
    session_write_actor,
    session_write_state,
)
from app.models.admin_requests import AdminOperationRequest
from app.models.communications import ChangeRequest, Message, MessageReceipt
from app.models.people import Client
from app.models.training import PackagePurchase, TrainingSession

router = APIRouter(prefix="/api/portal", tags=["Portal reads"], responses=ERROR_RESPONSES)


class ViewScope(Contract):
    clientProfile: bool
    trainerProfile: bool
    limitedClient: bool
    outcomeCorrection: bool
    authority: Annotated[str, Field(pattern=r"^[0-9a-f]{64}$")]


def detail_scope(session, principal, value, *, visible_clients=None):
    """Describe current view grants separately from editable value revisions."""
    client = session.get(Client, value.client.id)
    operational = principal.manages_operations
    full_client = (
        client.id in visible_clients
        if visible_clients is not None
        else bool(
            session.scalar(
                select(Client.id).where(Client.id == client.id, client_view_scope(principal))
            )
        )
    )
    terminal = value.session.status in {"completed", "cancelled"}
    booking = session.get(TrainingSession, value.session.id)
    purchase = session.get(PackagePurchase, value.purchase.id)
    limited = limited_session_client(principal, booking, client, purchase)
    correction = session_write_actor(
        principal, booking, purchase, allow_final_notes=True
    ) and session_write_state(booking, client, purchase, allow_final_notes=True)
    trainer_profile = value.trainer is not None and (
        operational or value.trainer.id == principal.trainer_id
    )
    facts = [
        str(value.session.id),
        str(value.client.id),
        str(value.session.trainerId),
        str(value.purchase.id),
        value.session.scheduleState,
        value.session.status if terminal else "editable",
        client.status,
        value.trainer.status if value.trainer else None,
        value.purchase.status,
        value.purchase.stage,
        full_client,
        limited,
        correction,
        trainer_profile,
        str(value.acknowledgementHistory[-1].id) if value.acknowledgementHistory else None,
        value.acknowledgementHistory[-1].method if value.acknowledgementHistory else None,
    ]
    authority = hashlib.sha256(json.dumps(facts, separators=(",", ":")).encode()).hexdigest()
    return ViewScope(
        clientProfile=full_client,
        trainerProfile=trainer_profile,
        limitedClient=limited,
        outcomeCorrection=correction,
        authority=authority,
    )


class ViewRead(Contract):
    identity: SessionInfo
    view: Literal["calendar", "session"]
    subject: UUID | None
    start: date | None
    end: date | None
    revision: Annotated[str, Field(pattern=r"^[0-9a-f]{64}$")]
    unchanged: bool
    scope: ViewScope | None
    value: SessionCalendar | SessionDetailRead | None

    @model_validator(mode="after")
    def coherent_representation(self):
        if self.unchanged != (self.value is None):
            raise ValueError("Only unchanged representations omit their value")
        if self.view == "calendar":
            if (
                self.subject is not None
                or self.scope is not None
                or self.start is None
                or self.end is None
                or not 0 <= (self.end - self.start).days <= 30
            ):
                raise ValueError("Calendar bounds and scope are required")
            if self.value is not None and (
                not isinstance(self.value, SessionCalendar)
                or any(
                    row.scheduleState != "booked"
                    or row.date is None
                    or not self.start <= row.date <= self.end
                    for row in self.value.sessions
                )
            ):
                raise ValueError("Calendar representation must match its window")
        elif (
            self.subject is None
            or self.scope is None
            or self.start is not None
            or self.end is not None
            or (
                self.value is not None
                and (
                    not isinstance(self.value, SessionDetailRead)
                    or self.value.session.id != self.subject
                )
            )
        ):
            raise ValueError("Session representation must match its subject and scope")
        return self


@router.get("/view", response_model=ViewRead, operation_id="readPortalView")
@consistent_read
def read_view(
    request: Request,
    view: Literal["calendar", "session"],
    subject: UUID | None = None,
    start: date | None = None,
    end: date | None = None,
    revision: Annotated[str | None, Query(pattern=r"^[0-9a-f]{64}$")] = None,
):
    """Return current permission-checked data or an exact unchanged representation.

    Hash the complete projection rather than assuming a parent version covers its
    related records. This first implementation bounds payloads, not DB query cost.
    """
    if view == "calendar":
        if subject is not None or start is None or end is None or not 0 <= (end - start).days <= 30:
            raise AuthError("INVALID_REQUEST", "Choose a calendar window of at most 31 days.", 422)
    elif subject is None or start is not None or end is not None:
        raise AuthError("INVALID_REQUEST", "Choose one session.", 422)
    with authorized_transaction(
        request, include_identity=True, require_binding=True, consistent_read=True
    ) as (
        session,
        principal,
        identity,
    ):
        value = (
            session_reads.calendar(session, principal, start=start, end=end)
            if view == "calendar"
            else session_reads.detail(session, principal, subject)
        )
        scope = detail_scope(session, principal, value) if view == "session" else None
        return project_view(principal, identity, view, value, scope, subject, start, end, revision)


def project_view(
    principal, identity, view, value, scope, subject, start=None, end=None, revision=None
):
    canonical = json.dumps(
        {
            "viewer": str(principal.user_id),
            "role": principal.role,
            "view": view,
            "subject": str(subject),
            "start": str(start),
            "end": str(end),
            "value": value.model_dump(mode="json"),
            "scope": scope.model_dump() if scope else None,
        },
        sort_keys=True,
        separators=(",", ":"),
    )
    current_revision = hashlib.sha256(canonical.encode()).hexdigest()
    return ViewRead(
        identity=identity,
        view=view,
        subject=subject,
        start=start,
        end=end,
        revision=current_revision,
        unchanged=revision == current_revision,
        scope=scope,
        value=None if revision == current_revision else value,
    )


class HomeSummary(Contract):
    identity: SessionInfo
    observedAt: datetime
    unread: Annotated[int, Field(ge=0)]
    renewalCount: Annotated[int, Field(ge=0)]
    approvalCount: Annotated[int, Field(ge=0)]
    renewals: Annotated[list[PersonalMessage], Field(max_length=3)]


@router.get("/summary", response_model=HomeSummary, operation_id="readPortalSummary")
@consistent_read
def read_summary(request: Request):
    """Count scoped notifications and project only the three visible renewal cards."""
    with authorized_transaction(
        request, include_identity=True, require_binding=True, consistent_read=True
    ) as (
        session,
        principal,
        identity,
    ):
        return scoped_read_summary(session, principal, identity)


def scoped_read_summary(session, principal, identity):
    active = (Message.kind == "renewal") & messages.active_renewal_scope()
    visible = messages.scope(principal)

    unread_condition = ~exists().where(
        MessageReceipt.message_id == Message.id,
        MessageReceipt.user_id == principal.user_id,
        MessageReceipt.read_at.is_not(None),
    )
    pending_request = exists().where(
        ChangeRequest.id == Message.request_id, ChangeRequest.status == "pending"
    )
    # Visible outstanding proposals: an Admin sees their own supervised queue;
    # this count does not imply permission to approve every visible item.
    admin_count = (
        select(func.count())
        .select_from(
            admin_request_query(principal)
            .where(AdminOperationRequest.status == "pending")
            .subquery()
        )
        .scalar_subquery()
        if principal.manages_operations
        else literal(0)
    )
    observed, unread, renewal_count, approval_count = session.execute(
        select(
            func.transaction_timestamp(),
            func.count().filter(unread_condition),
            func.count().filter(active),
            func.count(func.distinct(Message.request_id)).filter(pending_request) + admin_count,
        )
        .select_from(Message)
        .where(visible)
    ).one()
    preview_receipt = aliased(MessageReceipt)
    rows = session.execute(
        select(Message, preview_receipt)
        .outerjoin(
            preview_receipt,
            (preview_receipt.message_id == Message.id)
            & (preview_receipt.user_id == principal.user_id),
        )
        .where(visible, active)
        .order_by(
            preview_receipt.read_at.is_not(None),
            func.coalesce(preview_receipt.read_at, Message.created_at).desc(),
            Message.created_at.desc(),
            Message.id,
        )
        .limit(3)
    ).all()
    renewals = []
    for row, receipt in rows:
        if row.request_id is not None or row.remuneration_id is not None:
            raise AuthError(
                "message_incomplete", "The renewal preview could not be loaded completely.", 503
            )
        renewals.append(
            PersonalMessage(
                **messages.notice_fields(row, receipt, principal),
                remunerationCycle=None,
                request=None,
                renewalStatus="active",
                renewalDismissal=None,
            )
        )
    return HomeSummary(
        observedAt=observed,
        identity=identity,
        unread=unread,
        renewalCount=renewal_count,
        approvalCount=approval_count,
        renewals=renewals,
    )
