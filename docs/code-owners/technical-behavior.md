# Technical behavior and recovery map

`release_inline.drive` owns the single protected job sequence; `release_inline_stages.Stages` delegates to existing image, probe, maintenance, upgrade, rollout and resumption owners. `release_credentials.Credentials` scopes existing dedicated roles and restores nested journal credentials. Stage intents precede writes, operational receipts are validated before advancement, and failed/uncertain runs stop without replay. Original run artifacts and S3 journals remain recovery evidence; manual workflow readers still expect their original producer workflows. The explicit coordinator `recovery_run` route authenticates image-scan holds and interrupted inline uploads itself; never pass its run ID into a child-workflow receipt reader. `DateField` translates DD MM YYYY display to ISO values. `SelectField` avoids native focus on touch activation. `ExerciseVideoDialog` validates source before conversion and final bytes afterward, with explicit unsaved errors for oversized originals that cannot be converted. `PortalUnavailable` uses an unavailable-content placeholder; confirmed maintenance retains its separate service-return policy. `FailureFeedback` routes operational action errors to the notification banner and read failures to local shimmer, preserving loaded content. Accepted navigation recovers failed reads without a visible refresh; existing in-flight reads are shared unless a newer outage invalidated them.

Source review: accepted main `1ba1573` plus the Admin/Trainer UI candidate (3 November 2026). Source and deployment acceptance are separate. This is the function-level companion to the [feature ownership map](index.md): named operations, visible results, guards, failure recovery and evidence. It covers principal feature entry points and state changes, not every private helper or JSX callback. “Owner” means code responsibility, not an assigned incident responder.

[Business rules](../business-rules.md) own invariants, [API contracts](../api-contracts.md) own the 55-operation inventory and wire schemas, and the [runbook](../runbook.md) owns operator procedures. Source behavior does not prove deployed AWS configuration. Demo adapters and simulated Cognito remain distinct from real-API PostgreSQL evidence and live acceptance.

## Overview and reading route

```mermaid
flowchart TB
  User["Staff action"] --> UI["1 · UI and review lifetime"]
  UI --> Browser["2 · Browser commands and recovery"]
  Browser --> HTTP["3 · HTTP, identity and authority"]
  HTTP --> People["4 · Clients, Trainers and packages"]
  HTTP --> Schedule["5 · Scheduling and decisions"]
  HTTP --> Training["6 · Plans, outcomes and credits"]
  HTTP --> Ops["7 · Inbox, pay and content"]
  HTTP --> Records["8 · Assessments, reports and media"]
  People --> Data["9 · Persistence and diagnostics"]
  Schedule --> Data
  Training --> Data
  Ops --> Data
  Records --> Data
  Release["10 · Verification and release"] --> HTTP
```

Start with the visible feature, follow its named source owner, then inspect the linked regression evidence. Arrows describe responsibility or flow; they do not guarantee authorization, parallel execution or provider success. Module-labelled rows deliberately avoid inventing a single function for a multi-step owner. Tests below are evidence entry points, not a new exhaustive suite inventory.

## 1. UI state, navigation and review lifetime

Rules: BR-009–011, BR-020–021 in [Business rules](../business-rules.md).

```mermaid
flowchart TB
Page["Route and selected record"] --> Draft["Editor draft"]
Draft --> Review["Caller-owned review"]
Review --> Confirm["Explicit confirmation"]
Confirm --> Command["Service command"]
Refresh["Background snapshot"] --> Scope["Check identity and edit lifetime"]
Scope --> Draft
```

| Function / operation | Behavior and visible result | Guards | Failure and recovery |
| --- | --- | --- | --- |
| [PortalDataProvider / refresh / retireWorkflows](../../src/components/PortalDataProvider.jsx) | Loads scoped snapshots and owns shared session/draft lifetime. | Generation and identity scope reject superseded responses; changed authority retires private work and replaces both the error message and code, so an old outage cannot invalidate the new account read. Public sign-in/MFA/recovery invalidates older loads (successes and errors) and pauses foreground refresh; explicit post-authentication verification resumes it. | A failed refresh is distinct from a failed save; recover the original command rather than create another. |
| [apiPortalAdapter / loadIdentity](../../src/services/apiPortalAdapter.js) | Overlapping page loads share one in-flight identity verification, so discovering a replacement login cannot invalidate the newer page load. | The shared read is bound to the current transport generation and is released on settlement. Mutations keep independent rendered-session checks. | Changed identity still discards private drafts; failed verification is not retried or accepted as authority. |
| [AdminManagementPage / AdminDirectory](../../src/features/staff/AdminManagementPage.jsx) · [directory](../../src/features/staff/AdminDirectory.jsx) | Loads Owner-managed Admin list/profile; name/email search, status/gender filters and pagination use shared directory presentation. Returning from creation refreshes the list. Approval groups derive from `src/app/adminApprovals.js`; navigation/action/confirmation reuse shared danger styling without changing permission or recovery behavior. | Loaded values are bound to the current selected route and creation state; retired reads cannot populate a different screen. | Read errors use shimmer when no content is available; accepted navigation retries the read. Detail save retains original uncertain intent; directory state never acts as write authority. |
| [OwnerProfilePage](../../src/features/owner/OwnerProfilePage.jsx) / [Owner profile API](../../backend/app/api/owner_profile.py) | Edits the current Owner’s contact fields using shared staff controls; email has a separate verification action. | Actor-bound reads/receipts, expected staff version, immutable request digest and atomic contact/save-receipt transaction. Ordinary contact saves cannot change email. | Unknown outcomes retain the original command and lock its draft for receipt recovery. The editor releases only its own navigation guard. |
| [ApiSessionDetailsRoute](../../src/features/sessions/ApiSessionDetailsRoute.jsx) | Owns API detail loading and editor selection around the session detail view. | Current record identity, authority and edit lifetime determine whether a draft survives refresh. | Temporary outages retain eligible editing; definitive access loss clears private detail. Cancel reloads current values. |
| [useReviewLifetime](../../src/hooks/useReviewLifetime.js) | Binds a delayed opening review to the enabled record that requested it. | Effect lifetime changes on disabled state, identity or unmount. | Discard late review results; they must not reopen a retired dialog. |
| [ActionConfirmationProvider](../../src/components/ActionConfirmationProvider.jsx) | Presents reviewed confirmation owned by its caller. | Caller retirement and session lifetime invalidate pending decisions. | Closing a dialog does not cancel a command already dispatched. |
| [NotificationProvider](../../src/components/NotificationProvider.jsx) / [useAppNavigation](../../src/hooks/useAppNavigation.js) | Accepted page departure and session end retire late action notifications. | Post-save navigation explicitly carries its completed result; ordinary navigation clears the banner. Durable command recovery is separate. | Cancelling navigation retains the draft and banner. NotificationProvider measures banner height for page/dialog clearance; modal bodies scroll independently of headers/actions. |
| [EditGuardProvider](../../src/components/EditGuardProvider.jsx) | Coordinates navigation/discard decisions for active editors. | A navigation decision is separate from mutation confirmation. | Preserve an uncertain command after leaving its editor; do not clear its receipt recovery. |

Evidence: [AdminManagementPage.test.jsx](../../src/features/staff/AdminManagementPage.test.jsx), [staff.spec.js](../../tests-api/staff.spec.js), [session-refresh.spec.js](../../tests-api/session-refresh.spec.js), [profile-recovery.spec.js](../../tests-api/profile-recovery.spec.js).

## 2. Browser commands, transport and uncertain outcomes

Rules: BR-001–002, BR-007, BR-009–011 in [Business rules](../business-rules.md).

```mermaid
flowchart TB
Draft["Reviewed immutable intent"] --> Send["POST with original key"]
Send --> Saved["Validated committed result"]
Send --> Reject["Definitive rejection"]
Send --> Unknown["Uncertain response"]
Unknown --> Check["Read original receipt"]
Check --> Saved
Check --> Retain["Retain uncertainty or explicit original retry"]
```

| Function / operation | Behavior and visible result | Guards | Failure and recovery |
| --- | --- | --- | --- |
| [createPortalServices](../../src/services/portalService.js) | Exposes the named operation boundary used by feature screens. | Configured API mode cannot silently fall back to demo persistence. | Unsupported capability fails explicitly; inspect the owning adapter. |
| [createApiClient / ApiError](../../src/services/apiClient.js) | Sends API requests with cookies, write CSRF and generation binding; exposes stable errors. | Login generation and server responses control acceptance, not a cached browser role. | Expiry or changed session retires old work; a network failure does not prove a rejected write. |
| [reconciledCommand / command](../../src/services/apiCommand.js) | Freezes original body/key and guards one in-flight attempt. | Role/session generation, immutable fingerprint and in-flight guard; definitive rejection handling is configurable. | Changed intent raises SAVE_UNCERTAIN. Explicit repeat first reads the original receipt, then may reuse the original body/key. |
| [command.reconcile / command.pendingInput](../../src/services/apiCommand.js) | Reads the matching receipt or exposes the retained draft without issuing a replacement POST. | Same generation; receipt interpretation uses domain validation/completion rules. | Missing receipt is not fabricated success. Receipt-read errors retain uncertainty; background discovery must not consume an active editor. |
| [Profile recovery module](../../src/services/apiProfileRecovery.js) | Coordinates profile-specific pending commands for shared recovery UI. | Recovery remains scoped to the original login and domain command. | Navigation discovers pending commands without consuming receipts; confirmed Save checks the receipt and may resume the original command; do not replace specialized profile or media semantics with a generic lifecycle. |

Evidence: [apiCommand.test.js](../../src/services/apiCommand.test.js), [offline-recovery.spec.js](../../tests-api/offline-recovery.spec.js), [profile-recovery.spec.js](../../tests-api/profile-recovery.spec.js).

