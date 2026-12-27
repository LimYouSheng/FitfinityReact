"""Exercise original-layout PDF round trips and real guarded clinical import transactions."""

import base64
import io
import json
import subprocess
from datetime import date
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
from uuid import uuid4

import pytest
from pypdf import PdfReader, PdfWriter
from pypdf.generic import DictionaryObject, NameObject, TextStringObject
from sqlalchemy import func, select

from app.api.assessment_pdf_exchange import export_headers, parse_files, validated_pdf_answers
from app.api.assessment_pdf_schemas import PdfFile
from app.api.intake import completed_form_count
from app.assessment_pdf import ASSETS, create_pdf, field_map, read_pdf
from app.assessment_validation import validate_answers
from app.models.assessment_pdf import AssessmentPdfExport, AssessmentPdfOriginal
from app.models.assessments import ClientAssessmentRevision
from app.models.people import ClientPerson, Trainer
from tests.request_budget import request_budget
from tests.test_admin_api import invitations as invitations
from tests.test_admin_approvals import identities as identities
from tests.test_staff_api import api as api
from tests.test_staff_api import create, trainer_login
from tests.test_staff_api import person_id as person_id

FORMS = json.loads(
    (Path(__file__).parents[1] / "migrations/definitions/20260921_assessments_v1.json").read_text()
)


def filled(file, form_id, answers):
    writer = PdfWriter(clone_from=io.BytesIO(base64.b64decode(file["content"])))
    values = {}
    for name, placement in field_map(form_id).items():
        if placement["id"] in answers:
            value = answers[placement["id"]]
            values[name] = (
                ("/Yes" if value == placement["value"] else "/Off")
                if placement["kind"] == "check"
                else str(value)
            )
    writer.update_page_form_field_values(None, values)
    stream = io.BytesIO()
    writer.write(stream)
    return {**file, "content": base64.b64encode(stream.getvalue()).decode()}


def sample_answers(form):
    definitions = form["definition"]["fields"]
    return {
        key: field["options"][0]
        if "options" in field
        else field["min"]
        if field["type"] == "number"
        else "Test answer"
        for key, field in definitions.items()
    }


def test_one_bounded_worker_preserves_all_eleven_filled_forms():
    export_id, person_id = str(uuid4()), str(uuid4())
    files, expected = [], []
    for form in FORMS:
        identity = dict(
            exportId=export_id,
            personId=person_id,
            formId=form["form_id"],
            formVersion=1,
            sourceSha256=form["source_sha256"],
        )
        answers = sample_answers(form)
        raw = create_pdf(SimpleNamespace(**form), identity, {"$name": "Client"}, answers)
        file = PdfFile(filename=form["source_filename"], content=base64.b64encode(raw).decode())
        files.append(file)
        expected.append(
            (file, raw, {"identity": identity, "answers": {k: str(v) for k, v in answers.items()}})
        )
    assert len(files) == 11
    assert sum(len(f.content) for f in files) <= 4 * 1024 * 1024
    with patch("app.api.assessment_pdf_exchange.subprocess.run", wraps=subprocess.run) as worker:
        assert parse_files(files) == expected
        worker.assert_called_once()
        assert worker.call_args.kwargs["timeout"] == 5


