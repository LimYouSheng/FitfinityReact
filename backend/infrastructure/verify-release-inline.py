"""Prove single-job ordering, durable failure stops and dedicated role boundaries offline."""

import json
import os
import tempfile
import unittest
from contextlib import nullcontext
from importlib import import_module
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from deployment_profile import DEVELOPER, identities
from operation_journal import Journal
from release_credentials import KEYS, ROLES, Credentials, configured_roles
from release_inline import drive, role_for
from release_inline_stages import Stages
from release_record import STAGES
from release_stage_results import validate as validate_result


class InlineTests(unittest.TestCase):
    def setUp(self):
        self.fixture = import_module("verify-release-record").RecordTests()
        self.fixture.setUp()
        self.record = self.fixture.record
        self.executed = []
        self.roles = []
        self.clock = 100
        self.credentials = SimpleNamespace(use=lambda role: self.use(role))
        self.stages = SimpleNamespace(run=self.run_stage)

    def use(self, role):
        self.roles.append(role)
        return nullcontext()

    def run_stage(self, stage, inputs, record):
        self.assertEqual(record["pending"]["stage"], stage)
        self.assertEqual(self.record.refresh()["pending"]["inputs"]["inputs"], inputs)
        self.executed.append(stage)
        if stage == "catalog":
            return {
                "schema-probe-receipt.json": {
                    "receipt": {"catalog": {"alembic_revisions": [self.revision]}}
                }
            }
        return {"proof": stage}

    def run_release(self, revision="old", fail=None, only_stage=None):
        self.revision = revision

        def validate(stage, bundle, *_args, **_kwargs):
            if stage == fail:
                raise RuntimeError("Unverified stage")
            return {"outcome": "complete", "evidence": bundle}

        with (
            patch.dict(os.environ, {"GITHUB_RUN_ATTEMPT": "1"}),
            patch("release_inline.migration_chain", return_value=[{"revision": "head"}]),
            patch("release_inline.worker_readiness", return_value=None),
            patch("release_inline.plan", return_value={"inputs": {"target": "developer"}}),
            patch("release_inline.validate", side_effect=validate),
        ):
            return drive(
                self.record,
                DEVELOPER,
                {},
                self.stages,
                self.credentials,
                lambda: self.fixture.seed["verification"],
                run_id=123,
                clock=lambda: self.clock,
                pause=lambda _: None,
                only_stage=only_stage,
            )

    def test_individual_steps_advance_exactly_once_in_the_canonical_order(self):
        for index, stage in enumerate(STAGES):
            result = self.run_release(only_stage=stage)
            self.assertEqual(
                result["state"],
                "release_complete" if index == len(STAGES) - 1 else "stage_complete",
            )
            self.assertEqual(self.executed, list(STAGES[: index + 1]))
        self.assertIsNone(self.record.value["pending"])

    def test_out_of_order_step_is_rejected_before_execution(self):
        with self.assertRaisesRegex(RuntimeError, "out of order"):
            self.run_release(only_stage="resume")
        self.assertEqual(self.executed, [])
        self.assertIsNone(self.record.value["pending"])

    def test_upgrade_rollout_resume_and_cleanup_finish_in_one_ordered_run(self):
        self.assertEqual(self.run_release()["state"], "release_complete")
        self.assertEqual(self.executed, list(STAGES))
        self.assertLess(self.executed.index("rollout"), self.executed.index("resume"))
        self.assertLess(self.executed.index("resume"), self.executed.index("cleanup_upgrade"))
        self.assertEqual(self.record.value["stages"]["cleanup_probe_check"]["outcome"], "complete")
        self.assertEqual(
            set(self.roles), {"image", "hosting", "journal", "probe", "maintenance", "upgrade"}
        )

    def test_current_database_skips_only_upgrade_worker_stages(self):
        self.assertEqual(self.run_release("head")["state"], "release_complete")
        self.assertNotIn("upgrade", self.executed)
        self.assertNotIn("cleanup_upgrade", self.executed)
        for stage in ("backup", "post_upgrade_catalog", "rollout", "resume", "cleanup_probe_check"):
            self.assertIn(stage, self.executed)
        self.assertEqual(self.record.value["stages"]["upgrade"]["outcome"], "not_required")

    def test_failed_rollout_cannot_resume_or_cleanup_and_cannot_be_replayed(self):
        with self.assertRaisesRegex(RuntimeError, "Unverified stage"):
            self.run_release(fail="rollout")
        self.assertNotIn("resume", self.executed)
        self.assertEqual(self.record.refresh()["pending"]["stage"], "rollout")
        executed = list(self.executed)
        with self.assertRaisesRegex(RuntimeError, "requires recovery"):
            self.run_release()
        self.assertEqual(self.executed, executed)

    def test_completed_release_is_observed_without_repeating_any_effect(self):
        self.run_release()
        executed = list(self.executed)
        self.assertTrue(self.run_release()["already_complete"])
        self.assertEqual(self.executed, executed)

    def test_failed_source_verification_prevents_any_stage(self):
        with patch("release_inline.load_or_start", side_effect=RuntimeError("CI failed")):
            with self.assertRaisesRegex(RuntimeError, "CI failed"):
                self.run_release()
        self.assertEqual(self.executed, [])

    def test_stage_roles_are_least_privilege_existing_roles(self):
        self.assertEqual(role_for("backup"), "maintenance")
        self.assertEqual(role_for("upgrade"), "upgrade")
        self.assertEqual(role_for("cleanup_probe"), "probe")
        self.assertEqual(role_for("resume"), "hosting")


class AdapterTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.adapter = Stages(Path.cwd(), self.root, DEVELOPER, Journal)
        self.fixture = import_module("verify-release-stage-results").StageTests()
        self.fixture.setUp()
        self.record = self.fixture.record

    def test_probe_cleanup_retains_original_identity_and_validates_actual_result(self):
        review = {"bindings": {"db_name": "fitfinity"}}
        self.record["stages"]["prepare"] = {
            "evidence": {"documents": {"schema-probe-review/review.json": review}}
        }
        self.record["stages"]["image"] = {
            "evidence": {"documents": {"fitfinity-image-candidate.json": {"revision": "a" * 40}}}
        }
        inputs = {
            "mode": "cleanup-check",
            "operation_id": "b" * 32,
            "template_sha256": "c" * 64,
            "stack_id": "original-stack",
        }
        self.record["pending"]["inputs"]["inputs"] = inputs
        with patch(
            "release_inline_stages.probe_execute",
            return_value={"state": "cleanup_verified", "stack_id": "original-stack"},
        ) as execute:
            docs = self.adapter.run("cleanup_probe_check", inputs, self.record)
        self.assertEqual(execute.call_args.args[5], "b" * 32)
        self.assertEqual(execute.call_args.kwargs["stack_id"], "original-stack")
        bundle = {"source_sha": "a" * 40, "run_id": 123, "documents": docs}
        self.assertEqual(
            validate_result("cleanup_probe_check", bundle, self.record, DEVELOPER, now=1000)[
                "outcome"
            ],
            "complete",
        )
        docs["schema-probe-receipt.json"]["stack_id"] = "foreign-stack"
        with self.assertRaisesRegex(RuntimeError, "Worker stack changed"):
            validate_result("cleanup_probe_check", bundle, self.record, DEVELOPER, now=1000)

    def test_backup_receipt_written_by_operation_is_not_reconstructed(self):
        review = {
            "source_sha": "a" * 40,
            "profile_sha256": self.record["identity"]["profile_sha256"],
            "operation_id": "b" * 32,
        }
        self.record["stages"]["prepare"] = {
            "evidence": {"documents": {"maintenance-review/review.json": review}}
        }

        def backup(original, call, persist, **kwargs):
            self.assertEqual(original, review)
            persist({"state": "snapshot_ready", "snapshot_arn": "exact-snapshot"})

        with patch("release_inline_stages.maintenance_backup", side_effect=backup):
            docs = self.adapter.run("backup", {}, self.record)
        self.assertEqual(docs["maintenance-receipt.json"]["snapshot_arn"], "exact-snapshot")
        saved = json.loads((self.root / "backup/maintenance-receipt.json").read_text())
        self.assertEqual(saved, docs["maintenance-receipt.json"])

    def test_resume_uses_verified_receipt_and_never_runs_rollout_again(self):
        verified = {"state": "template_verified", "change_set_id": "historical-reference"}
        self.record["stages"]["rollout"] = {
            "evidence": {"documents": {"rollout-receipt.json": verified}}
        }
        self.adapter.evidence = {"source_sha": "a" * 40}

        def milestone(mode, run, persist):
            self.assertEqual(mode, "resume")
            run("health", {"state": "resumed"}, persist)

        def resume(mode, review, evidence, artifacts, call, persist, **kwargs):
            self.assertEqual(kwargs["verified"], verified)
            self.assertEqual(kwargs["prior"], {"state": "resumed"})
            persist({"state": "maintenance_finalized", "health_verified": True})

        with (
            patch("release_inline_stages.rollout_milestone", side_effect=milestone),
            patch("resumption_operator.execute_step", side_effect=resume),
            patch("release_inline_stages.execute_step") as rollout,
        ):
            docs = self.adapter.run("resume", {"review_json": "{}"}, self.record)
        rollout.assert_not_called()
        self.assertTrue(docs["rollout-receipt.json"]["health_verified"])

    def test_resume_without_original_artifacts_stops_before_any_provider_operation(self):
        with patch("resumption_operator.execute_step") as resume:
            with self.assertRaisesRegex(RuntimeError, "Original same-run"):
                self.adapter.run("resume", {"review_json": "{}"}, self.record)
        resume.assert_not_called()


