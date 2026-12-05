"""Prove standalone image handoff authenticates external CI without rebuilding."""

import io
import json
import os
import tempfile
import unittest
import zipfile
from contextlib import nullcontext
from copy import deepcopy
from datetime import UTC, datetime
from functools import partial
from importlib import import_module
from pathlib import Path
from unittest.mock import Mock, patch

from deployment_profile import DEVELOPER, fingerprint, identities
from release_image import sha
from release_inline_stages import Stages
from standalone_image import retained


class StandaloneImageTests(unittest.TestCase):
    def setUp(self):
        fixture = import_module("verify-image-recovery").ImageRecoveryTests()
        fixture.setUp()
        self.fixture = fixture
        self.source = fixture.producer["source_sha"]
        repository = DEVELOPER["github_repository"]
        self.run = {
            "id": 11,
            "run_attempt": 1,
            "status": "completed",
            "conclusion": "failure",
            "path": ".github/workflows/aws-image.yml",
            "event": "workflow_dispatch",
            "head_branch": "main",
            "head_sha": self.source,
            "repository": {"full_name": repository},
            "head_repository": {"full_name": repository},
        }
        self.jobs = {
            "total_count": 3,
            "jobs": [
                {"name": "source", "conclusion": "success"},
                {"name": "verify", "conclusion": "success"},
                {"name": "image", "conclusion": "failure"},
            ],
        }
        self.verification = {
            "source_sha": self.source,
            "repository": repository,
            "verification_run": 10,
            "state": "source_verified",
        }
        self.values = {
            "fitfinity-image-candidate.json": fixture.candidate,
            "image-verification.json": self.verification,
        }
        self.repack()
        self.verify = Mock(side_effect=lambda *_args: deepcopy(self.verification))

    def repack(self):
        stream = io.BytesIO()
        with zipfile.ZipFile(stream, "w") as archive:
            for name, value in self.values.items():
                archive.writestr(name, json.dumps(value))
        self.body = stream.getvalue()
        self.artifact = {
            "id": 13,
            "name": "fitfinity-image-candidate-11-1",
            "expired": False,
            "size_in_bytes": len(self.body),
            "digest": "sha256:" + sha(self.body),
        }

    def read(self, path):
        if "/jobs?" in path:
            return self.jobs
        if "/artifacts?" in path:
            return {"total_count": 1, "artifacts": [self.artifact]}
        return self.run

    def retained(self, **kwargs):
        return retained(
            "11",
            DEVELOPER,
            "c" * 40,
            read=self.read,
            fetch_bytes=lambda _: self.body,
            verify_source=self.verify,
            compatible=kwargs.get("compatible", lambda *_: True),
        )

    def test_current_standalone_jobs_use_external_ci_receipt(self):
        result = self.retained()
        self.assertEqual(result["candidate"], self.fixture.candidate)
        self.assertEqual(result["context"]["source_sha"], self.source)
        self.assertEqual(result["artifact"]["artifact_id"], 13)
        self.verify.assert_called_once_with("10", self.source, DEVELOPER, self.read)

    def test_foreign_branch_event_workflow_attempt_and_source_block(self):
        original = deepcopy(self.run)
        for key, value in (
            ("head_branch", "feature"),
            ("event", "pull_request"),
            ("path", ".github/workflows/aws-release.yml"),
            ("run_attempt", 2),
            ("head_repository", {"full_name": "foreign/repo"}),
            ("repository", {"full_name": "foreign/repo"}),
            ("status", "in_progress"),
            ("head_sha", "invalid"),
        ):
            with self.subTest(key=key):
                self.run = {**original, key: value}
                with self.assertRaisesRegex(RuntimeError, "producer"):
                    self.retained()
        self.run = original
        with self.assertRaisesRegex(RuntimeError, "application inputs"):
            self.retained(compatible=lambda *_: False)
        self.verify.assert_not_called()

    def test_missing_duplicate_failed_or_partial_jobs_block(self):
        original = deepcopy(self.jobs)
        for jobs in (
            {"total_count": 4, "jobs": original["jobs"]},
            {"total_count": 2, "jobs": original["jobs"][:2]},
            {"total_count": 3, "jobs": [original["jobs"][0]] * 3},
            {
                "total_count": 3,
                "jobs": [
                    original["jobs"][0],
                    {"name": "verify", "conclusion": "failure"},
                    original["jobs"][2],
                ],
            },
        ):
            with self.subTest(jobs=jobs), self.assertRaises(RuntimeError):
                self.jobs = jobs
                self.retained()
        self.verify.assert_not_called()

    def test_expired_renamed_or_tampered_artifact_blocks(self):
        original = deepcopy(self.artifact)
        for key, value in (
            ("expired", True),
            ("name", "other"),
            ("id", -1),
            ("size_in_bytes", 0),
            ("digest", "sha256:" + "0" * 64),
        ):
            with self.subTest(key=key), self.assertRaises(RuntimeError):
                self.artifact = {**original, key: value}
                self.retained()

    def test_missing_or_changed_external_ci_receipt_blocks(self):
        original = deepcopy(self.values)
        del self.values["image-verification.json"]
        self.repack()
        with self.assertRaisesRegex(RuntimeError, "receipt missing"):
            self.retained()
        self.values = original
        self.values["image-verification.json"]["source_sha"] = "d" * 40
        self.repack()
        with self.assertRaisesRegex(RuntimeError, "CI evidence"):
            self.retained()
        self.values["image-verification.json"] = self.verification
        self.repack()
        self.verify.return_value = None
        self.verify.side_effect = RuntimeError("Original CI is no longer acceptable")
        with self.assertRaisesRegex(RuntimeError, "no longer acceptable"):
            self.retained()

    def test_imported_stage_checks_live_image_and_never_builds(self):
        material = self.retained()
        before = deepcopy(material)
        with tempfile.TemporaryDirectory() as directory:
            stages = Stages(
                Path(directory), Path(directory), DEVELOPER, Mock(), retained_image=material
            )
            with (
                patch("image_recovery_source.source_files", return_value=self.fixture.files),
                patch("image_recovery.ExistingImage", return_value=self.fixture.reader),
                patch("release_inline_stages.time.time", return_value=self.fixture.now),
                patch("release_inline_stages.create_candidate") as build,
            ):
                stages.prepare_retained_image(self.source)
                result = stages.run("image", {}, {"identity": {"source_sha": self.source}})
                self.assertTrue(result["fitfinity-image-candidate.json"]["candidate_ready"])
                self.assertEqual(result["original-image-candidate.json"], before["candidate"])
                self.assertEqual(result["standalone-image-provenance.json"], before)
                build.assert_not_called()
                self.fixture.reader.scan.assert_called_once_with(
                    self.fixture.image_digest, read_only=True
                )
        self.assertEqual(material, before)

    def test_live_rejection_cannot_fall_back_to_build(self):
        material = self.retained()
        with tempfile.TemporaryDirectory() as directory:
            stages = Stages(
                Path(directory), Path(directory), DEVELOPER, Mock(), retained_image=material
            )
            with (
                patch("image_recovery_source.source_files", return_value=self.fixture.files),
                patch("image_recovery.accept", side_effect=RuntimeError("scan held")),
                patch("release_inline_stages.create_candidate") as build,
            ):
                with self.assertRaisesRegex(RuntimeError, "scan held"):
                    stages.prepare_retained_image(self.source)
                with self.assertRaisesRegex(RuntimeError, "accepted before"):
                    stages.run("image", {}, {"identity": {"source_sha": self.source}})
                build.assert_not_called()

    def test_changed_release_source_blocks_before_aws(self):
        with tempfile.TemporaryDirectory() as directory:
            stages = Stages(
                Path(directory), Path(directory), DEVELOPER, Mock(), retained_image=self.retained()
            )
            with patch("image_recovery.accept") as accept:
                with self.assertRaisesRegex(RuntimeError, "source differs"):
                    stages.prepare_retained_image("d" * 40)
                accept.assert_not_called()

    def environment(self, root):
        return {
            "RUNNER_TEMP": str(root),
            "FITFINITY_IMAGE_RUN": "11",
            "FITFINITY_RECOVERY_RUN": "",
            "FITFINITY_CONTINUATION_RUN": "",
            "GITHUB_SHA": "c" * 40,
            "GITHUB_RUN_ID": "12",
            "GITHUB_RUN_ATTEMPT": "1",
            "GITHUB_EVENT_NAME": "workflow_dispatch",
            "GITHUB_WORKFLOW_REF": DEVELOPER["github_repository"]
            + "/.github/workflows/aws-release.yml@refs/heads/main",
            "GITHUB_STEP_SUMMARY": str(root / "summary.md"),
        }

    def test_preflight_prepares_verified_original_source_and_records_producer(self):
        import release_inline

        material = self.retained()
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            with (
                patch.dict(os.environ, self.environment(root)),
                patch("sys.argv", ["release_inline.py", "--preflight"]),
                patch("release_inline.configuration", return_value=(DEVELOPER, {})),
                patch("standalone_image.retained", return_value=material) as load,
                patch("image_recovery_source.prepare") as prepare,
                patch("release_inline.release_store") as store,
            ):
                release_inline.main()
                load.assert_called_once_with("11", DEVELOPER, "c" * 40)
                self.assertEqual(prepare.call_args.args[1], root / "release-original-source")
                self.assertEqual(prepare.call_args.args[2], material["context"])
                self.assertEqual(
                    json.loads((root / "standalone-image-producer.json").read_text()), material
                )
                store.assert_not_called()

    def test_import_requires_fresh_manual_run_and_excludes_recovery_inputs(self):
        import release_inline

        with tempfile.TemporaryDirectory() as directory:
            for change in (
                {"GITHUB_RUN_ATTEMPT": "2"},
                {"GITHUB_EVENT_NAME": "workflow_run"},
                {"FITFINITY_RECOVERY_RUN": "13"},
                {"FITFINITY_CONTINUATION_RUN": "14"},
            ):
                with (
                    self.subTest(change=change),
                    patch.dict(os.environ, {**self.environment(Path(directory)), **change}),
                    patch("sys.argv", ["release_inline.py", "--preflight"]),
                    patch("release_inline.configuration", return_value=(DEVELOPER, {})),
                    patch("standalone_image.retained") as load,
                    self.assertRaises(RuntimeError),
                ):
                    release_inline.main()
                load.assert_not_called()

    def test_coordinator_import_and_next_stage_preserve_source_and_do_not_rebuild(self):
        self.coordinator_import(False)

    def test_rejected_live_scan_leaves_no_release_claim_or_intent(self):
        self.coordinator_import(True)

    def test_later_tail_recovery_resolves_original_imported_application(self):
        self.imported_tail(False)

    def test_foreign_imported_coordinator_cannot_claim_tail_recovery(self):
        with self.assertRaisesRegex(RuntimeError, "does not own"):
            self.imported_tail(True)

    def imported_tail(self, foreign):
        from release_retirement import digest

        fixture = import_module("verify-release-tail-recovery").TailRecoveryTests()
        fixture.setUp()
        self.addCleanup(fixture.doCleanups)
        value = deepcopy(fixture.record.value)
        entry = value["stages"]["image"]
        proof = entry["evidence"].pop("image_recovery")
        if foreign:
            proof["context"]["run_id"] = "999"
        entry["evidence"]["standalone_image"] = proof
        entry["evidence_sha256"] = digest(entry["evidence"])
        value["generation"] += 1
        fixture.record.commit(value)
        fixture.test_real_coordinator_entry_selects_tail_recovery_without_upload_recovery()

    def coordinator_import(self, reject):
        import release_inline

        material = self.retained()
        self.fixture.scan["imageScanFindings"]["imageScanCompletedAt"] = datetime.fromtimestamp(
            self.fixture.now, UTC
        ).isoformat()
        record = import_module("verify-release-record").RecordTests()
        record.setUp()
        roles = []
        credentials = Mock()
        credentials.use.side_effect = lambda role: roles.append(role) or nullcontext()
        target = identities(DEVELOPER)
        observed = {
            "account": target["account"],
            "region": target["region"],
            "profile_sha256": fingerprint(DEVELOPER),
            "observed_at": datetime.fromtimestamp(self.fixture.now, UTC).isoformat(),
        }
        if reject:
            self.fixture.reader.scan.side_effect = RuntimeError("scan held")
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "standalone-image-producer.json").write_text(json.dumps(material))
            with (
                patch.dict(os.environ, self.environment(root)),
                patch(
                    "release_inline.configuration", return_value=(DEVELOPER, self.fixture.config)
                ),
                patch("release_inline.Credentials", return_value=credentials),
                patch("release_inline.release_store", return_value=(record.read, record.write)),
                patch("release_inline.discover", return_value={}) as current,
                patch("release_verification.verify", return_value=self.verification),
                patch("release_inline.source_check"),
                patch("image_recovery_source.source_files", return_value=self.fixture.files),
                patch("image_recovery.ExistingImage", return_value=self.fixture.reader),
                patch("release_inline.time.time", return_value=self.fixture.now),
                patch(
                    "release_inline.drive",
                    partial(release_inline.drive, clock=lambda: self.fixture.now),
                ),
                patch("release_inline.worker_readiness", return_value=None),
                patch("release_inline_stages.observe", return_value=observed),
                patch("release_inline_stages.create_candidate") as build,
                patch("sys.argv", ["release_inline.py", "--stage", "image"]),
            ):
                if reject:
                    with self.assertRaisesRegex(RuntimeError, "Release incomplete"):
                        release_inline.main()
                    self.assertEqual(
                        json.loads((root / "release-evidence/release-result.json").read_text())[
                            "state"
                        ],
                        "held",
                    )
                    self.assertEqual(record.writes, [])
                else:
                    release_inline.main()
                    accepted = record.record.refresh()["stages"]["image"]["evidence"]
                    self.assertEqual(accepted["source_sha"], self.source)
                    self.assertEqual(
                        accepted["standalone_image"]["context"]["source_sha"], "c" * 40
                    )
                    self.assertEqual(accepted["standalone_image"]["material"], material)
                    with patch("sys.argv", ["release_inline.py", "--stage", "observation"]):
                        try:
                            release_inline.main()
                        except RuntimeError:
                            self.fail((root / "release-evidence/release-result.json").read_text())
                    self.assertEqual(
                        record.record.refresh()["stages"]["observation"]["outcome"], "complete"
                    )
                    current.assert_called_with("c" * 40, DEVELOPER)
                self.fixture.reader.scan.assert_called_once_with(
                    self.fixture.image_digest, read_only=True
                )
                build.assert_not_called()


if __name__ == "__main__":
    unittest.main()
