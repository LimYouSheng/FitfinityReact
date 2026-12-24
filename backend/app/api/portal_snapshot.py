"""Retry one complete private GET after a PostgreSQL snapshot serialization conflict."""

from functools import wraps
from math import ceil

from sqlalchemy import func, select
from sqlalchemy.exc import DBAPIError

from app.auth.errors import AuthError

PAGE_SIZE = 10


def consistent_read(operation):
    @wraps(operation)
    def read(*args, **kwargs):
        for attempt in range(2):
            try:
                return operation(*args, **kwargs)
            except DBAPIError as error:
                if getattr(error.orig, "sqlstate", None) != "40001":
                    raise
                if attempt:
                    raise AuthError(
                        "read_busy", "This information is changing. Try reading it again.", 503
                    ) from error
        raise AssertionError("Unreachable read attempt")

    return read


def record_page(session, statement, identifier, ordering, locate, page):
    """Find a newly saved row within the same authorized, filtered list snapshot."""
    if locate is None:
        return page
    if page != 1:
        raise AuthError("INVALID_REQUEST", "Choose either a record or a page.", 422)
    ranked = statement.with_only_columns(
        identifier.label("record_id"),
        func.row_number().over(order_by=ordering).label("position"),
        maintain_column_froms=True,
    ).subquery()
    position = session.scalar(select(ranked.c.position).where(ranked.c.record_id == locate))
    # Missing and inaccessible rows both fall back to the ordinary first page.
    return (position - 1) // PAGE_SIZE + 1 if position else 1


def page_rows(session, ordered, page, size, *, count_source=None):
    """Read exact totals alongside a bounded page, preserving last-page clamping.

    The uncorrelated scalar count lets PostgreSQL keep the data query limited
    without windowing full records. Only an empty later page needs a fallback.
    """
    source = ordered.order_by(None) if count_source is None else count_source
    count = select(func.count()).select_from(source.subquery())
    query = ordered.limit(size)
    rows = session.execute(
        query.add_columns(count.scalar_subquery().label("page_total")).offset((page - 1) * size)
    ).all()
    if rows:
        total = rows[0].page_total
    elif page > 1:
        total = session.scalar(count)
    else:
        total = 0
    pages = max(1, ceil(total / size))
    if not rows and total:
        rows = session.execute(query.offset((pages - 1) * size)).all()
    return rows, total, min(page, pages), pages