class CredentialTests(unittest.TestCase):
    def setUp(self):
        target = identities(DEVELOPER)
        self.environment = {
            variable: f"arn:aws:iam::{DEVELOPER['account']}:role/"
            + (target[field] if field else DEVELOPER["resource_prefix"] + "-github-journal")
            for variable, field in ROLES.values()
        }
        self.environment.update(
            {
                "FITFINITY_STAGE_ROLE": "hosting",
                "FITFINITY_STAGE_ACCOUNT": DEVELOPER["account"],
                "FITFINITY_JOURNAL_ACCOUNT": DEVELOPER["account"],
                **{key: "stage-test-only" for key in KEYS},
                **{"FITFINITY_JOURNAL_" + key: "journal-test-only" for key in KEYS},
            }
        )

    def test_missing_or_foreign_role_is_rejected_before_oidc(self):
        with patch.dict(os.environ, self.environment, clear=True):
            self.assertEqual(len(configured_roles(DEVELOPER)), 6)
            os.environ["AWS_IMAGE_ROLE_ARN"] = "arn:aws:iam::000000000000:role/foreign"
            with self.assertRaisesRegex(RuntimeError, "AWS_IMAGE_ROLE_ARN"):
                Credentials(DEVELOPER)

    def test_nested_journal_role_restores_stage_credentials_even_after_failure(self):
        with patch.dict(os.environ, {**self.environment, KEYS[0]: "original"}, clear=True):
            credentials = Credentials(DEVELOPER)
            credentials.acquire = lambda role: {key: role for key in KEYS}
            with self.assertRaisesRegex(RuntimeError, "failed"):
                with credentials.use("hosting"):
                    self.assertEqual(os.environ[KEYS[0]], "hosting")
                    with credentials.use("journal"):
                        self.assertEqual(os.environ[KEYS[0]], "journal")
                    self.assertEqual(os.environ[KEYS[0]], "hosting")
                    raise RuntimeError("failed")
            self.assertEqual(os.environ[KEYS[0]], "original")
            self.assertEqual(os.environ[KEYS[1]], "stage-test-only")
            self.assertEqual(os.environ[KEYS[2]], "stage-test-only")

    def test_only_action_authenticated_roles_can_be_used(self):
        with patch.dict(os.environ, self.environment, clear=True):
            credentials = Credentials(DEVELOPER)
            self.assertEqual(credentials.acquire("hosting")[KEYS[0]], "stage-test-only")
            self.assertEqual(credentials.acquire("journal")[KEYS[0]], "journal-test-only")
            with self.assertRaisesRegex(RuntimeError, "not authenticated"):
                credentials.acquire("upgrade")

    def test_foreign_account_or_missing_credentials_stop_before_stage(self):
        for field, value in (
            ("FITFINITY_STAGE_ACCOUNT", "000000000000"),
            ("FITFINITY_JOURNAL_ACCOUNT", "000000000000"),
            ("FITFINITY_JOURNAL_AWS_SESSION_TOKEN", ""),
            ("AWS_ACCESS_KEY_ID", ""),
        ):
            with (
                self.subTest(field=field),
                patch.dict(os.environ, {**self.environment, field: value}, clear=True),
            ):
                with self.assertRaises(RuntimeError):
                    Credentials(DEVELOPER)


if __name__ == "__main__":
    unittest.main()
