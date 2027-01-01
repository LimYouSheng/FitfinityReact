# Fitfinity operations runbook

*Documentation review · 1 January 2027, 11:50 SGT*

For authorised operators of the developer AWS environment and future production releases. This Runbook owns routine operations, monitoring, incidents and dependency maintenance; [Deployment](deployment/index.md) owns setup, release, recovery, configuration and infrastructure inventory. Treat draft operational proposals as unapproved. [Security infrastructure](security/security-infrastructure.md) maps controls and remaining layers. This document does not claim that current source is deployed or planned monitoring is active. Confirm the target account, environment and deployed revision before acting. [Progress](../PROGRESS.md) owns current evidence and pending work, [Business rules](business-rules.md) owns rules, and [Development](development.md) owns local setup and verification commands.

Navigation: [Access](#1-ownership-and-access) · [Routine checks](#2-routine-checks) · [Dependencies](#3-dependency-maintenance-and-dependabot) · [Monitoring](#4-monitoring-and-observability) · [Incidents](#5-incident-response-and-recovery) · [Releases](deployment/workflows/index.md#6-deployments-and-rollback) · [Restore](deployment/workflows/index.md#7-data-protection-and-restore) · [DNS](deployment/infrastructure.md#8-domain-dns-and-https) · [Handover](#9-operational-records-and-handover).

## 1. Ownership and access

| Area | Responsible role | Boundary |
| --- | --- | --- |
| Business acceptance, downtime and residual risk | Business Owner | Approves operational impact and designated live test activity |
| Application source, CI and diagnosis | Engineering maintainer | Preserves rules, final-head gates and original failure evidence |
| AWS release, infrastructure and credentials | Authorised AWS operator | Confirms account/region/resource identities; separate approval for mutation/deployment |
| PostgreSQL schema, migration and restore | Authorised database operator | Separate migration/runtime identities; protects populated data and rollback compatibility |
| Staff account recovery | Authorised identity operator | Exact Cognito user plus application identity; no app-admin MFA-reset power |
| Remuneration and credit corrections | Owner with engineering support | Uses reviewed domain actions and audit evidence; approved pay is not a payment transfer |
| DNS and certificates | Authorised DNS/hosting owner | Preserves existing hosting and mail records; verifies actual renewal prerequisites |
| Monitoring and incident coverage | Assigned primary/backup responders | Grafana/alerts remain pending until configured and exercised |

Keep named primary/backup contacts, support channels, MFA and billing ownership in the restricted access inventory. Do not store passwords, recovery codes, signing keys or database credentials in this file.

| Target | Repository reference | Verify before acting |
| --- | --- | --- |
| Developer/test AWS | [deployment-test.json](../backend/infrastructure/deployment-test.json): account418638389566, regionap-southeast-1, GitHub environmentaws-test | Actual caller, target resource identity and current approval; the file contains historical stage receipts |
| AWS application runtime | [private-runtime-contract.json](../backend/infrastructure/private-runtime-contract.json) and release receipts | Current Lambda image digest, API routing, Cognito pool, database and configuration; retained fingerprints are not current-source deployment proof |
| AWS frontend | [hosting-source.json](../backend/infrastructure/hosting-source.json) and hosting receipts | Actual CloudFront/static artifact and API origin; historical source bindings cannot accept arbitrary new bytes |
| Staff verification | [ci.yml](../.github/workflows/ci.yml) | Required checks and [downloadable builds](deployment/workflows/index.md#staff-verification-and-downloadable-builds). Staff Pages is frozen. |
| Future production | Separately reviewed environment mapping | Do not infer a production account, domain or resource set from developer configuration |

## 2. Routine checks

Suggested cadence; assign coverage before operational handover.

| When | Check | Record / follow-up |
| --- | --- | --- |
| Each operational day | Website/HTTPS, API readiness, sign-in failures, unresolved saves, AWS incidents and security notifications | Environment, deployed revision, affected operation and request ID; do not create business writes merely to check health |
| Monday after09:00 Singapore | Dependabot jobs, update PRs, alerts and failed verification | Follow section3; scheduled jobs may start later |
| After release/configuration changes | Actual frontend/API artifacts, readiness, permitted sign-in/read and arranged role smoke checks | Match source and artifact receipts; confirm authorization and persistence on designated records |
| Monthly / before handover | Access, MFA, billing, certificates, backup retention, restore readiness, resource/cost trends and alert receivers | Actual observed settings; record missing coverage instead of assuming defaults |
| After an incident | Recover unresolved outcomes, verify permissions/data and review cause | Retain first failure, repair evidence and outstanding actions |

Use [Developer UAT](uat/developer.md) for arranged device, permission, recovery and delivery checks. Give each staff tester the [everyday checklist](uat/README.md) for their role and device. Keep test evidence separate from the blank originals. Real invitations, email changes, media writes and disruptive recovery need designated test identities and applicable operator authority.

## 3. Dependency maintenance and Dependabot

### Dependency maintenance

[versions.md](versions.md) is the dependency inventory of locked application/transitive dependencies, images, browser engines and CI pins, with manual patch guidance and explicit gaps for deployed/OS versions. Update it alongside dependency changes using `npm ci` → `npm run versions:refresh` → review the diff → `npm run verify:dependencies`. The blocking consistency gate validates inputs before regenerating tables; manually review prose, security-override removal criteria and deployment boundaries.

The design has three layers:

| Layer | Purpose | Behaviour |
| --- | --- | --- |
| Version updates | Keep dependencies current | Weekly Monday, 9 am Singapore. At most one open version-update PR each for npm, Actions and backend Dockerfile images. |
| Security alerts and updates | Identify known vulnerabilities and propose fixes | GitHub alerts and security PRs have been observed. Settings and the complete alert inventory still require verification with appropriate read access; security updates are independent of the weekly schedule and version-PR limits. |
| Blocking audit | Prevent known high/critical npm findings from passing verification | Full verification runs `npm audit --include=dev --audit-level=high --json`, including development tooling, and retains the report even on failure. Registry/access errors fail verification too. This does not audit Python, OS/container packages or the deployed environment. |

Routine minor/patch updates are grouped. Major upgrades and sensitive tooling (TypeScript, ESLint, Playwright, Wrangler and Miniflare, where present) remain separate from routine and security groups. Other minor/patch npm security fixes have their own group. Exclusions from grouping do not ignore updates. Python runtime proposals remain within the supported 3.12 line. The version-PR limit controls the queue, not a guarantee that all updates fit one PR.

Every update follows **PR → compatibility fixes → all three CI gates → review and authorized merge → fresh main CI → separately authorized deployment and verification**. There is no automatic merge. Failed updates leave the deployed version unchanged and require investigation; never weaken tests to accept them. Full CI retains the demo build. AWS image publication and Lambda deployment remain separate manual, authorized actions. A deployed security fix is complete only after the affected deployment is verified.

GitHub alerts/PRs notify according to account notification preferences; they do not automatically message this chat. Recheck security settings for each client repository. Closing update PRs neither fixes vulnerabilities nor disables future proposals. The five formerly floating frontend test/build declarations remain pinned.

Review release notes, compatibility, dependency/lockfile diffs, vulnerability reachability and license changes before accepting an update. Require full final-head frontend/backend/API-browser CI and preserve SHA-pinned Actions and image digest/source evidence. Triage critical or actively exploited findings within24 hours, high severity within3 business days and other alerts within10 business days; record exposure, owner and disposition rather than treating these targets as a waiver or guaranteed remediation date. Release-blocking findings must be resolved or separately reviewed before deployment.

Python version updates remain manually maintained: `pyproject.toml` feeds uv-generated `requirements.lock` and `requirements-test.lock`, which the current Dependabot pip fetcher does not discover as ordinary requirements files. A manifest-only proposal is incomplete until both hashed locks are regenerated and verified. Review/regenerate both hashed locks together with manifest changes and run the complete isolated backend/API gates. Compose PostgreSQL/RustFS pins also remain manually reviewed; Dockerfile automation is not claimed to cover Compose or every embedded image reference. A tested lock-updater integration, remaining image coverage, security-alert activation, SBOMs and provenance remain in Progress H4.

### Update and remediation procedure

1. Read the advisory/release notes and PR diff. Use [versions.md](versions.md) to identify direct, transitive, development and image exposure. Inspect vulnerable Action internals and OS packages separately from app locks. Confirm repository alert/security-update settings with suitable access; copied YAML does not enable them.
2. Update the owning inputs together: npm manifest/lock, Python manifest and **both hashed locks**, or reviewed full Action SHA/image references. Python and Compose PostgreSQL/RustFS maintenance remain manual. A manifest-only Python security PR is incomplete.
3. After a locked install, run `npm run versions:refresh`, review `docs/versions.md` and run `npm run verify:dependencies`. The gate checks generated tables and fingerprints. Review explanatory prose and deployed state manually. No automatic artifact SBOM is claimed. Preserve unrelated pins and verify hashes; do not use forced blanket upgrades.
4. Run relevant checks, then require exact-head `verify / frontend`, `verify / backend` and `verify / api-browser`. The npm audit includes development tools and blocks high/critical findings and audit-service errors. It does not cover Python, OS packages or the deployed Lambda image. Diagnose failures without weakening tests, adding retries or raising timeouts.
5. Review and merge only the tested head, then inspect fresh **main application CI**, not a Dependabot job named main. PR success, source merge, image publication and deployed remediation are different evidence.
6. Recheck alerts/audits and, after separately authorised deployment, the actual deployed digest. Closed-as-fixed differs from dismissed. Verify actual alert disposition and scope before reporting closure.

Triage critical/actively exploited findings within24 hours, high severity within3 business days and others within10 business days under the retained policy. Record owner, exposure and disposition; these targets do not waive vulnerabilities. If no compatible patch exists, document containment and escalate a concrete mitigation plan. Closing bot PRs does not install a fix or disable future update proposals.

## 4. Monitoring and observability

### Current source capabilities

| Surface | Implemented owner / signal | What it does not prove |
| --- | --- | --- |
| `/health/live` | [main.py](../backend/app/main.py): process responds alive | Database readiness, Cognito delivery or end-to-end workflow success |
| `/health/ready` | Database connectivity and exact expected Alembic heads; auth must be enabled for staging/production | Every route/provider/media capability is working; no revision/digest is exposed here |
| Structured request logs | [observability.py](../backend/app/observability.py): request_id, method, route, status, duration_ms and error_type; standard timestamp/level/event | Complete distributed traces, user-perceived latency or installed SLOs |
| Error response | Stable code/message/requestId | An error or lost response alone does not prove a write failed before commit |
| AWS runtime/service metrics | Inspect only the actual configured account/service/log groups | No particular dashboard, retention, alarm or receiver is claimed configured by this document |

Use the API's deployed base path when checking health; do not assume a frontend-origin path reaches FastAPI. Correlate request IDs with redacted logs. Never export health answers, signatures, cookies/tokens, request bodies, raw SQL parameters or credentials. Logs and browser/device evidence need restricted storage where personal data could appear.

### Planned monitoring — not activated

OpenTelemetry, Grafana, measured latency budgets, SLOs, alert receivers and backup/restore monitoring remain [M10 work](../PROGRESS.md#m10-work-packages--planned). No telemetry exporter or dashboard installation is claimed.

Before activation: define service/environment labels and correlation; review redaction and sampling; cap cardinality, retention and cost; verify export failure isolation; measure representative cold/warm workloads; configure named responders and test actual receiver delivery. Choose thresholds from observed baselines, not invented budgets. Check ingestion with real queryable evidence; an exporter HTTP response or an empty dashboard is not proof of monitoring coverage.

| Proposed alert | Investigate | Responsible operator |
| --- | --- | --- |
| Website/API availability or certificate failure | DNS/HTTPS, routing, recent artifact, health and AWS incidents | Hosting / release |
| Sustained errors or slow saves | Route, request IDs, cold/warm behavior, database connections/queries and provider timing | Engineering / database |
| Unresolved writes, duplicate-looking credits or approvals | Original command receipt, business record and immutable evidence | Engineering + Owner |
| Database/storage saturation or backup failure | Actual metrics, capacity, retention and latest successful recoverable point | Database / AWS |
| Telemetry loss during known traffic | Configuration/export path and receiver, not just an empty chart | Monitoring |
| Advisories, failed update checks or cost spike | Exact dependency/digest or resource usage, account and recent changes | Maintainer / AWS |

**Draft operational targets.** The Owner confirmed that targets, thresholds, responders/destinations and a restore-drill receipt are not yet agreed or available, and authorized drafting first. The following values are concrete review proposals, not active alarms, measured budgets, SLAs or accepted recovery commitments. Current alert-rule IDs, receiver/contact-point IDs, primary responder, backup, destination and coverage hours are **unassigned/unverified**. Do not infer24/7 cover or use a repository/GitHub username as a notification address. No alert is provisioned or sent by this documentation.

**Availability and TLS proposal.** Probe approved frontend content and the correctly routed API readiness endpoint once per minute from two independent locations. Critical after both locations fail three consecutive checks; clear after both succeed three times. Use non-mutating requests and verify the expected marker and trusted certificate. A live-only probe cannot establish database readiness; no synthetic booking or provider write is a health check. Propose certificate-expiry warning below21 days and critical below7 days, clearing after a trusted replacement exceeds21 days. Review renewal timing, maintenance and false positives before approval.

**Errors and latency proposal.** With complete unsampled request counters, warn at5%5xx over10 minutes with at least20 requests and escalate at20% over5 minutes with at least20 requests; clear after10 minutes below warning. Sparse traffic still requires investigation for an affected user, but is not a statistically meaningful rate. Route/environment labels must exclude customer identifiers. For latency, establish representative per-route cold/warm p50/p95/p99 and sample counts first; propose a sustained p95 above twice that approved baseline for10 minutes as an investigation trigger, not a fixed response-time SLA. No baseline or latency alert is currently accepted. Failure-biased sampled traces cannot supply true request/error rates.

**Integrity, capacity and recovery proposal.** Any confirmed cross-record disclosure, duplicate credit debit, unauthorized remuneration approval or corrupted durable receipt is critical irrespective of traffic; clear only after recorded containment/reconciliation. An unresolved user command remains bound to its original key; alerting must never retry it. Propose a warning for database free storage below20% for15 minutes, critical below10% for5 minutes, with recovery above25% for15 minutes; use actual provisioned storage and autoscaling limits and validate thresholds against growth. Warn on any failed expected backup job or a latest-restorable-time lag greater than the approved RPO; this requires an inspected backup schedule and RDS recovery metadata. A source template or snapshot filename is insufficient evidence.

**Monitoring/security proposal.** A separately configured heartbeat missing for10 minutes or three exporter failures in5 minutes should warn; clear only after queryable ingestion and heartbeat recovery. No application traffic is not proof that telemetry failed. Triage new high/critical dependency findings on detection; verified remediation and deployment/re-scan, not closing a PR, clears deployed exposure. GitHub notifications and Grafana receivers are independent channels; both need actual account settings and delivery acceptance.

**Routing and acceptance to complete before activation.** Record the named primary/backup, exact destination, coverage timezone/hours, environment/service, signal source, query, evaluation/clear/no-data/error policy, rule/contact-point IDs and linked incident procedure. Proposed critical acknowledgement/escalation is15 minutes during explicitly agreed coverage; warnings go to the next staffed period unless impact warrants escalation. These are unapproved proposals. Group by environment/service/symptom, never raw health/client/session data. Test a synthetic firing through delivery, acknowledgement, escalation, resolution and deduplication; retain redacted timestamps and receiver evidence. Give maintenance silences an owner/reason/expiry and never silence unresolved integrity breaches as routine maintenance.

## 5. Incident response and recovery

1. Record Singapore/UTC times, environment/account, hostname, deployed revision/digest, affected role/operation and safe request IDs. Assign an incident owner and update cadence.
2. Prioritise data exposure, lost/duplicate business effects and account compromise, then availability and performance. Preserve original evidence before changing anything.
3. Inspect recent source/configuration changes, health, AWS incidents and matching logs/receipts. An accepted source PR does not identify the current deployment.
4. Make the smallest reviewed correction with the required authority. Do not replay an uncertain save under a new key, edit approved remuneration to force agreement, erase history, reset the database or weaken MFA/permissions.
5. Verify the affected records and permissions, then run arranged role checks. Reconcile outstanding outcomes; one successful request does not close every affected case.

### 5.1 Symptom guide

| Symptom | First checks | Recovery / stop condition |
| --- | --- | --- |
| Wrong page or site unavailable | Hostname, TLS, CloudFront/static artifact, cache and API routing | Restore only an identified compatible artifact/route; preserve other domains and mail records |
| API not ready | Database connection, actual migration heads, auth setting and release compatibility | Diagnose failure before retrying migration or changing grants; never reset populated data |
| Sign-in/code fails | Correct developer identity/pool, verified email, expiry, provider status and resend limits | Reconcile pending email/provider outcomes; do not repeatedly send codes or disable required MFA |
| Save timed out / connection lost | Original actor, key, receipt and current record | Observe automatic receipt checks. The same action can retry the retained intent after confirmed absence. Verify there was only one creation or debit. |
| Conflict after another user saved | Reviewed version versus current authorised record | Refresh/review latest values and deliberately reapply; never silent overwrite |
| Duplicate-looking credit/pay | Session acknowledgement/credit evidence, approval snapshot and original receipt | Engineering/Owner reconcile exactly-once effects. Approval is not a bank transfer; do not make a compensating financial action blindly |
| Old private data appears after identity/assignment change | Current session, role, assignment and request generation | Contain access through authorised controls; retain evidence and fix scope regression before accepting recovery |
| Video missing, expired or access denied | Current attachment/scope, original expiry, object bytes and cleanup leases | Do not restore expired access, extend expiry or publish metadata for missing bytes; follow retained media/Undo rules |
| Slow but eventually successful | First/repeat action, device/network, request duration, cold starts and DB queries | Record usability impact. Do not double-click/replay writes or change timeout limits to hide it |
| CI browser installation stalls | Failed step, runner image, source-selection output and package-download timings | [prepare-browser-apt.py](../scripts/prepare-browser-apt.py) selects the reviewed archive. Preserve budgets and verify actual download cause; this is not an application regression by default |

### 5.2 Operator-assisted lost-authenticator recovery

Check [recovery activation](deployment/workflows/index.md#staff-authenticator-recovery) if status is unavailable. The Owner can reset active Admins and Trainers. An Admin with **Reset Trainer Authenticators** can reset active Trainers only. First verify the person independently. Check their profile and email, choose **Security → Reset**, then enter your own fresh authenticator code. Staff must register their own replacement at next sign-in. Only the Owner may delegate Trainer recovery. A previous two-entry Owner needs the operator procedure below before the first in-app reset.

An uncertain response requires reconciliation. Check the request UUID, actor, identity and completion time in `authenticator_resets`, the identity state and provider audit records. A completed receipt needs no further deletion. For an open receipt keep the identity inactive. Verify the exact provider outcome before restoring access and closing the receipt in the same reviewed transaction. Never replay a provider write on a timeout.

For the Owner, an independently authorized operator follows [BR-008](business-rules.md#br-008) and the steps below. Obtain the applicable provider and database authorization before live action.

1. Open an access-controlled recovery case. Independently verify the person against trusted records; record the verifier, approving operator, case reference and timestamps. Never collect passwords, codes or TOTP secrets in the case.
2. Verify the AWS account, Singapore region, pool/app client, staff UUID, immutable issuer/subject and provider Username. Use `python -m app.auth.admin check-config` in the reviewed environment. Confirm the same enabled provider identity and verified recovery address. Stop on a mismatch, pending email change or unsupported second factor; pool-wide software-token MFA stays required.
3. In a reviewed database transaction, lock the exact authentication account then mapped identity and set that identity inactive, matching all bound identifiers. The existing identity trigger advances its epoch and closes its sessions; old challenge flows also lose authority. Record the transaction receipt and verify revocation. Do not deactivate the Trainer/client business records or touch another identity.
4. With separately authorized operator IAM, call Cognito `AdminUserGlobalSignOut`, then `AdminDeleteSoftwareToken` for that exact pool/Username. Retain sanitized request IDs and CloudTrail evidence in the case. Never replace the user/subject, disable pool MFA or use MFA preference changes as a factor reset. The app cannot reset the Owner.

   In the operator procedure, keep the old encrypted credential until provider removal is confirmed. Then lock the reviewed account, clear only its factor and pending setup before restoration and preserve audit records. In-app staff resets clear the local credential when suspending the identity.
5. Confirm the same enabled subject has no old software-token registration. A timeout or uncertain response leaves the application identity inactive; reconcile the exact action and provider/audit evidence before proceeding. Do not blindly repeat a reset that could erase a newly enrolled authenticator.
6. After confirmed reset and a coordinated handoff, restore only that mapped identity to active in a reviewed transaction. Its epoch advances again; old sessions/flows stay invalid. The staff member signs in, enrolls their own authenticator and proves fresh sign-out/re-login. Check required MFA and close the recovery case with evidence; suspend access again if verification fails.

The full backend gate includes [the synthetic recovery drill](../backend/tests/test_mfa_recovery_drill.py) and [actual HTTP worker crash/restart tests](../backend/tests/test_process_restart.py), using isolated PostgreSQL. Cognito reset responses are SDK-stubbed; an authorized real-provider recovery and deployment-specific execution receipt remain separate acceptance.

## 9. Operational records and handover

For each incident/change retain: named owner, Singapore/UTC timestamps, environment/account/resource identities, source/run/artifact/digest, reason/scope, applicable BR/UAT IDs, redacted evidence, approval, observed before/after behavior and remaining actions. Store completed user worksheets and sensitive incident evidence in restricted records, not in blank worksheet masters or public PRs.

Before handover, name primary/backup responders; confirm access/MFA/billing; reconcile current artifacts and dependency findings; exercise role UAT, alert delivery, rollback and restore; document residual risks and obtain Owner acceptance. [Code owners](code-owners/index.md) locates implementation modules, not on-call people. M7 processing, public/member delivery and M10 monitoring remain governed by [Progress](../PROGRESS.md), not completed by this document.

## Deployment documentation

Deployment setup, configuration, workflow explanations, rollback and infrastructure policy now live in the [deployment folder](deployment/index.md). Use its [CloudShell master setup](deployment/master-script/index.md), [workflow guide](deployment/workflows/index.md) and [infrastructure inventory](deployment/infrastructure.md).


### Recording save and playback checks

Record a short synthetic clip, then a 55-second clip. After preparation, watch the saving indicator until the session confirms the attachment. The dialog should close onto the enabled camera with its green tick. Interrupt the confirmation read after a successful upload. Restore connectivity and watch the original action. After an unresolved banner, press **Save Video** again with the original selection. Verify one upload, one attachment and no page reload. Reopen and tap Play. A blank frame before playback is not proof that the upload failed. Check fresh-login playback and the stored attachment before declaring persistence accepted. Record the device/browser and installed-app mode for physical acceptance.

Keep an Owner session open while the Trainer attaches, replaces or removes the recording on another device. Open the camera on the first device. A stale version triggers one forced detail read and another review for that exercise without a new prompt. Expect the latest expiry and clip, or the empty slot after removal if editable. Check a changed assignment, an exercise removed from the plan, a second racing save and dismissal during refresh. Confirm no unauthorized media request or repeated write.

Check old and new clips in iPadOS, iOS, Android and Windows. Play and seek in the actual received file. Confirm the duration, orientation, captions and chosen audio. Compare the numbered MP4 inside the ZIP with the file passed to the share picker. For converted WebM or fragmented originals, compare the source timeline and audio separately. Use a synthetic client to fill each health form, save under its original name, reopen and import. If the preview does not expose interactive controls, open the saved PDF in a form-capable reader. Printing to PDF can discard fields.

For an Owner, assigned Trainer or directly authorized Admin, Export Summary prepares the PDF and all selected recordings while open. Download ZIP saves the PDF and selected video files. Deselect every recording for PDF alone. Share files requires device support for the complete combination. If preparation fails, check the named exercise, recording expiry, assignment and session version. Retry or deselect the affected clip. A device transfer error does not confirm delivery. A cancelled share leaves selections intact. Admin sharing requires **Manage Sessions and Schedules**. When off, hide sharing and reject the submission without a request for approval.

Failed metadata/preparation retains the original File while the dialog stays open. A fitting unprocessed original requires explicit Save Video consent: captions and the requested audio transformation have not been applied, and no later conversion occurs. Failed or uncertain saves retain their original recovery rules; do not create a second upload to resolve a lost receipt. Closing the dialog releases unsaved bytes. Recording trace/export UI has been retired; no trace download is required.


### Installed app updates

When opening an installed app, the weightlifting loader stays visible while Fitfinity checks for a replacement. This includes downloading a newly available version. In one connected window it can apply the update and reload once before sign-in or daily verification. It prepares private views after verification. The same check runs before a new daily verification prompt on a returning workspace, even if the last check was less than an hour ago. The workspace locks immediately. Returning from Authenticator to a prompt already on screen preserves the code entry.

An ordinary authenticated return keeps the current screen. Automatic checks on these returns are limited to once an hour. During a download, the header shows **Updating** with file progress, then **Reload**. Connection alerts take priority. An edit, recording, open dialog, pending save or second window prevents automatic switching on return. If a check fails or takes over 15 seconds, continue on the current version. Tap **Reload** once. If you are busy, the banner explains what is waiting. Finish or discard the edit and close the popup. If a Notes save is interrupted, wait for the automatic checks. If the banner still cannot confirm it, return to Notes and use the same Save action to check the original submission. An unconfirmed save can still be waiting after you close the editor. The update proceeds when the app is visible, online and idle. If another window blocks activation, close that window and tap **Reload** again. Account bookmarks open the signed-in person’s Profile. Routine checks run silently and the header only shows download progress or a ready update. Avoid clearing app data or reinstalling.

A window still running an older release keeps its existing update interface until it has loaded this version. Save any changes and close all app windows before reopening if necessary. Physical iPad and Samsung acceptance remains separate from local browser evidence.

To investigate a brief shimmer, open **App diagnostics** in the profile menu and start recording. Visit the affected view, switch apps, return, and visit it again. Copy the report and stop recording. A changed page identifier with a new page-start event means the browser created a new document. On an installed app with a valid session, look for preparation-restore before the first workspace view. The same identifier across hidden and visible means the existing document survived. A shimmer-visible event marks a group of rendered placeholders. It does not capture private labels or prove the cause. Compare the timing with session verification and cache misses.

## Installed-app return diagnostics

Select **Avatar → App diagnostics → Start recording**. All staff roles can record without leaving their page. Starting again clears the previous recording. The report stays on the device for up to 24 hours and retains the latest 100 events. Expired data is removed on the next diagnostic access. Only share the copied report with the intended reviewer. Use **Stop and clear** after review.

**App returns.** Switch apps, return, reopen the panel and select **Copy report**. A different page ID identifies a new document. The same ID with a brand-loader event indicates a loader remount. `discarded:true` confirms browser discard. Other values do not rule out a relaunch. Compare preparation times and cache hits and misses before attributing a restart to Android battery management.

**Health forms and session export.** On the installed phone, test both the toolbar and one opened form. Compare `pdf-picker-open` with `pdf-picker-return`, `pdf-wait-access` and `pdf-preview-request`. Cancelling the picker can leave only the open event. A blocked picker can report `pdf-picker-failed`. For sharing, compare `pdf-export-request` and `pdf-export-ready`. For session summaries with recordings, compare `export-video-read` against `export-video-prepare` in milliseconds. Reads overlap, so measure total tap-to-ready time separately. Compare two newly saved one-minute clips against existing WebMs if available. Check save time, playback timing, captions, audio choice and the PDF plus both separate MP4s. Legacy files can still require conversion at each export. These events contain no filenames, answers or media.

**iPad rotation.** Start in landscape in the installed app with system Rotation Lock off. Close the panel, switch apps and return to exercise the normal lock request. Open Add Trainer with synthetic details. If the display turns upright, edit the same draft in portrait and check the values again in landscape. Discard the draft, reopen the panel and select **Copy report** without restarting recording. Record whether the display rotated and whether editing stayed available.

- Each `orientation` row contains the app's target, the orientation it detected, installed mode and the manifest variant linked by the page. The variant cannot verify which settings iPadOS applied at installation.
- `unsupported` means the browser did not expose the lock method. `available` only confirms the method exists. Match `requested` with `resolved` or `rejected` by page and request number. A rejection includes a general error category.
- A resolved request followed by portrait on the same page means the app detected rotation after acceptance. Portrait is supported. Treat a blocking rotation prompt, a lost draft or a hidden control as a failure. Check the installed build before reporting a prompt.

## Performance diagnosis before capacity changes

1. Read live Lambda reserved/provisioned concurrency, alias/version, memory and configured database pool before proposing changes. `hosting_design.py` declares2 reserved and512MiB; historical receipts recorded10 and release resumption uses observed capacity. Neither is a fresh live readback.
2. Separately measure cold app launch, warm repeat navigation and Samsung app return. Record API count, status codes (including429), request waterfall and durations. Use the opt-in return diagnostics to distinguish document recreation from a retained page. Do not export credentials, cookies or private API bodies.
3. Correlate Lambda Throttles, ConcurrentExecutions and Duration with cold-start Init Duration from REPORT logs or configured telemetry. Check RDS CPU, memory, connections and slow/query-wait evidence. An idle interval does not guarantee a cold start; VPC presence alone does not identify its cause.
4. Raise reserved concurrency only for demonstrated capacity pressure and verified database/account headroom. Reserved capacity is a ceiling/reservation, not provisioned warm capacity; synchronous excess requests can fail instead of waiting, and the client does not blindly retry429. The one-connection default is per pool/runtime, not a proven global database connection count.
5. If cold initialization dominates, benchmark memory/CPU settings and consider provisioned concurrency on the invoked alias/version. One provisioned environment does not cover all overlapping traffic. Verify current Singapore-region architecture/memory/hour pricing; do not promise a fixed monthly cost. Scheduled pings do not guarantee warm capacity and are not configured by this plan.
6. If many warm calls dominate, reduce measured API/SQL round trips while preserving server authority. Existing memory-cache freshness is120/300/900seconds by resource, and verified identity reuse already exists. Do not add a competing /me cache or remove daily-MFA/session-change checks. A browser restart loses the memory working set even when the server session remains valid.

The earlier181→131 requests and approximately5.1→3.4seconds are synthetic local preparation measurements, not AWS production/developer latency. This procedure authorizes no capacity changes or paid resources by itself.
