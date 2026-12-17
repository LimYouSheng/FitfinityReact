"""Exercise the prepared Lambda image as its unprivileged user on an isolated database."""

import ctypes
import hashlib
import json
import os
import shutil
import ssl
import subprocess
import sys
import sysconfig
import urllib.request
from pathlib import Path
from types import SimpleNamespace
from uuid import uuid4
from zoneinfo import ZoneInfo

from app import release_upgrade_service, schema_probe
from app.assessment_pdf import ASSETS, create_pdf
from app.migrations import expected_revisions


def check_runtime():
    """Reject the old OS toolchain, missing inventories and unresolved native libraries."""
    assert not shutil.which("perl"), "Perl must be absent from the release image"
    assert not shutil.which("sh")
    assert os.getuid() == os.getgid() == 10001
    assert os.access("/opt/extensions/lambda-adapter", os.X_OK)
    packages = Path("/var/lib/dpkg/status.d")
    assert not list(packages.glob("perl*"))
    for package in ("libc6", "libssl3t64", "libffi8", "libsqlite3-0", "libstdc++6", "libgcc-s1"):
        assert f"Package: {package}\n" in (packages / package).read_text()
    for root in ("/usr", "/app", "/opt"):
        assert not any(Path(root).rglob("Module/Load.pm"))
    for library in Path(sysconfig.get_path("stdlib")).rglob("*.so"):
        ctypes.CDLL(str(library))
    assert ssl.create_default_context().get_ca_certs()
    assert ZoneInfo("Asia/Singapore").key == "Asia/Singapore"
    assert callable(schema_probe.create_app) and callable(release_upgrade_service.create_app)
    for route, status in (("live", "alive"), ("ready", "ready")):
        with urllib.request.urlopen(f"http://127.0.0.1:8080/health/{route}", timeout=6) as response:
            assert response.status == 200 and json.load(response)["status"] == status
    print("Runtime, native libraries and migrated database verified", sorted(expected_revisions()))


def check_pdf_worker():
    """Round-trip an actual template through the same restricted process as PDF imports."""
    source = next(ASSETS.glob("5_Sample*.pdf"))
    digest = hashlib.sha256(source.read_bytes()).hexdigest()
    form = SimpleNamespace(
        form_id="health_history", source_filename=source.name, source_sha256=digest
    )
    identity = {
        "exportId": str(uuid4()),
        "personId": str(uuid4()),
        "formId": form.form_id,
        "formVersion": 1,
        "sourceSha256": digest,
    }
    raw = create_pdf(form, identity, {}, {})
    parsed = subprocess.run(
        [sys.executable, "-m", "app.assessment_pdf_worker"],
        input=len(raw).to_bytes(4, "big") + raw,
        stdout=subprocess.PIPE,
        env={k: os.environ[k] for k in ("PYTHONHOME", "LD_LIBRARY_PATH") if k in os.environ},
        check=True,
        timeout=5,
    )
    assert json.loads(parsed.stdout)[0]["identity"] == identity
    print("Health form PDF worker verified")


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("Runtime verification requires Python assertions")
    check_runtime()
    check_pdf_worker()
