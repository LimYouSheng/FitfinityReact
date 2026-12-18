"""Continue an applied resume and cleanup from authenticated durable evidence."""

import json
import time
import uuid
from copy import deepcopy

from hosting_frontend import inventory, manifest_hash
from inline_recovery_artifacts import receipt_chain
from operator_checks import require
from release_observation import digest
from release_record import STAGES, next_stage
from release_recovery import claim_key
from release_stage_inputs import document, plan, worker_readiness
from release_stage_results import validate

TAIL = STAGES[STAGES.index("resume") :]


def owns_rollout(value, producer):
    """Bind a previous recovery run to the exact earlier application it installed."""
    proof = value.get("inline_recovery", {})
    rollout = value.get("stages", {}).get("rollout", {}).get("evidence", {})
    return (
        proof.get("code_source") == producer["source_sha"]
        and str(proof.get("run_id")) == producer["run_id"]
        and rollout.get("run_id") == proof.get("run_id")
        and proof.get("producer", {}).get("context", {}).get("source_sha")
        == value["identity"]["source_sha"]
    )


def ready_resume(prior, review, now):
    """Only the retained unexpired, unexecuted concurrency change may advance once."""
    requested = review.get("resumption", {})
    return (
        prior.get("state") == "observed"
        and prior.get("milestone_phase") == "resume-inspect"
        and prior.get("change_set_status") == "CREATE_COMPLETE"
        and prior.get("execution_status") == "AVAILABLE"
        and prior.get("stack_status") == "UPDATE_COMPLETE"
        and "execution_requested" not in prior
        and "finalization_requested" not in prior
        and bool(prior.get("change_set_arn"))
        and requested.get("operation_id") == prior["identity"]["operation_id"]
        and 0 < requested.get("expires_at", 0) - now <= 3600
    )


