"""Retire only the reviewed maintenance tags after verified release health."""

import os
import re
import time

from deployment_profile import identities
from operator_checks import require
from release_execution import review_identity
from release_observation import digest


def approval_deadline(review, approval, now):
    """Bind renewed resume or finalization authority to this freshly approved canonical job."""
    if approval is None:
        return review["expires_at"]
    context = approval.get("context", {})
    repository = os.environ.get("GITHUB_REPOSITORY")
    require(
        isinstance(repository, str)
        and os.environ.get("GITHUB_ACTIONS") == "true"
        and os.environ.get("GITHUB_EVENT_NAME") == "workflow_dispatch"
        and os.environ.get("GITHUB_REF") == "refs/heads/main"
        and os.environ.get("GITHUB_RUN_ATTEMPT") == "1"
        and context
        == {
            "repository": repository,
            "run_id": os.environ.get("GITHUB_RUN_ID"),
            "attempt": "1",
            "source_sha": os.environ.get("GITHUB_SHA"),
            "workflow_ref": repository + "/.github/workflows/aws-release.yml@refs/heads/main",
        }
        and os.environ.get("GITHUB_WORKFLOW_REF") == context["workflow_ref"]
        and approval.get("review_sha256") == digest(review)
        and type(approval.get("expires_at")) is int
        and 0 < approval["expires_at"] - now <= 3600,
        "Fresh protected finalization recovery approval required",
    )
    return approval["expires_at"]


def finish(
    mode, review, evidence, prior, health, call, persist, *, profile, now=None, approval=None
):
    """Record removal intent once and inspect uncertain tag removal without replay."""
    require(mode in {"finalize", "inspect"}, "Unknown maintenance finalization action")
    clock = time.time if now is None else lambda: now
    target = identities(profile)
    deadline = (
        approval_deadline(review, approval, clock()) if mode != "inspect" else review["expires_at"]
    )
    identity = review_identity(
        review, profile, clock(), recovery=mode == "inspect" or approval is not None
    )
    require(
        review["mode"] == "resume"
        and prior is not None
        and prior.get("identity") == identity
        and prior.get("execution_requested") is True
        and prior.get("state")
        in {"template_verified", "finalize_submitted", "maintenance_finalized"},
        "Verified original resumption receipt required",
    )
    require(
        isinstance(health, dict)
        and health.get("state") == "health_verified"
        and health.get("review_sha256") == digest(review)
        and health.get("evidence_sha256") == digest(evidence)
        and type(health.get("observed_at")) in {int, float}
        and health["observed_at"] <= clock(),
        "Exact-release health evidence required",
    )
    if mode == "inspect":
        require(
            prior.get("finalization_requested") is True
            and prior.get("health") == health
            and prior["state"] in {"finalize_submitted", "maintenance_finalized"},
            "Original finalization intent and health receipt required",
        )
    else:
        require(clock() - health["observed_at"] <= 300, "Fresh exact-release health required")
    caller = call("sts", "get-caller-identity", {})
    require(
        caller.get("Account") == target["account"]
        and re.fullmatch(
            rf"arn:aws:sts::{target['account']}:assumed-role/{re.escape(target['hosting_role'])}/[\w+=,.@-]+",
            caller.get("Arn", ""),
        ),
        "Exact hosting operator required",
    )
    arn = (
        f"arn:aws:lambda:{target['region']}:{target['account']}:"
        f"function:{target['runtime_function']}"
    )
    function = call("lambda", "get-function", {"FunctionName": target["runtime_function"]})
    require(
        function.get("Configuration", {}).get("FunctionArn") == arn
        and isinstance(function.get("Tags"), dict)
        and not function.get("TagsError"),
        "Exact runtime tags required",
    )
    tags = function["Tags"]
    keys = [key for key in ("FitfinityMaintenance", "FitfinitySnapshot") if key in tags]
    require(
        all(tags[key] == review["maintenance_marker"] for key in keys),
        "Foreign maintenance ownership prevents finalization",
    )
    receipt = {**prior, "health": health}
    if mode == "inspect":
        receipt["state"] = "maintenance_finalized" if not keys else "finalize_submitted"
        persist(receipt)
        return receipt
    require(
        prior.get("state") == "template_verified"
        and not prior.get("finalization_requested")
        and "FitfinityMaintenance" in keys,
        "Inspect original finalization; never replay removal",
    )
    receipt.update(state="finalize_submitted", finalization_requested=True)
    persist(dict(receipt))
    observed = clock()
    require(
        0 < deadline - observed <= 3600 and 0 <= observed - health["observed_at"] <= 300,
        "Review or health expired before tag removal",
    )
    call("lambda", "untag-resource", {"Resource": arn, "TagKeys": keys})
    # A successful response is not a receipt of the subsequent observed tag state.
    return receipt
