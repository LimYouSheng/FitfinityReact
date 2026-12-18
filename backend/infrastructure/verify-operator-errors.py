"""Safe diagnostics must survive receipts without leaking arbitrary exception content."""

import json
import subprocess
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
from urllib.error import HTTPError

from deployment_profile import DEVELOPER
from operation_journal import Journal
from operator_checks import require
from operator_errors import (
    OperatorFailure,
    invocation_failure_evidence,
    retain_failure,
    safe_reason,
)
from release_health import read_url
from rollout_provider import aws


class DiagnosticTests(unittest.TestCase):
    def test_validation_reason_survives_without_destroying_original_intent(self):
        with tempfile.TemporaryDirectory() as directory:
            journal = Journal(Path(directory) / "receipt.json")
            journal.save({"state": "execute_submitted", "execution_requested": True})
            try:
                require(False, "Deployed template differs")
            except RuntimeError as error:
                failure = retain_failure(journal, error, "Rollout")
            self.assertIn("Deployed template differs", str(failure))
            self.assertTrue(journal.value["execution_requested"])
            self.assertEqual(journal.value["state"], "execute_submitted")
            self.assertEqual(journal.value["failed_stage"], "Rollout")

    def test_unknown_exceptions_never_copy_private_values(self):
        for error in (
            RuntimeError("secret-marker"),
            KeyError("secret-marker"),
            ValueError("secret-marker"),
            OSError("secret-marker"),
        ):
            with self.subTest(kind=type(error).__name__):
                self.assertNotIn("secret-marker", safe_reason(error))
                self.assertTrue(safe_reason(error))

    def test_aws_denial_names_operation_and_allowlisted_code_only(self):
        for code, expected in (
            ("AccessDenied", "AccessDenied"),
            ("secretmarker", "UnknownProviderError"),
        ):
            result = SimpleNamespace(
                returncode=254,
                stdout="secret-marker",
                stderr=f"An error occurred ({code}) when calling the ExecuteChangeSet operation: "
                "secret-marker",
            )
            with patch("operator_errors.subprocess.run", return_value=result) as run:
                with self.assertRaises(RuntimeError) as caught:
                    aws("cloudformation", "execute-change-set", {}, profile=DEVELOPER)
                self.assertIn("cloudformation/execute-change-set", str(caught.exception))
                self.assertIn("code=" + expected, str(caught.exception))
                self.assertNotIn("secret-marker", str(caught.exception))
                run.assert_called_once()

    def test_timeout_preserves_uncertainty_without_command_or_output(self):
        error = subprocess.TimeoutExpired(["aws", "secret-marker"], 60, output="secret-marker")
        with patch("operator_errors.subprocess.run", side_effect=error) as run:
            with self.assertRaises(RuntimeError) as caught:
                aws("cloudformation", "execute-change-set", {}, profile=DEVELOPER)
            self.assertIn("LocalProcessTimeout", str(caught.exception))
            self.assertIn("cloudformation.execute-change-set", str(caught.exception))
            self.assertIn("may have reached AWS", str(caught.exception))
            self.assertNotIn("secret-marker", str(caught.exception))
            run.assert_called_once()

    def test_invalid_response_is_distinct_from_empty_success(self):
        with patch("operator_errors.subprocess.run") as run:
            run.return_value = SimpleNamespace(returncode=0, stdout="", stderr="")
            self.assertEqual(aws("cloudformation", "execute-change-set", {}, profile=DEVELOPER), {})
            run.return_value.stdout = "secret-marker"
            with self.assertRaises(RuntimeError) as caught:
                aws("cloudformation", "execute-change-set", {}, profile=DEVELOPER)
            self.assertIn("InvalidProviderResponse", str(caught.exception))
            self.assertNotIn("secret-marker", str(caught.exception))

    def test_invocation_evidence_redaction_and_nested_retention(self):
        with patch.dict("os.environ", {"AWS_SESSION_TOKEN": "synthetic-env-secret"}):
            evidence = invocation_failure_evidence(
                "An error occurred (AccessDeniedException) when calling the Invoke operation: "
                "Access blocked by an unclassified provider rule. "
                "synthetic-env-secret token=synthetic-token password='synthetic password' "
                "https://user:synthetic-password@example.test/path "
                "ASIA1234567890123456 Bearer synthetic-bearer",
                254,
                timestamp="2026-12-02T09:39:36+00:00",
                function="synthetic-probe",
            )
        self.assertIn("Access blocked by an unclassified provider rule.", evidence["message"])
        for secret in (
            "synthetic-env-secret",
            "synthetic-token",
            "synthetic password",
            "synthetic-password",
            "ASIA1234567890123456",
            "synthetic-bearer",
        ):
            self.assertNotIn(secret, evidence["message"])
        self.assertIsNone(evidence["request_id"])
        self.assertEqual(evidence["request_id_source"], "not_returned_by_cli")
        with tempfile.TemporaryDirectory() as directory:
            journal = Journal(Path(directory) / "receipt.json")
            journal.save({"state": "invoke_requested"})
            error = retain_failure(
                journal, OperatorFailure("Invoke denied", evidence=evidence), "probe"
            )
            self.assertEqual(error.evidence, evidence)
            self.assertEqual(journal.value["invocation_failure"], evidence)
            self.assertEqual(journal.value["state"], "invoke_requested")
        malformed = invocation_failure_evidence(
            "CLI debug: private payload",
            255,
            timestamp="now",
            function="probe",
        )
        self.assertIsNone(malformed["message"])

    def test_invocation_record_boundary_and_header_credentials(self):
        for message in (
            "Denied. Authorization: Bearer synthetic-unlisted-bearer",
            "Denied. Authorization: AWS4-HMAC-SHA256 Credential=synthetic-key, "
            "SignedHeaders=host, Signature=synthetic-signature",
            "Denied. https://example.test/?X-Amz-Credential=synthetic-key"
            "&X-Amz-Signature=synthetic-signature",
        ):
            for structured in (False, True):
                stderr = (
                    json.dumps({"Code": "AccessDeniedException", "Message": message})
                    if structured
                    else "An error occurred (AccessDeniedException) "
                    "when calling the Invoke operation: "
                    + message
                    + '\nDEBUG hook, request payload {"private-field":"private-data"}'
                )
                evidence = invocation_failure_evidence(
                    stderr,
                    254,
                    timestamp="now",
                    function="probe",
                )
                self.assertIn("Denied.", evidence["message"])
                for secret in (
                    "synthetic-unlisted-bearer",
                    "synthetic-key",
                    "synthetic-signature",
                    "private-field",
                    "private-data",
                    "DEBUG",
                ):
                    self.assertNotIn(secret, json.dumps(evidence))
                self.assertEqual(evidence["code"], "AccessDeniedException")

    def test_local_cli_payload_is_excluded_and_quoted_credentials_redacted(self):
        local = invocation_failure_evidence(
            json.dumps(
                {
                    "Code": "ParamValidation",
                    "Message": "Invalid Payload: LOCAL-SYNTHETIC-PAYLOAD",
                }
            ),
            252,
            timestamp="now",
            function="probe",
        )
        self.assertIsNone(local["message"])
        self.assertEqual(local["code"], "CliParameterValidation")
        for private in (
            '{"password":"SYNTHETIC_JSON_PASSWORD"}',
            "{'token': 'SYNTHETIC_JSON_TOKEN'}",
        ):
            result = invocation_failure_evidence(
                json.dumps(
                    {
                        "Code": "AccessDeniedException",
                        "Message": "Denied: " + private,
                    }
                ),
                254,
                timestamp="now",
                function="probe",
            )
            self.assertNotIn("SYNTHETIC_JSON", result["message"])
            self.assertIn("Denied:", result["message"])
        bounded = invocation_failure_evidence(
            json.dumps(
                {
                    "Code": "AccessDeniedException",
                    "Message": "界" * 6000,
                }
            ),
            254,
            timestamp="now",
            function="probe",
        )
        self.assertTrue(bounded["message_truncated"])
        self.assertLessEqual(len(bounded["message"].encode("utf-8")), 16384)

    def test_health_names_endpoint_and_status_without_body_or_headers(self):
        url = "https://d123.cloudfront.net/health/ready"
        with patch("release_health.build_opener") as opener:
            opener.return_value.open.side_effect = HTTPError(url, 503, "secret-marker", {}, None)
            with self.assertRaises(RuntimeError) as caught:
                read_url(url)
            self.assertIn("health/ready: HTTP 503", str(caught.exception))
            self.assertNotIn("secret-marker", str(caught.exception))
            opener.return_value.open.assert_called_once()
