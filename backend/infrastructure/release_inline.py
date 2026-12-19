"""Coordinate a complete release in one protected job with durable stage evidence."""

import json
import os
import sys
import time
import uuid
from pathlib import Path

from deployment_journal import RemoteJournal, bucket_name, release_store
from deployment_journal import aws as journal_aws
from deployment_profile import fingerprint, load
from email_deployment import configured
from hosting_frontend import source_check
from operation_journal import Journal
from operator_checks import require
from operator_errors import OperatorFailure, safe_reason
from release_coordinator import load_or_start, source_evidence
from release_credentials import Credentials, configured_roles
from release_inline_stages import Stages
from release_readiness import migration_chain
from release_record import STAGES, ReleaseRecord, next_stage
from release_stage_inputs import plan, worker_readiness
from release_stage_results import validate
from release_verification import discover


def role_for(stage):
    """Retain each operation's dedicated role instead of combining its IAM permissions."""
    if stage == "image":
        return "image"
    if stage == "backup":
        return "maintenance"
    if stage in {
        "probe_create",
        "catalog",
        "post_upgrade_catalog",
        "cleanup_probe",
        "cleanup_probe_check",
    }:
        return "probe"
    if stage in {
        "upgrade_create",
        "upgrade_inspect",
        "upgrade",
        "cleanup_upgrade",
        "cleanup_upgrade_check",
    }:
        return "upgrade"
    return "hosting" if stage in {"observation", "rollout", "resume"} else "journal"


def drive(
    record,
    profile,
    configuration,
    stages,
    credentials,
    verify,
    *,
    run_id,
    clock=time.time,
    pause=time.sleep,
    budget=9000,
    only_stage=None,
):
    """Complete sequential stages once; retain uncertain writes for explicit recovery."""
    load_or_start(record, profile, verify, clock())
    selected = next_stage(record.value, record.identity)
    if selected["action"] == "complete":
        return {"state": "release_complete", "already_complete": True}
    require(
        (only_stage is not None or not record.value["stages"]) and record.value["pending"] is None,
        "Existing release evidence requires recovery; no mutation was replayed",
    )
    deadline = clock() + budget
    head = migration_chain(Path(__file__).parents[1] / "migrations/versions")[-1]["revision"]
    while clock() < deadline:
        source_evidence(record, verify)
        selected = next_stage(record.value, record.identity)
        if selected["action"] == "complete":
            return {"state": "release_complete", "run_id": run_id}
        require(selected["action"] == "prepare", "Pending or retired release requires recovery")
        stage = selected["stage"]
        require(only_stage is None or stage == only_stage, "Release step is out of order")
        if stage in {
            "upgrade_prepare",
            "upgrade_create",
            "upgrade_inspect",
            "upgrade",
            "cleanup_upgrade",
            "cleanup_upgrade_check",
        }:
            catalog = record.value["stages"]["catalog"]
            revisions = catalog["evidence"]["documents"]["schema-probe-receipt.json"]["receipt"][
                "catalog"
            ]["alembic_revisions"]
            if revisions == [head]:
                record.skip(
                    stage,
                    {
                        "reason": "schema_already_current",
                        "revision": head,
                        "catalog_evidence_sha256": catalog["evidence_sha256"],
                    },
                    clock(),
                )
                if only_stage:
                    return {"state": "stage_complete", "stage": stage}
                continue
        with credentials.use(role_for(stage)):
            waiting = worker_readiness(stage, record.value, profile)
            if waiting:
                pause(min(10, max(0, deadline - clock())))
                continue
            inputs = plan(stage, record.value, configuration, profile, now=clock())["inputs"]
            operation = uuid.uuid4().hex
            record.intent(
                stage, operation, {"workflow": "aws-release.yml", "inputs": inputs}, clock()
            )
            print(f"Release stage: {stage}", flush=True)
            documents = stages.run(stage, inputs, record.value)
            bundle = {
                "source_sha": record.identity["source_sha"],
                "run_id": run_id,
                "attempt": int(os.environ["GITHUB_RUN_ATTEMPT"]),
                "documents": documents,
            }
            if "standalone-image-provenance.json" in documents:
                bundle["standalone_image"] = {
                    "context": {
                        "run_id": str(run_id),
                        "attempt": os.environ["GITHUB_RUN_ATTEMPT"],
                        "source_sha": os.environ["GITHUB_SHA"],
                        "repository": profile["github_repository"],
                        "workflow_ref": os.environ["GITHUB_WORKFLOW_REF"],
                    },
                    "material": documents["standalone-image-provenance.json"],
                }
            result = validate(stage, bundle, record.value, profile, now=clock())
            record.complete(operation, result["evidence"], outcome=result["outcome"], now=clock())
            if only_stage:
                state = (
                    "release_complete"
                    if next_stage(record.value, record.identity)["action"] == "complete"
                    else "stage_complete"
                )
                return {"state": state, "stage": stage}
    raise RuntimeError("Release deadline reached; inspect saved evidence before recovery")


