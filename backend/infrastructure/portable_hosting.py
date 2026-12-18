"""Bind shared hosting resources to independently reviewed target metadata."""

import hashlib
import json
import re

import email_runtime
from deployment_profile import identities, template_rules
from hosting_design import app_template, attr, resource, sub, waf
from operator_checks import require
from portable_services import media_bucket, policy

RECOVERY_FLAG = "FITFINITY_AUTHENTICATOR_RECOVERY_ENABLED"

FIELDS = {
    "database_secret",
    "auth_secret",
    "db_host",
    "pool",
    "client",
    "subnets",
    "security_groups",
    "image",
    "environment",
    "stage",
}


def bindings(profile, values):
    """Reject mixed target identities and secret values before rendering hosting."""
    target = identities(profile)
    require(
        isinstance(values, dict)
        and FIELDS
        <= set(values)
        <= FIELDS | {"features", "email", "authentication", "message_socket_api_id"},
        "Exact hosting bindings required",
    )
    features(values)
    authentication(values)
    socket_id(values)
    email_runtime.checked(target, values.get("email"))
    account, region = target["account"], target["region"]
    secret_root = (
        rf"arn:aws:secretsmanager:{re.escape(region)}:{account}:secret:"
        rf"{re.escape(target['secret_prefix'])}/"
    )
    patterns = {
        "database_secret": secret_root + r"database/app-[A-Za-z0-9]{6}",
        "auth_secret": secret_root + r"auth-[A-Za-z0-9]{6}",
        "db_host": (
            re.escape(target["database"])
            + r"\.[a-z0-9]+\."
            + re.escape(region)
            + r"\.rds\.amazonaws\.com"
        ),
        "pool": re.escape(region) + r"_[A-Za-z0-9]{1,64}",
        "client": r"[A-Za-z0-9]{1,128}",
        "image": re.escape(target["registry"] + "/" + target["image_repository"])
        + r"@sha256:[a-f0-9]{64}",
        "stage": r"[a-z][a-z0-9-]{0,31}",
        "environment": r"staging|production",
    }
    for key, pattern in patterns.items():
        require(
            isinstance(values[key], str) and re.fullmatch(pattern, values[key]),
            f"Invalid hosting {key}",
        )
    for key, prefix, minimum in (("subnets", "subnet", 2), ("security_groups", "sg", 1)):
        rows = values[key]
        require(
            isinstance(rows, list)
            and minimum <= len(rows) <= (16 if key == "subnets" else 5)
            and all(
                isinstance(row, str) and re.fullmatch(prefix + r"-[a-f0-9]{17}", row)
                for row in rows
            )
            and len(set(rows)) == len(rows),
            f"Invalid hosting {key}",
        )
    return target


def socket_id(values):
    """Only an explicit public API ID may identify the separately managed publisher."""
    if "message_socket_api_id" not in values:
        return None
    api = values["message_socket_api_id"]
    require(isinstance(api, str) and re.fullmatch("[a-z0-9]{10}", api), "Invalid message socket ID")
    return api


def publisher_statement(target, api):
    """Independently check the exact grant rendered by the live inbox stack."""
    socket_id({"message_socket_api_id": api})
    return {
        "Effect": "Allow",
        "Action": "dynamodb:PutItem",
        "Resource": (
            f"arn:aws:dynamodb:{target['region']}:{target['account']}:table/fitfinity-live-{api}"
        ),
        "Condition": {"ForAllValues:StringLike": {"dynamodb:LeadingKeys": ["ticket#*", "wake#*"]}},
    }


def runtime_boundary(target, access, api):
    """The runtime and publisher share one boundary but have different policy owners."""
    if api is None:
        return access
    return policy([*access["Statement"], publisher_statement(target, api)])


def authentication(values):
    """Require daily verification whenever a reviewed target extends its session lifetime."""
    result = values.get("authentication", {"session_hours": 24, "daily_mfa_enabled": False})
    require(
        isinstance(result, dict)
        and set(result) == {"session_hours", "daily_mfa_enabled"}
        and type(result["session_hours"]) is int
        and 1 <= result["session_hours"] <= 87600
        and type(result["daily_mfa_enabled"]) is bool
        and (result["session_hours"] <= 24 or result["daily_mfa_enabled"]),
        "Use 24-hour sessions or 87600-hour sessions with daily MFA enabled",
    )
    return result


