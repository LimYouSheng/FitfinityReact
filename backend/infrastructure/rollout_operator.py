"""Run reviewed frontend, runtime and resumption steps from protected Actions."""

import argparse
import json
import os
import re
import subprocess
import time
from copy import deepcopy
from pathlib import Path

import resumption_operator
from deployment_profile import identities, load
from hosting_frontend import source_check
from operation_journal import Journal
from operator_checks import require
from operator_errors import retain_failure
from portable_hosting import bindings
from release_artifacts import collect
from release_execution import template
from release_features import (
    check_rollout_access,
    external_identity,
    installed_owner,
    recovery_state,
    restore_state,
)
from release_frontend import transfer
from release_observation import digest
from release_plan import prepare
from release_rollout import advance
from rollout_provider import aws
from schema_probe_artifacts import fetch, run_binding

MODES = {"upload", "upload-inspect", "create", "inspect", "execute", "verify"}
MODES |= resumption_operator.MODES | {"deploy", "resume"}
RECOVERY = {"upload-inspect", "inspect", "verify"} | resumption_operator.RECOVERY


def metadata(value, source, profile, *, recovery=False):
    """Validate source-bound metadata without retaining raw runtime templates."""
    target = identities(profile)
    require(
        set(value) - {"feature_values", "external_boundary"}
        == {
            "source_sha",
            "profile_sha256",
            "operation_id",
            "expires_at",
            "stack_arn",
            "original_template_sha256",
            "candidate_template_sha256",
            "maintenance_marker",
        },
        "Exact rollout metadata required",
    )
    if "feature_values" in value:
        bindings(profile, value["feature_values"])
        require("features" in value["feature_values"], "Explicit feature flags required")
    if "external_boundary" in value:
        require("feature_values" in value, "External owner requires explicit feature review")
        external_identity(value["external_boundary"], profile)
    require(
        value["source_sha"] == source
        and re.fullmatch(r"[a-f0-9]{40}", source)
        and value["profile_sha256"] == target["profile_sha256"]
        and re.fullmatch(r"[a-f0-9]{32}", value["operation_id"])
        and type(value["expires_at"]) is int
        and (recovery or 0 < value["expires_at"] - time.time() <= 3600),
        "Source, target or review expiry differs",
    )
    for field in ("original_template_sha256", "candidate_template_sha256"):
        require(re.fullmatch(r"[a-f0-9]{64}", value[field]), "Exact template hash required")
    prefix = (
        f"arn:aws:cloudformation:{target['region']}:{target['account']}:stack/"
        + target["hosting_stack"]
        + "/"
    )
    require(
        re.fullmatch(re.escape(prefix) + r"[a-f0-9-]+", value["stack_arn"]), "Wrong rollout stack"
    )
    require(
        re.fullmatch(
            r"[a-f0-9]{32}:[a-f0-9]{40}:" + target["profile_sha256"], value["maintenance_marker"]
        ),
        "Matching maintenance ownership required",
    )
    return value


def fetch_prior(run_id, destination, source, profile, *, recovery=False, require_success=False):
    """Retrieve original intent from a verified manual-main source lineage."""
    require(re.fullmatch(r"[1-9][0-9]*", run_id or ""), "Original rollout run required")
    repository = profile["github_repository"]
    run = json.loads(
        subprocess.check_output(
            ["gh", "api", f"repos/{repository}/actions/runs/{run_id}"], text=True
        )
    )
    if require_success:
        require(run.get("conclusion") == "success", "Successful verified rollout producer required")
    require(
        run.get("conclusion") in {"success", "failure", "cancelled"},
        "Original run must have finished",
    )
    producer, attempt = run_binding(
        {**run, "conclusion": "success"},
        "aws-rollout",
        None if recovery else source,
        profile=profile,
    )
    if recovery:
        subprocess.run(["git", "merge-base", "--is-ancestor", source, producer], check=True)
        subprocess.run(["git", "merge-base", "--is-ancestor", producer, "HEAD"], check=True)
    subprocess.run(
        [
            "gh",
            "run",
            "download",
            run_id,
            "--repo",
            repository,
            "--name",
            f"fitfinity-rollout-{run_id}-{attempt}",
            "--dir",
            str(destination),
        ],
        check=True,
    )


