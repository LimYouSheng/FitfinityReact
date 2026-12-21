"""One-use WebSocket tickets and content-free, post-commit inbox wakeups."""

import hashlib
import logging
import secrets
import time
from itertools import batched

import boto3
from botocore.config import Config
from sqlalchemy import exists, select
from sqlalchemy.orm import aliased

from app.models.authentication import AuthAccount, AuthSession
from app.models.communications import Message, SessionEvent
from app.models.people import StaffIdentity, StaffUser, Trainer
from app.models.training import TrainingSession
from app.push_delivery import live_session

log = logging.getLogger(__name__)


def channel(sid):
    return hashlib.sha256(sid.bytes).hexdigest()


def observe(session, context):
    """Track ORM inserts across flushes. The package CTE supplies its own ID."""
    session.info.setdefault("socket_messages", set()).update(
        row.id for row in session.new if isinstance(row, Message)
    )

    session.info.setdefault("socket_activity", set()).update(
        row.id
        for row in session.new
        if isinstance(row, SessionEvent)
        and row.kind
        in (
            "session_video_removed",
            "session_video_saved",
            "session_outcome",
            "session_summary",
            "session_acknowledgement",
        )
    )


def channels(session, ids, hours, activity=()):
    from app.api.messages import recipient_scope

    staff = aliased(StaffUser)
    allowed = recipient_scope(
        staff.id,
        staff.role == "admin",
        staff.manage_remuneration,
        staff.manage_trainer_rates,
        staff.manage_trainer_grants,
    )
    visible = exists(select(Message.id).where(Message.id.in_(ids), allowed).correlate(staff))
    # Wake the operations view for changed work without exposing a private inbox ID.
    changed = exists(
        select(Message.id).where(
            Message.id.in_(ids), Message.kind.in_(("session_plan", "client_notes", "health_update"))
        )
    )
    visible = visible | (staff.role.in_(("owner", "admin")) & changed)
    if activity:
        changed_session = exists(
            select(SessionEvent.id)
            .join(TrainingSession, TrainingSession.id == SessionEvent.session_id)
            .where(
                SessionEvent.id.in_(activity),
                staff.role.in_(("owner", "admin")) | (TrainingSession.trainer_id == Trainer.id),
            )
            .correlate(staff, Trainer)
        )
        visible = visible | changed_session
    query = (
        select(AuthSession.id)
        .join_from(AuthSession, StaffIdentity, StaffIdentity.id == AuthSession.identity_id)
        .join(staff, staff.id == AuthSession.user_id)
        .join(AuthAccount, AuthAccount.user_id == staff.id)
        .outerjoin(Trainer, Trainer.user_id == staff.id)
        .where(live_session(hours, staff), visible)
    )
    return [channel(sid) for sid in session.scalars(query)]


class MessageSocket:
    def __init__(self, api_id, region, client=None):
        self.table = f"fitfinity-live-{api_id}"
        self.url = f"wss://{api_id}.execute-api.{region}.amazonaws.com/live"
        self.client = client or boto3.client(
            "dynamodb",
            region_name=region,
            config=Config(connect_timeout=1, read_timeout=1, retries={"total_max_attempts": 1}),
        )

    def put(self, key, seconds, **fields):
        self.client.put_item(
            TableName=self.table,
            Item={
                "pk": {"S": key},
                "sk": {"S": "event"},
                "expires": {"N": str(int(time.time()) + seconds)},
                **fields,
            },
        )

    def issue(self, sid):
        token = secrets.token_urlsafe(32)
        digest = hashlib.sha256(token.encode()).hexdigest()
        self.put("ticket#" + digest, 30, channel={"S": channel(sid)})
        return token

    def notify(self, database, ids, activity=()):
        # A rolled-back savepoint leaves no matching message. Never hold a DB connection
        # during network I/O or turn a successful write into an apparent failure.
        try:
            with database.sessions.begin() as session:
                audience = channels(session, ids, database.push_hours, activity)
            for group in batched(audience, 25):
                self.put("wake#" + secrets.token_hex(16), 60, channels={"SS": list(group)})
        except Exception:
            log.warning("Inbox signal unavailable")
