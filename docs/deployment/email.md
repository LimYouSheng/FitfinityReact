# Transactional email setup

*Documentation review · 30 December 2026, 08:57 SGT*

SES delivery defaults to disabled. Verify each target’s sender, sandbox or production status, worker configuration, schedule, queue and test inboxes independently. See [delivery evidence](../journey.md#email-evidence) for earlier observations.

## Branded delivery

SES sends the frozen plain text and its escaped HTML rendering together. Test both alternatives, including a name with punctuation, a long package name and a code on its own line. The API release supplies the renderer. Cognito supplies its own staff invitation and verification code HTML independently. Review the [separate pool change](workflows/manual.md#delivery-setup-and-verification) and verify real receipt before recording acceptance. Preserve the configured sender, account recovery rules and role links.

## Real AWS resources and SES sandbox

The setup scripts and deployment workflows must discover and validate the actual target account, region, SES identity, CloudFormation owners, runtime role/boundary, Cognito pool and signing-secret ARN. Reuse those resource bindings and prepare only missing configuration or reviewed changes. Do not substitute synthetic test identities, infer existence from a generated name, recreate installed resources, or treat an old operator receipt as current state. Offline fixtures remain test evidence only.

SES sandbox is a restriction on the real AWS account in a region, not a simulated deployment. Verified-recipient testing exercises the actual service. SES production access is required before sending to ordinary unverified trainer/client addresses; it does not create a separate application or replace existing SES identities.



Use these developer bindings as discovery hints. Check each resource in the selected target before acting.

| Resource | Observed binding / owner |
| --- | --- |
| Runtime and role | `fitfinity-test-staff-api` and `fitfinity-test-hosting-api`; `fitfinity-test-login` owns `ApiFunction` and `ApiRole`. Verify runtime status before invoking. |
| Runtime boundary | `arn:aws:iam::418638389566:policy/fitfinity-test-hosting-api-boundary`; `fitfinity-test-github-hosting` owns `ApiBoundary`. |
| Cognito pool | `ap-southeast-1_La0Y3MXCj`; `fitfinity-test-cognito` owns `StaffPool`, currently `COGNITO_DEFAULT`. |
| Dispatch secret | Verify the ARN `arn:aws:secretsmanager:ap-southeast-1:418638389566:secret:fitfinity/test/email-dispatch-Vh1QVX` against the developer target. Keep the value private. |

Keep Cognito on `COGNITO_DEFAULT`, as explicitly selected by the user. Cognito handles staff invitations and password recovery. It also verifies a new login address when the signed-in Owner or Admin changes their own email. [Managed Trainer verification](workflows/index.md#managed-trainer-email-verification) separately opts into direct SES delivery and pool-scoped directory updates. It requires both a reviewed role and matching boundary. Confirm that the exact destination is eligible under current sandbox restrictions. A successful reservation alone is not delivery evidence. SES production access is needed for unrestricted application transactional email, not for the unchanged Cognito sender. The secret ARN alone does not establish runtime grants, valid key contents, an installed worker or delivery acceptance.

Cognito sends one shared [invitation template](../../backend/infrastructure/cognito.json). The [four steps](../code-owners/notifications.md#staff-email) cover sign-in, adding an account, verifying the code and enabling notifications. Mobile installation comes before the Authenticator shortcut and Step 1. Step 1 opens with the inline Staff Portal link and seven-day deadline. A single highlighted box contains the email and temporary password above the sign-in instructions. Step 4 only asks them to enable notifications. Once authenticated in a browser, the app suggests OneFitfinity Owner, OneFitfinity Admin or OneFitfinity Trainer using the verified role. Before sign-in the invitation offers only Trainer (`?install=trainer`) and Admin (`?install=admin`) links. The Owner can use the Staff Portal in Step 1. A separate Admin account uses the Admin link. Signed-out visits without a valid hint retain OneFitfinity Staff. The hint never selects a login or grants permissions.

The [build](../../vite.config.js) generates three manifests from the shared settings with distinct IDs and launch URLs. They share a service worker scope. The [portal](../../src/app/installPrompt.js) updates the manifest, document title and Apple Home Screen title. An installed copy retains its launch label. The operating system controls the final name and storage isolation. Verify [separate iPad installations](../uat/developer.md#two-home-screen-apps-on-one-physical-ipad) before relying on simultaneous logins. Existing icons may retain their original name.

Deploy the portal first, then compare the installed pool with the [two-template candidate](workflows/manual.md#delivery-setup-and-verification). Keep the sender, staff URL, pool and client unchanged. Preserve JSON Unicode escapes when uploading. Inspect the stored change-set template after decoding and compare it with the intended HTML, including punctuation and placeholders. Reject any substitution or unrelated property change. If both live templates match, proceed directly to authorized delivery checks.

For the developer pool, see the [verified installation](../journey.md#developer-cognito-email-update). Confirm delivery separately. When investigating an invitation, distinguish a suppressed account creation from the subsequent send. Cognito requires the validated email for RESEND. Check the original result before authorizing any replacement.


## Events

| Trigger | Recipient | Message |
| --- | --- | --- |
| Admin or Trainer invitation | New staff member | Cognito sends setup instructions and manages temporary credentials. |
| Password change or reset confirmed | Account address | Private security notice. |
| Login email change confirmed | Previous login address | Private security notice separate from verification of the new address. |
| Trainer deactivation | Trainer contact email | Account deactivation notice. |
| Client creation with first package | Each client person | One combined welcome, assigned trainer, initial credits and inclusive validity dates; explicitly no app login. |
| Package added to an existing client, including their first purchase | Each client person | Purchased package, credits and inclusive validity dates. |
| Day before training | Each client person with an email address | One reminder with the booked date, Singapore time and session Trainer. |
| Session acknowledgement | Each client person | Completion or chargeable no-show with balance and validity. Corrections state that no additional credit was deducted. |

The dispatcher renders escaped HTML from the queued content and includes a plain-text alternative. Queuing and provider acceptance do not establish receipt.

Existing Cognito password-recovery and login-email verification messages also inherit the configured pool sender. Authenticator-app MFA continues to use authenticator codes, not emailed codes.

Each person receives a separate message, including couples. Creating a client with a package queues one combined message per person with an email address. Creating a client without a package queues no welcome. A purchase added later sends a purchase notice. No-show confirmation and its later signature correction each queue an acknowledgement update, both showing the same single used credit. Retrying either original request does not queue another message.

**Progress is PDF-only.** There is no provider template or setting to enable. After deployment, share a PDF for a client with an email address and check that the app records the share without adding a delivery. A user can choose a mail app in the device share sheet.

The internal `POST /internal/email-dispatch` worker requires the signed scheduler request with its bounded body and timestamp. It accepts no recipient or report input. When the worker claims an old pending progress report, including a scheduled retry, it records `failed` with `event_retired` before any provider call. Leave these rows closed. Retain historical receipts. Review interrupted attempts under the existing unknown-outcome procedure. A provider handoff that already happened cannot be recalled.

### Training reminders

The [signed dispatcher](../../backend/app/email_dispatch.py) checks the oldest eligible pending email first. When that queue has no work, it can use the same minute’s slot for [one reminder](../../backend/app/session_reminders.py) from 18:00 until midnight Singapore time. It checks tomorrow’s live bookings each minute. No extra schedule, staff action or app login is required. Both transactional email and the worker schedule must be enabled for automatic delivery.

Allow for **at most 360 attempts per evening**, shared with other email and retries. Verify the expected volume and actual schedule before enabling. A disabled or overloaded worker can miss the window. It never catches up with a “tomorrow” message on the training date. An empty queue during the window can still lead to an email. For a controlled single-message canary, run outside the window or verify all eligible bookings and recipients as well as the queue.

The reminder and lease commit together before SES submission. Each session, person and booked date has one reminder. Check the current time, contact and booking again after an explicit throttle. A stale retry ends as `failed` with `reminder_superseded` and makes no provider call. A new training date has its own window. A same-date change does not send a replacement or recall mail already handed to SES. Keep unknown outcomes for reconciliation.

## Configuration order

1. Verify the sender in SES in the deployment region. Address verification requires clicking the email sent to `sheng@app404.ai`; no DNS edit is required for that initial test. Domain verification for `app404.ai` requires the exact DKIM records returned by SES. Preserve existing MX and unrelated DNS records. A custom MAIL FROM domain is optional and requires its own records; do not add guessed SPF records.
2. Check whether SES remains in the sandbox. Sandbox delivery requires verified recipients (or SES mailbox simulator addresses). Request production access before sending to unverified trainers/clients. Configure account suppression for bounces and complaints; production acceptance needs actual delivery/feedback evidence.
3. Create a dedicated Secrets Manager signing secret in the target's secret namespace, `<secret_prefix>/email-dispatch`, containing a cryptographically random 32-byte key represented as 64 lowercase hex characters in `dispatch_key`. Do not paste its value in chat, GitHub variables, logs or templates. The application and scheduler receive only the exact ARN. Default AWS-managed encryption is the initial supported configuration; a customer KMS key requires separately reviewed grants.
4. Review runtime changes through the existing hosting feature/change-set path. Optional `email` bindings contain exactly `sender`, `identity_arn`, `dispatch_secret` and `configuration_set` (empty string when unused). `email_runtime.py` checks target/account/region/namespace, derives exact SES/secret grants, and places the same policy in the runtime role and its existing permissions-boundary owner. Preserve this binding during normal releases and rollback. Do not manually patch Lambda environment variables.
5. Prepare the actual external boundary, coordinator read grant and disabled worker with the CloudShell command below. Install the reviewed prerequisite change sets before using the generated release configuration. The coordinator receives only GetTemplate access to the existing hosting-access stack; it receives no IAM write authority. Cognito is unchanged.
6. Apply the full reviewed migration chain including `20261128_0054`, its runtime grants and compatible application source through the normal reviewed migration/release path. The new tables are additive; populated email history prevents downgrade. Code rollback does not undo email effects. The release applies the runtime role/environment change through its frozen `feature_values`, preserving existing feature flags and resource ownership.
7. The dedicated worker template keeps its EventBridge schedule disabled. It processes at most one pending email per scheduled minute after activation, using a short-lived HMAC request to the actual application alias. No caller supplies recipients or content. Provider-adapter invocation and private-network egress need a deployed canary.
8. Run an authorized synthetic canary **from** `sheng@app404.ai` **to** a verified test recipient. Sender and recipient may be the same address. Check queue outcome, SES acceptance, inbox delivery and failure feedback before enabling the schedule. Application queue capture and worker delivery are separate: deployment with email bindings enables intent capture; the disabled schedule prevents automatic dispatch.

## Prepare the existing account in CloudShell

Use the reviewed checkout containing `email_setup.py`. Save the **current** GitHub repository variables `FITFINITY_RELEASE_CONFIG_JSON` and `FITFINITY_DEPLOYMENT_TARGETS_JSON` as `release-config-current.json` and `deployment-targets.json` in a private directory. These contain public bindings only, never secret values. The current configured profile can differ from the historical checked-in developer profile, so the command selects the target from those saved variables and verifies its fingerprint.

From the repository root, set `EMAIL_INPUT_DIR` to that private directory, then run:

```bash
export EMAIL_INPUT_DIR="$HOME/fitfinity-email-inputs"
mkdir -p "$EMAIL_INPUT_DIR"
chmod 700 "$EMAIL_INPUT_DIR"
# Save the two current GitHub variable JSON values here before continuing.
python3 - <<'PYPROFILE'
import json
import os
import sys
from pathlib import Path
sys.path.insert(0, "backend/infrastructure")
from deployment_profile import configured_target, fingerprint
root = Path(os.environ["EMAIL_INPUT_DIR"])
config = json.loads((root / "release-config-current.json").read_text())
profile = configured_target(config["target"], (root / "deployment-targets.json").read_text())
if fingerprint(profile) != config["profile_sha256"]:
    raise SystemExit("Current GitHub target and release profile differ; preserve both for review")
(root / "target-profile.json").write_text(json.dumps(profile, indent=2) + "\n")
PYPROFILE
cat > "$EMAIL_INPUT_DIR/email.json" <<'JSON'
{
  "sender": "sheng@app404.ai",
  "identity_arn": "arn:aws:ses:ap-southeast-1:418638389566:identity/sheng@app404.ai",
  "dispatch_secret": "arn:aws:secretsmanager:ap-southeast-1:418638389566:secret:fitfinity/test/email-dispatch-Vh1QVX",
  "configuration_set": ""
}
JSON
bash docs/deployment/master-script/prepare-review.sh email \
  "$EMAIL_INPUT_DIR/target-profile.json" "$EMAIL_INPUT_DIR/email.json" \
  "$EMAIL_INPUT_DIR/release-config-current.json" "$EMAIL_INPUT_DIR/review"
```

The helper requires Python with boto3 (available in AWS CloudShell). Use a new review directory on subsequent preparations. It performs read-only AWS calls, reads no secret values, creates no change sets and sends no email. It verifies actual account, SES identity, secret metadata/current version, stack owners, alias and boundary consumers. An existing worker must exactly match the disabled candidate; a differing worker stops for inspection.

Outputs:

- `review.json`: actual owners, original/candidate hashes and observed production-access state.
- `boundary-change-set.json` and `coordinator-change-set.json`: UPDATE requests only when those templates differ; preserve current stack parameters.
- `worker-change-set.json`: CREATE request only when the dispatcher stack is absent, with schedule disabled.
- `hosting-preview.json`: review aid only; apply through normal rollout, never directly as a separate update.
- `release-config.json`: complete replacement for the existing GitHub variable, preserving target/profile/probe and adding `email` plus the external `email_boundary` owner/candidate hash.

After inspecting the generated requests, create each present change set (this prepares AWS review objects; it does not execute them):

```bash
python3 - <<'PYCHANGES'
import json
import os
import subprocess
from pathlib import Path
root = Path(os.environ["EMAIL_INPUT_DIR"]) / "review"
profile = json.loads((root.parent / "target-profile.json").read_text())
for name in ("boundary", "coordinator", "worker"):
    path = root / (name + "-change-set.json")
    if not path.exists():
        continue
    request = json.loads(path.read_text())
    base = ["aws", "cloudformation", "--region", profile["region"], "--no-cli-pager"]
    subprocess.run(base + ["create-change-set", "--cli-input-json", "file://" + str(path)], check=True)
    subprocess.run(base + ["wait", "change-set-create-complete", "--stack-name", request["StackName"], "--change-set-name", request["ChangeSetName"]], check=True)
    subprocess.run(base + ["describe-change-set", "--stack-name", request["StackName"], "--change-set-name", request["ChangeSetName"], "--query", "{Status:Status,ExecutionStatus:ExecutionStatus,Changes:Changes}", "--output", "json"], check=True)
print("PREPARED ONLY. No change sets executed. Retain and review these results.")
PYCHANGES
```

Expected changes: only the existing runtime boundary policy, coordinator role/boundary GetTemplate scope, and the new disabled dispatcher resources. Execute the separately reviewed change sets using their exact returned IDs and verify completion before updating GitHub. After an interrupted command inspect the named change set rather than blindly rerunning creation.

## GitHub JSON update

Replace the existing repository variable **`FITFINITY_RELEASE_CONFIG_JSON`** with the complete contents of generated `review/release-config.json` **after** the prerequisite IAM/worker installation is verified. No new email-specific GitHub secret or separate sender variable is needed. Never put the dispatch signing key in GitHub.

The coordinator freezes email values and the external boundary owner/hash into the rollout review. The manual upload/create/deploy path checks those same values against the configured intent before AWS authentication; construct its review using the same generated email bindings and actual hosting template. Recovery/resumption retain the original review rather than adopting a later variable edit. Removing `email` from the configuration preserves installed email settings; it is not a disable switch. A stale boundary hash stops the release and requires a fresh preparation against actual state. Keep existing workflow enablement choices unchanged; this setup does not enable orchestration or scheduled delivery.

## Initial sender check in CloudShell

These read-only commands establish the account and sender state before preparing any AWS changes:

```bash
aws sts get-caller-identity --query Account --output text --no-cli-pager
aws sesv2 get-account --region ap-southeast-1 \
  --query '{SendingEnabled:SendingEnabled,ProductionAccessEnabled:ProductionAccessEnabled,SendQuota:SendQuota}' \
  --output json --no-cli-pager
aws sesv2 get-email-identity --region ap-southeast-1 \
  --email-identity sheng@app404.ai \
  --query '{Verified:VerifiedForSendingStatus,Status:VerificationStatus}' \
  --output json --no-cli-pager
```

The expected developer account is `418638389566`. A missing address identity does not prove that its domain is unverified: also inspect `get-email-identity --email-identity app404.ai` before deciding what to create. If neither identity is verified, the initial address-only option is the following operator action; it sends a verification email and does not enable application sending:

```bash
aws sesv2 create-email-identity --region ap-southeast-1 \
  --email-identity sheng@app404.ai --no-cli-pager
```

Use that create command only for a missing address identity, then follow the verification link in its inbox and repeat the address readback. An existing pending identity should be handled through SES verification controls rather than deleting/recreating it. Do not post verification links or credentials in chat. The remaining role, secret and disabled-scheduler changes must be prepared against their actual stack owners using the configuration order above; these sender commands are not a deployment installer.

## Developer walkthrough mail preflight

Before creating records, check the sender and recipient restrictions in the target region, quotas, active alias, application mail flags, invitation flags and EventBridge schedule. A zero send count cannot establish an empty backlog.

1. Create the Trainer with a new address you control. Cognito invites the Trainer separately. Reusing a deactivated address can collide with its existing identity. Never delete the Cognito user to clear an application record.
2. In SES in Singapore, open **Verified identities**. Verify each exact test client address, including any plus tag, or use a verified domain you control. In the sandbox, receiving at the same mailbox does not automatically verify a different alias. For testing with unverified recipients, request production access in the SES account dashboard and wait for approval.
3. For a single-recipient test, check the queue from an authorized private database connection in a read-only transaction. Normal CloudShell does not provide a database session. Use a bound test address and keep recipient details and bodies private. In psql, set the variable with `\prompt 'Exact approved test address: ' test_recipient`. Review every pending row, including delayed retries. Do not enable the rule if there is any unapproved recipient, stale content, unexpected backlog or unresolved send. Do not delete, requeue or replay old rows.

```sql
BEGIN READ ONLY;
SELECT kind, state, count(*) AS messages,
       count(*) FILTER (WHERE recipient <> :'test_recipient') AS other_recipients,
       min(created_at) AS oldest, max(created_at) AS newest
FROM email_deliveries
WHERE state IN ('pending', 'sending', 'unknown')
GROUP BY kind, state
ORDER BY state, kind;
COMMIT;
```

4. For a controlled test with the rule still off, use only an authorized synthetic event for a verified test address. Confirm there is exactly one intended pending message, no other work and no concurrent writers. Follow [dispatcher verification](#verify-the-developer-dispatcher), invoke the verified worker once with client retries disabled and check its delivery record and the inbox. Investigate any refusal or uncertain result before proceeding. A worker invocation can send an email.
5. For automatic delivery, verify the entire pending backlog and tomorrow’s [training reminder](#training-reminders) recipients. When approved, open **EventBridge → Rules** in Singapore and enable the exact rule identified by the `Schedule` resource of `fitfinity-test-email-dispatch`. Check its sole target is the installed worker. Read the rule back and confirm `ENABLED`. It processes at most one eligible message per minute across the application. Disable the same rule to stop future ticks. An invocation in flight can still finish. The installation template defaults to disabled, so recheck after worker changes.

No separate email is expected for a package template or the first signature. Client creation with a first purchase queues a single welcome per supplied email. A later purchase queues its own package notice. Completing a session with the final required signature queues the balance update. If mail is enabled while the schedule is paused, business emails still accumulate. New training reminders are selected only when the dispatcher runs. Never create duplicate bookings or complete a session again to test delivery.

## Verify the developer dispatcher

Inspect the installed dispatcher, schedule and alias before invoking anything. Earlier canary authorizations do not authorize another delivery.

Before a controlled test, resolve the `Worker`, `Role`, `Boundary` and `Schedule` resources from that stack and the `ApiAlias` resource from `fitfinity-test-login`. Compare the worker's configured role and alias ARN, its dedicated signing-secret ARN, the role's permissions boundary and the disabled rule's sole Lambda target against the installed template. These are metadata checks and require no signing-key value. The worker role and its boundary permit invoking the configured alias, reading the dedicated secret and writing the worker's logs. The application role owns the SES grant.

Check that the eligible queue and any [training reminders](#training-reminders) are confined to the authorized test scope before invoking once with client retries disabled. Keep the invocation request ID. A worker reply of `{"dispatched":true}` establishes that the application returned HTTP 200. Inspect the original queue row and its stored provider message ID to verify SES acceptance, then confirm inbox receipt separately. After a timeout or ambiguous response, inspect the original request and row before any further dispatch. The local worker update returns and logs `delivery_state` and the processed `delivery_id`, with `empty` when no row was eligible. Deployment of this reporting change is pending.

## Failure and recovery

Business changes and email intents commit together. External SES calls happen afterwards under a database lease. SES acceptance is recorded as `accepted`, not `delivered`; the UI says queued, not sent. A definitive throttling rejection can retry with bounded backoff, at most five attempts. Transport uncertainty, server errors and interrupted leases become `unknown` and are held: SES SendEmail has no idempotency key, so automatically resending could duplicate delivery. Definitive rejection becomes `failed`. Preserve provider IDs and original event/receipt identities when investigating; never clear the queue or blindly requeue unknown mail.

Record live setup and canary evidence in [Journey](../journey.md), resource state in [Infrastructure](infrastructure.md), and the next required action in [Progress](../../PROGRESS.md). The parked CloudShell master catalog remains preserved; the email phase is integrated as read-only preparation; full fresh-account installation and live email acceptance remain separate work.
