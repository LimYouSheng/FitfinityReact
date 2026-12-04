"""Complete only a resumed inline release whose temporary workers were already deleted."""

import json
from copy import deepcopy

from hosting_frontend import manifest_hash
from operator_checks import require
from release_observation import digest as receipt_digest
from release_record import STAGES, identity, validate
from release_retirement import digest

KIND = "recovered_inline_completion"
TAIL = STAGES[12:]
UPGRADE = STAGES[6:10]


def schema_current(record):
    """Accept only the complete upgrade branch or four catalog-bound skip receipts."""
    stages = record["stages"]
    require(
        all(stages[name]["outcome"] == "complete" for name in STAGES[:12] if name not in UPGRADE),
        "Required deployment stage was skipped",
    )
    if all(stages[name]["outcome"] == "complete" for name in UPGRADE):
        return False
    catalog = stages["catalog"]
    proof = stages["upgrade"]["evidence"]
    revision = proof.get("revision")
    revisions = (
        catalog["evidence"]
        .get("documents", {})
        .get("schema-probe-receipt.json", {})
        .get("receipt", {})
        .get("catalog", {})
        .get("alembic_revisions")
    )
    require(
        isinstance(revision, str)
        and bool(revision)
        and revisions == [revision]
        and proof
        == {
            "reason": "schema_already_current",
            "revision": revision,
            "catalog_evidence_sha256": catalog["evidence_sha256"],
        }
        and all(
            stages[name]["outcome"] == "not_required"
            and stages[name].get("operation_id") is None
            and stages[name]["evidence"] == proof
            for name in UPGRADE
        ),
        "Upgrade skip evidence differs from the original catalog",
    )
    return True


def bindings(record, profile, receipt):
    """Bind an authenticated final resume receipt to the original unfinished dispatch."""
    validate(record, identity(profile, record["identity"]["source_sha"]))
    require(not record.get("retirement"), "Retired release cannot be completed")
    require(set(record["stages"]) == set(STAGES[:12]), "Only post-rollout recovery is supported")
    schema_current(record)
    pending = record["pending"]
    require(
        pending and pending["stage"] == "resume" and pending["state"] == "dispatch_intent",
        "Original resume intent required",
    )
    require(pending["inputs"]["workflow"] == "aws-release.yml", "Inline release required")
    inputs = pending["inputs"]["inputs"]
    review = json.loads(inputs["review_json"])
    verified = record["stages"]["rollout"]["evidence"]["documents"]["rollout-receipt.json"]
    require(
        receipt.get("state") == "template_verified"
        and receipt.get("milestone_phase") == "resume-health"
        and receipt.get("execution_requested") is True
        and not receipt.get("finalization_requested")
        and receipt.get("review_sha256") == receipt_digest(review)
        and receipt.get("verified_rollout_sha256") == receipt_digest(verified)
        and receipt.get("evidence") == verified["evidence"]
        and receipt["identity"]["source_sha"] == record["identity"]["source_sha"]
        and receipt["identity"]["profile_sha256"] == record["identity"]["profile_sha256"]
        and receipt["identity"]["operation_id"] == review["resumption"]["operation_id"],
        "Original successful resume-health receipt required",
    )
    health = receipt.get("health")
    if health is None:
        frontend_index(record, receipt)
        return review
    require(
        health.get("state") == "health_verified"
        and health.get("review_sha256") == receipt["identity"]["review_sha256"]
        and health.get("evidence_sha256") == receipt_digest(receipt["evidence"]),
        "Original health evidence differs",
    )
    return review


def frontend_index(record, receipt):
    """Recover the index digest from the original authenticated preparation manifest."""
    manifest = (
        record["stages"]["prepare"]["evidence"]["documents"]
        .get("release-readiness.json", {})
        .get("frontend_manifest", {})
    )
    require(
        manifest and manifest_hash(manifest) == receipt["evidence"].get("frontend_sha256"),
        "Original frontend manifest differs",
    )
    return manifest["index.html"]["sha256"]


def prepare(record, profile, receipt, anchor, observation, claim_etag, record_etag, now):
    """Create a fresh review without extending the expired deployment approval."""
    review = bindings(record, profile, receipt)
    require(review["resumption"]["expires_at"] < now, "Original review has not expired")
    require(claim_etag and record_etag, "Both journal versions required")
    require(
        observation["maintenance_tags"]
        == {k: review["maintenance_marker"] for k in ("FitfinityMaintenance", "FitfinitySnapshot")},
        "Original maintenance tags required",
    )
    return {
        "kind": KIND,
        "identity": record["identity"],
        "record_sha256": digest(record),
        "claim_etag": claim_etag,
        "record_etag": record_etag,
        "anchor": anchor,
        "prepared_at": now,
        "expires_at": now + 600,
        "observation": observation,
    }


