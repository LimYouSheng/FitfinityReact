"""Prepare device policy SQL and stage one private auth update for an approved deployment."""

import argparse
import json
import re
import uuid
from pathlib import Path

from delivery_setup import inspect
from deployment_profile import identities, load, unique_json
from operator_checks import require
from portable_hosting import socket_id


def device_policy(events):
    """Only allow existing event and recipient pairs, with no defaults for missing roles."""
    from app.alerts import EVENTS

    require(isinstance(events, dict) and events, "Choose approved events")
    for event, flags in events.items():
        require(
            event in EVENTS
            and isinstance(flags, dict)
            and flags
            and set(flags) <= set(EVENTS[event][0])
            and all(flag is True for flag in flags.values()),
            "Unexpected push event or recipient",
        )
    payload = json.dumps(events, sort_keys=True)
    require(re.fullmatch(r'[a-z_":{}, ]+', payload), "Invalid policy")
    return f"""\\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout = '3s';
DO $activate$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.alembic_version WHERE version_num = '20261220_0070') THEN
    RAISE EXCEPTION 'Review schema before first activation';
  END IF;
  UPDATE public.push_policy SET enabled = true, events = '{payload}'::jsonb
  WHERE singleton AND NOT enabled AND events = '{{}}'::jsonb;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Policy is no longer at initial defaults';
  END IF;
END
$activate$;
SELECT enabled, events FROM public.push_policy;
COMMIT;
"""


def auth_update(value, env, api, contact):
    """Keep existing login material intact and never replace a registered signing key."""
    from cryptography.hazmat.primitives.asymmetric import ec

    from app.web_push import WebPush, encode

    require(
        value["cognito_client_id"] == env["FITFINITY_COGNITO_CLIENT_ID"]
        and value["cognito_pool_id"] == env["FITFINITY_COGNITO_POOL_ID"]
        and value.get("auth_encryption_keys")
        and value.get("cognito_client_secret")
        and value.get("message_socket_api_id", api) == api
        and value.get("web_push_contact", contact) == contact,
        "Identity, socket or contact differs",
    )
    key = value.get("web_push_key")
    if "web_push_key" not in value:
        generated = ec.generate_private_key(ec.SECP256R1())
        key = encode(generated.private_numbers().private_value.to_bytes(32, "big"))
    WebPush(key, contact)
    return {**value, "message_socket_api_id": api, "web_push_key": key, "web_push_contact": contact}


def activate(client, profile, *, api, contact, version, operation):
    """Stage privately, then compare and swap AWSCURRENT. Never retry an uncertain write."""
    from app.managed_secrets import _AuthSecret

    socket_id({"message_socket_api_id": api})
    require(re.fullmatch("[0-9a-f]{32}", operation), "Use a new 32-character operation ID")
    target = identities(profile)
    report = inspect(profile, client, True)["report"]
    require(
        report["message_socket_api_id"] == api and not report["boundary_change_required"],
        "Verify the installed boundary and socket first",
    )
    fn = client("lambda").get_function_configuration(
        FunctionName=target["runtime_function"], Qualifier=target["runtime_alias"]
    )
    env = fn["Environment"]["Variables"]
    arn = env["FITFINITY_AUTH_SECRET_ARN"]
    root = f"arn:aws:secretsmanager:{target['region']}:{target['account']}:secret:"
    require(
        fn["Version"] == report["version"]
        and env.get("FITFINITY_AUTHENTICATOR_RECOVERY_ENABLED") == "true"
        and re.fullmatch(
            re.escape(root + profile["secret_prefix"] + "/auth-") + "[a-zA-Z0-9]{6}", arn
        ),
        "Verify the serving release and auth secret identity",
    )
    secrets = client("secretsmanager")
    current = secrets.get_secret_value(SecretId=arn, VersionId=version, VersionStage="AWSCURRENT")
    old = unique_json(current["SecretString"])
    new = auth_update(old, env, api, contact)
    _AuthSecret.model_validate(new)
    if new == old:
        return "Existing delivery settings match"
    stage = "FitfinityDelivery-" + operation
    meta = secrets.describe_secret(SecretId=arn)
    versions = meta["VersionIdsToStages"]
    require(
        not meta.get("RotationEnabled")
        and not meta.get("DeletedDate")
        and "AWSCURRENT" in versions[version]
        and operation not in versions
        and not any(
            label.startswith("FitfinityDelivery-") or label == "AWSPENDING"
            for labels in versions.values()
            for label in labels
        ),
        "Resolve existing rotation or delivery operation before activation",
    )
    staged = secrets.put_secret_value(
        SecretId=arn,
        SecretString=json.dumps(new),
        ClientRequestToken=operation,
        VersionStages=[stage],
    )
    require(staged["VersionId"] == operation, "Staged version mismatch")
    secrets.update_secret_version_stage(
        SecretId=arn,
        VersionStage="AWSCURRENT",
        MoveToVersionId=operation,
        RemoveFromVersionId=version,
    )
    active = secrets.get_secret_value(SecretId=arn, VersionId=operation, VersionStage="AWSCURRENT")
    require(unique_json(active["SecretString"]) == new, "Active secret differs")
    secrets.update_secret_version_stage(
        SecretId=arn, VersionStage=stage, RemoveFromVersionId=operation
    )
    return "Private settings installed. Refresh the serving processes and verify delivery."


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="mode", required=True)
    sub.add_parser("policy-sql").add_argument("approved_events", type=Path)
    sub.add_parser("operation-id")
    apply = sub.add_parser("apply-private-settings")
    for field in ("profile", "api", "contact", "version", "operation"):
        apply.add_argument("--" + field, required=True)
    args = parser.parse_args()
    if args.mode == "operation-id":
        print(uuid.uuid4().hex)
    elif args.mode == "policy-sql":
        print(device_policy(unique_json(args.approved_events.read_text())))
    else:
        import boto3
        from botocore.config import Config

        profile = load(args.profile)
        config = Config(ignore_configured_endpoint_urls=True, retries={"total_max_attempts": 1})

        def client(service):
            return boto3.client(service, region_name=profile["region"], config=config)

        print(
            activate(
                client,
                profile,
                api=args.api,
                contact=args.contact,
                version=args.version,
                operation=args.operation,
            )
        )


if __name__ == "__main__":
    try:
        main()
    except Exception:
        raise SystemExit(
            "Stopped. Inspect the current and staged version IDs privately before any retry."
        ) from None
