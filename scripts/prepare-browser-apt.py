"""Give APT independent HTTPS paths to the same signed Ubuntu packages."""

import json
import re
import sys
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.parse import urlsplit

MIRRORS = (
    "https://mirrors.edge.kernel.org/ubuntu/",
    "https://azure.archive.ubuntu.com/ubuntu/",
    "https://archive.ubuntu.com/ubuntu/",
)
REVIEWED_ARCHIVES = {
    f"{scheme}://{host}/ubuntu{slash}"
    for scheme in ("http", "https")
    for host in ("azure.archive.ubuntu.com", "us.archive.ubuntu.com", "archive.ubuntu.com")
    for slash in ("", "/")
} | {"mirror+file:/etc/apt/apt-mirrors.txt"}
REVIEWED_SECURITY = {
    f"{scheme}://security.ubuntu.com/ubuntu{slash}"
    for scheme in ("http", "https")
    for slash in ("", "/")
}


def reject(reason, uri=None):
    # Never echo repository credentials, paths, queries or arbitrary source lines.
    detail = {"reason": reason}
    if uri is not None:
        try:
            parsed = urlsplit(uri)
            detail.update(scheme=parsed.scheme, host=parsed.hostname)
        except ValueError:
            detail["uri"] = "unparseable"
    raise SystemExit("Unexpected Ubuntu source layout; no source changes written: " + json.dumps(detail))


def main():
    source = Path(sys.argv[1])
    mirror_file = source.parent.resolve() / "fitfinity-browser-archives.mirrors"
    mirror_uri = "mirror+file:" + mirror_file.as_posix()
    original = source.read_text()
    replacement = []
    archive_found = False
    uri_field = False
    for line in original.splitlines(keepends=True):
        if line.startswith("#"):
            replacement.append(line)
            continue
        # Deb822 supports continuation lines: reject them for URIs rather than
        # validating only the first URI and leaving an extra repository behind.
        if uri_field and line.startswith((" ", "\t")):
            reject("URI continuation")
        match = re.fullmatch(r"(URIs:[ \t]*)([^\r\n]*?)([ \t]*)(\r?\n)?", line, re.I)
        uri_field = match is not None
        if match:
            uri = match[2]
            if uri in REVIEWED_ARCHIVES or uri == mirror_uri:
                line = match[1] + mirror_uri + match[3] + (match[4] or "")
                archive_found = True
            elif uri not in REVIEWED_SECURITY:
                reject("unreviewed URI", uri)
        replacement.append(line)
    if not archive_found:
        reject("no reviewed archive")
    # APT selects the next priority for an unavailable index or package file.
    # Write only after validating every URI; the source still owns Signed-By.
    mirror_list = "".join(f"{uri}\tpriority:{n}\n" for n, uri in enumerate(MIRRORS, 1))
    with NamedTemporaryFile(mode="w", dir=mirror_file.parent, delete=False) as file:
        temporary = Path(file.name)
        try:
            file.write(mirror_list)
            file.flush()
            temporary.chmod(0o644)
            temporary.replace(mirror_file)
        finally:
            temporary.unlink(missing_ok=True)
    updated = "".join(replacement)
    if updated != original:
        source.write_text(updated)
    print("Browser dependency mirrors in APT priority order: " + ", ".join(MIRRORS))


if __name__ == "__main__":
    main()
