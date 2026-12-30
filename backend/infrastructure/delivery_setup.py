"""Prepare private delivery change sets from the serving deployment without sending mail."""

import argparse
import json
import os
import re
from copy import deepcopy
from pathlib import Path

from deployment_profile import identities, load
from email_deployment import hosting_values
from message_socket_stack import template as socket_template
from operator_checks import require
from portable_hosting import publisher_statement, socket_id
from release_features import boundary_arn, prepare
from release_observation import digest


def literal_message(message, origin):
    """Installed pools with literal links have no portal parameter or conditions."""
    html, mappings = message["Fn::Sub"]
    require(set(mappings) == {"PortalHost"}, "Review new email substitutions")
    return html.replace("${PortalHost}", origin.removeprefix("https://"))


def invitation(installed, origin):
    """Retain the installed pool, parameters, client and URL, changing only invitation copy."""
    require(re.fullmatch(r"https://[a-z0-9.-]+", origin), "Single HTTPS portal origin required")
    source = json.loads(Path(__file__).with_name("cognito.json").read_text())
    destination = deepcopy(installed)

    def field(template):
        pool = template["Resources"]["StaffPool"]
        require(pool["Type"] == "AWS::Cognito::UserPool", "Unexpected staff pool")
        return pool["Properties"]["AdminCreateUserConfig"]

    value = field(source)["InviteMessageTemplate"]["Fn::If"][1]
    current = field(destination)["InviteMessageTemplate"]
    if "Fn::If" in current:
        require(current["Fn::If"][0] == "HasStaffPortalUrl", "Unexpected portal condition")
        current = current["Fn::If"][1]
        replacement = value["EmailMessage"]
    else:
        body = current["EmailMessage"]
        urls = re.findall(r'href="(https://[^"]+)"', body)
        portals = {link for link in urls if link in (origin, origin + "/")}
        require(len(portals) == 1, "Installed invitation must match the serving portal")
        html = literal_message(value["EmailMessage"], origin)
        replacement = html.replace("${StaffPortalUrl}", portals.pop())
    require(current["EmailSubject"] == value["EmailSubject"], "Review changed invitation subject")
    current["EmailMessage"] = replacement
    return destination


def branded_email_templates(candidate, origin):
    """Separate review artifact for invitation and verification code mail together."""
    source = json.loads(Path(__file__).with_name("cognito.json").read_text())
    desired = source["Resources"]["StaffPool"]["Properties"]["VerificationMessageTemplate"]
    result = deepcopy(candidate)
    pool = result["Resources"]["StaffPool"]["Properties"]
    current = pool.setdefault("VerificationMessageTemplate", {})
    require(
        current.get("DefaultEmailOption", "CONFIRM_WITH_CODE") == "CONFIRM_WITH_CODE"
        and not any("ByLink" in key for key in current)
        and not {"EmailVerificationMessage", "EmailVerificationSubject"}.intersection(pool),
        "Review existing link or legacy verification settings separately",
    )
    template = pool["AdminCreateUserConfig"]["InviteMessageTemplate"]
    if "Fn::If" not in template:
        require(re.fullmatch(r"https://[a-z0-9.-]+", origin), "Single HTTPS portal origin required")
        condition, message, _ = desired["EmailMessage"]["Fn::If"]
        require(condition == "HasStaffPortalUrl", "Unexpected verification condition")
        desired["EmailMessage"] = literal_message(message, origin)
    current.update(desired)
    return result


def socket_binding(stack, profile, origin):
    """Bind outputs to the named live stack, target, role and current portal."""
    prefix = profile["resource_prefix"]
    params = {item["ParameterKey"]: item["ParameterValue"] for item in stack["Parameters"]}
    require(
        stack["StackName"] == prefix + "-messages"
        and stack["StackStatus"] in {"CREATE_COMPLETE", "UPDATE_COMPLETE"}
        and params == {"PortalOrigin": origin, "RuntimeRoleName": prefix + "-hosting-api"},
        "Live stack, role or portal differs",
    )
    out = {row["OutputKey"]: row["OutputValue"] for row in stack["Outputs"]}
    api = socket_id({"message_socket_api_id": out["MessageSocketApiId"]})
    require(
        out["PublisherTableArn"] == publisher_statement(profile, api)["Resource"],
        "Live table must match this target and API",
    )
    return api


