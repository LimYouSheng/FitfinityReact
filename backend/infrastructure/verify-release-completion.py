"""Exercise post-resume recovery, ownership rejection and uncertain-write readback."""

import hashlib
import json
import tempfile
import unittest
from copy import deepcopy
from importlib import import_module
from pathlib import Path
from unittest.mock import Mock, patch

from completion_observation import observe, receipt
from deployment_journal import MissingJournalObject
from deployment_profile import DEVELOPER, identities
from release_completion import apply, bindings, prepare
from release_observation import digest as receipt_digest
from release_record import STAGES, next_stage
from release_retirement import digest


def without_upgrade(record):
    """Model the actual coordinator skip receipts, not synthetic successful upgrades."""
    catalog = record["stages"]["catalog"]
    catalog["evidence"] = {
        "documents": {
            "schema-probe-receipt.json": {"receipt": {"catalog": {"alembic_revisions": ["0058"]}}}
        }
    }
    catalog["evidence_sha256"] = digest(catalog["evidence"])
    proof = {
        "reason": "schema_already_current",
        "revision": "0058",
        "catalog_evidence_sha256": catalog["evidence_sha256"],
    }
    for name in STAGES[6:10]:
        record["stages"][name] = {
            "outcome": "not_required",
            "operation_id": None,
            "evidence": deepcopy(proof),
            "evidence_sha256": digest(proof),
        }


