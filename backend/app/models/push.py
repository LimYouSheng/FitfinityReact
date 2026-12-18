"""An encrypted browser capability belongs to exactly one live staff session."""

from uuid import UUID

from sqlalchemy import Boolean, CheckConstraint, ForeignKey, LargeBinary, String
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class PushDevice(Base):
    __tablename__ = "push_devices"
    endpoint_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    session_id: Mapped[UUID] = mapped_column(
        ForeignKey("auth_sessions.id", ondelete="CASCADE"), index=True
    )
    binding: Mapped[UUID] = mapped_column(unique=True)
    sealed: Mapped[bytes] = mapped_column(LargeBinary)


class PushPolicy(Base):
    __tablename__ = "push_policy"
    __table_args__ = (CheckConstraint("singleton", name="singleton"),)
    singleton: Mapped[bool] = mapped_column(Boolean, primary_key=True)
    enabled: Mapped[bool] = mapped_column(Boolean)
    events: Mapped[dict] = mapped_column(JSONB)
