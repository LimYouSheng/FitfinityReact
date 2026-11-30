"""Parse untrusted PDF fields with a separate process and bounded CPU/address space."""

import json
import resource
import sys


def main():
    resource.setrlimit(resource.RLIMIT_AS, (256 * 1024 * 1024, 256 * 1024 * 1024))
    resource.setrlimit(resource.RLIMIT_CPU, (3, 3))
    from app.assessment_pdf import MAX_PDF_BYTES, read_pdf

    try:
        result = read_pdf(sys.stdin.buffer.read(MAX_PDF_BYTES + 1))
        sys.stdout.write(json.dumps(result, ensure_ascii=True))
    except Exception:
        # Never expose uploaded answers or parser details in application logs/errors.
        sys.exit(2)


if __name__ == "__main__":
    main()
