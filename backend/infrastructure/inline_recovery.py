"""Bind manual inline-upload recovery to retained history and fresh protected approval."""

import json
from copy import deepcopy

from operator_checks import require
from release_observation import digest
from release_record import STAGES, identity, validate


def bindings(record, profile, original):
    """Accept only an interrupted upload before any hosting change-set intent."""
    validate(record, identity(profile, record["identity"]["source_sha"]))
    require(not record.get("retirement"), "Retired release cannot be continued")
    require(set(record["stages"]) == set(STAGES[:11]), "Only pre-rollout upload recovery supported")
    pending = record.get("pending")
    require(
        pending
        and pending["stage"] == "rollout"
        and pending["state"] == "dispatch_intent"
        and pending["inputs"]["workflow"] == "aws-release.yml",
        "Original inline rollout intent required",
    )
    review = json.loads(pending["inputs"]["inputs"]["review_json"])
    require(
        review.get("source_sha") == record["identity"]["source_sha"]
        and review.get("profile_sha256") == record["identity"]["profile_sha256"]
        and pending["inputs"]["inputs"].get("review_sha256") == digest(review),
        "Original pending review identity differs",
    )
    frontend = {
        key: review[key] for key in ("source_sha", "profile_sha256", "stack_arn", "expires_at")
    }
    frontend["manifest_sha256"] = original.get("evidence", {}).get("frontend_sha256")
    require(
        original.get("identity") == frontend
        and original.get("review_sha256") == digest(review)
        and original.get("milestone_phase") in {"upload", "upload-inspect"}
        and original.get("state") in {"uploading", "verified"}
        and original.get("original_release") is None
        and not original.get("execution_requested")
        and not original.get("change_set_id")
        and original.get("evidence", {}).get("source_sha") == record["identity"]["source_sha"]
        and original.get("evidence", {}).get("profile_sha256")
        == record["identity"]["profile_sha256"],
        "Authenticated pre-change upload receipt required",
    )
    require(
        isinstance(original.get("objects"), dict)
        and all(value in {"submitted", "verified"} for value in original["objects"].values()),
        "Recognized original upload object states required",
    )
    return review


def begin(record, profile, original, *, run_id, code_source, producer, now):
    """Claim one protected recovery run without clearing or replacing pending intent."""
    review = bindings(record.value, profile, original)
    require(type(run_id) is int and run_id > 0, "Exact recovery run required")
    require("inline_recovery" not in record.value, "Recovery already started; inspect its journal")
    value = deepcopy(record.value)
    value["inline_recovery"] = {
        "run_id": run_id,
        "code_source": code_source,
        "producer": producer,
        "original_pending": deepcopy(value["pending"]),
        "original_upload": deepcopy(original),
        "original_review": review,
        "started_at": now,
    }
    value.update(generation=value["generation"] + 1, updated_at=now)
    record.commit(value)
    record.refresh()
    require(record.value == value, "Recovery claim acknowledgement differs")
    return deepcopy(value["inline_recovery"])


def renew_rollout(record, *, run_id, confirmation, now):
    """Record fresh approval for unchanged intent; preserve every completed stage and old review."""
    value = deepcopy(record.value)
    recovery = value["inline_recovery"]
    require(recovery["run_id"] == run_id, "Different recovery owns this release")
    require(value["pending"] == recovery["original_pending"], "Pending rollout changed")
    require("rollout_review" not in recovery, "Rollout renewal already recorded; inspect intent")
    require(
        confirmation.get("evidence_sha256") == digest(recovery["original_upload"]["evidence"]),
        "Fresh catalog belongs to different rollout evidence",
    )
    review = {**recovery["original_review"], "expires_at": int(now) + 3600}
    recovery.update(rollout_review=review, catalog_confirmation=deepcopy(confirmation))
    inputs = value["pending"]["inputs"]["inputs"]
    inputs.update(review_json=json.dumps(review), review_sha256=digest(review))
    value.update(generation=value["generation"] + 1, updated_at=now)
    record.commit(value)
    record.refresh()
    require(record.value == value, "Rollout renewal acknowledgement differs")
    return review