def original_metadata(template_value, *, feature_values=None, profile=None):
    """Retain artifact pointers and validated public feature settings for recovery."""
    resources = template_value["Resources"]
    version = resources["ApiAlias"]["Properties"]["FunctionVersion"]
    output = template_value.get("Outputs", {}).get("FunctionVersion")
    require(output is None or output.get("Value") == version, "Version output differs from alias")
    origins = resources["Distribution"]["Properties"]["DistributionConfig"]["Origins"]
    frontend = [row for row in origins if row.get("Id") == "frontend"]
    require(len(frontend) == 1, "Exact frontend origin required")
    return {
        "image": resources["ApiFunction"]["Properties"]["Code"]["ImageUri"],
        "version": deepcopy(version),
        "frontend": frontend[0]["OriginPath"],
        **(
            {"features": recovery_state(template_value, profile)}
            if feature_values is not None
            else {}
        ),
    }


def restore_original(candidate, pointers, *, feature_values=None, profile=None):
    """Reconstruct the hashed base without storing environment variables in receipts."""
    require(
        isinstance(pointers, dict)
        and set(pointers)
        == (
            {"image", "version", "frontend"}
            | ({"features"} if feature_values is not None else set())
        ),
        "Original release pointers required",
    )
    original = deepcopy(candidate)
    resources = original["Resources"]
    added = resources["ApiAlias"]["Properties"]["FunctionVersion"]["Fn::GetAtt"][0]
    require(re.fullmatch(r"ReleaseVersion[a-f0-9]{56}", added), "Reviewed new version required")
    del resources[added]
    resources["ApiFunction"]["Properties"]["Code"] = {"ImageUri": pointers["image"]}
    resources["ApiAlias"]["Properties"]["FunctionVersion"] = deepcopy(pointers["version"])
    origins = resources["Distribution"]["Properties"]["DistributionConfig"]["Origins"]
    for row in origins:
        if row.get("Id") == "frontend":
            row["OriginPath"] = pointers["frontend"]
    if "FunctionVersion" in original.get("Outputs", {}):
        original["Outputs"]["FunctionVersion"]["Value"] = deepcopy(pointers["version"])
    if feature_values is not None:
        original = restore_state(original, pointers["features"], feature_values, profile)
    return original


def expanded_rollout(review, original, candidate):
    """Pass only a hosting-owned boundary logical ID to the hosting change-set validator."""
    boundary = None
    if "feature_values" in review and "external_boundary" not in review:
        binding = original["Resources"]["ApiRole"]["Properties"]["PermissionsBoundary"]
        require(
            isinstance(binding, dict) and set(binding) == {"Ref"},
            "External boundary owner review required",
        )
        boundary = binding["Ref"]
    return {
        **{
            key: value
            for key, value in review.items()
            if key
            not in {
                "original_template_sha256",
                "candidate_template_sha256",
                "feature_values",
                "external_boundary",
            }
        },
        "original_template": original,
        "candidate_template": candidate,
        "mode": "rollout",
        "boundary_resource": boundary,
    }


