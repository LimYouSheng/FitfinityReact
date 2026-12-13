"""One resource-limited parser process per bounded submission."""

import json
import resource
import sys


def parse_batch(stream):
    from app.assessment_pdf import MAX_PDF_BYTES, read_pdf

    documents = []
    while header := stream.read(4):
        size = int.from_bytes(header, "big")
        if len(header) != 4 or not 1 <= size <= MAX_PDF_BYTES or len(documents) >= 11:
            raise ValueError()
        raw = stream.read(size)
        if len(raw) != size:
            raise ValueError()
        documents.append(read_pdf(raw))
    if not documents:
        raise ValueError()
    return documents


def main():
    resource.setrlimit(resource.RLIMIT_AS, (256 * 1024 * 1024, 256 * 1024 * 1024))
    resource.setrlimit(resource.RLIMIT_CPU, (3, 3))
    try:
        # Emit nothing until every file passes the same parser checks.
        result = parse_batch(sys.stdin.buffer)
        sys.stdout.write(json.dumps(result, ensure_ascii=True))
    except Exception:
        # Never expose uploaded answers or parser details in application logs/errors.
        sys.exit(2)


if __name__ == "__main__":
    main()
