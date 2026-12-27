"""Create original-layout fillable forms and decode only their bounded named fields."""

import hashlib
import io
import json
from pathlib import Path
from uuid import UUID

from pypdf import PdfReader, PdfWriter, apply_configuration
from pypdf.generic import (
    ArrayObject,
    BooleanObject,
    DecodedStreamObject,
    DictionaryObject,
    FloatObject,
    IndirectObject,
    NameObject,
    NumberObject,
    TextStringObject,
)

from app.assessment_pdf_text import unicode_appearance

ASSETS = Path(__file__).with_name("assessment_assets")
MAX_PDF_BYTES = 2 * 1024 * 1024
IDENTITY_FIELD = "fitfinity_identity"


def placements(form_id):
    """Return the versioned original-page field locations."""
    pages = json.loads((ASSETS / "layouts.json").read_text())[form_id]
    existing = {field["id"] for page in pages for field in page["fields"]}
    # Ten source worksheets have no identity blanks. Use their empty top margin;
    # preserve every original drawing/text stream and all answer coordinates.
    for name, rect in (
        ("$name", [36, 12, 260, 12]),
        ("$date", [310, 12, 130, 12]),
        ("$birthday", [448, 12, 130, 12]),
    ):
        if name not in existing:
            pages[0]["fields"].append({"id": name, "rect": rect, "kind": "line"})
    return pages


def field_map(form_id):
    """Use unique checkbox names so conflicting selections can be rejected on import."""
    fields = {}
    for page_index, page in enumerate(placements(form_id)):
        for index, field in enumerate(page["fields"]):
            name = f"ff_{page_index}_{index}"
            fields[name] = field
    return fields


def appearance(writer, width, height, data):
    stream = DecodedStreamObject()
    stream.set_data(data)
    stream.update(
        {
            NameObject("/Type"): NameObject("/XObject"),
            NameObject("/Subtype"): NameObject("/Form"),
            NameObject("/BBox"): ArrayObject([FloatObject(v) for v in (0, 0, width, height)]),
        }
    )
    return writer._add_object(stream.flate_encode() if len(data) > 256 else stream)


def checkbox_appearance(writer, width, height):
    states = DictionaryObject()
    border = f"0.36 0.44 0.72 RG 0.6 w 0.3 0.3 {width - 0.6} {height - 0.6} re S ".encode()
    for state, data in (
        ("/Off", b""),
        (
            "/Yes",
            (
                f"0 G 0.8 w 1 1 m {width - 1} {height - 1} l S 1 {height - 1} m {width - 1} 1 l S"
            ).encode(),
        ),
    ):
        states[NameObject(state)] = appearance(writer, width, height, border + data)
    return DictionaryObject({NameObject("/N"): states})