@pytest.mark.parametrize("form", FORMS, ids=lambda form: form["form_id"])
def test_all_original_templates_preserve_pages_autofill_and_field_identity(form):
    identity = {
        "exportId": str(uuid4()),
        "personId": str(uuid4()),
        "formId": form["form_id"],
        "formVersion": 1,
        "sourceSha256": form["source_sha256"],
    }
    person = SimpleNamespace(name="Synthetic Client", birthday=date(90, 2, 1))
    headers = export_headers(person, date(2026, 12, 25))
    raw = create_pdf(SimpleNamespace(**form), identity, headers, {})
    reader = PdfReader(io.BytesIO(raw))
    source = PdfReader(ASSETS / form["source_filename"])
    assert len(reader.pages) == len(source.pages)
    for actual, expected in zip(reader.pages, source.pages, strict=True):
        assert actual.get_contents().get_data() == expected.get_contents().get_data()
    fields = reader.get_fields()
    assert any(field.get("/V") == "01/02/0090" for field in fields.values())
    assert any(field.get("/V") == "Synthetic Client" for field in fields.values())
    widgets = {
        ref.get_object()["/T"]: ref.get_object()
        for page in reader.pages
        for ref in page.get("/Annots", [])
        if ref.get_object().get("/Subtype") == "/Widget"
    }
    # Programmatic writes can succeed on read-only fields that a client cannot type into.
    for name, item in field_map(form["form_id"]).items():
        read_only = bool(fields[name]["/Ff"] & 1)
        assert read_only == item["id"].startswith("$"), item["id"]
        if not read_only:
            widget = widgets[name]
            assert widget["/BS"]["/W"] > 0 and widget["/F"] == 4
            normal = widget["/AP"]["/N"]
            empty = normal["/Off"] if item["kind"] == "check" else normal
            assert b" RG " in empty.get_data()
    assert read_pdf(raw) == {"identity": identity, "answers": {}}
    answers = sample_answers(form)
    populated = create_pdf(SimpleNamespace(**form), identity, {"$name": "Client"}, answers)
    for page in PdfReader(io.BytesIO(populated)).pages:
        for ref in page.get("/Annots", []):
            widget = ref.get_object()
            if widget.get("/Subtype") != "/Widget":
                continue
            normal = widget["/AP"]["/N"]
            if widget["/FT"] == "/Btn":
                assert widget["/AS"] == widget["/V"] and widget["/V"] in normal
            elif widget.get("/V"):
                assert normal.get_data()
    assert read_pdf(populated)["answers"] == {k: str(v) for k, v in answers.items()}
    file = filled({"content": base64.b64encode(raw).decode()}, form["form_id"], answers)
    assert read_pdf(base64.b64decode(file["content"]))["answers"] == {
        key: str(value) for key, value in answers.items()
    }


@pytest.mark.database
def test_export_releases_connection_before_render_and_reuses_receipt_after_failure(
    api, person_id, domain_db
):
    key = uuid4()
    rendered_ids = []
    checked_out = []

    def interrupted(_form, identity, _headers, _answers):
        checked_out.append(domain_db.engine.pool.checkedout())
        rendered_ids.append(identity["exportId"])
        raise OSError("Interrupted rendering")

    def export():
        return api.post(
            f"/api/people/{person_id}/assessment-pdfs/export",
            json={"expectedPersonVersion": 1},
            headers={"Idempotency-Key": str(key)},
        )

    with patch("app.api.assessment_pdf_exchange.create_pdf", side_effect=interrupted):
        assert export().status_code == 500
    assert checked_out == [0]
    with domain_db.transaction() as session:
        receipt = session.scalars(
            select(AssessmentPdfExport).where(AssessmentPdfExport.request_key == key)
        ).one()
        assert rendered_ids == [str(receipt.id)]

    def render(*args):
        checked_out.append(domain_db.engine.pool.checkedout())
        return create_pdf(*args)

    with patch("app.api.assessment_pdf_exchange.create_pdf", side_effect=render):
        result = export()
        assert result.status_code == 200
        assert result.json()["exportId"] == str(receipt.id)
        assert len(result.json()["files"]) == 11
    assert checked_out == [0] * 12


