"""Authenticate retained recovery journals and read live state without replaying operations."""

from datetime import datetime

from deployment_journal import MissingJournalObject, read_event
from deployment_profile import identities
from operator_checks import require
from recovered_retirement import check_evidence
from release_maintenance import check_snapshot_tags, verified_snapshot
from release_observation import digest as template_digest
from release_recovery import inventory
from release_retirement import bindings, digest
from retirement_observation import stack, template
from schema_probe_artifacts import run_binding


def receipt(profile, run_id, workflow, name, github, *, read=read_event):
    """Read a complete hash chain, tied to a successful protected manual run."""
    repository = profile["github_repository"]
    run = github(f"repos/{repository}/actions/runs/{run_id}")
    source, attempt = run_binding(run, workflow.removesuffix(".yml"), profile=profile)
    require(run.get("id") == run_id, "Recovery run ID differs")
    context = {
        "repository": repository,
        "run_id": str(run_id),
        "attempt": str(attempt),
        "source_sha": source,
        "workflow_ref": f"{repository}/.github/workflows/{workflow}@refs/heads/main",
    }
    previous, last = None, None
    for sequence in range(128):
        try:
            event, checksum = read(
                profile,
                run=run_id,
                attempt=attempt,
                name=name,
                sequence=sequence,
                context=context,
                previous_sha256=previous,
            )
        except MissingJournalObject:
            require(last is not None, "Recovery run has no retained journal")
            return {
                "run_id": run_id,
                "attempt": attempt,
                "workflow": workflow,
                "source_sha": source,
                "journal_sha256": previous,
                "receipt": last,
                "created_at": run["created_at"],
                "updated_at": run["updated_at"],
            }
        previous, last = checksum, event["receipt"]
    raise RuntimeError("Recovery journal exceeds bounded inspection")


def ancestor(repository, older, newer, github):
    """Require canonical GitHub ancestry; equality is allowed for the deployed source."""
    if older == newer:
        return True
    comparison = github(f"repos/{repository}/compare/{older}...{newer}")
    require(
        comparison.get("status") == "ahead"
        and comparison.get("merge_base_commit", {}).get("sha") == older,
        "Recovery source ancestry differs",
    )
    return True


def quiescent(repository, github):
    """Reject active AWS workflows across all sources, including waiting approvals."""
    active = []
    for status in ("queued", "in_progress", "waiting", "pending", "requested"):

        def read(path, status=status):
            page = path.rsplit("page=", 1)[1]
            return github(
                f"repos/{repository}/actions/runs?status={status}&per_page=100&page={page}"
            )

        rows = inventory(repository, "unused", "unused", read)["workflow_runs"]
        active.extend(
            row["id"] for row in rows if row.get("path", "").startswith(".github/workflows/aws-")
        )
    require(not active, "AWS workflow active; finish or cancel it before reconciliation")
    return active


def workers(target, aws):
    """Read all stack summaries; do not interpret missing/denied reads as deletion."""
    token, seen, active = None, set(), []
    for _ in range(100):
        result = aws("cloudformation", "list_stacks", {"NextToken": token} if token else {})
        require(isinstance(result.get("StackSummaries"), list), "Incomplete worker inventory")
        active.extend(
            row["StackId"]
            for row in result["StackSummaries"]
            if row["StackName"] in {target["probe_name"], target["upgrade_name"]}
            and row["StackStatus"] != "DELETE_COMPLETE"
        )
        token = result.get("NextToken")
        if not token:
            require(not active, "Temporary deployment worker still exists")
            return active
        require(token not in seen, "Worker pagination repeated")
        seen.add(token)
    raise RuntimeError("Worker inventory exceeds bounded inspection")


