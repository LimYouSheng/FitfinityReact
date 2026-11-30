"""Immutable PDF export bindings and original files retained with reviewed imports."""

from uuid import UUID

from sqlalchemy import CheckConstraint, ForeignKey, LargeBinary, String, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base
from app.models.common import ActorEvidence, Record


class AssessmentPdfExport(ActorEvidence, Record, Base):
    __tablename__ = "assessment_pdf_exports"
    __table_args__ = (UniqueConstraint("actor_id", "request_key"),)
    person_id: Mapped[UUID] = mapped_column(ForeignKey("client_people.id"), index=True)
    request_key: Mapped[UUID] = mapped_column()
    manifest: Mapped[dict] = mapped_column(JSONB)


class AssessmentPdfImport(ActorEvidence, Record, Base):
    __tablename__ = "assessment_pdf_imports"
    __table_args__ = (
        UniqueConstraint("actor_id", "request_key"),
        CheckConstraint("request_sha256 ~ '^[0-9a-f]{64}$'", name="request_digest"),
    )
    person_id: Mapped[UUID] = mapped_column(ForeignKey("client_people.id"), index=True)
    request_key: Mapped[UUID] = mapped_column()
    request_sha256: Mapped[str] = mapped_column(String(64))
    result: Mapped[dict] = mapped_column(JSONB)


class AssessmentPdfOriginal(Record, Base):
    __tablename__ = "assessment_pdf_originals"
    __table_args__ = (
        UniqueConstraint("import_id", "filename"),
        CheckConstraint("octet_length(content) BETWEEN 1 AND 2097152", name="pdf_size"),
        CheckConstraint("sha256 ~ '^[0-9a-f]{64}$'", name="pdf_digest"),
    )
    import_id: Mapped[UUID] = mapped_column(ForeignKey("assessment_pdf_imports.id"), index=True)
    export_id: Mapped[UUID] = mapped_column(ForeignKey("assessment_pdf_exports.id"))
    revision_id: Mapped[UUID | None] = mapped_column(ForeignKey("client_assessment_revisions.id"))
    filename: Mapped[str] = mapped_column(String(200))
    sha256: Mapped[str] = mapped_column(String(64))
    content: Mapped[bytes] = mapped_column(LargeBinary)
