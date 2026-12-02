"""Keep safe summaries and separately redacted Lambda service-error evidence."""

import json
import os
import re
import subprocess

from operator_checks import OperatorCheckError

PROVIDER_ERRORS = frozenset(
    {
        "AccessDenied",
        "NoSuchBucket",
        "PreconditionFailed",
        "ConditionalRequestConflict",
        "RequestTimeout",
        "ValidationError",
        "ChangeSetNotFound",
        "Throttling",
        "ThrottlingException",
        "ExpiredToken",
        "ScanNotFoundException",
        "ImageNotFoundException",
        "RepositoryNotFoundException",
        "AccessDeniedException",
        "ExpiredTokenException",
        "InvalidClientTokenId",
        "UnrecognizedClientException",
        "ResourceNotFoundException",
        "ResourceConflictException",
        "ResourceNotReadyException",
        "TooManyRequestsException",
        "InvalidRequestContentException",
        "InvalidParameterValueException",
        "InvalidRuntimeException",
        "InvalidZipFileException",
        "InvalidSecurityGroupIDException",
        "InvalidSubnetIDException",
        "EC2AccessDeniedException",
        "EC2ThrottledException",
        "EC2UnexpectedException",
        "ENILimitReachedException",
        "SubnetIPAddressLimitReachedException",
        "EFSIOException",
        "EFSMountConnectivityException",
        "EFSMountFailureException",
        "EFSMountTimeoutException",
        "KMSAccessDeniedException",
        "KMSDisabledException",
        "KMSInvalidStateException",
        "KMSNotFoundException",
        "SnapStartException",
        "SnapStartNotReadyException",
        "SnapStartTimeoutException",
        "ServiceException",
        "RequestTooLargeException",
        "UnsupportedMediaTypeException",
    }
)


def failure_code(stderr):
    """Return only static diagnostic labels; never copy provider messages or unknown tokens."""
    try:
        structured = json.loads(stderr)
    except (ValueError, TypeError):
        structured = None
    if isinstance(structured, dict) and isinstance(structured.get("Code"), str):
        if structured["Code"] == "ParamValidation":
            return "CliParameterValidation"
        return (
            structured["Code"] if structured["Code"] in PROVIDER_ERRORS else "UnknownProviderError"
        )
    match = re.search(
        r"An error occurred \(([A-Za-z0-9]+)\) when calling the [A-Za-z0-9]+ operation",
        stderr,
    )
    if match:
        return next((code for code in PROVIDER_ERRORS if code == match[1]), "UnknownProviderError")
    if "Parameter validation failed:" in stderr or "An error occurred (ParamValidation):" in stderr:
        return "CliParameterValidation"
    if "Error parsing parameter" in stderr or "Unknown options:" in stderr:
        return "CliArgumentError"
    return "UnclassifiedCliFailure"


def denial_detail(stderr):
    """Classify known AWS denial explanations without retaining provider-controlled text."""
    if failure_code(stderr) not in {"AccessDenied", "AccessDeniedException"}:
        return "not_access_denial"
    message = stderr.lower()
    for phrase, label in (
        ("lambda does not have permission to access the ecr image", "lambda_ecr_image_access"),
        ("explicit deny in a service control policy", "service_control_explicit_deny"),
        ("no service control policy allows", "service_control_missing_allow"),
        ("explicit deny in a permissions boundary", "boundary_explicit_deny"),
        ("no permissions boundary allows", "boundary_missing_allow"),
        ("explicit deny in a session policy", "session_explicit_deny"),
        ("no session policy allows", "session_missing_allow"),
        ("explicit deny in an identity-based policy", "identity_explicit_deny"),
        ("no identity-based policy allows", "identity_missing_allow"),
        ("explicit deny in a resource-based policy", "resource_explicit_deny"),
        ("no resource-based policy allows", "resource_missing_allow"),
        ("explicit deny in a vpc endpoint policy", "endpoint_explicit_deny"),
        ("no vpc endpoint policy allows", "endpoint_missing_allow"),
    ):
        if phrase in message:
            return label
    return "unclassified_access_denial"


class OperatorFailure(RuntimeError):
    """Keep a safe summary and optional separately redacted invocation evidence."""

    def __init__(self, message, *, evidence=None):
        super().__init__(message)
        self.evidence = evidence