class CompletionTests(unittest.TestCase):
    def setUp(self):
        self.fixture = import_module("verify-release-record").RecordTests()
        self.fixture.setUp()
        self.record = self.fixture.record
        self.target = identities(DEVELOPER)
        owner = self.record.identity
        self.review = {
            "source_sha": owner["source_sha"],
            "profile_sha256": owner["profile_sha256"],
            "maintenance_marker": "original-marker",
            "stack_arn": "owned-stack",
            "resumption": {"operation_id": "b" * 32, "expires_at": 900},
        }
        self.verified = {"state": "template_verified", "evidence": {**owner}}
        self.original = {
            "state": "template_verified",
            "milestone_phase": "resume-health",
            "execution_requested": True,
            "review_sha256": receipt_digest(self.review),
            "verified_rollout_sha256": receipt_digest(self.verified),
            "evidence": self.verified["evidence"],
            "identity": {**owner, "operation_id": "b" * 32, "review_sha256": "d" * 64},
            "health": {
                "state": "health_verified",
                "review_sha256": "d" * 64,
                "evidence_sha256": receipt_digest(self.verified["evidence"]),
            },
        }
        seed = self.fixture.seed
        for stage in STAGES[:12]:
            evidence = (
                {"documents": {"rollout-receipt.json": self.verified}} if stage == "rollout" else {}
            )
            seed["stages"][stage] = {
                "outcome": "complete",
                "evidence": evidence,
                "evidence_sha256": digest(evidence),
            }
        seed["pending"] = {
            "stage": "resume",
            "state": "dispatch_intent",
            "operation_id": "c" * 32,
            "inputs": {
                "workflow": "aws-release.yml",
                "inputs": {"review_json": json.dumps(self.review)},
            },
        }
        self.record.commit(seed)
        self.record.refresh()
        self.observation = {
            "maintenance_tags": {
                k: "original-marker" for k in ("FitfinityMaintenance", "FitfinitySnapshot")
            },
            "function_arn": "runtime",
            "workers": ["deleted-probe", "deleted-upgrade"],
            "caller": "operator",
            "health": {"observed_at": 1000},
        }
        self.plan = prepare(
            self.record.value,
            DEVELOPER,
            self.original,
            {},
            deepcopy(self.observation),
            "claim-etag",
            self.record.etag,
            1000,
        )
        self.effects = []

    def claim(self):
        return {"schema_version": 1, "identity": self.record.identity}, "claim-etag"

    def aws(self, service, operation, values):
        self.assertEqual((service, operation), ("lambda", "untag_resource"))
        self.assertEqual(
            values,
            {"Resource": "runtime", "TagKeys": ["FitfinityMaintenance", "FitfinitySnapshot"]},
        )
        self.assertTrue(any(key.endswith("intent.json") for key in self.fixture.objects))
        self.effects.append(operation)
        self.observation["maintenance_tags"] = {}

    def run_apply(self, **kwargs):
        return apply(
            self.record,
            self.plan,
            digest(self.plan),
            kwargs.get("claim", self.claim),
            lambda: deepcopy(self.observation),
            kwargs.get("aws", self.aws),
            kwargs.get("now", lambda: 1001),
        )

    def test_original_inline_driver_rejects_this_boundary_but_recovery_completes(self):
        from release_inline import drive

        with (
            patch("release_inline.load_or_start"),
            self.assertRaisesRegex(RuntimeError, "requires recovery"),
        ):
            drive(self.record, DEVELOPER, {}, None, None, None, run_id=123)
        previous = deepcopy(self.record.value)
        self.assertEqual(self.run_apply()["state"], "release_complete")
        self.assertEqual(
            next_stage(self.record.value, self.record.identity), {"action": "complete"}
        )
        self.assertEqual(self.effects, ["untag_resource"])
        for stage in STAGES[:12]:
            self.assertEqual(self.record.value["stages"][stage], previous["stages"][stage])
        proof = self.record.value["stages"]["resume"]["evidence"]["recovery"]
        self.assertEqual(proof["original_pending"], previous["pending"])
        self.assertTrue(self.run_apply()["already_complete"])
        self.assertEqual(len(self.effects), 1)

    def test_schema_current_rejects_partial_unbound_or_unrelated_skips(self):
        for problem in ("partial", "catalog", "revision", "operation", "rollout"):
            with self.subTest(problem=problem):
                record = deepcopy(self.record.value)
                without_upgrade(record)
                if problem == "partial":
                    record["stages"]["upgrade_create"]["outcome"] = "complete"
                if problem == "catalog":
                    record["stages"]["catalog"]["evidence"] = {}
                if problem == "revision":
                    record["stages"]["upgrade"]["evidence"]["revision"] = "foreign"
                if problem == "operation":
                    record["stages"]["upgrade"]["operation_id"] = "a" * 32
                if problem == "rollout":
                    record["stages"]["rollout"]["outcome"] = "not_required"
                for stage in record["stages"].values():
                    stage["evidence_sha256"] = digest(stage["evidence"])
                with self.assertRaises(RuntimeError):
                    bindings(record, DEVELOPER, self.original)

    def test_cli_prepare_then_apply_uses_saved_review_and_original_receipt(self):
        from completion_operator import main
        from release_recovery import claim_key

        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            profile = root / "profile.json"
            review = root / "review.json"
            profile.write_text(json.dumps(DEVELOPER))

            def read(key):
                return self.claim() if key == claim_key(DEVELOPER) else self.fixture.read(key)

            common = ["completion_operator.py", "--profile", str(profile), "--review", str(review)]
            with (
                patch("completion_operator.release_store", return_value=(read, self.fixture.write)),
                patch("completion_operator.provider", return_value=self.aws),
                patch("completion_operator.receipt", return_value=self.original),
                patch(
                    "completion_operator.observe", side_effect=lambda *_: deepcopy(self.observation)
                ),
                patch("completion_operator.time.time", return_value=1000),
                patch("builtins.print"),
            ):
                with patch(
                    "sys.argv",
                    common
                    + [
                        "--mode",
                        "prepare",
                        "--run-id",
                        "123",
                        "--sequence",
                        "136",
                        "--journal-sha256",
                        "e" * 64,
                    ],
                ):
                    main()
                self.assertEqual(self.effects, [])
                plan = json.loads(review.read_text())
                with patch("sys.argv", common + ["--mode", "apply", "--sha256", digest(plan)]):
                    main()
                self.record.refresh()
                self.assertEqual(
                    next_stage(self.record.value, self.record.identity), {"action": "complete"}
                )
                self.assertEqual(self.effects, ["untag_resource"])

    def test_provider_identifies_timeout_and_denial_without_private_messages(self):
        from botocore.exceptions import ClientError, ReadTimeoutError
        from completion_operator import provider

        with patch("boto3.Session") as session:
            operation = session.return_value.client.return_value.get_caller_identity
            call = provider(DEVELOPER)
            operation.side_effect = ClientError(
                {"Error": {"Code": "AccessDenied", "Message": "private-value"}}, "GetCallerIdentity"
            )
            with self.assertRaisesRegex(
                RuntimeError, "sts/get_caller_identity failed; code=AccessDenied"
            ) as caught:
                call("sts", "get_caller_identity", {})
            self.assertNotIn("private-value", str(caught.exception))
            operation.side_effect = ReadTimeoutError(endpoint_url="https://private-value")
            with self.assertRaisesRegex(
                RuntimeError, "sts/get_caller_identity timed out"
            ) as caught:
                call("sts", "get_caller_identity", {})
            self.assertNotIn("private-value", str(caught.exception))
            with self.assertRaisesRegex(RuntimeError, "Unreviewed provider operation"):
                call("cloudformation", "delete_stack", {})

    def test_changed_claim_rejects_before_any_mutation(self):
        with self.assertRaisesRegex(RuntimeError, "claim changed"):
            self.run_apply(claim=lambda: ({"identity": self.record.identity}, "new-etag"))
        self.assertEqual(self.effects, [])

    def test_changed_record_rejects_before_any_mutation(self):
        self.plan["record_sha256"] = "f" * 64
        with self.assertRaisesRegex(RuntimeError, "release changed"):
            self.run_apply()
        self.assertEqual(self.effects, [])

    def test_expired_approval_rejects_before_any_mutation(self):
        with self.assertRaisesRegex(RuntimeError, "expired"):
            self.run_apply(now=lambda: 1601)
        self.assertEqual(self.effects, [])

    def test_foreign_tag_rejects_before_any_mutation(self):
        self.observation["maintenance_tags"]["FitfinityMaintenance"] = "foreign"
        with self.assertRaisesRegex(RuntimeError, "Tags changed"):
            self.run_apply()
        self.assertEqual(self.effects, [])

    def test_lost_tag_removal_acknowledgement_is_recovered_without_repeating_mutation(self):
        def uncertain(*args):
            self.aws(*args)
            raise RuntimeError("timeout")

        with self.assertRaisesRegex(RuntimeError, "timeout"):
            self.run_apply(aws=uncertain)
        self.assertIsNotNone(self.record.value["pending"])
        self.assertEqual(self.run_apply()["state"], "release_complete")
        self.assertEqual(len(self.effects), 1)

    def test_saved_intent_with_tags_remaining_never_replays_removal(self):
        with self.assertRaisesRegex(RuntimeError, "timeout"):
            self.run_apply(aws=lambda *_: (_ for _ in ()).throw(RuntimeError("timeout")))
        with self.assertRaisesRegex(RuntimeError, "will not be repeated"):
            self.run_apply()
        self.assertEqual(self.effects, [])

    def test_foreign_resume_receipt_and_earlier_phase_rejected(self):
        for field, value in (
            ("milestone_phase", "resume-execute"),
            ("verified_rollout_sha256", "bad"),
            ("finalization_requested", True),
        ):
            candidate = {**self.original, field: value}
            with self.subTest(field=field), self.assertRaises(RuntimeError):
                bindings(self.record.value, DEVELOPER, candidate)

    def test_intent_persistence_failure_prevents_tag_mutation(self):
        original_write = self.record.write

        def fail(key, *args, **kwargs):
            if key.endswith("intent.json"):
                raise RuntimeError("denied")
            return original_write(key, *args, **kwargs)

        self.record.write = fail
        with self.assertRaisesRegex(RuntimeError, "denied"):
            self.run_apply()
        self.assertEqual(self.effects, [])

    def test_lost_record_acknowledgement_reads_back_completion(self):
        original_write = self.record.write

        def lose(key, *args, **kwargs):
            result = original_write(key, *args, **kwargs)
            if key.endswith("current.json"):
                raise RuntimeError("lost record ack")
            return result

        self.record.write = lose
        with self.assertRaisesRegex(RuntimeError, "lost record ack"):
            self.run_apply()
        self.assertTrue(self.run_apply()["already_complete"])
        self.assertEqual(len(self.effects), 1)


