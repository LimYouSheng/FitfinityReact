"""Verify deployed release identity and bounded public readiness without user credentials."""

import hashlib
import json
import re
import sys
import time
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, Request, build_opener

from deployment_profile import identities
from hosting_frontend import inventory, manifest_hash
from operator_checks import require
from operator_errors import OperatorFailure
from release_execution import template
from release_observation import digest


class NoRedirect(HTTPRedirectHandler):
    """Refuse redirects so readiness cannot silently move to another endpoint."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


class TransientHealthFailure(OperatorFailure):
    """A read-only readiness request may be retried within the shared deadline."""


def read_url(url, *, timeout=15):
    """Fetch bounded HTTPS health bytes without retries, redirects or credentials."""
    require(
        re.fullmatch(
            r"https://[a-z0-9]+\.cloudfront\.net/(?:index\.html|health/(?:live|ready))", url
        ),
        "Exact CloudFront health URL required",
    )
    endpoint = url.split(".cloudfront.net/", 1)[1]
    request = Request(url, headers={"Cache-Control": "no-cache"})
    try:
        with build_opener(NoRedirect).open(request, timeout=timeout) as response:
            body = response.read(2 * 1024 * 1024 + 1)
            require(
                response.status == 200 and len(body) <= 2 * 1024 * 1024,
                f"Health {endpoint}: expected HTTP 200 and at most 2 MiB response bytes",
            )
            return body
    except HTTPError as error:
        failure = (
            TransientHealthFailure
            if error.code in {408, 429, 500, 502, 503, 504}
            else OperatorFailure
        )
        raise failure(
            f"Health {endpoint}: HTTP {error.code}; inspect CloudFront/API readiness. "
            "Release identity has not been accepted; no deployment replay is authorized."
        ) from None
    except (TimeoutError, ConnectionResetError, ConnectionRefusedError):
        raise TransientHealthFailure(f"Health {endpoint}: request timed out.") from None
    except URLError as error:
        if isinstance(error.reason, (TimeoutError, ConnectionResetError, ConnectionRefusedError)):
            raise TransientHealthFailure(f"Health {endpoint}: request timed out.") from None
        raise OperatorFailure(
            f"Health {endpoint}: connection, DNS or TLS request failed."
        ) from None
    except OSError:
        raise OperatorFailure(
            f"Health {endpoint}: connection, DNS or TLS request failed; "
            "response details suppressed."
        ) from None


def verify(review, evidence, call, read, frontend_folder, *, profile, now=None):
    """Bind live image, frontend distribution and API readiness to the reviewed release."""
    files = inventory(frontend_folder)
    require(
        manifest_hash(files) == evidence.get("frontend_sha256"),
        "Downloaded frontend artifact differs from the reviewed release",
    )
    expected_index = (frontend_folder / "index.html").read_bytes()
    index_hash = hashlib.sha256(expected_index).hexdigest()
    require(
        expected_index and index_hash == files["index.html"]["sha256"],
        "Reviewed frontend index changed during verification",
    )
    return verify_installed(review, evidence, call, read, index_hash, profile=profile, now=now)


def installed_target(review, evidence, call, *, profile):
    """Match the installed stack, CloudFront origin and unweighted Lambda version."""
    target = identities(profile)
    rows = call("cloudformation", "describe-stacks", {"StackName": review["stack_arn"]})["Stacks"]
    require(
        len(rows) == 1
        and rows[0].get("StackId") == review["stack_arn"]
        and rows[0].get("StackStatus") == "UPDATE_COMPLETE",
        "Completed release stack required",
    )
    require(
        template(call, review["stack_arn"]) == review["candidate_template"],
        "Live release template differs",
    )
    outputs = rows[0].get("Outputs", [])
    values = {row["OutputKey"]: row["OutputValue"] for row in outputs}
    require(len(values) == len(outputs), "Unique stack outputs required")
    domain, distribution, version = (
        values.get(key, "") for key in ("FrontendDomain", "DistributionId", "FunctionVersion")
    )
    require(
        re.fullmatch(r"[a-z0-9]+\.cloudfront\.net", domain)
        and re.fullmatch(r"[A-Z0-9]+", distribution)
        and re.fullmatch(r"[1-9][0-9]*", version),
        "Exact public release identities required",
    )
    dist = call("cloudfront", "get-distribution", {"Id": distribution})["Distribution"]
    require(
        dist.get("ARN") == f"arn:aws:cloudfront::{target['account']}:distribution/{distribution}"
        and dist.get("DomainName") == domain
        and dist.get("Status") == "Deployed"
        and dist.get("DistributionConfig", {}).get("Enabled") is True,
        "Owned deployed distribution required",
    )
    origins = dist["DistributionConfig"].get("Origins", {}).get("Items", [])
    frontend = [row for row in origins if row.get("Id") == "frontend"]
    require(
        len(frontend) == 1 and frontend[0].get("OriginPath") == "/" + evidence["frontend_prefix"],
        "Deployed frontend release differs",
    )
    alias = review["candidate_template"]["Resources"]["ApiAlias"]["Properties"]["Name"]
    actual_alias = call(
        "lambda", "get-alias", {"FunctionName": target["runtime_function"], "Name": alias}
    )
    require(
        actual_alias.get("FunctionVersion") == version
        and not actual_alias.get("RoutingConfig", {}).get("AdditionalVersionWeights"),
        "Runtime alias version or weighted routing differs",
    )
    function = call(
        "lambda", "get-function", {"FunctionName": target["runtime_function"], "Qualifier": version}
    )
    require(
        function.get("Configuration", {}).get("Version") == version
        and function.get("Code", {}).get("ResolvedImageUri")
        == target["registry"] + "/" + target["image_repository"] + "@" + evidence["image_digest"],
        "Deployed runtime image differs",
    )
    return domain, version


def verify_installed(review, evidence, call, read, index_hash, *, profile, now=None):
    """Check the installed release against an authenticated frontend index digest."""
    require(re.fullmatch(r"[a-f0-9]{64}", index_hash or ""), "Exact frontend index digest required")
    target = identities(profile)
    domain, version = installed_target(review, evidence, call, profile=profile)
    concurrency = call(
        "lambda", "get-function-concurrency", {"FunctionName": target["runtime_function"]}
    ).get("ReservedConcurrentExecutions")
    require(
        type(concurrency) is int
        and concurrency > 0
        and concurrency
        == review["candidate_template"]["Resources"]["ApiFunction"]["Properties"][
            "ReservedConcurrentExecutions"
        ],
        "Reviewed active capacity required",
    )
    base = "https://" + domain
    attempts = public_health(base, index_hash, read)
    return {
        "state": "health_verified",
        "attempts": attempts,
        "review_sha256": digest(review),
        "evidence_sha256": digest(evidence),
        "observed_at": time.time() if now is None else now,
        "frontend_sha256": index_hash,
        "function_version": version,
        "domain": domain,
    }


def public_health(base, index_hash, read, *, clock=time.monotonic, pause=time.sleep):
    """Give all public reads one 60-second window; retry only transient GET failures."""
    started = clock()
    deadline = started + 60
    attempts = []
    for path, status in (("index.html", None), ("health/live", "alive"), ("health/ready", "ready")):
        while True:
            remaining = deadline - clock()
            if remaining <= 0:
                raise OperatorFailure(
                    "Public health deadline exceeded (60 seconds)",
                    evidence={"health_attempts": attempts},
                )
            try:
                body = (
                    read(base + "/" + path, timeout=min(15, remaining))
                    if read is read_url
                    else read(base + "/" + path)
                )
                if clock() > deadline:
                    attempts.append({"path": path, "outcome": "response exceeded deadline"})
                    raise OperatorFailure(
                        "Public health response exceeded the 60-second deadline",
                        evidence={"health_attempts": attempts},
                    )
            except TransientHealthFailure as error:
                entry = {
                    "path": path,
                    "outcome": str(error),
                    "elapsed_seconds": round(clock() - started, 3),
                }
                attempts.append(entry)
                print(json.dumps({"health_attempt": entry}), file=sys.stderr, flush=True)
                pause(min(2, max(0, deadline - clock())))
                continue
            if status is None:
                require(
                    hashlib.sha256(body).hexdigest() == index_hash, "Public frontend bytes differ"
                )
            else:
                try:
                    payload = json.loads(body)
                except (ValueError, UnicodeError):
                    raise OperatorFailure(f"Health {path}: response is not valid JSON.") from None
                require(
                    payload == {"status": status},
                    f"Health {path}: expected status '{status}'; readiness is not verified",
                )
            entry = {
                "path": path,
                "outcome": "verified",
                "elapsed_seconds": round(clock() - started, 3),
            }
            attempts.append(entry)
            print(json.dumps({"health_attempt": entry}), file=sys.stderr, flush=True)
            break
    return attempts
