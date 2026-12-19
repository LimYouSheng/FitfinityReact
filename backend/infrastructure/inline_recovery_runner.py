"""Continue one reviewed interrupted upload without replaying backup or migration."""

import time
import uuid
from copy import deepcopy
from pathlib import Path

from deployment_profile import fingerprint, identities
from hosting_frontend import inventory, manifest_hash
from inline_recovery import begin, continue_observer, observer_target, renew_rollout
from inline_recovery_artifacts import receipt_chain, upload_receipt
from operator_checks import require
from release_evidence import confirm_catalog, observed_catalog
from release_execution import template
from release_frontend import recovery_review, transfer
from release_milestones import Milestone, rollout_milestone
from release_observation import digest
from release_record import STAGES
from release_recovery import claim_key
from release_stage_inputs import document, plan, worker_readiness
from release_stage_results import validate
from rollout_operator import execute_step
from rollout_provider import aws as hosting_aws
from schema_probe_execution import execute as probe_execute
from schema_probe_execution import preflight, validate_image
from schema_probe_operator import aws as probe_aws
from schema_probe_plan import prepare_review

# Bound reuse of the same Lambda execution role name after confirmed stack deletion.
OBSERVER_ROLE_DRAIN = 300


def observer_record(record, proof=None):
    """Use the replacement observer for both upload and later cleanup."""
    value = deepcopy(record)
    if proof is None:
        proof = value["inline_recovery"]
    if "probe_review" in proof:
        value["stages"]["prepare"]["evidence"]["documents"]["schema-probe-review/review.json"] = (
            proof["probe_review"]
        )
    if "probe_created" in proof:
        value["stages"]["probe_create"]["evidence"]["documents"]["schema-probe-receipt.json"] = (
            proof["probe_created"]
        )
        value["stages"]["probe_create"]["evidence"]["dispatch_inputs"]["operation_id"] = proof[
            "probe_operation"
        ]
    return value


