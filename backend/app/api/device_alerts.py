"""Authenticated foreground change feed and per-session Web Push opt-in."""

import hashlib
import json
from typing import Annotated
from uuid import UUID, uuid5

from fastapi import APIRouter, Query, Request
from pydantic import Field
from sqlalchemy import delete, select, text
from sqlalchemy.dialects.postgresql import insert

from app.alerts import EVENTS
from app.api.dependencies import authorized_transaction
from app.api.messages import scope
from app.api.routes import RequestKey
from app.api.schemas import ERROR_RESPONSES, Contract
from app.auth.errors import AuthError
from app.models.communications import Message
from app.models.push import PushDevice
from app.push_delivery import context, enabled, policy
from app.web_push import browser_keys, endpoint_origin

router = APIRouter(prefix="/api/portal", tags=["Messages"], responses=ERROR_RESPONSES)


class DeviceKeys(Contract):
    p256dh: str = Field(max_length=88)
    auth: str = Field(max_length=24)


class Subscription(Contract):
    endpoint: str = Field(max_length=2048)
    keys: DeviceKeys
    applicationServerKey: str = Field(max_length=88)


class Binding(Contract):
    binding: UUID


class AlertPage(Contract):
    cursor: str
    messages: list[UUID]
    publicKey: str | None
    bindings: list[UUID]
    live: bool


class SocketTicket(Contract):
    url: str
    ticket: str


@router.post("/socket", response_model=SocketTicket, operation_id="openMessageSocket")
def open_socket(request: Request, key: RequestKey):
    """Issue a short-lived, single-use credential for this authenticated browser."""
    with authorized_transaction(request) as (session, _):
        sid = session.info["auth_session_id"]
        socket = request.app.state.database.socket
    if not socket:
        raise AuthError("SOCKET_DISABLED", "Live updates are unavailable.", 503)
    try:
        return SocketTicket(url=socket.url, ticket=socket.issue(sid))
    except Exception:
        raise AuthError("SOCKET_UNAVAILABLE", "Live updates are unavailable.", 503) from None


def public_key(session, database, role):
    current = database.push and policy(session)
    if current and any(enabled(current.events, event, role) for event in EVENTS):
        return database.push.public
    return None


@router.post("/device", response_model=Binding, operation_id="subscribeDevice")
def subscribe_device(body: Subscription, request: Request, key: RequestKey):
    """Bind the browser to the authenticated session only after an explicit opt-in."""
    with authorized_transaction(request) as (session, principal):
        database = request.app.state.database
        if body.applicationServerKey != public_key(session, database, principal.role):
            raise AuthError("PUSH_DISABLED", "Device notifications are unavailable.", 409)
        try:
            endpoint_origin(body.endpoint)
            browser_keys(body.keys.model_dump())
        except ValueError:
            raise AuthError("INVALID_DEVICE", "Check device notification settings.", 422) from None
        device = PushDevice(
            session_id=session.info["auth_session_id"],
            binding=uuid5(session.info["auth_session_id"], str(key)),
            endpoint_hash=hashlib.sha256(body.endpoint.encode()).hexdigest(),
        )
        data = {"endpoint": body.endpoint, "keys": body.keys.model_dump()}
        values = dict(
            session_id=device.session_id,
            binding=device.binding,
            sealed=database.push_vault.seal(json.dumps(data), context(device)),
        )
        session.execute(
            insert(PushDevice)
            .values(endpoint_hash=device.endpoint_hash, **values)
            .on_conflict_do_update(index_elements=["endpoint_hash"], set_=values)
        )
        return Binding(binding=device.binding)


@router.post("/device/remove", response_model=Binding, operation_id="removeDevice")
def remove_device(body: Binding, request: Request, key: RequestKey):
    """Idempotent removal cannot detach another login's newer binding."""
    with authorized_transaction(request) as (session, _):
        session.execute(
            delete(PushDevice).where(
                PushDevice.binding == body.binding,
                PushDevice.session_id == session.info["auth_session_id"],
            )
        )
        return body


@router.get("/alerts", response_model=AlertPage, operation_id="readMessageAlerts")
def read_alerts(request: Request, cursor: Annotated[str | None, Query(max_length=4096)] = None):
    """Report newly committed personal message IDs without marking anything read."""
    with authorized_transaction(request, require_binding=True) as (session, principal):
        return scoped_alerts(session, principal, request, cursor)


def scoped_alerts(session, principal, request, cursor=None):
    sid = session.info["auth_session_id"]
    database = request.app.state.database
    current = session.info.get("alert_snapshot") or session.scalar(
        text("SELECT pg_current_snapshot()::text")
    )
    vault = request.app.state.auth.vault
    purpose = f"alerts:{sid}"
    previous = None
    if cursor:
        try:
            previous = vault.open(bytes.fromhex(cursor), purpose)
        except (AuthError, ValueError):
            # Expired or replaced session. Establish a baseline without old banners.
            pass
    ids = []
    if previous:
        # A writer still pending at the last check can commit behind a newer writer.
        # Bound the scan by the old xmin, then compare both visibility snapshots.
        unseen = text("""
            delivery_xid >= pg_snapshot_xmin(CAST(:previous AS pg_snapshot))::text::bigint
            AND NOT pg_visible_in_snapshot(delivery_xid::text::xid8,
                CAST(:previous AS pg_snapshot))
            AND pg_visible_in_snapshot(delivery_xid::text::xid8, CAST(:current AS pg_snapshot))
        """).bindparams(previous=previous, current=current)
        ids = session.scalars(
            select(Message.id)
            .where(
                unseen,
                scope(principal),
                (Message.actor_id != principal.user_id)
                | Message.kind.in_(("email_failed", "email_unknown", "automatic_email_problem")),
            )
            .order_by(Message.created_at, Message.id)
        ).all()
    return AlertPage(
        cursor=vault.seal(current, purpose).hex(),
        messages=ids,
        live=bool(database.socket),
        publicKey=public_key(session, database, principal.role),
        bindings=[]
        if not database.push
        else session.scalars(select(PushDevice.binding).where(PushDevice.session_id == sid)).all(),
    )
