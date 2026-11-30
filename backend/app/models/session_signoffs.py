"""Immutable client and assigned-trainer signatures bound to reviewed session content."""

from uuid import UUID

from sqlalchemy import CheckConstraint, ForeignKey, LargeBinary, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base
from app.models.common import ActorEvidence, Record, choices


class SessionSignoff(ActorEvidence, Record, Base):
    __tablename__ = "session_signoffs"
    __table_args__ = (
        UniqueConstraint("actor_id", "request_key"),
        choices("kind", "client", "trainer"),
        CheckConstraint("content_sha256 ~ '^[0-9a-f]{64}$'", name="content_digest"),
        CheckConstraint("request_sha256 ~ '^[0-9a-f]{64}$'", name="request_digest"),
        CheckConstraint("signature_sha256 ~ '^[0-9a-f]{64}$'", name="signature_digest"),
        CheckConstraint("octet_length(signature) BETWEEN 1 AND 1000000", name="signature_size"),
        CheckConstraint("length(btrim(signer_name)) > 0", name="signer_required"),
    )
    session_id: Mapped[UUID] = mapped_column(ForeignKey("training_sessions.id"), index=True)
    trainer_id: Mapped[UUID] = mapped_column(ForeignKey("trainers.id"))
    request_key: Mapped[UUID] = mapped_column()
    request_sha256: Mapped[str] = mapped_column(String(64))
    content_sha256: Mapped[str] = mapped_column(String(64))
    kind: Mapped[str] = mapped_column(String(16))
    signer_name: Mapped[str] = mapped_column(String(200))
    signature: Mapped[bytes] = mapped_column(LargeBinary)
    signature_sha256: Mapped[str] = mapped_column(String(64))