def configuration():
    """Check exact main source, target, roles and opt-ins before any AWS request."""
    repository = os.environ["GITHUB_REPOSITORY"]
    require(
        os.environ.get("GITHUB_ACTIONS") == "true"
        and os.environ.get("GITHUB_REF") == "refs/heads/main"
        and os.environ.get("GITHUB_EVENT_NAME") in {"workflow_dispatch", "workflow_run"}
        and os.environ.get("GITHUB_WORKFLOW_REF")
        == repository + "/.github/workflows/aws-release.yml@refs/heads/main",
        "Canonical protected main release job required",
    )
    profile = load(os.environ["DEPLOYMENT_PROFILE"])
    require(profile["github_repository"] == repository, "Release repository differs")
    require(
        os.environ.get("FITFINITY_JOURNAL_BUCKET") == bucket_name(profile),
        "Exact journal bucket required",
    )
    value = json.loads(os.environ["FITFINITY_RELEASE_CONFIG_JSON"])
    require(
        value.get("profile_sha256") == fingerprint(profile)
        and isinstance(value.get("probe"), dict)
        and isinstance(value.get("target"), str)
        and load("env:" + value["target"]) == profile,
        "Reviewed release configuration differs",
    )
    configured(value, profile)
    configured_roles(profile)
    for flag in (
        "AWS_ORCHESTRATION_ENABLED",
        "AWS_IMAGE_RELEASE_ENABLED",
        "AWS_SCHEMA_PROBE_ENABLED",
        "AWS_MAINTENANCE_ENABLED",
        "AWS_SCHEMA_UPGRADE_ENABLED",
        "AWS_ROLLOUT_ENABLED",
    ):
        require(os.environ.get(flag) == "true", f"Enable reviewed {flag} first")
    require(
        not any(key.startswith("AWS_ENDPOINT_URL") for key in os.environ),
        "Endpoint override refused",
    )
    source_check(Path.cwd(), os.environ["GITHUB_SHA"])
    return profile, value


