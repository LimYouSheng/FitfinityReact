"""Exercise the real socket template with the release planner and effective IAM reader."""

import json
import unittest
from copy import deepcopy
from importlib import import_module
from pathlib import Path
from unittest.mock import patch

from deployment_profile import DEVELOPER
from email_deployment import rollout_arguments, verify_review
from message_socket_stack import template
from release_features import (
    boundary_arn,
    check_rollout_access,
    prepare,
    recovery_state,
    restore_state,
)
from release_observation import digest
from release_stage_inputs import check_boundary, check_publisher

fixtures = import_module("verify-release-features")
execution = import_module("verify-release-execution")
API = "abcde12345"


class PublisherTests(unittest.TestCase):
    def setUp(self):
        self.host = execution.ExecutionTests()
        self.host.setUp()
        self.installed, values = fixtures.fixture(DEVELOPER)
        resources = self.installed["Resources"]
        self.owner = {"Resources": {"ApiBoundary": resources.pop("RuntimeBoundary")}}
        resources["ApiRole"]["Properties"]["PermissionsBoundary"] = boundary_arn(DEVELOPER)
        self.auth = {"session_hours": 87600, "daily_mfa_enabled": True}
        self.binding = {
            **values,
            "features": dict.fromkeys(values["features"], False),
            "authentication": self.auth,
            "message_socket_api_id": API,
        }
        self.destination = self.build(self.owner)["boundary_candidate_template"]
        arn = "arn:aws:cloudformation:ap-southeast-1:418638389566:stack/"
        self.config = {
            "message_socket_api_id": API,
            "authentication": self.auth,
            "email_boundary": {
                "stack_arn": arn + "fitfinity-test-github-hosting/abc123",
                "logical_id": "ApiBoundary",
                "template_sha256": digest(self.destination),
            },
        }
        publisher = template()["Resources"]["Publisher"]["Properties"]
        self.name = publisher["PolicyName"]["Fn::Sub"].replace("${Socket}", API)
        self.doc = deepcopy(publisher["PolicyDocument"])
        stmt = self.doc["Statement"][0]
        self.assertEqual(stmt["Resource"], {"Fn::GetAtt": ["Connections", "Arn"]})
        table = template()["Resources"]["Connections"]["Properties"]["TableName"]["Fn::Sub"]
        stmt["Resource"] = "arn:aws:dynamodb:ap-southeast-1:418638389566:table/" + table.replace(
            "${Socket}", API
        )
        self.names = [self.name]
        self.host.current_template = deepcopy(self.installed)
        self.host.current_template["Resources"]["RuntimeBoundary"] = deepcopy(
            self.destination["Resources"]["ApiBoundary"]
        )

    def build(self, owner):
        return prepare(
            self.installed,
            self.binding,
            profile=DEVELOPER,
            boundary_template=owner,
            boundary_template_sha256=digest(owner),
        )

    def read(self, service, operation, args, **options):
        if options:
            self.assertTrue(options["read_only"])
        if operation == "get-template":
            source = self.installed if args["StackName"].endswith("-login") else self.destination
            return {"TemplateBody": deepcopy(source)}
        if operation == "get-role-policy" and args["PolicyName"] == self.name:
            return {**args, "PolicyDocument": deepcopy(self.doc)}
        result = self.host.feature_iam(service, operation, args)
        if operation == "list-role-policies":
            result["PolicyNames"] = self.names + result["PolicyNames"]
        return result

    def preflight(self):
        with patch("release_stage_inputs.aws", side_effect=self.read):
            snapshot = check_boundary(self.config, DEVELOPER)
            check_publisher(self.config, DEVELOPER, snapshot)

    def test_template_preflight_rollout_recovery_and_repeat(self):
        self.preflight()
        self.assertEqual(self.name, "Publish-abcde12345")
        args, review = rollout_arguments(self.config, self.installed, DEVELOPER, self.read)
        verify_review(self.config, review, DEVELOPER)
        self.assertEqual(args["feature_values"]["message_socket_api_id"], API)
        self.assertEqual(
            self.destination["Resources"]["ApiBoundary"]["Properties"]["PolicyDocument"][
                "Statement"
            ][-1],
            self.doc["Statement"][0],
        )
        plan = self.build(self.destination)
        self.assertFalse(plan["boundary_update_required"])
        candidate = plan["candidate_template"]
        state = recovery_state(self.installed, DEVELOPER)
        self.assertEqual(restore_state(candidate, state, self.binding, DEVELOPER), self.installed)
        check_rollout_access(review, self.installed, self.read, DEVELOPER, self.destination)
        self.installed = candidate
        self.preflight()

    def test_missing_extra_duplicate_or_wrong_publisher(self):
        for names in ([], ["Publish-0000000000"], [self.name, "extra"], [self.name] * 2):
            with self.subTest(names=names), self.assertRaisesRegex(RuntimeError, "inventory"):
                self.names = names
                self.preflight()

    def test_reject_permission_drift_before_pause(self):
        original = deepcopy(self.doc)
        for changes in (
            {"Action": "dynamodb:*"},
            {"Resource": "*"},
            {"Resource": "arn:aws:dynamodb:ap-southeast-1:418638389566:table/fitfinity-live-other"},
            {"Condition": {}},
            {"Condition": {"ForAllValues:StringLike": {"dynamodb:LeadingKeys": ["*"]}}},
        ):
            self.doc = deepcopy(original)
            self.doc["Statement"][0].update(changes)
            with (
                self.subTest(changes=changes),
                self.assertRaisesRegex(RuntimeError, "inline policy"),
            ):
                self.preflight()

    def test_reject_boundary_drift_and_unreviewed_publisher(self):
        del self.config["message_socket_api_id"]
        with self.assertRaisesRegex(RuntimeError, "boundary permissions"):
            check = patch("release_stage_inputs.aws", side_effect=self.read)
            with check:
                check_boundary(self.config, DEVELOPER)
        self.config["message_socket_api_id"] = API
        self.host.current_template["Resources"]["RuntimeBoundary"] = self.owner["Resources"][
            "ApiBoundary"
        ]
        with self.assertRaisesRegex(RuntimeError, "boundary policy"):
            self.preflight()

    def test_reject_manual_omission_redirect_and_invalid_id(self):
        args, review = rollout_arguments(self.config, self.installed, DEVELOPER, self.read)
        del review["feature_values"]["message_socket_api_id"]
        with self.assertRaisesRegex(RuntimeError, "message socket"):
            verify_review(self.config, review, DEVELOPER)
        for invalid in ("*", None, True, "012345678", "ABCDEFGHIJ"):
            with self.subTest(invalid=invalid), self.assertRaisesRegex(RuntimeError, "socket ID"):
                rollout_arguments(
                    {**self.config, "message_socket_api_id": invalid},
                    self.installed,
                    DEVELOPER,
                    self.read,
                )
        args["feature_values"]["message_socket_api_id"] = "0000000000"
        with self.assertRaisesRegex(RuntimeError, "message socket"):
            verify_review(self.config, review, DEVELOPER)


