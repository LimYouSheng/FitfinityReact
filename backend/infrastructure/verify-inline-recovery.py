"""Prove explicit inline recovery preserves migration history and refuses replay."""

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

from deployment_profile import DEVELOPER, fingerprint
from inline_recovery import begin, bindings, continue_observer, renew_rollout
from inline_recovery_artifacts import continuation_sources, frontend, producer, upload_receipt
from inline_recovery_runner import Recovery
from release_observation import digest
from release_record import STAGES, claim_target, encode


class RecoveryTests(unittest.TestCase):
    def setUp(self):
        self.fixture = import_module("verify-release-record").RecordTests()
        self.fixture.setUp()
        self.record = self.fixture.record
        self.record.commit(self.fixture.seed)
        claim_target(DEVELOPER, self.fixture.source, self.fixture.read, self.fixture.write, 100)
        for stage in STAGES[:11]:
            self.record.intent(stage, "1" * 32, {"workflow": "aws-release.yml", "inputs": {}}, 100)
            self.record.complete(
                "1" * 32, {"documents": {}, "dispatch_inputs": {}}, outcome="complete", now=100
            )
        self.review = {
            "source_sha": self.fixture.source,
            "profile_sha256": fingerprint(DEVELOPER),
            "expires_at": 200,
            "stack_arn": "original-stack",
            "operation_id": "2" * 32,
            "original_template_sha256": "3" * 64,
            "candidate_template_sha256": "4" * 64,
            "maintenance_marker": "original-marker",
        }
        self.record.intent(
            "rollout",
            "5" * 32,
            {
                "workflow": "aws-release.yml",
                "inputs": {
                    "review_json": json.dumps(self.review),
                    "review_sha256": digest(self.review),
                },
            },
            100,
        )
        self.original = {
            "identity": {
                **{
                    k: self.review[k]
                    for k in ("source_sha", "profile_sha256", "stack_arn", "expires_at")
                },
                "manifest_sha256": "6" * 64,
            },
            "state": "uploading",
            "milestone_phase": "upload",
            "original_release": None,
            "objects": {"one.js": "verified", "two.js": "submitted"},
            "review_sha256": digest(self.review),
            "evidence": {
                "source_sha": self.fixture.source,
                "profile_sha256": fingerprint(DEVELOPER),
                "frontend_sha256": "6" * 64,
            },
        }
        self.before = deepcopy(self.record.value)
        self.context = {"run_id": "12", "source_sha": "b" * 40, "attempt": "1"}
        self.producer = {"run_id": "11"}

    def begin(self):
        return begin(
            self.record,
            DEVELOPER,
            self.original,
            run_id=12,
            code_source="b" * 40,
            producer={"context": self.producer},
            now=300,
        )

    def runner(self):
        stages = SimpleNamespace(run=Mock(side_effect=AssertionError("unexpected stage")))
        return Recovery(
            self.record,
            DEVELOPER,
            {},
            stages,
            self.context,
            self.producer,
            Mock(),
            clock=lambda: 300,
        )

    def test_begin_preserves_completed_stages_and_pending_operation(self):
        proof = self.begin()
        self.assertEqual(self.record.value["stages"], self.before["stages"])
        self.assertEqual(self.record.value["pending"], self.before["pending"])
        self.assertEqual(proof["original_upload"], self.original)
        self.assertEqual(self.record.value["generation"], self.before["generation"] + 1)

    def test_second_recovery_cannot_claim_or_replay_existing_attempt(self):
        self.begin()
        writes = len(self.fixture.writes)
        with self.assertRaisesRegex(RuntimeError, "already started"):
            self.begin()
        self.assertEqual(len(self.fixture.writes), writes)
        runner = self.runner()
        runner.run_id = 13
        with self.assertRaisesRegex(RuntimeError, "Another recovery"):
            runner.run("probe_create")
        runner.stages.run.assert_not_called()

    def test_post_creation_receipts_and_foreign_bindings_are_rejected(self):
        for change in (
            {"milestone_phase": "create"},
            {"execution_requested": True},
            {"change_set_id": "created"},
            {"state": "template_verified"},
            {"review_sha256": "0" * 64},
            {"original_release": {"version": "10"}},
            {"objects": {"one.js": "unknown"}},
        ):
            with self.subTest(change=change), self.assertRaises(RuntimeError):
                bindings(self.record.value, DEVELOPER, {**self.original, **change})
        self.assertEqual(self.record.value, self.before)

    def test_renewal_retains_old_review_and_original_stage_operation(self):
        self.begin()
        confirmation = {"evidence_sha256": digest(self.original["evidence"])}
        fresh = renew_rollout(self.record, run_id=12, confirmation=confirmation, now=300)
        self.assertEqual(fresh, {**self.review, "expires_at": 3900})
        self.assertEqual(self.record.value["stages"], self.before["stages"])
        self.assertEqual(self.record.value["pending"]["operation_id"], "5" * 32)
        self.assertEqual(
            self.record.value["inline_recovery"]["original_pending"], self.before["pending"]
        )
        with self.assertRaisesRegex(RuntimeError, "Pending rollout changed"):
            renew_rollout(self.record, run_id=12, confirmation=confirmation, now=301)

    def test_wrong_catalog_and_foreign_recovery_cannot_renew(self):
        self.begin()
        for run, confirmation in ((13, {}), (12, {"evidence_sha256": "0" * 64})):
            with self.assertRaises(RuntimeError):
                renew_rollout(self.record, run_id=run, confirmation=confirmation, now=300)
        self.assertEqual(self.record.value["pending"], self.before["pending"])

    def test_old_backup_and_migration_stages_are_not_executed(self):
        self.begin()
        runner = self.runner()
        for stage in (
            "prepare",
            "backup",
            "upgrade_prepare",
            "upgrade_create",
            "upgrade_inspect",
            "upgrade",
        ):
            self.assertEqual(runner.run(stage), {"state": "stage_complete", "stage": stage})
        runner.stages.run.assert_not_called()
        self.assertEqual(self.record.value["stages"], self.before["stages"])

    def test_lost_recovery_claim_acknowledgement_cannot_start_provider_actions(self):
        original_write = self.record.write

        def lose(key, body, **condition):
            result = original_write(key, body, **condition)
            if key.endswith("current.json"):
                raise RuntimeError("lost acknowledgement")
            return result

        self.record.write = lose
        with self.assertRaisesRegex(RuntimeError, "lost acknowledgement"):
            self.begin()
        self.record.refresh()
        with self.assertRaisesRegex(RuntimeError, "already started"):
            self.begin()

    def test_absent_fresh_catalog_blocks_rollout_before_any_provider_call(self):
        self.begin()
        runner = self.runner()
        with patch("inline_recovery_runner.hosting_aws") as aws:
            with self.assertRaises(KeyError):
                runner.run("rollout")
            aws.assert_not_called()
        self.assertEqual(self.record.value["pending"], self.before["pending"])

    def test_manual_first_attempt_required_before_recovery_preflight(self):
        import os

        from release_inline import main

        with tempfile.TemporaryDirectory() as temporary:
            for event, attempt in (("workflow_run", "1"), ("workflow_dispatch", "2")):
                with (
                    patch("release_inline.configuration", return_value=(DEVELOPER, {})),
                    patch("sys.argv", ["release_inline.py", "--preflight"]),
                    patch.dict(
                        os.environ,
                        {
                            "FITFINITY_RECOVERY_RUN": "11",
                            "RUNNER_TEMP": temporary,
                            "GITHUB_EVENT_NAME": event,
                            "GITHUB_RUN_ATTEMPT": attempt,
                        },
                    ),
                    patch("inline_recovery_artifacts.producer") as read,
                ):
                    with self.assertRaisesRegex(RuntimeError, "fresh manual"):
                        main()
                    read.assert_not_called()

    def test_missing_recovery_context_cannot_fall_back_to_new_release(self):
        import os

        from release_inline import main

        with tempfile.TemporaryDirectory() as temporary:
            (Path(temporary) / "inline-recovery-producer.json").write_text("{}")
            with (
                patch("release_inline.configuration", return_value=(DEVELOPER, {})),
                patch("sys.argv", ["release_inline.py", "--stage", "image"]),
                patch.dict(
                    os.environ,
                    {
                        "FITFINITY_RECOVERY_RUN": "11",
                        "FITFINITY_CONTINUATION_RUN": "",
                        "RUNNER_TEMP": temporary,
                        "GITHUB_EVENT_NAME": "workflow_dispatch",
                        "GITHUB_RUN_ATTEMPT": "1",
                        "GITHUB_SHA": "b" * 40,
                    },
                ),
                patch("release_inline.Credentials") as credentials,
                patch("release_inline.drive") as drive,
            ):
                with self.assertRaisesRegex(RuntimeError, "Recovery producer changed"):
                    main()
                credentials.assert_not_called()
                drive.assert_not_called()

    def test_stage_entry_uses_original_record_and_current_code_handoff(self):
        self.stage_entry()

    def test_continuation_stage_entry_preserves_sources_and_passes_predecessor(self):
        self.stage_entry(continuation=True)

    def stage_entry(self, *, continuation=False):
        import os
        from contextlib import nullcontext

        from release_inline import main

        value = deepcopy(self.record.value)
        value["verification"]["verification_run"] = 9
        value["stages"]["image"]["evidence"]["documents"]["fitfinity-image-candidate.json"] = {
            "revision": self.fixture.source
        }
        value["stages"]["image"]["evidence_sha256"] = hashlib.sha256(
            encode(value["stages"]["image"]["evidence"])
        ).hexdigest()
        value["generation"] += 1
        self.record.commit(value)
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            (root / "release-evidence/rollout-artifacts").mkdir(parents=True)
            (root / "inline-recovery-producer.json").write_text(
                json.dumps(
                    {
                        "context": {"run_id": "11", "source_sha": self.fixture.source},
                        "continuation": {"run_id": "10", "source_sha": "c" * 40}
                        if continuation
                        else None,
                    }
                )
            )
            environment = {
                "FITFINITY_CONTINUATION_RUN": "10" if continuation else "",
                "FITFINITY_RECOVERY_RUN": "11",
                "RUNNER_TEMP": temporary,
                "GITHUB_EVENT_NAME": "workflow_dispatch",
                "GITHUB_RUN_ATTEMPT": "1",
                "GITHUB_SHA": "b" * 40,
                "GITHUB_RUN_ID": "12",
                "GITHUB_WORKFLOW_REF": "reviewed-workflow",
                "GITHUB_STEP_SUMMARY": str(root / "summary"),
            }
            with (
                patch("release_inline.configuration", return_value=(DEVELOPER, {})),
                patch("sys.argv", ["release_inline.py", "--stage", "image"]),
                patch.dict(os.environ, environment),
                patch(
                    "release_inline.Credentials",
                    return_value=SimpleNamespace(use=lambda _: nullcontext()),
                ),
                patch(
                    "release_inline.release_store",
                    return_value=(self.fixture.read, self.fixture.write),
                ),
                patch("release_inline.discover") as current,
                patch("release_verification.verify") as original,
                patch("release_inline.drive") as normal,
                patch("inline_recovery_runner.Recovery") as recovered,
            ):
                recovered.return_value.run.return_value = {
                    "state": "stage_complete",
                    "stage": "image",
                }
                main()
                normal.assert_not_called()
                current.assert_called_once_with("b" * 40, DEVELOPER)
                original.assert_called_once_with("9", self.fixture.source, DEVELOPER)
                self.assertEqual(
                    recovered.call_args.args[0].identity["source_sha"], self.fixture.source
                )
                recovered.return_value.run.assert_called_once_with("image")
                self.assertEqual(
                    recovered.call_args.kwargs["continuation"],
                    {"run_id": "10", "source_sha": "c" * 40} if continuation else None,
                )
            handoff = json.loads((root / "release-evidence/step-handoff.json").read_text())
            self.assertEqual(handoff["context"]["source_sha"], "b" * 40)
            self.assertEqual(handoff["next_stage"], "observation")

    def probe_setup(self):
        from operation_journal import Journal
        from release_inline_stages import Stages
        from schema_probe_plan import prepare_review

        probe = import_module("verify-schema-probe-execution").ExecutionTests()
        probe.setUp()
        probe.sql = Path(__file__).with_name("read-schema.sql").read_bytes()
        probe.binding["sql_sha256"] = hashlib.sha256(probe.sql).hexdigest()
        probe.review = prepare_review(probe.binding, "a" * 40, probe.sql, now=1000)
        probe.tags["FitfinityTemplate"] = probe.review["template_sha256"]
        probe.image["source_files"]["backend/infrastructure/read-schema.sql"] = probe.binding[
            "sql_sha256"
        ]
        value = deepcopy(self.record.value)
        value["stages"]["prepare"]["evidence"]["documents"]["schema-probe-review/review.json"] = (
            deepcopy(probe.review)
        )
        value["stages"]["image"]["evidence"]["documents"]["fitfinity-image-candidate.json"] = (
            deepcopy(probe.image)
        )
        value["stages"]["probe_create"]["evidence"]["documents"]["schema-probe-receipt.json"] = {
            "stack_id": probe.stack
        }
        value["stages"]["probe_create"]["evidence"]["dispatch_inputs"] = {
            "operation_id": probe.operation
        }
        for row in value["stages"].values():
            row["evidence"]["run_id"] = 11
            row["evidence_sha256"] = hashlib.sha256(encode(row["evidence"])).hexdigest()
        value["generation"] += 1
        self.record.commit(value)
        self.begin()
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        stages = Stages(Path.cwd(), Path(folder.name), DEVELOPER, Journal)
        self.now = 3000
        runner = Recovery(
            self.record,
            DEVELOPER,
            {"target": "developer", "profile_sha256": fingerprint(DEVELOPER)},
            stages,
            self.context,
            self.producer,
            Mock(),
            clock=lambda: self.now,
            pause=lambda seconds: setattr(self, "now", self.now + seconds),
        )
        runner.retain(pause_verified=True)
        return runner, probe

    def replace_probe(self, runner):
        runner.retire_probe()
        runner.check_retirement()
        runner.create_probe()

    def test_expired_observer_is_deleted_once_and_replaced_with_fresh_owned_review(self):
        runner, probe = self.probe_setup()
        original_stack, original_review = probe.stack, deepcopy(probe.review)
        calls = []

        def provider(service, action, arguments, **kwargs):
            calls.append(action)
            self.assertIn("probe_review", self.record.refresh()["inline_recovery"])
            result = probe.call(service, action, arguments)
            if action == "delete-stack":
                self.assertEqual(arguments["StackName"], original_stack)
                probe.status = "DELETE_COMPLETE"
            if action == "create-stack":
                self.assertIn("original_probe_deleted", self.record.value["inline_recovery"])
                self.assertEqual(
                    json.loads(arguments["TemplateBody"])["Resources"]["Probe"]["Properties"][
                        "Environment"
                    ]["Variables"]["FITFINITY_PROBE_EXPIRES_AT"],
                    "6600",
                )
                result = {"StackId": original_stack + "-replacement"}
            return result

        with patch("inline_recovery_runner.probe_aws", side_effect=provider):
            self.replace_probe(runner)
        self.assertEqual(calls.count("delete-stack"), 1)
        self.assertEqual(calls.count("create-stack"), 1)
        self.assertLess(calls.index("delete-stack"), calls.index("create-stack"))
        self.assertLess(calls.index("describe-image-scan-findings"), calls.index("delete-stack"))
        self.assertEqual(calls.count("describe-image-scan-findings"), 2)
        self.assertNotIn("invoke", calls)
        proof = self.record.value["inline_recovery"]
        self.assertEqual(proof["probe_created"]["stack_id"], original_stack + "-replacement")
        self.assertNotEqual(proof["probe_operation"], probe.operation)
        self.assertEqual(
            self.record.value["stages"]["prepare"]["evidence"]["documents"][
                "schema-probe-review/review.json"
            ],
            original_review,
        )
        self.assertEqual(
            runner.virtual_record()["stages"]["probe_create"]["evidence"]["documents"][
                "schema-probe-receipt.json"
            ]["stack_id"],
            original_stack + "-replacement",
        )

    def test_stale_scan_stops_replacement_before_deletion(self):
        runner, probe = self.probe_setup()
        scan = probe.call("ecr", "describe-image-scan-findings", {})
        scan["imageScanFindings"]["imageScanCompletedAt"] = "1969-12-30T00:00:00+00:00"
        probe.overrides["describe-image-scan-findings"] = scan

        def provider(service, action, values, **kwargs):
            result = probe.call(service, action, values)
            if action == "delete-stack":
                probe.status = "DELETE_COMPLETE"
            return result

        with patch("inline_recovery_runner.probe_aws", side_effect=provider):
            with self.assertRaisesRegex(RuntimeError, "Scan evidence is stale"):
                self.replace_probe(runner)
        self.assertFalse(
            any(
                action in {"delete-stack", "create-stack", "invoke"} for _, action, _ in probe.calls
            )
        )

    def test_scan_expiring_during_deletion_still_blocks_creation(self):
        runner, probe = self.probe_setup()

        def provider(service, action, values, **kwargs):
            result = probe.call(service, action, values)
            if action == "delete-stack":
                probe.status = "DELETE_COMPLETE"
            if action == "describe-image-scan-findings" and probe.status == "DELETE_COMPLETE":
                result["imageScanFindings"]["imageScanCompletedAt"] = "1969-12-30T00:00:00+00:00"
            return result

        with patch("inline_recovery_runner.probe_aws", side_effect=provider):
            with self.assertRaisesRegex(RuntimeError, "Scan evidence is stale"):
                self.replace_probe(runner)
        self.assertEqual(sum(action == "delete-stack" for _, action, _ in probe.calls), 1)
        self.assertFalse(any(action in {"create-stack", "invoke"} for _, action, _ in probe.calls))
        receipt = json.loads(
            (runner.stages.root / "recovery-probe/schema-probe-receipt.json").read_text()
        )
        self.assertEqual(receipt["state"], "cleanup_verified")
        args = {
            "previous": deepcopy(runner.context),
            "receipt": receipt,
            "anchor": {"sequence": 4, "sha256": "7" * 64},
            "run_id": 13,
            "code_source": "c" * 40,
            "producer": {"context": self.producer},
            "now": 3000,
        }
        self.resume_claim(runner, args)
        self.assertTrue(self.record.value["inline_recovery"]["continuation"]["target"]["deleted"])

    def test_preflight_capacity_rejection_can_continue_before_one_delete(self):
        runner, probe = self.probe_setup()
        probe.overrides["get-account-settings"] = {
            "AccountLimit": {"UnreservedConcurrentExecutions": 100},
        }

        def provider(service, action, values, **kwargs):
            result = probe.call(service, action, values)
            if action == "delete-stack":
                probe.status = "DELETE_COMPLETE"
            return result

        with patch("inline_recovery_runner.probe_aws", side_effect=provider):
            with self.assertRaisesRegex(RuntimeError, "Account concurrency"):
                self.replace_probe(runner)
        self.assertFalse(
            any(
                action in {"create-stack", "delete-stack", "invoke"} for _, action, _ in probe.calls
            )
        )
        receipt = json.loads(
            (runner.stages.root / "recovery-probe/schema-probe-receipt.json").read_text()
        )
        args = {
            "previous": deepcopy(runner.context),
            "receipt": receipt,
            "anchor": {"sequence": 1, "sha256": "7" * 64},
            "run_id": 13,
            "code_source": "c" * 40,
            "producer": {"context": self.producer},
            "now": 3000,
        }
        before = deepcopy(self.record.value)
        for field in ("operation_id", "target_sha256"):
            with self.assertRaisesRegex(RuntimeError, "receipt differs"):
                continue_observer(
                    self.record,
                    DEVELOPER,
                    self.original,
                    **{**args, "receipt": {**receipt, field: "foreign"}},
                )
            self.assertEqual(self.record.refresh(), before)
        self.resume_claim(runner, args)
        probe.overrides.clear()
        with patch("inline_recovery_runner.probe_aws", side_effect=provider):
            self.replace_probe(runner)
        self.assertEqual(sum(action == "delete-stack" for _, action, _ in probe.calls), 1)
        self.assertEqual(sum(action == "create-stack" for _, action, _ in probe.calls), 1)

    def deleted_replacement(self):
        """Reproduce the old run's verified deletion before stale-scan create rejection."""
        from schema_probe_plan import prepare_review

        runner, probe, arguments = self.held_catalog()
        continue_observer(self.record, DEVELOPER, self.original, **arguments)
        runner.run_id = 13
        runner.context = {**runner.context, "run_id": "13", "source_sha": "c" * 40}
        receipt = {
            "state": "cleanup_verified",
            "stack_status": "DELETE_COMPLETE",
            "milestone_phase": "cleanup-check",
        }
        runner.retain(
            pause_verified=True,
            probe_review=prepare_review(
                {**probe.binding, "expires_at": 6600}, self.fixture.source, probe.sql, now=3000
            ),
            probe_operation="e" * 32,
            original_probe_deleted={**receipt, "stack_id": probe.stack},
        )
        arguments.update(
            previous=deepcopy(runner.context), receipt=receipt, run_id=14, code_source="d" * 40
        )
        probe.status = "DELETE_COMPLETE"
        return runner, probe, arguments

    def resume_claim(self, runner, arguments):
        continue_observer(self.record, DEVELOPER, self.original, **arguments)
        runner.run_id = arguments["run_id"]
        runner.context = {
            **runner.context,
            "run_id": str(runner.run_id),
            "source_sha": arguments["code_source"],
        }
        runner.retain(pause_verified=True)
        # Each protected run has its own exclusive local/remote receipt namespace.
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        runner.stages.root = Path(folder.name)

    def test_deleted_observer_continues_with_live_check_and_no_second_delete(self):
        runner, probe, arguments = self.deleted_replacement()
        before = deepcopy(self.record.value)
        self.resume_claim(runner, arguments)

        def provider(service, action, values, **kwargs):
            result = probe.call(service, action, values)
            if action == "create-stack":
                return {"StackId": probe.stack + "-fresh"}
            return result

        with patch("inline_recovery_runner.probe_aws", side_effect=provider):
            self.replace_probe(runner)
        actions = [action for _, action, _ in probe.calls]
        self.assertNotIn("delete-stack", actions)
        self.assertNotIn("invoke", actions)
        self.assertEqual(actions.count("create-stack"), 1)
        self.assertLess(actions.index("describe-stacks"), actions.index("create-stack"))
        proof = self.record.value["inline_recovery"]
        self.assertEqual(proof["probe_created"]["stack_id"], probe.stack + "-fresh")
        self.assertEqual(proof["continuation"]["previous"], before["inline_recovery"])
        self.assertEqual(self.record.value["stages"], before["stages"])
        self.assertEqual(self.record.value["pending"], before["pending"])

    def test_repeated_preflight_failure_preserves_already_deleted_target(self):
        runner, probe, arguments = self.deleted_replacement()
        self.resume_claim(runner, arguments)
        scan = probe.call("ecr", "describe-image-scan-findings", {})
        scan["imageScanFindings"]["imageScanCompletedAt"] = "1969-12-30T00:00:00+00:00"
        probe.overrides["describe-image-scan-findings"] = scan

        def provider(service, action, values, **kwargs):
            return probe.call(service, action, values)

        with patch("inline_recovery_runner.probe_aws", side_effect=provider):
            with self.assertRaisesRegex(RuntimeError, "Scan evidence is stale"):
                self.replace_probe(runner)
        receipt = json.loads(
            (runner.stages.root / "recovery-probe/schema-probe-receipt.json").read_text()
        )
        self.assertEqual(receipt["state"], "replacement_preflight")
        self.assertTrue(self.record.value["inline_recovery"]["replacement_target"]["deleted"])
        arguments.update(
            previous=deepcopy(runner.context), receipt=receipt, run_id=15, code_source="f" * 40
        )
        self.resume_claim(runner, arguments)
        probe.overrides.clear()
        with patch("inline_recovery_runner.probe_aws", side_effect=provider):
            self.replace_probe(runner)
        self.assertFalse(any(action == "delete-stack" for _, action, _ in probe.calls))
        self.assertEqual(sum(action == "create-stack" for _, action, _ in probe.calls), 1)

    def test_replacement_continuation_rejects_uncertain_or_foreign_receipts(self):
        runner, probe, arguments = self.deleted_replacement()
        before = deepcopy(self.record.value)
        for receipt in (
            {**arguments["receipt"], "state": "create_requested"},
            {**arguments["receipt"], "state": "create_submitted"},
            {**arguments["receipt"], "stack_id": "foreign"},
            {**arguments["receipt"], "stack_status": "CREATE_COMPLETE"},
            {**arguments["receipt"], "milestone_phase": "create"},
        ):
            with (
                self.subTest(receipt=receipt),
                self.assertRaisesRegex(RuntimeError, "receipt differs"),
            ):
                continue_observer(
                    self.record, DEVELOPER, self.original, **{**arguments, "receipt": receipt}
                )
            self.assertEqual(self.record.refresh(), before)
        runner.retain(original_probe_deleted={**arguments["receipt"], "stack_id": "foreign"})
        with self.assertRaisesRegex(RuntimeError, "receipt differs"):
            continue_observer(self.record, DEVELOPER, self.original, **arguments)
        self.assertEqual(probe.calls, [])

    def test_deleted_observer_live_drift_stops_without_create_or_delete(self):
        runner, probe, arguments = self.deleted_replacement()
        self.resume_claim(runner, arguments)
        probe.status = "CREATE_COMPLETE"
        with patch(
            "inline_recovery_runner.probe_aws",
            side_effect=lambda service, action, values, **kwargs: probe.call(
                service, action, values
            ),
        ):
            with self.assertRaisesRegex(RuntimeError, "Retained deletion not complete"):
                self.replace_probe(runner)
        self.assertFalse(
            any(
                action in {"create-stack", "delete-stack", "invoke"} for _, action, _ in probe.calls
            )
        )

    def test_fresh_catalog_must_match_original_schema_and_grants(self):
        runner, probe = self.probe_setup()
        original = {
            "database": "fitfinity",
            "transaction_read_only": "on",
            "observed_at": "1970-01-01T00:16:40+00:00",
            "alembic_revisions": ["expected"],
            "grants": ["original"],
        }

        def receipt(catalog):
            return {
                "state": "observed",
                "source_sha": self.fixture.source,
                "profile_sha256": fingerprint(DEVELOPER),
                "receipt": {
                    "source_sha": self.fixture.source,
                    "sql_sha256": probe.binding["sql_sha256"],
                    "catalog": catalog,
                },
            }

        value = deepcopy(self.record.value)
        stage = value["stages"]["post_upgrade_catalog"]
        stage["evidence"]["documents"]["schema-probe-receipt.json"] = receipt(original)
        stage["evidence_sha256"] = hashlib.sha256(encode(stage["evidence"])).hexdigest()
        value["generation"] += 1
        self.record.commit(value)
        current = {**original, "observed_at": "1970-01-01T00:50:00+00:00"}
        documents = {"schema-probe-receipt.json": receipt(current)}
        with (
            patch("inline_recovery_runner.worker_readiness", return_value=None),
            patch.object(runner.stages, "run", return_value=documents) as execute,
        ):
            runner.collect()
            self.assertEqual(execute.call_args.args[0], "catalog")
            self.assertEqual(execute.call_args.args[1]["mode"], "collect")
            self.assertEqual(
                self.record.value["inline_recovery"]["catalog_confirmation"]["observed_at"],
                current["observed_at"],
            )
            before = deepcopy(self.record.value)
            current["grants"] = ["changed"]
            with self.assertRaisesRegex(RuntimeError, "Catalog contents changed"):
                runner.collect()
            self.assertEqual(self.record.value, before)

    def test_uncertain_observer_deletion_does_not_create_or_repeat(self):
        runner, probe = self.probe_setup()
        probe.overrides["delete-stack"] = RuntimeError("lost delete response")
        with patch(
            "inline_recovery_runner.probe_aws",
            side_effect=lambda service, action, values, **kwargs: probe.call(
                service, action, values
            ),
        ):
            with self.assertRaisesRegex(RuntimeError, "lost delete response"):
                self.replace_probe(runner)
            with self.assertRaisesRegex(RuntimeError, "already started"):
                self.replace_probe(runner)
        self.assertEqual(sum(action == "delete-stack" for _, action, _ in probe.calls), 1)
        self.assertFalse(any(action == "create-stack" for _, action, _ in probe.calls))

    def held_catalog(self):
        runner, probe = self.probe_setup()
        runner.retain(
            probe_review=probe.review,
            probe_operation=probe.operation,
            probe_created={"state": "create_submitted", "stack_id": probe.stack},
            original_probe_deleted={"state": "cleanup_verified", "stack_id": "already-deleted"},
        )
        receipt = {
            "state": "invoke_requested",
            "mode": "collect",
            "source_sha": self.fixture.source,
            "profile_sha256": fingerprint(DEVELOPER),
            "operation_id": probe.operation,
            "stack_id": probe.stack,
            "identity": deepcopy(probe.tags),
        }
        arguments = {
            "previous": deepcopy(self.context),
            "receipt": receipt,
            "anchor": {"sequence": 3, "sha256": "7" * 64},
            "run_id": 13,
            "code_source": "c" * 40,
            "producer": {"context": self.producer},
            "now": 3000,
        }
        return runner, probe, arguments

    def test_runner_continuation_authenticates_both_journals_and_original_frontend(self):
        from hosting_frontend import inventory, manifest_hash

        runner, probe, arguments = self.held_catalog()
        folder = runner.stages.artifacts / "frontend/release-frontend/dist-api-test"
        folder.mkdir(parents=True)
        (folder / "index.html").write_text("original immutable application")
        (folder / "sw.js").write_text("// retained worker")
        (folder / "manifest.webmanifest").write_text("{}")
        manifest = inventory(folder)
        self.original["identity"]["manifest_sha256"] = manifest_hash(manifest)
        self.original["evidence"]["frontend_sha256"] = manifest_hash(manifest)
        anchor = {"sequence": 8, "sha256": "8" * 64}
        value = deepcopy(self.record.value)
        proof = value["inline_recovery"]
        proof["original_upload"] = deepcopy(self.original)
        proof["producer"]["anchor"] = anchor
        stage = value["stages"]["prepare"]
        stage["evidence"]["documents"]["release-readiness.json"] = {"frontend_manifest": manifest}
        stage["evidence_sha256"] = hashlib.sha256(encode(stage["evidence"])).hexdigest()
        value["generation"] += 1
        self.record.commit(value)
        runner.continuation = deepcopy(self.context)
        runner.run_id = 13
        runner.context = {**self.context, "run_id": "13", "source_sha": "c" * 40}
        with (
            patch(
                "inline_recovery_runner.upload_receipt", return_value=(self.original, anchor)
            ) as original,
            patch(
                "inline_recovery_runner.receipt_chain",
                return_value=(arguments["receipt"], arguments["anchor"]),
            ) as held,
            patch("inline_recovery_runner.probe_aws") as aws,
        ):
            (folder / "index.html").write_text("unreviewed replacement bytes")
            with self.assertRaisesRegex(RuntimeError, "artifact bytes differ"):
                runner.run("image")
            held.assert_not_called()
            self.assertEqual(self.record.refresh(), value)
            (folder / "index.html").write_text("original immutable application")
            result = runner.run("image")
            self.assertEqual(result["state"], "stage_complete")
            held.assert_called_once_with(
                DEVELOPER, self.context, runner.journal_call, name="schema-probe-receipt.json"
            )
            self.assertEqual(original.call_count, 2)
            aws.assert_not_called()
        self.assertEqual(self.record.value["inline_recovery"]["run_id"], 13)
        self.assertEqual(self.record.value["inline_recovery"]["continuation"]["previous"], proof)
        self.assertEqual(self.record.value["stages"], value["stages"])

    def test_continuation_preserves_full_history_and_original_pending(self):
        runner, probe, arguments = self.held_catalog()
        before = deepcopy(self.record.value)
        continue_observer(self.record, DEVELOPER, self.original, **arguments)
        after = self.record.value
        self.assertEqual(after["stages"], before["stages"])
        self.assertEqual(after["pending"], before["pending"])
        self.assertEqual(
            after["inline_recovery"]["continuation"]["previous"], before["inline_recovery"]
        )
        self.assertEqual(after["inline_recovery"]["continuation"]["receipt"], arguments["receipt"])
        self.assertEqual(after["inline_recovery"]["run_id"], 13)
        self.assertNotIn("probe_review", after["inline_recovery"])
        self.assertEqual(probe.calls, [])
        with self.assertRaisesRegex(RuntimeError, "exact held"):
            continue_observer(self.record, DEVELOPER, self.original, **arguments)

    def test_continuation_rejects_foreign_or_advanced_catalog_receipts_without_write(self):
        runner, probe, arguments = self.held_catalog()
        before = deepcopy(self.record.value)
        for key, value in (
            ("state", "observed"),
            ("mode", "cleanup"),
            ("operation_id", "0" * 32),
            ("stack_id", "foreign"),
            ("source_sha", "d" * 40),
            ("profile_sha256", "0" * 64),
            ("identity", {}),
        ):
            with self.subTest(key=key), self.assertRaisesRegex(RuntimeError, "receipt differs"):
                continue_observer(
                    self.record,
                    DEVELOPER,
                    self.original,
                    **{**arguments, "receipt": {**arguments["receipt"], key: value}},
                )
            self.assertEqual(self.record.refresh(), before)

    def test_continuation_rejects_completed_catalog_or_changed_predecessor(self):
        runner, probe, arguments = self.held_catalog()
        for key in ("catalog_confirmation", "fresh_catalog", "rollout_review"):
            before = deepcopy(self.record.value)
            runner.retain(**{key: {}})
            held = deepcopy(self.record.value)
            with self.subTest(key=key), self.assertRaisesRegex(RuntimeError, "exact held"):
                continue_observer(self.record, DEVELOPER, self.original, **arguments)
            self.assertEqual(self.record.refresh(), held)
            self.record.commit({**before, "generation": held["generation"] + 1})
        for change in ({"run_id": "99"}, {"source_sha": "d" * 40}):
            with self.subTest(change=change), self.assertRaisesRegex(RuntimeError, "exact held"):
                continue_observer(
                    self.record,
                    DEVELOPER,
                    self.original,
                    **{**arguments, "previous": {**self.context, **change}},
                )

    def test_continuation_lost_claim_acknowledgement_refuses_reclaim(self):
        runner, probe, arguments = self.held_catalog()
        write = self.record.write

        def lost(*args, **kwargs):
            result = write(*args, **kwargs)
            if args[0].endswith("current.json"):
                raise RuntimeError("lost acknowledgement")
            return result

        self.record.write = lost
        with self.assertRaisesRegex(RuntimeError, "lost acknowledgement"):
            continue_observer(self.record, DEVELOPER, self.original, **arguments)
        self.record.write = write
        self.record.refresh()
        with self.assertRaisesRegex(RuntimeError, "exact held"):
            continue_observer(self.record, DEVELOPER, self.original, **arguments)
        self.assertEqual(probe.calls, [])

    def test_continuation_replaces_only_retained_observer_not_completed_original(self):
        runner, probe, arguments = self.held_catalog()
        prior = deepcopy(self.record.value["inline_recovery"])
        continue_observer(self.record, DEVELOPER, self.original, **arguments)
        runner.run_id = 13
        runner.context = {**runner.context, "run_id": "13", "source_sha": "c" * 40}
        runner.retain(pause_verified=True)
        deleted = []

        def provider(service, action, values, **kwargs):
            result = probe.call(service, action, values)
            if action == "delete-stack":
                deleted.append(values["StackName"])
                probe.status = "DELETE_COMPLETE"
            if action == "create-stack":
                result = {"StackId": probe.stack + "-fresh"}
            return result

        with patch("inline_recovery_runner.probe_aws", side_effect=provider):
            runner.run("probe_create")
            with self.assertRaisesRegex(RuntimeError, "already started"):
                runner.run("probe_create")
            runner.run("catalog")
            self.assertFalse(any(action == "create-stack" for _, action, _ in probe.calls))
            with patch.object(runner, "collect") as collect:
                runner.run("post_upgrade_catalog")
                collect.assert_called_once_with()
        self.assertEqual(deleted, [prior["probe_created"]["stack_id"]])
        self.assertNotIn("already-deleted", deleted)
        self.assertEqual(sum(action == "create-stack" for _, action, _ in probe.calls), 1)
        self.assertFalse(any(action == "invoke" for _, action, _ in probe.calls))
        for stage in (
            "backup",
            "upgrade_prepare",
            "upgrade_create",
            "upgrade_inspect",
            "upgrade",
        ):
            runner.run(stage)
        self.assertEqual(self.record.value["inline_recovery"]["continuation"]["previous"], prior)


