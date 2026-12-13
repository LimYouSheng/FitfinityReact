"""Review and compensate permitted changes; external media IO stays outside DB locks."""

from datetime import datetime
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Request

from app.api import session_undo_approval, session_undo_review, session_undo_save
from app.api.admin_supervision import ApprovalPending
from app.api.dependencies import authorized_transaction
from app.api.library_routes import storage
from app.api.request_cancellation import DECISION_LOCK
from app.api.routes import RequestKey
from app.api.schemas import ERROR_RESPONSES, Contract
from app.api.session_undo_approval import UndoChange

router = APIRouter(tags=["permitted session Undo"], responses=ERROR_RESPONSES)


class UndoReview(Contract):
    id: UUID
    messageId: UUID
    expected: str
    expiresAt: datetime
    count: int


class UndoSaved(Contract):
    id: UUID
    actionId: UUID
    status: Literal["undone"]
    undoneAt: datetime


@router.get("/api/session-changes/{identity}/undo-review", response_model=UndoReview)
def review(identity: UUID, request: Request):
    with authorized_transaction(request, advisory_lock=DECISION_LOCK, staff_read=True) as (
        session,
        principal,
    ):
        return session_undo_review.inspect(session, principal, identity)[0]


@router.post(
    "/api/session-changes/{identity}/undo",
    response_model=UndoSaved,
    responses={202: {"model": ApprovalPending}},
)
def undo(identity: UUID, body: UndoChange, request: Request, key: RequestKey):
    with authorized_transaction(request, advisory_lock=DECISION_LOCK, staff_write=True) as (
        session,
        principal,
    ):
        if session_undo_save.original(session, principal, key):
            return session_undo_save.commit(session, principal, identity, key, body, [])
        inspected = session_undo_review.inspect(session, principal, identity)
        checked = inspected[3]
        # Keep the original locks unless object storage must verify original bytes.
        if not checked:
            return session_undo_approval.commit(
                session, principal, identity, key, body, checked, inspected=inspected
            )
    for item in checked:
        storage(request).verified_bytes(item)
    with authorized_transaction(request, advisory_lock=DECISION_LOCK, staff_write=True) as (
        session,
        principal,
    ):
        return session_undo_approval.commit(session, principal, identity, key, body, checked)


@router.get(
    "/api/session-undos/{key}",
    response_model=UndoSaved,
    responses={202: {"model": ApprovalPending}},
)
def reconcile(key: UUID, request: Request):
    with authorized_transaction(request, advisory_lock=DECISION_LOCK) as (session, principal):
        return session_undo_approval.reconcile(session, principal, key)
