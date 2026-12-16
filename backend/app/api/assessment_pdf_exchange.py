"""Owner-reviewed clinical PDF exchange with current-record guards and atomic draft imports."""

import base64
import hashlib
import json
import os
import subprocess
import sys
from dataclasses import dataclass
from uuid import UUID, uuid4

from sqlalchemy import select, text, tuple_

from app.api import assessments
from app.api.assessment_pdf_schemas import (
    PdfExportResult,
    PdfFile,
    PdfImportResult,
    PdfOriginalPage,
    PdfReviewResult,
)
from app.assessment_pdf import MAX_PDF_BYTES, create_pdf
from app.assessment_persistence import create_assessment, save_assessment
from app.assessment_validation import validate_answers
from app.auth.errors import AuthError
from app.authorization import conflict, unavailable
from app.models.assessment_pdf import (
    AssessmentPdfExport,
    AssessmentPdfImport,
    AssessmentPdfOriginal,
)
from app.models.assessments import AssessmentFormVersion, ClientAssessment, ClientAssessmentRevision


def digest(value):
    return hashlib.sha256(
        json.dumps(value, sort_keys=True, separators=(",", ":")).encode()
    ).hexdigest()


def invalid():
    return AuthError(
        "invalid_assessment_pdf",
        "Use the original digitally filled forms for this client, with unchanged filenames. "
        "Scanned, flattened, altered or conflicting forms cannot be imported.",
        422,
    )


def current_records(session, person_id):
    rows = session.execute(
        select(ClientAssessment, ClientAssessmentRevision)
        .join(
            ClientAssessmentRevision,
            (
                (ClientAssessmentRevision.assessment_id == ClientAssessment.id)
                & (ClientAssessmentRevision.revision == ClientAssessment.version)
            ),
        )
        .where(ClientAssessment.client_person_id == person_id)
        .order_by(ClientAssessment.created_at, ClientAssessment.id)
    ).all()
    return {record.form_id: (record, revision) for record, revision in rows}


def form_versions(session, versions):
    versions = set(versions)
    table = AssessmentFormVersion
    rows = session.scalars(select(table).where(tuple_(table.form_id, table.version).in_(versions)))
    return {(row.form_id, row.version): row for row in rows}


@dataclass(frozen=True)
class PreparedExport:
    export_id: UUID
    person_id: UUID
    manifest: dict
    forms: dict[str, AssessmentFormVersion]


def prepare_export(session, principal, person_id, key, body):
    """Commit the authorized snapshot and its audit together, including on first use."""
    principal.owner()
    person = assessments.person_record(session, principal, person_id, write=True)
    previous = session.scalar(
        select(AssessmentPdfExport).where(
            AssessmentPdfExport.actor_id == principal.user_id,
            AssessmentPdfExport.request_key == key,
        )
    )
    if previous:
        if (
            previous.person_id != person_id
            or previous.manifest["personVersion"] != body.expectedPersonVersion
        ):
            raise conflict()
        record = previous
        catalogue = form_versions(
            session, [(key, meta["version"]) for key, meta in record.manifest["forms"].items()]
        )
    else:
        if person.version != body.expectedPersonVersion:
            raise conflict()
        forms = session.scalars(
            select(AssessmentFormVersion).order_by(AssessmentFormVersion.form_id)
        ).all()
        catalogue = {(row.form_id, row.version): row for row in forms}
        current = current_records(session, person_id)
        day = session.scalar(text("SELECT (clock_timestamp() AT TIME ZONE 'Asia/Singapore')::date"))
        record = AssessmentPdfExport(
            id=uuid4(),
            person_id=person_id,
            request_key=key,
            actor_id=principal.user_id,
            actor_name=principal.name,
            manifest={
                "personVersion": person.version,
                "headers": {
                    "$name": person.name,
                    "$birthday": person.birthday.strftime("%d %m %Y") if person.birthday else "",
                    "$date": day.strftime("%d %m %Y"),
                },
                "forms": {
                    f.form_id: {
                        "version": f.version,
                        "source": f.source_sha256,
                        "filename": f.source_filename,
                        "answers": current[f.form_id][1].answers if f.form_id in current else {},
                    }
                    for f in forms
                },
            },
        )
        session.add(record)
        session.flush()
        assessments.audit(session, principal, person_id, "list")
    # Resolve every required immutable version before committing the receipt.
    selected = {
        form_id: catalogue[form_id, snapshot["version"]]
        for form_id, snapshot in record.manifest["forms"].items()
    }
    return PreparedExport(record.id, person_id, record.manifest, selected)


