# Fitfinity current progress and handover

*Last updated · 2 January 2027, 22:30 SGT*

## Current work

**Staff app cleanup and handover.** The goal is one staff app backed by the real API, with equivalent or stronger coverage for every retained behaviour. Remove demo code, including branches inside live files, and retire proven obsolete code across the repository. Keep the Owner, Admin and Trainer experience, the [business rules](docs/business-rules.md), [operation inventory](docs/api-contract/index.md#domain-operation-inventory) and saved data intact. [BR-001](docs/business-rules.md#br-001) describes both modes until the switch is removed. Reconcile it and affected references at that point.

**Baseline.** [#282](https://github.com/LimYouSheng/FitfinityReact/pull/282) separated CI from Pages publishing. [#284](https://github.com/LimYouSheng/FitfinityReact/pull/284) and [#285](https://github.com/LimYouSheng/FitfinityReact/pull/285) proved the [API navigation journeys](docs/development.md#staff-navigation-migration). [#286](https://github.com/LimYouSheng/FitfinityReact/pull/286) retired their duplicate M4 cases at `f9ea35d0`. The demo still runs. See the [source and test inventory](docs/code-owners/staff-retirement-inventory.md) for counts, shared functions, stale candidates and the limits of the audit.

**Current slice.** M1 passed at `0c1bc9ce`. [#291](https://github.com/LimYouSheng/FitfinityReact/pull/291) and [#292](https://github.com/LimYouSheng/FitfinityReact/pull/292) covered [Admin creation and access](docs/development.md#admin-account-migration). [#293](https://github.com/LimYouSheng/FitfinityReact/pull/293) corrected the first exercise edit after #292’s main failure. [Fresh main](https://github.com/LimYouSheng/FitfinityReact/actions/runs/53198996089) passed all 29 jobs at `a271332d`.

**M2 Trainer onboarding.** [#294](https://github.com/LimYouSheng/FitfinityReact/pull/294) proved [seven form journeys](docs/development.md#trainer-creation-before-confirmation) per device. [#295](https://github.com/LimYouSheng/FitfinityReact/pull/295) proved [four saves](docs/development.md#trainer-creation-and-first-sign-in). [#296](https://github.com/LimYouSheng/FitfinityReact/pull/296) proved [automatic matching and first sign-in](docs/development.md#automatic-trainer-matching). [#297](https://github.com/LimYouSheng/FitfinityReact/pull/297) moved all twelve [macOS cases](docs/development.md#trainer-onboarding-on-macos) per device to the staff build. [Main](https://github.com/LimYouSheng/FitfinityReact/actions/runs/53251594004) passed 29 jobs at `a8544422` with [all 1,833 results matched](docs/journey.md#trainer-replacement-coverage).

**M2 Trainer deactivation.** [#298](https://github.com/LimYouSheng/FitfinityReact/pull/298) proved [two real API journeys per profile](docs/development.md#trainer-replacement-coverage). [Main](https://github.com/LimYouSheng/FitfinityReact/actions/runs/53257297609/attempts/2) passed at `dacde436` after [one targeted rerun](docs/journey.md#trainer-replacement-on-the-staff-build). All 1,839 browser results matched. Review shard 1 timing before increasing its workload. [#299](https://github.com/LimYouSheng/FitfinityReact/pull/299) moved both original macOS cases to staff sign-in. [Main](https://github.com/LimYouSheng/FitfinityReact/actions/runs/53264535752) passed 29 jobs with all 1,839 browser results at `2d11ab87`.

**M2 Client entry.** [#300](https://github.com/LimYouSheng/FitfinityReact/pull/300) proved [six client entry and validation journeys](docs/development.md#client-creation-before-matching) per device. [Main](https://github.com/LimYouSheng/FitfinityReact/actions/runs/53270193781) passed 29 jobs at `46104cfe` with [all 1,857 results matched](docs/journey.md#client-matching-and-review).

**M2 Client matching.** [#301](https://github.com/LimYouSheng/FitfinityReact/pull/301) proved [rematching, edits to the package and frequency, unavailable days and review](docs/development.md#client-matching-and-review). [Main](https://github.com/LimYouSheng/FitfinityReact/actions/runs/53279286171/attempts/4) passed 29 jobs at `69b5dd73` with [all 1,869 browser results matched](docs/journey.md#five-api-browser-shards).

**API timing.** [#302](https://github.com/LimYouSheng/FitfinityReact/pull/302) split the same API cases across five jobs. [Main](https://github.com/LimYouSheng/FitfinityReact/actions/runs/53298813417) passed all 30 jobs at `d1f18e6f` in 27m 25s. [Timings and results](docs/journey.md#individual-client-saves) include the macOS runner delays on the PR.

**Current branch.** `test/client-onboarding-saves` adds [five individual client saves per device](docs/development.md#individual-client-saves). Check every scheduled date, edits, cancellation, the Owner and Trainer messages and the last available slot. Retain all seventeen macOS onboarding tests. [#303](https://github.com/LimYouSheng/FitfinityReact/pull/303) also corrects the extra matching step after editing contact details. The phone job exposed a separate [activation check](docs/development.md#service-worker-activation-in-browser-checks) that stopped observing early. Compare tablet group 2 timings after isolating its long WebKit form journeys.

**Next action.** Verify 756 API and 1,128 macOS results on the PR and fresh main, plus the backend, unit, master and visual suites. Then prove both couple saves and each person’s separate health forms before migrating the macOS setup.

### Delivery order

These estimates start after #302 and include the individual client saves. Split where evidence or rollback would otherwise span unrelated features. Re-estimate after each group. A count is not a completion criterion.

| Gate | Depends on | Work and completion evidence | Remaining PRs |
| --- | --- | --- | ---: |
| M1 | #286 main | Profile menus, sidebar and staff walkthroughs passed through #290. | 0 |
| M2 · Staff | M1 | Admin access, Trainer onboarding and replacement passed in both suites through #299. | 0 |
| CI · API timing | #301 main | Five groups and all fifteen device partitions passed through #302. | 0 |
| M2 · Clients | CI timing | Ten of seventeen onboarding cases per device proved. Cover individual and couple creation separately before the macOS switch. | 3 |
| M2 · Assessments | M2 clients | Five assessment cases per device. Preserve drafts, completion and separate access to each person’s forms. | 1–2 |
| M2 · Packages | M2 clients | Forty-four cases per device across package management, profiles and renewal follow-ups. Include role restrictions, conflicts, recovery and persistence. | 3–6 |
| M3 | M2 | Sessions and schedules, messages and pay, content and exercises. Preserve concurrent changes, quiet actions, read state, attribution and media behaviour. | 6–10 |
| M4 | M3 | Touch, device interactions, cross-feature smoke cases, offline shell and updates. Split the large smoke file by behaviour. Preserve root and subpath coverage. | 4–7 |
| M5 | M4 | Close remaining simulator, unit, fixture, master and visual dependencies. Reconcile the [test inventory](docs/code-owners/staff-retirement-inventory.md#test-inventory) with actual API cases, including each negative path. | 4–7 |
| R1 | M5 | Prove API startup, build and preview with no demo dependency. Remove the demo default, adapter entry, mode-specific preloading, role switching and storage in a buildable change. Accompany unreachable modules with their last consumer removal where required by the health check. | 1–3 |
| R2 | R1 | Finish shared-file cleanup by feature. Rebuild and rescan source, workers, bundles, tests, CI, preview scripts and current docs. No runnable demo or copied demo implementation in fixtures. | 3–6 |
| S1 | R2 | Remove `admin_review.py` and `pending_slots.py` after rechecking reachability. Update live release fixtures and missing/modified-file checks in the same PR. Preserve historic scan evidence, replay, approvals, scheduling and migrations. | 1 |
| S2 | S1 | Resolve remaining [stale candidates](docs/code-owners/staff-retirement-inventory.md#stale-code-review) in small groups. Remove verified leftovers in UI, styles, API helpers and tooling, including duplicate or outdated tests after their intent is covered. Record evidence for retained compatibility code. | 3–6 |
| C1 | S2 | Remeasure complexity. Review the adapter, capability decisions, large components and backend hotspots separately. Extract responsibilities with matching tests only where this simplifies real code. | 3–8 optional |

Allow **21–35 PRs** through test migration, **25–44** through demo removal and **29–51** through S2. These totals are cumulative. The original estimate after #286 was 33–57. Sixteen PRs have merged since then. The old estimate grouped all 66 client, assessment and package cases per device into 3–5 PRs. The [inventory](docs/code-owners/staff-retirement-inventory.md#test-inventory) and separate proof and migration steps support budgeting 7–11 more for those groups. The seven remaining journeys actually save records and include two couple assessment paths. Combine related cases where their evidence can be reviewed together. C1 is a separate maintainability estimate. Do not make a score or an unrelated refactor a release requirement.

### Rules for each feature

1. Trace the actual page, services, shared functions, server operation, tests, CI and visual fixtures. For every original case record its title, role, device, initial data, interactions, expected UI, persisted result, negative cases and replacement evidence. Track shared exports, internal callers, dynamic imports, config and build consumers as well as demo-only modules.
2. Add missing checks in the API-backed app with synthetic identities, isolated FastAPI and PostgreSQL. Test the business outcome independently. Preserve the original browser and device coverage, including macOS checks. Keep controlled failure simulations for faults they uniquely exercise alongside real API proof. Maintain current screenshot references, workflows and assertion strength.
3. Require green replacement evidence on the PR and merged main before retiring the original in a later review. Check all mapped titles and assertions on each profile. Test that missing cases fail the inventory. Record and explain every count change. No skipped paths, reduced assertions, retries to mask failures or wholesale rebaselining.
4. When the last caller goes, remove the obsolete path in its owning file. Keep live validation, shared calculations, API permissions, recovery, caches and saved-record compatibility. Defer still-reachable code to its last consumer. Keep structural refactors separate. Update relevant rules, contracts, diagrams, owners, tests, verification commands and handover in the same slice.
5. Use GitHub for browser execution. Local static checks, discovery and affected non-browser tests come first. LimYouSheng approved individual source merges within this campaign without another sign-off. Review the full diff, require GitHub protections and all checks on the exact tested revision, then merge one PR at a time. Never enable unattended auto-merge. Verify fresh main before the next PR. Record genuine runner non-assignment separately from test failures. Fix assertions at their cause and run full CI.

**Demo removal is complete only when** a clean checkout with the implementation deleted can build and run every staff check on GitHub. Verify the root and subpath builds, PWA offline and update paths, deployed API build configuration, test servers, unit tests, master journeys and both visual themes. No environment flag, URL, stale browser key or failed API request may load a demo identity or data. No copied demo service, hidden test mode or demo-backed preview may remain. Require evidence that reintroducing a demo import or fallback fails the relevant guard. Check every entry in the [shared inventory](docs/code-owners/staff-retirement-inventory.md#shared-files) against its remaining callers. Historical evidence, negative checks and isolated synthetic API records can remain.

**Stop and resume.** Work on one slice at a time. Checkpoint after six substantive iterations or 90 active minutes, excluding CI waits. Change method after two attempts with no new evidence. Hold a removal if equivalence, dependencies or historical compatibility remain uncertain. Record the missing proof and continue independent review. Revert a regression in its own reviewed PR, restoring coverage as needed. Never roll back user data or change an applied migration.

**Separate delivery work.** After cleanup, design portable repository and account configuration for the Owner’s GitHub. The intended branch CI target is developer AWS staging, including CloudFront for the separate public website. Approved merges with green main target the Owner’s AWS. Keep the staff portal separate, validate target selection and rollback, and rehearse [first installation](#client-launch-prerequisite). This proposal grants no permission to deploy, publish, change GitHub or AWS settings, touch the Owner’s account or approve a waiver. Existing release conditions and physical checks remain separate.

### Developer and device follow-up

**Developer baseline.** [Recovery 52966975566](https://github.com/LimYouSheng/FitfinityReact/actions/runs/52966975566) completed with the retained [#280 application](docs/journey.md#trainer-replacement-and-list-paging), resume, health and coordinator cleanup. The [developer exception](docs/journey.md#developer-image-review-for-run-52961777844) covers that image alone through 3 January 2027 at 23:59 SGT. Replace it with a remediated release or stop developer testing by then.

**Device follow-up.** Repeat UI-ASSIGN-01 on the installed app with more than ten bookings. Check Next, Previous, Cancel, reopen, reassignment and Assign Later across the page boundary. Check PT Package on a second page with a touch device. See [18 paginated views](docs/development.md#pagination-coverage).

**Dashboard and lists.** [#277](https://github.com/LimYouSheng/FitfinityReact/pull/277) merged at `d45b30e8` after all 32 PR checks passed. All 31 [main checks](https://github.com/LimYouSheng/FitfinityReact/actions/runs/52906789244/attempts/2) passed after a targeted phone walkthrough rerun. The [intermediate release](https://github.com/LimYouSheng/FitfinityReact/actions/runs/52910323281) was cancelled before the protected job started. It covers the [one-time Dashboard entrance](docs/journey.md#dashboard-opening), greeting and [directory indicators](docs/journey.md#directory-indicators-and-acceptance-copies). The API and database are unchanged. Check UI-DASH-01 and UI-LISTS-01 on installed devices using the [developer checklist](docs/uat/developer.md).

**Developer release.** [#278](https://github.com/LimYouSheng/FitfinityReact/pull/278) merged at `0c4ee092` with [Assign Later](docs/business-rules.md#br-039). After [#279](https://github.com/LimYouSheng/FitfinityReact/pull/279) merged at `af6a5d9d`, [recovery 52929364733](https://github.com/LimYouSheng/FitfinityReact/actions/runs/52929364733) released the retained application through #278 to developer. [Schema 0073](docs/architecture/database-schema.md), resume, health and cleanup passed. The [earlier waiver](docs/journey.md#developer-image-review-for-run-52921846265) covered only that image through 3 January 2027 at 23:59 SGT. Replace it with a remediated release or stop developer testing by then.

**Progress reports are PDF-only.** The [merged change](docs/journey.md#pdf-only-progress-reports) removes report email from the app services, API, templates and previews. It leaves the device share sheet, Open PDF fallback and share history in place. Pending report emails and retries stop before delivery under the new code. No historical data was removed. The updated browser case passed on the PR. Verify [UAT-069 and ALERT-03](docs/uat/developer.md) after deployment.

All seven groups merged through [#270](https://github.com/LimYouSheng/FitfinityReact/pull/270). [#271](https://github.com/LimYouSheng/FitfinityReact/pull/271) merged at `5d3a397b` with the Staff01 and R01b access fixes. All 31 [main checks](https://github.com/LimYouSheng/FitfinityReact/actions/runs/52175189203/attempts/3) passed across four workflows. The [business rules](docs/business-rules.md) and [observation index](docs/business-rule-inventory.md) from #262 remain the baseline.

**Acceptance handover.** [#272](https://github.com/LimYouSheng/FitfinityReact/pull/272) includes [six staff checklists](docs/uat/README.md) for phone and iPad plus separate [Developer UAT](docs/uat/developer.md). The editable copies passed [file checks](docs/journey.md#installed-app-checklists). No acceptance results have been entered.

**Earlier checks.** [#272](https://github.com/LimYouSheng/FitfinityReact/pull/272) merged at `665f84a2`. All 31 main checks passed across four workflows, including the [verification rerun](https://github.com/LimYouSheng/FitfinityReact/actions/runs/52196703481/attempts/2). The [local review](docs/journey.md#rechecking-the-open-screen) is separate. It covers return and reconnect, confirmations, email verification and changes to package access. Keep the approved differences for Trainer self-editing and package template loading. Client → Package retains its disabled bin while loading. C12 and C17 still lack reproduction steps. The 19 proposed couple screens remain outside the approved Oracle.

**Return checks for #273.** All 3,156 unit cases passed after the account-change fix. The [three earlier reviews](docs/journey.md#rechecking-the-open-screen) preceded that fix. The [return rule](docs/business-rules.md#return-and-reconnect) keeps the existing text shimmer for missing values on an uncached page. Already visible data stays in place while the app checks for changes. Explicit checks for both loading states passed.

**Earlier developer release.** [Release 52713697852](https://github.com/LimYouSheng/FitfinityReact/actions/runs/52713697852) shipped through [#276](https://github.com/LimYouSheng/FitfinityReact/pull/276) at `3ba82bb5`. The API resumed and passed health checks. The coordinator finished cleanup.

**Trainer changes.** The [first availability save](docs/journey.md#first-availability-save-and-trainer-shortcuts), phone time fields, Trainer dashboard shortcut, [Pending alignment](docs/journey.md#pending-beside-wrapped-names) and invitation wording merged in #274. The creator’s Message stays read. The developer release includes these changes.

**Opening hours.** The staff app, API and OneFitfinityWeb use a [fixed week](docs/development.md#fixed-gym-hours). The [schedule](docs/journey.md#midnight-closing) is 05:00–midnight daily in Singapore time. The [website release](https://github.com/LimYouSheng/OneFitfinityWeb/actions/runs/52675899272) published the phone number and opening hours on GitHub Pages. [Midnight bookings](docs/journey.md#bookings-ending-at-midnight) accept 00:00 as the end of the selected day. Verify a 23:00–00:00 booking on a phone after release. Keep the [database reader](docs/architecture/database-schema.md#midnight-bookings) compatible on rollback. Existing bookings stay unchanged.

**Email and phone review.** The [local previews and developer checks](docs/journey.md#email-branding-and-phone-controls) cover both Cognito templates, the SES mail frame and the larger phone × target. OneFitfinityWeb has a separate public call link. The [revised invitation](docs/code-owners/notifications.md#staff-email) offers Trainer and Admin installation links. [Step 1](docs/journey.md#invitation-credentials-inside-step-1) now highlights the email and temporary password together below the Staff Portal link and deadline. Step 4 remains dedicated to notifications. The developer templates have been applied.

**Developer device checks.** Test a first availability save and a second edit on iPhone without restarting. Check both time pickers, scrolling and the larger close target. Check delivery with designated accounts.

[Developer release 51590947449](https://github.com/LimYouSheng/FitfinityReact/actions/runs/51590947449) used [#256](https://github.com/LimYouSheng/FitfinityReact/pull/256). Physical verification of the [update, permission and date-picker changes](docs/journey.md#returning-to-the-installed-app), [interrupted saves, signing and Assigned Clients](docs/journey.md#recovering-interrupted-work-and-filtering-assigned-clients) and [single-action save rule](docs/journey.md#one-action-for-interrupted-saves) remains outstanding. Use the [finding and verification table](docs/journey.md#cross-checking-app-updates-access-and-daily-workflows) for the remaining scenarios.

Run [Developer UAT](docs/uat/developer.md) for return, forms and cover across the three roles. Verify the Owner and Admin email-code paths against the developer provider after checking the two Cognito templates. Follow the [attendance switch procedure](docs/deployment/workflows/index.md#attendance-alerts) after target approval. Confirm all 35 events and the 60 intended role switches, then test a two-step handoff on separate devices. Exercise concurrent changes on two devices, including a changed Trainer, time, exercise attachment and staff email. Confirm each Save writes once.

Retain the [previous device checks](docs/journey.md#profile-and-recording-branch-verification). On an installed Samsung A07, verify Share and Import from both health-form toolbars, including return from the picker. Time session summary preparation with two new MP4 recordings and compare older WebMs using the [diagnostic events](docs/runbook.md#installed-app-return-diagnostics).

[PR #254](https://github.com/LimYouSheng/FitfinityReact/pull/254) shipped to developer in [release 51218192492](https://github.com/LimYouSheng/FitfinityReact/actions/runs/51218192492). The [full Session Overview rows and inline form loading](docs/journey.md#session-profile-buttons-and-health-form-refresh) were included in that release.

[PR #253](https://github.com/LimYouSheng/FitfinityReact/pull/253) corrected [nine push notifications](docs/journey.md#onefitfinity-device-notification-wording). The [developer workflow](https://github.com/LimYouSheng/FitfinityReact/actions/runs/51007756788) succeeded. Verify OneFitfinity on the Owner’s lock screen before customer handover. Both [Cognito templates](docs/journey.md#developer-cognito-email-update) already use OneFitfinity on developer. The [five and ten trainer capacity check](docs/security/security-infrastructure.md#8-availability-and-denial-of-service-limits) and the post-release checks below remain open.

UAT-089 still requires an installed-device check. The [iPad landscape request](docs/code-owners/technical-behavior.md) is a preference. If iPadOS rotates, the form must remain editable in portrait without a prompt. Use [App diagnostics](docs/runbook.md#installed-app-return-diagnostics) to record the build’s behaviour on return.


### Release verification

Check the [phone session layout](docs/business-rules.md#product-requirements), [plain-English Messages](docs/code-owners/notifications.md#inbox-wording), maintenance screen and [reconnection fix](docs/journey.md#first-offline-frame) on installed devices.

- All periods keeps Open first, then unfinished sessions earliest first and closed sessions latest first. The session page and PDF distinguish plans, completions and no-shows. Check the [export rules](docs/api-contract/reporting-and-operations.md#session-export) when testing corrections and saved summaries.
- The main Clients and Trainers lists show Pending beside the name. Assigned Clients omits the badge.
- Approved Admin and Trainer permission help and the saved recording expiry row are in the Oracle. The release also adds attendance notices and updates client PDF wording. The release includes the approved white progress and session summary PDFs, numbered MP4 files, visible fillable health-form fields and branded emails. Confirm on physical devices after rollout.
- Confirm silent refresh on physical devices when a Trainer saves while the Owner has the session open. On a recording review conflict, revalidate the selected session and exercise without relying on cached details, reopening the app or replaying a write. Preserve unsaved work and verify current access.
- Verify duration and seeking in the prepared media and the shared file. Test old and new clips separately. The reported Android bar starts full. The iPad played a clip after reopening the app but showed an invalid remaining time. Test native playback on both devices and check the original and prepared timelines before attributing either symptom to a codec. Android WhatsApp rejected an MP4 while WebM opened. The iPad failed to play WebM. Compare the downloaded ZIP copy, shared attachment and original for the same synthetic recording.

## Developer deployment

Keep the existing Owner and login. The developer reset and Owner relink are complete. Recreate the Admin separately only if needed. The [previous image exception](docs/journey.md#developer-delivery-refresh-and-sqlite-review) expired on 20 December 2026 and cannot cover another image.

<a id="outstanding-after-the-next-developer-deployment"></a>

### Outstanding after the developer deployment

The [developer handover](docs/journey.md#staff-verification-without-demo-publication) records the recovery and user-reported device checks. Keep [mail readiness](docs/deployment/email.md#developer-walkthrough-mail-preflight) and customer acceptance separate. Singapore SES was last reported in the sandbox.

- [x] Both developer Cognito templates applied. Invitation and first sign-in tested. Keep the separate recovery-code check in Developer UAT.
- [x] The developer push policy reports 35 events and 60 of 60 enabled role switches after the three Trainer attendance changes. Preserve the [approved event and role map](docs/code-owners/notifications.md#device-alerts) and device opt-outs.
- [ ] Confirm delivery of [completion, no-show and correction alerts](docs/deployment/workflows/index.md#attendance-alerts) to a physical Trainer device.

The developer cleanup was confirmed in CloudShell. The Owner, 49 exercises, four package revisions, one Owner device and the 35-event policy were retained. The two test clients, twelve sessions, messages, Trainer login and three recordings were removed. Use fresh test data for this walkthrough. Any future cleanup needs a fresh scope and backup check.

- [x] The user reported repeated successful [iPad popup and keyboard checks](docs/uat/developer.md#calendar-and-in-app-banners) and recording playback.
- [x] The user reported repeated successful [PDF sharing with multiple recordings](docs/uat/developer.md#exercise-plans-and-signing) through WhatsApp.
- [ ] **Complete Developer UAT before Client UAT.** Record the build, device and results in the [developer checklist](docs/uat/developer.md). Include permissions after migration, both themes, [LIVE-01 through LIVE-04](docs/uat/developer.md#account-changes), the updated SES reminder layout, account recovery, cross-device refresh, [two iPad installations](docs/uat/developer.md#two-home-screen-apps-on-one-physical-ipad), rotation, first-session validity from **Available from**, signing, grouped Undo and pay reconciliation.

## Remaining work

### Client launch prerequisite

Reconcile the [first-install scripts and GitHub credentials](docs/deployment/master-script/index.md#client-launch-rehearsal) in a separate bootstrap task. Test the complete sequence, interruption recovery, a repeat deployment and protected role selection in a fresh target before client launch. Keep the existing developer installation intact.

### Interaction and permission work

1. Reproduce the reported rotation on the Android phone and iPad home-screen installations. Record the installed build and behaviour before and after rotating. Phones should remain interactive if the portrait request fails. On iPad verify portrait launch, editing across both orientations and private draft protection during daily unlock. Keep [UAT-089](docs/uat/developer.md#moving-around-the-app) open until both physical checks pass. Check the [Owner walkthrough](docs/uat/developer.md#owner-and-trainer-walkthrough) in both themes with designated accounts. Check allowed and blocked Trainer availability, incomplete intake, acknowledgement correction and pay reconciliation.
2. Track device delivery and sharing in the [six release checks](#outstanding-after-the-next-developer-deployment). Verify the five-minute provider window without replaying inbox history.
3. Keep the [remaining recovery audit](docs/code-owners/technical-behavior.md#recovery-checks-by-feature) separate. Check stale versions, removed records, uncertain writes and offline recovery without weakening MFA, approval or receipt checks.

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

7. **Permission regression.** Check the [developer checks](docs/uat/developer.md) after migration, including first purchases, reactivation, single-session cover and permanent reassignment. Verify historical receipts remain private.
8. **Physical typography review.** Verify readability and zoom on phones and tablets, including Admin group hierarchy, calendars and saved video previews.

### Dependency/security maintenance and deferred refactors

Check the current status of alert 27 and repository settings with authorized access. Review Python custom lock and Compose update automation, vulnerability coverage, SBOM, provenance and runner dependencies. Check current alerts separately from deployed remediation. Preserve existing work on deferred backend router and feature extraction.

### Developer AWS UAT preparation

Use the blank [Developer UAT](docs/uat/developer.md) worksheet with designated developer-AWS identities and actual device/revision evidence. Arrange assisted fault/recovery cases before execution. No worksheet is a completed live test.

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