## 3. HTTP entry, authentication and transaction authority

Rules: BR-003–008, BR-030–031 in [Business rules](../business-rules.md).

```mermaid
flowchart TB
HTTP["Cookie and origin/CSRF boundary"] --> Auth["Verified provider and stored session"]
Auth --> Tx["authorized_transaction"]
Tx --> Current["Lock current authority"]
Current --> Domain["Domain validation and mutation"]
Domain --> Commit["Atomic commit or rollback"]
```

| Function / operation | Behavior and visible result | Guards | Failure and recovery |
| --- | --- | --- | --- |
| [authorized_transaction](../../backend/app/api/dependencies.py) | Verifies provider credentials and opens the actor-authorized transaction without purchase-maintenance writes. | Current staff, Trainer, identity, auth account, session epoch and expiry are checked under locks. | Expiry/inactive scope rejects; domain changes roll back on failure. Provider calls are not made inside the business transaction. |
| [Authentication service](../../backend/app/auth/service.py) | Owns stored login/session/provider lifecycle behind auth routes. | Cognito subject binding, local account status and session revocation remain distinct controls. | Provider ambiguity requires the identity-specific recovery path; password reset is not lost-authenticator recovery. |
| [JWT verification module](../../backend/app/auth/jwt.py) | Verifies signed provider credentials used by the auth service. | Issuer, client, token purpose and expiry checks; browser role claims alone do not authorize records. | Reject invalid tokens; inspect key/provider failures without logging tokens. |
| [Verified email-change module](../../backend/app/api/email_changes.py) | Coordinates requested email and verified provider completion; the Admin Trainer-details setting gates address requests/corrections through the shared approval registry. | Pending-address reservation, current request/version, cooldowns and account-holder verification. | Owner approval only reserves the address; the account holder sends/verifies its code. Sending/verifying ambiguity blocks replacement, and current runtime correction policy is rechecked at approval. |

Evidence: [test_auth_security.py](../../backend/tests/test_auth_security.py), [test_auth_sessions.py](../../backend/tests/test_auth_sessions.py), [authentication.spec.js](../../tests-api/authentication.spec.js), [email-corrections.spec.js](../../tests-api/email-corrections.spec.js).

