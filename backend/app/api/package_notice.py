"""Persist a package notice and its exact recipient set in one PostgreSQL statement."""

from uuid import uuid4

from sqlalchemy import case, func, insert, select, true

from app.alerts import stage
from app.models.communications import Message, MessageReceipt


def package_notice(session, recipients, *, event=None, **fields):
    """Each caller supplies a distinct, authorized set of user IDs, including an empty set."""
    identity = uuid4()
    created = (
        insert(Message.__table__)
        .values(id=identity, **fields)
        .returning(Message.id)
        .cte("created_notice")
    )
    users = recipients.subquery()
    # A Python default on INSERT FROM SELECT would reuse one UUID for every receipt.
    rows = select(
        func.gen_random_uuid(),
        created.c.id,
        users.c[0],
        case((users.c[0] == fields["actor_id"], func.now())),
    ).select_from(created.join(users, true()))
    session.execute(
        insert(MessageReceipt.__table__).from_select(
            ["id", "message_id", "user_id", "read_at"], rows
        )
    )
    session.info.setdefault("socket_messages", set()).add(identity)
    stage(session, identity, event)
    return identity
