"""Retry one complete private GET after a PostgreSQL snapshot serialization conflict."""

from functools import wraps

from sqlalchemy.exc import DBAPIError

from app.auth.errors import AuthError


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
