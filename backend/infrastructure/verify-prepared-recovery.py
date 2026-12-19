"""Exercise the exact post-migration, pre-upload recovery boundary."""

import hashlib
import io
import json
import tempfile
import unittest
import zipfile
from copy import deepcopy
from importlib import import_module
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch

from deployment_journal import MissingJournalObject
from deployment_profile import DEVELOPER, fingerprint
from inline_recovery_artifacts import BOUNDARY_HOLD, PREPARED, frontend, image_candidate
from prepared_recovery import PreparedRecovery, before_upload
from release_observation import digest
from release_record import STAGES, claim_target, encode


class PreparedTests(unittest.TestCase):
    def setUp(self):
        helper = import_module("verify-release-record").RecordTests()
        helper.setUp()
        self.record = helper.record
        self.record.commit(helper.seed)
        claim_target(DEVELOPER, helper.source, helper.read, helper.write, 100)
        self.producer = {"run_id": "42", "attempt": "1", "source_sha": helper.source}
        self.context = {"run_id": "99", "attempt": "1", "source_sha": "b" * 40}
        self.manifest = {"index.html": "digest"}
        self.values = {
            "backup": {
                "maintenance-receipt.json": {
                    "identity": {
                        "operation_id": "1" * 32,
                        "source_sha": helper.source,
                        "profile_sha256": fingerprint(DEVELOPER),
                    },
                    "state": "snapshot_ready",
                    "pause_record": {
                        "state": "template_verified",
                        "stack_arn": "stack",
                        "candidate_template_sha256": "2" * 64,
                    },
                }
            },
            "observation": {"release-observation.json": {"stack": {"id": "stack"}}},
            "upgrade": {"schema-upgrade-receipt.json": {"state": "upgraded"}},
            "post_upgrade_catalog": {"schema-probe-receipt.json": {"state": "observed"}},
            "prepare": {
                "release-readiness.json": {
                    "frontend_source": {"verified": True},
                    "frontend_manifest": self.manifest,
                }
            },
        }
        for name in STAGES[:11]:
            evidence = {
                "stage": name,
                "run_id": 42,
                "attempt": 1,
                "source_sha": helper.source,
                "profile_sha256": fingerprint(DEVELOPER),
                "documents": self.values.get(name, {}),
            }
            self.record.intent(name, "1" * 32, {}, 100)
            self.record.complete("1" * 32, evidence, outcome="complete", now=100)
        self.stages = SimpleNamespace(repo=Path("source"), artifacts=Path("artifacts"), run=Mock())
        self.runner = PreparedRecovery(
            self.record,
            DEVELOPER,
            {},
            self.stages,
            self.context,
            self.producer,
            Mock(),
            clock=lambda: 200,
            artifact={"prepared_only": True, "digest": "pinned"},
        )

    def archive(self, **extra):
        body = io.BytesIO()
        entries = {
            "release-result.json": json.dumps({"state": "held", "reason": BOUNDARY_HOLD}),
            "step-handoff.json": json.dumps(
                {"context": self.producer, "next_stage": "rollout", "journals": {}}
            ),
            PREPARED + "index.html": "app",
            "prepare/release-frontend/backend/app.py": "never extract",
        }
        with zipfile.ZipFile(body, "w") as z:
            for name, val in {**entries, **extra}.items():
                z.writestr(name, val)
        return body.getvalue(), {"digest": "pinned"}

    def test_prepared_archive_separates_initial_upload_from_image_or_partial_upload(self):
        with tempfile.TemporaryDirectory() as temp:
            dest = Path(temp) / "app"
            self.assertIsNone(image_candidate(self.producer, retained=self.archive()))
            proof = frontend(self.producer, dest, retained=self.archive())
            self.assertTrue(proof["prepared_only"])
            self.assertEqual(list(dest.rglob("*")), [dest / "index.html"])
            self.assertEqual((dest / "index.html").read_text(), "app")

    def test_unrelated_hold_wrong_handoff_or_started_upload_rejected(self):
        for extra in [
            {"release-result.json": "{}"},
            {"step-handoff.json": "{}"},
            {"rollout/rollout-receipt.json": "{}"},
            {"rollout-artifacts/image/x": "x"},
        ]:
            with self.subTest(extra=extra), tempfile.TemporaryDirectory() as temp:
                dest = Path(temp) / "app"
                with self.assertRaises(RuntimeError):
                    frontend(self.producer, dest, retained=self.archive(**extra))
                self.assertFalse(dest.exists())

    def test_unconfirmed_or_existing_upload_receipt_rejected(self):
        for effect in [PermissionError("denied"), lambda *a, **kw: ("receipt", "hash")]:
            with patch("prepared_recovery.read_event", side_effect=effect):
                with self.assertRaises((RuntimeError, PermissionError)):
                    before_upload(self.record.value, DEVELOPER, self.producer, Mock())

    def test_wrong_producer_or_any_pending_write_rejected(self):
        with self.assertRaises(RuntimeError):
            before_upload(self.record.value, DEVELOPER, {**self.producer, "run_id": "51"}, Mock())
        self.record.intent("rollout", "2" * 32, {}, 100)
        with self.assertRaises(RuntimeError):
            before_upload(self.record.value, DEVELOPER, self.producer, Mock())

    def test_corrupt_or_unverified_completed_stage_rejected(self):
        for rehash in (False, True):
            value = deepcopy(self.record.value)
            row = value["stages"]["backup"]
            row["evidence"]["documents"]["maintenance-receipt.json"]["state"] = "snapshot_requested"
            if rehash:
                row["evidence_sha256"] = hashlib.sha256(encode(row["evidence"])).hexdigest()
            with self.assertRaises(RuntimeError):
                before_upload(value, DEVELOPER, self.producer, Mock())

    def claim(self, manifest=None):
        with (
            patch("prepared_recovery.read_event", side_effect=MissingJournalObject("missing")),
            patch("prepared_recovery.source_check", return_value={"verified": True}),
            patch("prepared_recovery.inventory", return_value=manifest or self.manifest),
        ):
            self.runner.run("image")

    def test_frontend_mismatch_and_duplicate_claim_cannot_advance(self):
        with self.assertRaises(RuntimeError):
            self.claim({"index.html": "different"})
        self.assertNotIn("inline_recovery", self.record.value)
        self.claim()
        with self.assertRaises(RuntimeError):
            self.claim()
        self.stages.run.assert_not_called()

    def test_no_replay_and_first_upload_requires_fresh_catalog_and_durable_intent(self):
        original = deepcopy(self.record.value["stages"])
        self.claim()
        for stage in STAGES[5:10]:
            self.runner.run(stage)
        with self.assertRaisesRegex(RuntimeError, "Independent deletion check required"):
            self.runner.run("post_upgrade_catalog")
        self.stages.run.assert_not_called()
        self.runner.retain(
            pause_verified=True,
            prepared_inputs={
                "review_json": json.dumps({"expires_at": 300}),
                "review_sha256": digest({"expires_at": 300}),
            },
        )
        with self.assertRaises(RuntimeError):
            self.runner.rollout()
        self.runner.retain(
            fresh_catalog={"state": "observed"},
            prepared_evidence={
                "source_sha": self.producer["source_sha"],
                "profile_sha256": fingerprint(DEVELOPER),
            },
            catalog_confirmation={"run": "99"},
        )

        def upload(stage, inputs, record):
            self.assertEqual(stage, "rollout")
            self.assertEqual(self.record.refresh()["pending"]["stage"], stage)
            self.assertEqual(record["pending"]["inputs"]["inputs"], inputs)
            return {
                "rollout-receipt.json": {
                    "state": "template_verified",
                    "review_sha256": digest({"expires_at": 300}),
                    "evidence": self.stages.evidence,
                }
            }

        self.stages.run.side_effect = upload
        self.runner.run("rollout")
        self.assertIsNone(self.record.value["pending"])
        self.assertIn("rollout", self.record.value["stages"])
        with self.assertRaises(RuntimeError):
            self.runner.run("rollout")
        self.stages.run.assert_called_once()
        for stage, row in original.items():
            self.assertEqual(row, self.record.value["stages"][stage])

    def test_uncertain_upload_is_not_retried(self):
        self.claim()
        self.runner.retain(
            pause_verified=True,
            prepared_inputs={"review_json": json.dumps({"expires_at": 300})},
            fresh_catalog={"state": "observed"},
            prepared_evidence={"source_sha": "a" * 40},
        )
        self.stages.run.side_effect = TimeoutError("lost acknowledgement")
        with self.assertRaises(TimeoutError):
            self.runner.rollout()
        with self.assertRaises(RuntimeError):
            self.runner.rollout()
        self.stages.run.assert_called_once()
