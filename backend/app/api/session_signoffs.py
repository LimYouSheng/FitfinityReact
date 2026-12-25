"""Save independently authenticated signatures without consuming package credit."""

import hashlib
import json
from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import Field, StrictStr, model_validator
from sqlalchemy import select

from app.api.schemas import Contract
from app.api.validation import valid_text
from app.auth.errors import AuthError
from app.authorization import conflict, session_record, unavailable
from app.models.session_signoffs import SessionSignoff
from app.persistence import signature_evidence


class SaveSignoff(Contract):
    expected: StrictStr = Field(pattern=r"^[0-9a-f]{64}$")
    kind: Literal["client", "trainer"]
    signerName: StrictStr = Field(min_length=1, max_length=200)
    signature: list

    @model_validator(mode="after")
    def validate_signature(self):
        if not valid_text(self.signerName, 200, required=True):
            raise ValueError("Enter the signer name")
        self.signerName = self.signerName.strip()
        signature_evidence(self.signature)
        return self


class SignoffRead(Contract):
    id: UUID
    kind: Literal["client", "trainer"]
    signerName: str
    signature: list
    contentSha256: str
    recordedAt: datetime
    recordedBy: UUID


def project(row):
    """Verify retained evidence before returning it to an authorized reader."""
    if hashlib.sha256(row.signature).hexdigest() != row.signature_sha256:
        raise AuthError("session_evidence", "The signature could not be verified.", 503)
    return SignoffRead(
        id=row.id,
        kind=row.kind,
        signerName=row.signer_name,
        signature=json.loads(row.signature),
        contentSha256=row.content_sha256,
        recordedAt=row.created_at,
        recordedBy=row.actor_id,
    )


def current(session, booking, content_sha256):
    """Only signatures of the current content and assigned trainer satisfy completion."""
    rows = session.scalars(
        select(SessionSignoff)
        .where(
            SessionSignoff.session_id == booking.id,
            SessionSignoff.trainer_id == booking.trainer_id,
            SessionSignoff.content_sha256 == content_sha256,
        )
        .order_by(SessionSignoff.created_at, SessionSignoff.id)
    )
    return {row.kind: row for row in rows}


def receipt(session, principal, key):
    row = session.scalar(
        select(SessionSignoff).where(
            SessionSignoff.actor_id == principal.user_id, SessionSignoff.request_key == key
        )
    )
    if row is None:
        raise unavailable()
    return row


def reconcile(session, principal, key):
    row = receipt(session, principal, key)
    session_record(session, principal, row.session_id)
    return project(row)


def save(session, principal, identity, key, body, *, inspected=None):
    """Bind each signature to the reviewed content; reject changed retries and proxy PT signing."""
    from app.api.session_acknowledgements import inspect

    digest = hashlib.sha256(
        json.dumps({"session": str(identity), **body.model_dump()}, sort_keys=True).encode()
    ).hexdigest()
    previous = session.scalar(
        select(SessionSignoff).where(
            SessionSignoff.actor_id == principal.user_id, SessionSignoff.request_key == key
        )
    )
    if previous:
        session_record(session, principal, identity)
        if previous.request_sha256 != digest:
            raise AuthError("idempotency_conflict", "Check the original signature.", 409)
        return project(previous)
    # Completion already holds this exact review and content lock.
    viewed, booking, outcome, _, current_signatures = inspected or inspect(
        session, principal, identity, signing=True
    )
    if body.kind == "client" and "client" in current_signatures:
        raise conflict()
    if viewed.expected != body.expected:
        raise conflict()
    if body.kind == "trainer" and (
        principal.role != "trainer" or principal.trainer_id != booking.trainer_id
    ):
        raise AuthError("forbidden", "Only the assigned trainer can sign off this session.", 403)
    payload, signature_hash = signature_evidence(body.signature)
    row = SessionSignoff(
        session_id=identity,
        trainer_id=booking.trainer_id,
        actor_id=principal.user_id,
        actor_name=principal.name,
        request_key=key,
        request_sha256=digest,
        content_sha256=outcome.expected,
        kind=body.kind,
        signer_name=principal.name if body.kind == "trainer" else body.signerName,
        signature=payload,
        signature_sha256=signature_hash,
    )
    session.add(row)
    session.flush()
    return project(row)