The consolidated Admin implementation uses [management](../../backend/app/api/admin_management.py) for Owner-only versioned account/policy changes and session revocation. [Supervision](../../backend/app/api/admin_supervision.py) stores immutable proposals through a server-owned command registry; [decisions](../../backend/app/api/admin_requests.py) apply the original domain command under current Admin authority, then commit terminal proposal and actor-private receipt atomically. The [inbox](../../src/features/messages/AdminApprovalInbox.jsx) offers explicit review/decision and read-only lost-response recovery. A late list refresh retains the open review only for the same request ID/version; changed versions retire it. Content and package-catalogue saves are connected; unknown/unreviewable operations cannot be approved by this screen. The generic [proposal review](../../src/features/messages/AdminProposalReview.jsx) renders registered domain intents and captured state; expanded policies passed final-head and fresh-main source verification. Trainer creation separates [reservation and completion](../../backend/app/api/trainer_creation.py), with automatic post-approval provider dispatch and current Owner/originating Admin checks at each transition. New Admin creation seeds Exercise Library and Content requirements; all others default to unchecked. Downloads/uploads remain exempt, sharing has separate optional controls, and library approval belongs at Save/publication. [Library publication](../../backend/app/api/library_approval.py) gates the frozen Save intent, retains pending attachment bytes through cleanup, and authorizes Owner/origin-Admin preview with a post-download recheck. Its approve/reject and lost-decision paths have focused PostgreSQL/browser evidence. The [Undo approval adapter](../../backend/app/api/session_undo_approval.py) maps compensations to their original approval area and package deletion restoration to purchased-package approval; exact state, original expiry and externally verified media are rechecked before applying. Email/Undo/library lost-submission browser checks passed9/9 across the three profiles. [Report sharing](../../backend/app/api/report_sharing.py) projects persisted purchase-scoped progress or selected session captions/summary, freezes it in the existing Admin proposal, and rechecks it on approval/recovery. [Browser authorization](../../src/services/apiReportSharing.js) preserves uncertain requests and recovers matching proposals after navigation; [report lifetime](../../src/hooks/useReportSharing.js) discards late/content-mismatched files and leaves native sharing to an explicit later click. The Owner can download the reviewed content, while downloads remain approval-free. Sharing source acceptance passed final-head and fresh-main verification; the cross-screen vetting UI cleanup is deferred in [Progress](../../PROGRESS.md#remaining-work). HTTP202 proposal confirmation is distinct from a saved domain record; matching pending/closed proposal recovery retires uncertain submission without repeating POST.

## 4. Clients, Trainers and package lifecycle

Rules: BR-012–017, BR-037–041 in [Business rules](../business-rules.md).

```mermaid
flowchart TB
Wizard["Review people, terms and schedule"] --> Validate["Revalidate current versions and availability"]
Validate --> Save["Atomic domain save"]
Save --> History["History and original receipt"]
Lifecycle["Deactivate / reactivate / delete"] --> Validate
History --> Recover["Original actor recovery"]
```

| Function / operation | Behavior and visible result | Guards | Failure and recovery |
| --- | --- | --- | --- |
| [create / reconcile](../../backend/app/api/client_creation.py) | Creates reviewed client/person/purchase data and recovers its original result. | Final wizard checks current package, Trainer and scheduling constraints. | Continue/Back are not saves; interrupted create must recover before any new creation. |
| [save / reconcile](../../backend/app/api/packages.py) | Saves catalogue definitions and returns actor-scoped original receipts. | Catalogue lock, expected version, bounded package terms and matching key/body. | Stale save rejects; catalogue edits never rewrite existing purchased snapshots. |
| [Assignment save module](../../backend/app/api/client_assignment_save.py) | Applies permanent reassignment to the explicitly selected active purchase and its eligible sessions; other purchases remain unchanged. | Selected-purchase availability, preference, version and history; original/completed attribution remains protected. | Conflict requires fresh review. Recover the matching command after lost response. |
| [Trainer deactivation save module](../../backend/app/api/trainer_deactivation_save.py) | Reassigns required unfinished work and disables the Trainer/application account together. | Complete eligible replacement set and conflict checks; revoke existing login sessions. | Partial reassignment must not survive a rejected deactivation. |
| [review / save / reconcile](../../backend/app/api/trainer_reactivation.py) | Restores the permitted Trainer/application account and returns saved state. | Current lifecycle and reviewed version; no reclamation of reassigned sessions. | Fresh sign-in remains necessary; do not create missing provider identities or revive closed logins. |
| [Package deletion Undo module](../../backend/app/api/package_action_undo.py) | Restores eligible deleted sessions using retained identities and evidence. | Separate 24-hour deletion reversal, current authority, unchanged evidence and unexpired media. | Does not reactivate a purchase or recreate unavailable recording bytes. |

Evidence: [records.spec.js](../../tests-api/records.spec.js), [staff.spec.js](../../tests-api/staff.spec.js), [package-actions.spec.js](../../tests-api/package-actions.spec.js), [persistence.spec.js](../../tests-api/persistence.spec.js).

## 5. Scheduling, proposals and decisions

Rules: BR-014–015, BR-022–024, BR-041–043 in [Business rules](../business-rules.md).

```mermaid
flowchart TB
Review["Reviewed schedule change"] --> Policy["Current authority and autonomy"]
Policy --> Direct["Permitted direct mutation"]
Policy --> Pending["Pending proposal; booking unchanged"]
Pending --> Decision["Operations decision and revalidation"]
Decision --> Apply["Atomic effect or rejection"]
Direct --> Receipt["History and receipt"]
Apply --> Receipt
```

| Function / operation | Behavior and visible result | Guards | Failure and recovery |
| --- | --- | --- | --- |
| [save / apply_booking / apply_open_reassignment](../../backend/app/api/session_booking_save.py) | Schedules Open sessions or applies the supported booking/reassignment effect. | Reviewed versions, active purchase, validity and actual Trainer/client conflicts. | Reject changed slots; stable session and purchased terms survive scheduling. |
| [review / save / apply_postponement](../../backend/app/api/session_postponement.py) | Reviews postponement and applies the permitted direct effect or proposal path. | Current assignment, policy, timing and reviewed scope. | Only the eligible target returns to Open; pending approval does not move the booking. |
| [review / save](../../backend/app/api/session_changes.py) | Records Trainer change requests using reviewed current context. | Trainer authority, future-time rules, autonomy and immutable intent. | Do not present a pending proposal as an already changed booking. |
| [save / reconcile](../../backend/app/api/request_resolution.py) | Approves/rejects a reviewed proposal with domain effects and notices. | Operations authority, decision version and serialized competing decisions. | Approval rechecks current constraints. Receipt recovery never reapplies a proposal. |
| [allowed / save / reconcile](../../backend/app/api/request_cancellation.py) | Cancels an eligible pending request. | Original Trainer, current authority, pending state and decision lock. | A concurrent decision or loss of authority rejects; retain final decision history. |
| [Session Undo save module](../../backend/app/api/session_undo_save.py) | Applies a reviewed compensating mutation with new evidence. | Time window, current scope, dependencies, immutable prior evidence and media/finality restrictions. | Undo does not rewind history, credits or approved pay; reverse later dependent changes first. |

Evidence: [session-booking.spec.js](../../tests-api/session-booking.spec.js), [session-postponement.spec.js](../../tests-api/session-postponement.spec.js), [session-changes.spec.js](../../tests-api/session-changes.spec.js), [request-resolution.spec.js](../../tests-api/request-resolution.spec.js), [session-undo.spec.js](../../tests-api/session-undo.spec.js).

## 6. Plans, outcomes, summaries and credits

Rules: BR-018–019, BR-025–026, BR-032–034, BR-043 in [Business rules](../business-rules.md).

```mermaid
flowchart TB
Plan["Reviewed prescription"] --> Results["Measured outcomes"]
Results --> Acknowledge["Reviewed signature or no-show"]
Acknowledge --> Atomic["Completion, one debit, notice and receipt"]
Summary["Independent summary save"] --> Export["Explicit report action"]
Previous["Previous plan preview"] --> Confirm["Confirm source and target"]
Confirm --> Plan
```

| Function / operation | Behavior and visible result | Guards | Failure and recovery |
| --- | --- | --- | --- |
| [review / save / apply_plan](../../backend/app/api/session_plans.py) | Replaces prescriptions while retaining old ownership and history. | Aggregate/item versions, current scope and acknowledgement/credit finality checks. | Retire removed items; do not move old results or media onto new identities. |
| [previous / copy_previous](../../backend/app/api/session_plans.py) | Previews the latest readable nonempty plan on an earlier day; confirmed copy creates new target items. | Both reviewed plans and latest-source selection must still match; Open/same-day sources do not qualify. | Changed source or target conflicts; copying does not transfer videos or measured outcomes. |
| [inspect / preserve / save](../../backend/app/api/session_outcomes.py) | Saves measured results and immutable correction history. | Current session/client/purchase scope and reviewed values. | Empty saved outcomes remain empty; result edits do not debit credits or alter signatures. |
| [review / save / reconcile](../../backend/app/api/session_summaries.py) | Persists reviewed client-facing text separately from outcomes. | Nonblank editor input, bounded server text, current authority and stale-version rejection. | Recover original saved text after lost response; no sharing/delivery effect. |
| [inspect / save / notify_renewal](../../backend/app/api/session_acknowledgements.py) | Commits signature/no-show completion, optional final Trainer signature, credit accounting, eligible renewal notice and receipt atomically. | Scheduled Singapore start with no late cutoff, assigned Trainer for final ink, reviewed plan/results/credit balance, bounded actual ink and finality. | No-show-to-signature correction retains both records and one debit. Original receipt recovery does not debit again. |

Evidence: [session-plans.spec.js](../../tests-api/session-plans.spec.js), [previous-plan.spec.js](../../tests-api/previous-plan.spec.js), [session-outcomes.spec.js](../../tests-api/session-outcomes.spec.js), [session-summaries.spec.js](../../tests-api/session-summaries.spec.js), [session-acknowledgements.spec.js](../../tests-api/session-acknowledgements.spec.js).

## 7. Inbox, remuneration and content

Rules: BR-005, BR-022–024, BR-035, BR-044–045 in [Business rules](../business-rules.md).

```mermaid
flowchart TB
Inbox["Scoped messages and read state"] --> Requests["Request/Undo owners"]
Pay["Permitted cycle detail"] --> Review["Owner approval review"]
Review --> Immutable["Immutable approved record"]
Content["Content editor"] --> Version["Versioned save and receipt"]
```

| Function / operation | Behavior and visible result | Guards | Failure and recovery |
| --- | --- | --- | --- |
| [records / save / reconcile](../../backend/app/api/messages.py) | Projects scoped messages and persists the supported private message state. | Recipient/record visibility, command lock and actor-scoped receipt. | Another recipient’s read state is not caller evidence; unknown updates reconcile without inventing delivery. |
| [listing / detail / approve / reconcile](../../backend/app/api/remuneration.py) | Builds permitted cycles and records immutable Owner approval evidence. | Role, reviewed source/rates and approved-cycle rules; Admin has no remuneration access. | Changed source requires review; later edits do not rewrite an approved pay record. |
| [records / save / reconcile](../../backend/app/api/content.py) | Reads and saves permitted content with original retry evidence. | Role, version and content lock checks remain server-side. | Stale or conflicting intent rejects; internal save does not establish public-site publication. |

Evidence: [remuneration.spec.js](../../tests-api/remuneration.spec.js), [request-resolution.spec.js](../../tests-api/request-resolution.spec.js), [records.spec.js](../../tests-api/records.spec.js).

## 8. Assessments, reports and private media

Rules: BR-004, BR-027–029, BR-046–050, BR-055–057 in [Business rules](../business-rules.md).

```mermaid
flowchart TB
Assessment["Per-person reviewed answers"] --> Revision["Immutable assessment revision"]
Report["Explicit device export/share"] --> Audit["Audit only; no delivery claim"]
Intent["Private upload intent"] --> Bytes["Storage verification"]
Bytes --> Attach["Recheck authority and attach"]
Attach --> Read["Authorized unexpired read"]
Attach --> Cleanup["Leased expiry/deletion cleanup"]
```

| Function / operation | Behavior and visible result | Guards | Failure and recovery |
| --- | --- | --- | --- |
| [create / save / reconcile / current_records](../../backend/app/api/assessments.py) | Persists per-person occasions and immutable assessment revisions. | Owner/Admin initial-form access, validated answer schema and expected revision. | No autosave per keystroke or inferred missing answers; correction/void retain prior evidence. |
| [ClientProfilePage / onAssessmentEditChange](../../src/features/clients/ClientProfilePage.jsx) | Coordinates the selected profile editor while optional assessment controls load. | Assessment mount/cleanup releases only the assessment editor; it cannot close a Remarks, health-note, general-information or schedule draft. | Delayed assessment reads preserve the unrelated editor and entered text. Notes recovery still replays the original versioned command. |
| [ClientAssessmentWorkspace](../../src/features/clients/ClientAssessmentWorkspace.jsx) | Binds assessment reads to client identity/version/status/trainer and person identity/version/name/birthday. | Session generation and assessment-relevant revisions still invalidate reads. | Late coaching-note enrichment does not replace the open form, lose answers or trigger another assessment read. |
| [General health notes module](../../backend/app/api/client_notes.py) | Owns assigned coaching-note reads/writes separately from clinical forms. | Operations or the assigned Trainer of a started active purchase with remaining credits, including after its end date; reviewed version and server coaching scope. Future/inactive/exhausted purchases and temporary cover grant no coaching scope. | Transient drafts stay memory-only; authority changes clear private drafts. |
| [renderReportPdf / rasterizePage / reportEncoderWorker](../../src/utils/reportPdf.js) | Builds session/progress PDFs from canonical SVG pages; requests software-backed 2D contexts for immediate JPEG readback on the page and worker. | Two-page concurrency bound, sequential fallback, original page order and resource disposal; browser/runner settings unchanged. | Renderer errors remain explicit and prepared-file ownership rejects stale completion. The retained Linux WebKit stall is mitigated, not retrospectively proven fixed; physical-device evidence stays separate. |
| [record / history / reconcile](../../backend/app/api/session_reports.py) | Records truthful export/share/opening audits and scoped history. | Explicit client/purchase membership, actor/action ID and immutable audit scope. | Recover audit only; never repeat a native share/download merely because its audit response was lost. |
| [review / checked_review / recover_proposal](../../backend/app/api/report_sharing.py) | Projects persisted report-visible content and binds optional approval to that exact selection. The Owner can download the reviewed PDF. | Separate progress/session policies, current scoped records, matching content digest and originating-Admin recovery. Downloads stay approval-free. | [Browser commands](../../src/services/apiReportSharing.js) check uncertain requests without resubmitting; [prepared sharing](../../src/hooks/useReportSharing.js) retires files on content/login change. Authorization never invokes native sharing; the user must explicitly tap Share afterward. |
| [ExerciseVideoDialog](../../src/features/sessions/ExerciseVideoDialog.jsx) / [prepareExerciseVideo](../../src/features/sessions/exerciseVideo.js) | Prepares a captioned clip with optional original audio, using canvas MediaRecorder and a Web Audio destination; no microphone capture or speaker connection. | Layout initialization precedes file interaction, preserving immediately selected deferred previews. Default unchecked; frozen candidate option, file/duration limits and abort cleanup. Accepting replacement bytes retires pending saved-preview results; rejected replacements retain the original read. The preview effect owns object-URL revocation. Saved-preview loading/unavailability reserves the same viewport-bounded space as playback so late bytes cannot move removal controls. | Native cancellation or an empty camera return offers another recording or attachment. An encoder exception or ten seconds without playback progress retains the original for review and explicit Save Video. Unsupported conversion retains the original with an explicit warning and null audio/deferred status; it never claims audio removal or preservation was verified. |
| [reserve / preparation / commit / readable](../../backend/app/api/session_media.py) | Reserves private upload intent, verifies attachment completion and authorizes reading. | Current session/item/lifecycle, checked bytes and original ownership/expiry; recheck after storage work. | An upload alone is not an attached recording; recover original intent and keep incomplete/retired assets unavailable. |
| [claim / finish / run_once](../../backend/app/session_media_cleanup.py) | Claims cleanup work and records its storage result using durable lifecycle evidence. | Lease/version ownership, original expiry and retained deletion/Undo rules. | Storage failure must not fabricate deletion; reconcile the leased work rather than expose expired media. |

Evidence: [progress-reports.spec.js](../../tests-api/progress-reports.spec.js), [report-sharing.spec.js](../../tests-api/report-sharing.spec.js), [session-media.spec.js](../../tests-api/session-media.spec.js), [exercise-library.spec.js](../../tests-api/exercise-library.spec.js), [records.spec.js](../../tests-api/records.spec.js).

## 9. Persistence, diagnostics and future observability

Rules: BR-007, BR-009, BR-053–054, BR-058–061 in [Business rules](../business-rules.md).

```mermaid
flowchart TB
Tx["Domain transaction"] --> DB["PostgreSQL records and receipts"]
Schema["Migration readiness"] --> DB
Request["Request context"] --> Logs["Allowlisted structured logs"]
Logs -.-> Future["Planned OTel / Grafana correlation"]
Future -.-> Alerts["Proposed alerts; recipients unassigned"]
```

| Function / operation | Behavior and visible result | Guards | Failure and recovery |
| --- | --- | --- | --- |
| [reviewed / require_transaction](../../backend/app/persistence.py) | Supports versioned changes within explicit transactions. | Current expected versions and transaction ownership. | A failed write must not leave partial domain evidence; migration/restart tests have separate scope. |
| [expected_revisions](../../backend/app/migrations.py) | Resolves expected migration heads for schema readiness. | Checked-in migration chain must match the application schema contract. | Stop on incompatibility; do not rewrite applied migrations or equate downgrade with data recovery. |
| [RequestContextMiddleware / JsonFormatter](../../backend/app/observability.py) | Generates request IDs and allowlisted JSON status/duration/error-type events. | No bodies, credentials, raw URLs or SQL exception details in the event fields. | Generic server errors carry a request ID; failed log delivery is not proof of a successful request. |
| [Managed secrets module](../../backend/app/managed_secrets.py) | Loads configured runtime secrets through the managed boundary. | Scoped configuration and secret handling, separate runtime/migration identities. | Startup loading is not an automated rotation worker; no secret values in diagnostic output. |

Evidence: [test_process_restart.py](../../backend/tests/test_process_restart.py), [Security infrastructure](../security/security-infrastructure.md), [runbook.md](../runbook.md).

## 10. Verification, release and recovery boundaries

Rules: BR-059–064 in [Business rules](../business-rules.md).

```mermaid
flowchart TB
Head["Exact source head"] --> Gates["Frontend / backend / real-API browser"]
Gates --> Main["Eligible source merge and fresh-main CI"]
Main --> Pages["Staff demo publication"]
Main --> Manual["Separate manual image approval"]
Manual --> Image["Bound image candidate"]
Image -.-> Deploy["Separately authorized AWS rollout"]
Deploy -.-> Live["Provider, device and recovery acceptance"]
```

| Function / operation | Behavior and visible result | Guards | Failure and recovery |
| --- | --- | --- | --- |
| [Real-API browser harness](../../scripts/verify-api-browser.mjs) | Runs actual FastAPI/migrations and isolated Docker PostgreSQL browser acceptance; sharded runs execute half of each device against one sustained backend with separate device/worker databases. | Synthetic records and local signed-token provider; production database excluded. | Keep original failed logs and traces; passing simulator tests cannot replace this gate. |
| [Shard aggregate verifier](../../scripts/verify-api-shards.mjs) | Merges complete per-device reports without hiding failures, then requires every discovered case to pass exactly once across shards. | Complete successful shards and expected inventory. | Failed, missing, duplicate or skipped cases must not be hidden by reruns or weaker counts. |
| [Verification workflow](../../.github/workflows/verify.yml) / [group verifier](../../scripts/verify-ci-groups.mjs) / [backend partitions](../../backend/scripts/ci_groups.py) | Runs independent quality, unit, build, browser profiles, backend groups and infrastructure concurrently; aggregates retain required gate names. | Full discovered-case identity, successful dependencies, source-bound backend receipts, single execution and all setup/call/teardown outcomes; shared browser build SHA checked before use. | Diagnose environment/app/fixture failures separately; old-head success does not accept new bytes. |
| [Release preparation workflow](../../.github/workflows/aws-release-prepare.yml) / [source inventory](../../backend/infrastructure/release_readiness.py) / [frontend builder](../../backend/infrastructure/hosting_frontend.py) | Builds API frontend/PWA and inventories migration chain; independently builds production runtime without push. | Clean exact checkout; literal, connected linear revisions and file hashes; no credentials/approval queue; retained failure artifacts. Optional manual probe bindings are passed through an environment variable and checked against the exact checkout/SQL. | Report always holds deployment pending live configuration, populated migration/recovery and current rollout evidence; never rebind historical contracts. |
| [Current release observation](../../backend/infrastructure/release_observation.py) / [workflow](../../.github/workflows/aws-release-observe.yml) | Projects current stack, separate latest/alias-qualified serving Lambda configuration, alias and RDS metadata under a narrowed read-only hosting session. | Main/manual/protected environment, exact account/role/resource; no raw environment/template/URL or provider error output. | Missing permission fails; no SQL, secret retrieval or writes. Observations do not establish backup restore or deployed feature readiness. |
| [Read-only schema inventory](../../backend/infrastructure/read-schema.sql) | Reports actual Alembic/catalog/role metadata through an existing authorized private SQL connection. | Repeatable-read read-only transaction, bounded waits, ROLLBACK; no customer-row selection. | Missing schema/access fails rather than bootstrapping. This script supplies no network access and is not invoked by the metadata-only AWS workflow. |
| [Private probe entry point](../../backend/app/schema_probe.py) / [offline template](../../backend/infrastructure/schema_probe_plan.py) | `observe` executes only the digest-bound catalog; `create_app` loads managed migration credentials after expiry validation; `prepare` emits a HOLD template for a separate private Lambda; `prepare_review` binds the source/packaged SQL and emits review, exact template digest and fixed invocation files. | Fixed invocation body, TLS, database/user identity, read-only session, bounded waits; no public trigger or staff-API registration. | Sanitized failure and no bootstrap; template is unexecuted. Activation requires actual artifact/network/IAM/cost review and separate authority; expiry is not resource cleanup. |
| [Deployment profile](../../backend/infrastructure/deployment_profile.py) / [developer identity](../../backend/infrastructure/targets/developer.json) | Validates exact profile keys/identity syntax, derives resource names/OIDC subject and fingerprints the reviewed target. Probe IAM setup and template planning consume this owner. | Unknown/duplicate/missing keys, unsafe names and mixed target secret bindings fail; no secret values or environment-variable override. Generated client installer checks the client account. | Initial commercial-partition scope; remaining workflow/image/runtime consumers are still developer-specific. A profile is not execution authorization or proof of live service eligibility. |
| [Probe IAM setup](../../backend/infrastructure/schema_probe_setup.py) / [one-time installer](../../backend/infrastructure/schema_probe_setup_operator.py) / [shared runtime policy](../../backend/infrastructure/schema_probe_iam.py) / [read-only follow-up](../../backend/infrastructure/schema_probe_network_check.py) | Generates the dedicated operator and two boundary resources; packages fresh CREATE or separately reviewed in-place UPDATE operations with exact change-set and post-install IAM verification; gathers missing egress/DB-ingress/Lambda/OIDC metadata. | Exact migration secret/account/environment/VPC; an installed-stack update preserves resources and runtime boundary, allowing only the reviewed same-repository/environment name-only to immutable-ID subject transition while preserving other trust fields; runtime CreateRole requires the boundary; PassRole only to Lambda; no secret-value reads or existing-role changes by the operator. | Offline preparation stays HOLD; developer setup was separately operator-verified15 November. Client installation, GitHub configuration and actual connectivity need their own receipts. Earlier probe packages must be regenerated for the named runtime role. |
| [Probe lifecycle](../../backend/infrastructure/schema_probe_execution.py) / [operator](../../backend/infrastructure/schema_probe_operator.py) / [artifact retrieval](../../backend/infrastructure/schema_probe_artifacts.py) / [manual workflow](../../.github/workflows/aws-schema-probe.yml) | Separate create, collect, cleanup and cleanup-check operations for the temporary private observer. | Exact review/source/SQL/template, successful manual-main artifact producers, dedicated account/role, live image scan/configuration, operation-tag ownership and no public triggers; closed by default. | No mutation retries or implicit deletion after uncertain creation. Expired probes remain cleanable; DELETE_COMPLETE and the retained stack ARN establish cleanup separately. Local tests simulate AWS; configuration and live execution remain unverified. |
| [Upgrade primitive](../../backend/app/release_upgrade.py) / [template planner](../../backend/infrastructure/release_plan.py) | Atomic exact-range populated PostgreSQL upgrade; non-destructive candidate/rollback template preparation. | Exact database/user/schema, advisory lock and rollback; observed-template digest, exact artifacts, retained resource/version identities. | No bootstrap/downgrade. The separate private-upgrade executor is source-prepared but not live-accepted; PostgreSQL locks fence in-flight transactions before DDL. Caller must prove runtime grants/backup/compatibility and authorize execution; planner stays HOLD. |
| [Manual image publication workflow](../../.github/workflows/aws-image.yml) | Builds/publishes only an explicitly selected verified main candidate under protected approval. The Dockerfile compiles checksum-pinned adapter source with Cargo.lock, shared with credential-free preparation; publication needs private ECR access only. | Source/run/artifact identity, existing complete exact-source main CI/CodeQL authenticated by release_verification.py before approval and again before credentials, and AWS environment protection. | Shared image_build_identity.py accepts config-bearing or exact described manifest-only Buildx results; preparation exercises the same guard, and publication must match the supplied config/full-manifest identities before acceptance. Image publication is separate from Lambda rollout; preserve upload-attempt evidence even when post-push verification fails. |
| [Staff demo workflow](../../.github/workflows/pages.yml) | Verifies main, builds its site and publishes GitHub Pages. | Verification dependencies and workflow event conditions. | Pages success does not establish Cognito, Lambda, real customer or physical-device acceptance. |

Evidence: [verify-test-results.mjs](../../scripts/verify-test-results.mjs), [development.md](../development.md), [runbook.md](../runbook.md).

OpenTelemetry/Grafana correlation, mutation testing, latency campaigns and tested backup restoration remain planned in [Progress](../../PROGRESS.md#m10-work-packages--planned). Structured request duration logs are not a measured latency budget or an active Grafana stack. Alert thresholds/recovery targets remain proposals; primary/backup responders and destinations remain unassigned.

## 11. Screenshot and evidence index

No screenshots or new live acceptance were captured for this documentation change. This is a capture checklist, not a passed test receipt. Use designated synthetic records and record revision, environment, role, device and scenario; never capture credentials, verification codes or real health/customer data. Codex may run isolated browser checks under Fitfinity's engineering rules; real provider and developer AWS actions retain their separate boundaries.

| Evidence ID | View and states to capture | Responsible owners | Existing test / worksheet |
| --- | --- | --- | --- |
| TB-UI-01 | Sign-in, expired session, email verification and rejected authority | Auth service, PortalDataProvider, API client | [Authentication](../../tests-api/authentication.spec.js), [Trainer worksheet](../uat/trainer.md) |
| TB-UI-02 | Owner/Admin edit conflict; retained draft; explicit fresh review | Profile editors, review lifetime, original-command recovery | [Profile recovery](../../tests-api/profile-recovery.spec.js), [Owner worksheet](../uat/owner.md) |
| TB-UI-03 | Open booking, pending proposal, approved/rejected decision | Booking/change/request owners | [Booking](../../tests-api/session-booking.spec.js), [Admin worksheet](../uat/admin.md) |
| TB-UI-04 | Previous-plan preview, confirmed replacement, changed source conflict | PreviousPlanDialog, session_plans | [Previous plan](../../tests-api/previous-plan.spec.js) |
| TB-UI-05 | Signature/no-show, corrected acknowledgement, unchanged single debit | Session acknowledgement and persistence owners | [Acknowledgement](../../tests-api/session-acknowledgements.spec.js) |
| TB-UI-06 | Unknown save, confirmed Save checks original receipt, recovered result after reload | API command, domain receipts, recovery UI | [Offline recovery](../../tests-api/offline-recovery.spec.js) |
| TB-UI-07 | Assigned notes versus denied initial-form access; report export history | Assessment, notes and report owners | [Records](../../tests-api/records.spec.js), [Reports](../../tests-api/progress-reports.spec.js) |
| TB-UI-08 | Recording upload/attachment, expired or forbidden playback | Session media and cleanup owners | [Media](../../tests-api/session-media.spec.js) |
| TB-UI-09 | Pay-cycle approval and forbidden Admin view | Remuneration owner | [Remuneration](../../tests-api/remuneration.spec.js) |

Include perceived lag and failed/blocked outcomes in actual capture remarks. Passing a source test does not fill a UAT result column automatically.

Dependency checks: `readDependencies` reads canonical manifests, Python locks, workflows and installed lock-matching Playwright metadata; `validateDependencies` rejects inconsistent or unsupported inputs; `renderInventory` preserves prose while deriving version tables/fingerprints; `verifyDependencies` rejects stale documentation or explicitly refreshes it with `--write`. CI uses read-only mode. A failed refresh requires fixing the owning inputs; it must not silently bless manifest-only Python changes or an incompatible runtime.

`src/features/exercises/ExerciseLibraryMedia.jsx` owns library preview decoding feedback: media errors or metadata with missing/nonpositive duration or missing dimensions show the unavailable-video message; selecting another attachment resets preview state. It does not authorize content publication. The existing library browser suite independently verifies active-content inertness, backend rejection and valid-byte persistence.

`src/app/status.js` owns private active-status/name comparators and client chronological ordering; public directory selectors preserve role filtering and return sorted copies. Client order is active first, descending start date when both dates exist, then name; Trainer directories remain active first then name. Mock weekly-frequency choices continue to come from policy, without an unused re-export in mockPackages.

API review/response validators, portal input validation and report-device helpers used only inside their defining module remain private implementation details. Named portal operations and their authorization/recovery contracts are unchanged. Source comment/docstring conventions are owned by [AGENTS](../../AGENTS.md), not this navigation map.

`schema_upgrade_execution.execute` owns create/inspect/invoke/cleanup transitions. It recomputes the review and migration hashes, binds the separate role and exact owned worker, requires fresh catalog/backup/maintenance checks, writes intent and an invocation marker before the call, and refuses replay after uncertainty. `schema_upgrade_operator.Journal` owns durable atomic receipts; archived migration reading supports expired cleanup without executing old code. `schema_upgrade_artifacts.operational` accepts failed prior upgrade receipts for inspection while requiring successful catalog producers. `aws-schema-upgrade.yml` is manual, protected and disabled by default; these source controls are not a live deployment receipt.

`app/runtime_grants.py` owns current-table privilege reconciliation from `app/runtime-grants.json`; `release_upgrade.py` keeps that reconciliation in the migration transaction. Unknown or excessive authority aborts the upgrade. `tests/browser_server.py` uses a separate restricted runtime login after administrative fixture creation, so browser requests exercise this permission contract. `portable_hosting.py` maps explicit feature flags to matching environment variables and target-scoped IAM; `portable_services.py` owns the shared retained-media bucket identity.

`infrastructure/release_maintenance.py` owns reviewed pause/drain/snapshot state and original-operation recovery. It retains a pre-write configuration fingerprint for revision-tolerant follow-up checks; ordinary legacy inspection still rejects a changed revision. Explicit `adopt_pause` requires a new reviewed current baseline, authenticated prior identity, an owned zero-concurrency pause and no old change-set/snapshot before a journaled marker-only handover. It cannot migrate, resume staff traffic, delete snapshots or deploy a runtime; `maintenance_operator.py` and `aws-maintenance.yml` bind its reviewed metadata, artifact origin and protected execution; live acceptance is tracked in Progress rather than inferred from source. `operation_journal.py` owns the atomic receipt shared with the upgrade operator.


`resumption_operator.execute_step` reconstructs the original reviewed templates and binds each resumption receipt to its authenticated paused-rollout producer. `release_health.verify` compares deployed distribution/alias/image/capacity and exact frontend/API responses. `release_finalize.finish` persists removal intent before touching owned maintenance tags, then uses read-only inspection to establish completion after an uncertain response. These paths do not delete snapshots, migrate data or establish provider/device acceptance; Runbook owns their explicit workflow modes.


`release_verification.verify` checks the canonical main workflow, exact source/repository, current attempt and every required shard/aggregate before credential acquisition. It separately requires both jobs of the latest exact-source main CodeQL run; an absent PR-only result check on main is recorded rather than invented. Reusing source CI does not extend operational expiry. `release_boundary_owner.advance` validates the original external stack, retained service-role identity and source-bound maintenance marker before its exact boundary change; routine rollout only verifies that owner's result. Finalization recovery uses the original removal intent and health evidence and cannot be routed through generic resumption recovery to replay removal.


`release_evidence.observed_catalog` is the shared source/profile/SQL-digest boundary for catalog extraction. `read-schema.sql` collects each role's own LOGIN/CONNECT/USAGE facts; `catalog_matches` rejects missing, false or nonboolean runtime access before release resumption. `schema_probe_operator.aws` accepts empty successful CLI output but preserves command/JSON errors; probe and upgrade execution validate the raw JSON returned by the pinned Lambda Web Adapter. The backend catalog tests exercise the actual SQL against isolated PostgreSQL.

Image acceptance: [developer_exception](../../backend/infrastructure/scan_waiver.py) requires exact target, image digest, runtime inputs, finding set and approval lifetime; [validate_scan_acceptance](../../backend/infrastructure/release_image_validation.py) rechecks live evidence and matches the receipt decision or a separately approved canonical hash of the complete unchanged historical receipt. Strict acceptance remains the default. A rejected exception does not trigger renewal or deployment; the operator retains the failed scan and reviews remediation.

Private worker diagnostic owner: [schema_probe_operator.failure_code / aws](../../backend/infrastructure/schema_probe_operator.py) classifies known provider/CLI failures into static labels and retains exit status; timeout remains uncertain. Unknown error tokens and non-service stderr are suppressed. `operator_errors.invocation_failure_evidence` separately preserves redacted Invoke service explanations, timestamps and available request IDs; `retain_failure` carries this evidence through nested receipts. `schema_probe_operator.main` retains this evidence in lifecycle receipts, while `schema_probe_diagnostic.diagnose` remains DryRun-only. Probe and upgrade share this adapter; neither gains automatic retries. Lambda invocation uses explicit CLI arguments with raw JSON payload encoding and a response file; other operations use cli-input-json. Unsupported invocation parameters are rejected before execution, and CLI ParamValidation is a static classification.


`infrastructure/release_milestones.py` groups canonical maintenance and rollout steps into protected backup/deploy/resume milestones. `Milestone.run` retains enriched original receipts plus the current phase; `wait` polls only read-only transitions under a bounded deadline. It never retries a provider mutation, approves an environment or resumes as part of backup/deploy. `release_artifacts.collect` authenticates optional fresh catalog corroboration while preserving original producer/evidence hashes; `release_evidence.confirm_catalog` rejects every content change except observation time. `release_execution` accepts a stable Inactive Lambda only at zero concurrency and separately verifies exact direct IAM-user authority when expressly reviewed for an external boundary.

CI reuse: `ci_scope.baseline` rejects aged, foreign, incomplete and reused-only baselines and compares ancestor Git trees. `ci_scope.aggregate` validates deliberate application skips; fresh infrastructure/quality/backend checks stay mandatory. `release_verification.verify` repeats provenance validation before image/rollout credentials. `schema_upgrade_execution.execute` resolves an omitted stack ARN only after validating prior identity and rejects explicit conflicts. `deployment_config_audit.collect` reads fixed target role/policy owners and records only runtime key names/boolean flags, never secret values.


Backup-source continuation: `backup_transition.source_fingerprint` protects tracked application/migration inputs while excluding documented orchestration owners; `prepare_transition` checks ancestry and binds immutable original maintenance/catalog hashes to the current source. `schema_upgrade_artifacts.maintenance_run` requires explicit JSON selection for an old backup source, authenticates each producer and requires its original baseline catalog. `schema_upgrade_execution.readiness` recomputes transition evidence before provider checks, preserves original snapshot tags/marker, checks unchanged runtime and recorded pause, and journals transition evidence before invocation. Numeric same-source selection is unchanged. For explicit forward-migration handover, `backup_handover.proposal` binds exact source/input/receipt/catalog hashes and AST-parsed Git migration chains; `validate` recomputes them for completed-upgrade consumers. Applied blobs must be an unchanged prefix, original catalog revision must match the original head, and catalog SQL must match. This exception requires the full proposal in the protected invocation input; it does not transfer snapshot ownership or relax live readiness. See [Deployment](../deployment/workflows/index.md#continue-an-already-backed-up-release-after-an-orchestration-change) for local/unpublished delivery status and operational limits.

`upgrade_continuity.evidence` derives the original maintenance marker from an authenticated successful upgrade, validates profile and backup transition and checks ancestor/equal protected inputs for source continuation. `bind_marker` rejects previous-source markers without matching proof. `release_artifacts.collect` accepts explicit `upgrade_source` only for upgrade evidence while other producers retain current-source binding. `rollout_operator`, `release_rollout.binding` and `resumption_operator.execute_step` enforce continuity before provider effects. Regression cases cover changed inputs, non-ancestors, foreign profile, tampered transition and missing proof at operational entry points.

Release access preparation (`release_access.prepare`) binds the WAF attribute-read grant to the owned stack RegionalWebAclArn output, rejecting missing or foreign identity. Both service policy and boundary carry the same exact read scope.


Deployment diagnostic ownership: `operator_checks.OperatorCheckError` identifies source-authored guard messages; `operator_errors` owns allowlisted AWS codes, safe process/JSON errors and retained failures. Rollout, maintenance and schema-upgrade preserve their original receipts through that boundary; probe and image operators reuse the safe diagnostic contract. `release_health` identifies failed public endpoints while suppressing response content. The explicit infrastructure inventory runs `verify-operator-errors.py` alongside lifecycle/recovery tests.


`release_driver.drive` bounds polling and returns waiting/held/complete distinctly; `release_coordinator.tick` records no-upgrade decisions from the authenticated catalog and dispatches only the next unstarted stage. `release_stage_inputs.worker_readiness` polls worker stack state before new collection or deletion verification. Rollout planning reads the installed paused hosting template, preserves its features and hashes the exact candidate. Resume restores the capacity observed for this release and consumes its verified rollout. Existing stage operators still enforce all cloud-write and health guards.


`release_driver.recovery_report` attaches `release_recovery.inspect_target` to held/waiting outcomes without masking the primary failure. The latter follows the original target claim, validates record identity/evidence and uses a bounded complete run inventory plus the existing `release_dispatch.reconcile` contract. Every stage distinguishes missing, running, unsuccessful and successful-but-unauthenticated children. No AWS state or child receipt is declared verified by this diagnostic. The Runbook recovery matrix owns the remaining manual steps and automatic-recovery gaps.


`release_retirement.bindings` compares the probe receipt with its authenticated creation dispatch inputs (operation ID, create mode and reviewed template), not an invented operation field in preparation bindings. `release_retirement.prepare` validates the original first-five-stage boundary and fresh evidence before producing a ten-minute review. `apply` reobserves providers and both pointer versions, preserves original intent/history and commits one retirement through `ReleaseRecord.commit`. `terminal` reconstructs and verifies the prior record before `claim_target` can accept only the reviewed successor; `next_stage`/`tick` hold the retired source. `retirement_observation.observe` checks the archived missing-input contract, complete run inventories across source changes, unchanged runtime/hosting/DB and exact deleted probe ownership. `retirement_operator.main` is the manual CloudShell entry; resource APIs are read-only and S3 history/pointer writes are conditional. The probe CLI's `GetTemplate` allowlist entry matches its existing ownership check and IAM permission. `recovered_retirement.check_evidence` validates the distinct recovered-backup terminal proof, using `maintenance_operator.digest` for dispatch approval and `release_observation.digest` for snapshot receipt identity rather than assuming their serialized bytes match; `recovered_observation.receipt` authenticates retained operation journal chains against successful producer metadata, while `observe` binds source ancestry, live deployment/snapshot identity, exact old-probe deletion and quiescent workflow/worker inventories. The existing operator selects this path only with both snapshot and resume run IDs. Ordinary pending records still block ownership transfer; neither recovery path fabricates completed stages.

### Owner self-service email and UI refinements — local candidate

[OwnerEmailEditor](../../src/features/owner/OwnerEmailEditor.jsx) requests the new address through the same verified-email owner as Trainer changes, bound to the current Owner and existing provider identity. The old address remains active until provider verification is read back; completion revokes existing sessions. No new identity is created. [Owner PostgreSQL tests](../../backend/tests/test_owner_profile.py) cover contact persistence, conflicting versions, role restrictions, email completion and populated-downgrade refusal; [browser persistence](../../tests-api/owner-profile.spec.js) uses a fresh login against isolated PostgreSQL and a fake identity provider. Real Cognito delivery remains unaccepted.

[MessagesPage](../../src/features/messages/MessagesPage.jsx) owns the category dropdown and checked-row bulk read/unread actions. It clears successful selections, stops on a failed row and retains the remaining selection. Approval decisions remain under Approvals. Related records sit beside the footer action. [LoadingIndicator](../../src/components/LoadingIndicator.jsx) provides local resource shimmer, a separate authentication ripple, accessible status and reduced-motion alternatives. Package validity is supplied explicitly in days; existing purchased terms remain snapshots.


### Browser appearance and message controls

`src/app/theme.js` reads, applies and stores only the light/dark preference; blocked storage falls back to dark while current-tab switching still works. `main.jsx` applies it before React mounts. `AppShell.jsx` owns the profile-popup switch and shared standalone/grouped navigation button renderer; `app/constants.js` leaves Dashboard ungrouped for all roles. `styles.css` pairs light/dark surface, text and border colors at their existing owners, retaining original dark values and branded action contrast. `MessagesPage.jsx` owns selection below filters, left checkbox/count, right bulk actions, and separate related-record/action footer groups. Related labels preserve full accessible text while omitting the redundant View prefix.

### Shared authentication and loading presentation

[SignInPage](../../src/features/account/SignInPage.jsx) hides its card during authenticator submission/account handoff, then restores its existing error and retry flow on rejection. [LoadingIndicator](../../src/components/LoadingIndicator.jsx) renders resource-local shimmer; global reader registration and hidden/inert page overlays were removed. [portalReadState](../../src/services/portalReadState.js) owns in-memory resource values/readiness/errors and generation-safe read replacement. [pageResources](../../src/app/portalResources.js) maps route prerequisites; App's PortalResourceContent always mounts its children and provides resource readiness; each page retains its actual controls and shimmers only unavailable content. Readiness remains true during background refreshes, preserving loaded values. Before the initial library read, the mounted exercise form uses empty catalogue values and disables editing until provider categories arrive. The client-notes hook returns null for unmatched scope, so ClientProfileRoute retains the actual directory client rather than passing a boolean into profile/package views. PortalDataProvider accepts progressive snapshots, coordinates foreground requests, ignores API-mode storage events and enforces the server-issued absolute deadline locally. Its refresh promise completes when the current cycle’s route prerequisites settle; unrelated inbox work continues to publish results or retire an expired session. Foreground coalescing tracks the full operation; navigation after a failed read and save refresh start a fresh load instead of joining a read that predates the action. Snapshots retain their requested route so navigation before initial mount still requests destination resources. Network action failures invalidate older read publications before they can clear the connection warning. An active exercise editor stays mounted during pending-command discovery so its original save can finish and navigate. The adapter publishes pending resource names so cached readiness cannot prematurely finish a new refresh. [BrandLogo](../../src/components/BrandLogo.jsx) retains the original artwork and removes its background at rendering time. Auth, AppShell and report-lifetime tests cover retained input, concurrent readers, modal scope and obsolete PDF results. NotificationProvider remains the success/error owner; these presentation changes introduce no provider sends.

Invitation adapter note: `CognitoInvitations.send` validates the stored staff marker, email and FORCE_CHANGE_PASSWORD status before calling AdminCreateUser RESEND with the sign-in email. The returned internal username remains an identity binding, not this API's email-sign-in input. Confirmed accounts are not reset; uncertain delivery receipts remain protected from automatic replay.


### Resumed inline completion recovery

`completion_operator.main` owns the CloudShell prepare/apply interface and constrained AWS provider operations. `completion_observation.receipt` checks the reviewed immutable checkpoint digest and canonical failed/completed inline producer/context, then authenticates every subsequent same-run event through the last receipt, recognizing the exact identity-free initialization record emitted by `Journal.__init__` without accepting it as completion. `observe` checks active workflow/worker inventories, exact deleted worker ownership and installed template/image/frontend/health. `release_health.verify_installed` shares those serving checks with normal artifact-based `verify`; recovery's index digest comes from the authenticated prior health receipt or, when that check failed before recording success, the original preparation manifest whose digest must match the retained rollout evidence. Caller-supplied live bytes are never the expected digest. Image-recovery journals may separate operator and application sources only when the durable image-stage recovery proof binds the exact producer context and original application source. `release_completion.schema_current` validates the entire upgrade branch against the original catalog-bound skip proof; required stages cannot be skipped. `completion_observation.observe` reads only created workers while retaining the global unexpected-worker guard. `release_completion.bindings` binds the original pending resume, rollout and health receipt; `prepare` creates fresh bounded cleanup authority; `apply` persists tag-removal intent before mutation and uses readback on uncertainty; `reconcile` conditionally records explicitly labelled recovery evidence while preserving prior stages and the pending intent; unneeded upgrade cleanup remains `not_required` without a fabricated deletion operation. The provider may remove only two maintenance tags; deployment, database mutations and worker deletion are unavailable. `verify-release-completion.py` is explicitly enumerated in the offline infrastructure gate and exercises CLI, producer/source, provider-observation and uncertain-write rejection paths.

Shared field controls: DateField accepts eight-digit or separated day/month/year entry and keeps ISO values at the form boundary. Pointer-opened date/select menus blur the previous text editor to release its keyboard. FieldPopover clamps placement to the visual viewport, listens for viewport scroll/resize, and scrolls the active option within the menu only after placement or an active-option change; ordinary menu scrolling does not snap back. SelectField supplies the active option identity instead of scrolling ancestors. Owner/Trainer email editors retain accessible field names and verification/recovery while sharing the exercise planner’s header action classes, order and sizing.

Record typography is owned by the shared panel/empty-state rules and the existing session/profile value selectors in styles.css: section headings20px, subheadings17px, body/values and empty states16px, labels/secondary text14px. This covers session overview/outcome/summary/acknowledgement and client/trainer profile tabs, including package counts, history/progress values and availability. Assessment entry uses responsive labelled fields mapped to the immutable paper-field IDs in ClientAssessments; the original PDF remains available separately. Exported chart typography retains its own geometry owner. LoadingIndicator owns one neutral value bar only. Existing page and form owners retain their headings, labels, grids and disabled controls while unknown values shimmer; session-detail selection/retrieval share SessionDetailsLoading, while client notes retain the real profile and disable note editing until reviewed values arrive. API remuneration preserves same-scope values on transient failures and clears them on definitive access denial or a changed session scope.

Shared action geometry is owned by `src/styles.css`: `data-action-size` selects a shared semantic width; all ordinary actions use32px height and13px regular text. Edit retains natural width. Save/Cancel and their saving state reserve80px; other semantic groups use the approved sizing table in Business Rules. `ConfirmDialog.jsx` uses `.modal-action-group` intrinsic equal columns (equal stacked rows on very narrow screens), retaining full accessible names with compact visible copy. Auth submits remain full-width and signing remains equal-half width at32px height. Pencil/navigation/close icons use32px; verification arrows and password-information controls align to44px inputs. Structural menu/calendar/card controls retain their own sizing. Responsive groups wrap without shrinking label text.

`src/components/EmailChangeFields.jsx` owns equal-width current/new inputs, the request-arrow slot and the server-confirmed in-field tick with reduced-motion animation. OwnerEmailEditor and TrainerEmailEditor place Cancel as a sibling in the original profile-email-action grid cell. StaffEmailVerification renders the confirmed mark only from completed server state and immediately retains its existing onCompleted/session-retirement behavior. Trainer profile confirmation also accepts the authoritative current login email matching the requested address; pending/approval/uncertain states do not show success.


### Recording preparation, automatic save and playback

`ExerciseVideoDialog.jsx` retains the original File during preparation. Successfully validated conversion automatically invokes the existing media save once; the popup closes only after the validated save callback. Editing permission, uncertain outcomes, cancellation and an in-flight save guard block late or duplicate submissions. Failed saves retain the prepared clip. Failed conversion offers an explicit original-file save with the unchanged-audio/no-caption warning; it never silently uploads the original. `exerciseVideo.js` owns bounded metadata/encoding work and cleanup. `apiSessionMedia.js` retains authority, digest, intent/upload/commit and original-receipt recovery. The retired opt-in recording trace, export strip and instrumentation have been removed at the user's request.

`ExerciseVideoPreview.jsx` requests saved-clip data before playback and provides an explicit Play control until playback starts. It does not autoplay. Playback rejection/decode failure reaches the shared banner without deleting the source. A blank first frame alone does not establish a persistence failure; actual play and a fresh-login byte read are separate checks.

Local daily-MFA foundation: `auth/daily_totp.py` generates a160-bit secret, builds the separate Daily unlock enrollment URI, and verifies six-digit codes within one30-second interval of timezone-aware server time. `match_step` returns an unused matched step; the future credential transaction must atomically consume it with session unlock. DailyMfa calls this primitive under the existing account/session transaction locks. The three auth/routes.py daily-MFA POST routes require cookie/CSRF and a default-off feature flag. daily_mfa.py owns encrypted enrollment, attempts, consumed steps and session receipts; auth/admin.py clears expired pending references before old-session cleanup. This preparation does not yet enforce a daily protected-resource gate or enable long-lived sessions.


AppShell owns the device-local `fitfinity.sidebar-collapsed` preference. Desktop/iPad collapse hides navigation but preserves mounted page content; the phone drawer remains independent. Storage failure retains the current in-memory choice. The collapsed rail and toggle geometry are owned by the existing sidebar CSS; physical-device acceptance remains pending.


MessagesPage owns a responsive Message / Date & Time / Status list, with independent selection checkboxes, full-row opening and read/unread styling. MessageUndo owns both the dialog action and status-only expiry/Undone display; the list cannot invoke compensation. Existing confirmation, deadline and server-authority rules remain unchanged. Long title/status content wraps rather than forcing a fixed-width scroll region.


[RecordRow](../../src/components/RecordRow.jsx) extends pointer activation to client, trainer and session rows (including assigned clients and client upcoming/history sessions), AdminDirectory, ExerciseLibraryPage, PackagesPage, ContentManagementPage, PackageProgress, RemunerationPage cycle/trainer/session rows, AdminApprovalInbox and AssessmentHistoryDialog. Existing View buttons remain the keyboard owners. Embedded interactive controls, labels and prevented events do not trigger row navigation; each feature retains its existing destination/permission filtering.


### Consolidated package and daily-auth candidate (local)

`directory.snapshot` aggregates credit count and final debit timestamp per purchase in one grouped query; DirectoryPurchase exposes nullable fully_used_at. `apiDirectory` maps it to fullyUsedAt. `clientPackages.isPastPurchase` derives next-Singapore-day display archival; `ClientProfileTabs.PackageTab` partitions cards without duplicate rows and preserves purchase-scoped action workflows. Unknown final-debit times remain visible. `authorized_transaction` no longer runs purchase maintenance and demo `normalizePackageLifecycle` no longer promotes purchases or copies trainer/settings; authorization.coaching_scope and permissions.canEditClientCoachingNotes retain started, unspent purchase authority across expiry. `renewal_policy` and renewals no longer dismiss unused credits by end date.

`daily_mfa`, AuthService and the authoritative transaction dependency own daily authorization; PortalDataProvider owns server-relative browser lock timing, and DailyMfaScreen owns enrollment/copy/unlock/retry presentation. The refreshed server state takes precedence over an old idempotent receipt. Portable hosting accepts explicit paired authentication settings, with daily enforcement mandatory for long lifetimes. Actual provider/runtime activation remains separate.

Explicit package reassignment resolves all retained purchase locations/stages and checks active status plus existing scheduling/authority guards. Legacy `archived` storage does not block reassignment of an active purchase. Renewal dismissal locks/checks the reminder’s purchase assignment; demo session completion routes renewal generation to the debited purchase instead of the legacy profile default.

Directory package assignments: `src/services/apiDirectory.js` validates Trainer-scoped clients against a started, active, unspent assigned purchase using the response business date; a different legacy client trainer is not a response error. Other staff profiles and foreign/ineligible clients remain rejected. `clientPackageTrainers` in `src/app/clientPackages.js` supplies distinct usable-purchase assignments to the Clients list search/filter/display and General Information, including active legacy archived purchases and purchase-supplied names when another Trainer profile is deliberately omitted.

`directory.snapshot` uses purchase assignment for basic directory visibility and a separate bounded coaching-scope query to redact private remarks. `apiDirectory.directorySnapshot` validates the assigned purchase independently of lifecycle. `permissions.canReadClientCoachingNotes` gates the profile notes fetch; `canEditClientCoachingNotes` additionally excludes inactive clients. The backend retains authoritative note and mutation checks.

`renewals.renewalPurchaseId` resolves the API purchaseId or simulator renewal.clientPackageId before status and trainer-dismissal checks. Authority follows that purchase’s current trainer, never the legacy client trainer. Backend dismissal remains authoritative.


`inline_recovery.bindings` rejects non-upload phases, foreign identity and any hosting change-set intent. `begin` uses the existing conditional release store to retain original pending/stages and claim a single recovery run. `renew_rollout` retains the original review while recording fresh approval for unchanged operation/template identity. `inline_recovery_artifacts.producer`, `frontend` and `upload_receipt` authenticate finished workflow/unchanged application, bounded archive bytes and the full durable journal chain. `Recovery.owned` checks the target claim and recovery run before each stage; `paused`, `replace_probe` and `collect` enforce original pause ownership, creation/scan preflight-before-delete, owned deletion-before-create and unchanged fresh catalog. `Recovery.rollout` uses `release_frontend.transfer` with receipt-bound recovery, then existing guarded change-set execution. `virtual_record` selects the explicitly replaced observer for subsequent checks/cleanup without overwriting historical completed stages. Old backup/migration stages are not executed. A recovery interruption holds with retained intent; no automatic second recovery is supported. Explicit `continuation_run` authenticates finished ancestor runs through `continuation_sources` and the complete predecessor probe chain through `receipt_chain`. `continue_observer`/`held_observer` accept only matching held collect intent, hash-bound read-only replacement preflight or jointly verified deletion without create intent, archive the full proof, and conditionally claim a new run without changing completed stages or the original pending rollout. It uses original immutable application artifacts despite later dependency/test changes; current-code and original application verification stay separate. `observer_target` resolves the exact predecessor; `replace_probe` persists its review/operation/stack/deletion state before read-only preflight, then checks capacity/network/secret/image scan before deleting. It rechecks an already-deleted target by exact ARN without another delete and retains normal create-time validation. The lifecycle regression verifies absent-upload recovery after expiry through maintenance finalization, and fails when the old unresolved-upload guard is restored.


Standalone feature recovery components use [SaveRecoveryPanel](../../src/components/SaveRecoveryPanel.jsx), which owns the shared panel and FailureFeedback banner, with a Save action bound to the original retained command handler. Recovery does not create a new request identity or automatically write during navigation. The sixteen existing handlers retain their locks, reviewed values, service calls and rejection behavior; only their presentation changed in the December UI review candidate.


Auth submit width and the equal two-column session-signing row are explicit style families, not the generic form-footer width. ChangePasswordPage owns the in-field password-information control and retains policy-derived rules in the shared notification banner. The actual email editors retain their pencil controls; a demo profile without email-auth capabilities must not stand in for that flow in visual acceptance.

Strict visual regression is owned by `tests/visual`, `playwright.visual.config.js`, `scripts/verify-visual.mjs` and `.github/workflows/ui-visual.yml`. Page fixtures exercise the real demo shell and routes; isolated control fixtures import the actual production components and reference the canonical stylesheet. `verify-visual.test.mjs` proves rejection of incomplete, foreign, duplicate, skipped, retried and pixel-failed receipts. `verifyVisualConfig` also rejects widening the approved0.01 colour threshold, allowing changed pixels, masks/style overrides, retries or baseline updates. The normal unit/browser/API verifiers remain independent and unchanged in case counts. Reference PNGs are review artifacts: generated baselines must be compared with agreed presentation before design acceptance. See Development for the update/verification boundary.

### Navigation recovery scope — 3 December 2026 correction

`useAppNavigation.navigate` marks same-route selections with `reselect`; `PortalDataProvider` skips the global read for a healthy same-route selection. Read-failure/offline recovery still permits a refresh. `FailureFeedback` invokes its read recovery only for navigation to the route on which it mounted, avoiding stale outgoing-page reads. `App.directory.test.jsx` and `FailureFeedback.test.jsx` independently reject the old behaviour; `tests/m6-authentication.spec.js` covers retaining a healthy directory search without new reads. This does not change authentication expiry or establish deployed login acceptance.

`email_deployment.configured`, `rollout_arguments` and `verify_review` now validate and freeze optional paired authentication settings as well as email. Authentication-only intent preserves existing email and permissions; absent intent preserves installed lifetime. Cognito is a separate in-place configuration step, not changed by this module. `verify-email.py` covers paired activation, unsafe input rejection, frozen-intent drift and exact rollback.

The notification region defaults to full viewport width without a portal shell. With the shell it follows the expanded sidebar or shared collapsed-rail width; phone layouts use the viewport. Geometry assertions cover standalone banners and actual sidebar collapse/expansion.

SavingLabel owns the12px decorative rotating circle beside Saving; reduced-motion settings stop rotation. Video uncertainty and failure are reported once through FailureFeedback, including removal failures. Metadata/preparation each keep one status owner. Closed phone navigation is inert until opened; the desktop collapsed rail remains operable. Pagination uses equal73px compact buttons around its page label on phone, iPad and desktop.

### Retained image-scan recovery

`inline_recovery_artifacts.retained_archive` authenticates the coordinator archive; `image_candidate` selects only an image-only held result. `image_recovery_source.prepare` isolates the exact original Git source and verifies its backend manifest and locked dependencies. `image_recovery.accept` uses the read-only `ExistingImage` adapter for ownership, manifest and current scan checks under the current policy. `recover` conditionally completes the original pending image operation, retaining original failure and acceptance together; `continuation` restricts later normal stages to the same recovery context. `release_inline.main` selects this route before the existing upload route. `verify-image-recovery.py` covers entry-point selection, acceptance, original-history preservation, no rebuild, wrong/stale evidence, duplicate/concurrent writes and lost acknowledgements. [Operational limits](../deployment/workflows/index.md#explicit-recovery-of-an-image-scan-hold).


`DeviceOrientationLock.jsx` requests portrait on installed touch phones and landscape on installed iPads (including MacIntel desktop UA with touch). It retries on orientation changes and visible return; unsupported/rejected native APIs produce no modal, inert layer or route remount. The manifest permits either orientation because device targets differ. Native iPad web locking remains unsupported; this is a best-effort request, not proof of OS enforcement.


### Resume/cleanup workflow continuation and visual scope

`release_health.public_health` owns the shared60-second public GET deadline and typed transient retry policy. `read_url` retains fixed-host, bounded-response and no-redirect restrictions. Successful attempt evidence joins the health receipt; exhausted attempts join the held coordinator result. `release_inline.main` selects `release_tail_recovery.TailRecovery` for a retained post-rollout release. `begin` authenticates the saved journal/frontend and persists the new approved context; `run` preserves completed stages, resumes only pending verification/finalization, and reconciles cleanup from exact worker state. `Stages.recover_resume` calls the existing resumption/finalization owners without create/execute actions. `release_finalize.approval_deadline` binds renewed authority to the exact fresh protected manual run and original review digest; old receipt identities are not rewritten. `verify-release-tail-recovery.py`, release-health and release-execution suites cover the entry point, expiry, restart, negative identity and duplicate-effect paths.

`visual_scope.py` reuses `ci_scope.application_input` for conservative path classification and always verifies its own policy changes. `ui-visual.yml` performs the lightweight scope job before renderer setup; failures and unknown/application inputs retain screenshot execution. `verify-visual-scope.py` checks control-plane exclusion, policy/application inclusion, deleted/renamed paths and CLI output. Application-CI reuse remains independently owned by `ci_scope.py`; changing the visual workflow still requires full application verification under that policy.

### Explicit installed-app update

`AppUpdatePrompt` registers and checks the service worker on startup and foreground return without reloading. A first installation is not an update: an offer requires a controlled active worker distinct from the waiting worker. Account’s Check for updates action can retry or re-open an offer dismissed with Later. Update now is unavailable while EditGuard owns unsaved work or a recording. `public/sw.js` accepts activation only from the sole window within its scope; another open window blocks activation. Only the accepting window reloads once after controllerchange. Registration failure and a bounded activation timeout retain the current app and expose retry. Service-worker and prompt unit tests cover activation rejection, protected work and unsolicited controller changes. Physical installed-app acceptance remains a separate worksheet check.

### Private bounded portal read cache — local candidate

`apiPortalAdapter.js` coordinates verified identity, parallel own-profile/email warming, bounded context, the ordered speculative warm queue and snapshot publication fences. `portalReadState.js` owns login/authority-bound entry identity, TTL, retained-page/detail limits, active-view leases and late-response rejection; `portalResourcePolicy.js` owns freshness and retention values. `portalReadScheduler.js` reserves foreground capacity and parks speculative work while hidden, offline or locked. `portalMutationReads.js` classifies reviewed mutation dependencies and read-only POST previews, including report sharing/email review; unknown writes retain conservative invalidation. `apiCommand.js` keeps original uncertain commands and separates validated new saves from historical receipt recovery.

`portalReadState.invalidate` emits an explicit invalidation event so mounted resource pages fetch the committed state. Failed reads retain their failure metadata while a retry is pending and clear it only after validated success. A fresh verified recovery invalidates failed entries and Client parents implicated by notes/assessment version failures; the notes observer preserves active reviewed drafts. `useResourcePage.js` defers mutation-triggered profile refresh while an edit owns its reviewed command, then fetches the invalidated values when the review closes; permission denials, withholding and explicit identity revalidation remain immediate. It binds filter/page state and subscriptions to account/role/generation; fresh retained data can appear immediately for every role. A stale Trainer membership is withheld during a new scope check, while mounted authorized values survive permitted quiet refresh failures. `usePackageChoices.js` owns independent bounded package options and exact selected-record hydration. `ExerciseNamePicker.jsx` consumes the shared active catalogue cache. API-specific read owners (`apiPortalDirectory`, `apiPortalViews`, `apiPortalClientReads`, `apiPortalCatalogue`, `apiPortalPay`, `apiPortalInbox`, `apiPortalAdmins`, `apiPortalApprovals`, `apiPortalContent`) validate each response before caching it. Server counterparts under `backend/app/api/portal_*.py` apply scope before pagination and hydrate only the selected records. Renewal dismissal keeps its control disabled until the direct message context supplies the reviewed Client version; a list-row fallback cannot authorize the command before that response arrives. Session editor cancellation releases the reviewed projection and adopts the latest validated cached detail even when its object identity has not changed. Postponement confirmation uses the shared notification owner so a booking-authority remount cannot erase it.

This source state does not establish final browser/physical acceptance. Known mutation families use domain-level invalidation; unknown commands conservatively retire all representations. Complete API-browser evidence and final release readiness are tracked in Progress.


## Standalone image handoff

`standalone_image.retained` authenticates the failed first-attempt manual image producer, its complete source/verify/image jobs, bounded archive checksum and external CI receipt using `release_verification.verify`. `release_inline.main` routes only fresh manual `image_run`, rejects mixed recovery inputs and prepares the original source through `image_recovery_source.prepare`. `Stages.prepare_retained_image` uses the existing read-only `image_recovery.accept` before any new release claim/intent. The image stage records the accepted candidate, untouched original and provenance without calling `create_candidate`. Later stages use the original source and current operators; durable `standalone_image` context permits later recovery to identify the original application. `verify-standalone-image.py` covers provenance, CI/artifact/source rejection, entrypoint routing, before-intent rejection, no rebuild and transition to observation. Legacy standalone acceptance remains separate and is not used by this route.