class AnchorTests(unittest.TestCase):
    def setUp(self):
        repository = DEVELOPER["github_repository"]
        self.run = {
            "id": 123,
            "run_attempt": 1,
            "status": "completed",
            "conclusion": "failure",
            "path": ".github/workflows/aws-release.yml",
            "head_branch": "main",
            "event": "workflow_dispatch",
            "repository": {"full_name": repository},
            "head_sha": "a" * 40,
        }
        self.body = json.dumps(
            {
                "schema_version": 1,
                "sequence": 136,
                "context": {
                    "repository": repository,
                    "run_id": "123",
                    "attempt": "1",
                    "source_sha": "a" * 40,
                    "workflow_ref": repository
                    + "/.github/workflows/aws-release.yml@refs/heads/main",
                },
                "receipt": {"original": True, "identity": {"source_sha": "a" * 40}},
            }
        ).encode()
        self.anchor = {
            "run_id": 123,
            "sequence": 136,
            "sha256": hashlib.sha256(self.body).hexdigest(),
        }

    def read(self, key):
        if key.endswith("00000136.json"):
            return self.body
        raise MissingJournalObject("absent")

    def test_reviewed_failed_run_receipt_is_read_without_success_fabrication(self):
        self.assertEqual(
            receipt(DEVELOPER, self.anchor, lambda _: self.run, self.read),
            {"original": True, "identity": {"source_sha": "a" * 40}},
        )

    def test_image_recovery_operator_source_requires_durable_proof(self):
        base = CompletionTests()
        base.setUp()
        record = base.record.value
        event = json.loads(self.body)
        application = record["identity"]["source_sha"]
        self.run["head_sha"] = "b" * 40
        event["context"]["source_sha"] = self.run["head_sha"]
        event["receipt"]["identity"]["source_sha"] = application
        self.body = json.dumps(event).encode()
        self.anchor["sha256"] = hashlib.sha256(self.body).hexdigest()
        proof = {
            "context": deepcopy(event["context"]),
            "producer": {"source_sha": application},
        }
        evidence = {"run_id": 123, "attempt": 1, "source_sha": application, "image_recovery": proof}
        record["stages"]["image"].update(evidence=evidence, evidence_sha256=digest(evidence))
        self.assertEqual(
            receipt(DEVELOPER, self.anchor, lambda _: self.run, self.read, record=record),
            event["receipt"],
        )
        proof["context"]["run_id"] = "999"
        record["stages"]["image"]["evidence_sha256"] = digest(evidence)
        with self.assertRaisesRegex(RuntimeError, "recovery producer"):
            receipt(DEVELOPER, self.anchor, lambda _: self.run, self.read, record=record)

    def test_failed_stage_continuation_is_authenticated_after_completed_handoff(self):
        checkpoint = json.loads(self.body)
        checkpoint["receipt"]["milestone_phase"] = "rollout-verify"
        body = json.dumps(checkpoint).encode()
        anchor = {**self.anchor, "sha256": hashlib.sha256(body).hexdigest()}
        tail = {
            **checkpoint,
            "sequence": 137,
            "previous_sha256": anchor["sha256"],
            "receipt": {"identity": {"source_sha": "a" * 40}, "milestone_phase": "resume-health"},
        }
        rows = {"00000136.json": body, "00000137.json": json.dumps(tail).encode()}

        def read(key):
            if key.rsplit("/", 1)[-1] not in rows:
                raise MissingJournalObject("absent")
            return rows[key.rsplit("/", 1)[-1]]

        self.assertEqual(
            receipt(DEVELOPER, anchor, lambda _: self.run, read)["milestone_phase"],
            "resume-health",
        )
        for field, value in (("previous_sha256", "f" * 64), ("sequence", 138), ("context", {})):
            with self.subTest(field=field):
                rows["00000137.json"] = json.dumps({**tail, field: value}).encode()
                with self.assertRaisesRegex(RuntimeError, "hash chain differs"):
                    receipt(DEVELOPER, anchor, lambda _: self.run, read)

    def test_real_stage_journal_initialization_and_resume_are_read_together(self):
        from deployment_journal import RemoteJournal
        from operation_journal import Journal

        checkpoint = json.loads(self.body)
        rows = {"00000136.json": self.body}

        def write(operation, values, body):
            self.assertEqual(operation, "put-object")
            rows[values["Key"].rsplit("/", 1)[-1]] = body

        remote = RemoteJournal(DEVELOPER, checkpoint["context"], "rollout-receipt.json", call=write)
        remote.sequence, remote.previous = 137, self.anchor["sha256"]
        with tempfile.TemporaryDirectory() as directory:
            journal = Journal(Path(directory) / "rollout-receipt.json", remote=remote)
            journal.save({"identity": {"source_sha": "a" * 40}, "milestone_phase": "resume-health"})

        def read(key):
            name = key.rsplit("/", 1)[-1]
            if name not in rows:
                raise MissingJournalObject("absent")
            return rows[name]

        self.assertEqual(
            json.loads(rows["00000137.json"])["receipt"],
            {"state": "not_started", "deployment_decision": "HOLD"},
        )
        self.assertEqual(
            receipt(DEVELOPER, self.anchor, lambda _: self.run, read)["milestone_phase"],
            "resume-health",
        )
        del rows["00000138.json"]
        unfinished = receipt(DEVELOPER, self.anchor, lambda _: self.run, read)
        base = CompletionTests()
        base.setUp()
        with self.assertRaisesRegex(RuntimeError, "Original successful resume-health"):
            bindings(base.record.value, DEVELOPER, unfinished)
        event = json.loads(rows["00000137.json"])
        event["receipt"]["state"] = "unrecognized"
        rows["00000137.json"] = json.dumps(event).encode()
        with self.assertRaisesRegex(RuntimeError, "hash chain differs"):
            receipt(DEVELOPER, self.anchor, lambda _: self.run, read)

    def test_changed_digest_later_event_and_denied_read_are_rejected(self):
        for problem in ("digest", "later", "denied", "producer"):
            with self.subTest(problem=problem):
                anchor, run = deepcopy(self.anchor), deepcopy(self.run)
                reader = self.read
                if problem == "digest":
                    anchor["sha256"] = "f" * 64
                if problem == "producer":
                    run["head_branch"] = "feature"
                if problem == "later":
                    reader = Mock(return_value=self.body)
                if problem == "denied":
                    reader = Mock(side_effect=RuntimeError("AccessDenied"))
                with self.assertRaises(RuntimeError):
                    receipt(DEVELOPER, anchor, lambda _, run=run: run, reader)


