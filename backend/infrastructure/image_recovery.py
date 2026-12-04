"""Accept a published coordinator image without rebuilding or replaying publication."""

import json
import re
from copy import deepcopy
from datetime import UTC, datetime

from deployment_profile import identities
from image_acceptance import ExistingImage
from operator_checks import require
from release_image import scan_policy, sha
from release_observation import digest
from release_recovery import claim_key
from release_stage_inputs import plan
from release_stage_results import validate


def candidate_binding(candidate, producer, profile, files):
    """Bind the failed published build to its authenticated original source and producer."""
    target = identities(profile)
    uri = target["registry"] + "/" + target["image_repository"]
    image_digest = candidate.get("image_digest", "")
    require(
        candidate.get("account") == target["account"]
        and candidate.get("region") == target["region"]
        and candidate.get("profile_sha256") == target["profile_sha256"]
        and candidate.get("revision") == producer["source_sha"]
        and re.fullmatch(r"sha256:[a-f0-9]{64}", image_digest)
        and candidate.get("image_uri") == uri + "@" + image_digest
        and candidate.get("image_tag")
        == f"{uri}:commit-{producer['source_sha']}-{producer['run_id']}-{producer['attempt']}"
        and candidate.get("runtime_build_complete") is True
        and candidate.get("image_published") is True
        and candidate.get("candidate_ready") is False
        and candidate.get("scan_policy_passed") is False
        and candidate.get("application_deployed") is False
        and candidate.get("live_authentication_accepted") is False
        and re.fullmatch(r"sha256:[a-f0-9]{64}", candidate.get("config_digest", ""))
        and candidate.get("source_files") == files
        and "backend/Dockerfile" in files
        and candidate.get("source_sha256")
        == sha(json.dumps(files, sort_keys=True, separators=(",", ":")).encode()),
        "Retained image does not bind the failed published build",
    )


def accept(candidate, producer, profile, files, *, now, reader=None):
    """Read the exact manifest and current scan, producing a separate acceptance receipt."""
    candidate_binding(candidate, producer, profile, files)
    reader = reader or ExistingImage({"cloud_write_attempts": []}, profile=profile)
    reader.identity()
    target = identities(profile)
    response = reader.aws(
        "ecr",
        "batch-get-image",
        "--registry-id",
        target["account"],
        "--repository-name",
        target["image_repository"],
        "--image-ids",
        "imageDigest=" + candidate["image_digest"],
    )
    require(
        not response.get("failures") and len(response.get("images", [])) == 1,
        "Retained published image missing",
    )
    row = response["images"][0]
    raw = row.get("imageManifest", "")
    manifest = json.loads(raw)
    require(
        row.get("registryId") == target["account"]
        and row.get("repositoryName") == target["image_repository"]
        and row.get("imageId", {}).get("imageDigest") == candidate["image_digest"]
        and "sha256:" + sha(raw.encode()) == candidate["image_digest"]
        and manifest.get("schemaVersion") == 2
        and manifest.get("mediaType")
        in {
            "application/vnd.oci.image.manifest.v1+json",
            "application/vnd.docker.distribution.manifest.v2+json",
        }
        and manifest.get("config", {}).get("digest") == candidate["config_digest"],
        "Retained ECR manifest differs from published build",
    )
    pages = reader.scan(candidate["image_digest"], read_only=True)
    decision = {}
    counts = scan_policy(
        pages,
        candidate["image_digest"],
        datetime.fromtimestamp(now, UTC),
        profile=profile,
        source_files=files,
        decision=decision,
    )
    accepted = deepcopy(candidate)
    for key in ("error", "failure_type"):
        accepted.pop(key, None)
    accepted.update(
        candidate_ready=True,
        scan_policy_passed=True,
        scan_pages=pages,
        scan_acceptance=decision,
        severity_counts=counts,
        recovery_acceptance={"accepted_at": now, "original_candidate_sha256": digest(candidate)},
    )
    return accepted


def recover(record, profile, configuration, context, metadata, files, *, now, evaluate=accept):
    """Complete the original image intent once with immutable failure and acceptance evidence."""
    owned(record, profile)
    producer = metadata["context"]
    pending = record.value["pending"]
    require(
        not record.value["stages"]
        and not record.value.get("inline_recovery")
        and producer["source_sha"] == record.identity["source_sha"]
        and context["attempt"] == "1"
        and context["run_id"] != producer["run_id"]
        and pending is not None
        and pending["stage"] == "image"
        and pending["state"] == "dispatch_intent"
        and pending["inputs"]
        == {
            "workflow": "aws-release.yml",
            "inputs": plan("image", record.value, configuration, profile, now=now)["inputs"],
        },
        "Only the original pending image intent can be recovered",
    )
    material = metadata["image"]
    accepted = evaluate(material["candidate"], producer, profile, files, now=now)
    proof = {
        "context": context,
        "producer": producer,
        "original_pending": deepcopy(pending),
        "material": deepcopy(material),
    }
    bundle = {
        "source_sha": record.identity["source_sha"],
        "run_id": int(context["run_id"]),
        "attempt": 1,
        "documents": {"fitfinity-image-candidate.json": accepted},
        "image_recovery": proof,
    }
    result = validate("image", bundle, record.value, profile, now=now)
    record.complete(pending["operation_id"], result["evidence"], outcome=result["outcome"], now=now)
    expected = deepcopy(record.value)
    record.refresh()
    require(record.value == expected, "Image recovery acknowledgement differs")
    return accepted


def owned(record, profile):
    """Refuse changed target ownership or retired records before recovery effects."""
    claim, _ = record.read(claim_key(profile))
    require(claim.get("identity") == record.identity, "Target claim changed")
    record.refresh()
    require(not record.value.get("retirement"), "Retired release cannot be recovered")


def continuation(record, profile, context, metadata):
    """Permit subsequent stages only within the same accepted recovery run."""
    owned(record, profile)
    proof = record.value["stages"].get("image", {}).get("evidence", {}).get("image_recovery", {})
    require(
        proof.get("context") == context
        and proof.get("producer") == metadata["context"]
        and proof.get("material") == metadata["image"],
        "Image recovery ownership changed; inspect retained intent",
    )
