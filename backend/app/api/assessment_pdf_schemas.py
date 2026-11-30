"""Bounded clinical PDF exchange contracts; originals are never supplied in directory data."""

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import Field, StrictInt

from app.api.schemas import Contract


class PdfFile(Contract):
    filename: str = Field(min_length=1, max_length=200, pattern=r"^[A-Za-z0-9_.-]+\.pdf$")
    content: str = Field(min_length=1, max_length=2796204)


class PdfExportBody(Contract):
    expectedPersonVersion: StrictInt = Field(ge=1)


class PdfExportResult(Contract):
    exportId: UUID
    files: list[PdfFile]


class PdfReviewBody(Contract):
    files: list[PdfFile] = Field(min_length=1, max_length=11)


class PdfReviewRow(Contract):
    filename: str
    formId: str
    title: str
    status: Literal["blank", "draft", "blocked"]
    changes: dict[str, str | int | float]
    reason: str


class PdfReviewResult(Contract):
    expected: str = Field(pattern=r"^[0-9a-f]{64}$")
    rows: list[PdfReviewRow]


class PdfImportBody(PdfReviewBody):
    expected: str = Field(pattern=r"^[0-9a-f]{64}$")


class PdfImportResult(Contract):
    importId: UUID
    saved: list[str]
    retained: list[str]


class PdfOriginalSummary(Contract):
    id: UUID
    filename: str
    createdAt: datetime


class PdfOriginalPage(Contract):
    items: list[PdfOriginalSummary]
    offset: int
    hasMore: bool