class ArtifactTests(unittest.TestCase):
    def setUp(self):
        self.repository = DEVELOPER["github_repository"]
        self.context = {
            "repository": self.repository,
            "run_id": "11",
            "attempt": "1",
            "source_sha": "a" * 40,
            "workflow_ref": self.repository + "/.github/workflows/aws-release.yml@refs/heads/main",
        }

    def test_producer_requires_finished_original_run_and_unchanged_app(self):
        run = {
            "id": 11,
            "status": "completed",
            "conclusion": "failure",
            "path": ".github/workflows/aws-release.yml",
            "head_branch": "main",
            "event": "workflow_run",
            "head_repository": {"full_name": self.repository},
            "head_sha": "a" * 40,
            "run_attempt": 1,
        }
        self.assertEqual(
            producer("11", DEVELOPER, "b" * 40, read=lambda _: run, compatible=lambda *_: True),
            self.context,
        )
        for change in (
            {"status": "in_progress"},
            {"run_attempt": 2},
            {"head_branch": "other"},
            {"conclusion": "success"},
        ):
            with self.subTest(change=change), self.assertRaises(RuntimeError):
                producer(
                    "11",
                    DEVELOPER,
                    "b" * 40,
                    read=lambda _, change=change: {**run, **change},
                    compatible=lambda *_: True,
                )
        with self.assertRaises(RuntimeError):
            producer("11", DEVELOPER, "b" * 40, read=lambda _: run, compatible=lambda *_: False)

    def test_continuation_sources_pin_old_artifact_without_claiming_current_app_equivalence(self):
        def read(path):
            run = int(path.rsplit("/", 1)[1])
            return {
                "id": run,
                "status": "completed",
                "conclusion": "failure",
                "path": ".github/workflows/aws-release.yml",
                "head_branch": "main",
                "event": "workflow_dispatch",
                "head_repository": {"full_name": self.repository},
                "head_sha": ("a" if run == 11 else "b") * 40,
                "run_attempt": 1,
            }

        with patch(
            "inline_recovery_artifacts.subprocess.run", return_value=SimpleNamespace(returncode=0)
        ) as git:
            original, previous = continuation_sources("11", "12", DEVELOPER, "c" * 40, read=read)
        self.assertEqual(original, self.context)
        self.assertEqual(previous["run_id"], "12")
        self.assertEqual(previous["source_sha"], "b" * 40)
        self.assertEqual(
            [call.args[0][-2:] for call in git.call_args_list],
            [["b" * 40, "c" * 40], ["a" * 40, "b" * 40]],
        )
        with patch(
            "inline_recovery_artifacts.subprocess.run", return_value=SimpleNamespace(returncode=1)
        ):
            with self.assertRaisesRegex(RuntimeError, "identity differs"):
                continuation_sources("11", "12", DEVELOPER, "c" * 40, read=read)
        with self.assertRaisesRegex(RuntimeError, "Distinct"):
            continuation_sources("11", "11", DEVELOPER, "c" * 40, read=read)

    def test_preparation_excludes_checkout_and_dependencies_even_on_interruption(self):
        from release_inline_stages import prepare_frontend

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            dest = root / "evidence/prepare/release-frontend"
            dest.parent.mkdir(parents=True)
            deps = root / "dependencies"
            deps.mkdir()
            (deps / "library").write_text("keep")

            def build(repo, folder, report, source):
                folder.mkdir()
                (folder / "node_modules").symlink_to(deps, target_is_directory=True)
                (folder / "test.js").write_text("test")
                site = folder / "dist-api-test"
                site.mkdir()
                (site / "index.html").write_text("app")
                if source == "failed":
                    raise RuntimeError("interrupted build")
                return site, {"index.html": "verified"}

            with patch("release_inline_stages.build", side_effect=build):
                with self.assertRaisesRegex(RuntimeError, "interrupted build"):
                    prepare_frontend(root, dest, {}, "failed")
                self.assertFalse(dest.exists())
                manifest = prepare_frontend(root, dest, {}, "success")
            self.assertEqual(manifest, {"index.html": "verified"})
            self.assertEqual((dest / "dist-api-test/index.html").read_text(), "app")
            self.assertEqual(list(dest.iterdir()), [dest / "dist-api-test"])
            self.assertEqual((deps / "library").read_text(), "keep")
            self.assertEqual(set(root.iterdir()), {deps, root / "evidence"})

    def test_only_matching_legacy_workspaces_get_a_bounded_transport_allowance(self):
        import inline_recovery_artifacts as artifacts

        def recover(second, extra=b"", *, expired=False, size=None):
            stream = io.BytesIO()
            with zipfile.ZipFile(stream, "w") as archive:
                for prefix, dependency in [
                    (artifacts.PREPARE_ROOT, b"a"),
                    (artifacts.ROLLOUT_ROOT, second),
                ]:
                    archive.writestr(prefix + "dist-api-test/index.html", b"original")
                    archive.writestr(prefix + "node_modules/lib", dependency * 3000)
                archive.writestr("unrelated", extra)
            body = stream.getvalue()
            row = {
                "id": 44,
                "expired": expired,
                "size_in_bytes": size or len(body),
                "name": "fitfinity-release-coordination-11-1",
                "digest": "sha256:" + hashlib.sha256(body).hexdigest(),
            }
            return artifacts.retained_archive(
                self.context,
                read=lambda _: {"total_count": 1, "artifacts": [row]},
                fetch_bytes=lambda _: body,
            )

        with patch.object(artifacts, "MAX_ARCHIVE", 4800), tempfile.TemporaryDirectory() as tmp:
            dest = Path(tmp) / "site"
            frontend(self.context, dest, retained=recover(b"a"))
            self.assertEqual(list(dest.iterdir()), [dest / "index.html"])
            self.assertEqual((dest / "index.html").read_bytes(), b"original")
            for second, extra in [(b"b", b""), (b"a", b"x" * 1300)]:
                with self.assertRaisesRegex(RuntimeError, "matching legacy"):
                    recover(second, extra)
            with self.assertRaisesRegex(RuntimeError, "digest differs"):
                recover(b"a", size=9000)
            for options in [{"expired": True}, {"size": 9601}]:
                with self.assertRaisesRegex(RuntimeError, "expired or oversized"):
                    recover(b"a", **options)

    def test_authenticated_archive_extracts_only_frontend_and_rejects_changed_digest(self):
        stream = io.BytesIO()
        with zipfile.ZipFile(stream, "w") as archive:
            archive.writestr(
                "rollout-artifacts/frontend/release-frontend/dist-api-test/index.html",
                "exact bytes",
            )
            archive.writestr(
                "rollout-artifacts/frontend/release-frontend/source.js", "not executed"
            )
        body = stream.getvalue()
        row = {
            "id": 44,
            "expired": False,
            "size_in_bytes": len(body),
            "name": "fitfinity-release-coordination-11-1",
            "digest": "sha256:" + hashlib.sha256(body).hexdigest(),
        }
        with tempfile.TemporaryDirectory() as temporary:
            folder = Path(temporary) / "site"
            frontend(
                self.context,
                folder,
                read=lambda _, row=row: {"total_count": 1, "artifacts": [row]},
                fetch_bytes=lambda _, body=body: body,
            )
            self.assertEqual([p.name for p in folder.iterdir()], ["index.html"])
            self.assertEqual((folder / "index.html").read_text(), "exact bytes")
            with self.assertRaisesRegex(RuntimeError, "digest differs"):
                frontend(
                    self.context,
                    Path(temporary) / "other",
                    read=lambda _, row=row: {"total_count": 1, "artifacts": [row]},
                    fetch_bytes=lambda _: body + b"changed",
                )

    def test_redirected_archive_cannot_write_outside_selected_frontend(self):
        for suffix in ("../outside", "nested/../../outside", "bad\\name"):
            stream = io.BytesIO()
            with zipfile.ZipFile(stream, "w") as archive:
                archive.writestr(
                    "rollout-artifacts/frontend/release-frontend/dist-api-test/" + suffix,
                    "untrusted",
                )
            body = stream.getvalue()
            row = {
                "id": 44,
                "expired": False,
                "size_in_bytes": len(body),
                "name": "fitfinity-release-coordination-11-1",
                "digest": "sha256:" + hashlib.sha256(body).hexdigest(),
            }
            with tempfile.TemporaryDirectory() as temporary:
                folder = Path(temporary) / "site"
                with self.assertRaisesRegex(RuntimeError, "Redirected"):
                    frontend(
                        self.context,
                        folder,
                        read=lambda _, row=row: {"total_count": 1, "artifacts": [row]},
                        fetch_bytes=lambda _, body=body: body,
                    )
                self.assertEqual(list(Path(temporary).iterdir()), [])

    def test_durable_upload_chain_is_verified_to_the_end(self):
        from deployment_journal import MissingJournalObject

        previous = None
        rows = []
        for index in range(3):
            row = {
                "schema_version": 1,
                "context": self.context,
                "sequence": index,
                "previous_sha256": previous,
                "receipt": {"state": str(index)},
            }
            body = json.dumps(row, sort_keys=True, separators=(",", ":")).encode()
            rows.append(body)
            previous = hashlib.sha256(body).hexdigest()

        def read(operation, values):
            self.assertEqual(operation, "get-object")
            position = int(values["Key"].rsplit("/", 1)[1][:-5])
            if position == len(rows):
                raise MissingJournalObject("absent")
            return rows[position]

        receipt, anchor = upload_receipt(DEVELOPER, self.context, read)
        self.assertEqual(receipt, {"state": "2"})
        self.assertEqual(anchor["sha256"], previous)
        broken = json.loads(rows[2])
        broken["previous_sha256"] = "0" * 64
        rows[2] = json.dumps(broken).encode()
        with self.assertRaisesRegex(RuntimeError, "chain differs"):
            upload_receipt(DEVELOPER, self.context, read)


if __name__ == "__main__":
    unittest.main()
