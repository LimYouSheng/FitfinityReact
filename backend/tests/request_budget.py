"""Regression limits for real PostgreSQL requests with simulated Cognito."""

from contextlib import contextmanager

from sqlalchemy import event


@contextmanager
def request_budget(db, provider, *, reads, statements):
    """Count all SQL executions and provider user reads inside an HTTP request."""
    before = provider.calls.count("user")
    count = 0

    def capture(*_args):
        nonlocal count
        count += 1

    event.listen(db.engine, "before_cursor_execute", capture)
    try:
        yield
    finally:
        event.remove(db.engine, "before_cursor_execute", capture)
    assert provider.calls.count("user") - before == reads
    assert 0 < count <= statements
