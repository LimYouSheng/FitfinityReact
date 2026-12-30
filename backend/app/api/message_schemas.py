"""Personal messages expose only this recipient's read state, never other readers."""

from datetime import date, datetime, time
from typing import Literal
from uuid import UUID

from pydantic import Field, StrictBool, StrictInt

from app.api.schemas import Contract, EndClock


class MessageReadState(Contract):
    id: UUID
    version: StrictInt = Field(ge=0)
    read: StrictBool
    readAt: datetime | None


class SaveMessageRead(Contract):
    expectedVersion: StrictInt = Field(ge=0)
    read: StrictBool


class MessageRequestSlot(Contract):
    side: Literal["old", "new"]
    slot_identity: UUID
    weekday: int = Field(ge=0, le=6)
    starts_at: time
    ends_at: EndClock


class RequestResolutionActor(Contract):
    id: UUID
    name: str


class MessageRequest(Contract):
    id: UUID
    version: int
    kind: Literal[
        "session_time",
        "session_trainer",
        "session_postpone",
        "fixed_weekly_schedule",
        "trainer_availability",
    ]
    status: Literal["pending", "approved", "rejected", "cancelled", "superseded"]
    trainer_id: UUID
    client_id: UUID | None
    purchase_id: UUID | None
    session_id: UUID | None
    expected_version: int
    replacement_trainer_id: UUID | None
    old_date: date | None
    old_start: time | None
    old_end: EndClock | None
    new_date: date | None
    new_start: time | None
    new_end: EndClock | None
    resolved_at: datetime | None
    resolution_note: str
    resolved_by: RequestResolutionActor | None = None
    slots: list[MessageRequestSlot]


class DismissalActor(Contract):
    id: UUID
    name: str


class DismissalEvidence(Contract):
    at: datetime
    by: DismissalActor


class RenewalState(Contract):
    id: UUID
    renewalStatus: Literal["removed", "renewed"]
    renewalDismissal: DismissalEvidence | None


class DismissRenewal(Contract):
    expectedClientVersion: StrictInt = Field(ge=1)


class MessageUndoEvidence(Contract):
    id: UUID
    count: int
    expiresAt: datetime
    status: Literal["available", "undone", "expired"]
    kind: Literal["package_deletion"] = "package_deletion"
    notice: str | None = None


class PersonalMessage(MessageReadState):
    undo: MessageUndoEvidence | None = None
    reversedAt: datetime | None = None
    recipientUserId: UUID
    kind: str
    title: str
    body: str
    createdAt: datetime
    actorId: UUID
    actorName: str
    clientId: UUID | None
    purchaseId: UUID | None
    sessionId: UUID | None
    trainerId: UUID | None
    requestId: UUID | None
    exerciseId: UUID | None
    packageId: UUID | None
    contentId: UUID | None
    remunerationCycle: str | None
    request: MessageRequest | None
    renewalStatus: Literal["active", "renewed", "removed"] | None
    renewalDismissal: DismissalEvidence | None