class ObserverRecovery:
    """Recheck one private catalog under the original maintenance owner."""

    def paused(self):
        """Verify the installed template and pause before replacing the observer."""
        self.verify_pause(
            self.record.value["inline_recovery"]["original_review"], "original_template_sha256"
        )

    def verify_pause(self, review, template_key):
        """Require the exact paused template and both ownership tags before observer work."""

        def call(service, operation, values):
            return hosting_aws(service, operation, values, profile=self.profile, read_only=True)

        require(
            digest(template(call, review["stack_arn"])) == review[template_key],
            "Original hosting template changed",
        )
        target = identities(self.profile)
        function = target["runtime_function"]
        require(
            call("lambda", "get-function-concurrency", {"FunctionName": function}).get(
                "ReservedConcurrentExecutions"
            )
            == 0,
            "Original runtime is not paused",
        )
        tags = call("lambda", "get-function", {"FunctionName": function}).get("Tags", {})
        require(
            all(
                tags.get(key) == review["maintenance_marker"]
                for key in ("FitfinityMaintenance", "FitfinitySnapshot")
            ),
            "Original maintenance ownership changed",
        )
        self.retain(pause_verified=True)

    def retire_probe(self, *, target=None):
        """Preflight the replacement and stop at verified deletion of its predecessor."""
        value = self.record.value
        proof = value[self.proof_key]
        require(
            proof.get("pause_verified") is True and "probe_review" not in proof,
            "Original observer replacement already started or pause unverified",
        )
        target = target or proof.get("continuation", {}).get("target") or observer_target(value, {})
        old = target["review"]
        source = value["identity"]["source_sha"]
        sql = Path(__file__).with_name("read-schema.sql").read_bytes()
        fresh = prepare_review(
            {**old["bindings"], "expires_at": int(self.clock()) + 3600},
            source,
            sql,
            profile=self.profile,
            now=self.clock(),
        )
        operation = uuid.uuid4().hex
        self.retain(probe_review=fresh, probe_operation=operation, replacement_target=target)
        runner = self.probe_runner("recovery-probe", precheck=True)
        if target["deleted"]:
            deleted = runner.run("cleanup-check")
            require(deleted.get("state") == "cleanup_verified", "Retained deletion not complete")
        else:
            deleted = runner.run("cleanup")
            deleted = runner.wait(
                "cleanup-check", deleted, lambda row: row.get("state") == "cleanup_verified"
            )
        self.retain(
            original_probe_deleted={**deleted, "stack_id": target["stack_id"]},
            deletion_verified_at=self.clock(),
        )

    def probe_runner(self, directory, *, precheck=False, create_by=None):
        """Resume from committed bindings in a separate stage and journal namespace."""
        value = self.record.value
        proof = value[self.proof_key]
        target = proof["replacement_target"]
        old, fresh, operation = target["review"], proof["probe_review"], proof["probe_operation"]
        source = value["identity"]["source_sha"]
        sql = Path(__file__).with_name("read-schema.sql").read_bytes()
        folder = self.stages.root / directory
        folder.mkdir(mode=0o700)
        journal = None

        def publish(receipt):
            nonlocal journal
            # Leave the last confirmed deletion at the journal head during the drain.
            if journal is None:
                journal = self.stages.journal(folder / "schema-probe-receipt.json")
            journal.save(receipt)

        image = document(value, "image", "fitfinity-image-candidate.json")

        def call(service, action, values):
            return probe_aws(service, action, values, profile=self.profile)

        if precheck:
            publish(
                {
                    "state": "replacement_preflight",
                    "operation_id": operation,
                    "target_sha256": digest(target),
                }
            )
            # Validate creation prerequisites before deleting any existing observer.
            preflight(fresh["bindings"], call, profile=self.profile)
            validate_image(image, fresh["bindings"], call, self.clock(), profile=self.profile)

        def run(mode, prior, persist):
            selected = fresh if mode == "create" else old
            op = operation if mode == "create" else target["operation_id"]

            def save(receipt):
                if receipt.get("state") == "create_requested":
                    require(
                        create_by is not None and self.clock() < create_by,
                        "Observer creation approval expired during preflight",
                    )
                    self.retain(create_intent=receipt)
                persist(receipt)

            result = probe_execute(
                mode,
                selected,
                selected["template_sha256"],
                source,
                sql,
                op,
                image,
                call,
                profile=self.profile,
                now=self.clock(),
                stack_id=None if mode == "create" else target["stack_id"],
                persist=save,
            )
            persist(result)

        return Milestone(run, publish, clock=self.clock, pause=self.pause)

    def check_retirement(self):
        """Independently inspect the same deleted ARN, tags and template in the catalog stage."""
        proof = self.record.value[self.proof_key]
        require(
            proof.get("pause_verified")
            and "original_probe_deleted" in proof
            and "retirement_checked" not in proof,
            "Verified observer deletion required",
        )
        runner = self.probe_runner("recovery-check")
        self.verify_deleted(runner, proof)
        self.retain(retirement_checked=digest(proof["replacement_target"]))

    @staticmethod
    def verify_deleted(runner, proof):
        deleted = runner.run("cleanup-check")
        require(
            deleted.get("state") == "cleanup_verified"
            and deleted.get("stack_status") == "DELETE_COMPLETE"
            and proof["original_probe_deleted"]
            == {**deleted, "stack_id": proof["replacement_target"]["stack_id"]},
            "Observer deletion differs from retained checkpoint",
        )

    def create_probe(self, *, deadline=None):
        """Enforce role-name separation, then recheck the live deletion before one create."""
        proof = self.record.value[self.proof_key]
        require(
            proof.get("pause_verified")
            and "retirement_checked" in proof
            and proof["retirement_checked"] == digest(proof["replacement_target"])
            and "probe_created" not in proof
            and "create_intent" not in proof,
            "Independent deletion check required before one observer creation",
        )
        verified = proof["deletion_verified_at"]
        require(verified <= self.clock(), "Observer deletion timestamp is in the future")
        ready = verified + OBSERVER_ROLE_DRAIN
        expires = proof["probe_review"]["bindings"]["expires_at"]
        if deadline is not None:
            expires = min(deadline, expires)
        require(ready < expires, "Observer review expires before role reuse")
        runner = self.probe_runner("recovery-create", create_by=expires)
        remaining = ready - self.clock()
        if remaining > 0:
            runner.delay(remaining)
        self.owned()
        require(self.record.value[self.proof_key] == proof, "Observer recovery ownership changed")
        self.verify_deleted(runner, proof)
        require(ready <= self.clock() < expires, "Observer role reuse outside reviewed window")
        created = runner.run("create")
        self.retain(probe_created=created)

    def collect(self):
        """Reconfirm identical schema and grants using the fresh observer; never migrate."""
        virtual = self.virtual_record()
        deadline = self.clock() + 1500
        while worker_readiness("catalog", virtual, self.profile):
            require(self.clock() < deadline, "Recovery observer readiness timed out")
            self.pause(10)
        arguments = plan("catalog", virtual, self.configuration, self.profile, now=self.clock())[
            "inputs"
        ]
        documents = self.stages.run("catalog", arguments, virtual)
        sql = Path(__file__).with_name("read-schema.sql")
        binding = {
            "source": self.record.identity["source_sha"],
            "profile_sha256": fingerprint(self.profile),
            "sql_path": sql,
        }
        baseline = observed_catalog(
            document(self.record.value, "post_upgrade_catalog", "schema-probe-receipt.json"),
            **binding,
        )
        current = observed_catalog(documents["schema-probe-receipt.json"], **binding)
        confirm_catalog(baseline, current, self.clock())
        evidence = self.confirmed_evidence(documents["schema-probe-receipt.json"])
        extra = {}
        if "prepared_artifact" in self.record.value[self.proof_key]:
            extra["prepared_evidence"] = evidence
        self.retain(
            **extra,
            fresh_catalog=documents["schema-probe-receipt.json"],
            catalog_confirmation={
                "run": str(self.run_id),
                "observed_at": current["observed_at"],
                "evidence_sha256": digest(evidence),
            },
        )


