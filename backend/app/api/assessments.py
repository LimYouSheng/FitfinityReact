"""Assignment-scoped assessment use cases. Outer authenticated transaction owns atomicity."""

import hashlib
import json
from functools import wraps
from uuid import UUID

from sqlalchemy import select, text

from app.api.admin_supervision import supervised, supervised_recovery
from app.api.client_details import notify_saved
from app.api.intake import completed_form_count
from app.api.schemas import (
    AssessmentRevision,
    ClientAssessmentRecords,
    NewAssessment,
    PersonAssessmentRecords,
    SaveAssessment,
)
from app.assessment_persistence import create_assessment, save_assessment
from app.auth.errors import AuthError
from app.authorization import (
    assigned_client,
    conflict,
    profile_reader,
    require_form_exchange,
    require_form_read,
    unavailable,
)
from app.models.api import ApiReceipt, AssessmentAccess
from app.models.assessments import ClientAssessment, ClientAssessmentRevision
from app.models.people import Client, ClientPerson
from app.persistence import PersistenceConflict


def person_record(session, principal, person_id, *, write=False, exchange=False):
    if exchange or write:
        require_form_exchange(session, principal)
    else:
        require_form_read(session, principal)
    found = session.get(ClientPerson, person_id)
    if found is None:
        raise unavailable()
    assigned_client(session, principal, found.client_id, write=write)
    return session.scalar(
        select(ClientPerson)
        .where(ClientPerson.id == person_id)
        .with_for_update(read=not write)
        .execution_options(populate_existing=True)
    )


def assessment_record(session, principal, identity, *, write=False):
    require_form_read(session, principal)
    found = session.get(ClientAssessment, identity)
    if found is None:
        raise unavailable()
    person = person_record(session, principal, found.client_person_id, write=write)
    record = session.scalar(
        select(ClientAssessment)
        .where(ClientAssessment.id == identity)
        .with_for_update(read=not write)
        .execution_options(populate_existing=True)
    )
    return person, record


def audit(session, principal, person_id, action, assessment_id=None):
    session.add(
        AssessmentAccess(
            client_person_id=person_id,
            action=action,
            assessment_id=assessment_id,
            actor_id=principal.user_id,
            actor_name=principal.name,
        )
    )


def replay(session, principal, key: UUID, operation, target, body):
    # The auth-account lock serializes one actor's requests before checking this unique key.
    values = body.model_dump(mode="json")
    # Preserve hashes of existing receipts created before these optional review fields existed.
    for field in ("previousAssessmentId", "expectedPreviousVersion", "expectedClientId"):
        if values.get(field) is None:
            values.pop(field, None)
    if operation == "assessment_save" and values.get("expectedPersonVersion") is None:
        values.pop("expectedPersonVersion", None)
    payload = json.dumps(
        {"operation": operation, "target": str(target), "body": values},
        sort_keys=True,
        separators=(",", ":"),
        allow_nan=False,
    )
    digest = hashlib.sha256(payload.encode("utf-8")).hexdigest()
    receipt = session.scalar(
        select(ApiReceipt).where(
            ApiReceipt.actor_id == principal.user_id, ApiReceipt.request_key == key
        )
    )
    if receipt and (receipt.operation != operation or receipt.request_sha256 != digest):
        raise AuthError(
            "idempotency_conflict", "This request key was already used for another request.", 409
        )
    return receipt, digest


def remember(session, principal, key, operation, digest, revision):
    session.add(
        ApiReceipt(
            request_key=key,
            operation=operation,
            request_sha256=digest,
            revision_id=revision.id,
            actor_id=principal.user_id,
            actor_name=principal.name,
        )
    )
    return AssessmentRevision.model_validate(revision)


def safe_answers(fn):
    @wraps(fn)
    def run(*args, **kwargs):
        try:
            return fn(*args, **kwargs)
        except PersistenceConflict:
            raise conflict() from None
        except (ValueError, UnicodeError):
            raise AuthError("validation_error", "Request validation failed.", 422) from None

    return run


def receipt(session, principal, key):
    principal.operations()
    return session.scalar(
        select(ApiReceipt).where(
            ApiReceipt.actor_id == principal.user_id, ApiReceipt.request_key == key
        )
    )


@supervised("assessments", "assessment.create", NewAssessment, receipt=receipt, target="person_id")
@safe_answers
def create(session, principal, person_id, key, body):
    person = person_record(session, principal, person_id, write=True)
    previous, digest = replay(session, principal, key, "assessment_create", person_id, body)
    if previous:
        revision = session.get(ClientAssessmentRevision, previous.revision_id)
        audit(session, principal, person_id, "replay", revision.assessment_id)
        return AssessmentRevision.model_validate(revision)
    if person.version != body.expectedPersonVersion or (
        body.expectedClientId is not None and person.client_id != body.expectedClientId
    ):
        raise conflict()
    previous_occasion = session.scalar(
        select(ClientAssessment)
        .where(
            ClientAssessment.client_person_id == person_id, ClientAssessment.form_id == body.formId
        )
        .order_by(ClientAssessment.created_at.desc(), ClientAssessment.id.desc())
        .limit(1)
    )
    if previous_occasion:
        if body.previousAssessmentId is None:
            raise AuthError(
                "assessment_exists", "This form already has a record. Open its saved history.", 409
            )
        previous_revision = session.scalar(
            select(ClientAssessmentRevision).where(
                ClientAssessmentRevision.assessment_id == previous_occasion.id,
                ClientAssessmentRevision.revision == previous_occasion.version,
            )
        )
        if (
            previous_occasion.id != body.previousAssessmentId
            or previous_occasion.version != body.expectedPreviousVersion
            or previous_revision.status == "draft"
        ):
            raise conflict()
    elif body.previousAssessmentId is not None:
        raise conflict()
    day = session.scalar(text("SELECT (clock_timestamp() AT TIME ZONE 'Asia/Singapore')::date"))
    revision = create_assessment(
        session, person_id, body.formId, body.formVersion, principal.user_id, day, body.answers
    )
    if body.event == "completed":
        revision = save_assessment(
            session,
            revision.assessment_id,
            revision.revision,
            principal.user_id,
            day,
            body.answers,
            event="completed",
        )
    if body.event == "completed":
        notify_form(session, principal, person, body.formId, previous_occasion is None)
    audit(session, principal, person_id, "create", revision.assessment_id)
    return remember(session, principal, key, "assessment_create", digest, revision)