def main():
    """Retain complete or held outcomes; never report a partial release as success."""
    profile, value = configuration()
    args = sys.argv[1:]
    require(
        args == ["--preflight"] or (len(args) == 2 and args[0] == "--stage" and args[1] in STAGES),
        "Unknown release arguments",
    )
    recovery_run = os.environ.get("FITFINITY_RECOVERY_RUN", "")
    continuation_run = os.environ.get("FITFINITY_CONTINUATION_RUN", "")
    image_run = os.environ.get("FITFINITY_IMAGE_RUN", "")
    require(
        not image_run or not (recovery_run or continuation_run),
        "Standalone image input cannot be combined with recovery",
    )
    require(not continuation_run or recovery_run, "Continuation requires the original release run")
    recovery_metadata = Path(os.environ["RUNNER_TEMP"]) / "inline-recovery-producer.json"
    image_metadata = Path(os.environ["RUNNER_TEMP"]) / "standalone-image-producer.json"
    if recovery_run or image_run:
        require(
            os.environ.get("GITHUB_EVENT_NAME") == "workflow_dispatch"
            and os.environ.get("GITHUB_RUN_ATTEMPT") == "1",
            "Recovery requires a fresh manual approved run, never a rerun",
        )
    if args == ["--preflight"]:
        if image_run:
            from image_recovery_source import prepare
            from standalone_image import retained

            material = retained(image_run, profile, os.environ["GITHUB_SHA"])
            prepare(
                Path.cwd(),
                Path(os.environ["RUNNER_TEMP"]) / "release-original-source",
                material["context"],
                material,
                profile,
            )
            with image_metadata.open("x") as stream:
                json.dump(material, stream)
        if recovery_run:
            from inline_recovery_artifacts import (
                continuation_sources,
                frontend,
                image_candidate,
                producer,
                retained_archive,
            )

            previous = None
            if continuation_run:
                original, previous = continuation_sources(
                    recovery_run, continuation_run, profile, os.environ["GITHUB_SHA"]
                )
            else:
                original = producer(recovery_run, profile, os.environ["GITHUB_SHA"])
            destination = (
                Path(os.environ["RUNNER_TEMP"])
                / "release-evidence/rollout-artifacts/frontend/release-frontend/dist-api-test"
            )
            archive = retained_archive(original)
            material = None if previous else image_candidate(original, retained=archive)
            if material is not None:
                from image_recovery_source import prepare

                prepare(
                    Path.cwd(),
                    Path(os.environ["RUNNER_TEMP"]) / "release-original-source",
                    original,
                    material,
                    profile,
                )
                artifact = material["artifact"]
            else:
                artifact = frontend(original, destination, retained=archive)
                if artifact.get("prepared_only"):
                    from image_recovery_source import checkout

                    require(not previous, "Boundary recovery requires only the original run")
                    checkout(
                        Path.cwd(),
                        Path(os.environ["RUNNER_TEMP"]) / "release-original-source",
                        original["source_sha"],
                    )
            with recovery_metadata.open("x") as stream:
                json.dump(
                    {
                        "context": original,
                        "artifact": artifact,
                        "continuation": previous,
                        "image": material,
                    },
                    stream,
                )
        from delivery_setup import release_summary

        if summary := os.environ.get("GITHUB_STEP_SUMMARY"):
            with Path(summary).open("a") as stream:
                stream.write(release_summary(value))
        print("Release bindings checked; no AWS requests made")
        return
    code_source = os.environ["GITHUB_SHA"]
    metadata = json.loads(recovery_metadata.read_text()) if recovery_run else {}
    imported_image = json.loads(image_metadata.read_text()) if image_run else None
    require(
        imported_image is None or imported_image["context"]["run_id"] == image_run,
        "Standalone image producer changed",
    )
    original = metadata.get("context")
    previous = metadata.get("continuation")
    require((previous or {}).get("run_id", "") == continuation_run, "Continuation producer changed")
    require(
        (not recovery_run and original is None)
        or (
            bool(recovery_run)
            and isinstance(original, dict)
            and original.get("run_id") == recovery_run
        ),
        "Recovery producer changed",
    )
    source = (
        imported_image["context"]["source_sha"]
        if imported_image
        else original["source_sha"]
        if original
        else code_source
    )
    credentials = Credentials(profile)
    read, write = release_store(profile)

    def retained_read(*args, **kwargs):
        with credentials.use("journal"):
            return read(*args, **kwargs)

    def retained_write(*args, **kwargs):
        with credentials.use("journal"):
            return write(*args, **kwargs)

    remote = {}
    context = {
        "repository": profile["github_repository"],
        "run_id": os.environ["GITHUB_RUN_ID"],
        "attempt": os.environ["GITHUB_RUN_ATTEMPT"],
        "source_sha": code_source,
        "workflow_ref": os.environ["GITHUB_WORKFLOW_REF"],
    }

    def remote_call(operation, values, body=None):
        with credentials.use("journal"):
            return journal_aws(profile, operation, values, body)

    def journal(path):
        if path.name not in remote:
            remote[path.name] = RemoteJournal(profile, context, path.name, call=remote_call)
            if path.name in prior.get("journals", {}):
                head = prior["journals"][path.name]
                remote[path.name].sequence = head["sequence"]
                remote[path.name].previous = head["previous"]
        return Journal(path, remote=remote[path.name])

    root = Path(os.environ["RUNNER_TEMP"]) / "release-evidence"
    root.mkdir(mode=0o700, exist_ok=True)
    handoff = root / "step-handoff.json"
    stage = args[1]
    prior = {}
    if stage == STAGES[0]:
        require(not handoff.exists(), "Existing local release requires recovery")
    else:
        prior = json.loads(handoff.read_text())
        require(
            prior["context"] == context and prior["next_stage"] == stage,
            "Original same-run stage handoff required",
        )
    if original is not None and not metadata.get("image"):
        from release_recovery import claim_key

        claim, _ = retained_read(claim_key(profile))
        claimed_source = claim["identity"]["source_sha"]
        if claimed_source != source:
            candidate = ReleaseRecord(profile, claimed_source, retained_read, retained_write)
            candidate.refresh()
            image_proof = (
                candidate.value["stages"]
                .get("image", {})
                .get("evidence", {})
                .get("image_recovery", {})
            )
            tail_proof = candidate.value.get("tail_recovery", {})
            imported_proof = (
                candidate.value["stages"]
                .get("image", {})
                .get("evidence", {})
                .get("standalone_image", {})
            )
            from release_tail_recovery import owns_rollout

            # The image stage transfers ownership. Later processes must see the exact
            # new owner and its producer, then verify the same immediate predecessor.
            if tail_proof and stage != STAGES[0]:
                require(
                    tail_proof.get("context") == context and tail_proof.get("producer") == original,
                    "Recovery producer or current owner changed after handoff",
                )
                tail_proof = tail_proof.get("previous") or {}
            if tail_proof:
                authorized = tail_proof.get("context") == original
            else:
                authorized = (
                    owns_rollout(candidate.value, original)
                    or image_proof.get("context") == original
                    or imported_proof.get("context") == original
                )
            require(authorized, "Recovery producer does not own the claimed application")
            source = claimed_source
    record = ReleaseRecord(profile, source, retained_read, retained_write)
    prepared = metadata.get("artifact", {}).get("prepared_only") is True
    try:
        if not original or prepared or metadata.get("image"):
            from release_stage_inputs import check_boundary, check_publisher

            if stage == "image":
                with credentials.use("journal"):
                    check_boundary(value, profile)
            if stage == "observation" and value.get("message_socket_api_id"):
                with credentials.use("journal"):
                    snapshot = check_boundary(value, profile)
                with credentials.use("hosting"):
                    check_publisher(value, profile, snapshot)
        repo = (
            Path(os.environ["RUNNER_TEMP"]) / "release-original-source"
            if metadata.get("image") or imported_image or prepared
            else Path.cwd()
        )
        stages = Stages(repo, root, profile, journal, retained_image=imported_image)
        if imported_image:
            from release_verification import verify

            discover(code_source, profile)
            verification = verify(
                str(imported_image["verification"]["verification_run"]), source, profile
            )
            source_check(repo, source)
            if stage == "image":
                with credentials.use("image"):
                    stages.prepare_retained_image(source)
            result = drive(
                record,
                profile,
                value,
                stages,
                credentials,
                lambda: verification,
                run_id=int(context["run_id"]),
                only_stage=stage,
            )
        elif metadata.get("image"):
            from image_recovery import continuation, recover
            from image_recovery_source import source_files
            from release_verification import verify

            discover(code_source, profile)
            record.refresh()
            verification = verify(
                str(record.value["verification"]["verification_run"]), source, profile
            )
            if stage == "image":
                accepted = recover(
                    record,
                    profile,
                    value,
                    context,
                    metadata,
                    source_files(repo, source),
                    now=time.time(),
                )
                folder = root / "image"
                folder.mkdir(mode=0o700)
                (folder / "fitfinity-image-candidate.json").write_text(json.dumps(accepted))
                (folder / "original-image-candidate.json").write_text(
                    json.dumps(metadata["image"]["candidate"])
                )
                result = {"state": "stage_complete", "stage": stage}
            else:
                source_check(repo, source)
                continuation(record, profile, context, metadata)
                result = drive(
                    record,
                    profile,
                    value,
                    stages,
                    credentials,
                    lambda: verification,
                    run_id=int(context["run_id"]),
                    only_stage=stage,
                )
        elif original is not None:
            from inline_recovery_runner import Recovery
            from release_stage_inputs import document
            from release_verification import verify

            discover(code_source, profile)
            record.refresh()
            verify(str(record.value["verification"]["verification_run"]), source, profile)
            image_folder = stages.artifacts / "image"
            if stage == "image":
                image_folder.mkdir(mode=0o700)
                with (image_folder / "fitfinity-image-candidate.json").open("x") as stream:
                    json.dump(
                        document(record.value, "image", "fitfinity-image-candidate.json"), stream
                    )
            from release_tail_recovery import TailRecovery

            recovery_type = (
                TailRecovery
                if "rollout" in record.value["stages"]
                and (
                    record.value["pending"] is None
                    or record.value["pending"]["stage"] in STAGES[12:]
                )
                else Recovery
            )
            options = {} if recovery_type is TailRecovery else {"continuation": previous}
            if prepared:
                from prepared_recovery import PreparedRecovery

                recovery_type = PreparedRecovery
                options = {"artifact": metadata["artifact"]}
            result = recovery_type(
                record,
                profile,
                value,
                stages,
                context,
                (previous or original) if recovery_type is TailRecovery else original,
                lambda operation, values: remote_call(operation, values),
                **options,
            ).run(stage)
        else:
            result = drive(
                record,
                profile,
                value,
                stages,
                credentials,
                lambda: discover(source, profile),
                run_id=int(os.environ["GITHUB_RUN_ID"]),
                only_stage=stage,
            )
    except Exception as error:
        result = {
            "state": "held",
            "reason": safe_reason(error),
            "next": "Inspect retained stage intent and receipts; do not replay mutations",
        }
        if isinstance(error, OperatorFailure) and error.evidence:
            key = "health_failure" if "health_attempts" in error.evidence else "invocation_failure"
            result[key] = error.evidence
    if result["state"] in {"stage_complete", "release_complete"}:
        index = STAGES.index(stage)
        heads = dict(prior.get("journals", {}))
        heads.update(
            {
                name: {"sequence": item.sequence, "previous": item.previous}
                for name, item in remote.items()
            }
        )
        handoff.write_text(
            json.dumps(
                {
                    "context": context,
                    "journals": heads,
                    "next_stage": STAGES[index + 1] if index + 1 < len(STAGES) else None,
                }
            )
        )
    (root / "release-result.json").write_text(json.dumps(result, indent=2) + "\n")
    with Path(os.environ["GITHUB_STEP_SUMMARY"]).open("a") as stream:
        stream.write("\nRelease outcome\n\n```json\n" + json.dumps(result, indent=2) + "\n```\n")
    require(
        result["state"] in {"stage_complete", "release_complete"},
        "Release incomplete; inspect retained evidence",
    )


if __name__ == "__main__":
    main()
