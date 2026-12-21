"""Read exact completed coordinator artifacts and the original durable upload chain."""

import hashlib
import io
import json
import re
import stat
import subprocess
import tempfile
import zipfile
from pathlib import PurePosixPath

from ci_scope import same_application
from deployment_journal import MissingJournalObject, bucket_name, read_event
from operator_checks import require
from release_verification import api

MAX_ARCHIVE = 256 * 1024 * 1024
PREPARE_ROOT = "prepare/release-frontend/"
ROLLOUT_ROOT = "rollout-artifacts/frontend/release-frontend/"
PREPARED = PREPARE_ROOT + "dist-api-test/"


def producer(run_id, profile, current, *, read=api, compatible=same_application):
    """Require a finished canonical producer and unchanged application inputs."""
    require(re.fullmatch(r"[1-9][0-9]*", run_id or ""), "Exact recovery producer required")
    repository = profile["github_repository"]
    run = read(f"repos/{repository}/actions/runs/{run_id}")
    source = run.get("head_sha", "")
    require(
        run.get("id") == int(run_id)
        and run.get("status") == "completed"
        and run.get("conclusion") in {"failure", "cancelled"}
        and run.get("path") == ".github/workflows/aws-release.yml"
        and run.get("head_branch") == "main"
        and run.get("event") in {"workflow_dispatch", "workflow_run"}
        and run.get("head_repository", {}).get("full_name") == repository
        and run.get("run_attempt") == 1
        and re.fullmatch(r"[a-f0-9]{40}", source)
        and compatible(source, current),
        "Original failed coordinator or application identity differs",
    )
    return {
        "repository": repository,
        "run_id": run_id,
        "attempt": "1",
        "source_sha": source,
        "workflow_ref": repository + "/.github/workflows/aws-release.yml@refs/heads/main",
    }


def download(path):
    """Fetch one bounded trusted artifact without executing its contents."""
    with tempfile.TemporaryFile() as stream:
        result = subprocess.run(
            ["gh", "api", "--hostname", "github.com", path],
            stdout=stream,
            stderr=subprocess.PIPE,
            timeout=120,
        )
        require(
            result.returncode == 0 and 0 < stream.tell() <= 2 * MAX_ARCHIVE,
            "Recovery artifact unavailable",
        )
        stream.seek(0)
        return stream.read()


def verify_legacy_layout(body):
    """Allow one duplicated build workspace in older, digest-verified coordinator ZIPs."""
    with zipfile.ZipFile(io.BytesIO(body)) as archive:
        entries = archive.infolist()
        require(len(entries) == len(set(archive.namelist())), "Duplicate recovery archive member")

        def workspace(prefix):
            return {
                entry.filename.removeprefix(prefix): (entry.file_size, entry.CRC)
                for entry in entries
                if entry.filename.startswith(prefix)
            }

        original = workspace(PREPARE_ROOT)
        duplicate_size = sum(
            entry.compress_size for entry in entries if entry.filename.startswith(PREPARE_ROOT)
        )
        require(
            "dist-api-test/index.html" in original
            and original == workspace(ROLLOUT_ROOT)
            and len(body) - duplicate_size <= MAX_ARCHIVE,
            "Oversized archive without matching legacy workspaces",
        )


def retained_archive(context, *, read=api, fetch_bytes=download):
    """Authenticate one complete coordinator archive before selecting recovery material."""
    repository, run = context["repository"], context["run_id"]
    listing = read(f"repos/{repository}/actions/runs/{run}/artifacts?per_page=100")
    rows = listing.get("artifacts", [])
    require(listing.get("total_count") == len(rows), "Incomplete recovery artifact inventory")
    name = f"fitfinity-release-coordination-{run}-{context['attempt']}"
    matches = [row for row in rows if row.get("name") == name]
    require(len(matches) == 1, "Exact recovery artifact required")
    artifact = matches[0]
    require(
        artifact.get("expired") is False
        and type(artifact.get("id")) is int
        and artifact["id"] > 0
        and type(artifact.get("size_in_bytes")) is int
        and 0 < artifact["size_in_bytes"] <= 2 * MAX_ARCHIVE,
        "Recovery artifact expired or oversized",
    )
    body = fetch_bytes(f"repos/{repository}/actions/artifacts/{artifact['id']}/zip")
    require(
        isinstance(body, bytes)
        and len(body) == artifact["size_in_bytes"]
        and artifact.get("digest") == "sha256:" + hashlib.sha256(body).hexdigest(),
        "Recovery archive digest differs",
    )
    if len(body) > MAX_ARCHIVE:
        verify_legacy_layout(body)
    return body, {"artifact_id": artifact["id"], "digest": artifact["digest"]}


