"""Bind optional email and authentication activation to the reviewed release configuration."""

import json
import os

import email_runtime
from deployment_profile import identities, load
from operator_checks import require
from portable_hosting import authentication, bindings, socket_id
from release_execution import template
from release_features import FEATURE_FLAGS, external_identity
from release_observation import digest


def configured(configuration, profile):
    """Reject incomplete feature configuration before any release is paused."""
    if "authentication" in configuration:
        authentication(configuration)
    if socket_id(configuration):
        require(
            configuration.get("email") is not None or "authentication" in configuration,
            "Live inbox requires a reviewed feature rollout",
        )
    value = configuration.get("email")
    if value is None and "authentication" not in configuration:
        require("email_boundary" not in configuration, "Email boundary requires email bindings")
        return None
    email_runtime.checked(identities(profile), value)
    owner = configuration.get("email_boundary")
    if owner is not None:
        external_identity(owner, profile)
        target = identities(profile)
        require(
            owner["stack_arn"].split("/")[1] == target["resource_prefix"] + "-github-hosting",
            "Coordinator email boundary must use the existing hosting-access stack",
        )
    return value


def hosting_values(installed, profile, email):
    """Reconstruct installed hosting bindings without disabling omitted email settings."""
    resources = installed["Resources"]
    function = resources["ApiFunction"]["Properties"]
    env = function["Environment"]["Variables"]
    values = {
        key: env[name]
        for key, name in {
            "database_secret": "FITFINITY_DATABASE_SECRET_ARN",
            "auth_secret": "FITFINITY_AUTH_SECRET_ARN",
            "db_host": "FITFINITY_DB_HOST",
            "pool": "FITFINITY_COGNITO_POOL_ID",
            "client": "FITFINITY_COGNITO_CLIENT_ID",
            "environment": "FITFINITY_ENVIRONMENT",
        }.items()
    }
    flags = {key: env.get(name, "false") for key, name in FEATURE_FLAGS.items()}
    require(all(value in {"true", "false"} for value in flags.values()), "Ambiguous feature flags")
    values.update(
        image=function["Code"]["ImageUri"],
        subnets=function["VpcConfig"]["SubnetIds"],
        security_groups=function["VpcConfig"]["SecurityGroupIds"],
        stage=resources["ApiStage"]["Properties"]["StageName"],
        features={key: value == "true" for key, value in flags.items()},
    )
    if email is not None:
        values["email"] = email
    bindings(profile, values)
    return values


def rollout_arguments(configuration, installed, profile, call):
    """Freeze requested features and boundary inputs in the child workflow review."""
    email = configured(configuration, profile)
    if email is None and "authentication" not in configuration:
        return {}, {}
    values = hosting_values(installed, profile, email)
    if "authentication" in configuration:
        values["authentication"] = dict(authentication(configuration))
    if api := socket_id(configuration):
        values["message_socket_api_id"] = api
    args = {"feature_values": values}
    review = {"feature_values": values}
    boundary = installed["Resources"]["ApiRole"]["Properties"]["PermissionsBoundary"]
    owner = configuration.get("email_boundary")
    if isinstance(boundary, str):
        require(owner is not None, "Configure the observed external email boundary owner")
        document = template(call, owner["stack_arn"])
        require(digest(document) == owner["template_sha256"], "Email boundary template changed")
        args.update(boundary_template=document, boundary_template_sha256=digest(document))
        review["external_boundary"] = owner
    else:
        require(owner is None, "Internal runtime boundary must not have an external owner")
    return args, review


def verify_review(configuration, review, profile):
    """Compare new rollout intent; recovery continues using its original frozen review."""
    email = configured(configuration, profile)
    require(
        socket_id(review.get("feature_values", {})) == socket_id(configuration),
        "Reviewed message socket differs from release configuration",
    )
    requested = review.get("feature_values", {}).get("email")
    require(requested == email, "Reviewed email settings differ from release configuration")
    require(
        review.get("feature_values", {}).get("authentication")
        == configuration.get("authentication"),
        "Reviewed authentication settings differ from release configuration",
    )
    if email is not None or "authentication" in configuration:
        require(
            review.get("external_boundary") == configuration.get("email_boundary"),
            "Reviewed email boundary differs from release configuration",
        )


if __name__ == "__main__":
    if os.environ["ROLLOUT_MODE"] in {"upload", "create", "deploy"}:
        verify_review(
            json.loads(os.environ.get("FITFINITY_RELEASE_CONFIG_JSON") or "{}"),
            json.loads(os.environ["ROLLOUT_REVIEW"]),
            load(os.environ["DEPLOYMENT_PROFILE"]),
        )
    print("Email review configuration checked; original recovery inputs preserved")
