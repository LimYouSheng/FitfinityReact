"""Scope one approved release job to the existing dedicated AWS roles."""

import os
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


class Credentials:
    """Scope credentials acquired by the pinned Action within this protected job step."""

    def __init__(self, profile):
        self.roles = configured_roles(profile)
        self.stage_role = os.environ.get("FITFINITY_STAGE_ROLE")
        require(self.stage_role in self.roles, "Authenticated release stage role required")
        require(
            os.environ.get("FITFINITY_STAGE_ACCOUNT") == profile["account"]
            and os.environ.get("FITFINITY_JOURNAL_ACCOUNT") == profile["account"],
            "Authenticated role account differs",
        )
        self.values = {
            self.stage_role: {key: os.environ.get(key, "") for key in KEYS},
            "journal": {key: os.environ.get("FITFINITY_JOURNAL_" + key, "") for key in KEYS},
        }
        require(
            all(value for values in self.values.values() for value in values.values()),
            "Authenticated release credentials missing",
        )

    def acquire(self, purpose):
        """Never request tokens, chain roles or manufacture a second approval."""
        require(purpose in self.values, "Role was not authenticated for this release step")
        return self.values[purpose]

    @contextmanager
    def use(self, purpose):
        """Restore stage credentials after nested journal writes, including failures."""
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