class TailRecovery:
    """Preserve completed stages and original pending operations across approved runs."""

    def __init__(
        self,
        record,
        profile,
        configuration,
        stages,
        context,
        producer,
        journal_call,
        *,
        clock=time.time,
        pause=time.sleep,
    ):
        self.record, self.profile, self.configuration = record, profile, configuration
        self.stages, self.context, self.producer = stages, context, producer
        self.journal_call, self.clock, self.pause = journal_call, clock, pause

    def owned(self):
        claim, _ = self.record.read(claim_key(self.profile))
        require(claim["identity"] == self.record.identity, "Target claim changed")
        self.record.refresh()
        require(not self.record.value.get("retirement"), "Retired release cannot continue")

    def begin(self):
        self.owned()
        value = self.record.value
        if next_stage(value, self.record.identity)["action"] == "complete":
            return
        require("rollout" in value["stages"], "Completed paused rollout required")
        pending = value["pending"]
        require(
            pending is None or pending["stage"] in TAIL, "Only resume/cleanup recovery supported"
        )
        proof = value.get("tail_recovery")
        if proof:
            require(proof["context"] == self.producer, "Continue the latest retained recovery run")
        files = inventory(self.stages.artifacts / "frontend/release-frontend/dist-api-test")
        verified = document(value, "rollout", "rollout-receipt.json")
        require(
            manifest_hash(files) == verified["evidence"]["frontend_sha256"],
            "Original frontend differs",
        )
        prior, anchor = None, None
        review = None
        if "resume" not in value["stages"]:
            require(pending and pending["stage"] == "resume", "Original resume intent required")
            prior, anchor = receipt_chain(self.profile, self.producer, self.journal_call)
            review = json.loads(pending["inputs"]["inputs"]["review_json"])
            require(
                prior.get("identity", {}).get("source_sha") == value["identity"]["source_sha"]
                and prior.get("identity", {}).get("profile_sha256")
                == value["identity"]["profile_sha256"]
                and prior.get("review_sha256") == digest(review)
                and prior.get("verified_rollout_sha256") == digest(verified)
                and prior.get("evidence") == verified["evidence"]
                and (
                    prior.get("execution_requested") is True
                    or ready_resume(prior, review, self.clock())
                )
                and prior.get("state")
                in {
                    "execute_submitted",
                    "observed",
                    "template_verified",
                    "finalize_submitted",
                    "maintenance_finalized",
                },
                "Authenticated applied resumption required",
            )
        if prior is not None:
            folder = self.stages.root / "tail-recovery"
            folder.mkdir(mode=0o700)
            self.stages.journal(folder / "rollout-receipt.json").save(prior)
        updated = deepcopy(value)
        updated["tail_recovery"] = {
            "context": self.context,
            "producer": self.producer,
            "previous": deepcopy(proof),
            "original_pending": deepcopy(pending),
            "receipt": prior,
            "anchor": anchor,
            "approval": {
                "context": self.context,
                "review_sha256": digest(review),
                "expires_at": int(self.clock()) + 3600,
            },
        }
        updated.update(generation=value["generation"] + 1, updated_at=self.clock())
        self.record.commit(updated)
        self.record.refresh()
        require(self.record.value == updated, "Recovery claim acknowledgement differs")

    def run(self, stage):
        self.owned()
        if stage == "image":
            self.begin()
        value = self.record.value
        if next_stage(value, self.record.identity)["action"] == "complete":
            return {"state": "release_complete", "already_complete": True}
        proof = value.get("tail_recovery", {})
        require(proof.get("context") == self.context, "Another recovery owns this release")
        if stage not in TAIL or stage in value["stages"]:
            return {"state": "stage_complete", "stage": stage, "already_complete": True}
        require(stage == STAGES[len(value["stages"])], "Recovery stage out of order")
        if (
            stage.startswith("cleanup_upgrade")
            and value["stages"]["upgrade"]["outcome"] == "not_required"
        ):
            self.record.skip(
                stage,
                {"reason": "schema_already_current", "recovery_run": self.context["run_id"]},
                self.clock(),
            )
            return {"state": "stage_complete", "stage": stage}
        if stage in {"cleanup_probe", "cleanup_probe_check"} and value.get("inline_recovery"):
            from inline_recovery_runner import observer_record

            value = observer_record(value)
        deadline = self.clock() + 1500
        while worker_readiness(stage, value, self.profile):
            require(self.clock() < deadline, "Recovery worker readiness timed out")
            self.pause(10)
        retained = value["pending"]
        arguments = (
            retained["inputs"]["inputs"]
            if retained
            else plan(stage, value, self.configuration, self.profile, now=self.clock())["inputs"]
        )
        if retained is None:
            self.record.intent(
                stage,
                uuid.uuid4().hex,
                {"workflow": "aws-release.yml", "inputs": arguments},
                self.clock(),
            )
        if stage == "resume":
            self.stages.confirmation = value.get("inline_recovery", {}).get("catalog_confirmation")
            documents = self.stages.recover_resume(
                arguments, self.record.value, proof["receipt"], proof["approval"]
            )
        elif retained and stage in {"cleanup_probe", "cleanup_upgrade"}:
            # A submitted or lost-response deletion is observed, never reissued.
            documents = self.stages.run(stage, {**arguments, "mode": "cleanup-check"}, value)
            for receipt in documents.values():
                require(
                    receipt.get("state") in {"cleanup_pending", "cleanup_verified"}
                    and receipt.get("stack_status") in {"DELETE_IN_PROGRESS", "DELETE_COMPLETE"},
                    "Deletion outcome uncertain; no deletion replay authorized",
                )
                receipt.update(state="cleanup_observed", recovered_by_observation=True)
        else:
            documents = self.stages.run(stage, arguments, value)
        bundle = {
            "source_sha": self.record.identity["source_sha"],
            "run_id": int(self.context["run_id"]),
            "attempt": int(self.context["attempt"]),
            "documents": documents,
        }
        result = validate(stage, bundle, self.record.value, self.profile, now=self.clock())
        self.record.complete(
            self.record.value["pending"]["operation_id"],
            result["evidence"],
            outcome=result["outcome"],
            now=self.clock(),
        )
        return {
            "state": "release_complete"
            if next_stage(self.record.value, self.record.identity)["action"] == "complete"
            else "stage_complete",
            "stage": stage,
        }