@supervised(
    "assessments", "assessment.save", SaveAssessment, receipt=receipt, target="assessment_id"
)
@safe_answers
def save(session, principal, assessment_id, key, body):
    person, record = assessment_record(session, principal, assessment_id, write=True)
    previous, digest = replay(session, principal, key, "assessment_save", assessment_id, body)
    if previous:
        audit(session, principal, person.id, "replay", assessment_id)
        return AssessmentRevision.model_validate(
            session.get(ClientAssessmentRevision, previous.revision_id)
        )
    if body.expectedPersonVersion is not None and person.version != body.expectedPersonVersion:
        raise conflict()
    if body.expectedClientId is not None and person.client_id != body.expectedClientId:
        raise conflict()
    # Stamp completion with the business date. Draft saves and voids retain the original date.
    day = session.scalar(
        text("SELECT (clock_timestamp() AT TIME ZONE 'Asia/Singapore')::date")
        if body.event in {"completed", "correction"}
        else select(ClientAssessmentRevision.assessment_date).where(
            ClientAssessmentRevision.assessment_id == record.id,
            ClientAssessmentRevision.revision == record.version,
        )
    )
    revision = save_assessment(
        session,
        record.id,
        body.expectedVersion,
        principal.user_id,
        day,
        body.answers,
        event=body.event,
        reason=body.reason,
    )
    if body.event in ("completed", "correction"):
        notify_form(session, principal, person, record.form_id, body.event == "completed")
    audit(session, principal, person.id, "save", record.id)
    return remember(session, principal, key, "assessment_save", digest, revision)


@supervised_recovery("assessment.create", "assessment.save")
def reconcile(session, principal, key):
    require_form_exchange(session, principal)
    # authorized_transaction holds this actor's auth-account lock, serializing writes and reads.
    previous = session.scalar(
        select(ApiReceipt).where(
            ApiReceipt.actor_id == principal.user_id,
            ApiReceipt.request_key == key,
        )
    )
    if previous is None:
        raise unavailable()
    revision = session.get(ClientAssessmentRevision, previous.revision_id)
    person, record = assessment_record(session, principal, revision.assessment_id)
    audit(session, principal, person.id, "replay", record.id)
    return AssessmentRevision.model_validate(revision)


def current_records(session, principal, client_id):
    require_form_read(session, principal)
    client = profile_reader(session, principal, client_id, forms=True)
    people = session.scalars(
        select(ClientPerson)
        .where(
            ClientPerson.client_id == client_id,
        )
        .order_by(ClientPerson.position)
        .with_for_update(read=True)
    ).all()
    latest = latest_revisions(session, [person.id for person in people])
    day = session.scalar(text("SELECT (clock_timestamp() AT TIME ZONE 'Asia/Singapore')::date"))
    return project_records(session, principal, client, people, latest, day)


def latest_revisions(session, person_ids):
    # A correction to an older occasion must never displace the newest occasion.
    records = {key: [] for key in person_ids}
    if not records:
        return records
    person = ClientAssessment.client_person_id
    for person_id, revision in session.execute(
        select(person, ClientAssessmentRevision)
        .join_from(
            ClientAssessment,
            ClientAssessmentRevision,
            (ClientAssessment.id == ClientAssessmentRevision.assessment_id)
            & (ClientAssessment.version == ClientAssessmentRevision.revision),
        )
        .where(person.in_(person_ids))
        .distinct(person, ClientAssessment.form_id)
        .order_by(
            person,
            ClientAssessment.form_id,
            ClientAssessment.created_at.desc(),
            ClientAssessment.id.desc(),
        )
    ):
        records[person_id].append(revision)
    return records


def project_records(session, principal, client, people, latest, day):
    # Managers batch this projection. Trainer reads are authorized per client.
    if not principal.manages_operations:
        require_form_read(session, principal)
        profile_reader(session, principal, client.id, forms=True)
    result = []
    for person in people:
        records = latest[person.id]
        audit(session, principal, person.id, "list")
        result.append(
            PersonAssessmentRecords(
                id=person.id,
                version=person.version,
                records=[AssessmentRevision.model_validate(record) for record in records],
            )
        )
    return ClientAssessmentRecords(
        id=client.id, version=client.version, businessDate=day, people=result
    )


def notify_form(session, principal, person, form, completion):
    session.flush()
    client = session.get(Client, person.client_id)
    complete = completion and not session.scalar(
        select(ClientPerson.id)
        .where(ClientPerson.client_id == client.id, completed_form_count() < 11)
        .limit(1)
    )
    name = str(form).replace("_", " ").replace("-", " ").title()
    text = (
        "All required health forms completed"
        if complete
        else f"Health form completed · {name}"
        if completion
        else f"Assessment recorded · {name}"
    )
    notify_saved(session, principal, client, text, kind="health_update", management=complete)
