"""Load current write authority in dependency order, after the provider check."""

from functools import lru_cache

from sqlalchemy import bindparam, select
from sqlalchemy.orm import aliased

from app.auth.errors import expired
from app.models.authentication import AuthAccount, AuthSession
from app.models.people import StaffIdentity, StaffUser, Trainer


@lru_cache(maxsize=4)
def _authority_query(exclusive, with_trainer):
    """Cache only statement shapes. Each lock consumes the preceding locked row."""
    user = (
        select(StaffUser)
        .where(StaffUser.id == bindparam("actor_id"))
        .with_for_update(read=not exclusive)
        .cte("actor")
    )
    preceding = user.c.id
    if with_trainer:
        trainer = (
            select(Trainer)
            .join(user, Trainer.user_id == user.c.id)
            .with_for_update(of=Trainer, read=not exclusive)
            .cte("actor_trainer")
        )
        preceding = trainer.c.user_id
    identity = (
        select(StaffIdentity)
        .join(preceding.table, StaffIdentity.user_id == preceding)
        .where(StaffIdentity.id == bindparam("actor_identity"))
        .with_for_update(of=StaffIdentity, read=True)
        .cte("actor_identity_row")
    )
    account = (
        select(AuthAccount)
        .join(identity, AuthAccount.user_id == identity.c.user_id)
        .with_for_update(of=AuthAccount)
        .cte("actor_account")
    )
    # PostgreSQL locks the session only after acquiring the account barrier.
    # Do not read the daily MFA factor until this statement has returned.
    query = (
        select(
            aliased(StaffUser, user),
            aliased(StaffIdentity, identity),
            aliased(AuthAccount, account),
            AuthSession,
        )
        .select_from(AuthSession)
        .join(account, AuthSession.user_id == account.c.user_id)
        .join(identity, AuthSession.identity_id == identity.c.id)
        .join(user, AuthSession.user_id == user.c.id)
        .where(AuthSession.id == bindparam("actor_session"))
        .with_for_update(of=AuthSession, read=True)
    )
    if with_trainer:
        query = query.join(trainer, trainer.c.user_id == user.c.id).add_columns(
            aliased(Trainer, trainer)
        )
    return query


def lock_authority(session, verified, role, exclusive):
    """Fail closed if any bound row vanished or the Admin barrier decision is stale."""
    row = session.execute(
        _authority_query(exclusive, role == "trainer"),
        {
            "actor_id": verified.user_id,
            "actor_identity": verified.identity_id,
            "actor_session": verified.id,
        },
    ).one_or_none()
    if row is None or row[0].role != role:
        raise expired()
    user, identity, account, current = row[:4]
    return user, identity, account, current, row[4] if role == "trainer" else None


def lock_trainer_pair(session, target, *, read=False):
    """Acquire the target user's lock before the linked Trainer's lock."""
    user = (
        select(StaffUser)
        .where(StaffUser.id == target)
        .with_for_update(read=read)
        .cte("target_user")
    )
    return session.execute(
        select(aliased(StaffUser, user), Trainer)
        .select_from(Trainer)
        .join(user, Trainer.user_id == user.c.id)
        .with_for_update(of=Trainer, read=read)
    ).one_or_none() or (None, None)