class DeliveryTests(unittest.TestCase):
    def test_report_shows_gaps_and_never_prints_recipient_or_sender(self):
        from unittest.mock import Mock

        from delivery_setup import release_summary, verified_recipients

        ses = Mock()
        ses.get_paginator.return_value.paginate.return_value = [
            {
                "EmailIdentities": [
                    {
                        "IdentityName": "example.test",
                        "VerificationStatus": "SUCCESS",
                        "SendingEnabled": True,
                    }
                ]
            }
        ]
        self.assertEqual(
            verified_recipients(ses, ["verified@example.test", "unverified@other.test"]),
            {"total": 2, "unverified": 1},
        )
        for config in (
            {},
            {"email": {"sender": "private@example.test"}, "message_socket_api_id": API},
        ):
            report = release_summary(config)
            for name in ("Cognito", "Live SES email", "DynamoDB", "WebSocket", "Web Push"):
                self.assertIn(name, report)
            self.assertNotIn("private@", report)
            self.assertNotIn(API, report)

    def test_one_invitation_body_only_and_no_replacement(self):
        from delivery_setup import branded_email_templates, invitation

        origin = "https://portal.example"
        current = {
            "EmailSubject": "Your OneFitfinity staff account",
            "EmailMessage": '<a href="https://portal.example/">Staff portal</a>',
        }
        pool = {"AdminCreateUserConfig": {"InviteMessageTemplate": current}}
        original = {
            "Resources": {
                "StaffPool": {"Type": "AWS::Cognito::UserPool", "Properties": pool},
                "StaffClient": {"Properties": {"RefreshTokenValidity": 3650}},
            }
        }
        candidate = invitation(original, origin)
        self.assertEqual(invitation(candidate, origin), candidate)
        template_body = candidate["Resources"]["StaffPool"]["Properties"]
        actual = template_body["AdminCreateUserConfig"]["InviteMessageTemplate"]["EmailMessage"]
        self.assertNotIn("?install=owner", actual)
        for role in ("admin", "trainer"):
            self.assertIn(origin + "/?install=" + role, actual)
        self.assertEqual(actual.count("{####}"), 1)
        self.assertEqual(actual.count("{username}"), 1)
        self.assertNotIn("OneFitfinity daily", actual)
        self.assertIn("same entry", actual)
        with self.assertRaisesRegex(RuntimeError, "portal"):
            invitation(original, "https://another.example")
        current["EmailMessage"] = actual
        self.assertEqual(original, candidate)
        branded = branded_email_templates(candidate, origin)
        self.assertEqual(branded_email_templates(branded, origin), branded)
        settings = branded["Resources"]["StaffPool"]["Properties"]
        code = settings.pop("VerificationMessageTemplate")
        self.assertEqual(code["EmailMessage"].count("{####}"), 1)
        for body in (actual, code["EmailMessage"]):
            self.assertNotIn("${", body)
            self.assertEqual(body.count('src="https://portal.example/'), 2)
            self.assertIn("105 Clementi Street 12, #01-26<br>Singapore 120105", body)
        self.assertEqual(original, branded)
        settings["VerificationMessageTemplate"] = {"DefaultEmailOption": "CONFIRM_WITH_LINK"}
        with self.assertRaisesRegex(RuntimeError, "link"):
            branded_email_templates(branded, origin)

        # Fresh installations resolve the configured hostname in CloudFormation.
        portable = json.loads(Path(__file__).with_name("cognito.json").read_text())
        self.assertEqual(branded_email_templates(invitation(portable, origin), origin), portable)

    def test_bind_live_outputs_and_region(self):
        from delivery_setup import socket_binding

        origin = "https://portal.example"
        stack = {
            "StackName": "fitfinity-test-messages",
            "StackStatus": "CREATE_COMPLETE",
            "Parameters": [
                {"ParameterKey": "RuntimeRoleName", "ParameterValue": "fitfinity-test-hosting-api"},
                {"ParameterKey": "PortalOrigin", "ParameterValue": origin},
            ],
            "Outputs": [
                {"OutputKey": "MessageSocketApiId", "OutputValue": API},
                {
                    "OutputKey": "PublisherTableArn",
                    "OutputValue": (
                        "arn:aws:dynamodb:ap-southeast-1:418638389566:table/fitfinity-live-" + API
                    ),
                },
            ],
        }
        self.assertEqual(socket_binding(stack, DEVELOPER, origin), API)
        with self.assertRaisesRegex(RuntimeError, "portal"):
            socket_binding(stack, DEVELOPER, "https://other.example")
        stack["Outputs"][1]["OutputValue"] += "-other"
        with self.assertRaisesRegex(RuntimeError, "table"):
            socket_binding(stack, DEVELOPER, origin)

    def test_event_policy_is_scoped_and_first_install_only(self):
        from delivery_activation import device_policy

        statement = device_policy({"permissions": {"admin": True}})
        self.assertIn("WHERE singleton AND NOT enabled AND events = '{}'::jsonb", statement)
        self.assertIn('{"permissions": {"admin": true}}', statement)
        for events in (
            {},
            {"permissions": {"owner": True}},
            {"pay": {"trainer": 1}},
            {"unknown": {"admin": True}},
        ):
            with self.subTest(events=events), self.assertRaises(RuntimeError):
                device_policy(events)

    def test_staged_key_is_reused_and_private(self):
        from delivery_activation import auth_update

        env = {"FITFINITY_COGNITO_POOL_ID": "pool", "FITFINITY_COGNITO_CLIENT_ID": "client"}
        old = {
            "cognito_pool_id": "pool",
            "cognito_client_id": "client",
            "cognito_client_secret": "synthetic",
            "auth_encryption_keys": ["unchanged"],
        }
        contact = "mailto:ops@example.test"
        new = auth_update(old, env, API, contact)
        self.assertEqual({k: new[k] for k in old}, old)
        self.assertEqual(len(new["web_push_key"]), 43)
        self.assertEqual(auth_update(new, env, API, contact), new)
        with self.assertRaisesRegex(RuntimeError, "differs"):
            auth_update(new, env, "0000000000", contact)

    def test_uncertain_promotion_stops_without_restaging(self):
        from unittest.mock import Mock

        from delivery_activation import activate

        client = Mock()
        provider = client.return_value
        operation = "b" * 32
        provider.get_function_configuration.return_value = {
            "Version": "27",
            "Environment": {
                "Variables": {
                    "FITFINITY_COGNITO_POOL_ID": "pool",
                    "FITFINITY_COGNITO_CLIENT_ID": "client",
                    "FITFINITY_AUTHENTICATOR_RECOVERY_ENABLED": "true",
                    "FITFINITY_AUTH_SECRET_ARN": (
                        "arn:aws:secretsmanager:ap-southeast-1:418638389566:secret:"
                        "fitfinity/test/auth-abc123"
                    ),
                }
            },
        }
        provider.get_secret_value.return_value = {
            "SecretString": json.dumps(
                {
                    "cognito_pool_id": "pool",
                    "cognito_client_id": "client",
                    "cognito_client_secret": "synthetic",
                    "auth_encryption_keys": ["synthetic"],
                }
            )
        }
        provider.put_secret_value.return_value = {"VersionId": operation}
        versions = {"old": ["AWSCURRENT"]}
        provider.describe_secret.return_value = {"VersionIdsToStages": versions}

        def promote(**kwargs):
            if kwargs["VersionStage"] == "AWSCURRENT":
                staged = provider.put_secret_value.call_args.kwargs
                provider.get_secret_value.return_value = {"SecretString": staged["SecretString"]}

        provider.update_secret_version_stage.side_effect = promote
        report = {"message_socket_api_id": API, "boundary_change_required": False, "version": "27"}
        args = dict(api=API, contact="mailto:ops@example.test", version="old", operation=operation)
        with patch("delivery_activation.inspect", return_value={"report": report}):
            original = provider.get_secret_value.return_value
            self.assertIn("installed", activate(client, DEVELOPER, **args))
            self.assertIn("match", activate(client, DEVELOPER, **args))
            provider.put_secret_value.assert_called_once()
            self.assertEqual(provider.update_secret_version_stage.call_count, 2)
            provider.reset_mock()
            provider.get_secret_value.return_value = original
            provider.update_secret_version_stage.side_effect = TimeoutError
            with self.assertRaises(TimeoutError):
                activate(client, DEVELOPER, **args)
            versions[operation] = ["FitfinityDelivery-" + operation]
            with self.assertRaisesRegex(RuntimeError, "existing rotation"):
                activate(client, DEVELOPER, **args)
        provider.put_secret_value.assert_called_once()
        provider.update_secret_version_stage.assert_called_once()
        self.assertEqual(
            provider.update_secret_version_stage.call_args.kwargs["RemoveFromVersionId"], "old"
        )