def render_export(prepared: PreparedExport):
    """Build files from the snapshot without holding a DB connection or authority locks."""
    files = []
    for form_id, snapshot in prepared.manifest["forms"].items():
        form = prepared.forms[form_id]
        identity = {
            "exportId": str(prepared.export_id),
            "personId": str(prepared.person_id),
            "formId": form_id,
            "formVersion": form.version,
            "sourceSha256": snapshot["source"],
        }
        files.append(
            {
                "filename": snapshot["filename"],
                "content": base64.b64encode(
                    create_pdf(
                        form,
                        identity,
                        prepared.manifest["headers"],
                        snapshot["answers"],
                    )
                ).decode(),
            }
        )
    return PdfExportResult(exportId=prepared.export_id, files=files)


def parse_files(files):
    try:
        originals = [base64.b64decode(file.content, validate=True) for file in files]
        if any(not 1 <= len(raw) <= MAX_PDF_BYTES for raw in originals):
            raise ValueError()
        environment = {
            key: os.environ[key] for key in ("PYTHONHOME", "LD_LIBRARY_PATH") if key in os.environ
        }
        result = subprocess.run(
            [sys.executable, "-m", "app.assessment_pdf_worker"],
            input=b"".join(len(raw).to_bytes(4, "big") + raw for raw in originals),
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            timeout=5,
            check=True,
            env=environment,
        )
        decoded = json.loads(result.stdout)
        if not isinstance(decoded, list) or len(decoded) != len(files):
            raise ValueError()
        return list(zip(files, originals, decoded, strict=True))
    except (ValueError, OSError, subprocess.SubprocessError):
        raise invalid() from None


def review(session, principal, person_id, body):
    principal.owner()
    person = assessments.person_record(session, principal, person_id, write=True)
    return reviewed_files(session, person, person_id, body)


def reviewed_files(session, person, person_id, body):
    if not person.birthday:
        raise AuthError(
            "birthday_required", "Add the client's date of birth before importing forms.", 422
        )
    records = current_records(session, person_id)
    rows, prepared, seen, fingerprints = [], [], set(), []
    if sum(len(file.content) for file in body.files) > 4 * 1024 * 1024:
        raise invalid()
    parsed = parse_files(body.files)
    try:
        ids = {UUID(data["identity"]["exportId"]) for _, _, data in parsed}
    except (TypeError, KeyError, ValueError, AttributeError):
        raise invalid() from None
    exports = {
        row.id: row
        for row in session.scalars(
            select(AssessmentPdfExport).where(
                AssessmentPdfExport.person_id == person_id, AssessmentPdfExport.id.in_(ids)
            )
        )
    }
    # Load definitions only for submitted forms. Derive version numbers
    # from the scoped immutable export, never from untrusted PDF strings.
    try:
        versions = set()
        for _, _, data in parsed:
            identity = data["identity"]
            record = exports[UUID(identity["exportId"])]
            name = identity["formId"]
            versions.add((name, record.manifest["forms"][name]["version"]))
    except (TypeError, KeyError, ValueError, AttributeError):
        raise invalid() from None
    catalogue = form_versions(session, versions)
    for file, raw, decoded in parsed:
        try:
            identity, answers = decoded["identity"], decoded["answers"]
            export_record = exports.get(UUID(identity["exportId"]))
            form_id = identity["formId"]
            if (
                export_record is None
                or export_record.person_id != person_id
                or identity["personId"] != str(person_id)
            ):
                raise ValueError()
            exported = export_record.manifest["forms"][form_id]
            if form_id in seen or (
                file.filename,
                identity["formVersion"],
                identity["sourceSha256"],
            ) != (
                exported["filename"],
                exported["version"],
                exported["source"],
            ):
                raise ValueError()
            seen.add(form_id)
            form = catalogue[form_id, exported["version"]]
            for name, value in answers.items():
                if form.definition["fields"][name]["type"] == "number":
                    answers[name] = float(value)
            answers = validate_answers(answers, form.definition, completed=False)
        except (ValueError, TypeError, KeyError, AttributeError):
            raise invalid() from None
        record, revision = records.get(form_id, (None, None))
        existing = revision.answers if revision else {}
        changes = {name: value for name, value in answers.items() if existing.get(name) != value}
        blocked = revision is not None and revision.status != "draft" and bool(changes)
        status = "blocked" if blocked else "draft" if changes else "blank"
        if blocked:
            reason = (
                "This form is completed. Open it, choose Edit, then Complete to save changes."
                if revision.status == "completed"
                else "This form is void. Remove it from the import."
            )
        elif changes:
            reason = "Blank fields preserve existing answers; imported answers remain a draft."
        else:
            reason = "No new answers. The original will be retained without changing the form."
        rows.append(
            {
                "filename": file.filename,
                "formId": form_id,
                "title": form.title,
                "status": status,
                "changes": changes,
                "reason": reason,
            }
        )
        sha256 = hashlib.sha256(raw).hexdigest()
        fingerprints.append(
            [
                file.filename,
                sha256,
                str(record.id) if record else None,
                record.version if record else None,
            ]
        )
        prepared.append(
            (file.filename, raw, sha256, export_record.id, form, record, revision, changes)
        )
    expected = digest(
        {"person": str(person_id), "version": person.version, "files": fingerprints, "rows": rows}
    )
    return PdfReviewResult(expected=expected, rows=rows), prepared