def reconcile(record, plan, health, caller, now):
    """Preserve old stages and pending intent; explicitly record observed manual recovery."""
    require(
        plan["kind"] == KIND and digest(record.value) == plan["record_sha256"],
        "Reviewed release changed",
    )
    require(plan["prepared_at"] <= now <= plan["expires_at"], "Completion approval expired")
    value = deepcopy(record.value)
    proof = {
        "kind": KIND,
        "review": plan,
        "review_sha256": digest(plan),
        "original_pending": deepcopy(value["pending"]),
        "fresh_observation": health,
        "operator": caller,
        "completed_at": now,
    }
    require(health["maintenance_tags"] == {}, "Maintenance finalization not verified")
    no_upgrade = schema_current(value)
    for stage in TAIL:
        unnecessary = no_upgrade and stage in {"cleanup_upgrade", "cleanup_upgrade_check"}
        evidence = {
            "recovery": proof,
            "stage": stage,
            "observed_outcome": "not_required"
            if unnecessary
            else "maintenance_finalized"
            if stage == "resume"
            else "worker_deletion_verified",
        }
        value["stages"][stage] = {
            "outcome": "not_required" if unnecessary else "complete",
            "operation_id": None
            if unnecessary
            else value["pending"]["operation_id"]
            if stage == "resume"
            else digest(plan)[:32],
            "evidence": evidence,
            "evidence_sha256": digest(evidence),
            "completed_at": now,
        }
    value.update(pending=None, generation=value["generation"] + 1, updated_at=now)
    record.commit(value)
    record.refresh()
    require(record.value == value, "Completion acknowledgement differs; inspect original record")
    return {
        "state": "release_complete",
        "source_sha": value["identity"]["source_sha"],
        "history_preserved": True,
    }


def apply(record, plan, expected_digest, read_claim, observe, aws, now):
    """Persist tag-removal intent before the sole provider mutation; never repeat it."""
    require(digest(plan) == expected_digest and plan["kind"] == KIND, "Reviewed completion changed")
    record.refresh()
    if record.value["pending"] is None:
        proof = record.value["stages"].get("resume", {}).get("evidence", {}).get("recovery", {})
        require(
            proof.get("review_sha256") == expected_digest, "Different completion already recorded"
        )
        return {"state": "release_complete", "already_complete": True}
    require(
        plan["identity"] == record.identity
        and digest(record.value) == plan["record_sha256"]
        and record.etag == plan["record_etag"],
        "Reviewed release changed",
    )
    require(
        plan["prepared_at"] <= now() <= plan["expires_at"]
        and plan["expires_at"] - plan["prepared_at"] == 600,
        "Completion approval expired",
    )

    def unchanged():
        owner, etag = read_claim()
        require(
            owner["identity"] == record.identity and etag == plan["claim_etag"],
            "Target claim changed",
        )
        record.refresh()
        require(
            record.etag == plan["record_etag"] and digest(record.value) == plan["record_sha256"],
            "Release changed during recovery",
        )
        require(plan["prepared_at"] <= now() <= plan["expires_at"], "Completion approval expired")

    unchanged()
    observation = observe()
    require(0 <= now() - observation["health"]["observed_at"] <= 300, "Fresh health required")
    intended = plan["observation"]
    require(
        observation["function_arn"] == intended["function_arn"]
        and observation["workers"] == intended["workers"],
        "Recovery target changed",
    )
    key = (
        "releases/completions/"
        + record.identity["profile_sha256"]
        + "/"
        + record.identity["source_sha"]
        + "/"
        + expected_digest
        + "/intent.json"
    )
    from deployment_journal import MissingJournalObject
    from release_record import encode

    intent = {"review": plan, "review_sha256": expected_digest}
    try:
        existing, _ = record.read(key)
    except MissingJournalObject:
        existing = None
    if existing is None:
        require(
            observation["maintenance_tags"] == intended["maintenance_tags"],
            "Tags changed before original finalization intent",
        )
        unchanged()
        record.write(key, encode(intent), if_none_match="*")
        persisted, _ = record.read(key)
        require(persisted == intent, "Finalization intent acknowledgement differs")
        unchanged()
        aws(
            "lambda",
            "untag_resource",
            {
                "Resource": observation["function_arn"],
                "TagKeys": sorted(intended["maintenance_tags"]),
            },
        )
    else:
        require(existing == intent, "Foreign finalization intent")
        require(
            observation["maintenance_tags"] == {},
            "Finalization outcome uncertain; tag removal will not be repeated",
        )
    final = observe()
    require(0 <= now() - final["health"]["observed_at"] <= 300, "Fresh final health required")
    unchanged()
    return reconcile(record, plan, final, final["caller"], now())