def image_candidate(context, *, read=api, fetch_bytes=download, retained=None):
    """Select only a held image-only artifact; upload recovery retains its existing path."""
    body, proof = retained or retained_archive(context, read=read, fetch_bytes=fetch_bytes)
    with zipfile.ZipFile(io.BytesIO(body)) as archive:
        names = archive.namelist()
        if any(name.startswith(("rollout-artifacts/frontend/", PREPARED)) for name in names):
            return None
        require(
            sorted(names) == ["image/fitfinity-image-candidate.json", "release-result.json"]
            and all(entry.file_size <= 5_000_000 for entry in archive.infolist()),
            "Recovery requires an image-only failure or retained upload",
        )
        candidate = json.loads(archive.read("image/fitfinity-image-candidate.json"))
        result = json.loads(archive.read("release-result.json"))
        require(result.get("state") == "held", "Original image failure result missing")
    return {"artifact": proof, "candidate": candidate, "result": result}


BOUNDARY_HOLD = "Install the prepared email boundary before rollout"


def frontend(context, destination, *, read=api, fetch_bytes=download, retained=None):
    """Extract only original frontend bytes after authenticating the complete archive digest."""
    body, proof = retained or retained_archive(context, read=read, fetch_bytes=fetch_bytes)
    prefix = ROLLOUT_ROOT + "dist-api-test/"
    with zipfile.ZipFile(io.BytesIO(body)) as archive:
        entries = archive.infolist()
        names = [entry.filename for entry in entries]
        require(len(names) == len(set(names)), "Duplicate recovery archive member")
        if not any(name.startswith(prefix) for name in names):
            for name in ("release-result.json", "step-handoff.json"):
                require(archive.getinfo(name).file_size <= 100_000, "Oversized hold evidence")
            result = json.loads(archive.read("release-result.json"))
            step = json.loads(archive.read("step-handoff.json"))
            require(
                result.get("state") == "held"
                and result.get("reason")
                in {BOUNDARY_HOLD, "Install the reviewed API permissions boundary before rollout"}
                and step.get("context") == context
                and step.get("next_stage") == "rollout"
                and isinstance(step.get("journals"), dict)
                and "rollout-receipt.json" not in step["journals"]
                and not any(n.startswith(("rollout/", "rollout-artifacts/")) for n in names),
                "Expected boundary hold before rollout intent",
            )
            proof = {**proof, "prepared_only": True}
            prefix = PREPARED
        selected = [
            entry for entry in entries if entry.filename.startswith(prefix) and not entry.is_dir()
        ]
        require(
            selected and sum(entry.file_size for entry in selected) <= MAX_ARCHIVE,
            "Invalid frontend archive",
        )
        for entry in entries:
            path = PurePosixPath(entry.filename)
            require(
                not path.is_absolute()
                and ".." not in path.parts
                and "\\" not in entry.filename
                and not stat.S_ISLNK(entry.external_attr >> 16),
                "Redirected recovery archive member",
            )
        destination.mkdir(parents=True, exist_ok=False)
        for entry in selected:
            require(entry.file_size <= 20 * 1024 * 1024, "Oversized frontend object")
            target = destination / entry.filename.removeprefix(prefix)
            require(
                target.resolve().is_relative_to(destination.resolve()),
                "Frontend path escapes destination",
            )
            target.parent.mkdir(parents=True, exist_ok=True)
            with target.open("xb") as output:
                output.write(archive.read(entry))
    return proof


def receipt_chain(profile, context, call, *, name="rollout-receipt.json"):
    """Verify the complete original journal chain; never select an arbitrary latest receipt."""
    previous, retained = None, None
    for sequence in range(4096):
        try:
            event, checksum = read_event(
                profile,
                run=context["run_id"],
                attempt=context["attempt"],
                name=name,
                sequence=sequence,
                context=context,
                previous_sha256=previous,
                call=call,
            )
        except MissingJournalObject:
            require(retained is not None, "Original rollout journal missing")
            return retained, {
                "sequence": sequence - 1,
                "sha256": previous,
                "bucket": bucket_name(profile),
            }
        previous, retained = checksum, event["receipt"]
    require(False, "Original rollout journal exceeds bounded inspection")


def upload_receipt(profile, context, call):
    """Read the original upload chain using the shared authenticated reader."""
    return receipt_chain(profile, context, call)


def continuation_sources(original_run, previous_run, profile, current, *, read=api):
    """Bind explicit continuation to finished ancestor runs and immutable original artifacts.

    Current dependency changes do not rebuild or relabel the retained application.
    The durable recovery claim and receipt chain are checked before any write.
    """

    def ancestor(source, target):
        return (
            subprocess.run(
                ["git", "merge-base", "--is-ancestor", source, target],
                capture_output=True,
                check=False,
            ).returncode
            == 0
        )

    require(original_run != previous_run, "Distinct original and recovery runs required")
    previous = producer(previous_run, profile, current, read=read, compatible=ancestor)
    original = producer(
        original_run, profile, previous["source_sha"], read=read, compatible=ancestor
    )
    return original, previous