def create_pdf(form, identity, headers, answers):
    """Overlay editable widgets without replacing the original page artwork."""
    source = (ASSETS / form.source_filename).read_bytes()
    if hashlib.sha256(source).hexdigest() != form.source_sha256:
        raise ValueError("Assessment template fingerprint differs")
    with PdfReader(io.BytesIO(source)) as reader:
        writer = PdfWriter(clone_from=reader)
    fields = ArrayObject()
    font = DictionaryObject(
        {
            NameObject("/Type"): NameObject("/Font"),
            NameObject("/Subtype"): NameObject("/Type1"),
            NameObject("/BaseFont"): NameObject("/Helvetica"),
            NameObject("/Encoding"): NameObject("/WinAnsiEncoding"),
        }
    )
    # Isolate pypdf's indirect-object API here; the real-library round-trip tests cover it.
    font_ref = writer._add_object(font)
    writer.root_object[NameObject("/AcroForm")] = writer._add_object(
        DictionaryObject(
            {
                NameObject("/Fields"): fields,
                NameObject("/DR"): DictionaryObject(
                    {
                        NameObject("/Font"): DictionaryObject({NameObject("/Helv"): font_ref}),
                    }
                ),
                NameObject("/DA"): TextStringObject("/Helv 8 Tf 0 g"),
                NameObject("/NeedAppearances"): BooleanObject(False),
            }
        )
    )
    for page_index, layout in enumerate(placements(form.form_id)):
        page = writer.pages[page_index]
        values = {}
        for index, item in enumerate(layout["fields"]):
            name = f"ff_{page_index}_{index}"
            x, y, width, height = item["rect"]
            metadata = item["id"].startswith("$")
            value = headers.get(item["id"], "") if metadata else answers.get(item["id"], "")
            check = item["kind"] == "check"
            value = ("/Yes" if value == item["value"] else "/Off") if check else str(value)
            annotation = DictionaryObject(
                {
                    NameObject("/Type"): NameObject("/Annot"),
                    NameObject("/Subtype"): NameObject("/Widget"),
                    NameObject("/FT"): NameObject("/Btn" if check else "/Tx"),
                    NameObject("/T"): TextStringObject(name),
                    NameObject("/TU"): TextStringObject(
                        item["id"] + (": " + item["value"] if item["kind"] == "check" else "")
                    ),
                    NameObject("/Rect"): ArrayObject(
                        [
                            FloatObject(x),
                            FloatObject(layout["height"] - y - height),
                            FloatObject(x + width),
                            FloatObject(layout["height"] - y),
                        ]
                    ),
                    NameObject("/F"): NumberObject(4),
                    NameObject("/Ff"): NumberObject(
                        1 if metadata else (4096 if item["kind"] in {"area", "cell"} else 0)
                    ),
                    NameObject("/MaxLen"): NumberObject(1 if item["kind"] == "check" else 4000),
                    NameObject("/DA"): TextStringObject("/Helv 8 Tf 0 g"),
                    NameObject("/V"): NameObject(value) if check else TextStringObject(value),
                }
            )
            # Some PDF readers suppress automatic field highlights. Paint the
            # affordance into the widget itself without modifying the original page.
            if not metadata:
                annotation[NameObject("/MK")] = DictionaryObject(
                    {NameObject("/BC"): ArrayObject([FloatObject(c) for c in (0.36, 0.44, 0.72)])}
                )
                annotation[NameObject("/BS")] = DictionaryObject(
                    {
                        NameObject("/W"): FloatObject(0.6),
                        NameObject("/S"): NameObject("/S" if check else "/U"),
                    }
                )
            if check:
                annotation[NameObject("/AP")] = checkbox_appearance(writer, width, height)
                annotation[NameObject("/AS")] = NameObject(value)
            elif not value or not value.isascii():
                line = f"0.36 0.44 0.72 RG 0.6 w 0 0.3 m {width} 0.3 l S".encode()
                drawing = b"" if metadata else line + b"\n"
                if value:
                    drawing += unicode_appearance(value, width, height)
                annotation[NameObject("/AP")] = DictionaryObject(
                    {NameObject("/N"): appearance(writer, width, height, drawing)}
                )
            else:
                values[name] = value
            added = writer.add_annotation(page, annotation)
            fields.append(added.indirect_reference)
        # Checkboxes and empty fields already have appearances. Generate text
        # only for populated widgets on this page, keeping them editable.
        if values:
            writer.update_page_form_field_values(page, values, auto_regenerate=False)
    fields.append(
        writer._add_object(
            DictionaryObject(
                {
                    NameObject("/FT"): NameObject("/Tx"),
                    NameObject("/T"): TextStringObject(IDENTITY_FIELD),
                    NameObject("/V"): TextStringObject(json.dumps(identity, sort_keys=True)),
                    NameObject("/Ff"): NumberObject(1),
                }
            )
        )
    )
    result = io.BytesIO()
    writer.write(result)
    return result.getvalue()