def reviewed_boundary(profile, installed, owner, api):
    """Compute the exact external owner update using the current application settings."""
    values = hosting_values(installed, profile, None)
    require(
        installed["Resources"]["ApiRole"]["Properties"]["PermissionsBoundary"]
        == boundary_arn(profile),
        "This external policy step requires a separate boundary owner",
    )
    result = prepare(
        installed,
        {**values, "message_socket_api_id": api},
        profile=profile,
        boundary_template=owner,
        boundary_template_sha256=digest(owner),
    )
    return result["boundary_candidate_template"]


def verified_recipients(ses, recipients):
    """Return counts only. Exact addresses and verified domains are separate SES identities."""
    if not recipients:
        return "unchecked"
    require(
        all(re.fullmatch(r"[^@\s]+@[^@\s]+", address) for address in recipients),
        "Invalid recipient list",
    )
    identities = {
        item["IdentityName"]
        for page in ses.get_paginator("list_email_identities").paginate()
        for item in page["EmailIdentities"]
        if item.get("VerificationStatus") == "SUCCESS" and item.get("SendingEnabled")
    }
    missing = sum(
        address not in identities and address.split("@")[1].lower() not in identities
        for address in recipients
    )
    return {"total": len(recipients), "unverified": missing}


def inspect(profile, client, with_stack=False, recipients=()):
    """Read only metadata and reviewed templates. Keep portal configuration private."""
    target = identities(profile)
    prefix = target["resource_prefix"]
    require(client("sts").get_caller_identity()["Account"] == target["account"], "Wrong account")
    cf = client("cloudformation")
    fn = client("lambda").get_function_configuration(
        FunctionName=target["runtime_function"], Qualifier=target["runtime_alias"]
    )
    role = prefix + "-hosting-api"
    require(
        fn["Role"] == f"arn:aws:iam::{target['account']}:role/{role}"
        and fn["State"] == "Active"
        and fn["Version"].isdigit(),
        "Unexpected serving role or version",
    )
    env = fn["Environment"]["Variables"]
    (origin,) = json.loads(env["FITFINITY_AUTH_ORIGINS"])

    def original(name):
        response = cf.get_template(StackName=name, TemplateStage="Original")["TemplateBody"]
        return json.loads(response) if isinstance(response, str) else response

    pool = prefix + "-cognito"
    resource = cf.describe_stack_resource(StackName=pool, LogicalResourceId="StaffPool")
    require(
        resource["StackResourceDetail"]["PhysicalResourceId"] == env["FITFINITY_COGNITO_POOL_ID"],
        "Unexpected portal user pool",
    )
    installed = original(pool)
    candidate = invitation(installed, origin)
    branded = branded_email_templates(candidate, origin)
    ses = client("sesv2")
    account = ses.get_account()
    identity = env["FITFINITY_EMAIL_IDENTITY_ARN"].split(":identity/")[1]
    sender = ses.get_email_identity(EmailIdentity=identity)
    schedule = cf.describe_stack_resource(
        StackName=prefix + "-email-dispatch", LogicalResourceId="Schedule"
    )
    rule = client("events").describe_rule(
        Name=schedule["StackResourceDetail"]["PhysicalResourceId"]
    )
    report = {
        "version": fn["Version"],
        "cognito_template_change_required": installed != candidate,
        "cognito_branded_email_change_required": installed != branded,
        "ses_recipients": verified_recipients(ses, recipients),
        "ses_sending": account["SendingEnabled"],
        "ses_production": account["ProductionAccessEnabled"],
        "ses_sender_verified": sender["VerifiedForSendingStatus"],
        "ses_dispatch_schedule": rule["State"],
        "ses_dispatch_interval": rule.get("ScheduleExpression"),
        "ses_queue": "requires private database check",
        "email_flag": env.get("FITFINITY_TRANSACTIONAL_EMAIL_ENABLED") == "true",
        "websocket": "unchecked",
        "dynamodb": "unchecked",
        "web_push": "verify private configuration, policy, consent and receipt separately",
        "delivery": "unverified",
    }
    files = {
        "invitation": candidate,
        "branded-email": branded,
        "messages": socket_template(),
        "parameters": [
            {"ParameterKey": "PortalOrigin", "ParameterValue": origin},
            {"ParameterKey": "RuntimeRoleName", "ParameterValue": role},
        ],
        "report": report,
    }
    if with_stack:
        name = prefix + "-messages"
        (stack,) = cf.describe_stacks(StackName=name)["Stacks"]
        api = socket_binding(stack, profile, origin)
        require(original(name) == files["messages"], "Installed stack template differs")
        gateway = client("apigatewayv2")
        require(gateway.get_api(ApiId=api)["ProtocolType"] == "WEBSOCKET", "Expected WebSocket")
        stage = gateway.get_stage(ApiId=api, StageName="live")
        table = "fitfinity-live-" + api
        dynamo = client("dynamodb")
        status = dynamo.describe_table(TableName=table)["Table"]
        ttl = dynamo.describe_time_to_live(TableName=table)["TimeToLiveDescription"]
        require(
            stage.get("AutoDeploy") is True
            and stage.get("DeploymentId")
            and status["TableStatus"] == "ACTIVE"
            and status["BillingModeSummary"]["BillingMode"] == "PAY_PER_REQUEST"
            and status["StreamSpecification"]
            == {"StreamEnabled": True, "StreamViewType": "NEW_IMAGE"}
            and ttl == {"AttributeName": "expires", "TimeToLiveStatus": "ENABLED"},
            "Stage, stream, billing or expiry is not ready",
        )
        handler = client("lambda").get_function_configuration(FunctionName=table)
        settings = handler["Environment"]["Variables"]
        require(
            handler["State"] == "Active"
            and settings["TABLE"] == table
            and settings["PORTAL_ORIGIN"] == origin
            and settings["API_ID"] == api,
            "Inactive or misbound handler",
        )
        mapping = client("lambda").list_event_source_mappings(
            EventSourceArn=status["LatestStreamArn"], FunctionName=table
        )
        require(
            not mapping.get("NextMarker")
            and len(mapping["EventSourceMappings"]) == 1
            and mapping["EventSourceMappings"][0]["State"] == "Enabled",
            "Expected one active stream trigger",
        )
        report.update(
            websocket="live stage",
            dynamodb="active, stream and TTL enabled",
            handler="active with one enabled trigger",
        )
        hosting = original(target["hosting_stack"])
        owner = original(prefix + "-github-hosting")
        destination = reviewed_boundary(profile, hosting, owner, api)
        files["boundary"] = destination
        report.update(
            message_socket_api_id=api,
            boundary_change_required=owner != destination,
            installed_template_sha256=digest(owner),
            planned_template_sha256=digest(destination),
        )
    return files


