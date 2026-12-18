"""Continue a verified boundary hold before the first rollout intent."""

import json
import uuid
from copy import deepcopy

from deployment_journal import MissingJournalObject, read_event
from deployment_profile import fingerprint
from hosting_frontend import inventory, source_check
from inline_recovery_runner import Recovery
from operator_checks import require
from release_record import STAGES, identity, validate
from release_stage_inputs import document, plan


def before_upload(value, profile, producer, call):
    """Require original first-attempt receipts, no release intent and no upload journal."""
    validate(value, identity(profile, producer["source_sha"]))
    require(
        set(value["stages"]) == set(STAGES[:11])
        and value["pending"] is None
        and not any(key in value for key in ("retirement", "inline_recovery", "tail_recovery"))
        and producer["attempt"] == "1",
        "Expected untouched post-catalog hold",
    )
    for name, stage in value["stages"].items():
        evidence = stage["evidence"]
        require(
            stage["outcome"] == "complete"
            and evidence.get("run_id") == int(producer["run_id"])
            and evidence.get("attempt") == 1
            and evidence.get("stage") == name
            and evidence.get("source_sha") == producer["source_sha"]
            and evidence.get("profile_sha256") == fingerprint(profile),
            "Original completed coordinator proof required",
        )
    backup = document(value, "backup", "maintenance-receipt.json")
    require(
        backup["state"] == "snapshot_ready"
        and backup["pause_record"]["state"] == "template_verified"
        and document(value, "upgrade", "schema-upgrade-receipt.json")["state"] == "upgraded"
        and document(value, "post_upgrade_catalog", "schema-probe-receipt.json")["state"]
        == "observed",
        "Verified pause, backup, migration and post-upgrade catalog required",
    )
    try:
        read_event(
            profile,
            run=producer["run_id"],
            attempt=producer["attempt"],
            name="rollout-receipt.json",
            sequence=0,
            context=producer,
            previous_sha256=None,
            call=call,
        )
    except MissingJournalObject:
        return
    raise RuntimeError("Original rollout journal exists. Inspect it before recovery.")


class PreparedRecovery(Recovery):
    """Use the original build and ordinary rollout after reconfirming the upgraded database."""

    def __init__(self, *args, artifact, **kwargs):
        super().__init__(*args, **kwargs)
        self.artifact = artifact

    def run(self, stage):
        if stage != "image":
            proof = self.record.value.get("inline_recovery", {})
            require(proof.get("prepared_artifact") == self.artifact, "Changed preparation archive")
            return super().run(stage)

        self.owned()
        value = deepcopy(self.record.value)
        before_upload(value, self.profile, self.producer, self.journal_call)
        require(
            self.artifact.get("prepared_only") is True
            and not self.continuation
            and self.producer["source_sha"] == self.record.identity["source_sha"],
            "Original boundary-hold producer required",
        )
        ready = document(value, "prepare", "release-readiness.json")
        folder = self.stages.artifacts / "frontend/release-frontend/dist-api-test"
        require(
            ready["frontend_source"] == source_check(self.stages.repo, self.producer["source_sha"])
            and inventory(folder) == ready["frontend_manifest"],
            "Original frontend manifest or source differs",
        )
        pause = document(value, "backup", "maintenance-receipt.json")["pause_record"]
        observation = document(value, "observation", "release-observation.json")
        require(pause["stack_arn"] == observation["stack"]["id"], "Original hosting stack differs")
        # The candidate is the verified maintenance template, before any hosting upload.
        backup = document(value, "backup", "maintenance-receipt.json")["identity"]
        review = {
            "stack_arn": pause["stack_arn"],
            "original_template_sha256": pause["candidate_template_sha256"],
            "maintenance_marker": ":".join(
                backup[k] for k in ("operation_id", "source_sha", "profile_sha256")
            ),
        }
        now = self.clock()
        value["inline_recovery"] = {
            "run_id": self.run_id,
            "code_source": self.context["source_sha"],
            "producer": {"context": self.producer},
            "original_review": review,
            "prepared_artifact": self.artifact,
            "started_at": now,
        }
        value.update(generation=value["generation"] + 1, updated_at=now)
        self.record.commit(value)
        require(self.record.refresh() == value, "Prepared recovery claim differs")
        return {"state": "stage_complete", "stage": stage}

    def paused(self):
        """Check the installed boundary and reviewed pause before replacing the observer."""
        super().paused()
        arguments = plan(
            "rollout", self.record.value, self.configuration, self.profile, now=self.clock()
        )["inputs"]
        review = json.loads(arguments["review_json"])
        expected = self.record.value["inline_recovery"]["original_review"]
        require(
            all(review.get(k) == v for k, v in expected.items())
            and review.get("external_boundary"),
            "Verified external boundary and original pause required",
        )
        self.retain(prepared_inputs=arguments)

    def confirmed_evidence(self, fresh):
        proof = self.record.value["inline_recovery"]
        return self.stages.bound_evidence(self.record.value, proof["prepared_inputs"], fresh)

    def rollout(self):
        """Record the first real intent and execute the normal verified upload exactly once."""
        value = self.record.value
        proof = value["inline_recovery"]
        arguments = proof["prepared_inputs"]
        require(
            value["pending"] is None
            and proof.get("pause_verified")
            and proof.get("fresh_catalog")
            and proof.get("prepared_evidence")
            and json.loads(arguments["review_json"])["expires_at"] > self.clock(),
            "Unused prepared rollout and fresh catalog required",
        )
        self.record.intent(
            "rollout",
            uuid.uuid4().hex,
            {"workflow": "aws-release.yml", "inputs": arguments},
            self.clock(),
        )
        return self.stages.run("rollout", arguments, self.virtual_record())
