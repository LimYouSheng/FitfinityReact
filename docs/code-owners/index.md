# Code owners and feature map

*Documentation review · 2 January 2027, 21:15 SGT*

The [product requirements](../business-rules.md#product-requirements) are implemented in existing authentication, onboarding, date/dropdown, PWA and session-video owners. [Technical behavior](technical-behavior.md) records the recovery and source/final-video boundaries. The new [inline coordinator](../../backend/infrastructure/release_inline.py), [stage adapter](../../backend/infrastructure/release_inline_stages.py) and [credential owner](../../backend/infrastructure/release_credentials.py) sequence existing deployment operations in one protected job. The [Permissions control](../../src/features/trainers/TrainerPermissions.jsx) and [client access rules](../../src/app/permissions.js) use Add and Edit Clients for client creation, and eligible contact edits. Manage Health Forms separately controls form edits and file exchange. Manage Client Packages covers first purchases and reactivation within assignment scope. The [directory](../../backend/app/api/portal_directory_models.py) reports access. [Authorization](../../backend/app/authorization.py) and [client details](../../backend/app/api/client_details.py) enforce it on save and recovery.


“Owner” means the module responsible for a behavior, not a person or GitHub review assignment. Start with the overview and follow numbered sections into smaller diagrams and linked source files. Arrows show responsibility breakdown unless explicitly labelled as request/data flow; this is not an exhaustive import graph or execution sequence.

This document owns code navigation. [Database schema](../architecture/database-schema.md) owns the table/key/relationship inventory. [System topology](../architecture/diagram.md) owns infrastructure/test topology, [Architecture](../architecture/adr.md) records stack rationale and runtime relationships, and [Business rules](../business-rules.md) owns requirements, [API contracts](../api-contract/index.md) owns the service inventory and schemas, and [Journey](../journey.md) owns full history. [Progress](../../PROGRESS.md) owns acceptance and planned work; [Versions](../versions.md) owns dependency versions. Update this map when responsibilities move. Source ownership does not establish deployed/provider/device acceptance.

See [Technical behavior](technical-behavior.md) for named functions, visible behavior, guards, failures, recovery and evidence. Retained image-scan recovery is owned by `image_recovery.py`, `image_recovery_source.py` and the shared authenticated archive reader in `inline_recovery_artifacts.py`; see its [function map](technical-behavior.md#retained-image-scan-recovery). Explicit standalone scan holds use `standalone_image.py` and the existing coordinator/stage owners; see [standalone handoff](technical-behavior.md#standalone-image-handoff).

## 1. Overview

Use the [interaction guide](../ui-ux/index.md) to locate every task affected by a shared control. The [confirmation map](confirmation-coverage.md) connects each decision with its callers. The [coverage test](../../src/components/confirmationCoverage.test.js) checks screen counts, Oracle coverage and the source paths that need to stay aligned. A matching count alone cannot establish that an interaction works.

```mermaid
flowchart TB
App["Fitfinity staff portal"]
  App --> UI["2 · Staff experience and navigation<br/>src/App.jsx + src/features"]
  App --> Client["3 · Browser services and recovery<br/>src/services + src/app"]
  App --> Server["4 · HTTP entry and authentication<br/>backend/app/main.py + auth + api"]
  Server --> People["5 · Clients, Trainers and packages"]
  Server --> Sessions["6 · Sessions, plans and completion"]
  Server --> Ops["7 · Messages, requests and remuneration"]
  Server --> Media["8 · Assessments, reports and media"]
  Server --> Data["9 · Persistence and diagnostics"]
  App --> Delivery["10 · Verification and delivery<br/>scripts + workflows + infrastructure"]
```

Navigation: [UI](#2-staff-experience-and-navigation) · [Services](#3-browser-contracts-and-recovery) · [Server/auth](#4-server-entry-and-identity) · [People/packages](#5-clients-trainers-and-packages) · [Sessions](#6-session-workflows) · [Operations](#7-messages-requests-and-remuneration) · [Records/media](#8-assessments-reports-and-media) · [Storage](#9-persistence-and-diagnostics) · [Delivery](#10-verification-and-delivery) · [Rule index](#11-business-rule-to-owner-index).

## 2. Staff experience and navigation

The [profile route](../../src/app/permissions.js) maps existing account bookmarks to the same screen as the profile menu. [Automatic update checks](../../src/app/appUpdates.js) run on startup, return and reconnection. [The update gate](../../src/components/AppUpdateGate.jsx) coordinates safe activation.

[Field validation](../../src/utils/validation.js) and [contact rules](../../src/app/contact.js) handle shared browser checks. The [API text checks](../../backend/app/api/validation.py) and domain request models validate direct submissions. See [BR-037](../business-rules.md#br-037) for the required fields.

```mermaid
flowchart TB
Entry["src/main.jsx · React mount"]
  Entry --> App["App.jsx · page composition and shared recovery surfaces"]
  App --> Shell["components/AppShell.jsx<br/>Shared staff shell"]
  App --> Nav["hooks/useAppNavigation.js<br/>Selected page and record navigation"]
  App --> State["components/PortalDataProvider.jsx<br/>Snapshot, session and creation state"]
  App --> Routes["2.1 · Feature route owners"]
  App --> Guard["ActionConfirmationProvider + EditGuardProvider<br/>Reviewed actions and unsaved navigation"]
  App --> Account["features/account<br/>Sign-in, password and account screens"]
```

Source owners: [mount](../../src/main.jsx), [composition](../../src/App.jsx), [shell](../../src/components/AppShell.jsx), [list panel](../../src/components/RecordPanel.jsx), [list heading and totals](../../src/components/ListHeading.jsx), [record-row activation](../../src/components/RecordRow.jsx), [navigation](../../src/hooks/useAppNavigation.js), [portal state](../../src/components/PortalDataProvider.jsx), [confirmation](../../src/components/ActionConfirmationProvider.jsx), [edit guard](../../src/components/EditGuardProvider.jsx).

The provider owns shared snapshots and session lifetime. [Pending MFA metadata](../../src/app/pendingMfa.js) owns per-tab public challenge/deadline restoration; [PWA return timing](../../src/app/pwaReturn.js) owns the thirty-minute background deadline. Neither stores credentials or private drafts. Feature editors own their drafts. Confirmation ownership is distinct from navigation/discard ownership; closing a dialog cannot undo a command already sent. Notifications and shared form/modal primitives live in `src/components`; visual styles live in [styles.css](../../src/styles.css). [Theme preference](../../src/app/theme.js) owns browser-local appearance, applied before mount by main.jsx and switched inside AppShell’s profile popup. Navigation constants leave Dashboard outside collapsible groups.

### 2.1 Feature route expansion

```mermaid
flowchart TB
Routes["Feature route owners under src/features"]
  Routes --> Client["clients/ClientProfileRoute.jsx<br/>Client detail and API/demo composition"]
  Routes --> Trainer["trainers/TrainerProfileRoute.jsx<br/>Trainer detail and API/demo composition"]
  Routes --> Sessions["sessions/SessionsRoute.jsx<br/>List, permitted detail and pending recovery"]
  Sessions --> Detail["sessions/SessionDetailsRoute.jsx<br/>Demo detail orchestration"]
  Sessions --> API["sessions/ApiSessionDetailsRoute.jsx<br/>Fetch, refresh, selection and draft lifetime"]
  API --> View["sessions/SessionDetailsPage.jsx<br/>Detail panels and editor presentation"]
  Routes --> Pay["remuneration/ApiRemunerationRoute.jsx<br/>Server-backed remuneration"]
  Routes --> Other["DashboardPage / MessagesPage / PackagesPage<br/>ExerciseLibraryPage / ApiContentWorkspace"]
```

Source owners: [client route](../../src/features/clients/ClientProfileRoute.jsx), [Trainer route](../../src/features/trainers/TrainerProfileRoute.jsx), [sessions route](../../src/features/sessions/SessionsRoute.jsx), [demo detail](../../src/features/sessions/SessionDetailsRoute.jsx), [API detail lifecycle](../../src/features/sessions/ApiSessionDetailsRoute.jsx), [detail UI](../../src/features/sessions/SessionDetailsPage.jsx), [remuneration route](../../src/features/remuneration/ApiRemunerationRoute.jsx), [content workspace](../../src/features/content/ApiContentWorkspace.jsx).

## 3. Browser contracts and recovery

```mermaid
flowchart TB
Config["defaultPortalServices.js<br/>Configured API or demo selection"]
  Config --> Boundary["portalService.js + portalContracts.js<br/>Named operation facade and input contracts"]
  Boundary --> API["apiPortalAdapter.js<br/>Compose domain commands and snapshot reads"]
  Boundary --> Demo["mockPortalAdapter.js + mockPortalOperations.js<br/>Prototype/demo behavior"]
  API --> Domains["apiClient*, apiTrainer*, apiSession* and other api*.js<br/>DTO validation and feature commands"]
  Domains --> Command["3.1 · apiCommand.js<br/>Matching command recovery lifecycle"]
  API --> HTTP["apiClient.js<br/>HTTP, cookies, CSRF and login generation"]
  Boundary --> Report["reportService.js<br/>Browser print and download boundary"]
```

Source owners: [configuration](../../src/services/defaultPortalServices.js), [facade](../../src/services/portalService.js), [contracts](../../src/services/portalContracts.js), [API composition](../../src/services/apiPortalAdapter.js), [transport](../../src/services/apiClient.js), [shared command](../../src/services/apiCommand.js), [demo adapter](../../src/services/mockPortalAdapter.js), [browser reports](../../src/services/reportService.js), [sharing authorization](../../src/services/apiReportSharing.js), [prepared sharing lifetime](../../src/hooks/useReportSharing.js), [server report authorization](../../backend/app/api/report_sharing.py).

API domain modules retain specialized review/recovery semantics where needed; they do not all use one identical lifecycle. `src/app` owns pure browser rules/projections (permissions, schedules, packages, progress, remuneration and assessments). These support UI and demo behavior; server checks remain authoritative. The service matrix owns operation coverage, not this diagram.

### 3.1 Command and editor recovery expansion

```mermaid
flowchart TB
Edit["Feature editor · draft and reviewed values"]
  Edit --> Review["useReviewLifetime.js + ActionConfirmationProvider<br/>Keep review bound to its caller"]
  Review --> Command["apiCommand.js / specialized api*.js<br/>Original body, key and login generation"]
  Command --> Unknown["Original action remains busy<br/>Check the original receipt"]
  Unknown --> Check["Up to three reads in ten seconds<br/>Confirm or show a short banner"]
  Unknown --> Retry["Same action pressed again<br/>Verify receipt and permission first"]
  Command --> Refresh["Feature route + PortalDataProvider<br/>Refresh after a known commit"]
  Refresh --> Failed["Keep committed status on read failure<br/>Do not turn refresh into a new save"]
```

Source owners: [review lifetime](../../src/hooks/useReviewLifetime.js), [shared command](../../src/services/apiCommand.js), [profile recovery](../../src/services/apiProfileRecovery.js), [background profile receipt checks](../../src/components/ProfileSaveRecovery.jsx), [plan recovery](../../src/features/sessions/ApiSessionDetailsRoute.jsx), [media commands](../../src/services/apiSessionMedia.js), [snapshot owner](../../src/components/PortalDataProvider.jsx).

This is a responsibility map, not a universal state machine. The [architecture lifecycle table](../architecture/adr.md#adr-001) explains retained editor boundaries. Receipt read, retry, refresh and authority retirement are distinct operations.

## 4. Server entry and identity

```mermaid
flowchart TB
Entry["main.py · create_app<br/>Lifespan, middleware, health and router composition"]
  Entry --> Auth["auth/routes.py + auth/service.py<br/>Login, challenges, refresh and logout"]
  Auth --> Provider["auth/cognito.py + auth/jwt.py + auth/security.py<br/>Provider, token verification and session security"]
  Entry --> Staff["api/routes.py<br/>Most staff-domain HTTP registration"]
  Entry --> Extra["Separate staff, email, library, package-action,<br/>session-media and Undo routers"]
  Staff --> Gate["api/dependencies.py + authorization.py<br/>Principal and authorized transaction"]
  Gate --> Domains["Sections 5–8 · domain review / save / receipt logic"]
  Entry --> Health["database.py + migrations.py<br/>Database and expected schema readiness"]
```

Source owners: [app entry](../../backend/app/main.py), [staff routes](../../backend/app/api/routes.py), [transaction boundary](../../backend/app/api/dependencies.py), [authorization](../../backend/app/authorization.py), [auth routes](../../backend/app/auth/routes.py), [auth service](../../backend/app/auth/service.py), [Cognito](../../backend/app/auth/cognito.py), [JWT verification](../../backend/app/auth/jwt.py), [request auth middleware](../../backend/app/auth/middleware.py).

`api/routes.py` still registers many domains; the earlier broad domain-router extraction is not merged and is not shown as implemented. Authenticated API registration is controlled by app configuration. Client capabilities and hidden buttons do not authorize writes.

### 4.1 Staff account expansion

[AdminDirectory](../../src/features/staff/AdminDirectory.jsx) owns Admin-specific filters, suggestions, pagination and row presentation. [AdminManagementPage](../../src/features/staff/AdminManagementPage.jsx) binds loaded records to navigation, refreshes after creation and owns detail editing/lifecycle.

```mermaid
flowchart TB
Account["Staff identity and lifecycle"]
  Account --> UI["features/account + ProfileEmailEditor.jsx<br/>Login, password and verified email UI"]
  Account --> Admin["api/admin_management.py + features/staff/AdminManagementPage.jsx<br/>Owner-managed fixed-role Admin lifecycle and policy"]
  Admin --> Review["api/admin_supervision.py + admin_requests.py<br/>Direct permission checks and historical decisions"]
  Review --> Inbox["features/messages/AdminApprovalInbox.jsx<br/>Historical decision recovery"]
  Account --> Invite["api/staff.py + staff_provisioning.py<br/>Staff account provisioning"]
  Invite --> Cognito["auth/invitations.py<br/>Cognito invitation boundary"]
  Account --> Email["api/email_changes.py<br/>New-address verification and reconciliation"]
  Account --> Session["auth/service.py + models/authentication.py<br/>Session and challenge evidence"]
  Account --> Recovery["runbook.md operator-assisted recovery procedure<br/>Identity checks, audited per-user action and re-enrollment"]
```

Source owners: [staff API](../../backend/app/api/staff.py), [provisioning](../../backend/app/api/staff_provisioning.py), [invitation adapter](../../backend/app/auth/invitations.py), [verified email](../../backend/app/api/email_changes.py), [authentication records](../../backend/app/models/authentication.py).

See [Admin management](../../backend/app/api/admin_management.py), [permission enforcement](../../backend/app/api/admin_supervision.py), [decision routes](../../backend/app/api/admin_requests.py) and the [review inbox](../../src/features/messages/AdminApprovalInbox.jsx). Use [BR-003](../business-rules.md#br-003) for current access. A denied operation creates no request. Decision endpoints remain for earlier records.

The [operator recovery procedure](../runbook.md#52-operator-assisted-lost-authenticator-recovery) covers the Owner and uncertain outcomes. [Staff recovery](../../backend/app/auth/recovery.py) checks the caller and target. The Owner can reset active Admins and Trainers. An Admin with **Reset Trainer Authenticators** can reset active Trainers only.

## 5. Clients, Trainers and packages

```mermaid
flowchart TB
People["People and package feature ownership"]
  People --> Clients["features/clients + services/apiClient*.js<br/>Profiles, onboarding, assignments and lifecycle"]
  Clients --> Server["api/client_creation.py, client_details.py, client_notes.py<br/>api/client_assignment* and client_deactivation.py"]
  People --> Trainers["features/trainers + services/apiTrainer*.js<br/>Profiles, availability, permissions and lifecycle"]
  Trainers --> TrainerServer["api/trainer_creation.py, trainer_details.py,<br/>trainer_availability.py, trainer_approvals.py, trainer_rates.py"]
  People --> Packages["5.1 · Purchase and package lifecycle"]
  People --> Data["models/people.py + staff.py + training.py<br/>People, staff and purchased/session records"]
```

Source owners: [client profile](../../src/features/clients/ClientProfilePage.jsx), [onboarding](../../src/features/clients/ClientOnboardingForm.jsx), [client reassignment](../../src/features/clients/ApiClientAssignmentButton.jsx), [Trainer profile](../../src/features/trainers/TrainerProfilePage.jsx), [availability editor](../../src/features/trainers/TrainerAvailabilityEditor.jsx), [Trainer deactivation](../../src/features/trainers/TrainerDeactivationDialog.jsx), [package definitions](../../src/features/setup/PackagesPage.jsx).

Source owners: [client create](../../backend/app/api/client_creation.py), [client edit](../../backend/app/api/client_details.py), [assignment review](../../backend/app/api/client_assignment.py), [assignment save](../../backend/app/api/client_assignment_save.py), [locked updates](../../backend/app/api/locked_updates.py), [Trainer creation](../../backend/app/api/trainer_creation.py), [Trainer availability](../../backend/app/api/trainer_availability.py), [Trainer deactivation review](../../backend/app/api/trainer_deactivation.py), [Trainer deactivation save](../../backend/app/api/trainer_deactivation_save.py), [Trainer reactivation](../../backend/app/api/trainer_reactivation.py).

### 5.1 Purchase and package lifecycle expansion

[Client activity](../../src/app/clientActivity.js) owns participation, membership and last attendance presentation. [Purchase eligibility](../../backend/app/api/renewal_policy.py) supplies directory filters, ordering and session labels. [Directory reads](../../backend/app/api/directory.py) select the last visible signed visit. See [BR-039](../business-rules.md#br-039) and [BR-057](../business-rules.md#br-057).

```mermaid
flowchart TB
Purchase["Client purchase and package lifecycle"]
  Purchase --> Definition["api/packages.py<br/>Package definition save/read"]
  Purchase --> Create["purchase_creation.py<br/>Purchased terms and package assignment"]
  Purchase --> Renew["client_renewal.py + client_renewal_save.py<br/>Review and apply renewal"]
  Purchase --> Status["client_deactivation.py + client_reactivation*.py<br/>Client lifecycle"]
  Purchase --> Action["package_action_routes.py<br/>Review, save and reconcile package commands"]
  Action --> Apply["package_action_review.py + package_action_save.py<br/>Deactivation / deletion decisions"]
  Action --> Restore["package_reactivation_save.py + package_action_undo.py<br/>Reactivation and eligible restoration"]
  Apply --> Evidence["models/package_actions.py<br/>Retained deletion and action evidence"]
```

Source owners: [definitions](../../backend/app/api/packages.py), [purchase create](../../backend/app/api/purchase_creation.py), [renewal save](../../backend/app/api/client_renewal_save.py), [package routes](../../backend/app/api/package_action_routes.py), [package review](../../backend/app/api/package_action_review.py), [package save](../../backend/app/api/package_action_save.py), [package notices](../../backend/app/api/package_notice.py), [reactivation](../../backend/app/api/package_reactivation_save.py), [package Undo](../../backend/app/api/package_action_undo.py).

## 6. Session workflows

```mermaid
flowchart TB
Session["Sessions feature"]
  Session --> UI["SessionsPage + SessionDetailsPage<br/>List, calendar context and detail panels"]
  Session --> Read["apiSessionReads.js → api/session_reads.py<br/>Scoped calendar and detail reads"]
  Session --> Schedule["6.1 · Booking and schedule mutations"]
  Session --> Plan["6.2 · Exercise plans and Copy Previous Plan"]
  Session --> Finish["6.3 · Outcomes, summaries, acknowledgement and credits"]
  Session --> Media["8.1 · Protected session recordings"]
  Session --> Attribution["api/session_attribution.py + models/session_attribution.py<br/>Original, assigned and performed Trainer evidence"]
```

Source owners: [session list](../../src/features/sessions/SessionsPage.jsx), [responsive layout](../../src/features/sessions/useSessionLayout.js), [status and booking controls](../../src/features/sessions/SessionOverview.jsx), [session details](../../src/features/sessions/SessionDetailsPage.jsx), [schedule interaction](../../src/features/sessions/useSessionSchedule.js), [change dialogs](../../src/features/sessions/SessionChangeDialogs.jsx).

Source owners: [session reads](../../backend/app/api/session_reads.py), [attribution](../../backend/app/api/session_attribution.py).

### 6.1 Booking and schedule expansion

```mermaid
flowchart TB
Schedule["Server schedule ownership under backend/app"]
  Schedule --> Booking["api/session_booking_review.py + session_booking_save.py<br/>Inspect and apply fixed/open session changes"]
  Schedule --> Requests["api/session_changes.py<br/>Time and Trainer change requests"]
  Schedule --> Postpone["api/session_postponement.py<br/>Postponement review and mutation"]
  Schedule --> Weekly["api/client_weekly_schedule.py + client_weekly_schedule_save.py<br/>Weekly schedule edits / proposals"]
  Schedule --> Availability["api/trainer_availability.py<br/>Availability validation and writes"]
  Booking --> Order["session_numbering.py + purchase_schedule.py<br/>Stable identities and schedule construction"]
  Requests --> Decision["7.1 · Request application and resolution"]
```

Source owners: [booking review](../../backend/app/api/session_booking_review.py), [booking save](../../backend/app/api/session_booking_save.py), [change requests](../../backend/app/api/session_changes.py), [postponement](../../backend/app/api/session_postponement.py), [weekly review](../../backend/app/api/client_weekly_schedule.py), [weekly save](../../backend/app/api/client_weekly_schedule_save.py), [numbering](../../backend/app/session_numbering.py), [purchase schedule](../../backend/app/purchase_schedule.py).

[Calendar conflicts](../../backend/app/api/calendar_conflicts.py) checks the ordered proposed times for one client and probes client and Trainer calendars. Restoration excludes inactive rows by occupancy rules. A weekly edit explicitly excludes the original times of moving bookings. [Versioned updates](../../backend/app/api/locked_updates.py) retain the locked originals in the [mutation journal](../../backend/app/api/session_mutation_journal.py) and guard both times with one version check. Only a qualifying deletion can offer [Undo](../business-rules.md#br-023). The former pending-slot helper has no current caller. See the [backend removal evidence](staff-retirement-inventory.md#backend-removal-scheduled-under-s1).

Weekly review/preview/save use `client_weekly_schedule.inspect` to bind authority and schedule controls to the current purchase’s Trainer, not the legacy client Trainer or private coaching-note eligibility. Future purchases can be scheduled; another purchase or historical assignment does not authorize editing this schedule. The same inspection runs under write locks before saving to recheck purchase and Trainer identity.

### 6.2 Exercise plan expansion

```mermaid
flowchart TB
UI["ExercisePlanEditor.jsx · ordered prescription editing"]
  UI --> Copy["PreviousPlanDialog.jsx<br/>Preview and confirm replacement"]
  UI --> Client["apiSessionPlans.js<br/>Review, save, copy and recovery commands"]
  Client --> Server["api/session_plans.py<br/>review / save / previous / copy_previous"]
  Server --> Apply["apply_plan<br/>Current authority, versions and stable detail identities"]
  Apply --> Store["models/training.py + command receipts<br/>Typed plan rows and retained results/media references"]
```

Source owners: [plan UI](../../src/features/sessions/ExercisePlanEditor.jsx), [first edit and pending plan tests](../../src/features/sessions/SessionPlanRecovery.test.jsx), [previous-plan confirmation](../../src/features/sessions/PreviousPlanDialog.jsx), [plan commands](../../src/services/apiSessionPlans.js).

Source owners: [plan transaction](../../backend/app/api/session_plans.py), [training models](../../backend/app/models/training.py).

### 6.3 Completion and credit expansion

```mermaid
flowchart TB
Completion["Session completion responsibilities"]
  Completion --> Outcome["api/session_outcomes.py<br/>Results and reviewed corrections"]
  Outcome --> Progress["api/session_progress.py<br/>Persisted progress projection"]
  Completion --> Summary["api/session_summaries.py<br/>Client-facing summary save"]
  Summary --> Handoff["api/session_handoffs.py<br/>Record WhatsApp-open handoff evidence"]
  Completion --> Ack["api/session_acknowledgements.py<br/>Reviewed acknowledgement and credit accounting"]
  Ack --> Journal["models/training.py + evidence.py<br/>Durable session and audit/credit evidence"]
  Completion --> Export["SessionSummaryExport.jsx + sessionExport.jsx<br/>Browser presentation and export"]
```

The comment-only editor lives in `SessionNotes.jsx`; `ApiSessionDetailsRoute.jsx` projects actual reviewed rows while preserving uncertain original commands, and `SessionDetailsPage.jsx` preserves demo recorded rows. Shared square-control glyphs are owned by `src/components/ControlIcon.jsx`.

Source owners: [outcomes](../../backend/app/api/session_outcomes.py), [progress](../../backend/app/api/session_progress.py), [summaries](../../backend/app/api/session_summaries.py), [handoff](../../backend/app/api/session_handoffs.py), [acknowledgement](../../backend/app/api/session_acknowledgements.py).

Source owners: [summary export](../../src/features/sessions/SessionSummaryExport.jsx), [export formatting](../../src/features/sessions/sessionExport.jsx).

A recorded WhatsApp-open action is not proof of provider delivery or customer receipt. Completion and credit rules remain in the linked contract section below.

## 7. Messages, requests and remuneration

```mermaid
flowchart TB
Ops["Staff operations"]
  Ops --> Inbox["MessagesPage.jsx + apiMessages.js<br/>Inbox, recipient read/unread state"]
  Inbox --> Server["api/messages.py + renewal_dismissal.py<br/>Scoped messages and personal renewal dismissal"]
  Ops --> Decisions["7.1 · Request decisions and permitted Undo"]
  Ops --> Pay["ApiRemunerationRoute.jsx + apiRemuneration.js<br/>Cycle/detail reads and approval UI"]
  Pay --> Payroll["api/remuneration.py + remuneration_schemas.py<br/>Server calculation and approval snapshot"]
  Ops --> Content["ApiContentWorkspace.jsx + apiContent.js<br/>Content management"]
  Content --> ContentServer["api/content.py<br/>Versioned content save/read"]
```

Session-review navigation is owned by [relatedMessageLinks](../../src/features/messages/messageLinks.js); session-kind review notices return only an explicitly identified, permitted session. The inbox retains renewal/request/Undo statuses in its Status column; read state uses row styling and Undo actions remain inside message details. [Demo seed](../../src/data/seed.js) provides session IDs; [mockDb](../../src/services/mockDb.js) persists conservative missing-ID repairs before publishing saved demo state.

The [notification map](notifications.md) covers Trainer notices. [Email notices](../../backend/app/email_notices.py) binds a private receipt to the reservation. [Email changes](../../backend/app/api/email_changes.py) handles reservations and Owner self-service. [Trainer verification](../../backend/app/api/trainer_email_verification.py) binds each code to its target, validates the acting session and commits only after provider readback.

Source owners: [inbox](../../src/features/messages/MessagesPage.jsx), [recipient wording](../../src/features/messages/messageCopy.js), [request review](../../src/features/messages/RequestReview.jsx), [Undo UI](../../src/features/messages/MessageUndo.jsx), [remuneration commands](../../src/services/apiRemuneration.js), [content workspace](../../src/features/content/ApiContentWorkspace.jsx).

Source owners: [message state](../../backend/app/api/messages.py), [renewal dismissal](../../backend/app/api/renewal_dismissal.py), [remuneration](../../backend/app/api/remuneration.py), [content](../../backend/app/api/content.py).

### 7.1 Decisions and Undo expansion

```mermaid
flowchart TB
Decision["Request / Undo ownership under backend/app/api"]
  Decision --> Resolve["request_resolution.py<br/>Review decision and serialize resolution"]
  Resolve --> Apply["request_application.py<br/>Apply approved domain change"]
  Decision --> Cancel["request_cancellation.py<br/>Original requester cancellation"]
  Deletion --> Undo["package_action_routes.py<br/>Review / save / reconcile Undo"]
  Undo --> Check["package_action_undo.py<br/>Eligibility and unchanged dependency review"]
  Undo --> Save["package_action_undo.py<br/>Compensating transaction"]
  Save --> History["session_mutation_journal.py + models/session_mutations.py<br/>Typed snapshots and durable mutation evidence"]
  Decision --> Package["package_action_undo.py<br/>Package-specific restoration rules"]
```

Source owners: [resolve](../../backend/app/api/request_resolution.py), [apply](../../backend/app/api/request_application.py), [cancel](../../backend/app/api/request_cancellation.py), [Undo routes](../../backend/app/api/package_action_routes.py), [Undo review](../../backend/app/api/package_action_undo.py), [Undo save](../../backend/app/api/package_action_undo.py), [Admin Undo approval](../../backend/app/api/session_undo_approval.py), [mutation journal](../../backend/app/api/session_mutation_journal.py).

## 8. Assessments, reports and media

```mermaid
flowchart TB
Records["Client records and exercise library"]
  Records --> Assess["ClientAssessmentWorkspace + AssessmentRecordDialog + AssessmentPdfExchange<br/>Save draft, complete, correct and exchange PDFs"]
  Assess --> API["apiAssessments.js + apiAssessmentRecords.js<br/>Assessment contracts and transport"]
  API --> Server["api/assessments.py<br/>Assessment route operations"]
  Server --> Rules["assessment_validation.py + assessment_persistence.py<br/>Answer validation and durable revisions"]
  Records --> Notes["useClientNotes.js → apiClientNotes.js → api/client_notes.py<br/>General health notes, separate authority from initial forms"]
  Records --> Reports["apiProgressReports.js → api/session_reports.py<br/>Report-action history"]
  Records --> Share["apiReportSharing.js → api/report_sharing.py<br/>Report review and current sharing permissions"]
  Share --> Device["useReportSharing.js → reportService.js<br/>Explicit device Share after authorization"]
  Records --> Render["progressReportPdf.jsx + utils/reportPdf.js<br/>Browser document generation"]
  Records --> Media["8.1 · Protected library and session media"]
```

Source owners: [assessment workspace](../../src/features/clients/ClientAssessmentWorkspace.jsx), [per-person commands](../../src/services/assessmentPersonCommands.js), [assessment form definitions](../../src/app/assessmentForms.js), [assessment PDF exchange](../../src/features/clients/AssessmentPdfExchange.jsx), [general notes](../../src/features/clients/useClientNotes.js), [progress PDF](../../src/features/clients/progressReportPdf.jsx), [session summary](../../src/features/sessions/sessionExport.jsx), [shared PDF layout](../../src/utils/reportPage.jsx), [report history commands](../../src/services/apiProgressReports.js).

Source owners: [assessment operations](../../backend/app/api/assessments.py), [answer validation](../../backend/app/assessment_validation.py), [revision persistence](../../backend/app/assessment_persistence.py), [notes authorization](../../backend/app/api/client_notes.py), [report actions](../../backend/app/api/session_reports.py).

### 8.1 Media expansion

```mermaid
flowchart TB
Media["Protected original media ownership"]
  Media --> LibraryUI["ExerciseLibraryPage + ExerciseLibraryMedia<br/>Library metadata and media UI"]
  Media --> VideoUI["ExerciseVideoDialog.jsx + apiSessionMedia.js<br/>Session recording interaction"]
  LibraryUI --> Library["api/library_routes.py + exercise_library.py<br/>Reserve, verify and publish library media"]
  VideoUI --> Recording["api/session_media_routes.py + session_media.py<br/>Reserve, commit and authorize session media"]
  Library --> Storage["media_storage.py<br/>Configured object-storage adapter"]
  Recording --> Storage
  Media --> Cleanup["library_cleanup.py + session_media_cleanup.py<br/>Durable cleanup processing"]
  Media --> Evidence["models/media.py + session_media.py<br/>Private media intents, attachments and retention evidence"]
```

Source owners: [library UI](../../src/features/exercises/ExerciseLibraryPage.jsx), [library transport](../../src/services/apiLibraryMedia.js), [video dialog](../../src/features/sessions/ExerciseVideoDialog.jsx), [explicit playback control](../../src/features/sessions/ExerciseVideoPreview.jsx), [recording transport](../../src/services/apiSessionMedia.js).

Source owners: [library routes](../../backend/app/api/library_routes.py), [library operations](../../backend/app/api/exercise_library.py), [publication approval](../../backend/app/api/library_approval.py), [recording routes](../../backend/app/api/session_media_routes.py), [recording operations](../../backend/app/api/session_media.py), [storage adapter](../../backend/app/media_storage.py), [library cleanup](../../backend/app/library_cleanup.py), [recording cleanup](../../backend/app/session_media_cleanup.py).

Cleanup code ownership does not mean cloud worker scheduling, transcoding or captions are deployed. M7 processing and rollout remain in Progress. Isolated tests use real RustFS object IO; production object storage is the separately configured S3 boundary.

## 9. Persistence and diagnostics

```mermaid
flowchart TB
Data["backend/app · durable data and runtime support"]
  Data --> Connection["database.py + persistence.py<br/>Database access and persistence helpers"]
  Data --> Models["9.1 · models<br/>Typed relational state and evidence"]
  Data --> Schema["backend/migrations + app/migrations.py<br/>Forward schema changes and expected revisions"]
  Data --> Config["config.py + managed_secrets.py<br/>Validated settings and managed-secret loading"]
  Data --> Logs["observability.py<br/>Request IDs, structured logs, duration and error envelopes"]
  Data --> Future["Planned in Progress M10<br/>OpenTelemetry, Grafana, SLOs and operating drills"]
```

Source owners: [database](../../backend/app/database.py), [persistence helpers](../../backend/app/persistence.py), [schema readiness](../../backend/app/migrations.py), [configuration](../../backend/app/config.py), [managed secrets](../../backend/app/managed_secrets.py), [request diagnostics](../../backend/app/observability.py).

### 9.1 Model expansion

```mermaid
flowchart TB
Models["backend/app/models"]
  Models --> Identity["authentication.py + email_changes.py<br/>Sessions, identity and verification evidence"]
  Models --> People["people.py + staff.py<br/>Client and staff records"]
  Models --> Training["training.py + session_attribution.py<br/>Purchases, sessions, plans and Trainer attribution"]
  Models --> Records["assessments.py + media.py + session_media.py<br/>Assessment revisions and protected media"]
  Models --> Actions["api.py + evidence.py + session_mutations.py + package_actions.py<br/>Receipts, audit and compensating-action history"]
  Models --> Comms["communications.py<br/>Messages, requests and recipient state"]
```

Source owners: [authentication](../../backend/app/models/authentication.py), [people](../../backend/app/models/people.py), [staff](../../backend/app/models/staff.py), [training](../../backend/app/models/training.py), [attribution](../../backend/app/models/session_attribution.py), [assessments](../../backend/app/models/assessments.py), [receipts](../../backend/app/models/api.py), [audit evidence](../../backend/app/models/evidence.py), [communications](../../backend/app/models/communications.py), [mutation history](../../backend/app/models/session_mutations.py).

## 10. Verification and delivery

```mermaid
flowchart TB
Delivery["Repository verification and release"]
  Delivery --> Gates["10.1 · Three required CI gates"]
  Delivery --> Verification["ci.yml<br/>Staff checks and retained builds"]
  Delivery --> Image["aws-image.yml + backend/infrastructure<br/>Manual exact-source image publication and scan"]
  Delivery --> Runtime["aws-image-accept.yml + aws-private-runtime.yml<br/>Separately authorized image/runtime acceptance"]
  Delivery --> Hosting["aws-test-hosting.yml<br/>Separately authorized frontend hosting work"]
  Delivery --> Dependencies["dependabot.yml + versions.md<br/>Dependency proposals and manual lookup"]
  Delivery --> Future["Progress M10 backlog<br/>Mutation, measured latency, SBOM and recovery drills"]
```

Source owners: [verification](../../.github/workflows/verify.yml), [staff CI entry](../../.github/workflows/ci.yml), [image publication](../../.github/workflows/aws-image.yml), [image acceptance](../../.github/workflows/aws-image-accept.yml), [private runtime](../../.github/workflows/aws-private-runtime.yml), [frontend hosting](../../.github/workflows/aws-test-hosting.yml).

Release scripts and resource reconciliation live in [backend/infrastructure](../../backend/infrastructure); [backend/Dockerfile](../../backend/Dockerfile) owns separate application/test/runtime stages. Normal source merges do not authorize AWS publication or Lambda deployment. Planned M10 work has no implied implemented module owner.

### 10.1 Verification expansion

```mermaid
flowchart TB
CI["verify.yml · required gates"]
  CI --> Front["frontend · macOS<br/>Lint, audit, units, simulator browser suites and source health"]
  Front --> FOwners["src/**/*.test.* + tests<br/>verify-lint, verify-quality and verify-code-health scripts"]
  CI --> Back["backend · Docker<br/>Actual isolated PostgreSQL and infrastructure verification"]
  Back --> BOwners["verify-backend.mjs + backend/scripts + backend/tests<br/>Transactions, authority, migrations and recovery"]
  CI --> Browser["api-browser · five shards, master walkthrough and required aggregate<br/>Actual UI to FastAPI to PostgreSQL"]
  Browser --> Harness["verify-api-browser.mjs + backend/tests/browser_server.py<br/>Synthetic identity, real database and media isolation"]
  Browser --> Cases["tests-api + playwright.api.config.js<br/>UI persistence, scope, conflicts and interrupted writes"]
  Browser --> Aggregate["verify-api-shards.mjs<br/>Complete discovered inventory, no omitted cases"]
```

Source owners: [backend harness](../../scripts/verify-backend.mjs), [browser harness](../../scripts/verify-api-browser.mjs), [shard aggregate](../../scripts/verify-api-shards.mjs), [frontend/backend group verification](../../scripts/verify-ci-groups.mjs), [backend partition ownership](../../backend/scripts/test-groups.json), [quality gates](../../scripts/verify-quality.mjs), [result inventory](../../scripts/verify-test-results.mjs), [source health](../../scripts/verify-code-health.mjs).

[Real-API browser cases](../../tests-api), [backend tests](../../backend/tests) and [browser server](../../backend/tests/browser_server.py) own acceptance probes. Simulator tests are frontend evidence; synthetic Cognito is not live-provider acceptance. Physical-device, deployed-service and operational-drill evidence remain distinct.

The [active shell helper](../../tests/active-shell.js) owns the [service worker activation checks](../development.md#service-worker-activation-in-browser-checks) shared by the [PWA journeys](../../tests/m4-pwa.spec.js) and the [authentication cache test](../../tests/m6-authentication.spec.js).

The [invitation password step](../../tests/invitation-password.js) owns the focus and input checks for [macOS first sign-in](../../tests/m6-authentication.spec.js), [API authentication](../../tests-api/authentication.spec.js) and [session walkthroughs](../../tests-api/sessionJourney.js). [SignInPage](../../src/features/account/SignInPage.jsx) owns the application transition.

[Admin account tests](../../tests-api/admin-accounts.spec.js) own [the six API journeys](../development.md#admin-account-migration). They share [Admin interactions](../../tests/admin-interactions.js) with the [macOS tests](../../tests/admin-access.spec.js) and [invited staff sign-in](../../tests-api/invited-account.js) with the [session journey](../../tests-api/sessionJourney.js). The [browser server](../../backend/tests/browser_server.py) owns the fixed duplicate-name fixture.

The [Trainer form checks](../../tests-api/trainer-drafts.spec.js) compare the Owner’s directory and observe creation requests around each [pre-confirmation journey](../development.md#trainer-creation-before-confirmation). The [macOS Trainer form tests](../../tests/m3-trainer-onboarding.spec.js) share [onboarding interactions](../../tests/trainer-onboarding.js) and [required field checks](../../tests/required-fields.js) with the API suite.

The [client entry API cases](../../tests-api/onboarding-drafts.spec.js) own the [before-matching coverage](../development.md#client-creation-before-matching), including the no-write checks. They share [validation and dismissal](../../tests/client-onboarding.js) and [layout and scrolling](../../tests/client-form-layout.js) with the [macOS onboarding cases](../../tests/m3-client-onboarding.spec.js). [Orientation](../../tests/physical-orientation.js), [required fields](../../tests/required-fields.js) and [full time inputs](../../tests/availability-controls.js) use the same checks across devices.

The [matching API cases](../../tests-api/onboarding-matching.spec.js) verify the real previews for [client matching and review](../development.md#client-matching-and-review). Both suites use [the same matching interactions](../../tests/client-matching.js). The API entry and matching cases share [directory, calendar and creation checks](../../tests-api/client-draft.js). The [browser server](../../backend/tests/browser_server.py) owns the two early shifts and 12- and 24-session offers.

The [individual save cases](../../tests-api/onboarding-saves.spec.js) use the [shared review and confirmation actions](../../tests/client-confirmation.js) and [purchase checks](../../tests-api/client-purchase.js) for [saved clients and reservations](../development.md#individual-client-saves). The isolated server supplies separate sign-ins for the creating Owner and assigned Trainer.

The [step alignment check](../../tests/onboarding-step.js) covers the [client journey](../../tests/m3-client-onboarding.spec.js) and [shared Trainer steps](../../tests/trainer-onboarding.js). The [macOS onboarding suite](../development.md#trainer-onboarding-on-macos) uses the [staff HTTP fixture](../../tests/auth-api-fixture.js) for sign-in. The [Trainer creation fixture](../../tests/trainer-creation-api-fixture.js) supplies the duplicate response, invitation and personal inbox records. The [client creation fixture](../../tests/client-creation-api-fixture.js) uses the selected Trainer and package for the assignment. The isolated API tests verify the corresponding server actions.

The [Trainer save suite](../../tests-api/trainer-creation.spec.js) checks [creation and first sign-in](../development.md#trainer-creation-and-first-sign-in) with an isolated Owner. The [shared Trainer confirmation steps](../../tests/trainer-confirmation.js) drive both browser suites. The [creation feedback checks](../../tests/creation-feedback.js) sample the save transition and the [invitation helper](../../tests-api/invited-account.js) completes sign-in for the new Trainer.

The [matching journey](../../tests-api/connected-trainer.spec.js) covers [automatic assignment and first sign-in](../development.md#automatic-trainer-matching). The [matching steps](../../tests/trainer-matching.js) and [required client fields](../../tests/required-fields.js) run in both suites. [Frontend fixtures](../../tests/fixtures.js) retain the original default address. The API case supplies a unique synthetic address.

The [Trainer replacement API cases](../../tests-api/trainer-replacements.spec.js) use [isolated accounts and bookings](../../backend/tests/browser_server.py). The [macOS cases](../../tests/trainer-deactivation.spec.js) use [staff sign-in](../../tests/navigation-api-fixture.js) and [controlled review and save responses](../../tests/trainer-deactivation-api-fixture.js). Both suites share [interaction, cancellation and profile checks](../../tests/trainer-replacements.js). Follow the [coverage map](../development.md#trainer-replacement-coverage) for [paging](../../tests-api/records.spec.js), [recovery](../../tests/m6-trainer-deactivation.spec.js) and [server checks](../../backend/tests/test_trainer_deactivation.py).

The [macOS Admin suite](../../tests/admin-access.spec.js) uses the [staff sign-in helper](../../tests/navigation-api-fixture.js) for account switches and the [controlled server](../../tests/auth-api-fixture.js) for Admin list responses. [Trainer creation setup](../../tests/trainer-creation-api-fixture.js) is shared with the [macOS Trainer suite](../../tests/m6-trainer-creation.spec.js).

The [API navigation suite](../../tests-api/navigation.spec.js) owns [staff navigation coverage](../development.md#staff-navigation-migration), including role menus and the versioned client update. Its [route checks](../../tests-api/navigation-journeys.js) and [history checks](../../tests-api/navigation-history.js) use [responsive menu controls](../../tests/sidebar.js) and [swipe gestures](../../tests/swipe-fixture.js). [Browser fixtures](../../tests-api/fixtures.js) trigger a session refresh against the [isolated records](../../backend/tests/browser_server.py). The [quality check](../../scripts/verify-quality.test.mjs) verifies all 41 journeys on each device profile, including the [profile menu interactions](../../tests-api/navigation-profiles.js) and their [independent section lists](../../tests/profile-tabs.js).

The [API sidebar and account suite](../../tests-api/staff-shell.spec.js) owns the real sign-in and account transitions for the eight additional [navigation journeys](../development.md#staff-navigation-migration). The [sidebar interactions](../../tests/sidebar-interactions.js), [staff interactions](../../tests/staff-navigation.js) and [physical orientation fixture](../../tests/physical-orientation.js) serve both browser suites. The [macOS navigation fixture](../../tests/navigation-api-fixture.js) uses [controlled HTTP](../../tests/auth-api-fixture.js) for [profiles](../../tests/m3-profile-navigation.spec.js), [sidebar](../../tests/m4-sidebar-sections.spec.js) and [accounts](../../tests/m4-staff-acceptance.spec.js). The quality check verifies all eleven frontend titles per device, including the nested keyboard and image-delivery scenarios.

The [staff retirement inventory](staff-retirement-inventory.md) maps demo dependencies, shared code, complexity and stale candidates to the [campaign](../../PROGRESS.md#delivery-order).

## 11. Business rule to owner index

The **BR IDs are defined in [Business rules](../business-rules.md#current-business-rules)**. Every current rule group has one row below. Topics are navigation labels, not abbreviated replacements for the full rule. The numbered diagram areas above expand these owners. A rule can span several modules; operational procedures and planned scope are labelled explicitly instead of implying implemented automation. Preserve IDs when editing/moving rules and never reuse a retired ID.

| Rule | Topic | Feature area / responsibility | Source owners |
| --- | --- | --- | --- |
| [BR-001](../business-rules.md#br-001) | API/demo service boundary and explicit unsupported operations | 3 | [src/services/defaultPortalServices.js](../../src/services/defaultPortalServices.js), [src/services/portalService.js](../../src/services/portalService.js), [src/services/apiPortalAdapter.js](../../src/services/apiPortalAdapter.js), [src/services/portalContracts.js](../../src/services/portalContracts.js) |
| [BR-002](../business-rules.md#br-002) | Authorised Sessions and Calendar reads and preliminary availability selection | 3, 4, 6 | [src/services/apiDirectory.js](../../src/services/apiDirectory.js), [src/app/status.js](../../src/app/status.js), [backend/app/api/session_reads.py](../../backend/app/api/session_reads.py), [backend/app/api/directory.py](../../backend/app/api/directory.py) |
| [BR-003](../business-rules.md#br-003) | Roles, account lifecycle and Admin access managed by the Owner | 4.1, 5, 6 | [backend/app/authorization.py](../../backend/app/authorization.py), [backend/app/api/dependencies.py](../../backend/app/api/dependencies.py), [backend/app/api/session_booking_review.py](../../backend/app/api/session_booking_review.py), [Admin management](../../backend/app/api/admin_management.py), [Admin decisions](../../backend/app/api/admin_requests.py). [Admin profile](../../src/features/staff/AdminManagementPage.jsx). Reactivation copy pending. |
| [BR-004](../business-rules.md#br-004) | Initial forms for managers and eligible assigned Trainers, separate coaching notes | 8 | [backend/app/api/assessments.py](../../backend/app/api/assessments.py), [backend/app/api/client_notes.py](../../backend/app/api/client_notes.py), [src/features/clients/ClientAssessmentWorkspace.jsx](../../src/features/clients/ClientAssessmentWorkspace.jsx) |
| [BR-005](../business-rules.md#br-005) | Admin permission groups, defaults, delegated actions and session revocation | 7, 7.1 | [backend/app/api/trainer_rates.py](../../backend/app/api/trainer_rates.py), [backend/app/api/remuneration.py](../../backend/app/api/remuneration.py). [Groups](../../src/app/adminApprovals.js), [Admin profile](../../src/features/staff/AdminManagementPage.jsx) and [server checks](../../backend/app/api/admin_management.py) |
| [BR-006](../business-rules.md#br-006) | Verify the new Trainer login/recovery email before switching | 4.1 | [backend/app/api/email_changes.py](../../backend/app/api/email_changes.py), [src/services/apiEmailChanges.js](../../src/services/apiEmailChanges.js), [src/features/account/ProfileEmailEditor.jsx](../../src/features/account/ProfileEmailEditor.jsx) |
| [BR-007](../business-rules.md#br-007) | Persistent sign-in, daily verification, sign-out and private data | 4, 8.1, 9 | [backend/app/auth/middleware.py](../../backend/app/auth/middleware.py), [backend/app/auth/security.py](../../backend/app/auth/security.py), [backend/app/authorization.py](../../backend/app/authorization.py), [backend/app/observability.py](../../backend/app/observability.py). [Installed app return](../../src/app/pwaReturn.js) |
| [BR-008](../business-rules.md#br-008) | Owner and delegated Trainer recovery and operator-assisted Owner recovery | 4.1 · operator procedure; synthetic drill, live action separate | [runbook.md](../runbook.md#52-operator-assisted-lost-authenticator-recovery), [backend/tests/test_mfa_recovery_drill.py](../../backend/tests/test_mfa_recovery_drill.py), [backend/app/auth/admin.py](../../backend/app/auth/admin.py) |
| [BR-009](../business-rules.md#br-009) | Reviewed versions, conflict outcomes and original receipt recovery | 3.1, 9 | [src/services/apiCommand.js](../../src/services/apiCommand.js), [src/services/apiProfileRecovery.js](../../src/services/apiProfileRecovery.js), [src/components/PortalDataProvider.jsx](../../src/components/PortalDataProvider.jsx), [backend/app/api/dependencies.py](../../backend/app/api/dependencies.py), [backend/app/models/api.py](../../backend/app/models/api.py). [Confirmation](../../src/components/ActionConfirmationProvider.jsx) and [rejection](../../src/app/rejectedReview.js). Cross-screen coverage pending. |
| [BR-010](../business-rules.md#br-010) | Session drafts, private-state retirement and caller-bound confirmations | 2.1, 3.1 | [src/features/sessions/ApiSessionDetailsRoute.jsx](../../src/features/sessions/ApiSessionDetailsRoute.jsx), [src/components/ActionConfirmationProvider.jsx](../../src/components/ActionConfirmationProvider.jsx), [src/components/EditGuardProvider.jsx](../../src/components/EditGuardProvider.jsx), [src/hooks/useReviewLifetime.js](../../src/hooks/useReviewLifetime.js) |
| [BR-011](../business-rules.md#br-011) | Stable errors, stale-reply rejection and proposal scope | 3.1, 4, 7.1 | [src/services/apiClient.js](../../src/services/apiClient.js), [backend/app/observability.py](../../backend/app/observability.py), [backend/app/api/session_changes.py](../../backend/app/api/session_changes.py), [backend/app/api/request_resolution.py](../../backend/app/api/request_resolution.py) |
| [BR-012](../business-rules.md#br-012) | Immutable purchased terms and inclusive package validity | 5.1 | [backend/app/api/purchase_creation.py](../../backend/app/api/purchase_creation.py), [backend/app/models/training.py](../../backend/app/models/training.py), [src/app/packages.js](../../src/app/packages.js) |
| [BR-013](../business-rules.md#br-013) | Reviewed future-start purchases, concurrent validity, final matching and independent package assignment | 5.1 | [src/features/clients/ClientOnboardingForm.jsx](../../src/features/clients/ClientOnboardingForm.jsx), [backend/app/api/client_matching.py](../../backend/app/api/client_matching.py), [backend/app/api/client_creation.py](../../backend/app/api/client_creation.py) |
| [BR-014](../business-rules.md#br-014) | Stable Open-session identity, scheduling and target-only postponement | 6.1 | [backend/app/api/session_booking_save.py](../../backend/app/api/session_booking_save.py), [backend/app/api/session_postponement.py](../../backend/app/api/session_postponement.py), [backend/app/session_numbering.py](../../backend/app/session_numbering.py) |
| [BR-015](../business-rules.md#br-015) | Direct schedule permissions, single-session cover and permanent assignment scope | 6.1, 7.1 | [backend/app/api/session_changes.py](../../backend/app/api/session_changes.py), [backend/app/api/request_resolution.py](../../backend/app/api/request_resolution.py), [backend/app/api/client_assignment_save.py](../../backend/app/api/client_assignment_save.py), [backend/app/api/client_weekly_schedule_save.py](../../backend/app/api/client_weekly_schedule_save.py) |
| [BR-016](../business-rules.md#br-016) | Immutable completed evidence and lifecycle/Undo exclusions | 5.1, 6.3, 7.1 | [backend/app/api/session_acknowledgements.py](../../backend/app/api/session_acknowledgements.py), [backend/app/api/package_action_review.py](../../backend/app/api/package_action_review.py), [backend/app/api/package_reactivation_save.py](../../backend/app/api/package_reactivation_save.py), [backend/app/api/package_action_undo.py](../../backend/app/api/package_action_undo.py) |
| [BR-017](../business-rules.md#br-017) | Package-session deletion archives, conditional Undo and original media expiry | 5.1, 8.1 | [backend/app/api/package_action_save.py](../../backend/app/api/package_action_save.py), [backend/app/api/package_action_undo.py](../../backend/app/api/package_action_undo.py), [backend/app/models/package_actions.py](../../backend/app/models/package_actions.py), [backend/app/session_media_cleanup.py](../../backend/app/session_media_cleanup.py) |
| [BR-018](../business-rules.md#br-018) | Preview-confirm previous-plan copy with new item identities | 6.2 | [src/features/sessions/PreviousPlanDialog.jsx](../../src/features/sessions/PreviousPlanDialog.jsx), [src/services/apiSessionPlans.js](../../src/services/apiSessionPlans.js), [backend/app/api/session_plans.py](../../backend/app/api/session_plans.py) |
| [BR-019](../business-rules.md#br-019) | Durable feature acceptance and truthful external-action evidence | 6–8 · cross-cutting acceptance, not one implementation | [backend/app/api/session_handoffs.py](../../backend/app/api/session_handoffs.py), [backend/app/api/session_reports.py](../../backend/app/api/session_reports.py), [tests-api](../../tests-api), [PROGRESS.md](../../PROGRESS.md) |
| [BR-020](../business-rules.md#br-020) | In-memory note drafts retained only for the same verified login | 3.1, 8 | [src/features/clients/useClientNotes.js](../../src/features/clients/useClientNotes.js), [src/services/apiClientNotes.js](../../src/services/apiClientNotes.js), [src/components/PortalDataProvider.jsx](../../src/components/PortalDataProvider.jsx) |
| [BR-021](../business-rules.md#br-021) | Field autofill, sign-in recovery and account navigation | 2, 2.1 | [src/hooks/useAppNavigation.js](../../src/hooks/useAppNavigation.js), [src/components/EditGuardProvider.jsx](../../src/components/EditGuardProvider.jsx), [src/App.jsx](../../src/App.jsx) |
| [BR-022](../business-rules.md#br-022) | 24-hour Undo eligibility, current scope and dependent-change checks | 7.1 | [backend/app/api/package_action_undo.py](../../backend/app/api/package_action_undo.py), [backend/app/api/package_action_undo.py](../../backend/app/api/package_action_undo.py) |
| [BR-023](../business-rules.md#br-023) | Compensating evidence, increasing versions and original media restoration | 7.1, 8.1 | [backend/app/api/session_mutation_journal.py](../../backend/app/api/session_mutation_journal.py), [backend/app/api/package_action_undo.py](../../backend/app/api/package_action_undo.py), [backend/app/api/package_action_undo.py](../../backend/app/api/package_action_undo.py), [backend/app/models/session_mutations.py](../../backend/app/models/session_mutations.py) |
| [BR-024](../business-rules.md#br-024) | Actor-private Undo recovery and unchanged original intent | 3.1, 7.1 | [src/services/apiMessageUndo.js](../../src/services/apiMessageUndo.js), [backend/app/api/package_action_routes.py](../../backend/app/api/package_action_routes.py), [backend/app/api/package_action_undo.py](../../backend/app/api/package_action_undo.py) |
| [BR-025](../business-rules.md#br-025) | Reviewed completion, real signature ink and one-way no-show correction | 6.3 | [backend/app/api/session_acknowledgements.py](../../backend/app/api/session_acknowledgements.py), [src/features/sessions/SessionAcknowledgement.jsx](../../src/features/sessions/SessionAcknowledgement.jsx), [src/components/SignaturePad.jsx](../../src/components/SignaturePad.jsx), [src/app/signature.js](../../src/app/signature.js) |
| [BR-026](../business-rules.md#br-026) | Atomic acknowledgement, exactly-once credit and renewal notice | 6.3 | [backend/app/api/session_acknowledgements.py](../../backend/app/api/session_acknowledgements.py), [backend/app/models/training.py](../../backend/app/models/training.py), [backend/app/models/evidence.py](../../backend/app/models/evidence.py) |
| [BR-027](../business-rules.md#br-027) | Truthful device-action audit without repeating a share/download | 8 | [src/services/apiProgressReports.js](../../src/services/apiProgressReports.js), [src/hooks/useReportService.js](../../src/hooks/useReportService.js), [backend/app/api/session_reports.py](../../backend/app/api/session_reports.py) |
| [BR-028](../business-rules.md#br-028) | Owner/Admin report history, purchase scope and immutable bounded history | 8 | [backend/app/api/session_reports.py](../../backend/app/api/session_reports.py), [src/services/apiProgressReports.js](../../src/services/apiProgressReports.js), [tests-api/progress-reports.spec.js](../../tests-api/progress-reports.spec.js) |
| [BR-029](../business-rules.md#br-029) | Legacy WhatsApp-open compatibility without delivery or financial effects | 6.3 | [backend/app/api/session_handoffs.py](../../backend/app/api/session_handoffs.py), [src/services/apiSessionHandoffs.js](../../src/services/apiSessionHandoffs.js), [src/features/sessions/SessionSummaryExport.jsx](../../src/features/sessions/SessionSummaryExport.jsx) |
| [BR-030](../business-rules.md#br-030) | Trainer email correction, predecessor reservations and compatible rollback | 4.1 | [backend/app/api/email_changes.py](../../backend/app/api/email_changes.py), [backend/app/models/email_changes.py](../../backend/app/models/email_changes.py), [src/services/apiEmailChanges.js](../../src/services/apiEmailChanges.js), [backend/tests/test_email_corrections.py](../../backend/tests/test_email_corrections.py) |
| [BR-031](../business-rules.md#br-031) | Authentication lifecycle, restart and supporting scoped read acceptance | 4, 4.1, 10.1 | [backend/app/auth/service.py](../../backend/app/auth/service.py), [backend/app/api/session_reads.py](../../backend/app/api/session_reads.py), [tests-api/authentication.spec.js](../../tests-api/authentication.spec.js), [backend/tests/test_process_restart.py](../../backend/tests/test_process_restart.py) |
| [BR-032](../business-rules.md#br-032) | Personal notes, summary wording and immutable outcome corrections | 6.3 | [backend/app/api/session_outcomes.py](../../backend/app/api/session_outcomes.py), [src/services/apiSessionOutcomes.js](../../src/services/apiSessionOutcomes.js), [backend/app/models/training.py](../../backend/app/models/training.py) |
| [BR-033](../business-rules.md#br-033) | Signed attended purchase progress and explicit empty outcomes | 6.3 | [backend/app/api/session_progress.py](../../backend/app/api/session_progress.py), [backend/app/api/session_outcomes.py](../../backend/app/api/session_outcomes.py), [src/features/clients/useClientProgress.js](../../src/features/clients/useClientProgress.js) |
| [BR-034](../business-rules.md#br-034) | Reviewed client-facing summary separate from results and completion | 6.3 | [backend/app/api/session_summaries.py](../../backend/app/api/session_summaries.py), [src/services/apiSessionSummaries.js](../../src/services/apiSessionSummaries.js), [src/features/sessions/SessionNotes.jsx](../../src/features/sessions/SessionNotes.jsx) |
| [BR-035](../business-rules.md#br-035) | Staff portal scope; separate public website and Glofox entitlement | 2, 8 · staff source; public/member entitlement planned | [src/App.jsx](../../src/App.jsx), [src/features/content/ApiContentWorkspace.jsx](../../src/features/content/ApiContentWorkspace.jsx), [PROGRESS.md](../../PROGRESS.md) |
| [BR-036](../business-rules.md#br-036) | Owner profile, plan copy and product boundaries | 2.1, 6.2 · remaining product decisions stay with Owner | [src/features/owner/OwnerProfilePage.jsx](../../src/features/owner/OwnerProfilePage.jsx), [src/features/sessions/PreviousPlanDialog.jsx](../../src/features/sessions/PreviousPlanDialog.jsx), [PROGRESS.md](../../PROGRESS.md) |
| [BR-037](../business-rules.md#br-037) | Personal fields, Trainer self-edit and role-specific visibility | 4.1, 5 | [backend/app/auth/security.py](../../backend/app/auth/security.py), [backend/app/api/client_creation.py](../../backend/app/api/client_creation.py), [backend/app/api/trainer_creation.py](../../backend/app/api/trainer_creation.py), [src/features/clients/ClientOnboardingForm.jsx](../../src/features/clients/ClientOnboardingForm.jsx). Planned self-edit alignment in [Trainer profile](../../src/features/trainers/TrainerProfilePage.jsx), [fields](../../src/features/trainers/TrainerGeneralFields.jsx) and [scope](../../backend/app/trainer_scope.py) |
| [BR-038](../business-rules.md#br-038) | Wizard drafts, additional purchase terms and independent package assignment | 5.1 | [src/features/clients/ClientOnboardingForm.jsx](../../src/features/clients/ClientOnboardingForm.jsx), [backend/app/api/client_renewal.py](../../backend/app/api/client_renewal.py), [backend/app/api/client_renewal_save.py](../../backend/app/api/client_renewal_save.py) |
| [BR-039](../business-rules.md#br-039) | Lifecycle authority and full Client/Trainer/purchase/catalogue lifecycle table | 5, 5.1 | [backend/app/api/client_deactivation.py](../../backend/app/api/client_deactivation.py), [backend/app/api/client_reactivation_save.py](../../backend/app/api/client_reactivation_save.py), [backend/app/api/trainer_deactivation_save.py](../../backend/app/api/trainer_deactivation_save.py), [backend/app/api/trainer_reactivation.py](../../backend/app/api/trainer_reactivation.py), [backend/app/api/package_reactivation_save.py](../../backend/app/api/package_reactivation_save.py), [backend/app/api/packages.py](../../backend/app/api/packages.py) |
| [BR-040](../business-rules.md#br-040) | Explicit future/Open deletion, pending-request cleanup and limited Undo | 5.1, 8.1 | [backend/app/api/package_action_review.py](../../backend/app/api/package_action_review.py), [backend/app/api/package_action_save.py](../../backend/app/api/package_action_save.py), [backend/app/api/package_action_undo.py](../../backend/app/api/package_action_undo.py) |
| [BR-041](../business-rules.md#br-041) | Permanent reassignment, weekly-slot matching and preserved booking duration | 6.1 | [backend/app/api/client_assignment_save.py](../../backend/app/api/client_assignment_save.py), [backend/app/api/client_weekly_schedule.py](../../backend/app/api/client_weekly_schedule.py), [backend/app/api/client_weekly_schedule_save.py](../../backend/app/api/client_weekly_schedule_save.py) |
| [BR-042](../business-rules.md#br-042) | Future-time changes and current schedule permissions | 6.1, 7.1 | [backend/app/api/session_changes.py](../../backend/app/api/session_changes.py), [backend/app/api/request_resolution.py](../../backend/app/api/request_resolution.py), [backend/app/api/request_application.py](../../backend/app/api/request_application.py), [backend/app/api/request_cancellation.py](../../backend/app/api/request_cancellation.py) |
| [BR-043](../business-rules.md#br-043) | Scheduled-start signing, bounded ink, exactly-once debit and legacy measurements | 6.3 | [backend/app/api/session_acknowledgements.py](../../backend/app/api/session_acknowledgements.py), [backend/app/api/session_outcomes.py](../../backend/app/api/session_outcomes.py), [backend/app/api/session_progress.py](../../backend/app/api/session_progress.py), [src/app/signature.js](../../src/app/signature.js) |
| [BR-044](../business-rules.md#br-044) | Peak rates, pay cycles and immutable approvals without payment transfer | 7 | [backend/app/api/remuneration.py](../../backend/app/api/remuneration.py), [backend/app/api/remuneration_schemas.py](../../backend/app/api/remuneration_schemas.py), [src/features/remuneration/ApiRemunerationRoute.jsx](../../src/features/remuneration/ApiRemunerationRoute.jsx), [src/services/apiRemuneration.js](../../src/services/apiRemuneration.js) |
| [BR-045](../business-rules.md#br-045) | Recipient-specific read state, threshold reminders and bounded previews | 7 | [backend/app/api/messages.py](../../backend/app/api/messages.py), [backend/app/api/session_acknowledgements.py](../../backend/app/api/session_acknowledgements.py), [src/features/messages/MessagesPage.jsx](../../src/features/messages/MessagesPage.jsx), [src/features/dashboard/DashboardPage.jsx](../../src/features/dashboard/DashboardPage.jsx) |
| [BR-046](../business-rules.md#br-046) | Purchase-scoped reporting, legacy provenance and bounded PDF/chart rendering | 8 | [backend/app/api/session_reports.py](../../backend/app/api/session_reports.py), [backend/app/api/session_progress.py](../../backend/app/api/session_progress.py), [src/features/clients/progressReportPdf.jsx](../../src/features/clients/progressReportPdf.jsx), [src/features/clients/StrengthProgress.jsx](../../src/features/clients/StrengthProgress.jsx) |
| [BR-047](../business-rules.md#br-047) | Prepared PDF and selected recording files, explicit native sharing | 6.3, 8 | [src/hooks/usePreparedReport.js](../../src/hooks/usePreparedReport.js), [src/hooks/useReportService.js](../../src/hooks/useReportService.js), [src/services/reportService.js](../../src/services/reportService.js), [src/features/sessions/SessionSummaryExport.jsx](../../src/features/sessions/SessionSummaryExport.jsx), [useSessionAttachments](../../src/features/sessions/useSessionAttachments.js), [src/services/apiProgressReports.js](../../src/services/apiProgressReports.js) |
| [BR-048](../business-rules.md#br-048) | Library metadata, immutable uploads, authority recheck and leased cleanup | 8.1 | [backend/app/api/exercise_library.py](../../backend/app/api/exercise_library.py), [backend/app/api/library_routes.py](../../backend/app/api/library_routes.py), [backend/app/library_cleanup.py](../../backend/app/library_cleanup.py), [src/services/apiLibraryMedia.js](../../src/services/apiLibraryMedia.js) |
| [BR-049](../business-rules.md#br-049) | Session recording publication, original expiry and durable cleanup | 8.1 | [backend/app/api/session_media.py](../../backend/app/api/session_media.py), [backend/app/api/session_media_routes.py](../../backend/app/api/session_media_routes.py), [backend/app/session_media_cleanup.py](../../backend/app/session_media_cleanup.py), [src/services/apiSessionMedia.js](../../src/services/apiSessionMedia.js) |
| [BR-050](../business-rules.md#br-050) | Private playback/finality, optional caption-conversion audio, limits and separate production capture acceptance | 8.1 · processing and physical acceptance remain separate | [src/features/sessions/ExerciseVideoDialog.jsx](../../src/features/sessions/ExerciseVideoDialog.jsx), [src/services/exerciseVideoStore.js](../../src/services/exerciseVideoStore.js), [backend/app/api/session_media.py](../../backend/app/api/session_media.py), [backend/app/media_storage.py](../../backend/app/media_storage.py), [PROGRESS.md](../../PROGRESS.md) |
| [BR-051](../business-rules.md#br-051) | Navigation, calendar order, popup protection, search and creation results | 2, 6 | [ConfirmDialog](../../src/components/ConfirmDialog.jsx), [ModalPortal](../../src/components/ModalPortal.jsx), [src/hooks/useAppNavigation.js](../../src/hooks/useAppNavigation.js), [src/app/calendar.js](../../src/app/calendar.js), [src/features/sessions/SessionsPage.jsx](../../src/features/sessions/SessionsPage.jsx), [src/hooks/usePageState.js](../../src/hooks/usePageState.js). [Search input](../../src/utils/validation.js) and [directory](../../backend/app/api/portal_directory.py). Search and filter alignment pending. |
| [BR-052](../business-rules.md#br-052) | Accessible shared controls, native orientation requests and physical/PWA boundaries | 2 · device acceptance remains operator-owned | [src/components/SelectField.jsx](../../src/components/SelectField.jsx), [src/components/DateField.jsx](../../src/components/DateField.jsx), [src/components/SuggestionField.jsx](../../src/components/SuggestionField.jsx), [src/components/DeviceOrientationLock.jsx](../../src/components/DeviceOrientationLock.jsx), [public/sw.js](../../public/sw.js) |
| [BR-053](../business-rules.md#br-053) | Original/assigned/performed attribution and conservative additive backfill | 6, 9.1 | [backend/app/api/session_attribution.py](../../backend/app/api/session_attribution.py), [backend/app/models/session_attribution.py](../../backend/app/models/session_attribution.py), [backend/migrations](../../backend/migrations) |
| [BR-054](../business-rules.md#br-054) | Typed relational design, bounded JSONB and portable HTTP boundaries | 4, 9.1 | [backend/app/models](../../backend/app/models), [backend/app/assessment_validation.py](../../backend/app/assessment_validation.py), [backend/app/main.py](../../backend/app/main.py), [backend/app/database.py](../../backend/app/database.py) |
| [BR-055](../business-rules.md#br-055) | Person/occasion assessment records, immutable revisions and explicit saves | 8 | [backend/app/assessment_persistence.py](../../backend/app/assessment_persistence.py), [backend/app/models/assessments.py](../../backend/app/models/assessments.py), [backend/app/api/assessments.py](../../backend/app/api/assessments.py), [src/features/clients/ClientAssessmentWorkspace.jsx](../../src/features/clients/ClientAssessmentWorkspace.jsx) |
| [BR-056](../business-rules.md#br-056) | Versioned answer limits and no inferred clinical decisions | 8 | [backend/app/assessment_validation.py](../../backend/app/assessment_validation.py), [src/app/assessmentForms.js](../../src/app/assessmentForms.js), [backend/app/api/assessments.py](../../backend/app/api/assessments.py) |
| [BR-057](../business-rules.md#br-057) | Singapore policy, bounded package counts, renewal and retention defaults | 5.1, 6.3, 7, 8.1 | [src/app/constants.js](../../src/app/constants.js), [src/app/clock.js](../../src/app/clock.js), [backend/app/api/packages.py](../../backend/app/api/packages.py), [backend/app/api/remuneration.py](../../backend/app/api/remuneration.py), [backend/app/api/session_media.py](../../backend/app/api/session_media.py) |
| [BR-058](../business-rules.md#br-058) | Private database, capacity/backup targets and conditional cost planning | 9, 10 · operator release review; targets are not deployment proof | [backend/infrastructure/test-foundation.json](../../backend/infrastructure/test-foundation.json), [backend/infrastructure/egress_preflight.py](../../backend/infrastructure/egress_preflight.py), [PROGRESS.md](../../PROGRESS.md) |
| [BR-059](../business-rules.md#br-059) | Manual exact-SHA image publication separate from verification and deployment | 10 | [.github/workflows/aws-image.yml](../../.github/workflows/aws-image.yml), [backend/infrastructure](../../backend/infrastructure), [Deployment](../deployment/workflows/index.md#61-verified-image-publication) |
| [BR-060](../business-rules.md#br-060) | Retained resource identity, provenance, authorization and expired exceptions | 10 · operator release review plus infrastructure checks | [backend/infrastructure](../../backend/infrastructure), [AGENTS.md](../../AGENTS.md), [Deployment](../deployment/workflows/index.md#61-verified-image-publication) |
| [BR-061](../business-rules.md#br-061) | Immutable migrations, compatible evolution and rollback limits | 9, 10 · migration author and release operator | [backend/migrations](../../backend/migrations), [backend/app/migrations.py](../../backend/app/migrations.py), [backend/infrastructure](../../backend/infrastructure), [AGENTS.md](../../AGENTS.md) |
| [BR-062](../business-rules.md#br-062) | M0–M10 roadmap separate from the service operation matrix | 10 · milestone owner; not an application automation | [PROGRESS.md](../journey.md#full-milestone-roadmap) |
| [BR-063](../business-rules.md#br-063) | Durable service, authentication and parity acceptance and meaningful real DB evidence | 10.1 · cross-cutting implementation and acceptance | [src/services/portalContracts.js](../../src/services/portalContracts.js), [tests-api](../../tests-api), [backend/tests](../../backend/tests), [PROGRESS.md](../../PROGRESS.md) |
| [BR-064](../business-rules.md#br-064) | Final-head gates and distinct provider/device/public-site acceptance | 10.1 · CI plus separately authorized operator acceptance | [.github/workflows/verify.yml](../../.github/workflows/verify.yml), [backend/tests/test_mfa_recovery_drill.py](../../backend/tests/test_mfa_recovery_drill.py), [tests-api/authentication.spec.js](../../tests-api/authentication.spec.js), [PROGRESS.md](../../PROGRESS.md) |
| [BR-065](../business-rules.md#br-065) | Staff invitations, branded HTML, plain text and recipient privacy | 9 · email delivery | [Notification channels](notifications.md#channels-by-recipient) and [email setup](../deployment/email.md). [Templates](../../backend/app/email_templates.py) and [sender](../../backend/app/email_provider.py) |
| [BR-066](../business-rules.md#br-066) | Private account-scoped cache, bounded warming, freshness and mutation invalidation | 3 · [technical behavior](technical-behavior.md) | [read state](../../src/services/portalReadState.js), [adapter](../../src/services/apiPortalAdapter.js), [initial record preparation](../../src/services/portalInitialDetails.js), [session-page detail preparation](../../src/services/portalSessionPagePreparation.js), [mutation dependencies](../../src/services/portalMutationReads.js) |
| [BR-067](../business-rules.md#br-067) | Shared change check for Save and Leave | Planned across all editors | [Edit guard](../../src/components/EditGuardProvider.jsx) and form owners including [Content](../../src/features/content/ContentManagementPage.jsx). App-wide implementation and verification pending. |

Dependency maintenance owner: [scripts/dependency-maintenance.mjs](../../scripts/dependency-maintenance.mjs) validates runtime and lock consistency and regenerates the source-owned tables in [Versions](../versions.md). Its negative/valid-upgrade regressions live in [verify-quality.test.mjs](../../scripts/verify-quality.test.mjs); [verify-quality.mjs](../../scripts/verify-quality.mjs) rejects removal of the mandatory CI gate. `.nvmrc` owns workflow Node selection and package.json engines owns its supported range.

The prepared private catalog observer is owned by `backend/app/schema_probe.py` and the offline `backend/infrastructure/schema_probe_plan.py` planner. It is separate from staff routes and has no deployed acceptance; see [verification/release boundaries](technical-behavior.md#10-verification-release-and-recovery-boundaries) and [Deployment6.2](../deployment/workflows/index.md#62-deployment-preparation-and-acceptance).

Deployment target ownership: `backend/infrastructure/deployment_profile.py` validates file/GitHub-variable identities and binds receipt hashes. `portable_foundation.py` owns new-environment network/database template preparation; `portable_services.py` owns Cognito/storage/image-role rendering; `portable_hosting.py` validates hosting metadata and uses the shared `hosting_design.py` resource factory. These prepare templates and do not authorize or execute infrastructure changes. Existing-resource observation and template-preserving rollout/rollback planning remain in `release_observation.py` and `release_plan.py`; `release_features.py` owns optional feature-policy deltas while preserving the boundary’s stack ownership, validates public feature recovery metadata and reconstructs previous permissions from original switches. `release_changes.py` owns exact resource/property change-set validation and the separate concurrency-only resumption boundary. Its `unchanged_attribute_dependency` requires an unchanged whole property; `contains_attribute_reference` traverses nested GetAtt/Sub references, respecting escaped tokens and variable overrides. Exact Dynamic/ResourceAttribute causes must identify another reviewed Modify; replacement and missing direct-change evidence remain rejected. `release_access.py` prepares resource-bound operator/service policies, permission ceilings and existing-owner template proposals while preserving role identities and OIDC trust, without installing IAM; `release_execution.py` binds the retained service-role identity and owns exact-stack create/inspect/execute/verify recovery and boundary-consumer checks; `release_pause.py` verifies that CloudFormation’s saved rollback baseline is paused. Baseline checks across observation, access, frontend, maintenance and execution accept completed rollback while deployment-success checks remain distinct; service policy/boundary VPC reads are region-bound in `release_access.py`. That owner also grants UpdateAlias on the exact function and configured alias; template validation retains alias selection. `release_artifacts.py` owns trusted producer retrieval and source validation; `release_evidence.py` owns same-source image/frontend/catalog acceptance; `release_frontend.py` owns stack-bound conditional uploads, checksum checks and original-intent recovery. `release_rollout.py` prepares and executes a receipt-bound concurrency-only resumption review and joins fresh scan, uploaded-object verification and artifact/template bindings to change-set execution while preserving read-only original-operation recovery. `rollout_operator.py` and `rollout_provider.py` now adapt these controls to the disabled `aws-rollout.yml` workflow, with metadata-only recovery and fixed provider calls. Recovery verifies release/receipt ancestry and explicitly denies provider mutations; new writes require current-source review. `resumption_operator.py` binds Actions resumption to the authenticated paused receipt; `release_health.py` checks deployed identities and public frontend/API readiness; `release_finalize.py` journals owned maintenance-tag removal and read-only recovery. `release_milestones.py` groups existing guarded phases under protected backup/deploy/resume approvals while preserving original uncertain receipts and bounded read-only polling. Maintenance Actions use the concurrency-only branch; live release IAM verification and combined-candidate acceptance remain campaign work; Runbook owns configuration, Progress owns remaining executor work.

Private populated-upgrade ownership: `backend/app/release_upgrade_service.py` owns the separate fixed-intent HTTP worker and expiry/error boundary; `release_upgrade.py` owns the atomic PostgreSQL transaction. `backend/infrastructure/private_job_template.py` renders only fixed probe/upgrade handlers with separate identities, `schema_upgrade_plan.py` owns forward revision/image-file review, and `release_image_validation.py` owns shared publication/scan checks. `schema_probe_setup.py` also renders a separately scoped upgrade access template with a separately reviewed update for existing probe IAM, preserving its role identity and installer boundary. `schema_upgrade_execution.py` owns upgrade lifecycle and maintenance/backup/uncertain-outcome checks; `schema_upgrade_operator.py` owns protected invocation, with atomic receipts in `operation_journal.py`; `schema_upgrade_artifacts.py` owns successful review/image/catalog and failed-intent artifact selection; `backup_transition.py` binds continuation to the original backup receipt and compatible ancestor inputs; `backup_handover.py` owns explicit review of changed inputs with an immutable applied migration chain and strictly forward additions. The new manual workflow remains disabled by default; the staff API does not register the upgrade route. Runbook owns execution prerequisites and Progress tracks the unfinished staff rollout and traffic resumption.

Runtime permission ownership: `backend/app/runtime-grants.json` enumerates reviewed current-table access; `runtime_grants.py` checks drift and applies missing grants within the private migration transaction. `backend/tests/browser_server.py` runs HTTP requests through those restricted privileges after administrative fixture seeding. `portable_hosting.py` owns optional feature flags and scoped media/invitation access. `release_maintenance.py`, `maintenance_operator.py` and `.github/workflows/aws-maintenance.yml` own reviewed pause/recorded-pause/drain/snapshot operations and original-intent recovery through a separate role prepared by `portable_services.py`; no workflow activation or staff resumption is claimed.


`portable_onboarding.py` exports deterministic foundation/hosting review archives from the existing factories, binds input/template hashes and refuses overwrite; it does not install resources. `release_boundary_owner.py` owns the separately authorized external-boundary create/inspect/execute/verify journal. `release_verification.py` authenticates complete exact-source main CI before rollout credentials; `verify-release-verification.py` owns rejection tests for foreign, partial and failed evidence. `verify-release-lifecycle.py` exercises the coordinated synthetic release and compatible code rollback; it does not establish live provider acceptance.

Developer scan exception ownership: `backend/infrastructure/scan_waiver.py` evaluates the reviewed `developer-scan-waiver.json` policy. `release_image.py` records acceptance; `release_image_validation.py` rechecks live downstream scans, and `release_evidence.py` checks retained exception evidence. `verify-scan-waiver.py` owns offline rejection/receipt regressions; `scan-waiver-source-fixture.json` preserves the source hashes for the image run identified by the policy’s `evidence_run`. Operational scope and expiry belong to the [Deployment](../deployment/workflows/index.md#temporary-developer-image-exception).

`backend/infrastructure/ci_scope.py` owns application-input classification, seven-day full-main provenance, tracked-tree equivalence and reuse aggregate checks. `release_verification.py` independently enforces that policy at release time alongside current-source checks. `deployment_config_audit.py` owns read-only role/configuration collection and runtime-value redaction; it does not authorize installation or establish effective permissions.

Completed migration continuation: `backend/infrastructure/upgrade_continuity.py` owns ancestor/input compatibility and original maintenance-marker binding. `release_artifacts.py` authenticates the explicitly selected upgrade producer source; `release_evidence.py` derives the proof; rollout/resumption owners enforce it before effects. `verify-upgrade-continuity.py` and the release readiness/execution suites cover the boundary.


One-click release draft: [orchestration_gate.py](../../backend/infrastructure/orchestration_gate.py) owns the single main-CI entry, bounded existing-CodeQL wait and final eligibility checks. [release_driver.py](../../backend/infrastructure/release_driver.py) binds the workflow to [release_coordinator.py](../../backend/infrastructure/release_coordinator.py), conditional [release_record.py](../../backend/infrastructure/release_record.py) and [deployment_journal.py](../../backend/infrastructure/deployment_journal.py). `workflow_inputs.mjs` validates the actual child workflow declarations before the driver permits a new dispatch intent; its host tests run from `scripts/verify-infrastructure.mjs`, including the standalone infrastructure workflow dependency-install ordering guard. Stage inputs, authenticated receipts and outcomes are owned by `release_stage_inputs.py`, `release_receipts.py` and `release_stage_results.py`. `release_recovery.py` owns read-only held/waiting classification across all17 milestones and complete original-source run inventory; it grants no mutation or claim-transfer authority. `release_retirement.py` owns sealed retirement and exact-successor authorization; `recovered_retirement.py` and `recovered_observation.py` own the separate manually recovered-backup proof and retained-journal/live observations; `retirement_observation.py` owns fresh GitHub/AWS proof, `retirement_contract.mjs` parses the archived input contract, and `retirement_operator.py` provides manual prepare/apply. `completion_operator.py`, `completion_observation.py` and `release_completion.py` own the distinct already-resumed inline cleanup review, fresh observations, durable tag-removal intent and explicit recovery completion. `journal_setup.py` prepares the separate setup policies. See the Runbook's one-click draft section for installation and acceptance limits.

### Owner profile refinement ownership

`src/features/owner/OwnerProfilePage.jsx` uses shared staff fields and retains the reviewed version/original uncertain save. `PersonalEmailEditor.jsx` uses the shared `StaffEmailVerification` flow. `ProfileEmailEditor.jsx` shares confirmation, correction and recovery across Owner, Admin and Trainer profiles. `src/services/apiOwnerProfile.js` binds responses and save receipts to the current Owner. `backend/app/api/owner_profile.py` owns current-Owner authorization, transaction/version checks and durable receipts; `backend/app/api/email_changes.py` owns same-identity provider verification. `backend/app/models/owner_profile.py` and migration0053 own role-constrained contact storage and immutable receipts. `src/components/FailureFeedback.jsx` routes action failures to the shared banner and unavailable reads to local placeholders, with accepted-navigation recovery. `src/components/ConnectionIndicator.jsx` owns the offline cloud/slash motion and brief recovered check; it has no polling or checking state. `src/components/NotificationProvider.jsx` owns banner lifetime, including removal of the exact resolved failure without clearing a newer notification. `src/components/LoadingIndicator.jsx` owns resource-local shimmer and the authentication status mark, accessible labels and reduced motion. Global PageLoadingBoundary registration/overlays were removed: AppShell and ConfirmDialog keep their children mounted and visible. `src/services/portalReadState.js` owns account-scoped read values and readiness; `src/app/portalResources.js` owns route prerequisites. BrandLogo renders the original artwork with transparent background and theme-readable lettering. SignInPage owns centered authentication and the full-screen MFA-pending state. `DailyMfaScreen` switches from inline verification to the authentication mark during first account preparation. `src/components/BusyLabel.jsx` owns the shared circle for pending actions, `SavingLabel` supplies the Saving label and `ConfirmDialog` accepts a separate pending label. Handlers retain authority over in-flight state. Shared CSS owns geometry, motion and reduced-motion behavior. `src/components/AppUpdateGate.jsx` and `src/app/appUpdates.js` coordinate startup activation, silent foreground checks and protected Reload. `ConnectionIndicator` renders progress in the header. `public/sw.js` checks window ownership and reports file completion.

`SessionDetailsLoading` composes the production SessionOverview, ExercisePlanEditor and SessionNotes owners rather than a separate generic scaffold.

<a id="transactional-email-br-065-local-candidate"></a>

### Transactional email (BR-065; source implementation)

[`email_events.py`](../../backend/app/email_events.py) combines a welcome and the first purchased terms into one email per person. `email_templates.py` renders supported messages. `email_delivery.py` manages leases and retires pending legacy progress emails without a provider call. `email_provider.py` classifies SES outcomes. `email_dispatch.py` accepts only signed scheduler requests. [Progress](../../src/features/clients/StrengthProgress.jsx) uses [file sharing](../../backend/app/api/report_sharing.py) and records the handoff separately. `email_runtime.py` owns portable IAM/configuration/recovery; `email_scheduler.py` renders the disabled worker stack. `email_deployment.py` binds configured intent to frozen coordinator/manual reviews and preserves original recovery inputs. `email_setup.py` discovers actual owners read-only, prepares boundary/coordinator/disabled-worker change-set requests and emits replacement release configuration. Cognito remains unchanged. See [setup](../deployment/email.md) for activation boundaries.


Inline upload recovery: `backend/infrastructure/inline_recovery_artifacts.py` authenticates the failed original coordinator, complete archive digest and durable upload hash chain without executing archived code. `inline_recovery.py` owns original-intent bindings and conditional recovery/renewal history, including explicit catalog-only continuation with the complete predecessor proof retained. `continuation_sources` separates original immutable application artifacts from verified current operator code; `receipt_chain` authenticates the predecessor catalog journal. `inline_recovery_runner.Recovery` rechecks the pause, reconciles and replaces the expired observer, requires identical fresh catalog contents, recovers exact frontend bytes, then delegates rollout/resumption/cleanup to existing owners. `release_inline.main` routes only an explicitly selected fresh manual recovery run; ordinary coordination still refuses pending work. `release_frontend.recovery_review` and `recover_state` retain expired intent and cap each reviewed conditional retry. `verify-inline-recovery.py`, the existing readiness suite and the release lifecycle suite cover this boundary. [Operator scope and limits](../deployment/workflows/index.md#explicit-recovery-of-an-interrupted-inline-frontend-upload)


Probe invocation diagnosis: `backend/infrastructure/schema_probe_diagnostic.py` validates the exact caller and function before a single payload-free DryRun. `operator_errors.denial_detail` maps recognized denial phrases to safe fixed categories; `schema_probe_operator.aws` handles the empty DryRun payload. The existing schema-probe workflow routes diagnostics separately from lifecycle execution. `verify-probe-diagnostic.py` and workflow quality rejection cases guard non-execution, role scope, no retry, redaction and routing. [Procedure](../deployment/workflows/index.md#probe-invocation-permission-diagnosis).


Partial CI reruns: `.github/workflows/verify.yml` owns producer artifact-ID handoff, immutable attempt evidence and same-run current successful group receipts. `scripts/verify-ci-groups.mjs` retains source/run identity and bounds producer attempts; `verify-api-shards.mjs` retains complete shard/case checks. `verify-quality.mjs` and its rejection tests enforce artifact routing and success-only receipt publication. [Evidence contract](../development.md#partial-ci-reruns-and-evidence).

Diagnostic adapter regression: `verify-probe-diagnostic.py` drives the complete `diagnose` flow through `schema_probe_operator.aws`, mocking only subprocess responses. It enforces the STS/configuration/DryRun sequence, no payload/retry, and sanitized denial output; adapter allowlist mismatches must fail this test.

The [strict screenshot suite](../../tests/visual/pages.spec.js) and [control-state suite](../../tests/visual/controls.spec.js) protect rendered presentation. [Visual configuration](../../playwright.visual.config.js), [receipt verifier](../../scripts/verify-visual.mjs) and [CI workflow](../../.github/workflows/ui-visual.yml) own the approved colour bound, zero differing pixels beyond it, and complete execution. The [development procedure](../development.md#strict-ui-screenshot-regression) separates candidate reference review from verification.

`src/app/ResourceReadiness.js` and `src/hooks/usePendingResource.js` expose account-scoped resource readiness to mounted pages. Each page owns its real loading layout; `SessionDetailsLoading.jsx` shares the session-detail pending structure between deep-link selection and detail retrieval. API remuneration retains values only within the same authorized scope and clears them after definitive access denial.

`tests/visual/video.spec.js` covers23 production recording-dialog states at three viewport sizes, including lower scroll segments, one failure banner and reachable controls. Its `video.fixture.jsx` and `video-preparation.fixture.js` control synthetic request/conversion outcomes only; they do not establish camera or API acceptance. Shared `assert-layout.js` checks horizontal/vertical button text containment, viewport containment,32px semantic-action heights and equal confirmation widths. Deliberately inert navigation and the independently positioned message-count badge are not treated as action-label overflow. `SavingLabel.jsx` owns the shared decorative save spinner and reduced-motion behavior.
