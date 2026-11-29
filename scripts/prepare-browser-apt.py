"""Select one reachable, signed Ubuntu archive before the API-browser install."""

import json
import re
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory
from time import monotonic
from urllib.parse import urlsplit

ARCHIVES = (
    "https://azure.archive.ubuntu.com/ubuntu/",
    "https://mirrors.edge.kernel.org/ubuntu/",
    "https://archive.ubuntu.com/ubuntu/",
)
REVIEWED_ARCHIVES = {
    f"{scheme}://{host}/ubuntu{slash}"
    for scheme in ("http", "https")
    for host in ("azure.archive.ubuntu.com", "us.archive.ubuntu.com", "archive.ubuntu.com")
    for slash in ("", "/")
} | {"mirror+file:/etc/apt/apt-mirrors.txt", *ARCHIVES}
REVIEWED_SECURITY = {
    f"{scheme}://security.ubuntu.com/ubuntu{slash}"
    for scheme in ("http", "https")
    for slash in ("", "/")
}
KEYRING = "/usr/share/keyrings/ubuntu-archive-keyring.gpg"
INDEX = "main/binary-amd64/Packages.xz"
PROBE_SECONDS = 20
PROBE_FILE_LIMIT = 16 * 1024 * 1024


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


def probe_archive(origin, suites, keyring=KEYRING, seconds=PROBE_SECONDS):
    """Verify every configured suite and a real signed index within one wall-clock budget."""
    deadline = monotonic() + seconds

    def run(args):
        remaining = deadline - monotonic()
        if remaining <= 0:
            raise TimeoutError("probe deadline")
        # GNU timeout signals the helper and its APT transport subprocess group.
        subprocess.run(
            ["timeout", "-k", "1s", f"{remaining:.3f}s",
             "prlimit", f"--fsize={PROBE_FILE_LIMIT}", "--", *args], check=True,
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )

    download = [
        "/usr/lib/apt/apt-helper", "-o", "Acquire::Retries=0",
        "-o", "Acquire::https::AllowRedirect=false", "download-file",
    ]
    stage = "runner architecture"
    try:
        if subprocess.check_output(["dpkg", "--print-architecture"], text=True, timeout=2).strip() != "amd64":
            return "unsupported runner architecture"
        with TemporaryDirectory(prefix="fitfinity-apt-probe-") as folder:
            for suite in suites:
                base = f"{origin}dists/{suite}/"
                directory = Path(folder) / suite
                directory.mkdir()
                signed, clear = directory / "InRelease", directory / "Release"
                stage = f"{suite} release fetch"
                run([*download, base + "InRelease", signed])
                stage = f"{suite} release signature"
                run(["gpgv", "--keyring", keyring, "--output", clear, signed])
                release = clear.read_text()
                if not re.search(rf"^Suite: {re.escape(suite)}$", release, re.M):
                    return f"{suite}: incorrect signed suite"
                hashes = re.search(r"^SHA256:\n((?: [^\n]+\n)+)", release, re.M)
                index = hashes and re.search(
                    rf"^ +([0-9a-f]{{64}}) +\d+ +{re.escape(INDEX)}$", hashes[1], re.M,
                )
                if not index:
                    return f"{suite}: missing signed package index"
                stage = f"{suite} package index fetch and hash"
                run([*download, base + INDEX, directory / "Packages.xz", f"SHA256:{index[1]}"])
        return "ready"
    except (TimeoutError, subprocess.TimeoutExpired):
        return f"{stage}: timed out"
    except subprocess.CalledProcessError as error:
        if error.returncode in (124, 137):
            return f"{stage}: timed out (exit {error.returncode})"
        return f"{stage}: exit {error.returncode}"
    except (OSError, ValueError) as error:
        return f"{stage}: {type(error).__name__}"


def select_archive(suites, probe=probe_archive):
    with ThreadPoolExecutor(max_workers=len(ARCHIVES)) as pool:
        pending = {origin: pool.submit(probe, origin, suites) for origin in ARCHIVES}
        results = {origin: task.result() for origin, task in pending.items()}
    for origin, result in results.items():
        print(f"Browser archive probe {urlsplit(origin).hostname}: {result}", flush=True)
    for origin, result in results.items():
        if result == "ready":
            return origin
    raise SystemExit("No reviewed Ubuntu archive passed signed release and index checks; source unchanged.")


def prepare(source, choose=select_archive):
    original = source.read_bytes().decode()
    lines = original.splitlines(keepends=True)
    old_mirror = "mirror+file:" + (source.parent.resolve() / "fitfinity-browser-archives.mirrors").as_posix()
    replacements = {}
    suites = set()
    fields = {}
    owns_stanza = False
    previous = ""
    for index, line in enumerate([*lines, "\n"]):
        if line.startswith("#"):
            continue
        if not line.strip():
            if owns_stanza:
                current_suites = fields.get("suites", [])
                if "deb" not in fields.get("types", []) or "main" not in fields.get("components", []):
                    reject("archive must include deb and main")
                if "amd64" not in fields.get("architectures", ["amd64"]):
                    reject("archive excludes runner architecture")
                if not current_suites or not all(re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", s) for s in current_suites):
                    reject("invalid or missing archive suites")
                suites.update(current_suites)
            previous, fields, owns_stanza = "", {}, False
            continue
        if line.startswith((" ", "\t")):
            if previous == "uris":
                reject("URI continuation")
            if previous in fields:
                fields[previous].extend(line.split())
            continue
        field, _, value = line.partition(":")
        previous = field.lower()
        if previous in {"types", "suites", "components", "architectures"}:
            fields[previous] = value.split()
        if previous == "uris":
            match = re.fullmatch(r"(URIs:[ \t]*)([^\r\n]*?)([ \t]*)(\r?\n)?", line, re.I)
            if not match:
                reject("invalid URI field")
            uri = match[2]
            if uri in REVIEWED_ARCHIVES or uri == old_mirror:
                replacements[index] = match
                owns_stanza = True
            elif uri not in REVIEWED_SECURITY:
                reject("unreviewed URI", uri)
    if not suites:
        reject("no reviewed archive")
    selected = choose(sorted(suites))
    for index, match in replacements.items():
        lines[index] = match[1] + selected + match[3] + (match[4] or "")
    updated = "".join(lines)
    if updated != original:
        source.write_bytes(updated.encode())
    print("Browser dependencies use direct Ubuntu archive " + selected)


if __name__ == "__main__":
    prepare(Path(sys.argv[1]))