def execute_step(
    mode, review, evidence, root, call, persist, *, profile, prior=None, confirmation=None
):
    """Reconstruct only the reviewed template and preserve metadata-only recovery receipts."""
    from upgrade_continuity import bind_marker

    bind_marker(review, evidence)
    require(mode in MODES, "Unknown rollout mode")
    require(mode != "create" or prior is None, "Inspect original creation; never replay")
    if prior is not None:
        require(prior.get("review_sha256") == digest(review), "Original review receipt required")
        require(prior.get("evidence") == evidence, "Original evidence receipt required")
    original_release = prior.get("original_release") if prior else None
    feature_args = {"feature_values": review.get("feature_values"), "profile": profile}

    def save(value):
        persist(
            {
                **value,
                "review_sha256": digest(review),
                "evidence": evidence,
                "original_release": original_release,
            }
        )

    folder = root / "frontend/release-frontend/dist-api-test"
    if mode in {"upload", "upload-inspect"}:
        frontend_review = {
            key: review[key] for key in ("source_sha", "profile_sha256", "stack_arn", "expires_at")
        }
        frontend_review["manifest_sha256"] = evidence["frontend_sha256"]
        return transfer(
            frontend_review,
            folder,
            profile,
            call,
            save,
            prior=prior,
            inspect=mode == "upload-inspect",
        )
    require(mode == "create" or prior is not None, "Original change-set receipt required")
    owner = review.get("external_boundary")
    external = None
    candidate = None
    if mode in {"inspect", "verify"}:
        # CloudFormation may consume the change set as soon as execution starts.
        # Its stack template can still be the reviewed base until the update progresses.
        submitted = prior.get("execution_requested") is True
        require(mode != "verify" or submitted, "Original execution intent required")
        observed = template(
            call, review["stack_arn"], None if submitted else "release-" + review["operation_id"]
        )
        if submitted and digest(observed) == review["original_template_sha256"]:
            original = observed
            require(
                original_metadata(original, **feature_args) == original_release,
                "Original release pointers differ",
            )
        else:
            candidate = observed
            require(
                digest(candidate) == review["candidate_template_sha256"],
                "Candidate template review differs",
            )
            original = restore_original(candidate, original_release, **feature_args)
    else:
        original = template(call, review["stack_arn"])
        require(
            digest(original) == review["original_template_sha256"],
            "Observed stack template changed",
        )
        original_release = original_metadata(original, **feature_args)
    if candidate is None:
        if owner is not None:
            external = installed_owner(call, owner, profile)
        plan = prepare(
            original,
            observed_template_sha256=digest(original),
            source_sha=review["source_sha"],
            image_digest=evidence["image_digest"],
            frontend_sha256=evidence["frontend_sha256"],
            boundary_template=external,
            boundary_template_sha256=owner["template_sha256"] if owner else None,
            **feature_args,
        )
        if owner is not None:
            require(
                not plan["feature_review"]["boundary_update_required"]
                and plan["feature_review"]["boundary_resource"] == owner["logical_id"],
                "Verify the separately installed external boundary before releasing",
            )
        candidate = plan["candidate_template"]
    require(
        digest(original) == review["original_template_sha256"], "Original template recovery differs"
    )
    require(
        digest(candidate) == review["candidate_template_sha256"],
        "Candidate template review differs",
    )
    if review.get("feature_values") and mode != "inspect":
        check_rollout_access(
            review, candidate if mode == "verify" else original, call, profile, external
        )
    expanded = expanded_rollout(review, original, candidate)
    image = (
        json.loads((root / "image/fitfinity-image-candidate.json").read_text())
        if mode in {"create", "execute"}
        else {}
    )
    return advance(
        mode,
        expanded,
        evidence,
        image,
        folder,
        call,
        save,
        profile=profile,
        prior=None if mode == "create" else prior,
        confirmation=confirmation,
    )


def reviewed_source(review, current, mode):
    """Permit ancestor-source recovery while refusing writes from superseded reviews."""
    require(re.fullmatch(r"[a-f0-9]{40}", current or ""), "Exact checkout source required")
    source = review.get("source_sha", "")
    require(re.fullmatch(r"[a-f0-9]{40}", source), "Exact reviewed source required")
    if mode in RECOVERY:
        subprocess.run(["git", "merge-base", "--is-ancestor", source, current], check=True)
    else:
        require(source == current, "New writes require the current reviewed main source")
    return source


