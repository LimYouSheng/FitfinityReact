"""Execute sequential release stages using the existing guarded operation owners."""

import json
import tempfile
import time
from pathlib import Path

from deployment_profile import fingerprint
from hosting_frontend import build, source_check
from operator_checks import require
from release_evidence import observed_catalog
from release_evidence import validate as validate_evidence
from release_image import create_candidate
from release_milestones import maintenance_backup, rollout_milestone
from release_observation import observe
from release_readiness import report
from release_stage_inputs import document
from rollout_operator import execute_step
from rollout_provider import aws as rollout_aws
from schema_probe_execution import execute as probe_execute
from schema_probe_operator import aws as worker_aws
from schema_probe_plan import prepare_review
from schema_upgrade_execution import execute as upgrade_execute
from schema_upgrade_plan import prepare as prepare_upgrade


def prepare_frontend(repo, destination, report_data, source):
    """Retain the verified site only. The checkout and dependency link stay outside evidence."""
    with tempfile.TemporaryDirectory(dir=destination.parents[2]) as scratch:
        site, manifest = build(repo, Path(scratch) / "build", report_data, source)
        destination.mkdir(mode=0o700)
        site.rename(destination / "dist-api-test")
        return manifest


class Stages:
    """Keep same-run files alongside source-bound receipts, without child dispatches."""

    def __init__(self, repo, root, profile, journal, *, retained_image=None):
        self.repo, self.root, self.profile = repo, root, profile
        self.journal = journal
        self.frontend = root / "prepare/release-frontend"
        self.artifacts = root / "rollout-artifacts"
        self.evidence = None
        self.confirmation = None
        self.retained_image = retained_image
        self.accepted_image = None

    def prepare_retained_image(self, source):
        """Read and accept the exact retained image before any new journal write."""
        from image_recovery import accept
        from image_recovery_source import source_files

        material = self.retained_image
        require(
            material is not None and material["context"]["source_sha"] == source,
            "Standalone image source differs from release",
        )
        self.accepted_image = accept(
            material["candidate"],
            material["context"],
            self.profile,
            source_files(self.repo, source),
            now=time.time(),
        )

    def run(self, stage, inputs, record):
        """Execute exactly one selected stage; return only independently checked evidence."""
        folder = self.root / stage
        folder.mkdir(mode=0o700)
        source = record["identity"]["source_sha"]
        documents = {}

        def save_document(name, value):
            value = json.loads(json.dumps(value, default=str))
            path = folder / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(json.dumps(value, indent=2, default=str) + "\n")
            documents[name] = value

        if stage == "image":
            path = folder / "fitfinity-image-candidate.json"
            if self.retained_image is None:
                create_candidate(path, profile=self.profile)
                documents[path.name] = json.loads(path.read_text())
            else:
                material = self.retained_image
                require(
                    self.accepted_image is not None and self.accepted_image["revision"] == source,
                    "Standalone image must be accepted before release intent",
                )
                save_document(path.name, self.accepted_image)
                save_document("original-image-candidate.json", material["candidate"])
                save_document("standalone-image-provenance.json", material)
        elif stage == "observation":
            value = observe(profile=self.profile)
            save_document("release-observation.json", {**value, "source_sha": source})
        elif stage in {"prepare", "upgrade_prepare"}:
            value = report(self.repo, source)
            value.update(profile=self.profile, profile_sha256=fingerprint(self.profile))
            if stage == "prepare":
                value["frontend_manifest"] = prepare_frontend(
                    self.repo, self.frontend, value, source
                )
            else:
                value = document(record, "prepare", "release-readiness.json")
            save_document("release-readiness.json", value)
            if inputs.get("probe_bindings"):
                review = prepare_review(
                    json.loads(inputs["probe_bindings"]),
                    source,
                    Path(__file__).with_name("read-schema.sql").read_bytes(),
                    profile=self.profile,
                )
                save_document("schema-probe-review/review.json", review)
            if inputs.get("maintenance_bindings"):
                from release_maintenance import validate_review

                review = json.loads(inputs["maintenance_bindings"])
                validate_review(review, self.profile, time.time())
                save_document("maintenance-review/review.json", review)
            if inputs.get("upgrade_bindings"):
                review = prepare_upgrade(
                    json.loads(inputs["upgrade_bindings"]), profile=self.profile, source_sha=source
                )
                save_document("schema-upgrade-review/review.json", review)
        elif stage in {
            "probe_create",
            "catalog",
            "post_upgrade_catalog",
            "cleanup_probe",
            "cleanup_probe_check",
        }:
            name = "schema-probe-receipt.json"
            journal = self.journal(folder / name)
            review = document(record, "prepare", "schema-probe-review/review.json")
            identity = {
                "mode": inputs["mode"],
                "source_sha": source,
                "profile_sha256": fingerprint(self.profile),
                "operation_id": inputs["operation_id"],
            }
            result = probe_execute(
                inputs["mode"],
                review,
                inputs["template_sha256"],
                source,
                Path(__file__).with_name("read-schema.sql").read_bytes(),
                inputs["operation_id"],
                document(record, "image", "fitfinity-image-candidate.json"),
                lambda service, operation, values: worker_aws(
                    service, operation, values, profile=self.profile
                ),
                stack_id=inputs.get("stack_id"),
                profile=self.profile,
                persist=lambda value: journal.save({**identity, **value}),
            )
            journal.save({**identity, **result})
            documents[name] = journal.value
        elif stage == "backup":
            from maintenance_operator import aws

            journal = self.journal(folder / "maintenance-receipt.json")
            maintenance_backup(
                document(record, "prepare", "maintenance-review/review.json"),
                lambda service, operation, values: aws(
                    service, operation, values, profile=self.profile
                ),
                journal.save,
                profile=self.profile,
            )
            documents[journal.path.name] = journal.value
        elif stage.startswith("upgrade") or stage.startswith("cleanup_upgrade"):
            journal = self.journal(folder / "schema-upgrade-receipt.json")
            prior_stage = {
                "upgrade_inspect": "upgrade_create",
                "upgrade": "upgrade_inspect",
                "cleanup_upgrade": "upgrade",
                "cleanup_upgrade_check": "cleanup_upgrade",
            }.get(stage)
            evidence = None
            if stage == "upgrade":
                backup = document(record, "backup", "maintenance-receipt.json")
                catalog = observed_catalog(
                    document(record, "catalog", "schema-probe-receipt.json"),
                    source=source,
                    profile_sha256=fingerprint(self.profile),
                    sql_path=Path(__file__).with_name("read-schema.sql"),
                )
                evidence = {
                    "catalog": catalog,
                    "snapshot_arn": backup["snapshot_arn"],
                    "maintenance": backup,
                }
            upgrade_execute(
                inputs["mode"],
                document(record, "upgrade_prepare", "schema-upgrade-review/review.json"),
                inputs["template_sha256"],
                source,
                document(record, "image", "fitfinity-image-candidate.json"),
                lambda service, operation, values: worker_aws(
                    service, operation, values, profile=self.profile, purpose="upgrade"
                ),
                journal.save,
                profile=self.profile,
                stack_id=inputs.get("stack_id"),
                evidence=evidence,
                prior=document(record, prior_stage, "schema-upgrade-receipt.json")
                if prior_stage
                else None,
            )
            documents[journal.path.name] = journal.value
        elif stage in {"rollout", "resume"}:
            self.rollout(stage, inputs, record, folder, documents)
        else:
            raise RuntimeError("Unknown inline stage")
        require(documents, "Stage did not produce evidence")
        return documents

    def bound_evidence(self, record, inputs, fresh_probe=None):
        """Bind exact application sources, frontend, image, migration and private catalog."""
        source = record["identity"]["source_sha"]
        image = document(record, "image", "fitfinity-image-candidate.json")
        upgraded = record["stages"]["upgrade"]["outcome"] == "complete"
        evidence = validate_evidence(
            document(record, "prepare", "release-readiness.json"),
            self.artifacts / "frontend/release-frontend/dist-api-test",
            image,
            document(record, "upgrade", "schema-upgrade-receipt.json") if upgraded else None,
            document(record, "post_upgrade_catalog", "schema-probe-receipt.json"),
            repo=self.repo,
            source_inventory=source_check(self.repo, source),
            profile=self.profile,
            database="fitfinity",
            schema_action="upgrade" if upgraded else "unchanged",
            now=time.time(),
            fresh_probe=fresh_probe,
        )
        evidence["producer_runs"] = json.loads(inputs["producer_runs_json"])
        return evidence

    def rollout(self, stage, inputs, record, folder, documents):
        """Verify installed rollout, then resume and health-check from its saved receipt."""
        from resumption_operator import execute_step as resume_step

        if stage == "rollout" and self.evidence is None:
            self.artifacts.mkdir(mode=0o700)
            (self.artifacts / "frontend").mkdir()
            self.frontend.rename(self.artifacts / "frontend/release-frontend")
            (self.artifacts / "image").mkdir()
            image = document(record, "image", "fitfinity-image-candidate.json")
            (self.artifacts / "image/fitfinity-image-candidate.json").write_text(json.dumps(image))
        if self.evidence is None and self.artifacts.is_dir():
            self.evidence = self.bound_evidence(record, inputs)
        require(self.evidence is not None, "Original same-run rollout evidence required")
        journal = self.journal(folder / "rollout-receipt.json")
        review = json.loads(inputs["review_json"])
        step = execute_step if stage == "rollout" else resume_step
        extra = (
            {}
            if stage == "rollout"
            else {"verified": document(record, "rollout", "rollout-receipt.json")}
        )

        def run(mode, prior, persist):
            return step(
                mode,
                review,
                self.evidence,
                self.artifacts,
                lambda service, operation, values: rollout_aws(
                    service, operation, values, profile=self.profile
                ),
                persist,
                profile=self.profile,
                prior=prior,
                confirmation=self.confirmation,
                **extra,
            )

        rollout_milestone("deploy" if stage == "rollout" else "resume", run, journal.save)
        documents[journal.path.name] = journal.value

    def recover_resume(self, inputs, record, prior, approval):
        """Advance only an inspected unexecuted change, or verify an already applied one."""
        from release_completion import frontend_index
        from release_execution import template
        from release_health import read_url, verify_installed
        from release_milestones import Milestone
        from release_observation import digest
        from resumption_operator import execute_step as resume_step

        folder = self.root / "resume"
        folder.mkdir(mode=0o700)
        journal = self.journal(folder / "rollout-receipt.json")
        verified = document(record, "rollout", "rollout-receipt.json")
        review = json.loads(inputs["review_json"])

        def call(service, operation, values):
            return rollout_aws(service, operation, values, profile=self.profile)

        def step(mode, previous, persist):
            return resume_step(
                mode,
                review,
                verified["evidence"],
                self.artifacts,
                call,
                persist,
                profile=self.profile,
                verified=verified,
                prior=previous,
                approval=approval,
                confirmation=self.confirmation,
            )

        runner = Milestone(step, journal.save)
        if not prior.get("execution_requested"):
            from release_finalize import approval_deadline
            from release_milestones import change_set_ready, verify_submitted
            from release_tail_recovery import ready_resume

            approval_deadline(review, approval, time.time())
            require(
                ready_resume(prior, review, time.time(), revalidate=True),
                "Original available resume required",
            )
            observed = runner.run("resume-inspect", prior)
            require(change_set_ready(observed), "Original resumption no longer available")
            submitted = runner.run("resume-execute", observed)
            prior = verify_submitted(runner, "resume-verify", submitted)
        if prior.get("finalization_requested"):
            candidate = template(call, review["stack_arn"])
            require(
                digest(candidate) == prior["candidate_template_sha256"], "Resumed template changed"
            )
            verify_installed(
                {"stack_arn": review["stack_arn"], "candidate_template": candidate},
                verified["evidence"],
                call,
                read_url,
                frontend_index(record, verified),
                profile=self.profile,
            )
        else:
            prior = runner.run("resume-health", prior)
            prior = runner.run("resume-finalize", prior)
        result = runner.run("resume-finalize-inspect", prior)
        require(
            result.get("state") == "maintenance_finalized",
            "Original tag removal is uncertain; do not replay",
        )
        return {"rollout-receipt.json": result}