def features(values):
    """Keep optional provider features closed until each boolean is explicitly reviewed."""
    names = {"media", "invitations", "email_changes"}
    result = values.get("features", dict.fromkeys(names, False))
    require(
        isinstance(result, dict)
        and set(result) == names
        and all(type(value) is bool for value in result.values()),
        "Exact boolean feature configuration required",
    )
    return result


def recovery_enabled(values, *, installed=False):
    """Only an explicit authentication rollout may add reset access to existing hosting."""
    daily = authentication(values)["daily_mfa_enabled"] if "authentication" in values else installed
    return daily and features(values)["invitations"] and values.get("email") is not None


def runtime_access(target, values, *, recovery):
    """Limit runtime secrets/logging and prevent application use of Lambda ENI privileges."""
    account, region, function = (target[k] for k in ("account", "region", "runtime_function"))
    eni = [
        "ec2:CreateNetworkInterface",
        "ec2:DescribeNetworkInterfaces",
        "ec2:DescribeSubnets",
        "ec2:DeleteNetworkInterface",
        "ec2:AssignPrivateIpAddresses",
        "ec2:UnassignPrivateIpAddresses",
    ]
    statements = email_runtime.access(target, values.get("email"))
    if (values.get("email") or {}).get("trainer_verification"):
        statements.append(
            {
                "Effect": "Allow",
                "Action": ["cognito-idp:AdminGetUser", "cognito-idp:AdminUpdateUserAttributes"],
                "Resource": f"arn:aws:cognito-idp:{region}:{account}:userpool/{values['pool']}",
            }
        )
    enabled = features(values)
    if enabled["invitations"]:
        statements.append(
            {
                "Effect": "Allow",
                "Action": [
                    "cognito-idp:DescribeUserPool",
                    "cognito-idp:AdminGetUser",
                    "cognito-idp:AdminCreateUser",
                ],
                "Resource": f"arn:aws:cognito-idp:{region}:{account}:userpool/{values['pool']}",
            }
        )
    if recovery:
        statements.append(
            {
                "Effect": "Allow",
                "Action": [
                    "cognito-idp:AdminUserGlobalSignOut",
                    "cognito-idp:AdminDeleteSoftwareToken",
                ],
                "Resource": f"arn:aws:cognito-idp:{region}:{account}:userpool/{values['pool']}",
            }
        )
    if enabled["media"]:
        bucket = media_bucket(target)
        statements.append(
            {
                "Effect": "Allow",
                "Action": ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"],
                "Resource": [
                    f"arn:aws:s3:::{bucket}/library/*",
                    f"arn:aws:s3:::{bucket}/recordings/*",
                ],
            }
        )
    return policy(
        [
            {
                "Effect": "Allow",
                "Action": ["secretsmanager:GetSecretValue"],
                "Resource": [values["database_secret"], values["auth_secret"]],
                "Condition": {"StringEquals": {"secretsmanager:VersionStage": "AWSCURRENT"}},
            },
            {
                "Effect": "Allow",
                "Action": ["logs:CreateLogStream", "logs:PutLogEvents"],
                "Resource": f"arn:aws:logs:{region}:{account}:log-group:/aws/lambda/{function}:*",
            },
            *statements,
            {"Effect": "Allow", "Action": eni, "Resource": "*"},
            {
                "Effect": "Deny",
                "Action": eni + ["ec2:DetachNetworkInterface"],
                "Resource": "*",
                "Condition": {
                    "ArnEquals": {
                        "lambda:SourceFunctionArn": (
                            f"arn:aws:lambda:{region}:{account}:function:{function}"
                        )
                    }
                },
            },
        ]
    )