def invocation_failure_evidence(stderr, exit_status, *, timestamp, function):
    """Retain the Invoke service explanation, excluding CLI debug and credential material."""
    try:
        structured = json.loads(stderr)
    except (ValueError, TypeError):
        structured = None
    if isinstance(structured, dict) and isinstance(structured.get("Code"), str):
        message = structured.get("Message")
        message = message if isinstance(message, str) else None
    else:
        # Older CLIs ignore AWS_CLI_ERROR_FORMAT; accept only the service-error line.
        match = re.match(
            r"(?:aws: \[ERROR\]: )?An error occurred \(([A-Za-z0-9]+)\) "
            r"when calling the Invoke operation: ([^\r\n]*)",
            stderr.lstrip(),
        )
        message = match[2].strip() if match else None
    if exit_status != 254:
        message = None
    request = re.search(r"(?i)request[ -]?id[:= ]+([a-f0-9-]{36})\b", message or "")
    if message is not None:
        # Only the service error is retained, never stdout, commands, payloads or debug logs.
        for name, value in os.environ.items():
            if len(value) >= 4 and any(
                part in name.upper()
                for part in (
                    "SECRET",
                    "TOKEN",
                    "PASSWORD",
                    "ACCESS_KEY",
                    "CREDENTIAL",
                )
            ):
                message = message.replace(value, "[REDACTED]")
        message = re.sub(r"(?i)(https?://)[^\s/@]+:[^\s/@]+@", r"\1[REDACTED]@", message)
        message = re.sub(
            r"(?i)[\"']?\bAuthorization[\"']?\s*[:=].*", "Authorization=[REDACTED]", message
        )
        message = re.sub(r"(?i)\bBearer\s+\S+", "Bearer [REDACTED]", message)
        message = re.sub(
            r"(?i)([?&](?:X-Amz-[^=\s]+|token|signature|password)=)[^&#\s]*",
            r"\1[REDACTED]",
            message,
        )
        message = re.sub(
            r"(?i)[\"']?\b(password|secret|token|credential|signature|"
            r"aws_access_key_id|aws_secret_access_key|aws_session_token)[\"']?"
            r"\s*[:=]\s*(?:\"[^\"]*\"|'[^']*'|[^\s,;]+)",
            r"\1=[REDACTED]",
            message,
        )
        message = re.sub(r"\b(?:AKIA|ASIA)[A-Z0-9]{16}\b", "[REDACTED]", message)
        message = re.sub(
            r"\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+", "[REDACTED]", message
        )
        message = " ".join(message.split())
    encoded = message.encode("utf-8") if message else b""
    return {
        "timestamp": timestamp,
        "function": function,
        "code": failure_code(stderr),
        "exit_status": exit_status,
        "message": encoded[:16384].decode("utf-8", errors="ignore") if message else None,
        "message_truncated": len(encoded) > 16384,
        "request_id": request[1] if request else None,
        "request_id_source": "service_message" if request else "not_returned_by_cli",
    }


def provider_failure(service, operation, stderr):
    code = failure_code(stderr)
    return OperatorFailure(
        f"AWS {service}/{operation} failed; code={code}. "
        "inspect original intent and AWS state before retrying a write."
    )


def run_process(*args, **kwargs):
    """Never expose TimeoutExpired command arguments or captured private output."""
    try:
        return subprocess.run(*args, **kwargs)
    except subprocess.TimeoutExpired:
        raise OperatorFailure(
            "AWS CLI timed out locally; code=LocalProcessTimeout. "
            "The request may have reached AWS; inspect original intent before recovery."
        ) from None
    except FileNotFoundError:
        raise OperatorFailure("AWS CLI executable missing; check runner installation.") from None


def decode_response(stdout, service, operation):
    try:
        return json.loads(stdout) if stdout.strip() else {}
    except (ValueError, TypeError):
        raise OperatorFailure(
            f"AWS {service}/{operation} returned invalid JSON; code=InvalidProviderResponse. "
            "Inspect original intent before retrying a write."
        ) from None


def safe_reason(error):
    """Unexpected exceptions must not leak provider replies, command arguments or payloads."""
    if isinstance(error, (OperatorCheckError, OperatorFailure)):
        return str(error)
    if isinstance(error, (KeyError, TypeError, ValueError)):
        return "Unexpected response structure; check the stage's input and response contract."
    if isinstance(error, OSError):
        return (
            "Local file or network operation failed; "
            "inspect runner availability and retained receipt."
        )
    return "Unexpected operator failure; inspect the retained phase and original resource state."


def retain_failure(journal, error, stage):
    reason = safe_reason(error)
    evidence = error.evidence if isinstance(error, OperatorFailure) else None
    journal.save(
        {
            **journal.value,
            "error": reason,
            "failed_stage": stage,
            **({"invocation_failure": evidence} if evidence else {}),
        }
    )
    return OperatorFailure(f"{stage} failed: {reason}", evidence=evidence)
