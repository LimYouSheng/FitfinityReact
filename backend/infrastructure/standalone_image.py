"""Authenticate a standalone scan hold for explicit image reuse by the coordinator."""

import hashlib
import re

from ci_scope import same_application
from operator_checks import require
from release_receipts import MAX_ARCHIVE, documents, download
from release_verification import api, verify


def retained(
    run_id,
    profile,
    current,
    *,
    read=api,
    fetch_bytes=download,
    compatible=same_application,
    verify_source=verify,
):
    """Bind the original manual run, external CI and complete candidate archive."""
    require(re.fullmatch(r"[1-9][0-9]*", run_id or ""), "Exact standalone image run required")
    repository = profile["github_repository"]
    root = f"repos/{repository}"
    run = read(f"{root}/actions/runs/{run_id}")
    source = run.get("head_sha", "")
    require(
        run.get("id") == int(run_id)
        and run.get("run_attempt") == 1
        and run.get("status") == "completed"
        and run.get("conclusion") == "failure"
        and run.get("path") == ".github/workflows/aws-image.yml"
        and run.get("event") == "workflow_dispatch"
        and run.get("head_branch") == "main"
        and run.get("repository", {}).get("full_name") == repository
        and run.get("head_repository", {}).get("full_name") == repository
        and re.fullmatch(r"[a-f0-9]{40}", source)
        and compatible(source, current),
        "Standalone image producer or application inputs differ",
    )
    jobs = read(f"{root}/actions/runs/{run_id}/attempts/1/jobs?per_page=100")
    rows = jobs.get("jobs", [])
    require(jobs.get("total_count") == len(rows) == 3, "Incomplete standalone image jobs")
    for name, outcome in (("source", "success"), ("verify", "success"), ("image", "failure")):
        selected = [row for row in rows if row.get("name") == name]
        require(
            len(selected) == 1 and selected[0].get("conclusion") == outcome,
            "Standalone source verification or scan hold missing",
        )
    listing = read(f"{root}/actions/runs/{run_id}/artifacts?per_page=100")
    rows = listing.get("artifacts", [])
    require(listing.get("total_count") == len(rows), "Incomplete image artifact inventory")
    matches = [row for row in rows if row.get("name") == f"fitfinity-image-candidate-{run_id}-1"]
    require(len(matches) == 1, "Exact standalone image artifact required")
    artifact = matches[0]
    require(
        artifact.get("expired") is False
        and type(artifact.get("id")) is int
        and artifact["id"] > 0
        and type(artifact.get("size_in_bytes")) is int
        and 0 < artifact["size_in_bytes"] <= MAX_ARCHIVE,
        "Standalone image artifact expired or invalid",
    )
    body = fetch_bytes(f"{root}/actions/artifacts/{artifact['id']}/zip")
    require(
        isinstance(body, bytes)
        and len(body) <= MAX_ARCHIVE
        and artifact.get("digest") == "sha256:" + hashlib.sha256(body).hexdigest(),
        "Standalone image artifact checksum differs",
    )
    values = documents(body, ("fitfinity-image-candidate.json", "image-verification.json"))
    evidence = values["image-verification.json"]
    require(
        evidence.get("source_sha") == source
        and evidence.get("repository") == repository
        and evidence.get("state") == "source_verified"
        and type(evidence.get("verification_run")) is int,
        "Standalone external CI evidence differs",
    )
    verified = verify_source(str(evidence["verification_run"]), source, profile, read)
    require(verified == evidence, "Standalone external CI receipt changed")
    return {
        "context": {
            "repository": repository,
            "run_id": run_id,
            "attempt": "1",
            "source_sha": source,
            "workflow_ref": repository + "/.github/workflows/aws-image.yml@refs/heads/main",
        },
        "verification": verified,
        "artifact": {"artifact_id": artifact["id"], "digest": artifact["digest"]},
        "candidate": values["fitfinity-image-candidate.json"],
    }
