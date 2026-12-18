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
from app.models.communications import Message
from app.models.people import StaffIdentity, StaffUser, Trainer
from app.push_delivery import live_session

log = logging.getLogger(__name__)


def channel(sid):
    return hashlib.sha256(sid.bytes).hexdigest()


def observe(session, context):
    """Track ORM inserts across flushes. The package CTE supplies its own ID."""
    session.info.setdefault("socket_messages", set()).update(
        row.id for row in session.new if isinstance(row, Message)
    )


def channels(session, ids, hours):
    from app.api.messages import recipient_scope

    staff = aliased(StaffUser)
    allowed = recipient_scope(
        staff.id,
        staff.role == "admin",
        staff.manage_remuneration,
        staff.manage_trainer_rates,
    )
    visible = exists(select(Message.id).where(Message.id.in_(ids), allowed).correlate(staff))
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

    def notify(self, database, ids):
        # A rolled-back savepoint leaves no matching message. Never hold a DB connection
        # during network I/O or turn a successful write into an apparent failure.
        try:
            with database.sessions.begin() as session:
                audience = channels(session, ids, database.push_hours)
            for group in batched(audience, 25):
                self.put("wake#" + secrets.token_hex(16), 60, channels={"SS": list(group)})
        except Exception:
            log.warning("Inbox signal unavailable")
