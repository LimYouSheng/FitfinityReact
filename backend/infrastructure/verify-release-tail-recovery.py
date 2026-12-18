"""Exercise interrupted resume/cleanup continuation with real durable stage validation."""

import json
import os
import tempfile
import unittest
from copy import deepcopy
from importlib import import_module
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from deployment_profile import DEVELOPER, fingerprint
from hosting_frontend import inventory, manifest_hash
from release_observation import digest
from release_record import STAGES, ReleaseRecord
from release_recovery import claim_key
from release_retirement import digest as record_digest
from release_tail_recovery import TailRecovery


class TailRecoveryTests(unittest.TestCase):
    def setUp(self):
        self.base = import_module("verify-release-completion").CompletionTests()
        self.base.setUp()
        self.record = self.base.record
        self.store = self.base.fixture
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name) / "release-evidence"
        self.artifacts = self.root / "rollout-artifacts"
        folder = self.artifacts / "frontend/release-frontend/dist-api-test"
        folder.mkdir(parents=True)
        for name in ("index.html", "sw.js", "manifest.webmanifest"):
            (folder / name).write_text("original frontend")
        self.context = {
            "repository": DEVELOPER["github_repository"],
            "run_id": "200",
            "attempt": "1",
            "source_sha": "b" * 40,
            "workflow_ref": DEVELOPER["github_repository"]
            + "/.github/workflows/aws-release.yml@refs/heads/main",
        }
        self.producer = {**self.context, "run_id": "100"}
        self.effects = []
        self.fail = None
        self.deleting = False
        self.saved = []
        value = deepcopy(self.record.value)
        value["verification"]["verification_run"] = 100
        self.base.verified["evidence"]["frontend_sha256"] = manifest_hash(inventory(folder))
        self.base.original.update(verified_rollout_sha256=digest(self.base.verified))
        for name, entry in value["stages"].items():
            evidence = entry["evidence"]
            evidence.update(run_id=100, dispatch_inputs={"operation_id": "e" * 32})
            documents = evidence.setdefault("documents", {})
            if name == "image":
                evidence["image_recovery"] = {
                    "context": self.producer,
                    "producer": {"source_sha": self.record.identity["source_sha"]},
                }
                documents["fitfinity-image-candidate.json"] = {
                    "revision": self.record.identity["source_sha"]
                }
            if name == "prepare":
                documents["schema-probe-review/review.json"] = {"template_sha256": "f" * 64}
            if name == "upgrade_prepare":
                documents["schema-upgrade-review/review.json"] = {
                    "template_sha256": "f" * 64,
                    "binding": {"operation_id": "e" * 32},
                }
            if name in {"probe_create", "upgrade_create"}:
                filename = (
                    "schema-probe-receipt.json"
                    if name == "probe_create"
                    else "schema-upgrade-receipt.json"
                )
                documents[filename] = {"stack_id": name + "-stack"}
            if name == "rollout":
                documents["rollout-receipt.json"] = self.base.verified
            entry["evidence_sha256"] = record_digest(evidence)
        value["generation"] += 1
        self.record.commit(value)
        self.store.write(
            claim_key(DEVELOPER),
            json.dumps({"identity": self.record.identity}).encode(),
            if_none_match="*",
        )
        self.stages = SimpleNamespace(
            root=self.root,
            artifacts=self.artifacts,
            journal=lambda _: SimpleNamespace(save=self.saved.append),
            recover_resume=self.resume,
            run=self.stage,
        )
        self.runner = self.make_runner()
        self.chain = patch(
            "release_tail_recovery.receipt_chain",
            return_value=(self.base.original, {"sha256": "f" * 64}),
        )
        self.chain.start()
        self.addCleanup(self.chain.stop)
        self.ready = patch("release_tail_recovery.worker_readiness", return_value=None)
        self.ready.start()
        self.addCleanup(self.ready.stop)

    def make_runner(self):
        return TailRecovery(
            self.record,
            DEVELOPER,
            {"target": "developer", "profile_sha256": fingerprint(DEVELOPER)},
            self.stages,
            self.context,
            self.producer,
            None,
            clock=lambda: 1000,
        )

    def resume(self, inputs, record, prior, approval):
        self.assertEqual(record["pending"]["operation_id"], "c" * 32)
        self.effects.append("verify-health")
        if self.fail == "health":
            raise RuntimeError("health unavailable")
        self.effects.append("finalize")
        return {"rollout-receipt.json": {**prior, "state": "maintenance_finalized"}}

    def stage(self, stage, inputs, record):
        self.assertTrue(stage.startswith("cleanup"))
        self.effects.append(inputs["mode"] + ":" + stage)
        if self.fail == stage:
            self.deleting = True
            raise TimeoutError("deletion response lost")
        state = "cleanup_submitted" if inputs["mode"] == "cleanup" else "cleanup_verified"
        source = self.record.identity["source_sha"]
        receipt = {
            "state": state,
            "stack_id": inputs["stack_id"],
            "stack_status": "DELETE_COMPLETE",
        }
        if "probe" in stage:
            receipt.update(
                source_sha=source,
                profile_sha256=fingerprint(DEVELOPER),
                operation_id=inputs["operation_id"],
            )
            name = "schema-probe-receipt.json"
        else:
            receipt["identity"] = dict(
                FitfinityOperation="e" * 32,
                FitfinitySource=source,
                FitfinityProfile=fingerprint(DEVELOPER),
                FitfinityTemplate="f" * 64,
            )
            name = "schema-upgrade-receipt.json"
        return {name: receipt}

    def test_available_resume_rejects_ambiguous_replaced_and_expired_intent(self):
        from release_tail_recovery import ready_resume

        review = {"resumption": {"operation_id": "a" * 32, "expires_at": 1500}}
        prior = {
            "identity": {"operation_id": "a" * 32},
            "milestone_phase": "resume-inspect",
            "change_set_status": "CREATE_COMPLETE",
            "execution_status": "AVAILABLE",
            "stack_status": "UPDATE_COMPLETE",
            "state": "observed",
            "change_set_arn": "original",
        }
        self.assertTrue(ready_resume(prior, review, 1000))
        self.assertFalse(ready_resume(prior, review, 1500))
        for key, value in (
            ("execution_requested", True),
            ("execution_requested", False),
            ("change_set_arn", ""),
            ("execution_status", "EXECUTE_COMPLETE"),
            ("stack_status", "UPDATE_IN_PROGRESS"),
            ("identity", {"operation_id": "b" * 32}),
            ("milestone_phase", "resume-execute"),
        ):
            self.assertFalse(ready_resume({**prior, key: value}, review, 1000))

    def expired_intent(self):
        prior = self.base.original
        del prior["execution_requested"]
        prior.update(
            state="observed",
            milestone_phase="resume-inspect",
            change_set_status="CREATE_COMPLETE",
            execution_status="AVAILABLE",
            stack_status="UPDATE_COMPLETE",
            change_set_arn="retained",
        )
        value = deepcopy(self.record.value)
        value["inline_recovery"] = {
            "probe_created": {"stack_id": "latest-observer"},
            "probe_operation": "a" * 32,
            "probe_review": {"bindings": {"expires_at": 900}, "template_sha256": "d" * 64},
        }
        import hashlib

        def observation(second):
            return {
                "state": "observed",
                **self.record.identity,
                "receipt": {
                    "source_sha": self.record.identity["source_sha"],
                    "sql_sha256": hashlib.sha256(
                        Path(__file__).with_name("read-schema.sql").read_bytes()
                    ).hexdigest(),
                    "catalog": {
                        "observed_at": f"1970-01-01T00:16:{second}+00:00",
                        "database": "test",
                    },
                },
            }

        row = value["stages"]["post_upgrade_catalog"]
        row["evidence"]["documents"]["schema-probe-receipt.json"] = observation("00")
        row["evidence_sha256"] = record_digest(row["evidence"])
        value["generation"] += 1
        self.record.commit(value)
        self.runner.run("image")
        self.runner.retain(pause_verified=True)
        return observation("40")

    def test_expired_recovery_rechecks_latest_observer_and_uses_it_for_cleanup(self):
        current = self.expired_intent()
        original = deepcopy(self.record.value["pending"])

        def replace(*, target):
            self.assertEqual(target["stack_id"], "latest-observer")
            self.runner.retain(
                probe_operation="f" * 32,
                probe_review={"template_sha256": "b" * 64},
                probe_created={"stack_id": "new-observer"},
            )

        with (
            patch("release_tail_recovery.approval_deadline", return_value=4600),
            patch.object(self.runner, "replace_probe", side_effect=replace),
        ):
            self.runner.run("probe_create")
            with (
                patch("inline_recovery_runner.worker_readiness", return_value=None),
                patch.object(
                    self.stages, "run", return_value={"schema-probe-receipt.json": current}
                ) as collect,
            ):
                self.runner.run("catalog")
            self.assertEqual(collect.call_args.args[1]["stack_id"], "new-observer")
        self.assertEqual(original, self.record.value["pending"])
        self.assertEqual(
            self.record.value["inline_recovery"]["probe_created"]["stack_id"], "latest-observer"
        )
        self.runner.run("resume")
        self.assertEqual(
            self.stages.confirmation,
            {
                "run": "200",
                "observed_at": "1970-01-01T00:16:40+00:00",
                "evidence_sha256": digest(self.base.verified["evidence"]),
            },
        )
        for stage in ["cleanup_upgrade", "cleanup_upgrade_check"]:
            self.runner.run(stage)
        with patch.object(self.stages, "run", wraps=self.stage) as cleanup:
            self.runner.run("cleanup_probe")
            self.assertEqual(cleanup.call_args.args[1]["stack_id"], "new-observer")

    def test_changed_catalog_or_missing_new_evidence_blocks_execution(self):
        current = self.expired_intent()
        current["receipt"]["catalog"]["database"] = "different"
        with (
            patch("release_tail_recovery.approval_deadline", return_value=4600),
            patch("inline_recovery_runner.worker_readiness", return_value=None),
            patch.object(self.stages, "run", return_value={"schema-probe-receipt.json": current}),
            self.assertRaisesRegex(RuntimeError, "Catalog contents changed"),
        ):
            self.runner.run("catalog")
        with self.assertRaisesRegex(RuntimeError, "Recovery catalog missing"):
            self.runner.run("resume")
        self.assertFalse(self.effects)

    def test_unresolved_observer_replacement_cannot_be_replayed(self):
        self.expired_intent()
        self.runner.retain(probe_review={"template_sha256": "a" * 64})
        with (
            patch("release_tail_recovery.approval_deadline", return_value=4600),
            self.assertRaisesRegex(RuntimeError, "replacement unresolved"),
        ):
            self.runner.run("probe_create")
        self.assertFalse(self.effects)

    def test_recovery_producer_is_bound_to_claimed_application_and_new_probe(self):
        from inline_recovery_runner import observer_record
        from release_tail_recovery import owns_rollout

        value = deepcopy(self.record.value)
        value["inline_recovery"] = {
            "run_id": 100,
            "code_source": self.producer["source_sha"],
            "producer": {"context": {"source_sha": self.record.identity["source_sha"]}},
            "probe_created": {"stack_id": "replacement"},
            "probe_operation": "b" * 32,
            "probe_review": {"template_sha256": "a" * 64},
        }
        self.assertTrue(owns_rollout(value, self.producer))
        self.assertFalse(owns_rollout(value, {**self.producer, "run_id": "123"}))
        self.assertFalse(owns_rollout(value, {**self.producer, "source_sha": "0" * 40}))
        current = observer_record(value)
        probe = current["stages"]["probe_create"]["evidence"]
        self.assertEqual(probe["dispatch_inputs"]["operation_id"], "b" * 32)
        self.assertEqual(probe["documents"]["schema-probe-receipt.json"]["stack_id"], "replacement")
        self.assertNotEqual(probe, value["stages"]["probe_create"]["evidence"])

    def test_real_coordinator_entry_selects_tail_recovery_without_upload_recovery(self):
        from release_inline import main

        metadata = Path(self.temp.name) / "inline-recovery-producer.json"
        metadata.write_text(
            json.dumps({"context": self.producer, "continuation": None, "image": None})
        )
        config = {"target": "developer", "profile_sha256": fingerprint(DEVELOPER)}
        env = {
            "RUNNER_TEMP": self.temp.name,
            "FITFINITY_RECOVERY_RUN": "100",
            "FITFINITY_CONTINUATION_RUN": "",
            "GITHUB_EVENT_NAME": "workflow_dispatch",
            "GITHUB_RUN_ATTEMPT": "1",
            "GITHUB_SHA": self.context["source_sha"],
            "GITHUB_RUN_ID": "200",
            "GITHUB_WORKFLOW_REF": self.context["workflow_ref"],
            "GITHUB_STEP_SUMMARY": str(Path(self.temp.name) / "summary.md"),
        }
        with (
            patch.dict(os.environ, env),
            patch("sys.argv", ["release_inline.py", "--stage", "image"]),
            patch("release_inline.configuration", return_value=(DEVELOPER, config)),
            patch("release_inline.release_store", return_value=(self.store.read, self.store.write)),
            patch("release_inline.Credentials") as credentials,
            patch("release_inline.Stages", return_value=self.stages),
            patch("release_inline.discover"),
            patch("release_verification.verify"),
            patch("inline_recovery_runner.Recovery") as upload_recovery,
        ):
            credentials.return_value.use.return_value.__enter__.return_value = None
            upload_recovery.return_value.run.return_value = {
                "state": "stage_complete",
                "stage": "image",
            }
            main()
            upload_recovery.assert_not_called()
        self.assertEqual(self.record.refresh()["tail_recovery"]["context"], self.context)
        self.assertFalse(self.effects)
        self.assertEqual(
            json.loads((self.root / "step-handoff.json").read_text())["next_stage"], "observation"
        )

    def test_complete_tail_and_second_process_never_redeploy_or_repeat_effects(self):
        before = deepcopy(self.record.value["stages"])
        for stage in STAGES:
            result = self.runner.run(stage)
        self.assertEqual(result["state"], "release_complete")
        self.assertIsNone(self.record.value["pending"])
        self.assertEqual({k: self.record.value["stages"][k] for k in before}, before)
        effects = list(self.effects)
        self.record = ReleaseRecord(
            DEVELOPER, self.record.identity["source_sha"], self.store.read, self.store.write
        )
        runner = self.make_runner()
        for stage in STAGES:
            self.assertTrue(runner.run(stage)["already_complete"])
        self.assertEqual(self.effects, effects)
        self.assertEqual(effects.count("finalize"), 1)
        self.assertFalse(any(x in effects for x in ("image", "backup", "upgrade", "rollout")))

    def test_schema_current_path_skips_upgrade_cleanup_without_changing_prior_evidence(self):
        value = deepcopy(self.record.value)
        for name in ("upgrade_prepare", "upgrade_create", "upgrade_inspect", "upgrade"):
            value["stages"][name]["outcome"] = "not_required"
        value["generation"] += 1
        self.record.commit(value)
        for stage in STAGES:
            self.runner.run(stage)
        self.assertEqual(self.record.value["stages"]["cleanup_upgrade"]["outcome"], "not_required")
        self.assertFalse(any("upgrade" in effect for effect in self.effects))
        self.assertIsNone(self.record.value["pending"])

    def test_unhealthy_release_retains_pending_and_does_not_cleanup(self):
        self.runner.run("image")
        self.fail = "health"
        with self.assertRaisesRegex(RuntimeError, "health unavailable"):
            self.runner.run("resume")
        self.assertEqual(self.record.value["pending"]["stage"], "resume")
        self.assertEqual(self.effects, ["verify-health"])

    def test_lost_delete_reply_is_observed_by_next_run_without_repeating_delete(self):
        self.runner.run("image")
        self.runner.run("resume")
        self.fail = "cleanup_upgrade"
        with self.assertRaises(TimeoutError):
            self.runner.run("cleanup_upgrade")
        self.fail = None
        self.producer = dict(self.context)
        self.context = {**self.context, "run_id": "201"}
        self.runner = self.make_runner()
        self.runner.run("image")
        for stage in STAGES[13:]:
            self.runner.run(stage)
        self.assertEqual(self.effects.count("cleanup:cleanup_upgrade"), 1)
        self.assertEqual(self.effects.count("cleanup-check:cleanup_upgrade"), 1)
        self.assertIsNone(self.record.value["pending"])
        recovered = self.record.value["stages"]["cleanup_upgrade"]["evidence"]["documents"][
            "schema-upgrade-receipt.json"
        ]
        self.assertEqual(recovered["state"], "cleanup_observed")
        self.assertTrue(recovered["recovered_by_observation"])

    def test_substituted_frontend_refuses_recovery_before_effects(self):
        (self.artifacts / "frontend/release-frontend/dist-api-test/index.html").write_text(
            "foreign"
        )
        with self.assertRaisesRegex(RuntimeError, "frontend differs"):
            self.runner.run("image")
        self.assertFalse(self.effects)
        self.assertNotIn("tail_recovery", self.record.refresh())
