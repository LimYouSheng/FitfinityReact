"""Validated environment or mounted-secret configuration; no bundled production secrets."""

import base64
import os
import re
from typing import Literal
from urllib.parse import urlsplit

from pydantic import Field, SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy.engine import make_url

from app.managed_secrets import ConfigurationError, DatabasePurpose, managed_values

MAX_STAFF_SESSION_HOURS = 3650 * 24


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="FITFINITY_", extra="forbid", hide_input_in_errors=True
    )

    aws_region: str = "ap-southeast-1"
    environment: Literal["local", "test", "staging", "production"] = "local"
    database_url: SecretStr
    allowed_hosts: list[str] = ["localhost", "127.0.0.1", "testserver", "api"]
    root_path: str = ""
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR"] = "INFO"
    db_pool_size: int = Field(default=1, ge=1, le=10)
    db_pool_timeout_seconds: int = Field(default=5, ge=1, le=30)
    db_pool_recycle_seconds: int = Field(default=60, ge=10, le=300)
    db_connect_timeout_seconds: int = Field(default=5, ge=1, le=30)
    db_statement_timeout_ms: int = Field(default=5000, ge=100, le=30000)

    web_push_key: SecretStr | None = Field(default=None, repr=False)
    web_push_contact: str = ""
    message_socket_api_id: str = ""
    transactional_email_enabled: bool = False
    trainer_email_verification_enabled: bool = False
    email_sender: str = ""
    email_configuration_set: str = ""
    email_dispatch_secret_arn: str = Field(default="", repr=False)

    auth_enabled: bool = False
    cognito_pool_id: str = ""
    cognito_client_id: str = ""
    cognito_client_secret: SecretStr | None = Field(default=None, repr=False)
    auth_encryption_keys: list[SecretStr] = Field(default_factory=list, repr=False)
    auth_origins: list[str] = []
    auth_cookie_secure: bool = True
    daily_mfa_enabled: bool = False
    authenticator_recovery_enabled: bool = False
    staff_email_corrections_enabled: bool = False
    staff_invitations_enabled: bool = False
    staff_portal_url: str = ""
    media_enabled: bool = False
    media_bucket: str = ""
    auth_session_hours: int = Field(default=24, ge=1, le=MAX_STAFF_SESSION_HOURS)

    @property
    def cognito_issuer(self):
        return f"https://cognito-idp.{self.aws_region}.amazonaws.com/{self.cognito_pool_id}"

    @property
    def session_cookie(self):
        return "__Host-fitfinity-session" if self.auth_cookie_secure else "fitfinity-session-local"

    @property
    def flow_cookie(self):
        return "__Host-fitfinity-flow" if self.auth_cookie_secure else "fitfinity-flow-local"

    @model_validator(mode="after")
    def validate_deployment(self):
        if self.message_socket_api_id and not re.fullmatch(
            "[a-z0-9]{10}", self.message_socket_api_id
        ):
            raise ValueError("Invalid message WebSocket API ID")
        if self.authenticator_recovery_enabled and not (
            self.daily_mfa_enabled
            and self.staff_invitations_enabled
            and self.transactional_email_enabled
        ):
            raise ValueError("Authenticator recovery requires daily MFA, invitations and email")
        if self.auth_session_hours > 24 and not self.daily_mfa_enabled:
            raise ValueError("Sessions longer than 24 hours require daily MFA enforcement")
        if not re.fullmatch(r"(?:af|ap|ca|eu|il|me|mx|sa|us)-[a-z]+-[1-9]", self.aws_region):
            raise ValueError("Configure a commercial AWS region")
        if self.trainer_email_verification_enabled and not self.transactional_email_enabled:
            raise ValueError("Trainer verification requires transactional email")
        if self.transactional_email_enabled:
            if not re.fullmatch(r"[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+", self.email_sender):
                raise ValueError("Transactional email requires a verified sender address")
            if not re.fullmatch(
                rf"arn:aws:secretsmanager:{re.escape(self.aws_region)}:[0-9]{{12}}:secret:[A-Za-z0-9/_+=.@-]+",
                self.email_dispatch_secret_arn,
            ):
                raise ValueError("Transactional email requires a dedicated dispatch secret")
            if self.email_configuration_set and not re.fullmatch(
                r"[A-Za-z0-9_-]{1,64}", self.email_configuration_set
            ):
                raise ValueError("Invalid SES configuration set")
        if self.media_enabled and not re.fullmatch(
            r"[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]", self.media_bucket
        ):
            raise ValueError("Protected media requires an explicitly configured private bucket")
        try:
            url = make_url(self.database_url.get_secret_value())
        except Exception:
            raise ValueError("A valid PostgreSQL connection URL is required") from None
        if url.drivername != "postgresql+psycopg" or not url.database or not url.username:
            raise ValueError("Use a named PostgreSQL database and postgresql+psycopg driver")
        if not self.allowed_hosts or any(
            not host or "/" in host or ":" in host for host in self.allowed_hosts
        ):
            raise ValueError("Configure nonempty host names without schemes or ports")
        if self.root_path and (
            not self.root_path.startswith("/")
            or self.root_path.endswith("/")
            or any(char in self.root_path for char in "?#\r\n")
        ):
            raise ValueError("root_path must be empty or a path such as /staff-api")
        if self.environment in {"staging", "production"}:
            if url.query.get("sslmode") != "verify-full":
                raise ValueError("Staging/production database TLS must use sslmode=verify-full")
            if "allowed_hosts" not in self.model_fields_set or any(
                "*" in host for host in self.allowed_hosts
            ):
                raise ValueError("Staging/production requires explicit allowed hosts")
        if self.auth_enabled:
            if not re.fullmatch(
                rf"{re.escape(self.aws_region)}_[A-Za-z0-9]{{1,64}}", self.cognito_pool_id
            ):
                raise ValueError("Configure the staff Cognito pool in the selected AWS region")
            if not re.fullmatch(r"[A-Za-z0-9]{1,128}", self.cognito_client_id):
                raise ValueError("Configure the staff Cognito app client")
            if not self.cognito_client_secret or not re.fullmatch(
                r"[A-Za-z0-9_+]{24,64}", self.cognito_client_secret.get_secret_value()
            ):
                raise ValueError("A confidential Cognito app client is required")
            if not 1 <= len(self.auth_encryption_keys) <= 3:
                raise ValueError("Configure one to three authentication encryption keys")
            for key in self.auth_encryption_keys:
                try:
                    decoded = base64.b64decode(
                        key.get_secret_value(), altchars=b"-_", validate=True
                    )
                except Exception:
                    raise ValueError("Authentication keys must encode 32 random bytes") from None
                if len(decoded) != 32:
                    raise ValueError("Authentication keys must encode 32 random bytes")
            if not self.auth_origins:
                raise ValueError("Authentication requires exact trusted browser origins")
            for origin in self.auth_origins:
                parsed = urlsplit(origin)
                local = self.environment in {"local", "test"} and parsed.hostname in {
                    "localhost",
                    "127.0.0.1",
                    "testserver",
                }
                if (
                    parsed.scheme not in {"https", "http"}
                    or (parsed.scheme != "https" and not local)
                    or not parsed.netloc
                    or parsed.username
                    or parsed.password
                    or parsed.path
                    or parsed.query
                    or parsed.fragment
                    or "*" in origin
                ):
                    raise ValueError("Configure exact HTTPS origins without paths or wildcards")
            if not self.auth_cookie_secure and self.environment not in {"local", "test"}:
                raise ValueError("Deployed authentication cookies must be Secure")
        if self.staff_invitations_enabled:
            portal = urlsplit(self.staff_portal_url)
            origin = f"{portal.scheme}://{portal.netloc}"
            if (
                not self.auth_enabled
                or portal.scheme != "https"
                or origin not in self.auth_origins
                or portal.query
                or portal.fragment
                or portal.username
                or portal.password
                or any(c in self.staff_portal_url for c in '<>"\\\r\n')
            ):
                raise ValueError("Invitations require the trusted HTTPS staff portal URL")
        return self


def load_settings(*, purpose: DatabasePurpose = "runtime") -> Settings:
    """Resolve once at startup; explicit AWS mode never falls back to local credentials."""
    values = managed_values(purpose)
    if purpose == "migration":
        values["staff_invitations_enabled"] = False
        values["authenticator_recovery_enabled"] = False
    try:
        return Settings(**values, _secrets_dir=os.getenv("FITFINITY_SECRETS_DIR"))
    except Exception:
        # Do not expose Pydantic input dictionaries containing provider secret material.
        if values:
            raise ConfigurationError("Managed deployment settings are invalid") from None
        raise
