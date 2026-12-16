# Fitfinity API contracts

*Documentation review · 16 December 2026, 13:05 SGT*

Use the [service definitions](../src/services/portalContracts.js) for browser operations and [OpenAPI](../backend/contracts/openapi.json) for HTTP validation. The [business rules](business-rules.md) own eligibility and permissions.

<!-- inventory -->
62 named operations · 209 HTTP operations across 194 paths · 306 schemas
<!-- /inventory -->

## HTTP endpoint index

| Domain | Coverage | Reference |
| --- | --- | --- |
| [Identity and staff](api-contracts/identity-and-staff.md) | Authentication, staff profiles, permissions and approvals | [Routes](api-contracts/identity-and-staff.md#http-operations) |
| [Clients and packages](api-contracts/clients-and-packages.md) | Directory, intake, assignments, purchases, schedules and PDFs | [Routes](api-contracts/clients-and-packages.md#http-operations) |
| [Sessions and media](api-contracts/sessions-and-media.md) | Session changes, exercise planning, signing, recordings and requests | [Routes](api-contracts/sessions-and-media.md#http-operations) |
| [Reporting and operations](api-contracts/reporting-and-operations.md) | Reports, remuneration, messages, content and system health | [Routes](api-contracts/reporting-and-operations.md#http-operations) |

[Service operations](#domain-operation-inventory) · [Shared rules](#transport-authority-and-recovery) · [Schemas](#request-and-response-schema-index) · [Maintenance](#updating-a-contract)

## Transport, authority and recovery

| Concern | Contract owner and interpretation |
| --- | --- |
| Frontend composition | [BR-001](business-rules.md#br-001): asynchronous `load()` / `invoke()` boundary; explicit API/demo mode, no silent fallback. |
| Authentication | OpenAPI security schemes distinguish staff-session cookie, temporary challenge-flow cookie and session-bound `X-CSRF-Token`. Protected domain writes use current server authority; public health/auth routes and flow operations have their declared exceptions. See [auth routes](../backend/app/auth/routes.py) and [OpenAPI configuration](../backend/app/api/openapi.py). |
| Origin and secrets | POST operations declare the configured staff `Origin`; credentials remain server-side. Actual cookie/origin enforcement belongs to [auth security](../backend/app/auth/security.py) and settings. |
| Request bodies | Each domain table links the route to its strict schema. Required/optional/nullable fields, enums, size bounds and UUID/date formats must be read from the exact schema; optional is not equivalent to nullable. Domain validation can be stricter than schema validation. |
| Versions and idempotency | [BR-009–011](business-rules.md#br-009) govern reviewed intent, commit-time authority/version checks, actor-private receipt recovery and conflicts. Required key headers are identified per endpoint below; do not assume every read or authentication call accepts an idempotency key. |
| Errors | [ErrorEnvelope](../backend/app/api/schemas.py) and OpenAPI response codes define safe `error.code`, `error.message`, `error.requestId`. Responses declare server `X-Request-ID` and `Cache-Control: no-store`; missing/foreign records must not leak scope. Per-endpoint error codes remain in the schema and implementation. |
| Approval submissions | A checked Admin requirement returns HTTP202 `ApprovalPending`, not a saved domain record. Original actor/key recovery returns202 while pending, the original domain receipt after approval, or409 `approval_closed` after rejection/cancellation. Downloads/uploads are exempt; library publication is gated at commit. Report authorization projects only persisted report-visible content. Approved report recovery rechecks the content digest; it returns preparation inputs rather than a delivery receipt. The browser requires a separate explicit Share click. Autonomous report authorization is read-only and has no durable mutation receipt; an uncertain attempt checks first and only an explicit retry can repeat that authorization. |
| Media | Upload-intent endpoints and metadata responses are API contracts; signed object transfers use private storage constraints and checksum verification. See [storage owner](../backend/app/media_storage.py) and [ADR-006](architecture/adr.md#adr-006). |
| Acceptance | Evidence owners in the matrix exercise actual isolated PostgreSQL/HTTP and browser persistence. Provider, physical-device and deployment acceptance remain separate. |

**State interpretation.** Reviewed draft → explicit submission → committed result or definitive rejection. Submission with no trustworthy result → unknown, original intent frozen → explicit receipt Check → committed receipt or the operation-specific safe retry decision. Committed receipt → fresh display read; a failed display read stays committed. Changed identity/authority retires private UI and may prevent further recovery without undoing the server commit. This explains the existing [BR-009–011](business-rules.md#persistence-conflicts-and-recovery) and [adapter recovery](../src/services/apiCommand.js); it adds no new state enum or API route. Specific provider/authentication ambiguity must follow its own owner, not the catalogue's receipt rules.

## Negotiated reads and selector projections

`SessionInfo.readCaching` negotiates the scoped read protocol. Enabled clients bootstrap `/api/portal/context` for capabilities, business date, calendar/pay bounds and client-creation eligibility without downloading full Clients/Trainers/Packages. Profile and passive email reads may run concurrently after authenticated identity. Existing full-directory clients remain compatible. Scoped endpoints preserve current session binding, daily-MFA enforcement and role/record authorization; a cache hit never authorizes a write.

`GET /api/portal/catalogue/{resource}` accepts `selection=true` only for active package selection without a subject. This returns the normal bounded ten-row page, ordered by ID ascending to preserve the existing default package choice; catalogue management keeps its own ordering. Exact selected records load through the independently authorized subject query so pagination/search cannot silently replace a draft's selection. The optional `selection` response flag is omitted when false. Exercise selectors use bounded active catalogue pages and share their query identity with warm-up/library reads.

`GET /api/sessions/{session_id}/plan-review?include_catalogue=true` optionally returns `exerciseChoices`, an exact map from saved distinct names to `active`, `inactive` or `custom`. The server classifies all names in one query after checking session authority. Omission preserves the prior review payload. The editable draft uses this classification without sending it as command data; immutable plan-save input and receipt semantics are unchanged.

Browser cache entries are private to the current login and verified authority. Ordinary POST writes fence affected cache entries before and after the response, including ambiguous failures. Read-only trainer-matching/schedule/reactivation/PDF previews do not invalidate business data merely because they use POST. Unknown mutation dependencies remain conservatively invalidated. Only validated new Owner profile saves may advance an exact reviewed cached version; historical receipts never overwrite newer records. Known command families invalidate their affected domains, including query memberships and summaries; unknown commands conservatively invalidate all. This is domain-level dependency tracking, not per-record invalidation for every command. Validated historical media/library receipts invalidate the same affected domains without replaying the original mutation.

## Query structure and local timings

Each domain describes its query and transaction rules. The [historical measurements](journey.md#api-workload-measurements-before-the-walkthrough-fixes) record sample sizes, SQL counts and response times for earlier versions. Recheck with matched roles, data and workloads before using them to assess a change.

## Domain operation inventory

Each connected server row names actual PostgreSQL/HTTP and real-API browser evidence owners. Browser scenarios can cover several operations. Simulator tests supplement these tests; they do not establish persistence. Local execution uses temporary Docker PostgreSQL, synthetic records and a local signed-token Cognito substitute. Real Cognito, restart, physical devices and deployment acceptance remain separate.

| Named operation | Source status | Permission policy | Real API evidence owners |
| --- | --- | --- | --- |
| `ownerService.getProfile` | Connected | Owner self | [backend](../backend/tests/test_owner_profile.py) · [browser](../tests-api/owner-profile.spec.js) |
| `ownerService.saveProfile` | Connected | Owner self, versioned | [backend](../backend/tests/test_owner_profile.py) · [browser](../tests-api/owner-profile.spec.js) |
| `staffService.getAll` | Connected | Owner only | [`test_admin_management.py`](../backend/tests/test_admin_management.py); [`admin-approvals.spec.js`](../tests-api/admin-approvals.spec.js) |
| `staffService.getById` | Connected | Owner only | [`test_admin_management.py`](../backend/tests/test_admin_management.py); [`admin-approvals.spec.js`](../tests-api/admin-approvals.spec.js) |
| `staffService.update` | Connected | Owner only; details, fixed approval policy and lifecycle | [`test_admin_management.py`](../backend/tests/test_admin_management.py); [`admin-approvals.spec.js`](../tests-api/admin-approvals.spec.js) |
| `staffService.createAdmin` | Connected | owner | [`test_admin_api.py`](../backend/tests/test_admin_api.py); [`staff.spec.js`](../tests-api/staff.spec.js) |
| `contentService.save` | Connected | Owner/Admin | [`test_content_api.py`](../backend/tests/test_content_api.py); [`records.spec.js`](../tests-api/records.spec.js) |
| `clientService.getAll` | Connected | authenticated | [`test_directory_api.py`](../backend/tests/test_directory_api.py); [`records.spec.js`](../tests-api/records.spec.js) |
| `clientService.getById` | Connected | authenticated | [`test_directory_api.py`](../backend/tests/test_directory_api.py); [`test_client_notes.py`](../backend/tests/test_client_notes.py); [`records.spec.js`](../tests-api/records.spec.js) |
| `clientService.create` | Connected | Owner/Admin or Trainer with Add and Edit Clients | [`test_client_creation.py`](../backend/tests/test_client_creation.py); [`test_client_matching.py`](../backend/tests/test_client_matching.py); [`records.spec.js`](../tests-api/records.spec.js) |
| `clientService.renewPackage` | Connected | Owner/Admin or eligible Trainer managing their own purchase under BR-038 | [`test_client_renewal_review.py`](../backend/tests/test_client_renewal_review.py); [`test_client_renewal_save.py`](../backend/tests/test_client_renewal_save.py); [`test_purchase_activation.py`](../backend/tests/test_purchase_activation.py); [`records.spec.js`](../tests-api/records.spec.js) |
| `clientService.deactivatePackage` | Connected | Owner/Admin or eligible Trainer managing their own purchase under BR-038 | [backend](../backend/tests/test_package_actions.py); [media](../backend/tests/test_package_media.py); [browser](../tests-api/package-actions.spec.js) |
| `clientService.reactivatePackage` | Connected | Owner/Admin | [`test_package_reactivation_review.py`](../backend/tests/test_package_reactivation_review.py); [`test_package_reactivation_save.py`](../backend/tests/test_package_reactivation_save.py); [`records.spec.js`](../tests-api/records.spec.js) |
| `clientService.deletePackageSessions` | Connected | Owner/Admin or eligible Trainer managing their own purchase under BR-038 | [backend](../backend/tests/test_package_actions.py); [media](../backend/tests/test_package_media.py); [browser](../tests-api/package-actions.spec.js) |
| `clientService.update` | Connected: contacts, optional fields, general health notes and remarks | Owner/Admin and explicitly permitted assigned Trainers can edit contacts. Coaching notes use separate assignment rules. Assessment forms remain Owner/Admin. | [`test_client_details.py`](../backend/tests/test_client_details.py); [`test_client_notes.py`](../backend/tests/test_client_notes.py); [`records.spec.js`](../tests-api/records.spec.js) |
| `clientService.saveAssessment` | Connected | Owner/Admin or eligible assigned Trainer with Add and Edit Clients under BR-004 | [`test_assessment_workflows.py`](../backend/tests/test_assessment_workflows.py); [`records.spec.js`](../tests-api/records.spec.js) |
| `clientService.saveFixedWeeklySchedule` | Connected | Owner/Admin or the current purchase’s assigned active Trainer, including before its start date; private-note eligibility is separate; Trainer approval control enforced server-side | [`test_client_weekly_schedule.py`](../backend/tests/test_client_weekly_schedule.py); [`records.spec.js`](../tests-api/records.spec.js) |
| `clientService.reassignTrainer` | Connected | Owner/Admin only; active client and replacement | [`test_client_assignment_review.py`](../backend/tests/test_client_assignment_review.py); [`test_client_assignment_save.py`](../backend/tests/test_client_assignment_save.py); [`records.spec.js`](../tests-api/records.spec.js) |
| `clientService.recordProgressReportAction` | Connected | Scoped client report access, including retained historical/inactive reads | [backend](../backend/tests/test_progress_reports_api.py); [browser](../tests-api/progress-reports.spec.js) |
| `clientService.progressReportHistory` | Connected | Owner/Admin only | [backend](../backend/tests/test_progress_reports_api.py); [browser](../tests-api/progress-reports.spec.js) |
| `clientService.deactivate` | Connected | Owner/Admin | [`test_client_deactivation_api.py`](../backend/tests/test_client_deactivation_api.py); [`records.spec.js`](../tests-api/records.spec.js) |
| `clientService.reactivate` | Connected; open-session retention | Owner/Admin | [`test_client_reactivation_review.py`](../backend/tests/test_client_reactivation_review.py); [`test_client_reactivation_save.py`](../backend/tests/test_client_reactivation_save.py); [`records.spec.js`](../tests-api/records.spec.js) |
| `trainerService.create` | Connected | Owner/Admin; Owner-only submitted rates, Admin server defaults with no financial projection | [`test_trainer_creation.py`](../backend/tests/test_trainer_creation.py); [`staff.spec.js`](../tests-api/staff.spec.js) |
| `trainerService.saveAvailability` | Connected | active Trainer editing self | [`test_trainer_availability.py`](../backend/tests/test_trainer_availability.py); [`records.spec.js`](../tests-api/records.spec.js) |
| `trainerService.getAll` | Connected | authenticated | [`test_directory_api.py`](../backend/tests/test_directory_api.py); [`records.spec.js`](../tests-api/records.spec.js) |
| `trainerService.getActive` | Connected | authenticated | [`test_directory_api.py`](../backend/tests/test_directory_api.py); [`records.spec.js`](../tests-api/records.spec.js) |
| `trainerService.getById` | Connected | authenticated | [`test_directory_api.py`](../backend/tests/test_directory_api.py); [`records.spec.js`](../tests-api/records.spec.js) |
| `trainerService.isSelectableForAvailability` | Local | authenticated | [directory unit tests](../src/services/apiDirectory.test.js); no HTTP operation |
| `trainerService.update` | Connected | Manager profile/name edits; own active Trainer non-name profile fields; Owner rates; verified email before switching | [profile](../backend/tests/test_trainer_details.py); [rates](../backend/tests/test_trainer_rates.py); [email](../backend/tests/test_email_corrections.py); [browser](../tests-api/email-corrections.spec.js) |
| `trainerService.updateAutonomy` | Connected | Owner/Admin for approval settings. Only the Owner can change client or package grants | [`test_trainer_approvals.py`](../backend/tests/test_trainer_approvals.py); [`records.spec.js`](../tests-api/records.spec.js) |
| `trainerService.deactivate` | Connected | Owner/Admin only; all remaining active-client/purchase sessions require available replacements | [`test_trainer_deactivation.py`](../backend/tests/test_trainer_deactivation.py); [`records.spec.js`](../tests-api/records.spec.js) |
| `trainerService.reactivate` | Connected | Owner/Admin | [`test_trainer_reactivation.py`](../backend/tests/test_trainer_reactivation.py); [`records.spec.js`](../tests-api/records.spec.js) |
| `sessionService.signoff` | Connected | Assigned Trainer captures client or Trainer evidence at or after the scheduled start | [backend](../backend/tests/test_session_signoffs_api.py) · [browser](../tests-api/session-acknowledgements.spec.js) |
| `sessionService.previewPostponement` | Connected | session | [backend](../backend/tests/test_session_postponement_api.py); [browser](../tests-api/session-postponement.spec.js); see Progress |
| `sessionService.postpone` | Connected | session | [backend](../backend/tests/test_session_postponement_api.py); [browser](../tests-api/session-postponement.spec.js); see Progress |
| `sessionService.loadVideo` | Connected | Current scoped reads; Owner/Admin or assigned Trainer writes; final/inactive records read-only | [backend](../backend/tests/test_session_media_api.py); [browser](../tests-api/session-media.spec.js) |
| `sessionService.saveVideo` | Connected | Current scoped reads; Owner/Admin or assigned Trainer writes; final/inactive records read-only | [backend](../backend/tests/test_session_media_api.py); [browser](../tests-api/session-media.spec.js) |
| `sessionService.removeVideo` | Connected | Current scoped reads; Owner/Admin or assigned Trainer writes; final/inactive records read-only | [backend](../backend/tests/test_session_media_api.py); [browser](../tests-api/session-media.spec.js) |
| `sessionService.updateDetails` | Connected | operationsSession | [backend](../backend/tests/test_session_booking_api.py); [browser](../tests-api/session-booking.spec.js); see Progress |
| `sessionService.requestTimeChange` | Connected | Current assigned active Trainer; server approval policy | [backend](../backend/tests/test_session_changes_api.py); [browser](../tests-api/session-changes.spec.js); see Progress |
| `sessionService.requestTrainerChange` | Connected | Current assigned active Trainer; active replacement and server approval policy | [backend](../backend/tests/test_session_changes_api.py); [browser](../tests-api/session-changes.spec.js); see Progress |
| `sessionService.saveExercisePlan` | Connected | Owner/Admin or current assigned active Trainer; active editable session. Send an explicit empty `items` array to clear an existing plan | [backend](../backend/tests/test_session_plans_api.py); [browser](../tests-api/session-plans.spec.js) |
| `sessionService.previousPlanFor` | Connected | Current assigned Trainer or operations; reviewed source/target scope | [backend](../backend/tests/test_previous_session_plan_api.py); [browser](../tests-api/previous-plan.spec.js) |
| `sessionService.copyPreviousPlan` | Connected | Current assigned Trainer or operations; reviewed source/target scope | [backend](../backend/tests/test_previous_session_plan_api.py); [browser](../tests-api/previous-plan.spec.js) |
| `sessionService.saveOutcome` | Connected | Owner/Admin or currently assigned active Trainer; terminal ad-hoc cover stays read-only | [backend](../backend/tests/test_session_outcomes_api.py); [browser](../tests-api/session-outcomes.spec.js) |
| `sessionService.saveClientSummary` | Connected | Owner/Admin or current assigned active Trainer; terminal cover read-only | [backend](../backend/tests/test_session_summaries_api.py); [browser](../tests-api/session-summaries.spec.js) |
| `sessionService.markWhatsAppOpened` | Connected | Current assigned Trainer or Owner/Admin; active client/purchase; training date reached | [backend](../backend/tests/test_session_handoffs_api.py); [browser](../tests-api/session-handoffs.spec.js); opening compatibility only, no delivery claim |
| `sessionService.acknowledge` | Connected | Current assigned Trainer or operations; terminal cover read-only | [backend](../backend/tests/test_session_acknowledgements_api.py); [browser](../tests-api/session-acknowledgements.spec.js) |
| `packageService.save` | Connected | operations | [`test_package_api.py`](../backend/tests/test_package_api.py); [`persistence.spec.js`](../tests-api/persistence.spec.js) |
| `exerciseLibraryService.loadMedia` | Connected | authenticated | [backend](../backend/tests/test_exercise_library_api.py); [storage](../backend/tests/test_media_storage.py); [browser](../tests-api/exercise-library.spec.js) |
| `exerciseLibraryService.getAll` | Connected | authenticated | [backend](../backend/tests/test_exercise_library_api.py); [storage](../backend/tests/test_media_storage.py); [browser](../tests-api/exercise-library.spec.js) |
| `exerciseLibraryService.save` | Connected | operations | [backend](../backend/tests/test_exercise_library_api.py); [storage](../backend/tests/test_media_storage.py); [browser](../tests-api/exercise-library.spec.js) |
| `messageService.dismissRenewal` | Connected | visible renewal; Owner/Admin or current assigned Trainer | [`test_renewal_dismissal_api.py`](../backend/tests/test_renewal_dismissal_api.py); [`records.spec.js`](../tests-api/records.spec.js) |
| `messageService.undo` | Connected | Visible original change; Owner/Admin or original active Trainer with current scope. After an interrupted response, Check Undo reads the original private receipt only, even if the inbox already shows Undone. | [backend](../backend/tests/test_session_undo_api.py); [resilience](../backend/tests/test_session_undo_resilience.py); [browser](../tests-api/session-undo.spec.js) |
| `messageService.markRead` | Connected | current message visibility; independent recipient state | [`test_message_api.py`](../backend/tests/test_message_api.py); [`records.spec.js`](../tests-api/records.spec.js) |
| `messageService.markUnread` | Connected | current message visibility; independent recipient state | [`test_message_api.py`](../backend/tests/test_message_api.py); [`records.spec.js`](../tests-api/records.spec.js) |
| `requestService.resolve` | Connected | Owner/Admin; atomic current-state approval or rejection | [`test_request_resolution.py`](../backend/tests/test_request_resolution.py); [`request-resolution.spec.js`](../tests-api/request-resolution.spec.js) |
| `requestService.cancel` | Connected | active requesting Trainer | [`test_request_cancellation.py`](../backend/tests/test_request_cancellation.py); [`records.spec.js`](../tests-api/records.spec.js) |
| `remunerationService.list` | Connected | Owner all Trainers; Trainer self only; Admin forbidden | [backend](../backend/tests/test_remuneration_api.py); [browser](../tests-api/remuneration.spec.js) |
| `remunerationService.detail` | Connected | Owner all Trainers; Trainer self only; Admin forbidden | [backend](../backend/tests/test_remuneration_api.py); [browser](../tests-api/remuneration.spec.js) |
| `remunerationService.approve` | Connected | Owner only. A reviewed trainer can be approved as soon as all eligible sessions are complete. Approval is immutable and recovery is private. | [backend](../backend/tests/test_remuneration_api.py); [browser](../tests-api/remuneration.spec.js) |
| `remunerationService.approveAll` | Connected | Owner only. Review the full ready cycle and submit all outstanding revisions together. Recover the batch with the original actor and request key. | [API and persistence](../backend/tests/test_remuneration_api.py) |

Operations means Owner/Admin. Assigned-client edits require current assignment; historical report access is a separate read permission. Assigned-trainer edits require self or operations access. Session commands require the current assigned Trainer or operations access; direct booking-detail edits require operations access. Finer domain validators remain mandatory.

## Request and response schema index

Each link opens the definition in the [generated contract](../backend/contracts/openapi.json). A dash means no required properties. Check optional fields, unions, validation and defaults in the definition.

<details>
<summary>Browse all schemas alphabetically</summary>

<!-- schemas -->
| Schema | Required fields |
| --- | --- |
| [AcknowledgementReview](../backend/contracts/openapi.json#L4) | `sessionId`, `version`, `expected`, `previousMethod`, `used`, `total` |
| [AcknowledgementSaved](../backend/contracts/openapi.json#L62) | `sessionId`, `version`, `acknowledgementId`, `method`, `sequence`, `used`, `savedAt` |
| [AdminContact](../backend/contracts/openapi.json#L113) | `id`, `phone_country_code`, `phone_number`, `birthday`, `gender` |
| [AdminCreated](../backend/contracts/openapi.json#L149) | `id`, `name`, `email`, `role`, `invitation` |
| [AdminDecision](../backend/contracts/openapi.json#L191) | `expectedVersion`, `decision` |
| [AdminDetails](../backend/contracts/openapi.json#L216) | `id`, `version`, `status`, `details`, `approvalNeeded` |
| [AdminPage](../backend/contracts/openapi.json#L263) | `identity`, `page`, `pageCount`, `total`, `query`, `status`, `gender`, `items` |
| [AdminRequestView](../backend/contracts/openapi.json#L322) | `id`, `version`, `actorId`, `actorName`, `operation`, `area`, `body`, `status`, `createdAt`, `resolvedAt`, `resolvedBy` |
| [AdminUpdate](../backend/contracts/openapi.json#L412) | `expectedVersion`, `operation` |
| [ApprovalControls](../backend/contracts/openapi.json#L462) | `availability`, `sessionTime`, `trainerReassignment`, `fixedWeeklySchedule`, `addClient` |
| [ApprovalPage](../backend/contracts/openapi.json#L501) | `identity`, `page`, `pageCount`, `total`, `subject`, `items` |
| [ApprovalPending](../backend/contracts/openapi.json#L553) | `requestId` |
| [ApprovalState](../backend/contracts/openapi.json#L580) | `id`, `version`, `approvalNeeded` |
| [ApproveBatch](../backend/contracts/openapi.json#L605) | `reviews` |
| [ApprovePay](../backend/contracts/openapi.json#L627) | `revision` |
| [AssessmentRevision](../backend/contracts/openapi.json#L642) | `id`, `assessment_id`, `revision`, `previous_revision`, `form_id`, `form_version`, `status`, `event`, `assessment_date`, `assessor_id`, `assessor_name`, `client_name`, `client_birthday`, `answers`, `actor_id`, `actor_name`, `reason`, `created_at` |
| [AssignmentChoice](../backend/contracts/openapi.json#L786) | `id`, `name`, `version`, `error` |
| [AssignmentHistory](../backend/contracts/openapi.json#L823) | `id`, `at`, `actor`, `previous`, `replacement` |
| [AssignmentPurchase](../backend/contracts/openapi.json#L856) | `id`, `version`, `trainerId`, `name` |
| [AssignmentRead](../backend/contracts/openapi.json#L887) | `id`, `oldTrainerId`, `newTrainerId`, `recordedBy`, `recordedAt`, `reason`, `requestId`, `requestedBy` |
| [AssignmentReview](../backend/contracts/openapi.json#L953) | `id`, `version`, `name`, `expected`, `current`, `purchases`, `sessions`, `choices`, `history` |
| [AssignmentSession](../backend/contracts/openapi.json#L1020) | `id`, `version`, `trainerId`, `purchaseId`, `scheduleState`, `date`, `startsAt`, `endsAt` |
| [AssignmentState](../backend/contracts/openapi.json#L1098) | `id`, `version`, `trainerId`, `eventId` |
| [AssignmentTrainer](../backend/contracts/openapi.json#L1130) | `id`, `name` |
| [AttributionRead](../backend/contracts/openapi.json#L1150) | `sessionId`, `originalState`, `original`, `assigned`, `performedBy`, `history` |
| [AuthChallenge](../backend/contracts/openapi.json#L1208) | `challenge`, `expiresAt` |
| [AuthPolicy](../backend/contracts/openapi.json#L1244) | `password`, `mfa`, `recovery` |
| [AvailabilityState](../backend/contracts/openapi.json#L1272) | `outcome`, `trainer`, `requestId` |
| [AvailabilityTrainer](../backend/contracts/openapi.json#L1307) | `id`, `version` |
| [AvailabilityWindow](../backend/contracts/openapi.json#L1328) | `weekday`, `startsAt`, `endsAt` |
| [BookingPosition](../backend/contracts/openapi.json#L1356) | `id`, `version`, `sessionNumber`, `scheduleState`, `date`, `startsAt`, `endsAt`, `trainerId`, `slotId` |
| [BookingSavedVersion](../backend/contracts/openapi.json#L1452) | `id`, `version` |
| [BookingTrainer](../backend/contracts/openapi.json#L1472) | `id`, `version`, `name` |
| [CalendarSession](../backend/contracts/openapi.json#L1497) | `readAccess`, `id`, `version`, `clientId`, `purchaseId`, `trainerId`, `scheduleState`, `sessionNumber`, `date`, `startsAt`, `endsAt`, `status` |
| [CancelRequest](../backend/contracts/openapi.json#L1614) | `expectedVersion` |
| [CancellationState](../backend/contracts/openapi.json#L1629) | `id`, `version`, `at`, `by` |
| [Catalogue](../backend/contracts/openapi.json#L1666) | `items` |
| [CataloguePage](../backend/contracts/openapi.json#L1690) | `identity`, `resource`, `subject`, `page`, `pageCount`, `total`, `query`, `status`, `category`, `categories`, `items` |
| [Challenge](../backend/contracts/openapi.json#L1794) | — |
| [ChangePassword](../backend/contracts/openapi.json#L1829) | `currentPassword`, `newPassword` |
| [ChangeTime](../backend/contracts/openapi.json#L1856) | `expected`, `date`, `startsAt`, `endsAt` |
| [ChangeTrainer](../backend/contracts/openapi.json#L1889) | `expected`, `trainerId` |
| [ClientAssessmentRecords](../backend/contracts/openapi.json#L1910) | `id`, `version`, `businessDate`, `people` |
| [ClientDetail](../backend/contracts/openapi.json#L1944) | `id`, `version`, `name`, `kind`, `status`, `trainer_id`, `people` |
| [ClientDetailState](../backend/contracts/openapi.json#L2008) | `id`, `version`, `people` |
| [ClientOnboardingPolicy](../backend/contracts/openapi.json#L2036) | — |
| [ClientProgress](../backend/contracts/openapi.json#L2109) | `clientId`, `exercises` |
| [ClientReactivationReview](../backend/contracts/openapi.json#L2149) | `id`, `version`, `name`, `expected`, `purchaseIds`, `rows`, `packageError` |
| [ClientReactivationState](../backend/contracts/openapi.json#L2208) | `id`, `version` |
| [ClientRenewalState](../backend/contracts/openapi.json#L2235) | `id`, `version`, `purchaseId` |
| [ClientSummary](../backend/contracts/openapi.json#L2262) | `id`, `version`, `name`, `kind`, `status`, `trainer_id` |
| [ClientWeeklyPreview](../backend/contracts/openapi.json#L2318) | `expected`, `outcome`, `updatedSessions` |
| [ClientWeeklyReview](../backend/contracts/openapi.json#L2346) | `id`, `version`, `name`, `purchaseId`, `purchaseVersion`, `trainerId`, `trainerVersion`, `outcome`, `expected`, `slots`, `sessions` |
| [ClientWeeklySession](../backend/contracts/openapi.json#L2424) | `id`, `version`, `trainerId`, `date`, `startsAt`, `endsAt`, `slotId` |
| [ClientWeeklySlot](../backend/contracts/openapi.json#L2479) | `id`, `weekday`, `startsAt`, `endsAt` |
| [ClientWeeklyState](../backend/contracts/openapi.json#L2513) | `outcome`, `client`, `requestId`, `updatedSessions` |
| [ContentDraft](../backend/contracts/openapi.json#L2553) | `key`, `title`, `body`, `status` |
| [ContentPage](../backend/contracts/openapi.json#L2593) | `identity`, `subject`, `page`, `pageCount`, `total`, `query`, `status`, `items` |
| [ContentState](../backend/contracts/openapi.json#L2668) | `key`, `title`, `body`, `status`, `id`, `version`, `created_at`, `updated_at` |
| [ContentSummary](../backend/contracts/openapi.json#L2732) | `id`, `version`, `key`, `title`, `status`, `created_at`, `updated_at` |
| [CopyPlan](../backend/contracts/openapi.json#L2785) | `expected`, `sourceId`, `sourceExpected` |
| [CreateClient](../backend/contracts/openapi.json#L2812) | `type`, `people`, `remarks` |
| [CreatedClient](../backend/contracts/openapi.json#L2941) | `id`, `version`, `purchaseId` |
| [CyclePage](../backend/contracts/openapi.json#L2974) | `identity`, `businessDate`, `total`, `page`, `pageCount`, `items` |
| [CycleSummary](../backend/contracts/openapi.json#L3018) | `key`, `cycle`, `isCurrent`, `totals` |
| [DailyMfaCode](../backend/contracts/openapi.json#L3045) | `code`, `requestId` |
| [DailyMfaEnrollment](../backend/contracts/openapi.json#L3069) | `secretCode`, `provisioningUri`, `expiresAt` |
| [DailyMfaState](../backend/contracts/openapi.json#L3094) | `serverTime`, `state`, `nextCheckAt` |
| [DailyMfaVerified](../backend/contracts/openapi.json#L3132) | `verifiedAt` |
| [DeactivateClient](../backend/contracts/openapi.json#L3147) | `expectedVersion`, `expectedTrainerId`, `purchases` |
| [DeactivationReview](../backend/contracts/openapi.json#L3184) | `id`, `version`, `name`, `trainerId`, `purchases` |
| [DeactivationState](../backend/contracts/openapi.json#L3232) | `id`, `version` |
| [DirectoryChoice](../backend/contracts/openapi.json#L3259) | `id`, `name` |
| [DirectoryClient](../backend/contracts/openapi.json#L3279) | `id`, `version`, `name`, `kind`, `status`, `trainer_id`, `gender_preference`, `remarks`, `people`, `purchases` |
| [DirectoryPackage](../backend/contracts/openapi.json#L3404) | `id`, `version`, `revision`, `status`, `name`, `total_sessions`, `validity_days` |
| [DirectoryPage](../backend/contracts/openapi.json#L3453) | `identity`, `resource`, `subject`, `page`, `pageCount`, `total`, `query`, `status`, `kind`, `gender`, `trainer`, `trainerChoices`, `typeChoices`, `value` |
| [DirectoryPerson](../backend/contracts/openapi.json#L3614) | `id`, `version`, `position`, `name`, `birthday`, `email`, `phone_country_code`, `phone_number`, `gender`, `emergency_name`, `emergency_relationship`, `emergency_country_code`, `emergency_number` |
| [DirectoryPurchase](../backend/contracts/openapi.json#L3697) | `id`, `version`, `template_id`, `template_revision`, `name`, `total_sessions`, `validity_days`, `sessions_per_week`, `free_gym`, `start_date`, `end_date`, `purchased_trainer_id`, `trainer_name`, `trainer_id`, `status`, `stage`, `used`, `schedule` |
| [DirectoryResponse](../backend/contracts/openapi.json#L3826) | `identity`, `resource`, `subject`, `page`, `pageCount`, `total`, `query`, `status`, `kind`, `gender`, `trainer`, `trainerChoices`, `typeChoices`, `value` |
| [DirectoryScope](../backend/contracts/openapi.json#L4001) | `coachingNotes`, `personalWrite`, `personalNameWrite`, `rates`, `ownAvailability`, `authority` |
| [DirectorySlot](../backend/contracts/openapi.json#L4041) | `id`, `weekday`, `starts_at`, `ends_at` |
| [DirectorySnapshot](../backend/contracts/openapi.json#L4073) | `serverAt`, `businessDate`, `timeZone`, `packagePolicy`, `trainerOnboardingPolicy`, `schemaVersion`, `viewerId`, `clients`, `trainers`, `packages` |
| [DirectoryTrainer](../backend/contracts/openapi.json#L4408) | `id`, `version`, `name`, `status`, `email`, `phone_country_code`, `phone_number`, `birthday`, `gender`, `trainer_type`, `qualifications`, `public_profile`, `approve_availability`, `approve_session_time`, `approve_session_trainer`, `approve_weekly_schedule`, `availability`, `peak_rate_cents`, `off_peak_rate_cents` |
| [DismissRenewal](../backend/contracts/openapi.json#L4548) | `expectedClientVersion` |
| [DismissalActor](../backend/contracts/openapi.json#L4563) | `id`, `name` |
| [DismissalEvidence](../backend/contracts/openapi.json#L4583) | `at`, `by` |
| [EmailCode](../backend/contracts/openapi.json#L4602) | `code` |
| [EmailQueued](../backend/contracts/openapi.json#L4620) | `requestId`, `queued` |
| [EmailReport](../backend/contracts/openapi.json#L4640) | `kind`, `targetId`, `purchaseId`, `expected` |
| [EmailRequest](../backend/contracts/openapi.json#L4690) | `expectedVersion`, `email` |
| [EmailReview](../backend/contracts/openapi.json#L4724) | `expected`, `recipients` |
| [EmailState](../backend/contracts/openapi.json#L4746) | `id`, `email`, `state` |
| [Emergency](../backend/contracts/openapi.json#L4784) | `countryCode`, `number`, `name`, `relationship` |
| [ErrorDetail](../backend/contracts/openapi.json#L4838) | `code`, `message`, `requestId` |
| [ErrorEnvelope](../backend/contracts/openapi.json#L4862) | `error` |
| [ExerciseSummary](../backend/contracts/openapi.json#L4875) | `id`, `name`, `category`, `status`, `version`, `mediaType` |
| [ForgotPassword](../backend/contracts/openapi.json#L4926) | `email` |
| [FormDefinition](../backend/contracts/openapi.json#L4942) | `form_id`, `version`, `title`, `source_filename`, `source_sha256`, `layout_release`, `layout_sha256`, `definition` |
| [HandoffReview](../backend/contracts/openapi.json#L4992) | `sessionId`, `version`, `expected`, `whatsappOpenedAt`, `whatsappOpenCount` |
| [HandoffSaved](../backend/contracts/openapi.json#L5035) | `sessionId`, `version`, `whatsappOpenedAt`, `whatsappOpenCount` |
| [HomeSummary](../backend/contracts/openapi.json#L5066) | `identity`, `observedAt`, `unread`, `renewalCount`, `approvalCount`, `renewals` |
| [InboxPage](../backend/contracts/openapi.json#L5112) | `identity`, `observedAt`, `subject`, `page`, `pageCount`, `total`, `unread`, `category`, `query`, `start`, `end`, `items`, `context` |
| [InitialAssessment](../backend/contracts/openapi.json#L5232) | `formId`, `formVersion`, `assessmentDate`, `answers` |
| [InitialRead](../backend/contracts/openapi.json#L5264) | `context`, `profile`, `email`, `summary`, `weeks`, `sessions`, `clients`, `trainers`, `pay`, `packages`, `exercises`, `exerciseDetails`, `contentDetails`, `admins`, `inbox`, `approvals`, `content` |
| [Input](../backend/contracts/openapi.json#L5416) | — |
| [LibraryExercise](../backend/contracts/openapi.json#L5422) | `id`, `name`, `category`, `description`, `status`, `version`, `createdAt`, `updatedAt`, `media` |
| [LibraryIntentView](../backend/contracts/openapi.json#L5489) | `key`, `state`, `uploadUntil`, `result` |
| [LibraryMedia](../backend/contracts/openapi.json#L5531) | `id`, `name`, `type`, `size` |
| [Live](../backend/contracts/openapi.json#L5561) | `status` |
| [MFAPolicy](../backend/contracts/openapi.json#L5576) | `required`, `method` |
| [MarkHandoff](../backend/contracts/openapi.json#L5597) | `expected` |
| [MatchRequest](../backend/contracts/openapi.json#L5612) | `packageId`, `packageVersion`, `startDate`, `sessionsPerWeek`, `genderPreference`, `clientPreferences` |
| [MatchResult](../backend/contracts/openapi.json#L5673) | `matches` |
| [MatchedSlot](../backend/contracts/openapi.json#L5690) | `day`, `from`, `to` |
| [Measurement](../backend/contracts/openapi.json#L5725) | `id`, `loadKg`, `reps`, `sets` |
| [MediaReadCheck](../backend/contracts/openapi.json#L5769) | `valid` |
| [MessageContext](../backend/contracts/openapi.json#L5784) | `links`, `renewalClientVersion`, `canDismissRenewal` |
| [MessageLink](../backend/contracts/openapi.json#L5818) | `type`, `id`, `label` |
| [MessageReadState](../backend/contracts/openapi.json#L5851) | `id`, `version`, `read`, `readAt` |
| [MessageRequest](../backend/contracts/openapi.json#L5890) | `id`, `version`, `kind`, `status`, `trainer_id`, `client_id`, `purchase_id`, `session_id`, `expected_version`, `replacement_trainer_id`, `old_date`, `old_start`, `old_end`, `new_date`, `new_start`, `new_end`, `resolved_at`, `resolution_note`, `slots` |
| [MessageRequestSlot](../backend/contracts/openapi.json#L6111) | `side`, `slot_identity`, `weekday`, `starts_at`, `ends_at` |
| [MessageUndoEvidence](../backend/contracts/openapi.json#L6154) | `id`, `count`, `expiresAt`, `status` |
| [NewAdmin](../backend/contracts/openapi.json#L6210) | `name`, `email`, `phone_country_code`, `phone_number`, `birthday`, `gender` |
| [NewAssessment](../backend/contracts/openapi.json#L6263) | `formId`, `formVersion`, `expectedPersonVersion`, `answers` |
| [NewPerson](../backend/contracts/openapi.json#L6355) | `name`, `phone`, `birthday`, `gender`, `emergencyContact`, `healthNotes`, `assessments` |
| [NewTrainer](../backend/contracts/openapi.json#L6417) | `name`, `email`, `phone_country_code`, `phone_number`, `birthday`, `gender`, `trainerType`, `qualifications`, `publicProfile`, `slots`, `approvalNeeded` |
| [NotePatch](../backend/contracts/openapi.json#L6515) | — |
| [NoteState](../backend/contracts/openapi.json#L6546) | `id`, `version` |
| [NoteView](../backend/contracts/openapi.json#L6566) | `id`, `version`, `remarks`, `healthNotes`, `people` |
| [OnboardingAvailability](../backend/contracts/openapi.json#L6604) | — |
| [OperationalTrainer](../backend/contracts/openapi.json#L6623) | `id`, `version`, `name`, `status`, `email`, `phone_country_code`, `phone_number`, `birthday`, `gender`, `trainer_type`, `qualifications`, `public_profile`, `approve_availability`, `approve_session_time`, `approve_session_trainer`, `approve_weekly_schedule`, `availability` |
| [OriginalLibraryAction](../backend/contracts/openapi.json#L6753) | — |
| [OutcomeReview](../backend/contracts/openapi.json#L6760) | `sessionId`, `version`, `expected`, `durationMinutes`, `trainerComments`, `rows`, `draftRows` |
| [OutcomeRow](../backend/contracts/openapi.json#L6811) | `id`, `resultId`, `planItemId`, `name`, `loadKg`, `reps`, `sets` |
| [OutcomeSaved](../backend/contracts/openapi.json#L6893) | `sessionId`, `version`, `durationMinutes`, `trainerComments`, `rows`, `savedAt` |
| [OwnerApprovalDefaults](../backend/contracts/openapi.json#L6937) | — |
| [OwnerTrainerOnboardingPolicy](../backend/contracts/openapi.json#L6980) | — |
| [PackageActionReview](../backend/contracts/openapi.json#L6996) | `clientId`, `clientVersion`, `purchaseId`, `purchaseVersion`, `name`, `status`, `operation`, `expected`, `eligible` |
| [PackageActionState](../backend/contracts/openapi.json#L7063) | `id`, `clientId`, `purchaseId`, `purchaseVersion`, `status`, `deletedSessionIds`, `messageId`, `undoUntil` |
| [PackageDraft](../backend/contracts/openapi.json#L7139) | `name`, `total`, `status` |
| [PackagePolicy](../backend/contracts/openapi.json#L7184) | — |
| [PackageReactivationReview](../backend/contracts/openapi.json#L7215) | `id`, `version`, `name`, `expected`, `purchaseIds`, `rows`, `packageError`, `packageId` |
| [PackageReactivationState](../backend/contracts/openapi.json#L7280) | `id`, `version`, `packageId` |
| [PackageUndoReview](../backend/contracts/openapi.json#L7313) | `id`, `messageId`, `clientId`, `purchaseId`, `expected`, `expiresAt`, `sessions` |
| [PackageUndoState](../backend/contracts/openapi.json#L7365) | `id`, `undoneAt` |
| [Page_AssessmentRevision_](../backend/contracts/openapi.json#L7392) | `items`, `limit`, `offset`, `hasMore` |
| [Page_ClientSummary_](../backend/contracts/openapi.json#L7424) | `items`, `limit`, `offset`, `hasMore` |
| [Page_FormDefinition_](../backend/contracts/openapi.json#L7456) | `items`, `limit`, `offset`, `hasMore` |
| [Page_SessionSummary_](../backend/contracts/openapi.json#L7488) | `items`, `limit`, `offset`, `hasMore` |
| [Page_TrainerSummary_](../backend/contracts/openapi.json#L7520) | `items`, `limit`, `offset`, `hasMore` |
| [PasswordChanged](../backend/contracts/openapi.json#L7552) | `passwordChanged`, `signedOut` |
| [PasswordPolicy](../backend/contracts/openapi.json#L7573) | `minimumLength`, `maximumLength`, `spacesAllowed`, `requiresCharacterMix`, `scheduledRotation` |
| [PasswordReset](../backend/contracts/openapi.json#L7612) | `passwordReset`, `signedOut` |
| [PayCycle](../backend/contracts/openapi.json#L7633) | `key`, `start`, `end`, `payout` |
| [PayOverview](../backend/contracts/openapi.json#L7665) | `identity`, `businessDate`, `cycle`, `isCurrent`, `totals`, `totalTrainers`, `page`, `pageCount`, `trainers` |
| [PayRecord](../backend/contracts/openapi.json#L7722) | `cycle`, `trainerId`, `trainerName`, `rows`, `sessions`, `totalSessions`, `minutes`, `amountCents`, `reviewCount`, `closed`, `status`, `revision` |
| [PayRow](../backend/contracts/openapi.json#L7840) | `sessionId`, `source`, `clientId`, `clientName`, `clientType`, `date`, `from`, `to`, `durationMinutes`, `status`, `billable`, `band`, `amountCents`, `issues` |
| [PaySaved](../backend/contracts/openapi.json#L7940) | `id`, `trainerId`, `cycle`, `revision`, `approvedAt` |
| [PaySummary](../backend/contracts/openapi.json#L7977) | `trainerId`, `trainerName`, `sessions`, `totalSessions`, `minutes`, `amountCents`, `reviewCount`, `status`, `changed` |
| [PayTotals](../backend/contracts/openapi.json#L8031) | `sessions`, `minutes`, `amountCents`, `anyReview` |
| [PayView](../backend/contracts/openapi.json#L8060) | `key`, `cycle`, `isCurrent`, `trainers` |
| [PdfExportBody](../backend/contracts/openapi.json#L8091) | `expectedPersonVersion` |
| [PdfExportResult](../backend/contracts/openapi.json#L8106) | `exportId`, `files` |
| [PdfFile](../backend/contracts/openapi.json#L8129) | `filename`, `content` |
| [PdfImportBody](../backend/contracts/openapi.json#L8153) | `files`, `expected` |
| [PdfImportResult](../backend/contracts/openapi.json#L8178) | `importId`, `saved`, `retained` |
| [PdfOriginalPage](../backend/contracts/openapi.json#L8209) | `items`, `offset`, `hasMore` |
| [PdfOriginalSummary](../backend/contracts/openapi.json#L8236) | `id`, `filename`, `createdAt` |
| [PdfReviewBody](../backend/contracts/openapi.json#L8262) | `files` |
| [PdfReviewResult](../backend/contracts/openapi.json#L8281) | `expected`, `rows` |
| [PdfReviewRow](../backend/contracts/openapi.json#L8304) | `filename`, `formId`, `title`, `status`, `changes`, `reason` |
| [PendingEmail](../backend/contracts/openapi.json#L8361) | `change` |
| [PersonAssessmentRecords](../backend/contracts/openapi.json#L8381) | `id`, `version`, `records` |
| [PersonDetails](../backend/contracts/openapi.json#L8409) | `id`, `expectedVersion`, `name`, `email`, `birthday`, `gender`, `phone`, `emergencyContact` |
| [PersonNote](../backend/contracts/openapi.json#L8488) | `id`, `version`, `healthNotes` |
| [PersonSummary](../backend/contracts/openapi.json#L8513) | `id`, `version`, `position`, `name`, `birthday` |
| [PersonVersion](../backend/contracts/openapi.json#L8556) | `id`, `version` |
| [PersonalMessage](../backend/contracts/openapi.json#L8576) | `id`, `version`, `read`, `readAt`, `recipientUserId`, `kind`, `title`, `body`, `createdAt`, `actorId`, `actorName`, `clientId`, `purchaseId`, `sessionId`, `trainerId`, `requestId`, `exerciseId`, `packageId`, `contentId`, `remunerationCycle`, `request`, `renewalStatus`, `renewalDismissal` |
| [Phone](../backend/contracts/openapi.json#L8830) | `countryCode`, `number` |
| [PlanCopied](../backend/contracts/openapi.json#L8862) | `sessionId`, `version`, `items`, `savedAt`, `copiedFromSessionId` |
| [PlanDetail](../backend/contracts/openapi.json#L8902) | `id`, `value` |
| [PlanItem](../backend/contracts/openapi.json#L8925) | `id`, `name`, `weight`, `reps`, `rounds`, `rest`, `customDetails` |
| [PlanReview](../backend/contracts/openapi.json#L8981) | `sessionId`, `version`, `expected`, `items` |
| [PlanSaved](../backend/contracts/openapi.json#L9033) | `sessionId`, `version`, `items`, `savedAt` |
| [PortalContext](../backend/contracts/openapi.json#L9067) | `serverAt`, `businessDate`, `timeZone`, `packagePolicy`, `trainerOnboardingPolicy`, `identity`, `canAddClient`, `canManagePackages` |
| [PostponeSession](../backend/contracts/openapi.json#L9399) | `expected` |
| [PostponementReview](../backend/contracts/openapi.json#L9414) | `id`, `version`, `expected`, `outcome`, `session` |
| [PostponementState](../backend/contracts/openapi.json#L9452) | `outcome`, `session`, `requestId`, `messageId`, `changedPositions` |
| [Preference](../backend/contracts/openapi.json#L9498) | `days`, `from`, `to` |
| [PreparedRecord](../backend/contracts/openapi.json#L9538) | `profile` |
| [PreparedSessionPage](../backend/contracts/openapi.json#L9615) | `identity`, `page`, `pageCount`, `total`, `query`, `period`, `status`, `start`, `end`, `businessDate`, `value` |
| [PreviousPlan](../backend/contracts/openapi.json#L9734) | `target`, `source` |
| [PreviousSource](../backend/contracts/openapi.json#L9758) | `sessionId`, `version`, `expected`, `items`, `date`, `startsAt` |
| [ProfileSave](../backend/contracts/openapi.json#L9822) | `expectedVersion`, `details` |
| [ProfileView](../backend/contracts/openapi.json#L9841) | `id`, `version`, `name`, `email`, `phone_country_code`, `phone_number`, `birthday`, `gender` |
| [ProgressExercise](../backend/contracts/openapi.json#L9891) | `id`, `name`, `points` |
| [ProgressPoint](../backend/contracts/openapi.json#L9919) | `id`, `sessionId`, `packageId`, `date`, `load`, `reps`, `sets` |
| [PurchaseLabel](../backend/contracts/openapi.json#L9967) | `id`, `version`, `status`, `name` |
| [PurchaseReview](../backend/contracts/openapi.json#L10002) | `id`, `version`, `status` |
| [RateState](../backend/contracts/openapi.json#L10032) | `id`, `version` |
| [RateValues](../backend/contracts/openapi.json#L10053) | `peak`, `offPeak` |
| [ReactivateTrainer](../backend/contracts/openapi.json#L10076) | `expectedVersion`, `expectedAccountId`, `expectedAccountVersion` |
| [ReactivationDates](../backend/contracts/openapi.json#L10117) | `expected`, `dates` |
| [ReactivationReview](../backend/contracts/openapi.json#L10145) | `id`, `version`, `accountId`, `accountVersion` |
| [ReactivationState](../backend/contracts/openapi.json#L10192) | `id`, `version` |
| [ReadLease](../backend/contracts/openapi.json#L10219) | `url`, `sha256`, `size`, `type`, `version` |
| [Ready](../backend/contracts/openapi.json#L10253) | `status` |
| [Recipient](../backend/contracts/openapi.json#L10268) | `name`, `email` |
| [RecordingIntent](../backend/contracts/openapi.json#L10287) | `key`, `state`, `uploadUntil`, `result` |
| [RecordingMedia](../backend/contracts/openapi.json#L10329) | `id`, `name`, `type`, `size`, `attachedAt`, `expiresAt` |
| [RecordingReadLease](../backend/contracts/openapi.json#L10371) | `url`, `sha256`, `size`, `type`, `version`, `assetId` |
| [RecordingReview](../backend/contracts/openapi.json#L10411) | `sessionId`, `exerciseId`, `version`, `expected`, `media` |
| [RecordingSaved](../backend/contracts/openapi.json#L10453) | `sessionId`, `exerciseId`, `version`, `savedAt`, `media` |
| [RecordingUpload](../backend/contracts/openapi.json#L10496) | `name`, `type`, `size`, `sha256` |
| [RecoveryStarted](../backend/contracts/openapi.json#L10535) | `message` |
| [Refreshed](../backend/contracts/openapi.json#L10549) | `refreshed`, `accessExpiresAt`, `expiresAt` |
| [RenewPackage](../backend/contracts/openapi.json#L10576) | `packageId`, `packageVersion`, `startDate`, `sessionsPerWeek`, `genderPreference`, `clientPreferences`, `expected`, `trainerId`, `trainerVersion`, `fixedWeeklySchedule` |
| [RenewalMatchRequest](../backend/contracts/openapi.json#L10658) | `packageId`, `packageVersion`, `startDate`, `sessionsPerWeek`, `genderPreference`, `clientPreferences`, `expected` |
| [RenewalPurchase](../backend/contracts/openapi.json#L10753) | `id`, `version`, `templateId`, `total`, `validityDays`, `sessionsPerWeek`, `startDate`, `endDate` |
| [RenewalReview](../backend/contracts/openapi.json#L10806) | `id`, `version`, `name`, `trainerId`, `genderPreference`, `expected`, `minimumStartDate`, `package`, `fixedWeeklySchedule`, `clientPreferences` |
| [RenewalSlot](../backend/contracts/openapi.json#L10888) | `day`, `from`, `to`, `id` |
| [RenewalState](../backend/contracts/openapi.json#L10929) | `id`, `renewalStatus`, `renewalDismissal` |
| [ReportAction](../backend/contracts/openapi.json#L10964) | `purchaseId`, `kind` |
| [ReportActor](../backend/contracts/openapi.json#L10989) | `id`, `name` |
| [ReportEvent](../backend/contracts/openapi.json#L11009) | `id`, `clientId`, `packageId`, `kind`, `at`, `by` |
| [ReportReview](../backend/contracts/openapi.json#L11064) | `expected`, `kind`, `inputs` |
| [ReportSelection](../backend/contracts/openapi.json#L11093) | `kind`, `targetId`, `purchaseId` |
| [RequestActor](../backend/contracts/openapi.json#L11137) | `id`, `name` |
| [RequestResolutionActor](../backend/contracts/openapi.json#L11157) | `id`, `name` |
| [ResetPassword](../backend/contracts/openapi.json#L11177) | `code`, `newPassword` |
| [ResolutionState](../backend/contracts/openapi.json#L11204) | `id`, `version`, `status`, `at`, `by` |
| [ResolveRequest](../backend/contracts/openapi.json#L11244) | `expectedVersion`, `decision` |
| [RetainedSession](../backend/contracts/openapi.json#L11268) | `id`, `version`, `purchaseId`, `trainerId`, `trainerName`, `scheduleState`, `originalDate`, `date`, `startsAt`, `endsAt`, `locked`, `error` |
| [SaveAcknowledgement](../backend/contracts/openapi.json#L11381) | `expected`, `method` |
| [SaveApprovals](../backend/contracts/openapi.json#L11447) | `expectedVersion`, `approvalNeeded` |
| [SaveAssessment](../backend/contracts/openapi.json#L11466) | `expectedVersion`, `answers`, `event` |
| [SaveAssignment](../backend/contracts/openapi.json#L11547) | `expected`, `trainerId` |
| [SaveAvailability](../backend/contracts/openapi.json#L11580) | `expectedVersion`, `slots` |
| [SaveClientDetails](../backend/contracts/openapi.json#L11604) | `expectedVersion`, `people`, `remarks`, `genderPreference` |
| [SaveClientWeeklySchedule](../backend/contracts/openapi.json#L11645) | `expected`, `slots` |
| [SaveContent](../backend/contracts/openapi.json#L11670) | `draft` |
| [SaveLibrary](../backend/contracts/openapi.json#L11707) | `name`, `category`, `status` |
| [SaveMessageRead](../backend/contracts/openapi.json#L11790) | `expectedVersion`, `read` |
| [SaveNotes](../backend/contracts/openapi.json#L11810) | `expectedVersion`, `patch` |
| [SaveOutcome](../backend/contracts/openapi.json#L11829) | `expected`, `trainerComments`, `measurements` |
| [SavePackage](../backend/contracts/openapi.json#L11859) | `draft` |
| [SavePackageAction](../backend/contracts/openapi.json#L11896) | `expected`, `operation` |
| [SavePlan](../backend/contracts/openapi.json#L11925) | `expected`, `items` |
| [SaveRates](../backend/contracts/openapi.json#L11950) | `expectedVersion`, `rates` |
| [SaveRecording](../backend/contracts/openapi.json#L11969) | `sessionId`, `exerciseId`, `expected`, `remove` |
| [SaveSessionBooking](../backend/contracts/openapi.json#L12059) | `expected`, `date`, `startsAt`, `endsAt`, `trainerId` |
| [SaveSignoff](../backend/contracts/openapi.json#L12098) | `expected`, `kind`, `signerName`, `signature` |
| [SaveSummary](../backend/contracts/openapi.json#L12135) | `expected`, `summary` |
| [SaveTrainerDetails](../backend/contracts/openapi.json#L12157) | `expectedVersion`, `patch` |
| [ServerClock](../backend/contracts/openapi.json#L12176) | `serverAt`, `businessDate`, `timeZone` |
| [SessionAcknowledgementRead](../backend/contracts/openapi.json#L12203) | `id`, `sequence`, `method`, `signerName`, `signature`, `note`, `recordedAt`, `recordedBy` |
| [SessionActorRead](../backend/contracts/openapi.json#L12277) | `id`, `name` |
| [SessionBookingReview](../backend/contracts/openapi.json#L12297) | `id`, `version`, `clientId`, `clientVersion`, `purchaseId`, `purchaseVersion`, `expected`, `session`, `trainers` |
| [SessionBookingState](../backend/contracts/openapi.json#L12356) | `session`, `client`, `purchase`, `positions`, `messageId` |
| [SessionBootstrap](../backend/contracts/openapi.json#L12398) | `csrfToken`, `expiresAt` |
| [SessionCalendar](../backend/contracts/openapi.json#L12418) | `viewerId`, `sessions`, `clients`, `trainers`, `purchases` |
| [SessionChangeReview](../backend/contracts/openapi.json#L12465) | `id`, `version`, `clientId`, `clientVersion`, `purchaseId`, `purchaseVersion`, `expected`, `session`, `trainers`, `kind`, `outcome` |
| [SessionChangeState](../backend/contracts/openapi.json#L12542) | `kind`, `outcome`, `session`, `requestId`, `messageId` |
| [SessionClient](../backend/contracts/openapi.json#L12599) | `session_id`, `client_id`, `name`, `kind`, `person_names` |
| [SessionClientLabel](../backend/contracts/openapi.json#L12642) | `id`, `name`, `kind`, `status` |
| [SessionDetailRead](../backend/contracts/openapi.json#L12690) | `session`, `client`, `trainer`, `purchase`, `exercisePlan`, `retiredPlanItemIds`, `exerciseResults`, `acknowledgementHistory`, `signoffHistory`, `trainerComments`, `clientSummary`, `whatsappOpenedAt`, `whatsappOpenCount` |
| [SessionInfo](../backend/contracts/openapi.json#L12784) | `user`, `csrfToken`, `expiresAt`, `accessExpiresAt` |
| [SessionPage](../backend/contracts/openapi.json#L12830) | `identity`, `page`, `pageCount`, `total`, `query`, `period`, `status`, `start`, `end`, `businessDate`, `value` |
| [SessionPlanDetailRead](../backend/contracts/openapi.json#L12935) | `id`, `value` |
| [SessionPlanRead](../backend/contracts/openapi.json#L12954) | `id`, `version`, `name`, `weight`, `reps`, `rounds`, `rest`, `notes`, `customDetails`, `videoAttached` |
| [SessionPurchaseLabel](../backend/contracts/openapi.json#L13017) | `id`, `clientId`, `trainerId`, `name`, `status`, `stage`, `total`, `used`, `validityDays`, `startDate`, `endDate` |
| [SessionResultRead](../backend/contracts/openapi.json#L13095) | `id`, `planItemId`, `name`, `loadKg`, `reps`, `sets` |
| [SessionSignaturePoint](../backend/contracts/openapi.json#L13143) | `x`, `y` |
| [SessionSummary](../backend/contracts/openapi.json#L13162) | `id`, `version`, `client_id`, `purchase_id`, `trainer_id`, `schedule_state`, `training_date`, `starts_at`, `ends_at`, `status` |
| [SessionTrainerLabel](../backend/contracts/openapi.json#L13259) | `id`, `name`, `status` |
| [ShareReport](../backend/contracts/openapi.json#L13288) | `kind`, `targetId`, `purchaseId`, `expected`, `at` |
| [SignIn](../backend/contracts/openapi.json#L13344) | `email`, `password` |
| [SignOut](../backend/contracts/openapi.json#L13369) | — |
| [SignedIn](../backend/contracts/openapi.json#L13381) | `user`, `csrfToken`, `expiresAt` |
| [SignedOut](../backend/contracts/openapi.json#L13405) | `signedOut` |
| [SignoffRead](../backend/contracts/openapi.json#L13420) | `id`, `kind`, `signerName`, `signature`, `contentSha256`, `recordedAt`, `recordedBy` |
| [Staff](../backend/contracts/openapi.json#L13472) | `id`, `name`, `email`, `role`, `trainerId` |
| [SummaryReview](../backend/contracts/openapi.json#L13544) | `sessionId`, `version`, `expected`, `summary` |
| [SummarySaved](../backend/contracts/openapi.json#L13574) | `sessionId`, `version`, `summary`, `savedAt` |
| [TrainerApprovalDefaults](../backend/contracts/openapi.json#L13605) | — |
| [TrainerCreated](../backend/contracts/openapi.json#L13648) | `id`, `invitation` |
| [TrainerDeactivationChoice](../backend/contracts/openapi.json#L13674) | `id`, `name`, `version`, `error` |
| [TrainerDeactivationReview](../backend/contracts/openapi.json#L13711) | `id`, `version`, `name`, `accountId`, `accountVersion`, `expected`, `sessions` |
| [TrainerDeactivationSelection](../backend/contracts/openapi.json#L13775) | `expected`, `replacements` |
| [TrainerDeactivationSession](../backend/contracts/openapi.json#L13803) | `id`, `version`, `clientId`, `clientName`, `purchaseId`, `trainerId`, `scheduleState`, `date`, `startsAt`, `endsAt`, `choices` |
| [TrainerDeactivationState](../backend/contracts/openapi.json#L13900) | `id`, `version` |
| [TrainerDefaultRates](../backend/contracts/openapi.json#L13926) | — |
| [TrainerMatch](../backend/contracts/openapi.json#L13945) | `trainerId`, `trainerVersion`, `matches`, `total`, `schedule` |
| [TrainerOnboardingPolicy](../backend/contracts/openapi.json#L13994) | — |
| [TrainerProfilePatch](../backend/contracts/openapi.json#L14007) | — |
| [TrainerProfilePolicy](../backend/contracts/openapi.json#L14106) | — |
| [TrainerSummary](../backend/contracts/openapi.json#L14139) | `id`, `version`, `name`, `status` |
| [UndoChange](../backend/contracts/openapi.json#L14173) | `expected` |
| [UndoPackageDeletion](../backend/contracts/openapi.json#L14188) | `expected` |
| [UndoReview](../backend/contracts/openapi.json#L14203) | `id`, `messageId`, `expected`, `expiresAt`, `count` |
| [UndoSaved](../backend/contracts/openapi.json#L14240) | `id`, `actionId`, `status`, `undoneAt` |
| [UploadEvidence](../backend/contracts/openapi.json#L14273) | `name`, `type`, `size`, `sha256` |
| [UploadLease](../backend/contracts/openapi.json#L14315) | `url`, `headers` |
| [ViewRead](../backend/contracts/openapi.json#L14337) | `identity`, `view`, `subject`, `start`, `end`, `revision`, `unchanged`, `scope`, `value` |
| [ViewScope](../backend/contracts/openapi.json#L14435) | `clientProfile`, `trainerProfile`, `limitedClient`, `outcomeCorrection`, `authority` |
| [WeeklySavedClient](../backend/contracts/openapi.json#L14470) | `id`, `version` |
<!-- /schemas -->

</details>

## Updating a contract

Change the route, validation and browser service together. Regenerate the snapshot with `python -c "from app.api.contract import SNAPSHOT, encode, generate_contract; SNAPSHOT.write_text(encode(generate_contract()))"` from `backend/`. Review permissions and evidence for each named operation and the [notification inventory](code-owners/notifications.md#operation-inventory) for each POST. From the repository root run `node scripts/api-reference.mjs --write`, review the diff, then run `node scripts/api-reference.mjs` to verify the tables and coverage. The same check runs in `npm run verify:health`.
