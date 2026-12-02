"""Prove diagnostics cannot execute a worker or expose arbitrary provider text."""

import json
import unittest
from types import SimpleNamespace
from unittest.mock import patch

from deployment_profile import DEVELOPER
from operator_errors import OperatorFailure, denial_detail
from schema_probe_diagnostic import diagnose
from schema_probe_operator import aws


class DiagnosticTests(unittest.TestCase):
    def fixture(self, wrong=False, denied=False):
        calls, receipts = [], []

        def call(service, operation, values):
            calls.append((service, operation, values))
            if operation == "get-caller-identity":
                return {
                    "Account": "418638389566",
                    "Arn": "arn:aws:sts::418638389566:assumed-role/"
                    + ("wrong" if wrong else "fitfinity-test-github-schema-probe")
                    + "/test",
                }
            if operation == "get-function-configuration":
                return {
                    "FunctionArn": (
                        "arn:aws:lambda:ap-southeast-1:418638389566:function:"
                        "fitfinity-test-schema-observe"
                    ),
                    "State": "Active",
                    "LastUpdateStatus": "Successful",
                }
            if operation == "invoke":
                if denied:
                    raise OperatorFailure("AWS lambda/invoke failed; code=AccessDeniedException")
                return {"StatusCode": 204}
            raise AssertionError("Unexpected operation")

        result = diagnose(DEVELOPER, call, receipts.append)
        return result, calls, receipts

    def test_dry_run_only_without_payload_or_journal_mutation(self):
        result, calls, receipts = self.fixture()
        self.assertEqual(result["state"], "dry_run_allowed")
        self.assertFalse(result["worker_executed"])
        self.assertEqual(
            [item[1] for item in calls],
            ["get-caller-identity", "get-function-configuration", "invoke"],
        )
        self.assertEqual(
            calls[-1][2],
            {
                "FunctionName": "fitfinity-test-schema-observe",
                "InvocationType": "DryRun",
                "LogType": "None",
            },
        )
        self.assertEqual(
            [item["state"] for item in receipts], ["dry_run_requested", "dry_run_allowed"]
        )

    def test_wrong_role_stops_before_any_lambda_call(self):
        result, calls, _ = self.fixture(wrong=True)
        self.assertEqual(result["state"], "diagnostic_failed")
        self.assertEqual(len(calls), 1)

    def test_denial_retained_and_never_retried(self):
        result, calls, receipts = self.fixture(denied=True)
        self.assertEqual(result["state"], "diagnostic_failed")
        self.assertIn("AccessDeniedException", receipts[-1]["reason"])
        self.assertEqual(len(calls), 3)

    def test_real_cli_adapter_accepts_empty_dry_run_payload(self):
        response = SimpleNamespace(returncode=0, stdout='{"StatusCode":204}', stderr="")
        with patch("schema_probe_operator.subprocess.run", return_value=response) as run:
            result = aws(
                "lambda",
                "invoke",
                {"FunctionName": "fitfinity-test-schema-observe", "InvocationType": "DryRun"},
            )
        self.assertEqual(result, {"StatusCode": 204})
        command = run.call_args.args[0]
        self.assertIn("DryRun", command)
        self.assertNotIn("--payload", command)
        self.assertEqual(run.call_args.kwargs["env"]["AWS_MAX_ATTEMPTS"], "1")
        run.assert_called_once()

    def test_complete_diagnostic_uses_real_adapter_allowlist_and_cli_contract(self):
        for denied in (False, True):
            with self.subTest(denied=denied):
                commands, receipts = [], []

                def provider(command, commands=commands, denied=denied, **options):
                    commands.append(command)
                    self.assertEqual(options["env"]["AWS_MAX_ATTEMPTS"], "1")
                    if command[2] == "invoke":
                        self.assertEqual(options["env"]["AWS_CLI_ERROR_FORMAT"], "json")
                    operation = tuple(command[1:3])
                    replies = {
                        ("sts", "get-caller-identity"): {
                            "Account": "418638389566",
                            "Arn": "arn:aws:sts::418638389566:assumed-role/"
                            "fitfinity-test-github-schema-probe/test",
                        },
                        ("lambda", "get-function-configuration"): {
                            "FunctionArn": "arn:aws:lambda:ap-southeast-1:418638389566:"
                            "function:fitfinity-test-schema-observe",
                            "State": "Active",
                            "LastUpdateStatus": "Successful",
                        },
                        ("lambda", "invoke"): {"StatusCode": 204},
                    }
                    self.assertIn(operation, replies)
                    if operation == ("lambda", "invoke"):
                        self.assertEqual(command[command.index("--invocation-type") + 1], "DryRun")
                        self.assertNotIn("--payload", command)
                        if denied:
                            return SimpleNamespace(
                                returncode=254,
                                stdout="",
                                stderr=(
                                    "An error occurred (AccessDeniedException) when calling the "
                                    "Invoke operation: no identity-based policy allows "
                                    "lambda:InvokeFunction password=SECRET"
                                ),
                            )
                    return SimpleNamespace(
                        returncode=0, stdout=json.dumps(replies[operation]), stderr=""
                    )

                with patch("schema_probe_operator.subprocess.run", side_effect=provider):
                    result = diagnose(DEVELOPER, aws, receipts.append)
                self.assertEqual(
                    [command[2] for command in commands],
                    [
                        "get-caller-identity",
                        "get-function-configuration",
                        "invoke",
                    ],
                )
                self.assertEqual(
                    result["state"], "diagnostic_failed" if denied else "dry_run_allowed"
                )
                self.assertFalse(result["worker_executed"])
                if denied:
                    self.assertIn("identity_missing_allow", result["reason"])
                    self.assertIn("lambda:InvokeFunction", result["invocation_failure"]["message"])
                    self.assertNotIn("SECRET", json.dumps(receipts))

    def test_safe_denial_categories_and_unrecognized_text(self):
        for phrase, expected in (
            ("because no identity-based policy allows the action SECRET", "identity_missing_allow"),
            ("with an explicit deny in a permissions boundary SECRET", "boundary_explicit_deny"),
            (
                "Lambda does not have permission to access the ECR image SECRET",
                "lambda_ecr_image_access",
            ),
            ("SECRET unrecognized reason", "unclassified_access_denial"),
        ):
            stderr = (
                "An error occurred (AccessDeniedException) when calling the Invoke operation: "
                + phrase
            )
            self.assertEqual(denial_detail(stderr), expected)
            with patch(
                "schema_probe_operator.subprocess.run",
                return_value=SimpleNamespace(returncode=254, stdout="", stderr=stderr),
            ):
                with self.assertRaises(OperatorFailure) as caught:
                    aws("lambda", "invoke", {"InvocationType": "DryRun"})
            self.assertIn("detail=" + expected, str(caught.exception))
            self.assertNotIn("SECRET", str(caught.exception))


if __name__ == "__main__":
    unittest.main()