@pytest.mark.database
def test_reviewed_import_retains_originals_replaces_blanks_and_replays_once(
    api, person_id, domain_db, fake_cognito
):
    prefix = f"/api/people/{person_id}/assessment-pdfs"
    export_key = {"Idempotency-Key": str(uuid4())}
    with request_budget(domain_db, fake_cognito, reads=1, statements=12):
        exported = api.post(
            prefix + "/export",
            json={"expectedPersonVersion": 1},
            headers=export_key,
        )
    assert exported.status_code == 200, exported.text
    files = exported.json()["files"]
    assert len(files) == 11
    with request_budget(domain_db, fake_cognito, reads=1, statements=9):
        replay = api.post(
            prefix + "/export", json={"expectedPersonVersion": 1}, headers=export_key
        ).json()
    assert replay["exportId"] == exported.json()["exportId"]
    assert sorted(f["filename"] for f in replay["files"]) == sorted(f["filename"] for f in files)
    file = next(
        file for file in files if file["filename"] == "35_Static_Balance_Assessment_Form.pdf"
    )
    extra = [f for f in files if f != file][:2]
    data = {"files": [filled(file, "balance", {"eyes_open_1": 12}), *extra]}
    with request_budget(domain_db, fake_cognito, reads=1, statements=9):
        preview = api.post(prefix + "/review", json=data)
    assert preview.status_code == 200, preview.text
    assert preview.json()["rows"][0]["changes"] == {"eyes_open_1": 12}
    key = {"Idempotency-Key": str(uuid4())}
    data["expected"] = preview.json()["expected"]
    with request_budget(domain_db, fake_cognito, reads=1, statements=21):
        saved = api.post(prefix + "/import", json=data, headers=key)
    assert saved.status_code == 200, saved.text
    assert saved.json()["saved"] == [row["formId"] for row in preview.json()["rows"]]
    with request_budget(domain_db, fake_cognito, reads=1, statements=7):
        assert api.post(prefix + "/import", json=data, headers=key).json() == saved.json()
    assert api.get(f"/api/assessment-pdf-imports/{key['Idempotency-Key']}").json() == saved.json()
    originals = api.get(prefix + "/originals").json()
    assert len(originals["items"]) == 3
    by_name = {row["filename"]: row for row in originals["items"]}
    for file_data in data["files"]:
        key_id = by_name[file_data["filename"]]["id"]
        assert api.get(f"/api/assessment-pdf-originals/{key_id}").json() == file_data
    blank = {"files": [file]}
    preview = api.post(prefix + "/review", json=blank)
    assert preview.json()["rows"][0]["status"] == "replace"
    blank["expected"] = preview.json()["expected"]
    assert (
        api.post(
            prefix + "/import", json=blank, headers={"Idempotency-Key": str(uuid4())}
        ).status_code
        == 200
    )
    with domain_db.transaction() as session:
        assert session.scalar(select(func.count()).select_from(AssessmentPdfOriginal)) == 4
        revisions = session.scalars(select(ClientAssessmentRevision)).all()
        assert len(revisions) == 4
        balance = sorted(
            (row for row in revisions if row.form_id == "balance"), key=lambda row: row.revision
        )
        assert [row.answers for row in balance] == [{"eyes_open_1": 12}, {}]
        assert all(row.status == "draft" for row in revisions)


