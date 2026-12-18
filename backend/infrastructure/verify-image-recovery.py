"""Prove exact-image recovery preserves failed evidence and cannot replay publication."""

import io
import json
import tempfile
import unittest
import zipfile
from contextlib import nullcontext
from copy import deepcopy
from datetime import UTC, datetime
from importlib import import_module
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch

from deployment_profile import DEVELOPER, fingerprint, identities
from image_acceptance import ExistingImage
from image_recovery import accept, continuation, recover
from inline_recovery_artifacts import image_candidate
from release_image import sha
from release_record import claim_target
from scan_waiver import RUNTIME_FILES, runtime_fingerprint


class ImageRecoveryTests(unittest.TestCase):
    def setUp(self):
        self.fixture = import_module("verify-release-record").RecordTests()
        self.fixture.setUp()
        self.record = self.fixture.record
        self.fixture.seed["verification"]["verification_run"] = 10
        self.record.commit(self.fixture.seed)
        claim_target(DEVELOPER, self.fixture.source, self.fixture.read, self.fixture.write, 100)
        self.config = {"target": "developer", "profile_sha256": fingerprint(DEVELOPER)}
        self.record.intent(
            "image",
            "b" * 32,
            {
                "workflow": "aws-release.yml",
                "inputs": {
                    "target": "developer",
                    "source_sha": self.fixture.source,
                    "verification_run": "10",
                },
            },
            100,
        )
        self.before = deepcopy(self.record.value)
        self.producer = {
            "source_sha": self.fixture.source,
            "run_id": "11",
            "attempt": "1",
            "repository": DEVELOPER["github_repository"],
        }
        self.context = {"source_sha": "c" * 40, "run_id": "12", "attempt": "1"}
        self.files = {key: "d" * 64 for key in RUNTIME_FILES}
        target = identities(DEVELOPER)
        self.manifest = json.dumps(
            {
                "schemaVersion": 2,
                "mediaType": "application/vnd.oci.image.manifest.v1+json",
                "config": {"digest": "sha256:" + "e" * 64},
            }
        )
        self.image_digest = "sha256:" + sha(self.manifest.encode())
        uri = target["registry"] + "/" + target["image_repository"]
        self.candidate = {
            "revision": self.fixture.source,
            "account": target["account"],
            "region": target["region"],
            "profile_sha256": fingerprint(DEVELOPER),
            "image_digest": self.image_digest,
            "image_uri": uri + "@" + self.image_digest,
            "image_tag": f"{uri}:commit-{self.fixture.source}-11-1",
            "runtime_build_complete": True,
            "image_published": True,
            "candidate_ready": False,
            "scan_policy_passed": False,
            "application_deployed": False,
            "live_authentication_accepted": False,
            "config_digest": "sha256:" + "e" * 64,
            "source_files": self.files,
            "source_sha256": sha(
                json.dumps(self.files, sort_keys=True, separators=(",", ":")).encode()
            ),
            "error": "Developer waiver expired or future dated",
            "failure_type": "RuntimeError",
        }
        self.now = datetime(2026, 12, 4, 5, tzinfo=UTC).timestamp()
        self.row = {
            "registryId": target["account"],
            "repositoryName": target["image_repository"],
            "imageId": {"imageDigest": self.image_digest},
            "imageManifest": self.manifest,
        }
        self.scan = {
            **{key: self.row[key] for key in ("registryId", "repositoryName", "imageId")},
            "imageScanStatus": {"status": "COMPLETE"},
            "imageScanFindings": {
                "imageScanCompletedAt": datetime.fromtimestamp(self.now, UTC).isoformat(),
                "findingSeverityCounts": {},
                "findings": [],
            },
        }
        self.reader = SimpleNamespace(
            identity=Mock(),
            aws=Mock(return_value={"images": [self.row]}),
            scan=Mock(return_value=[self.scan]),
        )
        self.metadata = {
            "context": self.producer,
            "image": {
                "artifact": {"artifact_id": 13, "digest": "sha256:" + "f" * 64},
                "candidate": self.candidate,
                "result": {"state": "held"},
            },
        }

    def evaluate(self, candidate, producer, profile, files, *, now):
        return accept(candidate, producer, profile, files, now=now, reader=self.reader)

    def recover(self):
        return recover(
            self.record,
            DEVELOPER,
            self.config,
            self.context,
            self.metadata,
            self.files,
            now=self.now,
            evaluate=self.evaluate,
        )

    def test_success_completes_original_intent_and_retains_failed_candidate(self):
        original = deepcopy(self.candidate)
        accepted = self.recover()
        self.assertTrue(accepted["candidate_ready"])
        self.assertNotIn("error", accepted)
        stage = self.record.refresh()["stages"]["image"]
        self.assertEqual(stage["operation_id"], "b" * 32)
        self.assertEqual(stage["evidence"]["image_recovery"]["material"]["candidate"], original)
        self.assertEqual(
            stage["evidence"]["image_recovery"]["original_pending"], self.before["pending"]
        )
        self.assertEqual(self.candidate, original)
        self.assertEqual(self.record.value["generation"], self.before["generation"] + 1)
        self.assertIsNone(self.record.value["pending"])
        self.reader.identity.assert_called_once()
        self.reader.scan.assert_called_once_with(self.image_digest, read_only=True)
        self.assertEqual(self.reader.aws.call_args.args[:2], ("ecr", "batch-get-image"))
        continuation(self.record, DEVELOPER, self.context, self.metadata)

    def test_duplicate_execution_cannot_read_or_publish_again(self):
        self.recover()
        writes = len(self.fixture.writes)
        self.reader.identity.reset_mock()
        with self.assertRaisesRegex(RuntimeError, "original pending image"):
            self.recover()
        self.assertEqual(len(self.fixture.writes), writes)
        self.reader.identity.assert_not_called()

    def test_changed_source_target_tag_or_build_flags_rejected_before_provider_reads(self):
        for key, value in (
            ("revision", "0" * 40),
            ("account", "000000000000"),
            ("region", "us-east-1"),
            ("profile_sha256", "0" * 64),
            ("image_tag", "foreign"),
            ("image_uri", "foreign"),
            ("source_files", {}),
            ("source_sha256", "0" * 64),
            ("runtime_build_complete", False),
            ("image_published", False),
            ("candidate_ready", True),
            ("scan_policy_passed", True),
            ("application_deployed", True),
            ("live_authentication_accepted", True),
        ):
            with (
                self.subTest(key=key),
                self.assertRaisesRegex(RuntimeError, "failed published build"),
            ):
                self.evaluate(
                    {**self.candidate, key: value},
                    self.producer,
                    DEVELOPER,
                    self.files,
                    now=self.now,
                )
        self.reader.identity.assert_not_called()

    def test_missing_or_changed_live_manifest_stops_before_scan_and_journal_write(self):
        for response in (
            {"images": []},
            {"images": [{**self.row, "imageManifest": "{}"}]},
            {"images": [{**self.row, "registryId": "000000000000"}]},
        ):
            self.reader.aws.return_value = response
            with self.assertRaises(RuntimeError):
                self.recover()
        self.reader.scan.assert_not_called()
        self.assertEqual(self.record.refresh(), self.before)

    def test_stale_incomplete_or_foreign_scan_cannot_advance(self):
        for update in (
            {"imageScanCompletedAt": "2026-12-01T00:00:00+00:00"},
            {"findingSeverityCounts": {"HIGH": 1}},
        ):
            scan = deepcopy(self.scan)
            scan["imageScanFindings"].update(update)
            self.reader.scan.return_value = [scan]
            with self.assertRaises(RuntimeError):
                self.recover()
        self.reader.scan.return_value = [{**self.scan, "imageScanStatus": {"status": "PENDING"}}]
        with self.assertRaises(RuntimeError):
            self.recover()
        self.reader.scan.return_value = [{**self.scan, "registryId": "000000000000"}]
        with self.assertRaises(RuntimeError):
            self.recover()
        self.assertEqual(self.record.refresh(), self.before)

    def test_read_only_adapter_refuses_all_publication_and_scan_writes(self):
        reader = ExistingImage({}, profile=DEVELOPER)
        for action in ("start-image-scan", "put-image", "get-login-password"):
            with self.subTest(action=action), self.assertRaisesRegex(RuntimeError, "read-only"):
                reader.aws("ecr", action)

    def test_foreign_claim_stops_before_provider_reads(self):
        other = {"identity": {**self.record.identity, "source_sha": "d" * 40}}
        from release_recovery import claim_key

        key = claim_key(DEVELOPER)
        body, etag = self.fixture.objects[key]
        self.fixture.objects[key] = (json.dumps(other).encode(), etag)
        with self.assertRaisesRegex(RuntimeError, "Target claim changed"):
            self.recover()
        self.reader.identity.assert_not_called()

    def test_changed_pending_inputs_do_not_get_rewritten(self):
        value = deepcopy(self.record.value)
        value["pending"]["inputs"]["inputs"]["verification_run"] = "99"
        value["generation"] += 1
        self.record.commit(value)
        with self.assertRaisesRegex(RuntimeError, "original pending image"):
            self.recover()
        self.reader.identity.assert_not_called()
        self.assertEqual(self.record.refresh(), value)

    def test_lost_completion_acknowledgement_does_not_replay_image(self):
        write = self.record.write

        def lose_ack(key, body, **condition):
            result = write(key, body, **condition)
            if key.endswith("current.json"):
                raise RuntimeError("lost acknowledgement")
            return result

        self.record.write = lose_ack
        with self.assertRaisesRegex(RuntimeError, "lost acknowledgement"):
            self.recover()
        self.assertTrue(self.record.uncertain)
        self.assertIn("image", self.record.refresh()["stages"])
        calls = self.reader.aws.call_count
        with self.assertRaises(RuntimeError):
            self.recover()
        self.assertEqual(self.reader.aws.call_count, calls)

    def test_other_run_cannot_continue_after_acceptance(self):
        self.recover()
        with self.assertRaisesRegex(RuntimeError, "ownership changed"):
            continuation(self.record, DEVELOPER, {**self.context, "run_id": "14"}, self.metadata)

    def test_fresh_scan_accepts_only_exact_unexpired_review(self):
        finding = {
            "name": "CVE-2026-12345",
            "severity": "HIGH",
            "attributes": [
                {"key": "package_name", "value": "synthetic"},
                {"key": "package_version", "value": "1"},
            ],
        }
        self.scan["imageScanFindings"].update(findingSeverityCounts={"HIGH": 1}, findings=[finding])
        policy = {
            "status": "approved",
            "id": "synthetic-review",
            "approved_at": "2026-12-04T00:00:00Z",
            "expires_at": "2026-12-07T23:59:59+08:00",
            "profile_sha256": fingerprint(DEVELOPER),
            "runtime_sha256": runtime_fingerprint(self.files),
            "evidence_digest": self.image_digest,
            "findings": [
                {
                    "cve": "CVE-2026-12345",
                    "severity": "HIGH",
                    "package": "synthetic",
                    "version": "1",
                }
            ],
        }
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "policy.json"
            path.write_text(json.dumps(policy))
            with patch("scan_waiver.POLICY", path):
                accepted = self.evaluate(
                    self.candidate, self.producer, DEVELOPER, self.files, now=self.now
                )
                self.assertEqual(accepted["scan_acceptance"]["id"], "synthetic-review")
                for key, value in (
                    ("expires_at", "2026-12-04T00:00:00Z"),
                    ("evidence_digest", "sha256:" + "0" * 64),
                    ("runtime_sha256", "0" * 64),
                    ("findings", []),
                ):
                    path.write_text(json.dumps({**policy, key: value}))
                    with self.subTest(key=key), self.assertRaises(RuntimeError):
                        self.recover()
        self.assertEqual(self.record.refresh(), self.before)

    def test_authenticated_image_only_archive_is_selected_without_frontend(self):
        def archive(entries):
            stream = io.BytesIO()
            with zipfile.ZipFile(stream, "w") as zipped:
                for name, value in entries:
                    zipped.writestr(name, json.dumps(value))
            return stream.getvalue()

        entries = [
            ("image/fitfinity-image-candidate.json", self.candidate),
            ("release-result.json", {"state": "held"}),
        ]

        def read_material(body, digest_override=None):
            read = Mock(
                return_value={
                    "total_count": 1,
                    "artifacts": [
                        {
                            "name": "fitfinity-release-coordination-11-1",
                            "id": 13,
                            "expired": False,
                            "size_in_bytes": len(body),
                            "digest": digest_override or "sha256:" + sha(body),
                        }
                    ],
                }
            )
            return image_candidate(self.producer, read=read, fetch_bytes=lambda _: body)

        value = read_material(archive(entries))
        self.assertEqual(value["candidate"], self.candidate)
        with self.assertRaisesRegex(RuntimeError, "digest differs"):
            read_material(archive(entries), "sha256:" + "0" * 64)
        with self.assertRaises(RuntimeError):
            read_material(archive(entries + [("foreign.json", {})]))
        with self.assertRaises(RuntimeError):
            read_material(
                archive([entries[0], ("release-result.json", {"state": "release_complete"})])
            )
        self.assertIsNone(
            read_material(archive(entries + [("rollout-artifacts/frontend/index.html", {})]))
        )

    def test_after_image_recovery_normal_drive_runs_observation_without_rebuild(self):
        from release_inline import drive

        self.recover()
        stages = SimpleNamespace(run=Mock(return_value={"proof": "observation"}))
        with (
            patch.dict("os.environ", {"GITHUB_RUN_ATTEMPT": "1"}),
            patch("release_inline.worker_readiness", return_value=None),
            patch(
                "release_inline.validate",
                return_value={"outcome": "complete", "evidence": {"proof": "observation"}},
            ),
        ):
            result = drive(
                self.record,
                DEVELOPER,
                self.config,
                stages,
                SimpleNamespace(use=lambda _: nullcontext()),
                lambda: self.fixture.seed["verification"],
                run_id=12,
                only_stage="observation",
                clock=lambda: self.now,
            )
        self.assertEqual(result, {"state": "stage_complete", "stage": "observation"})
        self.assertEqual(stages.run.call_count, 1)
        self.assertEqual(stages.run.call_args.args[0], "observation")
        self.assertEqual(set(self.record.refresh()["stages"]), {"image", "observation"})

    def test_concurrent_completion_cannot_be_overwritten_by_recovery(self):
        from release_record import ReleaseRecord

        other = ReleaseRecord(DEVELOPER, self.fixture.source, self.fixture.read, self.fixture.write)
        other.refresh()

        def scan(*args, **kwargs):
            other.complete("b" * 32, {"winner": "other-writer"}, outcome="complete", now=self.now)
            return [self.scan]

        self.reader.scan.side_effect = scan
        with self.assertRaisesRegex(RuntimeError, "PreconditionFailed"):
            self.recover()
        self.assertEqual(
            self.record.refresh()["stages"]["image"]["evidence"], {"winner": "other-writer"}
        )

    def test_workflow_entrypoint_selects_image_recovery_and_preserves_handoff(self):
        import os

        import release_inline

        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            (root / "inline-recovery-producer.json").write_text(
                json.dumps(
                    {
                        **self.metadata,
                        "continuation": None,
                    }
                )
            )
            environment = {
                "RUNNER_TEMP": str(root),
                "FITFINITY_RECOVERY_RUN": "11",
                "FITFINITY_CONTINUATION_RUN": "",
                "GITHUB_SHA": "c" * 40,
                "GITHUB_RUN_ID": "12",
                "GITHUB_RUN_ATTEMPT": "1",
                "GITHUB_EVENT_NAME": "workflow_dispatch",
                "GITHUB_WORKFLOW_REF": DEVELOPER["github_repository"]
                + "/.github/workflows/aws-release.yml@refs/heads/main",
                "GITHUB_STEP_SUMMARY": str(root / "summary.md"),
            }
            with (
                patch.dict(os.environ, environment),
                patch("sys.argv", ["release_inline.py", "--stage", "image"]),
                patch("release_inline.configuration", return_value=(DEVELOPER, self.config)),
                patch("release_inline.Credentials"),
                patch(
                    "release_inline.release_store",
                    return_value=(self.fixture.read, self.fixture.write),
                ),
                patch("release_inline.discover", return_value={}),
                patch(
                    "release_verification.verify", return_value=self.fixture.seed["verification"]
                ),
                patch("image_recovery_source.source_files", return_value=self.files),
                patch("image_recovery.ExistingImage", return_value=self.reader),
                patch("release_inline.time.time", return_value=self.now),
                patch("release_inline.Stages") as stages,
            ):
                release_inline.main()
            self.assertEqual(stages.call_args.args[0], root / "release-original-source")
            stages.return_value.run.assert_not_called()
            evidence = root / "release-evidence"
            handoff = json.loads((evidence / "step-handoff.json").read_text())
            self.assertEqual(handoff["next_stage"], "observation")
            self.assertEqual(
                json.loads((evidence / "image/original-image-candidate.json").read_text()),
                self.candidate,
            )
            self.assertTrue(
                json.loads((evidence / "image/fitfinity-image-candidate.json").read_text())[
                    "candidate_ready"
                ]
            )
            self.assertEqual(
                json.loads((evidence / "release-result.json").read_text())["state"],
                "stage_complete",
            )

    def test_preflight_selects_original_source_without_requesting_upload_artifact(self):
        import os

        import release_inline

        with tempfile.TemporaryDirectory() as folder:
            with (
                patch.dict(
                    os.environ,
                    {
                        "RUNNER_TEMP": folder,
                        "FITFINITY_RECOVERY_RUN": "11",
                        "FITFINITY_CONTINUATION_RUN": "",
                        "GITHUB_SHA": "c" * 40,
                        "GITHUB_RUN_ATTEMPT": "1",
                        "GITHUB_EVENT_NAME": "workflow_dispatch",
                    },
                ),
                patch("sys.argv", ["release_inline.py", "--preflight"]),
                patch("release_inline.configuration", return_value=(DEVELOPER, self.config)),
                patch("inline_recovery_artifacts.producer", return_value=self.producer),
                patch("inline_recovery_artifacts.retained_archive") as retained,
                patch(
                    "inline_recovery_artifacts.image_candidate", return_value=self.metadata["image"]
                ) as selected,
                patch("inline_recovery_artifacts.frontend") as frontend,
                patch("image_recovery_source.prepare") as prepare,
            ):
                release_inline.main()
            retained.assert_called_once_with(self.producer)
            selected.assert_called_once_with(self.producer, retained=retained.return_value)
            frontend.assert_not_called()
            self.assertEqual(prepare.call_args.args[1], Path(folder) / "release-original-source")
            proof = json.loads((Path(folder) / "inline-recovery-producer.json").read_text())
            self.assertEqual(proof["image"], self.metadata["image"])
            self.assertEqual(proof["context"], self.producer)

    def test_recovery_rejects_rerun_before_preflight_artifact_reads(self):
        import os

        import release_inline

        with tempfile.TemporaryDirectory() as folder:
            with (
                patch.dict(
                    os.environ,
                    {
                        "RUNNER_TEMP": folder,
                        "FITFINITY_RECOVERY_RUN": "11",
                        "FITFINITY_CONTINUATION_RUN": "",
                        "GITHUB_RUN_ATTEMPT": "2",
                        "GITHUB_EVENT_NAME": "workflow_dispatch",
                    },
                ),
                patch("sys.argv", ["release_inline.py", "--preflight"]),
                patch("release_inline.configuration", return_value=(DEVELOPER, self.config)),
                patch("inline_recovery_artifacts.producer") as producer,
            ):
                with self.assertRaisesRegex(RuntimeError, "never a rerun"):
                    release_inline.main()
            producer.assert_not_called()


if __name__ == "__main__":
    unittest.main()