def read_pdf(source):
    """Read bounded AcroForm values; never execute PDF scripts, actions or attachments."""
    if not 1 <= len(source) <= MAX_PDF_BYTES or not source.startswith(b"%PDF-"):
        raise ValueError("Choose a PDF no larger than 2 MB")
    with apply_configuration(
        maximum_declared_stream_length=MAX_PDF_BYTES,
        zlib_maximum_output_length=8 * MAX_PDF_BYTES,
        stream_decoding_work_maximum_length=16 * MAX_PDF_BYTES,
        stream_parsing_work_maximum_count=100000,
        array_maximum_element_count=10000,
        dictionary_maximum_element_count=10000,
        page_tree_maximum_entries=100,
        page_tree_maximum_depth=8,
        form_fields_maximum_entries=1000,
        form_fields_maximum_depth=8,
    ):
        reader = PdfReader(io.BytesIO(source), strict=True)
        if reader.is_encrypted or not 1 <= len(reader.pages) <= 4:
            raise ValueError("Encrypted or unexpected PDF pages")
        root = reader.root_object
        pending, seen, names, visited = [root], set(), set(), 0
        while pending:
            node = pending.pop()
            visited += 1
            if visited > 50000:
                raise ValueError("PDF object graph is too large")
            if isinstance(node, IndirectObject):
                reference = (node.idnum, node.generation)
                if reference in seen:
                    continue
                seen.add(reference)
                node = node.get_object()
            if isinstance(node, dict):
                if {
                    "/AA",
                    "/JS",
                    "/JavaScript",
                    "/OpenAction",
                    "/EmbeddedFiles",
                    "/XFA",
                    "/RichMedia",
                } & node.keys():
                    raise ValueError("Active PDF content is not accepted")
                if node.get("/Type") == "/Action" or node.get("/S") in {
                    "/JavaScript",
                    "/Launch",
                    "/URI",
                    "/SubmitForm",
                    "/ImportData",
                    "/GoToR",
                    "/GoToE",
                    "/Rendition",
                    "/Movie",
                    "/Sound",
                }:
                    raise ValueError("PDF actions are not accepted")
                if "/FT" in node and "/T" in node:
                    if node["/T"] in names:
                        raise ValueError("Duplicate PDF fields")
                    names.add(node["/T"])
                pending.extend(node.values())
            elif isinstance(node, list):
                pending.extend(node)
        form = root.get("/AcroForm")
        if not form or "/XFA" in form.get_object():
            raise ValueError(
                "Use the original digitally fillable PDF, not a scan or flattened copy"
            )
        fields = reader.get_fields()
        if not fields or IDENTITY_FIELD not in fields:
            raise ValueError("The original form identity is missing")
        identity = json.loads(str(fields[IDENTITY_FIELD].get("/V", "")))
        if not isinstance(identity, dict) or set(identity) != {
            "exportId",
            "personId",
            "formId",
            "formVersion",
            "sourceSha256",
        }:
            raise ValueError("The original form identity differs")
        for name in ("exportId", "personId"):
            if not isinstance(identity[name], str) or str(UUID(identity[name])) != identity[name]:
                raise ValueError("Invalid form identity")
        if type(identity["formVersion"]) is not int or identity["formVersion"] < 1:
            raise ValueError("Invalid form version")
        if not isinstance(identity["sourceSha256"], str) or len(identity["sourceSha256"]) != 64:
            raise ValueError("Invalid template identity")
        expected = field_map(identity["formId"])
        if set(fields) != {*expected, IDENTITY_FIELD}:
            raise ValueError("Fields are missing or were changed")
        answers = {}
        for name, item in expected.items():
            field = fields[name]
            if field.get("/FT") != ("/Btn" if item["kind"] == "check" else "/Tx"):
                raise ValueError("Unexpected field type")
            value = field.get("/V", "")
            if not isinstance(value, str) or len(value) > 4000 or "\x00" in value:
                raise ValueError("Invalid field value")
            value = value.strip()
            if item["id"].startswith("$") or not value:
                continue
            if item["kind"] == "check":
                if value == "/Off":
                    continue
                if value != "/Yes" or item["id"] in answers:
                    raise ValueError("Select only one choice for each question")
                value = item["value"]
            answers[item["id"]] = value
        # The parser sees only text. Numeric spellings such as 1.50 can shrink
        # by more than their quotes. Reject only a provable excess here. The
        # versioned registry counts the exact typed payload before import.
        size = len(json.dumps(answers, ensure_ascii=False).encode("utf-8"))
        if size > 65536:
            for value in answers.values():
                try:
                    float(value)
                except (ValueError, TypeError):
                    continue
                # Even the shortest JSON number occupies one byte.
                size -= len(json.dumps(value, ensure_ascii=False).encode("utf-8")) - 1
            if size > 65536:
                raise ValueError("Form answers are too large")
        return {"identity": identity, "answers": answers}
