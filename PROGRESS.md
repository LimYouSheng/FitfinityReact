# Fitfinity current progress and handover

## 16 December 2026 Singapore — Profile and session follow-up

The `fix/clear-exercise-plan` branch combines Oracle revision 16, the profile changes, timed notifications and clearing a saved plan. The profile test now advances beyond the expiry date of a package with unused sessions. It reproduced “Credits left” with the old status logic and passed on desktop, phone and tablet with the fix.

The user chose focused checks locally and full verification in GitHub Actions for this branch. Track [PR 231](https://github.com/LimYouSheng/FitfinityReact/pull/231) for the complete application, visual and security results before merge. The first run exposed a stale phone display assertion and eight Add Package phone references that still showed the previous profile behind the dialog. Staging and physical device verification remain separate. Earlier local-only checkpoints below are historical.

## 16 December 2026 Singapore — Personal and managed profiles

[UI Oracle revision 16](https://drive.google.com/file/d/1PjjdFg5Sa3-AKHDUEZr5iBFMVElKXd6_/view) refreshes 133 images on 57 pages in the same private PDF. My Profile uses the same General Information layout as profiles opened from the directory. The first five fields match across roles. Clients keep their membership, start date, emergency contact and assigned trainers. Staff keep Role and trainers keep their professional details. Profile section fills and row dividers follow the same rules in both themes.

Local browser checks covered all three personal profiles, Owner viewing Admin, Admin viewing Trainer, and both Owner and Admin viewing Client at five widths per theme. The width checks used fixtures. The database-backed browser tests separately verified the Owner’s Admin edits after reload and the Admin’s own contact details and verified email change. The portal context now returns only the signed-in Admin’s contact record alongside the existing approval lookup. Deployment and physical device verification are still pending.

## 16 December 2026 Singapore — Client and Trainer section headings and timed notifications

[UI Oracle revision 15](https://drive.google.com/file/d/1PjjdFg5Sa3-AKHDUEZr5iBFMVElKXd6_/view) replaces 90 screenshots on 30 pages in the same private file. Client and Trainer sections share the Upcoming Sessions heading fill and divider across themes. Editing keeps the heading band and its actions. Holding a touch or mouse press pauses a timed notification. Release resumes the remaining time, even when the cursor stays on the message.

The app changes are local on `fix/clear-exercise-plan`. The assessment PDF actions remain Owner-only in the API workflow. The local demo still lacks that workflow. See [Journey](docs/journey.md) for the checks and remaining release work.

## 16 December 2026 Singapore — Clearing an exercise plan and client profile status

[PR 230](https://github.com/LimYouSheng/FitfinityReact/pull/230) merged as `4b378b6e`. Local follow-up on `fix/clear-exercise-plan` lets staff remove the last exercise from an existing plan, confirm and reopen the session with Start Plan. Clearing does not change the appointment or consume credit. Previous Plan skips cleared plans. The client profile no longer displays “Credits left” when unused credits keep a client active after expiry.

See [Journey](docs/journey.md) for verification and limitations. Run full preflight before publishing. The demo health-form PDF controls remain a separate finding. The later checkpoint above covers touch notifications. Earlier draft PR 230 checkpoints below are historical.

## 15 December 2026 Singapore — Preserve explicit Mark as Unread

The [phone API job](https://github.com/LimYouSheng/FitfinityReact/actions/runs/49552123180/job/152569458647) on `be5e42ef` failed after marking a message unread and reloading. A refresh that delivered the unread row before the popup finished closing could cause the browser Back event to mark it read again. The component test reproduced the second write. The popup now uses the same guarded close path as other message actions and checks the original popup identity. The API test verifies the saved unread state before reload and the rendered row afterward.

Local verification passed 26 Messages unit tests, three real API browser cases, 15 simulator cases, lint and code health. The previous run's queued phone and tablet simulator jobs were cancelled. Review the full GitHub checks on the latest [draft PR 230](https://github.com/LimYouSheng/FitfinityReact/pull/230) commit. The Owner, Admin and Trainer worksheets now include an immediate refresh after Mark as Unread.

## 15 December 2026 Singapore — Browser verification follow-up

[PR 230](https://github.com/LimYouSheng/FitfinityReact/pull/230) remains in draft. On `241192f6`, [all three visual suites](https://github.com/LimYouSheng/FitfinityReact/actions/runs/49541298805), CodeQL, backend, API browser, unit and master checks passed. [Simulator verification](https://github.com/LimYouSheng/FitfinityReact/actions/runs/49541298785) failed in eight cases across four scenarios.

Calendar ranges, trainer activity, reminder dates and the signing hint now use the same short month names, including Sept. The signing hint uses the scheduled gym time. The Undo test waits for the read receipt after closing the message and uses that saved state for each expiry and reversal check. The 12 focused browser cases and 62 related unit tests passed locally, along with lint and code health. Check GitHub Actions on the follow-up commit for full verification. Physical-device acceptance remains open.

## 15 December 2026 Singapore — Revision 14 verification for draft PR 230

The UI workflow on `fix/permission-refresh` splits regression, dark and light into parallel jobs. The inventory maps 246 Oracle entries to 138 states. Both themes exercise every state on phone, iPad and desktop, including 30 states originally illustrated in only one theme. The 828 theme screenshots use local fixtures. Together with 414 existing regression screenshots they give 1,242 visual checks.

Current membership remains visible when a qualifying package has started and health forms are outstanding. A future package does not confer current membership. The master walkthrough retains its existing scope.

Preflight passed all 1,242 screenshot comparisons and 227 quality checks. The local backend suite passed 1,670 tests with isolated PostgreSQL and the prepared dependency image. In the full API browser run, 497 of 498 passed. The phone Admin Undo case hit the 30-second deadline at the final Owner confirmation. The same case passed on desktop and tablet. On a fresh isolated phone run it passed in 19.1 seconds with the same deadline and verified the single reversal.

The remaining full runs moved to GitHub Actions at the user’s request. Physical camera and native sharing still need device verification.

## 15 December 2026 Singapore — Local profile and session updates

An Admin can verify a new login email from My Profile. Browser tests covered resuming verification, signing out and returning to the same account on desktop, phone and tablet with the test identity provider. Session History and Upcoming Sessions share three columns on larger screens. Add package now sits beside the primary action. The [Revision 14 Oracle](https://drive.google.com/file/d/1PjjdFg5Sa3-AKHDUEZr5iBFMVElKXd6_/view) gives each signer a row in Acknowledgement. The eye opens the saved evidence. Correct saves the client signature against the original no-show with no second trainer signature or debit. A legacy no-show without original trainer evidence displays a warning and cannot be corrected from the signing panel.

All three local master journeys passed with Personal Notes and the client-facing summary saved before signing. The walkthrough waits for Completed and both saved signatures before reading the credit balance and checking both signatures after reload. The 30 strict session visual cases passed across three viewports. WebKit used the file attachment fallback. Physical camera, operating system share targets and delivery remain device checks.

## Client participation and membership, 14 December 2026 Singapore

[PR #228](https://github.com/LimYouSheng/FitfinityReact/pull/228) merged as `31fbcc56`. The [PR checks](https://github.com/LimYouSheng/FitfinityReact/actions/runs/49230933354) passed. [PR #229](https://github.com/LimYouSheng/FitfinityReact/pull/229) merged on top as `e1266746`. [Fresh main CI](https://github.com/LimYouSheng/FitfinityReact/actions/runs/49253607371) passed all 22 jobs after a targeted retry of the unallocated desktop runner. The [release coordinator](https://github.com/LimYouSheng/FitfinityReact/actions/runs/49261883216) reached approval. Neither merge deployed the application.

The Owner approved [cross-package client status and signed attendance](docs/business-rules.md#br-039), [automatic membership](docs/business-rules.md#br-057), separate client and purchase badges, and centered remuneration visibility controls. The branch keeps manual lifecycle authority independent of credit exhaustion so renewal and completed-session history remain available. The [interaction work](docs/interaction-audit.md) and migration 0063 are in #228. See [Journey](docs/journey.md) for earlier test evidence.

[Post-merge CI](https://github.com/LimYouSheng/FitfinityReact/actions/runs/49234329563) failed in the desktop renewal reminder test. The merged fix waits for the asynchronous Owner receipt before checking its contents. The desktop, phone and tablet reminder tests passed locally. The fix passed on PR #229. Post-merge checks and deployment remain separate.

Local preflight, the complete frontend unit suite, the affected PostgreSQL tests and the stateful master walkthrough on all three browser projects passed. See [local evidence](docs/journey.md#14-december-2026-singapore--client-activity-across-purchases). The [first hosted run](https://github.com/LimYouSheng/FitfinityReact/actions/runs/49241297321) passed the browser checks. Three role cases in the directory projection test used a stale replacement for the bounded query helper. Revision `15c500ff` uses the real helper with synthetic rows. All 29 PR checks passed at that revision. The [targeted retry](https://github.com/LimYouSheng/FitfinityReact/actions/runs/49244447670/attempts/2) cleared a Microsoft package repository HTTP 403 during browser installation on shard 2. The combined API check and build passed.

### Local follow-up on fix/permission-refresh

- [PR #230](https://github.com/LimYouSheng/FitfinityReact/pull/230) remains in draft. The [rollback and directory fixture corrections](docs/journey.md#15-december-2026-singapore--oracle-and-workflow-review-on-pr-230) passed all 1,219 offline infrastructure checks and 40 Admin security tests locally. Verify the new head in CI before review.

- [UI Oracle, Revision 10](https://drive.google.com/file/d/1PjjdFg5Sa3-AKHDUEZr5iBFMVElKXd6_/view) is the approved screen reference with corrections for review. The 214-page Drive PDF matches the local copy (MD5 `4cbc004f5f2068fade2bd5533184a6b2`). The light index starts on page 118. The account menu and Owner profile with email changes enabled are on 123–124. The client and trainer directories on 137–138 show only Pending. Open the profile for remaining requirements.
- Check signature clearing on 176, video saving on 183, PDF sharing on 187 and the Messages tabs on 188. Each reference has phone, iPad and desktop captures with synthetic records. Preserve the agreed screens and update only approved changes.
- The [Owner walkthrough](docs/uat/owner.md) passed locally across all three automated browser projects with a disposable API and database. Check the new [approval and intake rules](docs/business-rules.md#br-044) with migrations 0064 and 0065. Hosted sign-in, email delivery, physical camera, device sharing, staging and CI still need separate evidence for the new head.

- [Calendar](docs/business-rules.md#br-051) shows Owner and Admin totals, seven weekly rows and a monthly grid with centered dates above dumbbell counts. The default week follows today. Reset to today in the picker clears the date label. Trainer Weekly lists appointments by date without duplicate counts. Trainer Monthly uses the same count grid and opens a day popup with the trainer’s sessions.
- In-app banners appear below the header. Success, info and warning notices show a six-second timer while idle. Errors stay until dismissed or resolved. Reduced motion disables the entrance and countdown animations.
- The returning MFA screen identifies the account, centers the six digits and provides a top-left exit. First login keeps Back. Section corners are square and controls stay rounded.
- Record stays inside Fitfinity on supported phones, tablets and computers. Stop or the one-minute limit saves the captioned clip automatically. Attach remains available independently. Real Samsung and iPad capture still require device acceptance.
- Installed phones request portrait and iPads request landscape on entry and resume. Browser support varies. No overlay blocks access.
- Offline startup can resume the initial read without navigation. Background tabs and mounted workspaces do not run these retries.
- [Trainer permission changes](docs/interaction-audit.md#permission-repair) update the affected account and retained pages. The Owner sees a verified checkbox change immediately.
- [Exercise planning](docs/business-rules.md#exercise-planning) requires only a name. A saved name-only plan can take a recording. Reopening the session keeps missing targets empty regardless of the filename.
- Personal Notes displays one staff-only field. The client summary still includes duration.
- [Notification review](docs/code-owners/notification-review.md) covers the 80 POST operations and links to current role coverage. Branch 4 owns changes to email and push delivery. [Role and channel decisions](docs/code-owners/notification-roles.md) are still pending. No delivery or backfill is enabled by this review.
- [API Contracts](docs/api-contracts.md#query-structure-and-local-timings) now contains the query design and historical local measurements. The separate performance reports have been retired.
- [Branch 3 verification](docs/journey.md#14-december-2026-singapore--branch-3-calendar-and-local-verification) passed preflight, 414 screenshot cases, 227 quality checks, 2,001 unit tests and 45 focused browser checks. All three stateful master walkthroughs passed before the final dashboard and banner edits. That check covered the earlier revision.

## Earlier update order, trainer permissions and session editing, 14 December 2026 Singapore

[PR 227](https://github.com/LimYouSheng/FitfinityReact/pull/227) merged at `c80b2305`. [Main CI](https://github.com/LimYouSheng/FitfinityReact/actions/runs/49183926021) and [developer rollout](https://github.com/LimYouSheng/FitfinityReact/actions/runs/49184333614) passed, including resume and cleanup. The developer waiver for image `3814b61a` expires on 17 December 2026 at 23:59:59 Singapore time.

The earlier local change on `fix/session-overview-recording` removes the duplicate video Close action, hides Share and Postpone while editing Session Overview and gives the booking warning a full row. The Owner’s **Add and Edit Clients** checkbox reuses the existing Add Client grant. Trainers with that permission can also edit personal and contact details on assigned active clients with remaining credits, even before the first session. This original contact-edit change alone required no migration.

Local startup now checks for and applies a safe update before account preparation. A due daily lock hides the workspace immediately and checks before showing the code field. Ordinary authenticated returns still preserve the page and offer Reload. See [installed app updates](docs/runbook.md#installed-app-updates).

Local permission checks passed for 316 frontend tests, 84 PostgreSQL-backed API tests and 24 strict trainer screenshots. All three master walkthroughs passed with the new Trainer edit and reload step. Frontend lint, code health and backend lint and formatting passed.

The earlier session checks passed for 307 focused unit tests, nine browser interactions, three stateful master walkthroughs, four API permission tests, 84 distinct strict visual scenarios, lint and code health. The timing warning occupied one line in Chromium and WebKit at ten widths each from 320 to 1440 pixels. After retaining the share component during editing, the session checks passed again. These were pre-merge checks. Check physical devices after release.

## Exercise planning and portal updates on top of PR 220

The client package bin aligns with Trainer and the plus opens Add Package. Admin uses the Trainer menu pattern. Exercise names share the final line with status. Page selection uses existing versioned saves and stops on uncertainty. The [owner checks](docs/uat/owner.md#reports-exercise-library-and-recordings) cover cancellation, reactivation and retained details. This follow-up builds on [PR 220](https://github.com/LimYouSheng/FitfinityReact/pull/220), merged at `7c597db` after all PR checks passed. PR 221 required 1,658 backend cases, 1,179 simulator cases and 447 real API browser cases.

[PR 221](https://github.com/LimYouSheng/FitfinityReact/pull/221) also keeps Check Undo available when a refresh reports a committed change after its response was lost. It reads only the original receipt. The exercise selection test follows the menu into the editing panel and verifies the selected row and menu closure.

## API rounds 1–17, merged in PR 220 on 13 December 2026 Singapore

[Migration 0062](backend/migrations/versions/20261213_0062_starter_exercises.py) installs 49 starter exercises once on an empty database. The Owner manages them from then on. The picker checks an empty cached library on first use and the master walkthrough checks both the migrated entries and the unfiltered Trainer choices. Bulk selection applies to the current page. No AWS data was changed.

[Header progress and Reload](docs/runbook.md#installed-app-updates) replace the update dialog. A prepared replacement can activate at startup before the portal prepares private data. A return to an open window keeps work on screen. The [role worksheets](docs/uat/owner.md) describe device checks. The combined master walkthrough passed locally on all three profiles. Physical device testing still requires deployment.

[API Contracts](docs/api-contracts.md#query-structure-and-local-timings) contains the merged query designs, route classifications and local measurements. See [Assessment PDFs](docs/api-contracts.md#assessment-pdfs) for export connection lifetime and batch limits. The [journey](docs/journey.md) retains the earlier experiments.

### Previous application releases

The [performance changes](https://github.com/LimYouSheng/FitfinityReact/pull/217), [stateful regression](https://github.com/LimYouSheng/FitfinityReact/pull/212) and [update and email fixes](https://github.com/LimYouSheng/FitfinityReact/pull/218) merged. [Main CI](https://github.com/LimYouSheng/FitfinityReact/actions/runs/48970502352) passed all 22 jobs on `70db2e7`. The paired API and UI use migration `20261212_0059`. An update restores the signed-in workspace before showing the prepared views. Pending email actions open under the pencil. Cancel releases the address and retires the notice. Local tests used synthetic accounts.

The [previous developer image](https://github.com/LimYouSheng/FitfinityReact/actions/runs/48972242805) was published and held at scan review. The user approved the exception for that image through 17 December 2026 at 23:59:59 Singapore time. [PR 219](https://github.com/LimYouSheng/FitfinityReact/pull/219) merged as `e75a172`. [Developer coordination 48978694023](https://github.com/LimYouSheng/FitfinityReact/actions/runs/48978694023) succeeded on 12 December at 21:57 Singapore time using that policy and the retained image. All 17 stages passed, including upgrade, rollout, resume and both worker cleanup checks. The deployed migration is `0059`. The combined performance and exercise changes await rollout.

[PR 214](https://github.com/LimYouSheng/FitfinityReact/pull/214) merged as `502f1b3`. It reorders role menus, aligns PDF controls and inline spinners, prepares the selected Owner archive on demand or after the toolbar settles, and reduces simultaneous import reads. Preparation itself is audited. It also shortens engineering entry points and adds [preflight and run inspection](docs/development.md#engineering-preflight). The [technical guide](docs/code-owners/technical-behavior.md#8-assessments-reports-and-private-media) identifies the implementation.

[PR 215](https://github.com/LimYouSheng/FitfinityReact/pull/215) merged as `488f52b`. The recording playback change binds the post-download check to the active asset UUID and version. Publish the API and client together. Older bundles must update to play recordings.

[Main CI](https://github.com/LimYouSheng/FitfinityReact/actions/runs/48938528404) passed all 21 jobs. The user approved the exact developer waiver for retained image `8bdbc46c` after the scan hold. [PR 216](https://github.com/LimYouSheng/FitfinityReact/pull/216) merged the waiver. [Release 48942013966](https://github.com/LimYouSheng/FitfinityReact/actions/runs/48942013966) installed the paired application and passed index, liveness, readiness, resume and cleanup checks. The operator subsequently confirmed [the SES sandbox and disabled dispatcher](docs/deployment/email.md#developer-walkthrough-mail-preflight). Complete the [Owner walkthrough](docs/uat/owner.md#owner-and-trainer-walkthrough), including installed Samsung file-picker return, iPad sharing and [managed Trainer mail](docs/deployment/workflows/index.md#managed-trainer-email-verification). Browser simulation alone cannot establish device memory behaviour or delivery.

The [API contract index](docs/api-contracts.md#query-structure-and-local-timings) tracks four merged operations, 51 additional merged operations, no pending rewrites in the original shortlist and 149 deferred or retained routes. [PR 217](https://github.com/LimYouSheng/FitfinityReact/pull/217) merged as `c0bd95a` and includes email send, verify and reconcile. It uses a [combined portal read](docs/api-contracts.md#http-endpoint-index) after a fresh challenge or an authenticated update reload. It preserves the prior login and daily verification requirements. The [browser regression](tests-api/read-cache.spec.js) checks initial preparation, opening records and page-two navigation. Validate large rosters, activity-heavy accounts and actual AWS latency before extrapolating local results.

The [master regression](docs/development.md) checks the blank exercise picker against a separate active library read before searching and saving. It follows one Owner and invited Trainer through a shared set of records per device. It runs separately from the existing API shards. Real inbox delivery and camera acceptance still need the target environment.

## Remaining work

### Interaction and permission work

PR #228 covers session file sharing, immediate interactions and save feedback in the [handler inventory](docs/interaction-audit.md#thirteen-handlers-that-wait-before-showing-the-requested-ui). The [permission repair](docs/interaction-audit.md#permission-repair) is local. The Trainer loses the affected actions on confirmed denial. The portal rechecks permissions once without replaying the request. The Owner sees the verified saved state even during a slow refresh.

1. Run the integrated checks after the new regression tests. Focused checks passed for previously unopened login-prepared records, revisits, an offline recheck and switching accounts during a recheck.
2. Check delivery of three recordings and a PDF on installed phones and tablets. Inspect the received PDF and play each video. See [UAT-051](docs/uat/owner.md).
3. Decide [push audiences by role](docs/code-owners/notification-roles.md) before enabling any device events. Never send old events when a flag changes or a device reconnects.
4. Keep the [remaining recovery audit](docs/interaction-audit.md#keep-and-extend-existing-patterns) separate. Check stale versions, removed records, uncertain writes and offline recovery without weakening MFA, approval or receipt checks.

### Approved verification and section layouts

The [shared verification form](src/features/account/Verification.jsx) has centered digits and placeholder text, a left-aligned heading and guidance, and a full-width Verify button. First sign-in keeps the back chevron. The returning account has a name when known and a top-left Sign out icon. Keep verification feedback inline until the workspace actually needs preparation.

[Section containers](src/styles.css) have square corners, including loading and editing states. Buttons, fields, badges and avatars keep their existing shapes. Review the three browser layouts and check the installed app after deployment.

### Deferred: app-wide click safety and idempotency audit

User instruction (2026-12-01): document this work for later; do not expand the current PR182 cleanup into an app-wide audit. Review every mutating action for double-click/concurrent-submission protection, stable original command identity, frozen reviewed values, server-enforced duplicate-effect prevention, and receipt reconciliation after a lost response. A disabled button alone is not proof of idempotency. Distinguish confirmed rejection/no submission from an unknown commit outcome; retry wording must not imply that nothing changed when a response was lost. Navigation may retry reads, never replay writes automatically.

Acceptance: meaningful regressions for double clicks, lost responses after commit, repeated confirmation, navigation/remount, and competing requests; prove the intended effect occurs exactly once and that changed values cannot replace an uncertain original attempt. Review API transaction/receipt enforcement alongside the UI, using isolated synthetic data. The original sequencing prerequisite was PR182; that historical prerequisite does not mean PR182 is still open. The broader audit remains deferred. Current work must preserve existing recovery safeguards; this entry does not claim the broader audit has been performed.


**Future database inspection access (user request,25 November):** configure a private operator connection as deferred post-deployment work through CloudShell VPC or an approved VPN/SSM path, with a dedicated read-only PostgreSQL role for table structure, row counts and authorized record inspection. Keep RDS private and credentials out of chat/source. Controlled corrections require separate write authority, reviewed SQL, transaction/result checks and recovery evidence; migrations are not a substitute for routine record editing. Acceptance: verify TLS, read access, rejected writes, scoped privileges and a reusable client-account procedure. This is planned, not configured, and does not block the current release.

**Post-first-deployment resource controls (user decision,24 November):** [Runbook AWS policy](docs/deployment/infrastructure.md#aws-resource-and-retention-policy) is the canonical approved developer retention/capacity/cleanup policy. Implement and verify its remaining controls after the first automated developer deployment; do not expand D1–D7 with cleanup tooling now. Dependencies: live inventory and protected current/rollback/uncertain-operation evidence. Acceptance: exact target ownership, deletion previews, protected-reference/lease rejection, interrupted-work recovery and schedule/receipt verification. Preserve business records after deactivation. Client-production limits remain separate.

**Post-first-deployment data cleanup and lifecycle sequencing (user request,26 November):** audit expired auth/session records, detached or abandoned media, temporary workers, upload fragments and operational artifacts against [Data lifecycle](docs/data-lifecycle.md) and the agreed Runbook policy. Review function/workflow ordering and resource ownership across success, failure, timeout, cancellation and restart so partial execution does not leave orphaned resources or zombie processes. Include subprocess/worker shutdown and reaping, database connection/transaction release, temporary-file cleanup and cloud helper teardown. Use bounded batches, leases, idempotent retries, durable intents/receipts and recovery reconciliation where appropriate; avoid blind finally-block deletion when a write outcome is uncertain. Acceptance: dry-run inventory; protected business/current/rollback/in-flight resources retained; fault-injection evidence for each lifecycle boundary; eventual cleanup verified without duplicate effects or leaked workers/connections. Inspect schedule execution and backlog visibility. This is planned follow-up, not authorization to delete live records or resources now.

**API scaling with database size (user request,26 November):** extend the endpoint-by-endpoint audit below with reproducible synthetic PostgreSQL datasets at increasing sizes and realistic historical/foreign-record distributions. Agree dataset tiers, concurrency and endpoint latency/query budgets before measurement. Compare SQL counts, EXPLAIN ANALYZE/BUFFERS on isolated data, rows scanned/returned, indexes, pagination/date-window correctness, payload sizes, p50/p95 latency, memory, connection-pool saturation and lock contention. Verify UI loading/error/empty/pagination states and reload persistence at larger sizes. Acceptance: repeatable before/after evidence showing bounded work for bounded requests, no N+1 growth or silent truncation, preserved authorization and explicit remaining scaling limits. Coordinate with A1–A6 rather than creating duplicate optimization PRs; no unapproved live load tests.

**Post-deployment API audit queue — one finding per PR.** Explain the cause and set a lower endpoint-specific SQL budget before implementing each optimization. Baselines29/20/36 for directory/calendar/empty inbox must be reduced substantially where avoidable work exists; retain each remaining query only with a justified purpose. Enforce budgets in regression checks and compare query plans, payloads, contention and latency using representative isolated data. Never weaken authorization, revocation, idempotency or uncertain-write recovery to meet a query target.

| Order | Separate PR scope | Required evidence / rollout boundary |
| --- | --- | --- |
| A1 | Remaining directory locks and query cost | Promotion was removed in PR182. Re-measure current reads/locks; preserve per-package trainer assignment and no-mutation directory reads. Do not reinstate promotion. |
| A2 | Query overhead | Break down auth/maintenance/domain reads, skip empty enrichment and batch repeated lookups; enforce reviewed before/after budgets without per-row query growth. |
| A3 | All-history calendar | Bounded date-window reads with explicit open/history paths; prove complete authorized results, realistic plans/payloads and UI navigation. |
| A4 | Directory/inbox snapshot ceilings | Server pagination/filtering/stable ordering and matching UI; prove no silent truncation, leaks, duplicates or missing records across updates. |
| A5 | Refresh failure coupling | Scoped domain failure/retry while preserving verified-authority checks, draft recovery and retirement on revocation/account change. |
| A6 | Stalled-request handling | Measured read/upload deadlines and actionable pending UI; interrupted writes retain original identity and reconcile before retry. |

Dependencies: repeatable developer deployment for physical acceptance, then existing contracts and isolated baseline probes. Audit each remaining named API against business rules, transaction/query behavior and UI states; use Pass/Gap/Untested rather than inheriting acceptance from55/55. Test fixes locally first, run complete final-head CI, then deploy reviewed changes through Actions for controlled synthetic developer testing. No production load or customer records.


Follow the [full roadmap in Journey](docs/journey.md#full-milestone-roadmap). The 55-operation source target is complete; do not repeat accepted integrations or mark later milestones complete from this count.

1. Resolve or explicitly disposition the deferred UI findings below before physical acceptance, then prepare the remaining environment-specific M6 acceptance described below through separately authorized release work. The source-exit implementation is accepted; do not repeat it or infer live acceptance from synthetic-provider tests.
2. Scope M7 durable events, scheduling/notifications and media processing/retention, preserving provider and deployment boundaries.
3. Prepare M8/M9 release, real Cognito, Owner/Trainer UAT, physical-device and populated recovery evidence. Actual AWS changes, provider actions and deployment require their own authorization.
4. Schedule the M10 packages below by dependency and launch criticality; mutation, latency and Grafana remain planned; dependency automation/audit is partially implemented, with remaining supply-chain work under H4.
5. Map business privacy/retention clauses using [Data lifecycle](docs/data-lifecycle.md); approve category-specific periods and exclusions before any general disposal implementation. Verify existing auth/media worker scheduling and backup/object-copy settings through separately authorized environment work.
6. Deliver the separate public website and its content management after staff-portal acceptance. Preserve the canonical document ownership, the user-requested docs/versions.md inventory, docs/code-owners/index.md navigation map and docs/uat/ role worksheets and any saved work present in the active environment.

7. **Approval vetting UI cleanup — documented, implementation deferred by the user (1 November 2026).** Review all approval screens for a consistent, uncluttered layout rather than polishing only Exercise Library. Depends on stable proposal/decision contracts, protected attachment preview and approved publication behavior. Exercise Library’s Messages → Review panel should show requesting Admin/time and new/edit intent; name/category/description/proposed active status; playable video or image preview with filename/size; current-versus-proposed changes for edits, including attachment replacement/removal; and **Approve & Save**, **Reject**, **Back**. No library-wide Publish button is agreed. Acceptance evidence: desktop/phone/tablet readability and keyboard navigation, complete exact-intent review, foreign-attachment denial, stale-review rejection without overwrite, rejection preserving the existing entry, original-key recovery after lost responses, and fresh-login verification that Trainers see only the approved version. Rollout boundary: no visual redesign now; resume with a reviewable design before implementation, preserve server guards, and obtain complete final-head verification before source acceptance. No AWS/provider actions are authorized by this backlog.

8. **Global typography increase — source accepted in PR122; physical acceptance pending.** All249 existing CSS text sizes increase by2px, body text is18px and shared chart labels increase by2px. Admin group hierarchy, narrow/tablet calendars and saved-video preview layout were repaired with retained regressions. Final-head full CI passed before merge as00bcda0; developer AWS and actual-device readability/zoom acceptance remain separate. Approval-vetting redesign remains deferred.

### Dependency/security maintenance and deferred refactors

PR117's minimatch override is merged; PR120's dependency/inventory guards and consolidated updates are merged in1ba1573 with final-head and fresh-main verification passed. Preserve the patched override until reviewed upstream resolution and complete verification justify removal. [Journey](docs/journey.md#complete-journey) retains advisories, rejected attempts and historical scans; the [runbook](docs/runbook.md#dependency-maintenance) owns update policy.

Remaining: verify alert27 identity/closure and repository settings when access permits (last direct read denied); implement reviewed Python custom-lock/Compose update automation and broader vulnerability coverage; assess SBOM/provenance and runner OS/browser dependencies. An old zero-audit receipt does not establish today's alert count or deployed remediation. The unadopted browser-image trial does not describe the current runner. Backend router extraction and further feature extraction remain deferred, not active open PRs; preserve stashed work and do not repeat accepted PR91/92 changes.

### Developer AWS UAT preparation

PR 211 merged in `038c2e3` and [main CI](https://github.com/LimYouSheng/FitfinityReact/actions/runs/48912389900) passed. The [retained image](docs/deployment/workflows/index.md#temporary-developer-image-exception) needs a separate protected rollout after acceptance of its exact developer exception. The image build did not deploy the application or enable managed Trainer verification.

Use the blank [Owner](docs/uat/owner.md), [Admin](docs/uat/admin.md) and [Trainer](docs/uat/trainer.md) worksheets with designated developer-AWS identities and actual device/revision evidence. Arrange assisted fault/recovery cases before execution. No worksheet is a completed live test.

### M6 exit evidence — source accepted, external acceptance open

Source exit, attribution, actual HTTP-process restart and synthetic identity/recovery evidence are retained in [Journey](docs/journey.md#complete-journey) and the [operation matrix](docs/api-contracts.md#domain-operation-inventory). Remaining acceptance: current-source Lambda/database rollout, real Cognito enrollment/recovery, desktop/Samsung/iPad role UAT and populated recovery. Legacy attribution without original evidence remains unresolved; no customer backfill is implied. Bind source, artifact, environment and applicable authorization before execution.

### M10 work packages — planned

Dependency automation and npm auditing are partially implemented through PR103/104. The packages below track remaining work; mutation, latency campaigns and OTel/Grafana are not implemented. The heading remains stable for existing links.

M10 depends on stable domain contracts and isolated test evidence; environment-specific rollout also depends on the relevant M8/M9 release preparation. This is the only task ledger. Priorities below follow integrated-operation evidence; introduce tools only in a scoped implementation task. No paid services, AWS changes or deployment are authorized merely by this list.

| ID / priority | Scope | Dependencies | Acceptance evidence | Rollout boundary |
| --- | --- | --- | --- | --- |
| H1 / next | Mutation testing for critical JS/Python authorization, scheduling, credits, idempotency and persistence | Real-DB coverage map; stable focused tests | Baseline mutants by owner, classify surviving/equivalent/uncovered mutations, repair meaningful gaps; justify per-area gates from baseline, retain time/cost report | Start bounded locally/CI; do not substitute mock-only mutations for DB invariants or set arbitrary global score |
| H2 / next | Latency/throughput/errors/resources; p50/p95/p99, concurrency, representative data, cold/warm starts, DB queries and browser performance | Repeatable isolated data, functional correctness, source/environment fingerprints | Bounded baseline/fault/overload cohorts; sample counts, duration, query/connection/memory/CPU data and browser vitals; measured budgets and regression thresholds after baseline | Synthetic isolated targets first; no production load or claimed Lambda cold-start evidence from local containers |
| H3 / next | CodeQL workflow merged in PR122; main scan after PR123 has eight assessed findings; URI validation repair merged and its finding absent from the new SARIF; severity merge enforcement pending. Secret scanning and permission regression; rate limits, dependency failures, interrupted-write recovery | Permission matrix and operation coverage | Negative-role/foreign-record checks, forged actors, stale authority, 429/503/disconnect/restart recovery and no duplicate/partial writes; review false positives | Inspect supported GitHub controls before enabling; provider faults synthetic; no credential disclosure |
| H4 / next | Dependabot for npm/Python/Actions/container images; supply-chain review | Inventory exact pins/lockfiles, supported update ecosystems and CI | Grouped reviewed update PRs, lockfile/hash validation, vulnerability severity/triage deadlines, all final-head CI; assess SBOM and artifact/source provenance with verified digest | No auto-merge or unreviewed runtime updates; account settings remain unverified until read; provenance generation is not deployment |
| H5 / later | OpenTelemetry traces/metrics/structured logs and Grafana dashboards | H2 baseline, threat/data review, stable request correlation | Cross-layer correlation, latency/error/saturation dashboards, proposed SLOs/error budgets and actionable alert/runbook exercises; redact health/PII, tokens/cookies, SQL parameters; test sampling, retention, cardinality, export failures and cost caps | Prepare default-disabled instrumentation first; separately approve stack/credentials/ingestion/production activation; no planned-capability claim |
| H6 / release | AWS release readiness and production operations (runbook merged through PR109): health/readiness, synthetic checks, incidents, rollback, backup/restore, migration recovery, capacity/cost | Tested source/artifact and migration inventory, H2/H5 where relevant; reviewed recovery environment | Client-account14-day retention deferred until account-plan upgrade and migration, with eligibility/cost verification and a new destination-bound plan; reviewed image/provenance/grants/rollout plan; version/digest-bound health and synthetic evidence, incident ownership and drills, measured RPO/RTO, populated restore/forward-recovery and rollback constraints, capacity/cost alerts | Isolated restore drills first; never replay bootstrap, rewrite applied migrations, touch customer data or deploy under source authority |
| H7 / ongoing | Documentation/test impact and obsolete artifact audit | Source reference/loader scan and owners | Updated affected tests/fixtures/inventories, preserved first failures, no stale status, meaningful purpose comments; retain historical evidence by immutable link | No blanket deletion, architecture transplant or comment-only churn; retain the PR59/63 cleanup evidence |

Full dated receipts, first failures and superseded checkpoints live only in [Service Journey](docs/journey.md#complete-journey).

One-click discovery requirement (26 November 2026): automatically collect both AWS configuration/state (runtime, hosting, image, IAM/access, network and required feature settings) and private database schema/runtime grants. Bind both to the reviewed target and selected release, refresh expired observations, persist producer/operation identities and pass authenticated results downstream without manual copying of IDs. Stop on missing authority or conflicting evidence; do not infer successful deployment from metadata. Existing workflows and approvals remain. This is required future orchestration behavior, not an installed capability.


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
