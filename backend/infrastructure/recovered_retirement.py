"""Validate terminal retirement after a backup was recovered and a later release resumed."""

import re

from maintenance_operator import digest as approval_digest
from operator_checks import require
from release_observation import digest as template_digest
from release_retirement import bindings


def check_evidence(record, successor, evidence):
    """Keep pending history intact; require authenticated recovery and current owned resources."""
    maintenance, probe, review = bindings(record, recovered=True)
    source = record["identity"]["source_sha"]
    profile = record["identity"]["profile_sha256"]
    require(
        re.fullmatch(r"[a-f0-9]{40}", successor or "")
        and successor != source
        and evidence.get("main_source") == successor
        and evidence.get("ancestor") is True
        and evidence.get("active_release_runs") == []
        and evidence.get("active_workers") == [],
        "Current descendant and quiescent release target required",
    )
    snapshot = evidence["snapshot"]["receipt"]
    resume = evidence["resume"]["receipt"]
    for name, workflow in (("snapshot", "aws-maintenance.yml"), ("resume", "aws-rollout.yml")):
        proof = evidence[name]
        require(
            proof.get("workflow") == workflow
            and type(proof.get("run_id")) is int
            and proof["run_id"] > 0
            and type(proof.get("attempt")) is int
            and proof["attempt"] > 0
            and re.fullmatch(r"[a-f0-9]{64}", proof.get("journal_sha256", ""))
            and proof.get("source_sha") == proof["receipt"]["identity"]["source_sha"]
            and proof["receipt"]["identity"]["profile_sha256"] == profile,
            "Authenticated recovery journal required",
        )
    require(
        snapshot["identity"]["source_sha"] == source
        and snapshot["identity"]["operation_id"] == maintenance["operation_id"]
        and snapshot["identity"]["review_sha256"] == template_digest(maintenance)
        # Dispatch approval and persisted runtime receipt have different byte contracts.
        and record["pending"]["inputs"]["inputs"]["review_sha256"] == approval_digest(maintenance)
        and snapshot.get("state") == "snapshot_ready"
        and snapshot.get("snapshot_requested") is True
        and snapshot.get("pause_record", {}).get("state") == "template_verified"
        and snapshot["pause_record"]["stack_arn"] == maintenance["hosting_stack_arn"],
        "Recovered snapshot must belong to the original backup review",
    )
    deployed = resume["identity"]["source_sha"]
    require(
        deployed != source
        and evidence.get("deployed_ancestor") is True
        and evidence.get("recovery_before_resume") is True
        and resume.get("state") == "maintenance_finalized"
        and resume.get("finalization_requested") is True
        and resume.get("execution_requested") is True
        and resume.get("health", {}).get("state") == "health_verified"
        and resume.get("evidence", {}).get("source_sha") == deployed
        and resume["evidence"].get("profile_sha256") == profile
        and resume["stack_arn"] == maintenance["hosting_stack_arn"],
        "Later successful resumption on the same hosting stack required",
    )
    live = evidence["live"]
    require(
        live.get("runtime_state") == "Active"
        and live.get("runtime_update") == "Successful"
        and live.get("capacity") == maintenance["previous_concurrency"]
        and live.get("maintenance_markers") == {}
        and live.get("version") == resume["health"]["function_version"]
        and live.get("image_digest") == resume["evidence"]["image_digest"]
        and live.get("hosting_stack_id") == resume["stack_arn"]
        and live.get("hosting_status") == "UPDATE_COMPLETE"
        and live.get("hosting_template_sha256") == resume["candidate_template_sha256"]
        and live.get("database_resource_id") == maintenance["database_resource_id"]
        and live.get("database_status") == "available"
        and live.get("snapshot_arn") == snapshot["snapshot_arn"]
        and live.get("snapshot_status") == "available",
        "Live target must match the completed manual deployment and original database",
    )
    require(
        live.get("probe_stack_id") == probe["stack_id"]
        and live.get("probe_status") == "DELETE_COMPLETE"
        and live.get("probe_template_sha256") == review["template_sha256"]
        and live.get("probe_tags")
        == {
            "FitfinityOperation": probe["operation_id"],
            "FitfinitySource": source,
            "FitfinityProfile": profile,
            "FitfinityTemplate": review["template_sha256"],
        },
        "Exact original probe deletion required",
    )
