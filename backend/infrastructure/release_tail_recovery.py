"""Continue an applied resume and cleanup from authenticated durable evidence."""

import json
import time
import uuid
from copy import deepcopy

from hosting_frontend import inventory, manifest_hash
from inline_recovery import held_observer, observer_target
from inline_recovery_artifacts import receipt_chain
from inline_recovery_runner import ObserverRecovery, observer_record
from operator_checks import require
from release_finalize import approval_deadline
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


def ready_resume(prior, review, now, *, revalidate=False):
    """Only an unexecuted change is eligible for a new review after expiry."""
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
        and type(requested.get("expires_at")) is int
        and 0 < requested["expires_at"] <= now + 3600
        and (revalidate or now < requested["expires_at"])
    )


class TailRecovery(ObserverRecovery):
    """Preserve completed stages and original pending operations across approved runs."""

    proof_key = "tail_recovery"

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

    @property
    def run_id(self):
        return int(self.context["run_id"])

    def retain(self, **updates):
        """Keep renewed observer evidence separate from both earlier releases."""
        value = deepcopy(self.record.value)
        proof = value[self.proof_key]
        require(
            proof["context"] == self.context and not updates.keys() & proof.keys(),
            "Recovery evidence already recorded or owner changed",
        )
        proof.update(deepcopy(updates))
        value.update(generation=value["generation"] + 1, updated_at=self.clock())
        self.record.commit(value)
        self.record.refresh()
        require(self.record.value == value, "Recovery persistence acknowledgement differs")

    def active_observer(self):
        value = self.record.value
        proof = value[self.proof_key]
        while proof:
            if "probe_review" in proof:
                require(
                    "probe_created" in proof,
                    "Observer replacement unresolved; inspect original operation",
                )
                return proof
            proof = proof.get("previous")
        return value.get("inline_recovery", {})

    def virtual_record(self):
        return observer_record(self.record.value, self.active_observer())

    def confirmed_evidence(self, fresh):
        return document(self.record.value, "rollout", "rollout-receipt.json")["evidence"]

    def revalidate(self, stage, proof):
        """Renew only a private read and bind its result to this protected run."""
        review = json.loads(proof["original_pending"]["inputs"]["inputs"]["review_json"])
        deadline = approval_deadline(review, proof["approval"], self.clock())
        if stage == "observation":
            self.verify_pause(review, "candidate_template_sha256")
        elif stage == "probe_create":
            target = proof.get("continuation", {}).get("target") or observer_target(
                self.record.value, self.active_observer()
            )
            if target["deleted"] or target["review"]["bindings"]["expires_at"] < deadline:
                self.retire_probe(target=target)
            else:
                self.retain(reuse_observer=digest(target))
        elif stage == "catalog":
            require(
                proof.get("pause_verified") and "catalog_confirmation" not in proof,
                "Verified pause and new observation required",
            )
            if "reuse_observer" in proof:
                require(
                    proof["reuse_observer"]
                    == digest(observer_target(self.record.value, self.active_observer())),
                    "Retained observer changed",
                )
                self.collect()
            else:
                self.check_retirement()
        elif stage == "post_upgrade_catalog" and "reuse_observer" not in proof:
            self.create_probe(deadline=deadline)
            self.collect()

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
                    or ready_resume(prior, review, self.clock(), revalidate=True)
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
        if prior and not prior.get("execution_requested") and proof:
            if "probe_review" in proof and "probe_created" not in proof:
                require("create_intent" not in proof, "Observer create intent cannot be replayed")
                receipt, head = receipt_chain(
                    self.profile, self.producer, self.journal_call, name="schema-probe-receipt.json"
                )
                phase, target = held_observer(self.record, proof, receipt)
                require(
                    phase in {"replacement_deleted", "replacement_preflight"},
                    "Unresolved observer replacement",
                )
                updated["tail_recovery"]["continuation"] = {
                    "target": target,
                    "receipt": receipt,
                    "anchor": head,
                }
            elif "continuation" in proof and "probe_review" not in proof:
                updated["tail_recovery"]["continuation"] = deepcopy(proof["continuation"])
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
        prior = proof.get("receipt")
        if (
            stage in {"observation", "probe_create", "catalog", "post_upgrade_catalog"}
            and prior
            and not prior.get("execution_requested")
            and "resume" not in value["stages"]
        ):
            self.revalidate(stage, proof)
            return {"state": "stage_complete", "stage": stage}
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
        if stage in {"cleanup_probe", "cleanup_probe_check"}:
            value = self.virtual_record()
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
            if not prior.get("execution_requested"):
                require(
                    proof.get("fresh_catalog") and proof.get("catalog_confirmation"),
                    "Recovery catalog missing",
                )
                self.stages.confirmation = proof["catalog_confirmation"]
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
