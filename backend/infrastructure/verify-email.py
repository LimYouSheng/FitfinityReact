"""Offline sender isolation, closed scheduler and release-recovery evidence."""

import hashlib
import hmac
import io
import json
import os
import unittest
from copy import deepcopy
from importlib import import_module
from unittest.mock import Mock, patch

import email_runtime
from deployment_profile import identities
from email_scheduler import template
from release_features import prepare, recovery_state, restore_state

fixtures = import_module("verify-release-features")


def binding(profile):
    return {
        "sender": "sender@example.test",
        "identity_arn": (
            f"arn:aws:ses:{profile['region']}:{profile['account']}:identity/example.test"
        ),
        "dispatch_secret": (
            f"arn:aws:secretsmanager:{profile['region']}:{profile['account']}"
            f":secret:{profile['secret_prefix']}/email-dispatch-aBc123"
        ),
        "configuration_set": "",
    }


class EmailInfrastructureTests(unittest.TestCase):
    def test_email_grants_bind_sender_identity_and_dedicated_secret(self):
        profile = fixtures.CLIENT
        value = binding(profile)
        target = identities(profile)
        access = email_runtime.access(target, value)
        ses = f"arn:aws:ses:{profile['region']}:{profile['account']}:"
        grant = {
            "Effect": "Allow",
            "Action": ["ses:SendEmail"],
            "Resource": [ses + "identity/*"],
            "Condition": {"StringEquals": {"ses:FromAddress": value["sender"]}},
        }
        self.assertEqual(access[0], grant)
        self.assertEqual(access[1]["Resource"], value["dispatch_secret"])
        configured = email_runtime.access(target, {**value, "configuration_set": "app-mail"})
        self.assertEqual(
            configured[0],
            {**grant, "Resource": [ses + "identity/*", ses + "configuration-set/app-mail"]},
        )
        self.assertEqual(email_runtime.access(target, None), [])

    def test_foreign_identity_wildcards_and_secret_values_are_rejected(self):
        value = binding(fixtures.CLIENT)
        for field, replacement in [
            ("trainer_verification", "true"),
            ("identity_arn", "*"),
            ("sender", "forged@other.test"),
            ("dispatch_secret", value["dispatch_secret"] + "*"),
            ("configuration_set", "invalid/name"),
        ]:
            with self.subTest(field=field), self.assertRaises(RuntimeError):
                email_runtime.checked(identities(fixtures.CLIENT), {**value, field: replacement})

    def test_trainer_email_access_is_explicit_pool_scoped_and_reversible(self):
        original, values = fixtures.fixture(fixtures.CLIENT)
        mail = binding(fixtures.CLIENT)
        before = prepare(original, {**values, "email": mail}, profile=fixtures.CLIENT)[
            "candidate_template"
        ]
        after = prepare(
            before,
            {**values, "email": {**mail, "trainer_verification": True}},
            profile=fixtures.CLIENT,
        )["candidate_template"]
        grant = {
            "Effect": "Allow",
            "Action": ["cognito-idp:AdminGetUser", "cognito-idp:AdminUpdateUserAttributes"],
            "Resource": f"arn:aws:cognito-idp:eu-west-1:123456789012:userpool/{values['pool']}",
        }
        for rendered, active in [(before, False), (after, True)]:
            resources = rendered["Resources"]
            for policy in (
                resources["ApiRole"]["Properties"]["Policies"][0],
                resources["RuntimeBoundary"]["Properties"],
            ):
                self.assertEqual(grant in policy["PolicyDocument"]["Statement"], active)
            self.assertEqual(
                email_runtime.TRAINER_FLAG in recovery_state(rendered, fixtures.CLIENT), active
            )
        self.assertEqual(
            restore_state(after, recovery_state(before, fixtures.CLIENT), values, fixtures.CLIENT),
            before,
        )
        self.assertEqual(
            restore_state(before, recovery_state(after, fixtures.CLIENT), values, fixtures.CLIENT),
            after,
        )

    def test_email_configuration_survives_feature_release_and_recovers_exact_original(self):
        original, values = fixtures.fixture(fixtures.CLIENT)
        activated = prepare(
            original, {**values, "email": binding(fixtures.CLIENT)}, profile=fixtures.CLIENT
        )["candidate_template"]
        env = activated["Resources"]["ApiFunction"]["Properties"]["Environment"]["Variables"]
        self.assertEqual(env["FITFINITY_TRANSACTIONAL_EMAIL_ENABLED"], "true")
        self.assertEqual(
            prepare(activated, values, profile=fixtures.CLIENT)["candidate_template"], activated
        )
        restored = restore_state(
            activated, recovery_state(original, fixtures.CLIENT), values, fixtures.CLIENT
        )
        self.assertEqual(restored, original)
        state = recovery_state(activated, fixtures.CLIENT)
        self.assertEqual(restore_state(original, state, values, fixtures.CLIENT), activated)
        # Developer hosting has a separate boundary owner. Omitting a new email
        # override must preserve that owner's existing SES access during rollout.
        from release_features import boundary_arn, check_rollout_access

        external_host = deepcopy(activated)
        resource = external_host["Resources"].pop("RuntimeBoundary")
        external_host["Resources"]["ApiRole"]["Properties"]["PermissionsBoundary"] = boundary_arn(
            fixtures.CLIENT
        )
        external = {"Resources": {"Boundary": resource}}
        reviewed = {"feature_values": values, "external_boundary": {"logical_id": "Boundary"}}
        with patch("release_features.verify_effective") as effective:
            check_rollout_access(reviewed, external_host, None, fixtures.CLIENT, external)
            self.assertEqual(effective.call_args.args[-1], resource["Properties"]["PolicyDocument"])

    def test_email_setup_preserves_cognito_and_keeps_worker_disabled(self):
        from email_setup import documents

        original, values = fixtures.fixture(fixtures.CLIENT)
        before = deepcopy(original)
        alias = (
            f"arn:aws:lambda:{fixtures.CLIENT['region']}:{fixtures.CLIENT['account']}:"
            "function:client-prod-staff-api:live"
        )
        result = documents(fixtures.CLIENT, binding(fixtures.CLIENT), original, None, None, alias)
        self.assertEqual(original, before)
        self.assertEqual(
            result["worker"]["Resources"]["Schedule"]["Properties"]["State"], "DISABLED"
        )
        self.assertFalse(
            any(
                r["Type"].startswith("AWS::Cognito::")
                for r in result["worker"]["Resources"].values()
            )
        )
        changed = {
            key
            for key in original["Resources"]
            if original["Resources"][key] != result["hosting-preview"]["Resources"][key]
        }
        self.assertEqual(changed, {"ApiRole", "ApiFunction", "RuntimeBoundary"})
        resources = result["hosting-preview"]["Resources"]
        grant = email_runtime.access(identities(fixtures.CLIENT), binding(fixtures.CLIENT))[0]
        role = resources["ApiRole"]["Properties"]["Policies"][0]["PolicyDocument"]
        boundary = resources["RuntimeBoundary"]["Properties"]["PolicyDocument"]
        self.assertIn(grant, role["Statement"])
        self.assertIn(grant, boundary["Statement"])
        self.assertIsNone(result["boundary"])

    def test_workflow_omission_preserves_existing_email_without_new_activation(self):
        from email_deployment import rollout_arguments

        original, values = fixtures.fixture(fixtures.CLIENT)
        args, review = rollout_arguments({}, original, fixtures.CLIENT, Mock())
        self.assertEqual((args, review), ({}, {}))

    def test_workflow_freezes_external_owner_and_requires_installed_boundary(self):
        from email_deployment import rollout_arguments
        from release_observation import digest

        original, values = fixtures.fixture(fixtures.CLIENT)
        resource = original["Resources"].pop("RuntimeBoundary")
        original["Resources"]["ApiRole"]["Properties"]["PermissionsBoundary"] = (
            f"arn:aws:iam::{fixtures.CLIENT['account']}:policy/client-prod-hosting-api-boundary"
        )
        boundary = {"Resources": {"ApiBoundary": resource}}
        desired = prepare(
            original,
            {
                **values,
                "features": dict.fromkeys(values["features"], False),
                "email": binding(fixtures.CLIENT),
            },
            profile=fixtures.CLIENT,
            boundary_template=boundary,
            boundary_template_sha256=digest(boundary),
        )["boundary_candidate_template"]
        owner = {
            "stack_arn": (
                f"arn:aws:cloudformation:{fixtures.CLIENT['region']}:{fixtures.CLIENT['account']}:"
                "stack/client-prod-github-hosting/abc123"
            ),
            "logical_id": "ApiBoundary",
            "template_sha256": digest(desired),
        }
        config = {
            "email": binding(fixtures.CLIENT),
            "email_boundary": owner,
            "authentication": {"session_hours": 87600, "daily_mfa_enabled": True},
        }
        call = Mock(return_value={"TemplateBody": desired})
        args, review = rollout_arguments(config, original, fixtures.CLIENT, call)
        self.assertEqual(review["external_boundary"], owner)
        self.assertEqual(review["feature_values"]["authentication"], config["authentication"])
        self.assertEqual(review["feature_values"]["email"], binding(fixtures.CLIENT))
        planned = prepare(
            original,
            args["feature_values"],
            profile=fixtures.CLIENT,
            boundary_template=args["boundary_template"],
            boundary_template_sha256=args["boundary_template_sha256"],
        )
        self.assertFalse(planned["boundary_update_required"])
        from release_stage_inputs import check_boundary

        with patch(
            "release_stage_inputs.aws",
            side_effect=[{"TemplateBody": original}, {"TemplateBody": desired}],
        ) as provider:
            check_boundary(config, fixtures.CLIENT)
            self.assertTrue(all(c.kwargs["read_only"] for c in provider.call_args_list))
        previous = {**config, "email_boundary": {**owner, "template_sha256": digest(boundary)}}
        with (
            patch(
                "release_stage_inputs.aws",
                side_effect=[{"TemplateBody": original}, {"TemplateBody": boundary}],
            ),
            self.assertRaisesRegex(RuntimeError, "permissions boundary before release"),
        ):
            check_boundary(previous, fixtures.CLIENT)
        with self.assertRaisesRegex(RuntimeError, "boundary template changed"):
            rollout_arguments(
                config, original, fixtures.CLIENT, Mock(return_value={"TemplateBody": boundary})
            )

    def test_manual_email_review_cannot_drift_from_configuration(self):
        from email_deployment import verify_review

        email = binding(fixtures.CLIENT)
        verify_review({"email": email}, {"feature_values": {"email": email}}, fixtures.CLIENT)
        for config, review in (({}, {"feature_values": {"email": email}}), ({"email": email}, {})):
            with self.subTest(config=config), self.assertRaises(RuntimeError):
                verify_review(config, review, fixtures.CLIENT)

    def test_authentication_rollout_preserves_email_and_updates_both_runtime_settings(self):
        from email_deployment import rollout_arguments, verify_review

        original, values = fixtures.fixture(fixtures.CLIENT)
        original = prepare(
            original, {**values, "email": binding(fixtures.CLIENT)}, profile=fixtures.CLIENT
        )["candidate_template"]
        before = deepcopy(original)
        auth = {"session_hours": 87600, "daily_mfa_enabled": True}
        config = {"authentication": auth}
        args, review = rollout_arguments(config, original, fixtures.CLIENT, Mock())
        self.assertEqual(review["feature_values"]["authentication"], auth)
        verify_review(config, review, fixtures.CLIENT)
        candidate = prepare(original, args["feature_values"], profile=fixtures.CLIENT)[
            "candidate_template"
        ]
        env = candidate["Resources"]["ApiFunction"]["Properties"]["Environment"]["Variables"]
        self.assertEqual(env["FITFINITY_AUTH_SESSION_HOURS"], "87600")
        self.assertEqual(env["FITFINITY_DAILY_MFA_ENABLED"], "true")
        self.assertEqual(
            email_runtime.from_environment(identities(fixtures.CLIENT), env),
            binding(fixtures.CLIENT),
        )
        self.assertEqual(env["FITFINITY_AUTHENTICATOR_RECOVERY_ENABLED"], "true")
        grant = {
            "Effect": "Allow",
            "Action": [
                "cognito-idp:AdminUserGlobalSignOut",
                "cognito-idp:AdminDeleteSoftwareToken",
            ],
            "Resource": f"arn:aws:cognito-idp:eu-west-1:123456789012:userpool/{values['pool']}",
        }
        stripped = deepcopy(candidate["Resources"])
        for policy in (
            stripped["ApiRole"]["Properties"]["Policies"][0],
            stripped["RuntimeBoundary"]["Properties"],
        ):
            policy["PolicyDocument"]["Statement"].remove(grant)
        for key in ("ApiRole", "RuntimeBoundary"):
            self.assertEqual(stripped[key], before["Resources"][key])
        self.assertEqual(original, before)
        self.assertEqual(
            restore_state(
                candidate,
                recovery_state(original, fixtures.CLIENT),
                args["feature_values"],
                fixtures.CLIENT,
            ),
            original,
        )
        self.assertEqual(
            prepare(candidate, values, profile=fixtures.CLIENT)["candidate_template"], candidate
        )
        self.assertEqual(
            restore_state(
                original, recovery_state(candidate, fixtures.CLIENT), values, fixtures.CLIENT
            ),
            candidate,
        )

    def test_existing_daily_mfa_needs_explicit_recovery_rollout_and_matching_boundary(self):
        from release_features import boundary_arn
        from release_observation import digest

        profile = fixtures.DEVELOPER
        fresh, values = fixtures.fixture(profile)
        original = prepare(fresh, {**values, "email": binding(profile)}, profile=profile)[
            "candidate_template"
        ]
        resources = original["Resources"]
        env = resources["ApiFunction"]["Properties"]["Environment"]["Variables"]
        env.update(FITFINITY_DAILY_MFA_ENABLED="true", FITFINITY_AUTH_SESSION_HOURS="87600")
        self.assertEqual(prepare(original, values, profile=profile)["candidate_template"], original)
        owner = {"Resources": {"ApiBoundary": resources.pop("RuntimeBoundary")}}
        resources["ApiRole"]["Properties"]["PermissionsBoundary"] = boundary_arn(profile)
        reviewed = {**values, "authentication": {"daily_mfa_enabled": True, "session_hours": 87600}}

        def plan(boundary):
            return prepare(
                original,
                reviewed,
                profile=profile,
                boundary_template=boundary,
                boundary_template_sha256=digest(boundary),
            )

        change = plan(owner)
        self.assertTrue(change["boundary_update_required"])
        updated = change["boundary_candidate_template"]
        self.assertFalse(plan(updated)["boundary_update_required"])
        candidate = change["candidate_template"]
        self.assertEqual(change["boundary_rollback_template"], owner)
        self.assertEqual(
            restore_state(candidate, recovery_state(original, profile), reviewed, profile), original
        )
        self.assertEqual(
            updated["Resources"]["ApiBoundary"]["Properties"]["PolicyDocument"],
            candidate["Resources"]["ApiRole"]["Properties"]["Policies"][0]["PolicyDocument"],
        )
        del env["FITFINITY_DAILY_MFA_ENABLED"]
        env["FITFINITY_AUTHENTICATOR_RECOVERY_ENABLED"] = "true"
        with self.assertRaisesRegex(RuntimeError, "Inconsistent authenticator recovery"):
            plan(updated)

    def test_authentication_intent_is_validated_before_pause(self):
        from email_deployment import configured

        for auth in (
            None,
            {},
            {"session_hours": 87600, "daily_mfa_enabled": False},
            {"session_hours": 87601, "daily_mfa_enabled": True},
        ):
            with self.subTest(auth=auth), self.assertRaises(RuntimeError):
                configured({"authentication": auth}, fixtures.CLIENT)

    def test_manual_authentication_review_rejects_added_removed_or_changed_intent(self):
        from email_deployment import verify_review

        auth = {"session_hours": 87600, "daily_mfa_enabled": True}
        review = {"feature_values": {"authentication": auth}}
        verify_review({"authentication": auth}, review, fixtures.CLIENT)
        for config, frozen in (
            ({}, review),
            ({"authentication": auth}, {}),
            ({"authentication": {"session_hours": 24, "daily_mfa_enabled": True}}, review),
        ):
            with self.subTest(config=config), self.assertRaises(RuntimeError):
                verify_review(config, frozen, fixtures.CLIENT)

    def test_coordinator_setup_only_adds_exact_boundary_read(self):
        from email_setup import coordinator_read
        from journal_setup import coordinator_template

        original = coordinator_template(fixtures.CLIENT)
        root = (
            f"arn:aws:cloudformation:{fixtures.CLIENT['region']}:{fixtures.CLIENT['account']}:"
            "stack/"
        )
        documents = [
            original["Resources"]["CoordinatorBoundary"]["Properties"]["PolicyDocument"],
            original["Resources"]["CoordinatorRole"]["Properties"]["Policies"][0]["PolicyDocument"],
        ]
        for document in documents:
            for statement in document["Statement"]:
                if statement["Action"] == "cloudformation:GetTemplate":
                    statement["Resource"] = root + "client-prod-login/*"
        candidate = coordinator_read(original, identities(fixtures.CLIENT))
        self.assertEqual(candidate, coordinator_template(fixtures.CLIENT))
        self.assertNotEqual(candidate, original)
        self.assertEqual(coordinator_read(candidate, identities(fixtures.CLIENT)), candidate)

    def test_partial_recovery_binding_is_rejected(self):
        env = email_runtime.environment(identities(fixtures.CLIENT), binding(fixtures.CLIENT))
        for key in env:
            partial = deepcopy(env)
            del partial[key]
            with self.subTest(key=key), self.assertRaises(RuntimeError):
                email_runtime.from_environment(identities(fixtures.CLIENT), partial)

    def test_scheduler_is_disabled_and_only_invokes_exact_alias(self):
        p = fixtures.CLIENT
        arn = f"arn:aws:lambda:{p['region']}:{p['account']}:function:client-prod-staff-api:live"
        value = template(
            p["account"],
            p["region"],
            p["resource_prefix"],
            arn,
            binding(p)["dispatch_secret"],
            p["secret_prefix"],
        )
        resources = value["Resources"]
        # Execute the emitted worker with synthetic clients; verify the actual
        # request signature and disposal, not only the template's role shape.
        secret = Mock()
        secret.get_secret_value.return_value = {
            "SecretString": json.dumps({"dispatch_key": "01" * 32})
        }
        invocation = Mock()
        delivery_id = "22222222-2222-4222-8222-222222222222"
        clients = {"secretsmanager": secret, "lambda": invocation}

        def reply(body):
            stream = io.BytesIO(json.dumps({"statusCode": 200, "body": json.dumps(body)}).encode())
            invocation.invoke.return_value = {"StatusCode": 200, "Payload": stream}
            return stream

        with (
            patch("boto3.client", side_effect=lambda name, **kwargs: clients[name]),
            patch("builtins.print") as logged,
            patch.dict(
                os.environ, {"DISPATCH_SECRET": binding(p)["dispatch_secret"], "API_FUNCTION": arn}
            ),
        ):
            worker = {}
            exec(
                compile(
                    resources["Worker"]["Properties"]["Code"]["ZipFile"], "email-worker", "exec"
                ),
                worker,
            )
            for state in ("empty", "accepted", "failed", "pending", "unknown"):
                with self.subTest(state=state):
                    row = None if state == "empty" else {"id": delivery_id, "state": state}
                    expected = {"delivery_state": state}
                    if row is not None:
                        expected["delivery_id"] = delivery_id
                    stream = reply({"delivery": row})
                    self.assertEqual(worker["handler"]({}, None), expected)
                    self.assertEqual(
                        json.loads(logged.call_args.args[0]),
                        {"event": "email_dispatch_result", **expected},
                    )
                    self.assertTrue(stream.closed)
            for invalid in (
                {},
                {"delivery": {"id": "invalid-id", "state": "accepted"}},
                {"delivery": {"id": delivery_id, "state": "delivered"}},
                {"delivery": {"id": delivery_id, "state": "failed", "recipient": "private"}},
            ):
                with self.subTest(invalid=invalid):
                    stream = reply(invalid)
                    with self.assertRaises(RuntimeError):
                        worker["handler"]({}, None)
                    self.assertTrue(stream.closed)
            self.assertEqual(logged.call_count, 5)
            self.assertEqual(invocation.invoke.call_count, 9)
        sent = invocation.invoke.call_args.kwargs
        self.assertEqual(sent["FunctionName"], arn)
        request = json.loads(sent["Payload"])
        # The pinned adapter needs both REST API method fields to forward the signed HTTP body.
        self.assertEqual(request["httpMethod"], "POST")
        self.assertEqual(request["requestContext"].get("httpMethod"), "POST")
        self.assertEqual(request["path"], "/internal/email-dispatch")
        expected = hmac.new(
            bytes.fromhex("01" * 32),
            b"fitfinity.email.dispatch.v1\n" + request["body"].encode(),
            hashlib.sha256,
        ).hexdigest()
        self.assertEqual(request["headers"]["x-fitfinity-email-signature"], expected)
        self.assertEqual(set(json.loads(request["body"])), {"at", "id"})
        self.assertEqual(secret.close.call_count, 9)
        self.assertEqual(invocation.close.call_count, 9)

        self.assertEqual(resources["Schedule"]["Properties"]["State"], "DISABLED")
        access = resources["Role"]["Properties"]["Policies"][0]["PolicyDocument"]
        self.assertEqual(access, resources["Boundary"]["Properties"]["PolicyDocument"])
        self.assertEqual(access["Statement"][0]["Resource"], arn)
        self.assertEqual(resources["Worker"]["Properties"]["ReservedConcurrentExecutions"], 1)
        with self.assertRaises(ValueError):
            template(
                p["account"],
                p["region"],
                p["resource_prefix"],
                arn,
                binding(p)["dispatch_secret"] + "*",
                p["secret_prefix"],
            )


if __name__ == "__main__":
    unittest.main()
