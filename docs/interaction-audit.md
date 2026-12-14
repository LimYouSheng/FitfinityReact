# Interaction and permission audit

14 December 2026 Singapore · Local worktree `fix/session-overview-recording` based on `c80b2305`. [Ordered task list](../PROGRESS.md#interaction-and-permission-work). This audit describes the branch candidate. Session file sharing moved into this branch. Permission cache reconciliation remains separate.

## Permission repair

The observations below describe the earlier implementation. On `fix/permission-refresh`, the [provider](../src/components/PortalDataProvider.jsx) withholds affected actions after a confirmed Trainer denial. It refreshes account grants once without repeating the write. A denial alone cannot establish which grant or assignment changed. The [adapter](../src/services/apiPortalAdapter.js) discards affected reads on changed access and updates matching Trainer versions only after an authoritative permission save.

[Two signed-in users](../tests-api/package-actions.spec.js) exercise a real revocation while confirmation is open. [Retained page tests](../src/services/apiPortalMembership.test.js) cover grant changes in both directions, the first visit to a client prepared at login, repeat visits and a late response. The [Owner view test](../src/features/trainers/ApiTrainerProfileEntry.test.jsx) holds the reread while a second edit starts. [Provider tests](../src/components/ClientCreationScope.test.jsx) cover package review and save, assessment denial, offline recheck failure and a late recheck after switching accounts.

## Recheck and implementation order

**Edit uses the authorized record already displayed. Save checks the proposed change.** This supersedes the earlier background review on Edit. The [session regression tests](../src/features/sessions/ImmediateSessionActions.test.jsx) cover both roles through the production adapter and synthetic transport, plus ten cases with missing information held indefinitely.

| Interaction | Current behavior |
| --- | --- |
| Session Overview, Exercise Plan, Outcome, Client Summary | Immediate editing with zero validation requests. Review the displayed version on Save. Opening the replacement trainer menu loads eligible choices and retains the reviewed evidence for submission. The server checks it again on write. |
| Weekly schedule and profiles | Type against the displayed values. Review schedule conflicts and the approval outcome on Save. The email pencil opens while pending email status loads. |
| Client, trainer and package actions | Keep a single dialog mounted while affected sessions, recipients, dates or replacement choices load. Trainer reactivation starts the eligibility check at confirmation. |
| Messages, signatures, video, plan copy and restricted client details | Open the authorized content or the final dialog immediately. A read receipt runs independently. Sensitive controls wait for the required data. Closing a pending dialog retires its result. |
| Email Report | Opening retrieves recipients or shows the approval requirement. Only explicit confirmation requests approval or sends the email. |
| Save failures | The shared banner identifies denied writes and preserves specific server guidance. A hidden or unavailable record does not imply a particular grant changed. A lost response retains the original intent. A failed refresh after a verified package change does not turn it into another write. See [banner tests](../src/test/saveFailureBanner.test.jsx). |

### What was measured

Local component probes held the review unresolved, entered a value and cancelled. Separate probes used the real session entry, service wrapper, adapter and a synthetic HTTP transport, with a fresh cached session per case. Counts exclude preparation, independent refreshes and writes. No live accounts or AWS timings were used.

| Session Details | Owner before | Assigned Trainer before | Both roles now |
| --- | --- | --- | --- |
| Overview | /me then booking-review | /me then change-review | No validation requests |
| Exercise Plan | /me then plan-review | /me then plan-review | No validation requests |
| Personal Notes (formerly Session Outcome) | /me then outcome-review | /me then outcome-review | No validation requests |
| Client-facing Summary | /me then summary-review | /me then summary-review | No validation requests |

Before the change, each Edit triggered two requests and held Save behind the review. The eight isolated Edit taps went from **16 HTTP requests to zero**. A fresh cached mount and Cancel also used zero. This excludes intentional lookups, stale refreshes, authentication and actual saves. [Closing an editor](../src/features/sessions/ApiSessionDetailsRoute.jsx) can still consult the detail reader to apply a deferred update.

[Fixed Weekly Schedule](../src/features/clients/FixedWeeklySchedule.jsx) retains the original slot IDs, values and client version while the user types. Save checks the original times and previews which sessions would change before confirmation.

### Acceptance criteria across branches

1. **Pin opening behavior first.** Promote held-response probes to regression tests before changing implementations. Exercise both roles, cold and prepared navigation, fresh, stale and missing values, background return, cancellation and reopen. Count requests at the HTTP boundary and assert the actual fields on the first render. A valid local edit must enable Save without a pending read. Invalid local input and an unresolved original command may still block a new save.
2. **Keep the original evidence.** Capture record identity, login generation, role, version, scope and original values when editing begins. Read pending commands locally by login, record and operation so an uncertain save restores its exact intent. Never submit a replacement or inherit another login's draft. Keep daily MFA, session expiry, CSRF, server authorization and receipt handling. Do not remove the shared authentication checks from commands.
3. **Move validation to Save.** Remove the automatic reviews from [schedule](../src/features/sessions/useSessionSchedule.js), [plan](../src/features/sessions/ExercisePlanEditor.jsx), [notes](../src/features/sessions/SessionNotes.jsx) and weekly schedule. Compare the saved baseline before using a review obtained during Save. Where a decision depends on unprojected facts, show the actual current consequences before final confirmation. Preserve real measurements on comment-only edits, custom vs library exercises and the distinction between Trainer requests and immediate changes. Only fetch missing choices when needed. Do not interpret a partial list as the complete set of eligible trainers.
4. **Handle the result before closing.** On verified success, apply the returned values and version to matching mounted and cached records, refresh incomplete dependencies quietly and retain the existing banner and position. A pending approval leaves the record unchanged. Field errors keep the draft. A stale version blocks submission and fetches the current authorized record for explicit review. A confirmed grant or scope denial immediately withholds affected data and controls, reconciles access once and retires late results as specified below. A lost response uses the original receipt. No automatic write retries.
5. **Use one stable dialog per action.** Keep its title, known content, focus and close control mounted throughout. Show one shimmer per missing value. Do not replace the dialog after a read. Guard cancel, navigation, record switches and account changes against late state updates. Use inline busy feedback on the action that is actually running.
6. **Verify the complete path.** Test both users concurrently, revoke access between Edit and Save, change another record version, lose a committed response and fail the follow-up read. Verify persisted data, prepared pages, the current screen, Back and reopen. Cover phone, iPad and desktop, including the stateful master walkthrough. Count HTTP calls for Edit, Cancel, Save and subsequent refresh separately. Check that no work was simply moved into a per-record login loop or a new poll.

### Why the existing write contract matters

The [portal view revision](../backend/app/api/portal_reads.py) covers the display and scope. It is not interchangeable with a write's expected value. [Summary](../backend/app/api/session_summaries.py) also binds client and purchase versions. [Outcome](../backend/app/api/session_outcomes.py) binds plan and result versions. [Plan](../backend/app/api/session_plans.py) includes detail versions. [Booking](../backend/app/api/session_booking_review.py) includes other bookings, trainer versions and pending requests. [Trainer changes](../backend/app/api/session_changes.py) add the kind and approval outcome. The server rechecks these during submission.

Use existing Save-time reviews where the original state can be compared or the user can review the exact consequences. Never silently adopt a fresh expected value over an older draft. If the loaded projection lacks a required baseline, include the relevant version evidence in the existing bounded detail projection, with matching direct, prepared and conditional response tests. Preserve old client compatibility. Measure query counts before and after. Do not calculate a browser substitute for the server's expected value.

### Popup and button audit before implementation

| Current finding | Next change |
| --- | --- |
| Postpone and Previous Plan opened immediately in all four held-response cases across both roles. | Keep previews for affected slots and source exercises. Never replace or postpone until explicitly confirmed. |
| Both roles waited on Client Sign and video. Trainer Sign and the limited client view also waited. Six of ten popup probes failed the immediate-dialog assertion. | Mount the known structure on tap. Only fetch missing signature evidence, authorized media or limited names. No camera access, signing, unrestricted detail or expiry assumptions during loading. |
| The first pass uses a temporary review dialog (since removed) for assignment, lifecycle, package and report actions. | Replace the temporary surface with the final component. Use locally known facts immediately. Fetch only missing recipient, conflict, replacement or affected-record information. Defer eligibility-only checks to the user's commitment. |
| [Email Report](../src/features/clients/ReportEmailButton.jsx) starts [sharing preparation](../src/services/apiReportSharing.js) before recipient confirmation. That path can create an approval request. | Keep opening and recipient display free of side effects. Keep approval and sending explicit. Closing a preview must not submit, queue, retry or lose track of a request. |
| Profile, general client fields, package setup and exercise editing have local entry paths. Messages selects the row before marking read. | Preserve these paths. Test open controls while a normal refresh is outstanding. Keep intentional read receipts separate from validation. Exercise search and history can load missing data within their own controls. |

The pre-change inventory covered 335 production JS/JSX files, 269 literal buttons and 453 JSX interaction sites. The original focused run passed 597 of 611 tests. Twelve failures involved replacing a temporary dialog and two covered stale export text. The final dialog now owns both loading and ready states, and the export expectations match the current labels. See the [follow-up checks](#permission-repair) for access changes.

### Local verification

- The extended unit suite passed 1,971 cases in 198 files. The production build, PWA checks, lint and code health passed.
- The master journey passed on desktop Chromium and the phone and tablet WebKit projects. Each journey compared the exact PDF and protected recording bytes with one simulated native share. The local database and storage fixtures are synthetic. The first setup ran out of disk before Playwright started. The isolated run passed all three journeys without retries. No live delivery or device behavior is inferred.
- The focused session API run passed 31 desktop cases. The first desktop records and email run passed 26 of 29. Three old test flows still waited for a review on Edit or attempted to interact behind an open dialog. The revised [records tests](../tests-api/records.spec.js) assert zero weekly review requests on Edit, verify the first request on Save and explicitly cancel pending lifecycle dialogs before opening another editor. A separate phone check lost the test API during the fourth flow. With a fresh database, all four revised flows passed on each of desktop, phone and tablet (12 of 12).
- The initial desktop simulator pass had 51 passes and eight failures. The onboarding assertions expected the old review wording or misused the disabled matcher. The read recovery test expected a failed receipt to keep the dialog closed. The [new assertion](../tests/m6-messages.spec.js) requires visible content, failure feedback, an explicit close and exactly one read write across reopening. All 42 focused desktop, phone and tablet checks passed, including video playback after completion.
- The complete preflight passed all 414 visual cases in one run, with no skips or retries. The first run had one [phone checkbox difference](journey.md#14-december-2026-singapore--session-files-and-trainer-grants). The rerun kept strict thresholds and explicit pointer state. All 227 quality checks passed.
- All 39 [Trainer creation](../backend/tests/test_trainer_creation.py) and [permissions](../backend/tests/test_trainer_approvals.py) cases passed, including compatibility with an older installed app.
- The isolated backend ran with a pinned test image whose two dependency locks matched the source after the package installer could not resolve the registry. The infrastructure suite passed 1,219 checks. Of 1,662 backend tests, 1,659 passed on the first full run. A synthetic Trainer in [the role projection checks](../backend/tests/test_admin_security.py) lacked its new boolean. All three corrected cases and four new permission cases passed separately.
- All 12 real API session handoff cases passed. Six report recovery cases initially expected the old interruption message. After updating the assertions, all 15 [report approval](../tests-api/report-sharing.spec.js), [notes](../tests-api/offline-recovery.spec.js) and [package](../tests-api/profile-recovery.spec.js) checks passed across desktop, phone and tablet. The approval flow verifies one request and no automatic sharing after recovery.
- These are local results across the implementation pass. Hosted CI, physical device acceptance and deployment are separate.

## Changed Trainer access

**When a protected action confirms a grant was withdrawn, the current screen, the Trainer's cached permissions and every affected prepared page must agree.** Reopening a page, pressing Back or receiving a delayed response must never restore that grant. The Trainer stays signed in. No one needs to visit Permissions.

The server checks the current grant, client assignment and applicable package conditions. The browser has several copies of access information. The [account context](../backend/app/api/portal_context.py) carries direct grants. The [Trainer fingerprint](../backend/app/trainer_scope.py) covers all six settings. The [client detail](../backend/app/api/portal_directory_models.py) carries its own scope, plus Trainer data used by [the client page](../src/features/clients/ApiClientProfileEntry.jsx). [Login preparation](../src/services/portalInitialRead.js) stores those details using the same keys as later visits.

[The adapter](../src/services/apiPortalAdapter.js) invalidates the Trainer's own profile, context and package reads on a changed Trainer fingerprint, but misses the affected client details. The [provider](../src/components/PortalDataProvider.jsx) handles authentication failures and can clear drafts or retire a creation workflow on denial. It lacks a common path that updates the mounted grants after an action rejection. A read denial can already evict its own domain in [the read store](../src/services/portalReadState.js). That alone cannot reconcile a different domain or data held in component state.

### Reproduction and required regression cases

The seven local probes below failed their intended assertions. They used the real adapter with synthetic HTTP responses or the mounted provider with a stubbed service. They define the regression cases for the repair. Keep the account and login generation constant throughout each grant change.

| Case | Observed before repair | Required result |
| --- | --- | --- |
| Package review rejected | Start with Manage Client Packages enabled. Return 403 from the action review. The cached client still reports the grant. | Withdraw the action immediately and recheck the current grants once. |
| Package save rejected | Return 403 on the protected POST. The old page stops being reusable, but the only context request was at startup. | Update the rendered grants, fetch the current authorized page, and never replay the POST. |
| Assessment write rejected | The mounted provider kept client creation enabled after a simulated grant denial. Only the initial load ran. | Remove the affected Add and Edit Clients controls and protected form content. Preserve unrelated authorized work. |
| Ordinary client revisit | A verified refresh returned Add and Edit Clients off. A cached client still returned personalWrite true. | Update both the client scope and embedded Trainer permissions before reuse. |
| Login-prepared page | Load the initial bundle, revoke access and return a new fingerprint and disabled grant on refresh. The prepared client still had personalWrite true without opening that client. | Test the first click after login, Back and a repeat visit. All must use the corrected access. |
| Late response | Hold a client detail response, refresh to the revoked grant, then release the old response. It returned writable data. | Discard the old response and prevent it from populating either the page or cache. |
| New grant | Refresh from off to on with a read-only client cached. The client stayed read-only. | Rebuild the affected scope on the next normal refresh. Enable only eligible assigned records. |

### Owner screen after saving Trainer permissions

A separate local component probe rendered the Owner's [Trainer profile](../src/features/trainers/ApiTrainerProfileEntry.jsx) with a synthetic service. Clicking the enabled Edit button entered edit mode without another read. The Owner unchecked Add and Edit Clients. The save returned the unchecked value and version 8. The dialog closed, but the old version 7 checkbox showed checked. Changing the portal revision while holding the profile response left the old checkbox checked and Edit disabled. Releasing version 8 corrected both. This isolates a rendering delay without measuring AWS latency.

[TrainerProfilePage](../src/features/trainers/TrainerProfilePage.jsx) exits edit mode and renders the old Trainer prop. [TrainerProfileRoute](../src/features/trainers/TrainerProfileRoute.jsx) triggers a reload. The [save service](../src/services/apiTrainerApprovals.js) verifies the returned permissions and version, but the page does not apply that result. The [resource hook](../src/hooks/useResourcePage.js) marks the retained view as awaiting verification while its revision differs.

Apply a verified, committed result to the exact Owner-visible Trainer and matching cached copies before closing confirmation. Reconcile remaining data silently. Preserve review gates on real authority changes. Test a held refresh, a failed refresh, a late older result, pending approval, account switch and a second edit using the correct version. Never reapply a draft or replay a write after an uncertain response.

### Implementation and acceptance

1. Read permissions from the signed-in context at startup. Reuse normal visible refreshes, navigation and resume. Add no permission timer, hidden polling or permission request on every tap. A new grant can wait for a normal refresh. A confirmed denial cannot.
2. Distinguish an actual grant rejection from record scope, authentication, CSRF, validation, conflict and uncertain delivery. A generic 403 alone does not identify which grant changed. Withhold the disputed action or protected record immediately. Coalesce simultaneous denials into one fresh, login-bound context read that bypasses freshness. If that fails, keep disputed access withheld and offer retry. Never automatically resubmit a mutation.
3. Apply the verified change to the mounted Trainer, menus, active editors, cached self profile, roster and client details, permission-dependent packages, forms, history and any affected prepared session views. Include on-demand pages, prepared pages retained in memory, and component-local copies. Drop restricted content, previews and actions before rendering. Refill only authorized affected views. Preserve unrelated cache hits, scroll position, safe drafts and the existing error banner. Return to the nearest permitted view if the record itself becomes unavailable.
4. Invalidate outstanding work for the old permission state, including staged login data, page preparation, modal reviews and late retries. Use the existing login generation plus a permission revision or equivalent guard. Never let older results overwrite a newer permission state. Preserve expiry, daily MFA, account-switch cleanup and original write receipts.
5. Test with independent Owner and Trainer sessions. Change each grant after login, during editing and between review and submission. Include grant restoration, loss of assignment, last credit, simultaneous denials, offline recovery, closing a dialog, switching accounts and delayed responses. Verify the database, cache and first rendered frame. Assert no extra per-click permission call, full reload, unrelated shimmer or repeated write.

## Interaction audit

The following inventory describes the original audit before the first popup changes. Use the [recheck](#recheck-and-implementation-order) for current status.

The source inventory covered 333 production JavaScript and JSX files, 269 literal button declarations and 453 JSX sites with a click, submit, pointer, press, selection or change handler. These counts include shared components and repeated controls. They do not count rendered buttons or prove every possible device interaction.

### Thirteen handlers that wait before showing the requested UI

The common issue is that a busy indicator can start on the originating button while the editor or dialog still waits for data. For each entry, render the requested surface on the first tap. Use existing labels and authorized values, one shimmer per unknown value and an inline spinner on the action doing work. Keep final confirmation disabled until its required review succeeds. Cancelling or navigating away must discard late responses.

| Area | Current wait in source | Keep authoritative |
| --- | --- | --- |
| Fixed weekly schedule | [ApiFixedWeeklySchedule](../src/features/clients/ApiFixedWeeklySchedule.jsx) waits before entering edit mode. | Let typing start immediately. Keep conflict preview and approval checks. Never overwrite typed slots. |
| Assign Trainer | [ApiClientAssignmentButton](../src/features/clients/ApiClientAssignmentButton.jsx) waits before setting the draft. | Eligible Trainers, affected sessions and reviewed versions |
| Client or package reactivation | [ApiClientReactivationButton](../src/features/clients/ApiClientReactivationButton.jsx) waits for dates and conflicts. | Current conflicts, proposed dates and eligibility |
| Deactivate package or delete upcoming sessions | [ApiPackageActionButton](../src/features/clients/ApiPackageActionButton.jsx) waits before opening confirmation. | Ownership, affected session IDs, count, versions and deletion choice |
| Deactivate client | [ClientDeactivationButton](../src/features/clients/ClientDeactivationButton.jsx) waits before confirmation. | Current dependencies and original receipt |
| Deactivate Trainer | [ApiTrainerDeactivationButton](../src/features/trainers/ApiTrainerDeactivationButton.jsx) waits for the draft. | Reassignments, conflicts and complete replacement coverage |
| Reactivate Trainer | [TrainerReactivationButton](../src/features/trainers/TrainerReactivationButton.jsx) waits when review is configured. | Lifecycle eligibility and version |
| Postpone | [useSessionSchedule](../src/features/sessions/useSessionSchedule.js) waits before selecting the dialog. | Preview and exact affected bookings |
| Previous Plan | [PreviousPlanDialog](../src/features/sessions/PreviousPlanDialog.jsx) opens after the preview arrives. | Reviewed source plan, destination and copy eligibility |
| Recording | [ExercisePlanEditor](../src/features/sessions/ExercisePlanEditor.jsx) waits before selecting the exercise. | Recording access, expiry, replacement, safe playback and pending saves |
| Session sign-off | [SessionDetailsPage](../src/features/sessions/SessionDetailsPage.jsx) waits before setting the signing method. | Existing signatures, signing order, role, completion, credits and payment |
| Limited session client | [ApiSessionDetailsRoute](../src/features/sessions/ApiSessionDetailsRoute.jsx) waits for restricted details. | Show only permitted fields. Never substitute an unrestricted client profile. |
| Progress report email | [ReportEmailButton](../src/features/clients/ReportEmailButton.jsx) waits for approval preparation and recipient review. | Keep approval submission and sending explicit. Verify recipients before enabling Send. |

### Keep and extend existing patterns

| Area | Evidence and next check |
| --- | --- |
| Navigation, profiles and lists | [useResourcePage](../src/hooks/useResourcePage.js) can render retained authorized records. Hold each read and assert first-frame content on warm visits, page changes and tab returns. Missing or withdrawn data must never show another record's values. |
| Session editing | [Session Details](../src/features/sessions/ApiSessionDetailsRoute.jsx) now validates on Save. A mismatched booking version stops before POST and preserves the draft. |
| Messages | [MessagesPage](../src/features/messages/MessagesPage.jsx) selects the row before the read receipt finishes. [Inbox detail](../src/services/apiPortalInbox.js) has zero freshness. Preserve instant cached display and check whether duplicate reads are necessary. Keep version-sensitive actions guarded and test rapid read/unread. |
| Client and package work | [Add Package](../src/features/clients/RenewPackageDialog.jsx) already opens while reviewing. Preserve that flow. Check changes in assignment and grant during submission. Keep the shared catalogue restricted. |
| Health forms | [ClientAssessmentWorkspace](../src/features/clients/ClientAssessmentWorkspace.jsx) can render retained records. [Prepared roster](../src/services/portalPreparedRoster.js) stages assessment answers for managers only. Test the first permitted Trainer visit separately from repeat visits. Retire form data and local results after access loss. Keep PDF exchange Owner-only. |
| Remuneration | [Pay reads](../src/services/apiPortalPay.js) reuse bounded, date-sensitive cached data. Test corrected amounts, withdrawn cycles and changes in scope. Require fresh financial decisions. |
| Session sharing | [Session export](../src/features/sessions/SessionSummaryExport.jsx) prepares the reviewed PDF and authorized selected recordings for Owner and assigned Trainer. Admin approval remains PDF-only. [Tests](../src/features/sessions/SessionSummaryExport.test.jsx) cover three recordings, selection changes, expiry, retry, cancellation and unsupported transfers. [Master](../tests-api/master.walkthrough.js) compares the exact saved and shared bytes. Device delivery and timing remain physical checks. |
| Writes and recovery | [Mutation dependencies](../src/services/portalMutationReads.js) often invalidate several data sets. Direct version-checked cache commits exist for Owner profile. Use confirmed values when complete, otherwise refresh affected records quietly. A failed follow-up read must never repeat a successful write. Preserve [uncertain command recovery](../src/services/apiCommand.js). |

For validation errors, keep the draft and identify the field. For stale versions, reload the affected record and require review before submission. For missing or inaccessible records, remove stale access without inferring deletion from a masked 404. Recover network failures and uncertain outcomes separately. Keep the existing sign-in, daily MFA and email verification rules.

## Original evidence and limits

- 609 of 611 focused frontend tests passed across 67 files. Two [SessionDetailsPage tests](../src/features/sessions/SessionDetailsPage.test.jsx) expected obsolete captions and legends. Those expectations have since been reconciled. The extended suite exercises actual file selection and the close control.
- Five focused PostgreSQL-backed checks passed for client creation, profile editing, assessments, adding an own package and package revocation between review and save.
- Six strict visual rechecks passed for time and Trainer changes across phone, iPad and desktop. No snapshots were changed for this audit.
- The seven additional diagnostic probes used synthetic data outside the tracked suite. The provider probe simulated a write rejection. The login probe used the real initial-bundle parser, cache and adapter with a synthetic response. These checks do not demonstrate unauthorized server writes. The thirteen waits were identified by tracing control flow. Full CI, all-device timing and external sharing remain unverified.
