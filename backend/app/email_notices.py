"""Bind a private immutable message to each Trainer email reservation."""

from sqlalchemy import case, exists, select

from app.models.communications import Message, MessageReceipt
from app.models.email_changes import StaffEmailChange

KIND = "trainer_email_verification"
CLOSED = {"superseded", "completed"}


def notify_trainer(session, change):
    """Use the server-generated request UUID as the one-to-one message key."""
    session.add(
        Message(
            id=change.id,
            actor_id=change.actor_id,
            actor_name=change.actor_name,
            kind=KIND,
            title="Email change requested",
            body="Your current email stays active until the new address is verified.",
        )
    )
    session.flush()
    session.add(MessageReceipt(message_id=change.id, user_id=change.user_id))


def restore_pending_notice(session, identity):
    """Deliver a pre-existing reservation once at successful Trainer sign-in."""
    change = session.scalar(
        select(StaffEmailChange)
        .where(
            StaffEmailChange.user_id == identity.user_id,
            StaffEmailChange.identity_id == identity.id,
            StaffEmailChange.state.not_in(CLOSED),
            ~exists().where(Message.id == StaffEmailChange.id),
        )
        .with_for_update()
    )
    if change:
        notify_trainer(session, change)


def close_notice(session, change, now):
    """Retire an outstanding unread alert without changing the immutable message."""
    receipt = session.scalar(
        select(MessageReceipt)
        .where(
            MessageReceipt.message_id == change.id,
            MessageReceipt.user_id == change.user_id,
            MessageReceipt.read_at.is_(None),
        )
        .with_for_update()
    )
    if receipt:
        receipt.read_at = now


def notice_states(session, principal, rows):
    """Resolve only this recipient's verification notices in one bounded query."""
    ids = [row.id for row in rows if row.kind == KIND]
    if not ids or principal.role != "trainer":
        return {}
    return dict(
        session.execute(
            select(
                StaffEmailChange.id,
                case(
                    (StaffEmailChange.cancelled_by.is_not(None), "cancelled"),
                    else_=StaffEmailChange.state,
                ),
            ).where(StaffEmailChange.id.in_(ids), StaffEmailChange.user_id == principal.user_id)
        ).all()
    )


def projected_kind(row, states):
    """Keep historical notices readable without exposing a stale verification action."""
    if row.kind != KIND:
        return row.kind
    state = states.get(row.id)
    if state == "cancelled":
        return "trainer_email_cancelled"
    if not state or state in CLOSED:
        return "trainer_email_completed" if state == "completed" else "trainer_email_superseded"
    return KIND
