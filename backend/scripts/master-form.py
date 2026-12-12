"""Edit one synthetic PDF in the actual downloaded archive using the locked test image."""

import io
import sys
import zipfile

from pypdf import PdfReader, PdfWriter

from app.assessment_pdf import field_map


def main():
    with zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())) as archive:
        names = archive.namelist()
        if len(names) != 11 or len(set(names)) != 11 or archive.testzip() is not None:
            raise ValueError("Expected eleven distinct intact PDFs")
        for name in names:
            if (
                not name.endswith(".pdf")
                or not PdfReader(io.BytesIO(archive.read(name))).get_fields()
            ):
                raise ValueError("Expected a fillable PDF")
        original = archive.read("35_Static_Balance_Assessment_Form.pdf")
    writer = PdfWriter(clone_from=io.BytesIO(original))
    (field,) = (k for k, v in field_map("balance").items() if v["id"] == "eyes_open_1")
    writer.update_page_form_field_values(None, {field: "12"})
    result = io.BytesIO()
    writer.write(result)
    sys.stdout.buffer.write(result.getvalue())


if __name__ == "__main__":
    main()