def main():
    """Fetch before credentials, then execute one explicit step with a durable journal."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("phase", choices=["fetch", "execute"])
    parser.add_argument("--profile", required=True)
    args = parser.parse_args()
    profile = load(args.profile)
    current_source = os.environ["GITHUB_SHA"]
    require(
        os.environ.get("GITHUB_REPOSITORY") == profile["github_repository"]
        and os.environ.get("GITHUB_REF") == "refs/heads/main"
        and os.environ.get("GITHUB_EVENT_NAME") == "workflow_dispatch"
        and os.environ.get("GITHUB_WORKFLOW_REF")
        == profile["github_repository"] + "/.github/workflows/aws-rollout.yml@refs/heads/main",
        "Protected manual main rollout required",
    )
    mode = os.environ["ROLLOUT_MODE"]
    require(mode in MODES, "Unknown rollout mode")
    review_input = json.loads(os.environ["ROLLOUT_REVIEW"])
    source = reviewed_source(review_input, current_source, mode)
    source_check(Path.cwd(), current_source)
    is_resume = mode in resumption_operator.MODES or mode == "resume"
    resumption = review_input.get("resumption") if is_resume else None
    original_input = (
        {key: value for key, value in review_input.items() if key != "resumption"}
        if is_resume
        else review_input
    )
    review = metadata(original_input, source, profile, recovery=mode in RECOVERY or is_resume)
    if is_resume:
        review = {
            **review,
            "resumption": resumption_operator.validate(resumption, recovery=mode in RECOVERY),
        }
    require(
        digest(review) == os.environ["ROLLOUT_REVIEW_SHA256"], "Reviewed metadata digest differs"
    )
    root = Path(os.environ["RUNNER_TEMP"])
    artifacts = root / "rollout-artifacts"
    prior = root / "rollout-prior/rollout-receipt.json"
    verified_path = root / "rollout-verified/rollout-receipt.json"
    if args.phase == "fetch":
        require(
            mode not in {"deploy", "resume"} or not os.environ.get("ROLLOUT_PRIOR_RUN"),
            "Milestones start once; use the retained phase for recovery",
        )
        if is_resume:
            fetch_prior(
                resumption["verified_run"],
                verified_path.parent,
                source,
                profile,
                recovery=mode in RECOVERY,
                require_success=True,
            )
        if mode in RECOVERY:
            fetch_prior(
                os.environ.get("ROLLOUT_PRIOR_RUN"), prior.parent, source, profile, recovery=True
            )
            retained = json.loads(prior.read_text())
            require(retained.get("review_sha256") == digest(review), "Original review differs")
            evidence = retained["evidence"]
            if mode in {"upload-inspect", "resume-health"}:
                fetch(
                    "review",
                    evidence["producer_runs"]["frontend"],
                    artifacts / "frontend",
                    source,
                    profile=profile,
                )
        else:
            runs = json.loads(os.environ["ROLLOUT_RUNS"])
            evidence = collect(
                Path.cwd(),
                artifacts,
                runs,
                source=source,
                profile=profile,
                database="fitfinity",
                schema_action="upgrade" if "upgrade" in runs else "unchanged",
            )
            if os.environ.get("ROLLOUT_PRIOR_RUN"):
                fetch_prior(os.environ["ROLLOUT_PRIOR_RUN"], prior.parent, source, profile)
        if is_resume:
            verified = json.loads(verified_path.read_text())
            require(
                verified.get("state") == "template_verified"
                and verified.get("review_sha256") == digest(original_input)
                and verified.get("evidence") == evidence
                and "resumption_plan_sha256" not in verified,
                "Verified rollout evidence differs",
            )
        from upgrade_continuity import bind_marker

        bind_marker(review, evidence)
        (root / "rollout-evidence.json").write_text(json.dumps(evidence) + "\n")
        return
    source_check(Path.cwd(), current_source)
    evidence = json.loads((root / "rollout-evidence.json").read_text())
    confirmation_path = artifacts / "catalog-confirmation.json"
    confirmation = json.loads(confirmation_path.read_text()) if confirmation_path.exists() else None
    journal = Journal(root / "rollout-receipt.json")
    try:
        step = resumption_operator.execute_step if is_resume else execute_step
        extra = {"verified": json.loads(verified_path.read_text())} if is_resume else {}

        def run(selected, previous, persist):
            return step(
                selected,
                review,
                evidence,
                artifacts,
                lambda service, operation, values: aws(
                    service, operation, values, profile=profile, read_only=selected in RECOVERY
                ),
                lambda receipt: persist(
                    {**receipt, "catalog_confirmation": confirmation} if confirmation else receipt
                ),
                profile=profile,
                confirmation=confirmation,
                prior=previous,
                **extra,
            )

        if mode in {"deploy", "resume"}:
            from release_milestones import rollout_milestone

            require(not prior.exists(), "Inspect original milestone; do not replay")
            rollout_milestone(mode, run, journal.save)
        elif mode in {"verify", "resume-verify"}:
            from release_milestones import Milestone, verify_submitted

            verify_submitted(Milestone(run, journal.save), mode, json.loads(prior.read_text()))
        else:
            run(mode, json.loads(prior.read_text()) if prior.exists() else None, journal.save)
    except Exception as error:
        raise retain_failure(journal, error, "Rollout") from None


if __name__ == "__main__":
    main()
