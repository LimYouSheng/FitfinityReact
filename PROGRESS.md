# Fitfinity current progress and handover

## Interaction audit and trainer access, 14 December 2026 Singapore

[PR #228](https://github.com/LimYouSheng/FitfinityReact/pull/228) is open with merge on hold. The [first hosted run](https://github.com/LimYouSheng/FitfinityReact/actions/runs/49221140242) exposed a strength progress column narrower than its chevron and stale browser expectations for row styling, saved video loading, read receipts and review readiness. The corrected layout and test synchronization passed 36 focused browser cases and six real-API cases across desktop, phone and tablet locally. The [second hosted run](https://github.com/LimYouSheng/FitfinityReact/actions/runs/49225328820) passed those checks. Three cases in API browser shard 3 timed out at signature confirmation. The shared drawing helper now checks pad readiness and a new stroke. A held review exercises the pending state. All 15 real-API acknowledgement cases passed locally. Check the next hosted head before considering merge.

The [interaction changes](docs/interaction-audit.md#recheck-and-implementation-order) are on `fix/session-overview-recording`. Across eight fresh cached Owner and Trainer cases, opening and cancelling a session edit went from 16 HTTP requests to zero. The weekly editor also starts locally. Record actions open their final dialog immediately, with missing facts and consequential controls gated until ready. Explicit submission is required for report email or approval. Failed writes use the shared banner, preserving permission guidance, conflict details and uncertainty. The Owner authorized GitHub CI and requested a hold on merge. No deployment is included.

Local checks during this work passed all 1,971 frontend tests across 198 files, production build, PWA verification, lint and code health. The stateful master walkthrough passed on desktop, phone and tablet browser projects, including byte comparisons for the PDF and recording handed to the simulated picker. The full preflight passed all 414 strict screenshot cases and 227 quality checks. All 42 targeted browser checks across desktop, tablet and phone passed. The 39 Trainer creation and permission checks include the original invitation receipt and preservation of a grant omitted by an older app. See the [verification notes](docs/interaction-audit.md#local-verification) for scope and limitations.

The branch includes an extension of Add and Edit Clients to eligible assigned-client forms and a separate Manage Client Packages grant with [migration 0063](backend/migrations/versions/20261214_0063_trainer_packages.py). The existing coaching rules and Owner-only form PDF exchange remain separate. Local session editing and message opening have changed. Session export now prepares the PDF and selected recording files in one dialog for the Owner or assigned Trainer. Admin sharing keeps PDF-only approval. The earlier verification below predates these additions.

## Earlier update order, trainer permissions and session editing, 14 December 2026 Singapore

[PR 227](https://github.com/LimYouSheng/FitfinityReact/pull/227) merged at `c80b2305`. [Main CI](https://github.com/LimYouSheng/FitfinityReact/actions/runs/49183926021) and [developer rollout](https://github.com/LimYouSheng/FitfinityReact/actions/runs/49184333614) passed, including resume and cleanup. The developer waiver for image `3814b61a` expires on 17 December 2026 at 23:59:59 Singapore time.

The earlier local change on `fix/session-overview-recording` removes the duplicate video Close action, hides Share and Postpone while editing Session Overview and gives the booking warning a full row. The Owner’s **Add and Edit Clients** checkbox reuses the existing Add Client grant. Trainers with that permission can also edit personal and contact details on assigned active clients with remaining credits, even before the first session. This original contact-edit change alone required no migration.

Local startup now checks for and applies a safe update before account preparation. A due daily lock hides the workspace immediately and checks before showing the code field. Ordinary authenticated returns still preserve the page and offer Reload. See [installed app updates](docs/runbook.md#installed-app-updates).

Local permission checks passed for 316 frontend tests, 84 PostgreSQL-backed API tests and 24 strict trainer screenshots. All three master walkthroughs passed with the new Trainer edit and reload step. Frontend lint, code health and backend lint and formatting passed.

The earlier session checks passed for 307 focused unit tests, nine browser interactions, three stateful master walkthroughs, four API permission tests, 84 distinct strict visual scenarios, lint and code health. The timing warning occupied one line in Chromium and WebKit at ten widths each from 320 to 1440 pixels. After retaining the share component during editing, the session checks passed again. The work remains local. Run full preflight before publication and check physical devices after release.

## Exercise planning and portal updates on top of PR 220

The client package bin aligns with Trainer and the plus opens Add Package. Admin uses the Trainer menu pattern. Exercise names share the final line with status. Page selection uses existing versioned saves and stops on uncertainty. The [owner checks](docs/uat/owner.md#reports-exercise-library-and-recordings) cover cancellation, reactivation and retained details. This follow-up builds on [PR 220](https://github.com/LimYouSheng/FitfinityReact/pull/220), merged at `7c597db` after all PR checks passed. PR 221 required 1,658 backend cases, 1,179 simulator cases and 447 real API browser cases.

[PR 221](https://github.com/LimYouSheng/FitfinityReact/pull/221) also keeps Check Undo available when a refresh reports a committed change after its response was lost. It reads only the original receipt. The exercise selection test follows the menu into the editing panel and verifies the selected row and menu closure.

## API rounds 1–17, merged in PR 220 on 13 December 2026 Singapore

[Migration 0062](backend/migrations/versions/20261213_0062_starter_exercises.py) installs 49 starter exercises once on an empty database. The Owner manages them from then on. The picker checks an empty cached library on first use and the master walkthrough checks both the migrated entries and the unfiltered Trainer choices. Bulk selection applies to the current page. No AWS data was changed.

[Header progress and Reload](docs/runbook.md#installed-app-updates) replace the update dialog. A prepared replacement can activate at startup before the portal prepares private data. A return to an open window keeps work on screen. The [role worksheets](docs/uat/owner.md) describe device checks. The combined master walkthrough passed locally on all three profiles. Physical device testing still requires deployment.

The [PDF export correction](docs/api-performance-audit.md#pdf-export-connection-lifetime) in PR 220 releases the database connection before rendering. An interrupted response can reuse the original authorized snapshot and export ID. All 32 earlier API failures and the 12 affected simulator cases passed on [focused recheck](docs/api-performance-audit.md#local-browser-recheck). The [hosted PR run](https://github.com/LimYouSheng/FitfinityReact/actions/runs/49060528713) passed all 22 jobs.

The [local follow-up](docs/api-performance-audit.md#follow-up-on-the-four-slower-measurements) on `perf/audit-followup` builds on `97f364a`. It batches isolated PDF parsing by submission, limits text appearance generation to populated fields on each page, projects weekly review data and indexes exercise names needing special comparison. [Migration 0061](backend/migrations/versions/20261213_0061_exercise_names.py) is required for the new index. The 17-round figures below describe their original checkpoints. Provider timing, physical devices and deployment remain unverified.

[Round 17](docs/api-performance.md#round-17-local-results) on `perf/round-17-report-email` builds on `ffec85d`. Progress review fell from 17 to 7 SQL executions, email preview from 18 to 8 and queueing from 23 to 12. The same request replayed in 5 executions instead of 14. The 17 local rounds cover all 51 selected operations. The [matched audit](docs/api-performance-audit.md) records 68 scenarios, including four slower medians. The 365-session fixture is for boundary testing only. Hosted CI and deployment remain separate.

[Round 16](docs/api-performance.md#round-16-local-results) on `perf/round-16-publication-sharing` builds on `889e6f3`. Reserving a library exercise fell from 18 to 9 SQL executions and publishing it without an image from 39 to 14. Progress report authorization fell from 17 to 7 and session report authorization from 26 to 17.

[Round 15](docs/api-performance.md#round-15-local-results) on `perf/round-15-assessment-pdf` builds on `c2e34f1`. Exporting 11 forms took 12 SQL executions instead of 21. A three-file review took 9 instead of 20 and import took 21 instead of 36. Rendering and isolated PDF parsing still dominate elapsed time.

[Round 14](docs/api-performance.md#round-14-local-results) on `perf/round-14-recording-playback` builds on `6571cd3`. Reviewing an attached recording fell from 36 to 13 SQL executions, obtaining a playback URL from 75 to 24 and rechecking it from 37 to 12. Each check verified the asset ID and version on a live exercise. Playback retained both authority checks.

[Round 13](docs/api-performance.md#round-13-local-results) on `perf/round-13-recording-write` builds on `a077dc8`. Recording reservation fell from 41 to 16 SQL executions, upload permission from 41 to 15 and commit from 139 to 50. Commit still checks current access on both sides of object verification. Downloaded bytes matched the original clip.

[Round 12](docs/api-performance.md#round-12-local-results) on `perf/round-12-completion` builds on `edb2374`. On an assigned Trainer account with six planned exercises, review dropped from 30 to 13 SQL executions, each signature from 37 to 15 and completion from 46 to 26. The signed review, permanent acknowledgement, exactly one debit and repeat receipts were verified separately.

[Round 11](docs/api-performance.md#round-11-local-results) on `perf/round-11-session-content` builds on `b5e19a4`. A six-exercise plan save fell from 100 to 39 SQL executions. Recording six measurements fell from 60 to 32 and correcting them from 66 to 32. The client summary went from 47 to 26. The regression checks all six original values against their permanent revisions.

[Round 10](docs/api-performance.md#round-10-local-results) on `perf/round-10-plan-copy` builds on `be0fd4c`. Copying six exercises with two instructions apiece dropped from 138 SQL executions to 55. The two- and ten-exercise copies also used 55, down from 126 and 150 respectively.

[Round 9](docs/api-performance.md#round-9-local-results) on `perf/round-9-undo-handoff` builds on `ac09291`. Reversing a postponement across 12 positions dropped from 389 to 45 SQL executions. Undoing a single handoff dropped from 105 to 30. Original recording bytes still require independent verification and a fresh authority check.

[Round 8](docs/api-performance.md#round-8-local-results) on `perf/round-8-session-changes` builds on `66b044e`. With five clients on 12-session packages, postponing the first session fell from 176 to 37 SQL executions. Direct time and Trainer changes fell from 65 to 32 and 63 to 31. The supervised paths left bookings untouched until approval.

[Round 7](docs/api-performance.md#round-7-local-results) on `perf/round-7-trainer-deactivation` builds on `ce9a3bf`. Closing a Trainer account and reassigning 12 sessions to a linked replacement used 238 → 41 SQL executions and 172.7 → 79.2 ms locally. Both passes include recipient notices, termination outbox and Undo evidence.

[Round 6](docs/api-performance.md#round-6-local-results) on `perf/round-6-weekly` builds on `7d8866c`. Both scheduling passes and the [matched recheck of the earlier batches](docs/api-performance-audit.md) are local. Use a 12-session, 90-day package for this comparison. The 365-session case is a boundary check. With five scheduled clients, editing one current package took 182 → 36 SQL executions and 133.2 → 71.5 ms. Reassigning it took 183 → 38 and 131.2 → 73.0 ms.

[Round 5](docs/api-performance.md#round-5-local-results) on `perf/round-5-client-lifecycle` builds on `0af5896`. Both passes are complete locally. Assignment, deactivation and reactivation preview fell from 139 executions on main to 110 after round 4, then 76 and 69 across the two passes.

[Second passes for rounds 3 and 4](docs/api-performance.md#rounds-3-and-4-second-pass) on `perf/round-4-reactivation` build on `4aab357`. The seven two-booking scenarios used 302 SQL cursor executions on main, 128 on the first passes and 112 now. Package operations held at 13, 16, 8 and 14 executions. Calendar preview and purchase save held at 8 and 18. Client restoration varies with the package and retained history.

The [round 2 comparison](docs/api-performance.md#round-2-second-pass) covers six routes in seven scenarios on `perf/round-2-approvals`. One execution of each write fell from 475 to 206 SQL executions against main, and same-key retries from 207 to 56. Owner email, managed Trainer email and direct Trainer creation now take 14, 20 and 30. Content approval, Trainer approval, session-time approval and Admin creation take 20, 49, 43 and 30. The largest second-pass gain came from batching Undo reads and reusing locked bookings. Session-time approval still succeeds with 10,000 additional Trainers.

[Round 1](docs/api-performance.md#round-1-second-pass) includes migration `20261212_0060` to replace the invitation index without grant changes. Rounds 2–17 change no schema or HTTP contract. All 17 rounds merged in PR 220. The measurements are local.

### Previous application releases

The [performance changes](https://github.com/LimYouSheng/FitfinityReact/pull/217), [stateful regression](https://github.com/LimYouSheng/FitfinityReact/pull/212) and [update and email fixes](https://github.com/LimYouSheng/FitfinityReact/pull/218) merged. [Main CI](https://github.com/LimYouSheng/FitfinityReact/actions/runs/48970502352) passed all 22 jobs on `70db2e7`. The paired API and UI use migration `20261212_0059`. An update restores the signed-in workspace before showing the prepared views. Pending email actions open under the pencil. Cancel releases the address and retires the notice. Local tests used synthetic accounts.

The [previous developer image](https://github.com/LimYouSheng/FitfinityReact/actions/runs/48972242805) was published and held at scan review. The user approved the exception for that image through 17 December 2026 at 23:59:59 Singapore time. [PR 219](https://github.com/LimYouSheng/FitfinityReact/pull/219) merged as `e75a172`. [Developer coordination 48978694023](https://github.com/LimYouSheng/FitfinityReact/actions/runs/48978694023) succeeded on 12 December at 21:57 Singapore time using that policy and the retained image. All 17 stages passed, including upgrade, rollout, resume and both worker cleanup checks. The deployed migration is `0059`. The combined performance and exercise changes await rollout.

[PR 214](https://github.com/LimYouSheng/FitfinityReact/pull/214) merged as `502f1b3`. It reorders role menus, aligns PDF controls and inline spinners, prepares the selected Owner archive on demand or after the toolbar settles, and reduces simultaneous import reads. Preparation itself is audited. It also shortens engineering entry points and adds [preflight and run inspection](docs/development.md#engineering-preflight). The [technical guide](docs/code-owners/technical-behavior.md#8-assessments-reports-and-private-media) identifies the implementation.

[PR 215](https://github.com/LimYouSheng/FitfinityReact/pull/215) merged as `488f52b`. The recording playback change binds the post-download check to the active asset UUID and version. Publish the API and client together. Older bundles must update to play recordings.

[Main CI](https://github.com/LimYouSheng/FitfinityReact/actions/runs/48938528404) passed all 21 jobs. The user approved the exact developer waiver for retained image `8bdbc46c` after the scan hold. [PR 216](https://github.com/LimYouSheng/FitfinityReact/pull/216) merged the waiver. [Release 48942013966](https://github.com/LimYouSheng/FitfinityReact/actions/runs/48942013966) installed the paired application and passed index, liveness, readiness, resume and cleanup checks. The operator subsequently confirmed [the SES sandbox and disabled dispatcher](docs/deployment/email.md#developer-walkthrough-mail-preflight). Complete the [Owner walkthrough](docs/uat/owner.md#owner-and-trainer-walkthrough), including installed Samsung file-picker return, iPad sharing and [managed Trainer mail](docs/deployment/workflows/index.md#managed-trainer-email-verification). Browser simulation alone cannot establish device memory behaviour or delivery.

The [API performance plan](docs/api-performance.md) tracks four merged operations, 51 additional merged operations, no pending rewrites in the original shortlist and 149 deferred or retained routes. [PR 217](https://github.com/LimYouSheng/FitfinityReact/pull/217) merged as `c0bd95a` and includes email send, verify and reconcile. It uses a [combined portal read](docs/api-contracts.md#http-endpoint-index) after a fresh challenge or an authenticated update reload. It preserves the prior login and daily verification requirements. The [browser regression](tests-api/read-cache.spec.js) checks initial preparation, opening records and page-two navigation. Validate large rosters, activity-heavy accounts and actual AWS latency before extrapolating local results.

The [master regression](docs/development.md) checks the blank exercise picker against a separate active library read before searching and saving. It follows one Owner and invited Trainer through a shared set of records per device. It runs separately from the existing API shards. Real inbox delivery and camera acceptance still need the target environment.

## Remaining work

### Interaction and permission work

This branch covers session file sharing, immediate interactions and save feedback in the [handler inventory](docs/interaction-audit.md#thirteen-handlers-that-wait-before-showing-the-requested-ui). The Owner reserved the remaining tasks for the next branch.

1. **Fix permission rejection and prepared pages together.** On a confirmed denial, withhold affected controls and data immediately, recheck the current grants once, and update the Trainer cache, mounted screen, menus, active dialogs and affected login-prepared and on-demand pages. Prevent late responses from restoring revoked access. Keep unrelated authorized work and the sign-in intact. Show the rejection banner and never replay the write. A restored grant must reach cached pages on the next normal refresh. No dedicated polling or new permission lookups on every tap.
   - **Correct the Owner's saved view.** [The confirmation currently closes on the previous checkbox value](docs/interaction-audit.md#owner-screen-after-saving-trainer-permissions). Apply the verified saved permissions and version before closing. Guard against a delayed refresh restoring old values.
2. **Prove both directions of permission changes.** Add the [seven reproduced cases](docs/interaction-audit.md#reproduction-and-required-regression-cases) to the permanent suite. Include two logged-in users, a real Owner change during Trainer editing, database verification, Back, first visit, repeated visits, failed refresh, account switch and overlapping responses.
3. **Check device delivery.** Measure preparation for three recordings and a PDF on installed phones and tablets. Check the receiving app supports the mixed files, then inspect the PDF and play each received video. See [UAT-051](docs/uat/owner.md).
4. **Verify consistent cache and recovery behavior.** Cover [remaining flows](docs/interaction-audit.md#keep-and-extend-existing-patterns), including successful writes, field validation, stale versions, removed records, lost responses and offline recovery. Preserve approval requirements, scope, MFA and receipt checks. Run final local verification before any publication.

### Next branch Personal Notes

Rename [Session Outcome](src/features/sessions/SessionNotes.jsx) to **Personal Notes**. Show one notes field and remove the duration row from this section in loading, read and edit states. Preserve existing notes, save recovery and access controls. Keep duration calculations intact for the [client-facing summary](src/features/sessions/sessionSummary.js) and keep the notes out of that summary and shared files. Check both roles, all three screen sizes and the stateful session journey.

### Next branch section corners

Use square corners for section containers throughout the app. The shared [panel](src/styles.css) currently uses 9px. Cover its independent counterparts, including calendar and session grids, profile headers, assessment cards and answer sections, exercise rows, schedule sections and message cards. Check nested backgrounds, selected states, pressed states, focus outlines, loading placeholders and edit highlights against the same edges.

Keep the change scoped to sections. Preserve button, input, avatar, badge and other control shapes. Show the proposed light and dark layouts before implementation and review the affected phone, iPad and desktop screenshots without relaxing comparison thresholds.

### Next branch Verify design

Use the Owner's MFA reference for the [sign-in challenge](src/features/account/SignInPage.jsx) and [returning account](src/features/account/DailyMfaScreen.jsx). Mock both states before implementation. Keep the Fitfinity logo and theme. Give the heading, field and action a common left edge, consistent spacing and a single full-width primary button. Keep the heading free of a surrounding border. Use this proposed copy in the mockups.

- **Multi-factor authentication**
- **Welcome Back, {name}** only for an identified returning account.
- **Authenticator code** with the prompt “Enter the 6-digit code from your authenticator app.”
- **Verify** with an inline spinner while submitting.
- “Can’t get a code? Contact your administrator.” On the returning-account screen, replace the bottom Sign out button with a borderless door-and-outward-arrow icon in the top-left corner. Give it the accessible name “Sign out” and a full touch target. Keep it distinct from the initial sign-in back chevron.

Show a method selector only when more than one method is available. Preserve the sign-in back chevron, enrollment, error banner, update order, daily lock and account preparation. Check phone, iPad and desktop in both themes. The current interaction branch leaves the Verify design unchanged.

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