@pytest.mark.database
def test_import_rejects_invalid_and_stale_files_and_reopens_completed_forms(
    api, person_id, domain_db
):
    prefix = f"/api/people/{person_id}/assessment-pdfs"
    exported = api.post(
        prefix + "/export",
        json={"expectedPersonVersion": 1},
        headers={"Idempotency-Key": str(uuid4())},
    ).json()
    file = next(
        file
        for file in exported["files"]
        if file["filename"] == "35_Static_Balance_Assessment_Form.pdf"
    )
    changed = filled(file, "balance", {"eyes_open_1": 8})
    preview = api.post(prefix + "/review", json={"files": [changed]}).json()
    assert (
        api.post(
            prefix + "/review", json={"files": [{**file, "filename": "wrong.pdf"}]}
        ).status_code
        == 422
    )
    assert api.post(prefix + "/review", json={"files": [file, file]}).status_code == 422
    assert (
        api.post(
            prefix + "/review",
            json={"files": [{**file, "content": base64.b64encode(b"%PDF-corrupt").decode()}]},
        ).status_code
        == 422
    )
    corrupt = {**file, "content": base64.b64encode(b"%PDF-corrupt").decode()}
    extra = [f for f in exported["files"] if f != file]
    mixed = {"files": [changed, corrupt, extra[0]]}
    assert api.post(prefix + "/review", json=mixed).status_code == 422
    assert (
        api.post(
            prefix + "/import",
            json={**mixed, "expected": preview["expected"]},
            headers={"Idempotency-Key": str(uuid4())},
        ).status_code
        == 422
    )
    assert api.get(prefix + "/originals").json()["items"] == []
    completion = create(api, person_id)
    assert completion.status_code == 200
    result = api.post(
        prefix + "/import",
        json={"files": [changed], "expected": preview["expected"]},
        headers={"Idempotency-Key": str(uuid4())},
    )
    assert result.status_code == 409
    batch = {"files": [changed, extra[0]]}
    review = api.post(prefix + "/review", json=batch).json()
    assert [row["status"] for row in review["rows"]] == ["replace", "replace"]
    count = (
        select(completed_form_count()).select_from(ClientPerson).where(ClientPerson.id == person_id)
    )
    with domain_db.transaction() as session:
        assert session.scalar(count) == 1
    imported = api.post(
        prefix + "/import",
        json={**batch, "expected": review["expected"]},
        headers={"Idempotency-Key": str(uuid4())},
    )
    assert imported.status_code == 200, imported.text
    assert len(api.get(prefix + "/originals").json()["items"]) == 2
    with domain_db.transaction() as session:
        assert session.scalar(count) == 0
        rows = session.scalars(
            select(ClientAssessmentRevision).where(ClientAssessmentRevision.form_id == "balance")
        ).all()
        original = next(row for row in rows if row.status == "completed")
        assert original.answers == {"eyes_open_1": 0}
        current = next(row for row in rows if row.assessment_id != original.assessment_id)
        assert current.status == "draft" and current.answers == {"eyes_open_1": 8}
        saved = {
            "assessment_id": current.assessment_id,
            "revision": current.revision,
            "answers": current.answers,
        }
    void = api.post(
        f"/api/assessments/{saved['assessment_id']}/revisions",
        json={
            "expectedVersion": saved["revision"],
            "event": "voided",
            "answers": saved["answers"],
            "reason": "Wrong occasion",
        },
        headers={"Idempotency-Key": str(uuid4())},
    )
    assert void.status_code == 200
    blocked = api.post(prefix + "/review", json=batch).json()["rows"][0]
    assert blocked["status"] == "blocked"
    assert blocked["reason"] == "This form is void. Remove it from the import."
    refused = api.post(
        prefix + "/import",
        json={**batch, "expected": api.post(prefix + "/review", json=batch).json()["expected"]},
        headers={"Idempotency-Key": str(uuid4())},
    )
    assert refused.status_code == 409
    assert len(api.get(prefix + "/originals").json()["items"]) == 2


@pytest.mark.database
def test_trainer_exchange_is_independent_and_revocable(
    api, person_id, domain_db, graph, auth_settings, auth_service, fake_cognito
):
    trainer_login(api, domain_db, graph, auth_settings, auth_service, fake_cognito)
    prefix = f"/api/people/{person_id}/assessment-pdfs"
    exercise_exchange(api, prefix)
    with domain_db.transaction() as session:
        trainer = session.get(Trainer, graph["trainer_id"])
        trainer.can_exchange_health_forms = False
        trainer.can_add_client = True
    assert api.get(prefix + "/originals").status_code == 403
    assert (
        api.post(
            f"/api/people/{person_id}/assessment-pdfs/export",
            json={"expectedPersonVersion": 1},
            headers={"Idempotency-Key": str(uuid4())},
        ).status_code
        == 403
    )


