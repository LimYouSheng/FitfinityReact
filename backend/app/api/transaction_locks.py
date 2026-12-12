"""Avoid reacquiring a PostgreSQL command lock held by this transaction."""

from sqlalchemy import text


def transaction_lock(session, key):
    """Record a successful acquisition only for this exact transaction or savepoint."""
    owner = session.get_nested_transaction() or session.get_transaction()
    held = session.info.setdefault("command_locks", {})
    if owner is not None and held.get(key) is owner:
        return
    session.execute(text("SELECT pg_advisory_xact_lock(:lock)"), {"lock": key})
    held[key] = session.get_nested_transaction() or session.get_transaction()