def observe(record, profile, successor, github, aws, recovery):
    """Bind original backup, later resumption, deleted workers and exact current runtime."""
    maintenance, probe, _ = bindings(record, recovered=True)
    target = identities(profile)
    repository = profile["github_repository"]
    main_path = f"repos/{repository}/git/ref/heads/main"
    require(
        aws("sts", "get_caller_identity", {})["Account"] == target["account"],
        "Wrong recovery account",
    )
    require(github(main_path)["object"]["sha"] == successor, "Successor must be current main")
    ancestor(repository, record["identity"]["source_sha"], successor, github)
    quiescent(repository, github)
    snapshot = receipt(
        profile, recovery["snapshot_run"], "aws-maintenance.yml", "maintenance-receipt.json", github
    )
    resume = receipt(
        profile, recovery["resume_run"], "aws-rollout.yml", "rollout-receipt.json", github
    )
    ancestor(repository, record["identity"]["source_sha"], resume["source_sha"], github)
    ancestor(repository, resume["source_sha"], successor, github)
    backup = verified_snapshot(
        snapshot["receipt"],
        snapshot["receipt"]["snapshot_arn"],
        target,
        record["identity"]["source_sha"],
    )
    function = aws("lambda", "get_function", {"FunctionName": target["runtime_function"]})
    cfg = function["Configuration"]
    arn = (
        f"arn:aws:lambda:{target['region']}:{target['account']}:function:"
        + target["runtime_function"]
    )
    require(
        cfg.get("FunctionArn") == arn
        and isinstance(function.get("Tags"), dict)
        and not function.get("TagsError"),
        "Runtime identity or tags differ",
    )
    alias = aws(
        "lambda",
        "get_alias",
        {"FunctionName": target["runtime_function"], "Name": target["runtime_alias"]},
    )
    require(
        alias.get("AliasArn") == arn + ":" + target["runtime_alias"]
        and not alias.get("RoutingConfig", {}).get("AdditionalVersionWeights"),
        "Runtime alias differs",
    )
    serving = aws(
        "lambda",
        "get_function",
        {"FunctionName": target["runtime_function"], "Qualifier": alias["FunctionVersion"]},
    )
    require(
        serving["Configuration"]["FunctionArn"] == arn + ":" + alias["FunctionVersion"],
        "Serving version differs",
    )
    hosting = stack(aws, maintenance["hosting_stack_arn"])
    deleted = stack(aws, probe["stack_id"])
    tags = {row["Key"]: row["Value"] for row in deleted.get("Tags", [])}
    databases = aws("rds", "describe_db_instances", {"DBInstanceIdentifier": target["database"]})[
        "DBInstances"
    ]
    require(len(databases) == 1, "Exact database required")
    db = databases[0]
    require(
        db.get("DBInstanceArn")
        == f"arn:aws:rds:{target['region']}:{target['account']}:db:{target['database']}"
        and db.get("StorageEncrypted") is True
        and db.get("PubliclyAccessible") is False
        and db.get("Engine") == "postgres",
        "Database protection or identity differs",
    )
    snapshots = aws("rds", "describe_db_snapshots", {"DBSnapshotIdentifier": backup["arn"]})[
        "DBSnapshots"
    ]
    require(len(snapshots) == 1, "Exact recovered snapshot required")
    snap = snapshots[0]
    require(
        snap.get("DBSnapshotArn") == backup["arn"]
        and snap.get("DbiResourceId") == maintenance["database_resource_id"]
        and snap.get("DBInstanceIdentifier") == target["database"]
        and snap.get("Encrypted") is True
        and snap.get("SnapshotType") == "manual",
        "Snapshot identity differs",
    )
    check_snapshot_tags(
        aws("rds", "list_tags_for_resource", {"ResourceName": backup["arn"]})["TagList"],
        backup["tags"],
    )
    result = {
        "main_source": successor,
        "ancestor": True,
        "deployed_ancestor": True,
        "recovery_before_resume": datetime.fromisoformat(
            snapshot["updated_at"].replace("Z", "+00:00")
        )
        < datetime.fromisoformat(resume["created_at"].replace("Z", "+00:00")),
        "active_release_runs": quiescent(repository, github),
        "active_workers": workers(target, aws),
        "snapshot": snapshot,
        "resume": resume,
        "live": {
            "runtime_state": cfg.get("State"),
            "runtime_update": cfg.get("LastUpdateStatus"),
            "runtime_revision": cfg.get("RevisionId"),
            "capacity": aws(
                "lambda", "get_function_concurrency", {"FunctionName": target["runtime_function"]}
            ).get("ReservedConcurrentExecutions"),
            "maintenance_markers": {
                k: v
                for k, v in function["Tags"].items()
                if k in {"FitfinityMaintenance", "FitfinitySnapshot"}
            },
            "version": alias["FunctionVersion"],
            "image_digest": serving["Code"]["ResolvedImageUri"].split("@")[-1],
            "hosting_stack_id": hosting["StackId"],
            "hosting_status": hosting["StackStatus"],
            "hosting_template_sha256": template_digest(template(aws, hosting["StackId"])),
            "database_resource_id": db["DbiResourceId"],
            "database_status": db["DBInstanceStatus"],
            "snapshot_arn": snap["DBSnapshotArn"],
            "snapshot_status": snap["Status"],
            "probe_stack_id": deleted["StackId"],
            "probe_status": deleted["StackStatus"],
            "probe_template_sha256": digest(template(aws, deleted["StackId"])),
            "probe_tags": {
                k: tags[k]
                for k in (
                    "FitfinityOperation",
                    "FitfinitySource",
                    "FitfinityProfile",
                    "FitfinityTemplate",
                )
                if k in tags
            },
        },
    }
    require(
        github(main_path)["object"]["sha"] == successor, "Main changed during recovery inspection"
    )
    check_evidence(record, successor, result)
    return result
