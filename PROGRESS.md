# Fitfinity current progress and handover

*Documentation review · 18 December 2026, 16:09 SGT*

## Current work

The task branch `feat/one-authenticator-owner-recovery` builds on [PR 238](https://github.com/LimYouSheng/FitfinityReact/pull/238). It combines first sign-in and daily verification under one authenticator entry and lets the Owner recover Admins and Trainers and delegate Trainer recovery separately. See the [runbook](docs/runbook.md) for operator-assisted Owner recovery and the [journey](docs/journey.md) for local evidence.

The repository [Oracle](tests/visual/oracle/screens.json) covers the Security tab and sign-out prompt in both themes. The [permission cases](tests/visual/oracle/profiles.js) cover the three independently collapsible Admin sections, the four Danger Zone controls and the six Trainer permissions. The [recovery cases](tests/visual/oracle/security.js) cover delegated Trainer reset and replacement setup. The latest permission layout passed 157 frontend tests and 24 strict Oracle comparisons. The earlier recovery checks included 213 backend tests. The release planner passed the offline infrastructure gate. All four integrated API browser shards passed on the first [PR 239](https://github.com/LimYouSheng/FitfinityReact/pull/239) run. After correcting the dashboard styling, Security references and weekly scheduling fixtures, 136 PostgreSQL cases, 75 strict visual cases and the button consistency test on three browser profiles passed locally. All 1,386 screenshot checks passed on the following run. Two tablet API cases still timed out on GitHub after the trace adjustment. They passed locally in sequence. The [runner](scripts/verify-api-browser.mjs) now uses one worker only for tablet shard 1. The [verification checks](scripts/verify-quality.test.mjs) retain all 498 API cases. Check the latest commit’s full GitHub results before merge.

New purchases at signup and in Add Package use **Available from**. The first scheduled session fixes the start and inclusive expiry. Existing purchases retain their dates. See [BR-038](docs/business-rules.md) and the [Owner worksheet](docs/uat/owner.md). Full CI for the latest changes, coordinated deployment with revision 0069 and live provider verification remain outstanding. Existing separate keys cannot be combined automatically. Arrange operator recovery for the affected Owner before testing staff resets. Verify invitation delivery with designated inboxes and run systematic Developer UAT before Client UAT, including [LIVE-04](docs/uat/owner.md#account-delivery-and-assisted-recovery).

[PR 239](https://github.com/LimYouSheng/FitfinityReact/pull/239) adds event-driven inbox refresh, current package Trainer routing, private email failure notices and optional device notifications. Before activation, follow [live inbox setup](docs/deployment/workflows/index.md#live-inbox-and-device-alerts). The original authentication head passed GitHub checks. The updated branch requires fresh CI and live device verification.

The [first Owner invitation](docs/deployment/master-script/index.md#first-owner-invitation) uses the same Cognito email as Admin and Trainer invitations. Release it once after linking the Owner. The shared email includes pre-sign-in role links. Browser installation after sign-in uses the verified account role. Keep separate Owner and Trainer accounts and complete the [two-install iPad check](docs/uat/owner.md#two-home-screen-apps-on-one-physical-ipad) after deployment. The [template change](docs/deployment/email.md#real-aws-resources-and-ses-sandbox) requires a separate Cognito stack update.

## Developer deployment

[PR 233](https://github.com/LimYouSheng/FitfinityReact/pull/233) merged at `de92db43`. The [developer deployment](https://github.com/LimYouSheng/FitfinityReact/actions/runs/49774146304) succeeded. Its image exception applies only to that release. This historical release does not establish the current deployed revision. Verify the live schema before applying revisions 0067 and 0068. Follow the [recovery activation procedure](docs/deployment/workflows/index.md#staff-authenticator-recovery). The developer pool invitation needs the single-entry instructions. The runtime role and separate boundary both need the pool-scoped reset permissions. Keep the matching session and refresh lifetimes.

## Remaining work

### Client launch prerequisite

Reconcile the [first-install scripts and GitHub credentials](docs/deployment/master-script/index.md#client-launch-rehearsal) in a separate bootstrap task. Test the complete sequence, interruption recovery, a repeat deployment and protected role selection in a fresh target before client launch. Keep the existing developer installation intact.

### Interaction and permission work

1. Reproduce the reported rotation on the Android phone and iPad home-screen installations. Record the installed build and behaviour before and after rotating. This branch does not change orientation handling. The installed phone currently remains interactive if the portrait request fails. On the installed iPad check for the blocking portrait prompt. Keep [UAT-089](docs/uat/owner.md) open until both physical checks pass. Check the [Owner walkthrough](docs/uat/owner.md#owner-and-trainer-walkthrough) in both themes with designated accounts. Include direct and approval-required Trainer availability, incomplete intake, acknowledgement correction and pay reconciliation.
2. Check delivery of three recordings and a PDF on installed phones and tablets. Inspect the received PDF and play each video. See [UAT-051](docs/uat/owner.md).
3. Decide [push audiences by role](docs/code-owners/notifications.md#device-alerts) before enabling any device events. Do not replay inbox history. Check the five-minute provider window for eligible events.
4. Keep the [remaining recovery audit](docs/code-owners/technical-behavior.md#recovery-checks-by-feature) separate. Check stale versions, removed records, uncertain writes and offline recovery without weakening MFA, approval or receipt checks.

### Deferred: app-wide click safety and idempotency audit

Review every mutating action for double clicks and concurrent submissions. Freeze the reviewed values and command identity, prevent duplicate effects on the server and reconcile the original receipt after a lost response. The UI must distinguish a confirmed rejection from an unknown outcome. Navigation may retry reads but must never replay writes automatically.

Cover double clicks, lost responses after commit, repeated confirmation, navigation, remount and competing requests. Use isolated synthetic data to verify the API transaction, receipt and UI together. Confirm the intended effect occurs exactly once and that changed values cannot replace an uncertain original attempt.

**Future database inspection access:** configure a private operator connection as deferred post-deployment work through CloudShell VPC or an approved VPN/SSM path, with a dedicated read-only PostgreSQL role for table structure, row counts and authorized record inspection. Keep RDS private and credentials out of chat/source. Controlled corrections require separate write authority, reviewed SQL, transaction/result checks and recovery evidence; migrations are not a substitute for routine record editing. Acceptance: verify TLS, read access, rejected writes, scoped privileges and a reusable client-account procedure. This is planned, not configured, and does not block the current release.

**Post-deployment resource controls:** [Runbook AWS policy](docs/deployment/infrastructure.md#aws-resource-and-retention-policy) is the canonical approved developer retention/capacity/cleanup policy. Implement and verify its remaining controls after the first automated developer deployment; review cleanup tooling separately. Dependencies: live inventory and protected current/rollback/uncertain-operation evidence. Acceptance: exact target ownership, deletion previews, protected-reference/lease rejection, interrupted-work recovery and schedule/receipt verification. Preserve business records after deactivation. Client-production limits remain separate.

**Post-deployment data cleanup and lifecycle sequencing:** audit expired auth/session records, detached or abandoned media, temporary workers, upload fragments and operational artifacts against [Data lifecycle](docs/data-lifecycle.md) and the agreed Runbook policy. Review function/workflow ordering and resource ownership across success, failure, timeout, cancellation and restart so partial execution does not leave orphaned resources or zombie processes. Include subprocess/worker shutdown and reaping, database connection/transaction release, temporary-file cleanup and cloud helper teardown. Use bounded batches, leases, idempotent retries, durable intents/receipts and recovery reconciliation where appropriate; avoid blind finally-block deletion when a write outcome is uncertain. Acceptance: dry-run inventory; protected business/current/rollback/in-flight resources retained; fault-injection evidence for each lifecycle boundary; eventual cleanup verified without duplicate effects or leaked workers/connections. Inspect schedule execution and backlog visibility. This is planned follow-up, not authorization to delete live records or resources now.

**API scaling with database size:** extend the endpoint-by-endpoint audit below with reproducible synthetic PostgreSQL datasets at increasing sizes and realistic historical/foreign-record distributions. Agree dataset tiers, concurrency and endpoint latency/query budgets before measurement. Compare SQL counts, EXPLAIN ANALYZE/BUFFERS on isolated data, rows scanned/returned, indexes, pagination/date-window correctness, payload sizes, p50/p95 latency, memory, connection-pool saturation and lock contention. Verify UI loading/error/empty/pagination states and reload persistence at larger sizes. Acceptance: repeatable before/after evidence showing bounded work for bounded requests, no N+1 growth or silent truncation, preserved authorization and explicit remaining scaling limits. Coordinate with A1–A6 rather than creating duplicate optimization PRs; no unapproved live load tests.

**Post-deployment API audit queue — one finding per PR.** Measure the endpoint before setting a lower query budget. The [directory checks](backend/tests/test_directory_api.py) separate full requests by role from one-versus-ten client preparation. Keep comparable scopes for calendar and inbox measurements. Explain each retained query and compare plans, payloads, contention and latency on isolated data. Preserve authorization, revocation, idempotency and recovery after uncertain writes.

| Order | Separate PR scope | Required evidence / rollout boundary |
| --- | --- | --- |
| A1 | Remaining directory locks and query cost | Re-measure current reads/locks; preserve per-package trainer assignment and no-mutation directory reads. Do not reinstate promotion. |
| A2 | Query overhead | Break down auth/maintenance/domain reads, skip empty enrichment and batch repeated lookups; enforce reviewed before/after budgets without per-row query growth. |
| A3 | All-history calendar | Bounded date-window reads with explicit open/history paths; prove complete authorized results, realistic plans/payloads and UI navigation. |
| A4 | Directory/inbox snapshot ceilings | Server pagination/filtering/stable ordering and matching UI; prove no silent truncation, leaks, duplicates or missing records across updates. |
| A5 | Refresh failure coupling | Scoped domain failure/retry while preserving verified-authority checks, draft recovery and retirement on revocation/account change. |
| A6 | Stalled-request handling | Measured read/upload deadlines and actionable pending UI; interrupted writes retain original identity and reconcile before retry. |

Dependencies: repeatable developer deployment for physical acceptance, then existing contracts and isolated baseline probes. Audit each remaining named API against business rules, transaction/query behavior and UI states; use Pass/Gap/Untested rather than inheriting acceptance from the original operation count. Test fixes locally first, run complete final-head CI, then deploy reviewed changes through Actions for controlled synthetic developer testing. No production load or customer records.

Follow the [full roadmap in Journey](docs/journey.md#full-milestone-roadmap). The original 55-operation source target is complete; do not repeat accepted integrations or mark later milestones complete from this count.

1. Resolve or explicitly disposition the deferred UI findings below before physical acceptance, then prepare the remaining environment-specific M6 acceptance described below through separately authorized release work. The source-exit implementation is accepted; do not repeat it or infer live acceptance from synthetic-provider tests.
2. Verify remaining M7 work on durable events, scheduling, notifications, media processing and retention, preserving provider and deployment boundaries.
3. Prepare M8/M9 release, real Cognito, Owner/Trainer UAT, physical-device and populated recovery evidence. Actual AWS changes, provider actions and deployment require their own authorization.
4. Schedule the M10 packages below by dependency and launch criticality; mutation, latency and Grafana remain planned; dependency automation/audit is partially implemented, with remaining supply-chain work under H4.
5. Map business privacy/retention clauses using [Data lifecycle](docs/data-lifecycle.md); approve category-specific periods and exclusions before any general disposal implementation. Verify existing auth/media worker scheduling and backup/object-copy settings through separately authorized environment work.
6. Deliver the separate public website and its content management after staff-portal acceptance. Preserve the canonical document ownership, the user-requested docs/versions.md inventory, docs/code-owners/index.md navigation map and docs/uat/ role worksheets and any saved work present in the active environment.

7. **Approval vetting UI cleanup — deferred.** Review all approval screens for a consistent, uncluttered layout rather than polishing only Exercise Library. Depends on stable proposal/decision contracts, protected attachment preview and approved publication behavior. Exercise Library’s Messages → Review panel should show requesting Admin/time and new/edit intent; name/category/description/proposed active status; playable video or image preview with filename/size; current-versus-proposed changes for edits, including attachment replacement/removal; and **Approve & Save**, **Reject**, **Back**. No library-wide Publish button is agreed. Acceptance evidence: desktop/phone/tablet readability and keyboard navigation, complete exact-intent review, foreign-attachment denial, stale-review rejection without overwrite, rejection preserving the existing entry, original-key recovery after lost responses, and fresh-login verification that Trainers see only the approved version. Rollout boundary: no visual redesign now; resume with a reviewable design before implementation, preserve server guards, and obtain complete final-head verification before source acceptance. No AWS/provider actions are authorized by this backlog.
8. **Physical typography review.** Verify readability and zoom on phones and tablets, including Admin group hierarchy, calendars and saved video previews.

### Dependency/security maintenance and deferred refactors

Check the current status of alert 27 and repository settings with authorized access. Review Python custom lock and Compose update automation, vulnerability coverage, SBOM, provenance and runner dependencies. Check current alerts separately from deployed remediation. Preserve existing work on deferred backend router and feature extraction.

### Developer AWS UAT preparation

Use the blank [Owner](docs/uat/owner.md), [Admin](docs/uat/admin.md) and [Trainer](docs/uat/trainer.md) worksheets with designated developer-AWS identities and actual device/revision evidence. Arrange assisted fault/recovery cases before execution. No worksheet is a completed live test.

### M6 exit evidence — source accepted, external acceptance open

Source exit, attribution, actual HTTP-process restart and synthetic identity/recovery evidence are retained in [Journey](docs/journey.md#complete-journey) and the [operation matrix](docs/api-contract/index.md#domain-operation-inventory). Remaining acceptance: current-source Lambda/database rollout, real Cognito enrollment/recovery, desktop/Samsung/iPad role UAT and populated recovery. Legacy attribution without original evidence remains unresolved; no customer backfill is implied. Bind source, artifact, environment and applicable authorization before execution.

### M10 work packages — planned

The remaining work covers dependency automation and audit coverage, mutation testing, latency campaigns and OpenTelemetry with Grafana.

M10 depends on stable domain contracts and isolated test evidence; environment-specific rollout also depends on the relevant M8/M9 release preparation. This is the only task ledger. Priorities below follow integrated-operation evidence; introduce tools only in a scoped implementation task. No paid services, AWS changes or deployment are authorized merely by this list.

| ID / priority | Scope | Dependencies | Acceptance evidence | Rollout boundary |
| --- | --- | --- | --- | --- |
| H1 / next | Mutation testing for critical JS/Python authorization, scheduling, credits, idempotency and persistence | Real-DB coverage map; stable focused tests | Baseline mutants by owner, classify surviving/equivalent/uncovered mutations, repair meaningful gaps; justify per-area gates from baseline, retain time/cost report | Start bounded locally/CI; do not substitute mock-only mutations for DB invariants or set arbitrary global score |
| H2 / next | Latency/throughput/errors/resources; p50/p95/p99, concurrency, representative data, cold/warm starts, DB queries and browser performance | Repeatable isolated data, functional correctness, source/environment fingerprints | Bounded baseline/fault/overload cohorts; sample counts, duration, query/connection/memory/CPU data and browser vitals; measured budgets and regression thresholds after baseline | Synthetic isolated targets first; no production load or claimed Lambda cold-start evidence from local containers |
| H3 / next | Verify current CodeQL results, severity enforcement, secret scanning, permission regression, rate limits, dependency failures and recovery after interrupted writes | Permission matrix and operation coverage | Negative-role/foreign-record checks, forged actors, stale authority, 429/503/disconnect/restart recovery and no duplicate/partial writes; review false positives | Inspect supported GitHub controls before enabling; provider faults synthetic; no credential disclosure |
| H4 / next | Dependabot for npm/Python/Actions/container images; supply-chain review | Inventory exact pins/lockfiles, supported update ecosystems and CI | Grouped reviewed update PRs, lockfile/hash validation, vulnerability severity/triage deadlines, all final-head CI; assess SBOM and artifact/source provenance with verified digest | No auto-merge or unreviewed runtime updates; account settings remain unverified until read; provenance generation is not deployment |
| H5 / later | OpenTelemetry traces/metrics/structured logs and Grafana dashboards | H2 baseline, threat/data review, stable request correlation | Cross-layer correlation, latency/error/saturation dashboards, proposed SLOs/error budgets and actionable alert/runbook exercises; redact health/PII, tokens/cookies, SQL parameters; test sampling, retention, cardinality, export failures and cost caps | Prepare default-disabled instrumentation first; separately approve stack/credentials/ingestion/production activation; no planned-capability claim |
| H6 / release | AWS release readiness and production operations: health/readiness, synthetic checks, incidents, rollback, backup/restore, migration recovery, capacity/cost | Tested source/artifact and migration inventory, H2/H5 where relevant; reviewed recovery environment | Client-account 14-day retention deferred until account-plan upgrade and migration, with eligibility/cost verification and a new destination-bound plan; reviewed image/provenance/grants/rollout plan; version/digest-bound health and synthetic evidence, incident ownership and drills, measured RPO/RTO, populated restore/forward-recovery and rollback constraints, capacity/cost alerts | Isolated restore drills first; never replay bootstrap, rewrite applied migrations, touch customer data or deploy under source authority |
| H7 / ongoing | Documentation/test impact and obsolete artifact audit | Source reference/loader scan and owners | Updated affected tests/fixtures/inventories, preserved first failures, no stale status, meaningful purpose comments; retain historical evidence by immutable link | No blanket deletion, architecture transplant or comment-only churn; retain the PR59/63 cleanup evidence |

Full dated receipts, first failures and superseded checkpoints live only in [Service Journey](docs/journey.md#complete-journey).

**Release discovery acceptance.** Verify the [coordinator](docs/deployment/workflows/index.md#coordinated-release-and-explicit-recovery) against the selected target. Check runtime, hosting, image, IAM, networking, feature configuration, private schema and grants. Require fresh observations with authenticated producer and operation identities. Stop on missing authority or conflicting evidence. Confirm cleanup of the temporary worker and verify the deployed version independently.

<!-- Compatibility anchors for historical Progress links; content moved to Journey. -->
<a id="retained-ui-and-deployment-history--earlier-evidence"></a>
<a id="offline-entry-loader--local-follow-up-4-december-2026"></a>
<a id="structure-first-loading-and-explicit-app-updates--current-local-work-4-december-2026"></a>
<a id="retained-image-acceptance-after-pr196-deployment-hold--4-december-2026"></a>
<a id="schema-current-cloudshell-completion-correction--4-december-2026"></a>
<a id="resume-recovery-workflow-and-visual-ci-scope--4-december-2026-singapore"></a>
<a id="compact-action-sizing--merged-physical-acceptance-remains-separate"></a>
<a id="cumulative-ui-audit--retained-scope-3-december-2026"></a>
<a id="immediate-priority--finish-ui-restoration-and-activate-persistent-login-3-december-2026"></a>
<a id="active-local-work--ui-restoration-and-complete-visual-review"></a>
<a id="active-implementation--item-1-stable-background-refresh"></a>
<a id="app-repair-execution-plan--eight-areas-research-checkpoint-2-december-2026"></a>
<a id="execution-order-and-evidence-rules"></a>
<a id="1-refresh-navigation-background-return-and-caching"></a>
<a id="2-video-recording-and-diagnostic-evidence"></a>
<a id="3-signing-ordering-completion-and-signature-validity"></a>
<a id="4-exercise-dropdown-catalogue-and-plan-persistence"></a>
<a id="5-eleven-health-forms--shareexport-import-and-originals"></a>
<a id="6-phoneipad-dates-selectors-and-keyboard-behavior"></a>
<a id="7-email-delivery-and-login-email-changes"></a>
<a id="8-ui-hierarchy-layout-row-actions-and-connection-presentation"></a>
<a id="after-these-functional-slices"></a>
<a id="research-limits-and-next-deliverable"></a>
<a id="deployed-baseline--version11-release-finalization-complete"></a>
<a id="next-owner-change-set--agreed-implementation-disposition-above"></a>
<a id="deployment-campaign--retained-context"></a>
<a id="requested-databaseapi-audit--23-november-2026"></a>
<a id="current-acceptance-boundaries"></a>

Historical checkpoints: [preserved in Journey](docs/journey.md#archived-progress-checkpoints--11-december-2026).
