"""Review and finish an already resumed inline release; never deploy or delete workers."""

import argparse
import json
import os
import time
from pathlib import Path

from completion_observation import observe, receipt
from deployment_journal import release_store
from deployment_profile import load
from operator_checks import require
from operator_errors import PROVIDER_ERRORS, OperatorFailure, safe_reason
from release_completion import apply, prepare
from release_record import ReleaseRecord, identity
from release_recovery import claim_key
from release_retirement import digest
from retirement_operator import github


def provider(profile):
    """Allow only recovery reads and removal of two maintenance ownership tags."""
    import boto3
    from botocore.config import Config
    from botocore.exceptions import ConnectTimeoutError, ReadTimeoutError

    session = boto3.Session(region_name=profile["region"])
    config = Config(
        retries={"total_max_attempts": 1},
        connect_timeout=10,
        read_timeout=30,
        ignore_configured_endpoint_urls=True,
    )
    clients = {}
    allowed = {
        ("sts", "get_caller_identity"),
        ("lambda", "get_function"),
        ("lambda", "get_alias"),
        ("lambda", "get_function_concurrency"),
        ("cloudformation", "describe_stacks"),
        ("cloudformation", "get_template"),
        ("cloudformation", "list_stacks"),
        ("cloudfront", "get_distribution"),
    }

    def call(service, operation, values):
        if (service, operation) == ("lambda", "untag_resource"):
            from deployment_profile import identities

            target = identities(profile)
            require(
                values
                == {
                    "Resource": (
                        f"arn:aws:lambda:{target['region']}:{target['account']}:function:"
                        + target["runtime_function"]
                    ),
                    "TagKeys": ["FitfinityMaintenance", "FitfinitySnapshot"],
                },
                "Unreviewed provider mutation",
            )
        else:
            require((service, operation) in allowed, "Unreviewed provider operation")
        if service not in clients:
            clients[service] = session.client(service, config=config)
        try:
            return getattr(clients[service], operation)(**values)
        except (ConnectTimeoutError, ReadTimeoutError):
            raise OperatorFailure(
                f"Completion AWS {service}/{operation} timed out; inspect retained intent"
            ) from None
        except Exception as error:
            detail = getattr(error, "response", {}).get("Error", {})
            code = detail.get("Code")
            safe_code = code if code in PROVIDER_ERRORS else "UnknownProviderError"
            raise OperatorFailure(
                f"Completion AWS {service}/{operation} failed; code={safe_code}"
            ) from None

    return call


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--profile", required=True)
    parser.add_argument("--mode", choices=("prepare", "apply"), required=True)
    parser.add_argument("--review", type=Path, required=True)
    parser.add_argument("--run-id", type=int)
    parser.add_argument("--sequence", type=int)
    parser.add_argument("--journal-sha256")
    parser.add_argument("--sha256")
    args = parser.parse_args()
    os.umask(0o077)
    profile = load(args.profile)
    read, write = release_store(profile)
    claim, etag = read(claim_key(profile))
    require(
        claim.get("schema_version") == 1
        and claim["identity"] == identity(profile, claim["identity"]["source_sha"]),
        "Target claim differs",
    )
    record = ReleaseRecord(profile, claim["identity"]["source_sha"], read, write)
    record.refresh()
    aws = provider(profile)
    if args.mode == "prepare":
        require(
            args.sha256 is None
            and args.run_id
            and args.sequence is not None
            and args.journal_sha256,
            "Exact reviewed journal anchor required",
        )
        anchor = {"run_id": args.run_id, "sequence": args.sequence, "sha256": args.journal_sha256}
        original = receipt(profile, anchor, github, record=record.value)
        observed = observe(record.value, profile, original, github, aws)
        plan = prepare(
            record.value, profile, original, anchor, observed, etag, record.etag, time.time()
        )
        with args.review.open("x") as output:
            json.dump(plan, output, indent=2)
        print(
            json.dumps(
                {
                    "state": "prepared_only",
                    "sha256": digest(plan),
                    "expires_at": plan["expires_at"],
                    "review": str(args.review),
                }
            )
        )
    else:
        require(
            args.sha256
            and args.run_id is None
            and args.sequence is None
            and args.journal_sha256 is None,
            "Apply uses only the saved review and its digest",
        )
        plan = json.loads(args.review.read_text())

        def observed():
            original = receipt(profile, plan["anchor"], github, record=record.value)
            return observe(record.value, profile, original, github, aws)

        result = apply(
            record, plan, args.sha256, lambda: read(claim_key(profile)), observed, aws, time.time
        )
        print(json.dumps(result))


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        raise SystemExit(
            "STOP: "
            + safe_reason(error)
            + "; retain the review and inspect original intent before retrying"
        ) from None