class Recovery(ObserverRecovery):
    """Keep recovery evidence separate from the original completed stage ledger."""

    proof_key = "inline_recovery"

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
        continuation=None,
    ):
        self.record, self.profile, self.configuration = record, profile, configuration
        self.stages, self.context, self.producer = stages, context, producer
        self.journal_call, self.clock, self.pause = journal_call, clock, pause
        self.run_id = int(context["run_id"])
        self.continuation = continuation

    def retain(self, **updates):
        """Commit recovery metadata conditionally before allowing the next provider effect."""
        value = deepcopy(self.record.value)
        require(value["inline_recovery"]["run_id"] == self.run_id, "Recovery run changed")
        value["inline_recovery"].update(deepcopy(updates))
        value.update(generation=value["generation"] + 1, updated_at=self.clock())
        self.record.commit(value)
        self.record.refresh()
        require(self.record.value == value, "Recovery persistence acknowledgement differs")

    def owned(self, *, continuing=False):
        """Reject a changed claim or a second recovery job before every stage."""
        claim, _ = self.record.read(claim_key(self.profile))
        require(claim["identity"] == self.record.identity, "Target claim changed")
        self.record.refresh()
        if "inline_recovery" in self.record.value:
            proof = self.record.value["inline_recovery"]
            require(
                proof["run_id"] == (int(self.continuation["run_id"]) if continuing else self.run_id)
                and proof["code_source"]
                == (self.continuation["source_sha"] if continuing else self.context["source_sha"])
                and proof["producer"]["context"] == self.producer,
                "Another recovery owns the retained release; inspect original intent",
            )

    def virtual_record(self):
        """Use the explicitly replaced observer without rewriting historical stage evidence."""
        return observer_record(self.record.value)

    def confirmed_evidence(self, fresh):
        """An interrupted upload must keep its original authenticated evidence."""
        return self.record.value["inline_recovery"]["original_upload"]["evidence"]

    def rollout(self):
        """Recover exact uploads, then perform a freshly approved unchanged paused rollout."""
        proof = self.record.value["inline_recovery"]
        fresh = renew_rollout(
            self.record,
            run_id=self.run_id,
            confirmation=proof["catalog_confirmation"],
            now=self.clock(),
        )
        original = proof["original_upload"]
        evidence = original["evidence"]
        folder = self.stages.root / "rollout"
        folder.mkdir(mode=0o700)
        journal = self.stages.journal(folder / "rollout-receipt.json")

        def call(service, operation, values):
            return hosting_aws(service, operation, values, profile=self.profile)

        approval = recovery_review(original, now=self.clock())
        self.retain(upload_review=approval)
        uploaded = transfer(
            original["identity"],
            self.stages.artifacts / "frontend/release-frontend/dist-api-test",
            self.profile,
            call,
            lambda value: journal.save({**value, "milestone_phase": "upload-recover"}),
            prior=original,
            recovery=approval,
            clock=self.clock,
        )

        def step(mode, prior, persist):
            return execute_step(
                mode,
                fresh,
                evidence,
                self.stages.artifacts,
                call,
                persist,
                profile=self.profile,
                prior=prior,
                confirmation=proof["catalog_confirmation"],
            )

        rollout_milestone(
            "deploy", step, journal.save, clock=self.clock, pause=self.pause, uploaded=uploaded
        )
        return {"rollout-receipt.json": journal.value}

    def run(self, stage):
        """Continue in stage order without replaying backup or migration."""
        self.owned(continuing=stage == "image" and self.continuation is not None)
        value = self.record.value
        if stage == "image":
            original, anchor = upload_receipt(self.profile, self.producer, self.journal_call)
            files = inventory(self.stages.artifacts / "frontend/release-frontend/dist-api-test")
            require(
                files == document(value, "prepare", "release-readiness.json")["frontend_manifest"]
                and manifest_hash(files) == original["identity"]["manifest_sha256"],
                "Original frontend artifact bytes differ",
            )
            extra = {}
            if self.continuation is not None:
                receipt, held_anchor = receipt_chain(
                    self.profile,
                    self.continuation,
                    self.journal_call,
                    name="schema-probe-receipt.json",
                )
                extra = {"previous": self.continuation, "receipt": receipt, "anchor": held_anchor}
            claim = continue_observer if self.continuation is not None else begin
            claim(
                self.record,
                self.profile,
                original,
                run_id=self.run_id,
                code_source=self.context["source_sha"],
                producer={"context": self.producer, "anchor": anchor},
                now=self.clock(),
                **extra,
            )
        else:
            require("inline_recovery" in value, "Original recovery initialization required")
            if stage == "observation":
                self.paused()
            elif stage == "probe_create":
                self.retire_probe()
            elif stage == "catalog":
                self.check_retirement()
            elif stage == "post_upgrade_catalog":
                self.create_probe()
                self.collect()
            elif STAGES.index(stage) >= STAGES.index("rollout"):
                proof = value["inline_recovery"]
                self.stages.evidence = (
                    proof["prepared_evidence"]
                    if "prepared_artifact" in proof
                    else proof["original_upload"]["evidence"]
                )
                self.stages.confirmation = proof["catalog_confirmation"]
                if stage == "rollout":
                    documents = self.rollout()
                else:
                    require(value["pending"] is None, "Unresolved recovery stage; inspect journal")
                    virtual = self.virtual_record()
                    if (
                        stage.startswith("cleanup_upgrade")
                        and value["stages"]["upgrade"]["outcome"] == "not_required"
                    ):
                        self.record.skip(
                            stage,
                            {"reason": "schema_already_current", "recovery_run": self.run_id},
                            self.clock(),
                        )
                        return {"state": "stage_complete", "stage": stage}
                    deadline = self.clock() + 1500
                    while worker_readiness(stage, virtual, self.profile):
                        require(self.clock() < deadline, "Recovery worker readiness timed out")
                        self.pause(10)
                    arguments = plan(
                        stage, virtual, self.configuration, self.profile, now=self.clock()
                    )["inputs"]
                    self.record.intent(
                        stage,
                        uuid.uuid4().hex,
                        {"workflow": "aws-release.yml", "inputs": arguments},
                        self.clock(),
                    )
                    documents = self.stages.run(stage, arguments, self.virtual_record())
                bundle = {
                    "source_sha": self.record.identity["source_sha"],
                    "run_id": self.run_id,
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
            "state": "release_complete" if stage == STAGES[-1] else "stage_complete",
            "stage": stage,
        }