def save(session, principal, person_id, key, body):
    principal.owner()
    person = assessments.person_record(session, principal, person_id, write=True)
    request_digest = digest({"person": str(person_id), "body": body.model_dump(mode="json")})
    previous = session.scalar(
        select(AssessmentPdfImport).where(
            AssessmentPdfImport.actor_id == principal.user_id,
            AssessmentPdfImport.request_key == key,
        )
    )
    if previous:
        if previous.request_sha256 != request_digest:
            raise conflict()
        return PdfImportResult.model_validate(previous.result)
    result, prepared = reviewed_files(session, person, person_id, body)
    if result.expected != body.expected or any(row.status == "blocked" for row in result.rows):
        raise conflict()
    import_id, saved, retained = uuid4(), [], []
    day = session.scalar(text("SELECT (clock_timestamp() AT TIME ZONE 'Asia/Singapore')::date"))
    originals = []
    for filename, raw, sha256, export_id, form, record, revision, changes in prepared:
        if changes:
            if record:
                revision = save_assessment(
                    session,
                    record.id,
                    record.version,
                    principal.user_id,
                    revision.assessment_date,
                    {**revision.answers, **changes},
                    event="draft",
                )
            else:
                revision = create_assessment(
                    session, person_id, form.form_id, form.version, principal.user_id, day, changes
                )
            saved.append(form.form_id)
            assessments.audit(session, principal, person_id, "save", revision.assessment_id)
        retained.append(filename)
        originals.append(
            AssessmentPdfOriginal(
                import_id=import_id,
                export_id=export_id,
                revision_id=revision.id if revision else None,
                filename=filename,
                sha256=sha256,
                content=raw,
            )
        )
    outcome = PdfImportResult(importId=import_id, saved=saved, retained=retained)
    session.add(
        AssessmentPdfImport(
            id=import_id,
            person_id=person_id,
            request_key=key,
            request_sha256=request_digest,
            actor_id=principal.user_id,
            actor_name=principal.name,
            result=outcome.model_dump(mode="json"),
        )
    )
    session.flush()
    session.add_all(originals)
    return outcome


def receipt(session, principal, key):
    principal.owner()
    found = session.scalar(
        select(AssessmentPdfImport).where(
            AssessmentPdfImport.actor_id == principal.user_id,
            AssessmentPdfImport.request_key == key,
        )
    )
    if found is None:
        raise unavailable()
    assessments.person_record(session, principal, found.person_id)
    return PdfImportResult.model_validate(found.result)


def originals(session, principal, person_id, offset):
    principal.owner()
    assessments.person_record(session, principal, person_id)
    rows = session.execute(
        select(
            AssessmentPdfOriginal.id,
            AssessmentPdfOriginal.filename,
            AssessmentPdfOriginal.created_at,
        )
        .join(AssessmentPdfImport)
        .where(AssessmentPdfImport.person_id == person_id)
        .order_by(AssessmentPdfOriginal.created_at.desc(), AssessmentPdfOriginal.id.desc())
        .offset(offset)
        .limit(26)
    ).all()
    assessments.audit(session, principal, person_id, "history")
    return PdfOriginalPage(
        items=[
            {"id": row.id, "filename": row.filename, "createdAt": row.created_at}
            for row in rows[:25]
        ],
        offset=offset,
        hasMore=len(rows) > 25,
    )


def original(session, principal, identity):
    principal.owner()
    found = session.get(AssessmentPdfOriginal, identity)
    if found is None:
        raise unavailable()
    imported = session.get(AssessmentPdfImport, found.import_id)
    assessments.person_record(session, principal, imported.person_id)
    assessments.audit(session, principal, imported.person_id, "view")
    if hashlib.sha256(found.content).hexdigest() != found.sha256:
        raise conflict()
    return PdfFile(filename=found.filename, content=base64.b64encode(found.content).decode())