@pytest.mark.parametrize("tamper", ["javascript", "flattened", "wrong_type", "multiple_choices"])
def test_unsafe_or_ambiguous_pdf_content_is_rejected(tamper):
    form = FORMS[0]
    identity = {
        "exportId": str(uuid4()),
        "personId": str(uuid4()),
        "formId": form["form_id"],
        "formVersion": 1,
        "sourceSha256": form["source_sha256"],
    }
    raw = create_pdf(SimpleNamespace(**form), identity, {}, {})
    writer = PdfWriter(clone_from=io.BytesIO(raw))
    if tamper == "javascript":
        writer.root_object[NameObject("/OpenAction")] = DictionaryObject(
            {
                NameObject("/S"): NameObject("/JavaScript"),
                NameObject("/JS"): TextStringObject("app.alert('test')"),
            }
        )
    elif tamper == "flattened":
        del writer.root_object["/AcroForm"]
    elif tamper == "wrong_type":
        writer.root_object["/AcroForm"]["/Fields"][0].get_object()[NameObject("/FT")] = NameObject(
            "/Sig"
        )
    else:
        names = [
            name
            for name, placement in field_map(form["form_id"]).items()
            if placement["id"] == "health"
        ]
        writer.update_page_form_field_values(None, {name: "/Yes" for name in names[:2]})
    stream = io.BytesIO()
    writer.write(stream)
    with pytest.raises(ValueError):
        read_pdf(stream.getvalue())


def exercise_exchange(api, prefix):
    assert api.get("/api/portal/context").json()["canExchangeHealthForms"] is True
    assert api.get("/api/directory").json()["canExchangeHealthForms"] is True
    export = api.post(
        prefix + "/export",
        json={"expectedPersonVersion": 1},
        headers={"Idempotency-Key": str(uuid4())},
    )
    assert export.status_code == 200, export.text
    data = {"files": export.json()["files"][:1]}
    preview = api.post(prefix + "/review", json=data)
    assert preview.status_code == 200, preview.text
    data["expected"] = preview.json()["expected"]
    result = api.post(prefix + "/import", json=data, headers={"Idempotency-Key": str(uuid4())})
    assert result.status_code == 200, result.text
    assert len(api.get(prefix + "/originals").json()["items"]) == 1


@pytest.mark.database
def test_admin_exchange_is_independent_and_revocable(api, person_id, identities):
    identity, use = identities
    prefix = f"/api/people/{person_id}/assessment-pdfs"
    exercise_exchange(api, prefix)
    use("owner")
    path = f"/api/staff/admins/{identity}"
    record = api.get(path).json()
    assert not record["approvalNeeded"]["assessments"]
    result = api.post(
        path,
        json={
            "expectedVersion": record["version"],
            "operation": "approvals",
            "approvalNeeded": {**record["approvalNeeded"], "assessments": True},
        },
        headers={"Idempotency-Key": str(uuid4())},
    )
    assert result.json()["approvalNeeded"]["assessments"] is True
    use("admin")
    assert api.get("/api/portal/context").json()["canExchangeHealthForms"] is False
    assert api.get("/api/directory").json()["canExchangeHealthForms"] is False
    assert api.get(prefix + "/originals").status_code == 403


def health_pdf(answers):
    form = next(item for item in FORMS if item["form_id"] == "health_history")
    identity = {
        "exportId": str(uuid4()),
        "personId": str(uuid4()),
        "formId": form["form_id"],
        "formVersion": 1,
        "sourceSha256": form["source_sha256"],
    }
    return create_pdf(SimpleNamespace(**form), identity, {"$name": "陈一"}, answers)


def test_pdf_worker_accepts_the_same_64_kib_utf8_answers_as_the_registry():
    form = next(item for item in FORMS if item["form_id"] == "health_history")
    fields = form["definition"]["fields"]
    answer = "健康情况良好，睡眠正常。" * 37
    answers = {k: answer for k, v in fields.items() if v["type"] == "textarea"}
    assert len(json.dumps(answers, ensure_ascii=False).encode()) < 65536 < len(json.dumps(answers))
    assert validate_answers(answers, form["definition"], completed=True) == answers
    raw = health_pdf(answers)
    file = PdfFile(filename=form["source_filename"], content=base64.b64encode(raw).decode())
    assert parse_files([file])[0][2]["answers"] == answers
    with pytest.raises(ValueError, match="too large"):
        read_pdf(health_pdf(dict.fromkeys(answers, "健" * 1100)))