def release_summary(value):
    """Show declared scope without inferring provider acceptance or exposing addresses."""
    live = (
        "Requested, requires IAM verification"
        if value.get("message_socket_api_id")
        else "No activation requested"
    )
    mail = "Requested" if value.get("email") else "No activation requested"
    return (
        "\n### Delivery scope\n\n"
        "| Channel | Release configuration | Separate verification |\n"
        "|---|---|---|\n"
        "| Cognito invitations | Separate pool update | Verify one entry and real invitation |\n"
        f"| Live SES email | {mail} | Sender, sandbox, recipient, queue and inbox |\n"
        f"| DynamoDB | {live} | TTL, stream, publisher and trigger |\n"
        f"| WebSocket | {live} | Live stage and authenticated refresh |\n"
        "| Web Push | Unverified | Signing key, role policy, opt-in and receipt |\n\n"
        "A successful app rollout alone cannot establish message delivery.\n"
    )


def main():
    """Produce private review inputs without changing cloud resources."""
    import boto3
    from botocore.config import Config

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--profile", required=True)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--with-stack", action="store_true")
    parser.add_argument("--recipients", type=Path)
    args = parser.parse_args()
    profile = load(args.profile)
    os.umask(0o077)
    args.output.mkdir(mode=0o700)

    def client(service):
        return boto3.client(
            service,
            region_name=profile["region"],
            config=Config(ignore_configured_endpoint_urls=True),
        )

    recipients = args.recipients.read_text().splitlines() if args.recipients else ()
    files = inspect(profile, client, args.with_stack, recipients)
    for name, value in files.items():
        with (args.output / (name + ".json")).open("x") as stream:
            json.dump(value, stream, indent=2)
    print(json.dumps(files["report"], indent=2))


if __name__ == "__main__":
    try:
        main()
    except Exception:
        raise SystemExit(
            "Delivery review failed. Check account, installed templates and stack state."
        ) from None