class ObservationTests(unittest.TestCase):
    def setUp(self):
        self.base = CompletionTests()
        self.base.setUp()
        self.health = import_module("verify-release-health").HealthTests()
        self.health.setUp()
        self.addCleanup(self.health.doCleanups)
        self.target = self.base.target
        self.tags = deepcopy(self.base.observation["maintenance_tags"])
        self.worker_rows = {}
        record = self.base.record.value
        owner = record["identity"]
        for stage, filename, name in (
            ("probe_create", "schema-probe-receipt.json", "probe_name"),
            ("upgrade_create", "schema-upgrade-receipt.json", "upgrade_name"),
        ):
            arn = (
                f"arn:aws:cloudformation:{self.target['region']}:{self.target['account']}:stack/"
                + self.target[name]
                + "/worker-id"
            )
            tags = dict(
                FitfinityOperation="e" * 32,
                FitfinitySource=owner["source_sha"],
                FitfinityProfile=owner["profile_sha256"],
                FitfinityTemplate="f" * 64,
            )
            prior = {"stack_id": arn, "identity": tags, "operation_id": "e" * 32}
            evidence = {"documents": {filename: prior}}
            record["stages"][stage].update(evidence=evidence, evidence_sha256=digest(evidence))
            self.worker_rows[arn] = {
                "StackId": arn,
                "StackName": self.target[name],
                "StackStatus": "DELETE_COMPLETE",
                "Tags": [{"Key": k, "Value": v} for k, v in tags.items()],
            }
        evidence = {"documents": {"schema-probe-review/review.json": {"template_sha256": "f" * 64}}}
        record["stages"]["prepare"].update(evidence=evidence, evidence_sha256=digest(evidence))
        self.base.verified["evidence"].update(self.health.evidence)
        evidence = {"documents": {"rollout-receipt.json": self.base.verified}}
        record["stages"]["rollout"].update(evidence=evidence, evidence_sha256=digest(evidence))
        self.base.original.update(
            verified_rollout_sha256=receipt_digest(self.base.verified),
            candidate_template_sha256=receipt_digest(self.health.template),
        )
        self.base.original["health"].update(
            evidence_sha256=receipt_digest(self.base.verified["evidence"]),
            frontend_sha256=hashlib.sha256(b"reviewed frontend").hexdigest(),
            function_version="7",
            domain="d123.cloudfront.net",
        )
        self.calls = []

    def aws(self, service, operation, values):
        self.calls.append((service, operation))
        if operation == "get_caller_identity":
            return {"Account": self.target["account"], "Arn": "operator"}
        if operation == "list_stacks":
            return {"StackSummaries": list(self.worker_rows.values())}
        if operation == "describe_stacks" and values["StackName"] in self.worker_rows:
            return {"Stacks": [self.worker_rows[values["StackName"]]]}
        if operation == "get_function" and "Qualifier" not in values:
            arn = (
                f"arn:aws:lambda:{self.target['region']}:{self.target['account']}:function:"
                + self.target["runtime_function"]
            )
            return {"Configuration": {"FunctionArn": arn}, "Tags": self.tags}
        return self.health.call(service, operation.replace("_", "-"), values)

    def observed(self):
        return observe(
            self.base.record.value,
            DEVELOPER,
            self.base.original,
            lambda _: {"workflow_runs": [], "total_count": 0},
            self.aws,
            read=self.health.read,
        )

    def test_failed_health_uses_original_manifest_and_preserves_failed_receipt(self):
        del self.base.original["health"]
        record = self.base.record.value
        documents = record["stages"]["prepare"]["evidence"]["documents"]
        documents["release-readiness.json"] = {
            "frontend_manifest": import_module("hosting_frontend").inventory(self.health.folder)
        }
        record["stages"]["prepare"]["evidence_sha256"] = digest(
            record["stages"]["prepare"]["evidence"]
        )
        original = deepcopy(self.base.original)
        self.assertEqual(self.observed()["health"]["state"], "health_verified")
        self.assertEqual(self.base.original, original)
        record = deepcopy(record)
        self.base.record.refresh()
        record["generation"] += 1
        self.base.record.commit(record)
        with patch("release_health.time.time", return_value=1000):
            observed = self.observed()
            self.base.plan = prepare(
                self.base.record.value,
                DEVELOPER,
                original,
                {},
                observed,
                "claim-etag",
                self.base.record.etag,
                1000,
            )
            effects = []

            def remove(service, operation, values):
                self.assertEqual((service, operation), ("lambda", "untag_resource"))
                effects.append(operation)
                self.tags.clear()

            result = apply(
                self.base.record,
                self.base.plan,
                digest(self.base.plan),
                self.base.claim,
                self.observed,
                remove,
                lambda: 1001,
            )
            self.assertEqual(result["state"], "release_complete")
            # A fresh record instance and no available provider proves no replay on re-entry.
            self.base.record = import_module("release_record").ReleaseRecord(
                DEVELOPER,
                self.base.record.identity["source_sha"],
                self.base.record.read,
                self.base.record.write,
            )
            result = apply(
                self.base.record,
                self.base.plan,
                digest(self.base.plan),
                self.base.claim,
                Mock(side_effect=AssertionError("must not observe again")),
                Mock(side_effect=AssertionError("must not mutate again")),
                lambda: 2000,
            )
            self.assertTrue(result["already_complete"])
            self.assertEqual(effects, ["untag_resource"])
        self.base.record.value = record
        documents = record["stages"]["prepare"]["evidence"]["documents"]
        documents["release-readiness.json"]["frontend_manifest"]["index.html"]["sha256"] = "0" * 64
        record["stages"]["prepare"]["evidence_sha256"] = digest(
            record["stages"]["prepare"]["evidence"]
        )
        with self.assertRaisesRegex(RuntimeError, "manifest"):
            self.observed()

    def test_schema_current_missing_health_completes_without_invented_upgrade_worker(self):
        record = self.base.record.value
        without_upgrade(record)
        upgrade = next(
            arn
            for arn, row in self.worker_rows.items()
            if row["StackName"] == self.target["upgrade_name"]
        )
        del self.worker_rows[upgrade]
        previous = deepcopy(record["stages"])
        # Exercise observation, manifest verification, prepare/apply and process re-entry.
        self.test_failed_health_uses_original_manifest_and_preserves_failed_receipt()
        self.base.record.refresh()
        for name in STAGES[6:10]:
            self.assertEqual(self.base.record.value["stages"][name], previous[name])
        for name in ("cleanup_upgrade", "cleanup_upgrade_check"):
            stage = self.base.record.value["stages"][name]
            self.assertEqual(stage["outcome"], "not_required")
            self.assertIsNone(stage["operation_id"])
            self.assertEqual(stage["evidence"]["observed_outcome"], "not_required")
        workers = self.base.plan["observation"]["workers"]
        self.assertEqual(len(workers), 1)
        self.assertNotEqual(workers[0]["stack_id"], upgrade)

    def test_schema_current_still_rejects_an_active_unexpected_upgrade_worker(self):
        without_upgrade(self.base.record.value)
        for row in self.worker_rows.values():
            if row["StackName"] == self.target["upgrade_name"]:
                row["StackStatus"] = "CREATE_COMPLETE"
        with self.assertRaises(RuntimeError):
            self.observed()

    def test_installed_health_and_both_deleted_workers_are_actually_read(self):
        result = self.observed()
        self.assertEqual(len(result["workers"]), 2)
        self.assertEqual(result["health"]["function_version"], "7")
        self.assertEqual(len(self.health.urls), 3)
        self.assertIn(("lambda", "get_alias"), self.calls)
        self.assertIn(("cloudfront", "get_distribution"), self.calls)
        self.assertFalse(any(op.startswith(("delete", "update", "untag")) for _, op in self.calls))

    def test_worker_template_image_alias_frontend_and_tags_must_match(self):
        for problem in (
            "worker",
            "worker-owner",
            "template",
            "image",
            "alias",
            "index",
            "ready",
            "tags",
        ):
            with self.subTest(problem=problem):
                self.setUp()
                if problem == "worker":
                    next(iter(self.worker_rows.values()))["StackStatus"] = "CREATE_COMPLETE"
                if problem == "worker-owner":
                    next(iter(self.worker_rows.values()))["Tags"][0]["Value"] = "foreign"
                if problem == "template":
                    self.health.responses["get-template"]["TemplateBody"] = {}
                if problem == "image":
                    self.health.responses["get-function"]["Code"]["ResolvedImageUri"] = "foreign"
                if problem == "alias":
                    self.health.responses["get-alias"]["FunctionVersion"] = "8"
                if problem == "index":
                    self.health.payloads["index.html"] = b"foreign"
                if problem == "ready":
                    self.health.payloads["health/ready"] = b'{"status":"down"}'
                if problem == "tags":
                    self.tags["FitfinityMaintenance"] = "foreign"
                with self.assertRaises(RuntimeError):
                    self.observed()


if __name__ == "__main__":
    unittest.main()