@pytest.mark.parametrize("fraction, suffix", [(0, ""), (0.5, ""), (0.5, "0")])
def test_pdf_worker_preserves_mixed_numbers_and_utf8_at_the_exact_byte_limit(fraction, suffix):
    form = next(item for item in FORMS if item["form_id"] == "health_history")
    definition = form["definition"]
    fields = definition["fields"]
    answers = {k: "健康" * 385 for k, v in fields.items() if v["type"] == "textarea"}
    first = next(iter(answers))
    for key, field in fields.items():
        if field["type"] == "number":
            answers[key] = max(1, field["min"]) + fraction
    answers[first] += "x" * (
        definition["max_bytes"] - len(json.dumps(answers, ensure_ascii=False).encode())
    )
    assert len(json.dumps(answers, ensure_ascii=False).encode()) == 65536
    assert validate_answers(answers, definition, completed=True) == answers
    written = {
        key: str(value) + suffix if fields[key]["type"] == "number" else value
        for key, value in answers.items()
    }
    raw = health_pdf(written)
    file = PdfFile(filename=form["source_filename"], content=base64.b64encode(raw).decode())
    decoded = parse_files([file])[0][2]["answers"]
    assert decoded == written
    assert validated_pdf_answers(decoded, definition) == answers
    # A real extra byte must still fail after the private parser hands over
    # string values. Numeric-looking text is never coerced without a registry field.
    with pytest.raises(ValueError, match="Invalid assessment answers"):
        validated_pdf_answers({**decoded, first: decoded[first] + "x"}, definition)
    assert validated_pdf_answers({first: "123"}, definition) == {first: "123"}


@pytest.mark.parametrize("value", ["健康检查", "Annual 健康检查"])
def test_unicode_print_appearance_and_editable_value_survive_round_trip(value):
    raw = health_pdf({"physician_visit": value})
    reader = PdfReader(io.BytesIO(raw))
    widgets = {
        ref.get_object().get("/TU"): ref.get_object()
        for page in reader.pages
        for ref in page.get("/Annots", [])
    }
    for key, text in (("physician_visit", value), ("$name", "陈一")):
        widget = widgets[key]
        assert widget["/V"] == text
        assert widget["/F"] == 4 and bool(widget["/Ff"] & 1) == (key == "$name")
        appearance = widget["/AP"]["/N"].get_data()
        assert b"??" not in appearance
        assert b"/ActualText" in appearance and b"BI " in appearance
        assert text.encode("utf-16-be").hex().encode() in appearance
        # First row of ink from the reviewed glyphs for 健康检查 or 陈一, in reading order.
        assert (b"1020010010400100" if key == "physician_visit" else b"00400000") in appearance
    assert read_pdf(raw)["answers"] == {"physician_visit": value}
    for update in ("Follow-up", "后续"):
        edited = filled(
            {"content": base64.b64encode(raw).decode()},
            "health_history",
            {"physician_visit": update},
        )
        imported = read_pdf(base64.b64decode(edited["content"]))["answers"]
        assert imported == {"physician_visit": update}
        reopened = PdfReader(io.BytesIO(health_pdf(imported)))
        widget = next(
            ref.get_object()
            for ref in reopened.pages[0]["/Annots"]
            if ref.get_object().get("/TU") == "physician_visit"
        )
        assert widget["/V"] == update and not widget["/Ff"] & 1
        appearance = widget["/AP"]["/N"].get_data()
        assert (b"Follow-up" if update.isascii() else b"BI ") in appearance
        assert b"??" not in appearance
