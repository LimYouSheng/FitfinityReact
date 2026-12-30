"""Bounded connections and explicit transactions; no startup migrations or create_all."""

import time
from collections.abc import Iterator
from contextlib import contextmanager

from sqlalchemy import MetaData, create_engine, event
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.config import Settings
from app.postgres_time import configure_schedule_times


class Base(DeclarativeBase):
    metadata = MetaData(
        naming_convention={
            "ix": "ix_%(column_0_label)s",
            "uq": "uq_%(table_name)s_%(column_0_N_name)s",
            "ck": "ck_%(table_name)s_%(constraint_name)s",
            "fk": "fk_%(table_name)s_%(column_0_N_name)s_%(referred_table_name)s",
            "pk": "pk_%(table_name)s",
        }
    )


class Database:
    def __init__(self, settings: Settings):
        self.engine = create_engine(
            settings.database_url.get_secret_value(),
            pool_size=settings.db_pool_size,
            max_overflow=0,
            pool_timeout=settings.db_pool_timeout_seconds,
            pool_recycle=settings.db_pool_recycle_seconds,
            pool_pre_ping=True,
            hide_parameters=True,
            connect_args={
                "connect_timeout": settings.db_connect_timeout_seconds,
                "options": (
                    f"-c statement_timeout={settings.db_statement_timeout_ms} "
                    "-c lock_timeout=1000 -c idle_in_transaction_session_timeout=5000 "
                    "-c timezone=UTC"
                ),
            },
        )
        event.listen(self.engine, "connect", configure_schedule_times)
        from app.message_socket import MessageSocket
        from app.push_delivery import setup

        self.socket = (
            MessageSocket(settings.message_socket_api_id, settings.aws_region)
            if settings.message_socket_api_id and settings.auth_enabled
            else None
        )
        setup(self, settings)
        self.sessions = sessionmaker(
            bind=self.engine,
            expire_on_commit=False,
            info={
                "push_configured": bool(self.push),
                "transactional_email_enabled": settings.transactional_email_enabled,
            },
        )

    @contextmanager
    def transaction(self) -> Iterator[Session]:
        # The outer application service owns atomicity; repositories must not commit independently.
        from app.message_socket import observe
        from app.push_delivery import capture, dispatch

        with self.sessions.begin() as session:
            if self.socket:
                event.listen(session, "after_flush", observe)
            yield session
            batch = capture(session, self.push_hours)
        ids = session.info.get("socket_messages")
        activity = session.info.get("socket_activity", ())
        if self.socket and (ids or activity):
            self.socket.notify(self, ids or (), activity)
        deadline = time.monotonic() + 5
        if batch:
            dispatch(self, batch, deadline)

    def close(self) -> None:
        if self.socket:
            self.socket.client.close()
        self.engine.dispose()
