"""Inspect probe invocation authorization without worker execution or journal mutations."""

import json
import os
from pathlib import Path

from deployment_profile import identities, load
from operator_checks import require
from operator_errors import OperatorFailure, safe_reason
from schema_probe_operator import aws


def diagnose(profile, call, persist):
    """Bind the live caller before one payload-free DryRun; never retry or collect SQL."""
    target = identities(profile)
    result = {"state": "checking", "worker_executed": False}
    try:
        identity = call("sts", "get-caller-identity", {})
        prefix = f"arn:aws:sts::{target['account']}:assumed-role/{target['operator_role']}/"
        require(
            identity.get("Account") == target["account"]
            and identity.get("Arn", "").startswith(prefix),
            "Wrong diagnostic account or role",
        )
        result["caller_role"] = target["operator_role"]
        result["caller_arn"] = identity["Arn"]
        function = call(
            "lambda", "get-function-configuration", {"FunctionName": target["probe_name"]}
        )
        require(
            function.get("FunctionArn")
            == (
                f"arn:aws:lambda:{target['region']}:{target['account']}:"
                f"function:{target['probe_name']}"
            ),
            "Wrong diagnostic function",
        )
        result["function_active"] = function.get("State") == "Active"
        result["update_successful"] = function.get("LastUpdateStatus") == "Successful"
        result["state"] = "dry_run_requested"
        persist(dict(result))
        response = call(
            "lambda",
            "invoke",
            {"FunctionName": target["probe_name"], "InvocationType": "DryRun", "LogType": "None"},
        )
        require(response.get("StatusCode") == 204, "Unexpected Lambda DryRun response")
        result["state"] = "dry_run_allowed"
    except Exception as error:
        result.update(state="diagnostic_failed", reason=safe_reason(error))
        if isinstance(error, OperatorFailure) and error.evidence:
            result["invocation_failure"] = error.evidence
    persist(dict(result))
    return result


def main():
    """Write a separate diagnostic receipt, never the coordinator's remote journal."""
    profile = load(os.environ["DEPLOYMENT_PROFILE"])
    path = Path(os.environ["RUNNER_TEMP"]) / "schema-probe-receipt.json"
    require(not path.exists(), "Existing diagnostic receipt refused")
    result = diagnose(
        profile,
        lambda service, operation, values: aws(service, operation, values, profile=profile),
        lambda value: path.write_text(json.dumps(value, indent=2) + "\n"),
    )
    print(json.dumps(result))
    return 0 if result["state"] == "dry_run_allowed" else 1


if __name__ == "__main__":
    raise SystemExit(main())