def prepare(profile, values, *, frontend_prefix, edge_arn):
    """Render portable hosting while retaining shared cache, cookie and gateway protections."""
    target = bindings(profile, values)
    recovery = recovery_enabled(values)
    access = runtime_access(target, values, recovery=recovery)
    deployment = {
        **values,
        "account": target["account"],
        "region": target["region"],
        "prefix": target["resource_prefix"],
        "function": target["runtime_function"],
        "alias": target["runtime_alias"],
        "environment_tag": target["environment_tag"],
        "policy": access,
    }
    template = app_template(frontend_prefix, edge_arn, deployment=deployment)
    template["Description"] = "Portable staff hosting; no database bootstrap or migration"
    template["Rules"] = template_rules(profile)
    template["Metadata"] = {"FitfinityProfile": target["profile_sha256"]}
    resources = template["Resources"]
    enabled = features(values)
    env = resources["ApiFunction"]["Properties"]["Environment"]["Variables"]
    env.update(
        {
            "FITFINITY_STAFF_INVITATIONS_ENABLED": str(enabled["invitations"]).lower(),
            "FITFINITY_STAFF_EMAIL_CORRECTIONS_ENABLED": str(enabled["email_changes"]).lower(),
            "FITFINITY_MEDIA_ENABLED": str(enabled["media"]).lower(),
        }
    )
    auth = authentication(values)
    env.update(
        {
            "FITFINITY_AUTH_SESSION_HOURS": str(auth["session_hours"]),
            "FITFINITY_DAILY_MFA_ENABLED": str(auth["daily_mfa_enabled"]).lower(),
        }
    )
    env.update(email_runtime.environment(target, values.get("email")))
    if recovery:
        env[RECOVERY_FLAG] = "true"
    if enabled["invitations"]:
        env["FITFINITY_STAFF_PORTAL_URL"] = sub("https://${Distribution.DomainName}/")
    if enabled["media"]:
        env["FITFINITY_MEDIA_BUCKET"] = media_bucket(target)
    resources["RuntimeBoundary"] = resource(
        "IAM::ManagedPolicy",
        {
            "ManagedPolicyName": target["resource_prefix"] + "-hosting-api-boundary",
            "PolicyDocument": runtime_boundary(target, access, socket_id(values)),
        },
    )
    resources["ApiRole"]["Properties"]["PermissionsBoundary"] = {"Ref": "RuntimeBoundary"}
    resources["ApiRole"]["Properties"]["Policies"][0]["PolicyName"] = "StaffRuntime"
    resources["Distribution"]["Properties"]["DistributionConfig"]["Comment"] = (
        "Fitfinity staff portal " + frontend_prefix.split("/")[1]
    )
    resources["Distribution"]["Properties"]["Tags"] = [
        {"Key": "Application", "Value": "Fitfinity"},
        {"Key": "Environment", "Value": target["environment_tag"]},
    ]
    resources["ApiErrors"]["Properties"]["AlarmDescription"] = (
        "Staff API errors; notification destinations require separate configuration"
    )
    # Lambda versions capture configuration as well as code.
    version_input = json.dumps(
        {"runtime": resources["ApiFunction"]["Properties"], "frontend": frontend_prefix},
        sort_keys=True,
        separators=(",", ":"),
    ).encode()
    version = "ApiVersion" + hashlib.sha256(version_input).hexdigest()[:16]
    resources[version] = resources.pop("ApiVersion")
    resources[version].update(DeletionPolicy="Retain", UpdateReplacePolicy="Retain")
    resources["ApiAlias"]["Properties"]["FunctionVersion"] = attr(version, "Version")
    template["Outputs"]["FunctionVersion"]["Value"] = attr(version, "Version")
    return template


def edge(profile):
    """Render the target edge ACL for CloudFront's required us-east-1 control plane."""
    target = identities(profile)
    return {
        "AWSTemplateFormatVersion": "2010-09-09",
        "Description": "Staff CloudFront WAF; deploy in us-east-1",
        "Rules": template_rules(profile, edge=True),
        "Metadata": {"FitfinityProfile": target["profile_sha256"]},
        "Resources": {"EdgeAcl": waf("CLOUDFRONT", target["resource_prefix"] + "-login")},
        "Outputs": {"WebAclArn": {"Value": attr("EdgeAcl", "Arn")}},
    }
