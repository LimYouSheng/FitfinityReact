"""A session receipt belongs to its actor but never grants access to the session."""

from sqlalchemy import exists, select, true

from app.authorization import session_scope, unavailable
from app.models.training import TrainingSession


def receipt_with_access(session, principal, key, model, *, for_update=False):
    # Read scope and the original command in one snapshot. Filtering the key
    # itself would incorrectly treat a revoked receipt as an unused key.
    readable = true()
    if principal.role == "trainer":
        readable = (
            exists()
            .where(TrainingSession.id == model.session_id, session_scope(principal))
            .correlate(model)
        )
    query = select(model, readable).where(
        model.actor_id == principal.user_id, model.request_key == key
    )
    if for_update:
        query = query.with_for_update(of=model)
    return session.execute(query).one_or_none() or (None, False)


def session_receipt(session, principal, key, model, *, for_update=False):
    saved, readable = receipt_with_access(session, principal, key, model, for_update=for_update)
    if saved is not None and not readable:
        raise unavailable()
    return saved
