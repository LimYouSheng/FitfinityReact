"""Scope one approved release job to the existing dedicated AWS roles."""

import json
import os
import subprocess
import time
import urllib.parse
import urllib.request
from contextlib import contextmanager

from deployment_profile import identities
from operator_checks import require

KEYS = ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN")
ROLES = {
    "image": ("AWS_IMAGE_ROLE_ARN", "image_role"),
    "hosting": ("AWS_HOSTING_ROLE_ARN", "hosting_role"),
    "probe": ("AWS_SCHEMA_PROBE_ROLE_ARN", "operator_role"),
    "upgrade": ("AWS_SCHEMA_UPGRADE_ROLE_ARN", "upgrade_operator_role"),
    "maintenance": ("AWS_MAINTENANCE_ROLE_ARN", "maintenance_role"),
    "journal": ("AWS_JOURNAL_ROLE_ARN", None),
}


def configured_roles(profile):
    """Reject missing or foreign role bindings before requesting any credentials."""
    target = identities(profile)
    result = {}
    for purpose, (variable, field) in ROLES.items():
        name = target[field] if field else profile["resource_prefix"] + "-github-journal"
        expected = f"arn:aws:iam::{profile['account']}:role/{name}"
        require(os.environ.get(variable) == expected, f"Configure the target's {variable}")
        result[purpose] = expected
    return result


class NoRedirect(urllib.request.HTTPRedirectHandler):
    """Keep the OIDC authorization header at its original endpoint."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise RuntimeError("OIDC endpoint redirected; credentials not forwarded")


def oidc_response(request):
    """Read the job token without forwarding its authorization to redirects."""
    return urllib.request.build_opener(NoRedirect()).open(request, timeout=20)


class Credentials:
    """Acquire short-lived OIDC credentials without changing IAM or exporting secrets."""

    def __init__(self, profile, *, clock=time.time):
        self.profile = profile
        self.roles = configured_roles(profile)
        self.clock = clock
        self.cache = {}

    def acquire(self, purpose):
        """Use the protected job's real OIDC identity, never another workflow's identity."""
        require(purpose in self.roles, "Unknown release role")
        cached = self.cache.get(purpose)
        if cached and self.clock() < cached[0]:
            return cached[1]
        url = os.environ["ACTIONS_ID_TOKEN_REQUEST_URL"]
        parsed = urllib.parse.urlsplit(url)
        require(parsed.scheme == "https" and parsed.hostname, "HTTPS OIDC endpoint required")
        query = urllib.parse.parse_qsl(parsed.query)
        query = [(key, value) for key, value in query if key != "audience"]
        query.append(("audience", "sts.amazonaws.com"))
        url = urllib.parse.urlunsplit(parsed._replace(query=urllib.parse.urlencode(query)))
        request = urllib.request.Request(
            url, headers={"Authorization": "Bearer " + os.environ["ACTIONS_ID_TOKEN_REQUEST_TOKEN"]}
        )
        with oidc_response(request) as response:
            token = json.loads(response.read(65537))["value"]
        require(isinstance(token, str) and 0 < len(token) <= 65536, "Invalid OIDC response")
        payload = {
            "RoleArn": self.roles[purpose],
            "RoleSessionName": f"fitfinity-{purpose}-{os.environ['GITHUB_RUN_ID']}",
            "WebIdentityToken": token,
            "DurationSeconds": 3600,
        }
        result = subprocess.run(
            [
                "aws",
                "sts",
                "assume-role-with-web-identity",
                "--cli-input-json",
                "file:///dev/stdin",
                "--region",
                self.profile["region"],
                "--output",
                "json",
                "--no-cli-pager",
            ],
            input=json.dumps(payload),
            text=True,
            capture_output=True,
            timeout=30,
            env={**os.environ, "AWS_MAX_ATTEMPTS": "1"},
        )
        require(result.returncode == 0, f"Unable to acquire the dedicated {purpose} role")
        value = json.loads(result.stdout)
        name = self.roles[purpose].rsplit("/", 1)[1]
        expected = f"arn:aws:sts::{self.profile['account']}:assumed-role/{name}/"
        require(
            value.get("AssumedRoleUser", {}).get("Arn", "").startswith(expected),
            "Role account differs",
        )
        credentials = value["Credentials"]
        values = dict(
            zip(
                KEYS,
                (
                    credentials["AccessKeyId"],
                    credentials["SecretAccessKey"],
                    credentials["SessionToken"],
                ),
                strict=True,
            )
        )
        self.cache[purpose] = (self.clock() + 3300, values)
        return values

    @contextmanager
    def use(self, purpose):
        """Restore the previous role after a nested journal write or stage operation."""
        previous = {key: os.environ.get(key) for key in KEYS}
        os.environ.update(self.acquire(purpose))
        try:
            yield
        finally:
            for key, value in previous.items():
                if value is None:
                    os.environ.pop(key, None)
                else:
                    os.environ[key] = value
