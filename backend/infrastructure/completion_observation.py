"""Authenticate an inline journal and recheck the serving release and deleted workers."""

import hashlib
import json
import re

from deployment_journal import MissingJournalObject, bucket_name, run_key
from deployment_journal import aws as journal_aws
from deployment_profile import identities
from operator_checks import require
from recovered_observation import quiescent, workers
from release_completion import bindings, frontend_index, schema_current
from release_health import read_url, verify_installed
from release_observation import digest
from release_record import identity, validate
from retirement_observation import stack, template


def receipt(profile, anchor, github, read=None, *, record=None):
    """Authenticate a reviewed checkpoint and every subsequent same-run journal event."""
    run_id, sequence = anchor["run_id"], anchor["sequence"]
    require(
        type(run_id) is int and run_id > 0 and type(sequence) is int and sequence >= 0,
        "Exact journal position required",
    )
    require(re.fullmatch(r"[a-f0-9]{64}", anchor["sha256"]), "Reviewed journal digest required")
    repository = profile["github_repository"]
    run = github(f"repos/{repository}/actions/runs/{run_id}")
    require(
        run.get("id") == run_id
        and run.get("status") == "completed"
        and run.get("path") == ".github/workflows/aws-release.yml"
        and run.get("head_branch") == "main"
        and run.get("event") in {"workflow_dispatch", "workflow_run"}
        and run.get("repository", {}).get("full_name") == repository,
        "Original completed canonical inline run required",
    )
    attempt = run["run_attempt"]
    prefix = run_key(run_id, attempt, "rollout-receipt.json")
    reader = read or (
        lambda key: journal_aws(
            profile,
            "get-object",
            {"Bucket": bucket_name(profile), "ExpectedBucketOwner": profile["account"], "Key": key},
        )
    )
    body = reader(prefix + f"{sequence:08d}.json")
    require(hashlib.sha256(body).hexdigest() == anchor["sha256"], "Reviewed journal bytes differ")
    event = json.loads(body)
    require(
        event.get("schema_version") == 1
        and event.get("sequence") == sequence
        and event.get("context")
        == {
            "repository": repository,
            "run_id": str(run_id),
            "attempt": str(attempt),
            "source_sha": run["head_sha"],
            "workflow_ref": repository + "/.github/workflows/aws-release.yml@refs/heads/main",
        },
        "Journal producer differs",
    )
    source = run["head_sha"]
    if record is not None:
        validate(record, identity(profile, record["identity"]["source_sha"]))
        source = record["identity"]["source_sha"]
        if source != run["head_sha"]:
            evidence = record["stages"].get("image", {}).get("evidence", {})
            proof = evidence.get("image_recovery", {})
            require(
                evidence.get("source_sha") == source
                and evidence.get("run_id") == run_id
                and evidence.get("attempt") == attempt
                and proof.get("context") == event["context"]
                and proof.get("producer", {}).get("source_sha") == source,
                "Original image recovery producer differs",
            )
    require(
        event["receipt"].get("identity", {}).get("source_sha") == source,
        "Journal receipt source differs from its producer",
    )
    previous = anchor["sha256"]
    # The handoff advances only after a whole stage succeeds. A failed resume can
    # therefore append valid events beyond the last completed rollout checkpoint.
    for position in range(sequence + 1, sequence + 4097):
        try:
            body = reader(prefix + f"{position:08d}.json")
        except MissingJournalObject:
            return event["receipt"]
        successor = json.loads(body)
        require(
            successor.get("schema_version") == 1
            and successor.get("context") == event["context"]
            and successor.get("sequence") == position
            and successor.get("previous_sha256") == previous
            and (
                successor.get("receipt") == {"state": "not_started", "deployment_decision": "HOLD"}
                or successor.get("receipt", {}).get("identity", {}).get("source_sha") == source
            ),
            "Journal continuation identity or hash chain differs",
        )
        previous, event = hashlib.sha256(body).hexdigest(), successor
    require(False, "Journal continuation exceeds bounded inspection")


def observe(record, profile, original, github, aws, *, read=read_url):
    """Verify immutable release identity, current health and exact worker deletion."""
    review = bindings(record, profile, original)
    target = identities(profile)
    caller = aws("sts", "get_caller_identity", {})
    require(caller.get("Account") == target["account"], "Wrong recovery account")
    quiescent(profile["github_repository"], github)
    workers(target, aws)
    no_upgrade = schema_current(record)
    deleted = []
    for stage, name, resource in (
        ("probe_create", "schema-probe-receipt.json", "probe_name"),
        ("upgrade_create", "schema-upgrade-receipt.json", "upgrade_name"),
    ):
        if stage == "upgrade_create" and no_upgrade:
            continue
        prior = record["stages"][stage]["evidence"]["documents"][name]
        arn = prior["stack_id"]
        require(
            re.fullmatch(
                f"arn:aws:cloudformation:{target['region']}:{target['account']}:stack/{target[resource]}/[\\w-]+",
                arn,
            ),
            "Worker ARN differs",
        )
        row = stack(aws, arn)
        if stage == "probe_create":
            prepared = record["stages"]["prepare"]["evidence"]["documents"][
                "schema-probe-review/review.json"
            ]
            tags = dict(
                FitfinityOperation=prior["operation_id"],
                FitfinitySource=record["identity"]["source_sha"],
                FitfinityProfile=record["identity"]["profile_sha256"],
                FitfinityTemplate=prepared["template_sha256"],
            )
        else:
            tags = prior["identity"]
        actual = {t["Key"]: t["Value"] for t in row.get("Tags", [])}
        require(
            row["StackStatus"] == "DELETE_COMPLETE"
            and all(actual.get(k) == v for k, v in tags.items()),
            "Owned worker deletion required",
        )
        deleted.append({"stack_id": arn, "status": row["StackStatus"], "tags": tags})
    candidate = template(aws, review["stack_arn"])
    require(
        digest(candidate) == original["candidate_template_sha256"],
        "Installed resume template differs",
    )
    deployed = {"stack_arn": review["stack_arn"], "candidate_template": candidate}
    health = verify_installed(
        deployed,
        original["evidence"],
        lambda service, operation, values: aws(service, operation.replace("-", "_"), values),
        read,
        original["health"]["frontend_sha256"]
        if "health" in original
        else frontend_index(record, original),
        profile=profile,
    )
    if "health" in original:
        require(
            health["function_version"] == original["health"]["function_version"]
            and health["domain"] == original["health"]["domain"],
            "Serving identity changed",
        )
    function = aws("lambda", "get_function", {"FunctionName": target["runtime_function"]})
    arn = (
        f"arn:aws:lambda:{target['region']}:{target['account']}:function:"
        + target["runtime_function"]
    )
    require(
        function.get("Configuration", {}).get("FunctionArn") == arn
        and isinstance(function.get("Tags"), dict)
        and not function.get("TagsError"),
        "Exact runtime tags required",
    )
    tags = {
        k: v
        for k, v in function["Tags"].items()
        if k in {"FitfinityMaintenance", "FitfinitySnapshot"}
    }
    require(
        all(v == review["maintenance_marker"] for v in tags.values()), "Foreign maintenance tags"
    )
    return {
        "health": health,
        "workers": deleted,
        "maintenance_tags": tags,
        "function_arn": arn,
        "caller": caller["Arn"],
    }
