# Fitfinity API contracts

### Client activity and attendance

Directory status filtering, counts and ordering use participation across all purchases under [BR-039](business-rules.md#br-039). The stored lifecycle `status` still controls manual deactivation. `DirectoryClient.last_attended_at` is nullable and uses the Singapore offset. It covers all authorized signed and completed visits, independently of history pagination. A Trainer sees only visits they trained. Session labels may include `inactiveFromPackages: true` when no purchase has usable credits and the client has purchase history. Absence means false. The server calculates the flag across purchases because a calendar range or single session can contain only part of the purchase history. No additional profile request or contact fields are needed.

For Pending clients, `intake_remaining` contains the number of incomplete forms for each person in directory order. Each count is between 0 and 11 and uses distinct forms whose current revision is completed. This field is null for clients outside intake and viewers without form access. The directory exposes no answers. When the field is absent or null, the UI must not infer a count. Purchase records determine whether a package is missing.

For trainers awaiting their first slot, `availability_pending_approval` is true when a pending availability request for the current trainer version contains a proposed slot. Only saved or approved availability clears `awaiting_availability`.

Client creation accepts an omitted or empty `NewPerson.email` (default empty string); a supplied address still requires validation. Trainer/staff email remains mandatory. Blank-recipient welcome events are not queued, and adding an email later does not replay historical emails. Date display uses DD MM YYYY while API dates retain ISO YYYY-MM-DD. Expired but otherwise valid access tokens return `TOKEN_EXPIRED` for refresh; this does not extend the configured session expiry or accept revoked sessions.

This document owns the **named domain operation inventory (the original55-operation milestone and explicit later extensions)**, current HTTP contract index and schema reference. [Business rules](business-rules.md) owns permissions and business invariants; [Journey](journey.md) retains all detailed historical API decisions and receipts, including superseded DTOs and incomplete checkpoints. [Progress](../PROGRESS.md) owns current acceptance. A historical candidate contract does not override the implemented schema.

The frontend [portal contract](../src/services/portalContracts.js) defines named operations; [OpenAPI JSON](../backend/contracts/openapi.json) records HTTP methods, paths, operation IDs, request/response fields, constraints and security. Supporting reads, reviews, receipts, authentication and media transport mean the HTTP route count is larger than55; do not invent additional named operations from those routes.

Use the [HTTP endpoint index](#http-endpoint-index) to find each operation’s [query structure and measured local response time](#query-structure-and-local-timings).

Older installed apps can omit `approvalNeeded.managePackages`. Creation leaves that grant off. An edit preserves its stored value under the same version check. An explicit change requires the Owner. Retries retain the original five-field request identity for both [creation](../backend/app/api/trainer_creation.py) and [permission edits](../backend/app/api/trainer_approvals.py).

## Domain operation inventory

**Original milestone:55/55 accepted in merged source—54 server-connected operations and one local predicate.** Merged PR116 adds three separately source-accepted Admin-management operations, making58 named operations in current source; their final-head and fresh-main receipts are retained in [Journey](journey.md#1-november-2026--pr116-accepted-fresh-main-passed-and-documentation-reconciled). PR80 completed full permitted Undo after all required final-head gates passed. Each row below retains its real API evidence owners; full dated implementation, failure, repair and merge receipts remain in [Journey](journey.md). This is source integration, not deployment or production/provider/device acceptance. [Progress](../PROGRESS.md) owns remaining milestone work.

Each connected server row names actual PostgreSQL/HTTP and real-API browser evidence owners. Browser scenarios can cover several operations. Simulator tests supplement these tests; they do not establish persistence. Local execution uses temporary Docker PostgreSQL, synthetic records and a local signed-token Cognito substitute. Real Cognito, restart, physical devices and deployment acceptance remain separate.

| Named operation | Source status | Permission policy | Real API evidence owners |
| --- | --- | --- | --- |
| `staffService.getAll` | PR116 source accepted | Owner only | [`test_admin_management.py`](../backend/tests/test_admin_management.py); [`admin-approvals.spec.js`](../tests-api/admin-approvals.spec.js) |
| `staffService.getById` | PR116 source accepted | Owner only | [`test_admin_management.py`](../backend/tests/test_admin_management.py); [`admin-approvals.spec.js`](../tests-api/admin-approvals.spec.js) |
| `staffService.update` | PR116 source accepted | Owner only; details, fixed approval policy and lifecycle | [`test_admin_management.py`](../backend/tests/test_admin_management.py); [`admin-approvals.spec.js`](../tests-api/admin-approvals.spec.js) |
| `staffService.createAdmin` | Connected | owner | [`test_admin_api.py`](../backend/tests/test_admin_api.py); [`staff.spec.js`](../tests-api/staff.spec.js) |
| `contentService.save` | Connected | Owner/Admin | [`test_content_api.py`](../backend/tests/test_content_api.py); [`records.spec.js`](../tests-api/records.spec.js) |
| `clientService.getAll` | Connected | authenticated | [`test_directory_api.py`](../backend/tests/test_directory_api.py); [`records.spec.js`](../tests-api/records.spec.js) |
| `clientService.getById` | Connected | authenticated | [`test_directory_api.py`](../backend/tests/test_directory_api.py); [`test_client_notes.py`](../backend/tests/test_client_notes.py); [`records.spec.js`](../tests-api/records.spec.js) |
| `clientService.create` | Connected | Owner/Admin or Trainer with Add and Edit Clients | [`test_client_creation.py`](../backend/tests/test_client_creation.py); [`test_client_matching.py`](../backend/tests/test_client_matching.py); [`records.spec.js`](../tests-api/records.spec.js) |
| `clientService.renewPackage` | Connected | Owner/Admin or eligible Trainer managing their own purchase under BR-038 | [`test_client_renewal_review.py`](../backend/tests/test_client_renewal_review.py); [`test_client_renewal_save.py`](../backend/tests/test_client_renewal_save.py); [`test_purchase_activation.py`](../backend/tests/test_purchase_activation.py); [`records.spec.js`](../tests-api/records.spec.js) |
| `clientService.deactivatePackage` | Connected | Owner/Admin or eligible Trainer managing their own purchase under BR-038 | [backend](../backend/tests/test_package_actions.py); [media](../backend/tests/test_package_media.py); [browser](../tests-api/package-actions.spec.js); PR78 source accepted |
| `clientService.reactivatePackage` | Connected | Owner/Admin | [`test_package_reactivation_review.py`](../backend/tests/test_package_reactivation_review.py); [`test_package_reactivation_save.py`](../backend/tests/test_package_reactivation_save.py); [`records.spec.js`](../tests-api/records.spec.js) |
| `clientService.deletePackageSessions` | Connected | Owner/Admin or eligible Trainer managing their own purchase under BR-038 | [backend](../backend/tests/test_package_actions.py); [media](../backend/tests/test_package_media.py); [browser](../tests-api/package-actions.spec.js); PR78 source accepted |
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
| `trainerService.update` | Connected | Manager profile/name edits; own active Trainer non-name profile fields; Owner rates; verified email before switching | [profile](../backend/tests/test_trainer_details.py); [rates](../backend/tests/test_trainer_rates.py); [email](../backend/tests/test_email_corrections.py); [browser](../tests-api/email-corrections.spec.js); PR77 accepted |
| `trainerService.updateAutonomy` | Connected | Owner/Admin for approval settings. Only the Owner can change client or package grants | [`test_trainer_approvals.py`](../backend/tests/test_trainer_approvals.py); [`records.spec.js`](../tests-api/records.spec.js) |
| `trainerService.deactivate` | Connected | Owner/Admin only; all remaining active-client/purchase sessions require available replacements | [`test_trainer_deactivation.py`](../backend/tests/test_trainer_deactivation.py); [`records.spec.js`](../tests-api/records.spec.js) |
| `trainerService.reactivate` | Connected | Owner/Admin | [`test_trainer_reactivation.py`](../backend/tests/test_trainer_reactivation.py); [`records.spec.js`](../tests-api/records.spec.js) |
| `sessionService.previewPostponement` | Connected | session | [backend](../backend/tests/test_session_postponement_api.py); [browser](../tests-api/session-postponement.spec.js); see Progress |
| `sessionService.postpone` | Connected | session | [backend](../backend/tests/test_session_postponement_api.py); [browser](../tests-api/session-postponement.spec.js); see Progress |
| `sessionService.loadVideo` | Connected | Current scoped reads; Owner/Admin or assigned Trainer writes; final/inactive records read-only | [backend](../backend/tests/test_session_media_api.py); [browser](../tests-api/session-media.spec.js); PR79 accepted |
| `sessionService.saveVideo` | Connected | Current scoped reads; Owner/Admin or assigned Trainer writes; final/inactive records read-only | [backend](../backend/tests/test_session_media_api.py); [browser](../tests-api/session-media.spec.js); PR79 accepted |
| `sessionService.removeVideo` | Connected | Current scoped reads; Owner/Admin or assigned Trainer writes; final/inactive records read-only | [backend](../backend/tests/test_session_media_api.py); [browser](../tests-api/session-media.spec.js); PR79 accepted |
| `sessionService.updateDetails` | Connected | operationsSession | [backend](../backend/tests/test_session_booking_api.py); [browser](../tests-api/session-booking.spec.js); see Progress |
| `sessionService.requestTimeChange` | Connected | Current assigned active Trainer; server approval policy | [backend](../backend/tests/test_session_changes_api.py); [browser](../tests-api/session-changes.spec.js); see Progress |
| `sessionService.requestTrainerChange` | Connected | Current assigned active Trainer; active replacement and server approval policy | [backend](../backend/tests/test_session_changes_api.py); [browser](../tests-api/session-changes.spec.js); see Progress |
| `sessionService.saveExercisePlan` | Connected | Owner/Admin or current assigned active Trainer; active editable session. Send an explicit empty `items` array to clear an existing plan | [backend](../backend/tests/test_session_plans_api.py); [browser](../tests-api/session-plans.spec.js); PR67 accepted |
| `sessionService.previousPlanFor` | Connected | Current assigned Trainer or operations; reviewed source/target scope | [backend](../backend/tests/test_previous_session_plan_api.py); [browser](../tests-api/previous-plan.spec.js); PR70 accepted |
| `sessionService.copyPreviousPlan` | Connected | Current assigned Trainer or operations; reviewed source/target scope | [backend](../backend/tests/test_previous_session_plan_api.py); [browser](../tests-api/previous-plan.spec.js); PR70 accepted |
| `sessionService.saveOutcome` | Connected | Owner/Admin or currently assigned active Trainer; terminal ad-hoc cover stays read-only | [backend](../backend/tests/test_session_outcomes_api.py); [browser](../tests-api/session-outcomes.spec.js); PR70 accepted |
| `sessionService.saveClientSummary` | Connected | Owner/Admin or current assigned active Trainer; terminal cover read-only | [backend](../backend/tests/test_session_summaries_api.py); [browser](../tests-api/session-summaries.spec.js); PR71 accepted |
| `sessionService.markWhatsAppOpened` | Connected | Current assigned Trainer or Owner/Admin; active client/purchase; training date reached | [backend](../backend/tests/test_session_handoffs_api.py); [browser](../tests-api/session-handoffs.spec.js); PR75 accepted; opening compatibility only, no delivery claim |
| `sessionService.acknowledge` | Connected | Current assigned Trainer or operations; terminal cover read-only | [backend](../backend/tests/test_session_acknowledgements_api.py); [browser](../tests-api/session-acknowledgements.spec.js); PR72 accepted |
| `packageService.save` | Connected | operations | [`test_package_api.py`](../backend/tests/test_package_api.py); [`persistence.spec.js`](../tests-api/persistence.spec.js) |
| `exerciseLibraryService.loadMedia` | Connected | authenticated | [backend](../backend/tests/test_exercise_library_api.py); [storage](../backend/tests/test_media_storage.py); [browser](../tests-api/exercise-library.spec.js); PR77 source accepted |
| `exerciseLibraryService.getAll` | Connected | authenticated | [backend](../backend/tests/test_exercise_library_api.py); [storage](../backend/tests/test_media_storage.py); [browser](../tests-api/exercise-library.spec.js); PR77 source accepted |
| `exerciseLibraryService.save` | Connected | operations | [backend](../backend/tests/test_exercise_library_api.py); [storage](../backend/tests/test_media_storage.py); [browser](../tests-api/exercise-library.spec.js); PR77 source accepted |
| `messageService.dismissRenewal` | Connected | visible renewal; Owner/Admin or current assigned Trainer | [`test_renewal_dismissal_api.py`](../backend/tests/test_renewal_dismissal_api.py); [`records.spec.js`](../tests-api/records.spec.js) |
| `messageService.undo` | Connected | Visible original change; Owner/Admin or original active Trainer with current scope. After an interrupted response, Check Undo reads the original private receipt only, even if the inbox already shows Undone. | [backend](../backend/tests/test_session_undo_api.py); [resilience](../backend/tests/test_session_undo_resilience.py); [browser](../tests-api/session-undo.spec.js); PR80 source accepted |
| `messageService.markRead` | Connected | current message visibility; independent recipient state | [`test_message_api.py`](../backend/tests/test_message_api.py); [`records.spec.js`](../tests-api/records.spec.js) |
| `messageService.markUnread` | Connected | current message visibility; independent recipient state | [`test_message_api.py`](../backend/tests/test_message_api.py); [`records.spec.js`](../tests-api/records.spec.js) |
| `requestService.resolve` | Connected | Owner/Admin; atomic current-state approval or rejection | [`test_request_resolution.py`](../backend/tests/test_request_resolution.py); [`request-resolution.spec.js`](../tests-api/request-resolution.spec.js) |
| `requestService.cancel` | Connected | active requesting Trainer | [`test_request_cancellation.py`](../backend/tests/test_request_cancellation.py); [`records.spec.js`](../tests-api/records.spec.js) |
| `remunerationService.list` | Connected | Owner all Trainers; Trainer self only; Admin forbidden | [backend](../backend/tests/test_remuneration_api.py); [browser](../tests-api/remuneration.spec.js); PR75 accepted |
| `remunerationService.detail` | Connected | Owner all Trainers; Trainer self only; Admin forbidden | [backend](../backend/tests/test_remuneration_api.py); [browser](../tests-api/remuneration.spec.js); PR75 accepted |
| `remunerationService.approve` | Connected | Owner only. A reviewed trainer can be approved as soon as all eligible sessions are complete. Approval is immutable and recovery is private. | [backend](../backend/tests/test_remuneration_api.py); [browser](../tests-api/remuneration.spec.js); PR75 accepted |
| `remunerationService.approveAll` | Connected | Owner only. Review the full ready cycle and submit all outstanding revisions together. Recover the batch with the original actor and request key. | [API and persistence](../backend/tests/test_remuneration_api.py) |

Operations means Owner/Admin. Assigned-client edits require current assignment; historical report access is a separate read permission. Assigned-trainer edits require self or operations access. Session commands require the current assigned Trainer or operations access; direct booking-detail edits require operations access. Finer domain validators remain mandatory.

## Detailed API contracts

### Transport, authority and recovery

| Concern | Contract owner and interpretation |
| --- | --- |
| Frontend composition | [BR-001](business-rules.md#br-001): asynchronous `load()` / `invoke()` boundary; explicit API/demo mode, no silent fallback. |
| Authentication | OpenAPI security schemes distinguish staff-session cookie, temporary challenge-flow cookie and session-bound `X-CSRF-Token`. Protected domain writes use current server authority; public health/auth routes and flow operations have their declared exceptions. See [auth routes](../backend/app/auth/routes.py) and [OpenAPI configuration](../backend/app/api/openapi.py). |
| Origin and secrets | POST operations declare the configured staff `Origin`; credentials remain server-side. Actual cookie/origin enforcement belongs to [auth security](../backend/app/auth/security.py) and settings. |
| Request bodies | Each route links its strict schema below. Required/optional/nullable fields, enums, size bounds and UUID/date formats must be read from the exact schema; optional is not equivalent to nullable. Domain validation can be stricter than schema validation. |
| Versions and idempotency | [BR-009–011](business-rules.md#br-009) govern reviewed intent, commit-time authority/version checks, actor-private receipt recovery and conflicts. Required key headers are identified per endpoint below; do not assume every read or authentication call accepts an idempotency key. |
| Errors | [ErrorEnvelope](../backend/app/api/schemas.py) and OpenAPI response codes define safe `error.code`, `error.message`, `error.requestId`. Responses declare server `X-Request-ID` and `Cache-Control: no-store`; missing/foreign records must not leak scope. Per-endpoint error codes remain in the schema and implementation. |
| Approval submissions | A checked Admin requirement returns HTTP202 `ApprovalPending`, not a saved domain record. Original actor/key recovery returns202 while pending, the original domain receipt after approval, or409 `approval_closed` after rejection/cancellation. Downloads/uploads are exempt; library publication is gated at commit. Report authorization projects only persisted report-visible content. Approved report recovery rechecks the content digest; it returns preparation inputs rather than a delivery receipt. The browser requires a separate explicit Share click. Autonomous report authorization is read-only and has no durable mutation receipt; an uncertain attempt checks first and only an explicit retry can repeat that authorization. |
| Media | Upload-intent endpoints and metadata responses are API contracts; signed object transfers use private storage constraints and checksum verification. See [storage owner](../backend/app/media_storage.py) and [ADR-006](architecture/adr.md#adr-006). |
| Acceptance | Evidence owners in the matrix exercise actual isolated PostgreSQL/HTTP and browser persistence. Provider, physical-device and deployment acceptance remain separate. |

**Worked contract examples — synthetic data only.** These are illustrative fixtures, not captured traffic, available records or instructions to invoke a live endpoint. The package catalogue is a representative transactional workflow; session/media/authentication operations have their own schemas and recovery owners. Cookie values, CSRF tokens and credentials are omitted. All POST examples assume a valid current operations session, exact configured `Origin`, JSON content type, session-bound `X-CSRF-Token` and the actor's UUID `Idempotency-Key`. Responses carry the server-generated `X-Request-ID` and `Cache-Control: no-store`; `example-request-id` below is a fictional support ID, not an authentication value.

**Create and successful response.** `POST /api/packages`, with `Idempotency-Key: 11111111-1111-4111-8111-111111111111`, accepts `{"draft":{"name":"Example Strength Package","total":12,"status":"active"}}`. Illustrative HTTP200: `{"id":"22222222-2222-4222-8222-222222222222","version":1,"revision":1,"status":"active","name":"Example Strength Package","total_sessions":12,"validity_days":90}`. The server derives90 validity days from12 sessions and supplies identity/version/revision. Existing purchased packages are not rewritten. See [package command owner](../backend/app/api/packages.py) and [HTTP registration](../backend/app/api/routes.py).

**Reviewed update and stale rejection.** An update uses a new command key and the reviewed version: `{"id":"22222222-2222-4222-8222-222222222222","expectedVersion":1,"draft":{"name":"Example Strength Package","total":24,"status":"active"}}`. If another actor has already advanced the version, HTTP409 is `{"error":{"code":"state_conflict","message":"Record changed or is read-only. Refresh and review it.","requestId":"example-request-id"}}`. Do not resubmit the stale draft with an invented version. Refresh and let the user review the new state; only a definitive rejection permits a newly reviewed intent. No write from this rejected attempt is committed.

**Key conflict and permission rejection.** Reusing a successfully recorded key with a different body returns HTTP409: `{"error":{"code":"idempotency_conflict","message":"Review this request before retrying.","requestId":"example-request-id"}}`. This says the requested replacement was rejected; it does not erase the earlier successful command. A Trainer attempting the operations-only package save receives HTTP403: `{"error":{"code":"forbidden","message":"This action requires operational access.","requestId":"example-request-id"}}`. Neither hidden buttons nor a guessed package ID grants access. Missing/foreign-record handling in other domains may intentionally use404 instead of exposing existence.

**Input rejection and expired session.** A package total outside1–365 or an update missing its paired ID/version is rejected as HTTP422: `{"error":{"code":"validation_error","message":"Request validation failed.","requestId":"example-request-id"}}`. A no-longer-valid session can receive HTTP401: `{"error":{"code":"SESSION_EXPIRED","message":"Your session has ended. Sign in again.","requestId":"example-request-id"}}`. Retire private UI and follow sign-in recovery; do not adopt another account's outstanding command or infer that an earlier ambiguous write did not commit.

**Uncertain outcome and original receipt.** A timeout, `ECONNRESET` or lost HTTP response has **no trustworthy response body**; there is no invented `unknown` server status or JSON success envelope. Freeze the original body/key. An explicit Check reads `GET /api/packages/saves/11111111-1111-4111-8111-111111111111` using the original actor's current authorized session. HTTP200 returns the original `DirectoryPackage` result shown above, even if a subsequent edit changed the live record; it is a receipt, not a fresh directory snapshot. Refresh the directory separately. If the receipt read succeeds but the refresh fails, preserve committed status and offer refresh recovery instead of saving again.

**Receipt not found versus receipt unavailable.** The package reconciliation route serializes with its command's catalogue lock. A definitive authorized HTTP404 is `{"error":{"code":"not_found","message":"The requested resource was not found.","requestId":"example-request-id"}}`. Only this matching owner/command recovery path may then allow an explicit confirmed retry of the same original body/key after current-authority checks; an arbitrary404 or an unreadable/expired/forbidden receipt is not proof of no effect. Identical replay returns the original result without another version, notice or purchase change. A repeat network error or503 leaves the outcome unresolved; do not issue a new key, alter the frozen intent or run an automatic retry loop.

**Admin approval extension — merged source acceptance in PR116.** The original55-operation matrix remains unchanged. Owner-only `GET /api/staff/admins`, `GET /api/staff/admins/{identity}` and versioned `POST /api/staff/admins/{identity}` extend account management; original receipts use `GET /api/staff/admins/changes/{key}`. Content and package-catalogue supervision use this proposal protocol. With content supervision enabled, `POST /api/content` returns HTTP202 `{"approvalPending":true,"requestId":"33333333-3333-4333-8333-333333333333","message":"Submitted for Owner approval. No changes have been applied."}` instead of a saved content record. Same-actor/same-intent replay returns the same proposal. `GET /api/admin-requests` exposes all proposals to the Owner and only the originating Admin's proposals to that Admin; Trainers are denied. `POST /api/admin-requests/{identity}/decision` accepts `{"expectedVersion":1,"decision":"approved"}` or `"rejected"` from the Owner; the originating Admin may submit `"cancelled"`. A successful decision returns the request at version2 with terminal status, resolver and timestamp. Approval rechecks the domain's reviewed version and active Admin, while stale/deactivated cases leave the proposal pending with HTTP409 and no domain write. Decision recovery is actor-private at `GET /api/admin-requests/decisions/{key}`. Pending proposal confirmation is not an uncertain domain save; an interrupted decision still requires its original receipt. A supervised `POST /api/packages` likewise returns the typed202 proposal; original recovery remains at `/api/packages/saves/{key}` and cannot disclose a proposal from another command type. The working registry also covers client, Trainer, assessment, scheduling and session commands; the complete final-head and fresh-main gates passed, with evidence retained in Progress and Journey. New Admins start with Exercise Library and Content required; all other requirements default to false. Downloads and uploads are exempt. Sharing has separate optional progress-report/session-PDF requirements. Exercise Library approval applies at Save to the complete details/attachment proposal, not to uploading bytes. These sharing/library workflows are source accepted; live-provider/device acceptance remains in Progress; the vetting-screen redesign is explicitly deferred. Supervised Trainer creation returns202 before creating an account or sending an invitation. Owner approval atomically reserves the Trainer and original Admin invitation, then automatically dispatches outside the database transaction. The decision records approval, not email delivery: delivery is recovered separately from `/api/staff/trainer-creations/{key}` as pending/sending/sent/unknown. Replaying approval must not resend sent or uncertain invitations; current Owner and originating Admin authority are checked at each provider transition. A provider failure after reservation does not roll back the already-approved decision.

**State interpretation.** Reviewed draft → explicit submission → committed result or definitive rejection. Submission with no trustworthy result → unknown, original intent frozen → explicit receipt Check → committed receipt or the operation-specific safe retry decision. Committed receipt → fresh display read; a failed display read stays committed. Changed identity/authority retires private UI and may prevent further recovery without undoing the server commit. This explains the existing [BR-009–011](business-rules.md#persistence-conflicts-and-recovery) and [adapter recovery](../src/services/apiCommand.js); it adds no new state enum or API route. Specific provider/authentication ambiguity must follow its own owner, not the catalogue's receipt rules.

**Scheduling decision — approval, rejection and recovery.** An Owner/Admin reviewing pending request `00000003-1111-4111-8111-111111111111` at version 1 submits `POST /api/requests/{request_id}/resolve` with its own new command UUID and `{"expectedVersion":1,"decision":"approved"}`. Illustrative HTTP200: `{"id":"00000003-1111-4111-8111-111111111111","version":2,"status":"approved","at":"2026-10-28T02:00:00Z","by":{"id":"00000004-1111-4111-8111-111111111111","name":"Example Owner"}}`. Approval rechecks current proposal, Trainer availability and domain constraints under the decision lock; it commits the supported change and decision notice atomically. Choosing `{"expectedVersion":1,"decision":"rejected"}` for a still-pending version-1 proposal instead returns the same response shape with `status: "rejected"`, without applying the requested schedule change. These are alternative scenarios, not two sequential decisions on one proposal. A competing decision or changed scheduling evidence returns HTTP409 `{"error":{"code":"state_conflict","message":"Record changed or is read-only. Refresh and review it.","requestId":"example-request-id"}}`. Do not fabricate version 2 to force a second decision. A Trainer cannot approve/reject through this operations-only route; the operations permission rejection is HTTP403 as shown above.

If the decision response is lost, `GET /api/request-resolutions/{request_key}` returns the original actor's `ResolutionState` without applying the proposal again. Another actor's missing receipt does not establish that the decision never happened. Changed key intent returns HTTP409 `{"error":{"code":"idempotency_conflict","message":"Check the original request decision.","requestId":"example-request-id"}}`. Preserve the original decision and key while recovery is unavailable. See [decision implementation](../backend/app/api/request_resolution.py) and [real-API browser evidence](../tests-api/request-resolution.spec.js).

**Acknowledgement and exactly-once credits.** First read `GET /api/sessions/{session_id}/acknowledgement-review`; use its returned `expected` unchanged. For a session whose scheduled start has passed and whose required Trainer evidence is already saved, a compatibility no-show example is `POST /api/sessions/{session_id}/acknowledgement` with `{"expected":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","method":"late_no_show","note":"Example missed session"}`. The repeated `a` value is a schema-valid placeholder, not a valid live review fingerprint. Illustrative HTTP200: `{"sessionId":"00000005-1111-4111-8111-111111111111","version":4,"acknowledgementId":"00000006-1111-4111-8111-111111111111","method":"late_no_show","sequence":1,"used":1,"savedAt":"2026-10-28T02:00:00Z"}`. Here `used: 1` assumes no prior debit on that purchase; the server calculates the actual balance. The acknowledgement, one debit, eligible renewal notice and receipt commit together. A current client signature blocks a conflicting no-show. To correct a no-show, obtain a fresh review and submit the client name and ink with method `signature` and no `trainerSignature`. The correction retains the original trainer evidence and commits the client signature, second acknowledgement and receipt without another debit. No external message delivery is implied.

Sessions before their scheduled start, Open/cancelled sessions, a changed review or exhausted eligible credits reject through the domain conflict path; invalid method or missing/invalid required signature evidence returns HTTP422 `{"error":{"code":"validation_error","message":"Request validation failed.","requestId":"example-request-id"}}`. A signature must contain actual bounded ink and a signer name; a fake signature payload is intentionally not supplied. An eligible later no-show-to-signature correction has a fresh reviewed intent and a new immutable acknowledgement, while retaining the original and exactly one debit. There is no generic acknowledgement Undo. For a lost response, `GET /api/session-acknowledgements/{request_key}` returns the original `AcknowledgementSaved`; neither receipt read nor identical replay adds a debit. Follow [acknowledgement implementation](../backend/app/api/session_acknowledgements.py) and [browser evidence](../tests-api/session-acknowledgements.spec.js).

**Private recording — reserve, upload and commit are separate.** After a current video review, `POST /api/session-media/intents` with `Idempotency-Key: 00000007-1111-4111-8111-111111111111` accepts `{"sessionId":"00000005-1111-4111-8111-111111111111","exerciseId":"00000008-1111-4111-8111-111111111111","expected":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","remove":false,"upload":{"name":"example-recording.mp4","type":"video/mp4","size":1024,"sha256":"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc"},"duration":10,"source":"attached","caption":"Example exercise","processingStatus":"deferred","audioIncluded":false}`. The review digest and checksum are illustrative placeholders; a real upload must match actual bytes and the current server review. HTTP200 reservation example: `{"key":"00000007-1111-4111-8111-111111111111","state":"pending","uploadUntil":"2026-10-28T02:05:00Z","result":null}`. Pending means an intent exists, not a published recording.

`POST /api/session-media/intents/{key}/upload` takes `{}` and the same key in the URL and `Idempotency-Key` header. It returns an `UploadLease`; use its exact URL/fields and signed transfer constraints, without persisting credentials or changing the frozen metadata. No reusable signed URL is included here. After transfer, `POST /api/session-media/intents/{key}/commit` takes the same empty object/key. The server verifies bytes outside the transaction, then rechecks current authority and original evidence before publishing. Illustrative HTTP200: `{"sessionId":"00000005-1111-4111-8111-111111111111","exerciseId":"00000008-1111-4111-8111-111111111111","version":5,"savedAt":"2026-10-28T02:01:00Z","media":{"id":"00000009-1111-4111-8111-111111111111","name":"example-recording.mp4","type":"video/mp4","size":1024,"attachedAt":"2026-10-28T02:01:00Z","expiresAt":"2026-11-04T02:01:00Z"}}`. Expiry is seven days from commit, not from the browser clock or later playback. Client duration/audio/processing claims do not prove transcoding. Successful browser conversion submits `processingStatus: "complete"` and `audioIncluded: false` for unchecked audio or `true` for the selected original-audio option; an unconverted original submits `processingStatus: "deferred"` and `audioIncluded: null`. This describes the client preparation result, not an assertion that a silent source contains speech. `RecordingMedia` does not project these processing fields; use the protected saved bytes to verify actual playback. The seven-day read cutoff remains separate from the selected monthly physical cleanup policy in [Business rules](business-rules.md#br-049).

**Recording playback.** A successful video read returns a `RecordingReadLease` or null. After checking the bytes, send the lease's UUID and version to the same exercise's `/video/check?version=2&assetId=00000005-1111-4111-8111-111111111111`. Playback requires current access and a matching live asset. Replacement, removal, expiry or a version mismatch returns HTTP 409. A missing or malformed ID returns HTTP 422. Deploy the paired client and API together. Older clients must update before playing recordings. Library and admin attachments keep their existing `ReadLease` contract.

**Recording uncertainty and expiry.** If reserve/commit loses its response, `GET /api/session-media/intents/{key}` can return the pending shape above, or `{"key":"00000007-1111-4111-8111-111111111111","state":"completed","uploadUntil":"2026-10-28T02:05:00Z","result":{"sessionId":"00000005-1111-4111-8111-111111111111","exerciseId":"00000008-1111-4111-8111-111111111111","version":5,"savedAt":"2026-10-28T02:01:00Z","media":{"id":"00000009-1111-4111-8111-111111111111","name":"example-recording.mp4","type":"video/mp4","size":1024,"attachedAt":"2026-10-28T02:01:00Z","expiresAt":"2026-11-04T02:01:00Z"}}}`. A completed result ends original-command recovery; do not create a replacement upload/key to discover whether the first save committed. A pending result alone does not prove that object bytes are absent. An expired pending command rejects preparation/commit with HTTP409 `{"error":{"code":"SAVE_EXPIRED","message":"The original recording save expired.","requestId":"example-request-id"}}`. An intent may still project `pending` after its deadline until cleanup marks it expired; the deadline is nevertheless enforced on preparation. A mismatched path/header key or changed review returns the domain conflict response. Reusing the reserved key with different metadata returns HTTP409 `{"error":{"code":"idempotency_conflict","message":"Check the original recording save.","requestId":"example-request-id"}}`. Expiry or changed authority does not authorize attaching stale bytes; recover/review through this domain's own lifecycle. See [recording routes](../backend/app/api/session_media_routes.py), [intent owner](../backend/app/api/session_media.py) and [browser evidence](../tests-api/session-media.spec.js).

### HTTP endpoint index

Onboarding and renewal matching accept an optional `sessionMinutes` (1–1439 whole minutes, default 60). A proposal must fit inside both availability windows on every purchased date. Renewal matching keeps the exact reviewed times when a saved schedule is supplied for that Trainer. The purchase command accepts the reviewed start/end times and rechecks coverage and conflicts during the write.

Current source inventory covers **209 method/path operations across 194 paths** and 305 schema definitions. The reviewed OpenAPI SHA-256 is `3a4cd494cebd017e3a50d89d29d0c83a218809cf0fcca1075f895957dd083371`. See [registration](../backend/app/main.py). Live provider and device acceptance is separate.

After a successful challenge, clients that negotiate `initialRead` can request `GET /api/portal/initial` with the current session and CSRF binding. It accepts no record selectors. One authorized snapshot includes the current role’s dashboard, four weekly calendars, first pages and their prepared records. An `initial_capacity` response (413) rolls back the combined read and selects the individual page flow. After an update, the client first verifies the restored session via `/me` and checks the daily MFA state. It then completes the same role-scoped preparation before showing the workspace, including when the saved route is Account. Ordinary tab returns reuse the current document. Directory preparation accepts only the default first page. Session preparation also works on later pages. Both use `prepare=true`. Ordinary reads omit the additional collections.

The portal context exposes optional `trainerEmailApproval` and `trainerEmailVerification` flags. A Trainer can request their own address change. Managers review the versioned Trainer and any pending change. A supervised Admin proposal sends nothing until approved. When managed verification is enabled a fresh reservation attempts delivery to the new address. The Owner, originating Admin or Trainer can use the send, verify, reconcile and cancel routes under their own authority. Only the affected account signs out after completion. `GET /auth/email-change` remains a self read. Managers read the Trainer’s pending request on the Trainer resource. The private `trainer_email_verification`, `trainer_email_superseded`, `trainer_email_cancelled` and `trainer_email_completed` messages contain no address, code or action.

`POST /auth/email-change/{change_id}/cancel` requires the current session, Origin and CSRF token. The holder, Owner or initiating Admin can withdraw an unverified request within their existing scope. The same actor may repeat cancellation for that ID after response loss. The receipt has state `superseded`. Cancellation records the actor and time, releases the address and any corrected predecessors, closes the private notice and retains the send budget. It never switches the login. Verification in progress must settle or be reconciled before cancellation.

Owner profile GET/POST and actor-private save receipts use `/api/owner-profile`. Contact saves bind `expectedVersion` and `details`; email must match the current account. `/api/owner-profile/email-change` reserves an address and initiates a Cognito code for the current Owner, with receipts at `/api/owner-email-requests/{key}`. Shared `/auth/email-change` send/verify/reconcile operations retain the existing Cognito identity, switch locally only after verified provider readback, and revoke sessions on completion. Package draft `validityDays` is an explicit integer1–3650 for the new form; omission retains the legacy-client calculation for compatibility. Existing purchase snapshots remain immutable.

The portal context includes `adminContact` only for the signed-in Admin with a contact record. It provides the current account ID, mobile number, birthday and gender for My Profile. The browser verifies the ID and role before using these fields. The Owner-only management and approval settings stay separate.

An Admin starts a login email change from My Profile using the signed-in user’s `adminEmailVersion` as `expectedVersion`. The server binds the request and recovery receipt to that Admin. The request accepts no target user ID. The existing address stays active until verification succeeds.

Parameters mark required fields with `*`. See linked schemas for exact validation. Domain authorization applies in addition to transport security.

The last column links to [query structure and local timings](#query-structure-and-local-timings). Multiple medians follow the listed workload order.

| Method / path / operation ID | Parameters | Body | Success response | Transport security | Local ms or status |
| --- | --- | --- | --- | --- | --- |
| [`GET /api/admin-email-requests/{key}`](../backend/contracts/openapi.json#L14513) · `adminEmailRequestReceipt` | path: `key`* | — | 200: [EmailState](../backend/contracts/openapi.json#L4746) | StaffSession | Retain |
| [`POST /api/admin-profile/email-change`](../backend/contracts/openapi.json#L14969) · `requestAdminEmailChange` | header: `Idempotency-Key`*, header: `Origin`* | [EmailRequest](../backend/contracts/openapi.json#L4690) | 200: [EmailState](../backend/contracts/openapi.json#L4746) | SessionCSRF + StaffSession | Unmeasured |
| [`GET /api/admin-requests`](../backend/contracts/openapi.json#L15448) · `list_requests_api_admin_requests_get` | — | — | 200: array of [AdminRequestView](../backend/contracts/openapi.json#L322) | StaffSession | Review |
| [`GET /api/admin-requests/decisions/{key}`](../backend/contracts/openapi.json#L15896) · `recover_decision_api_admin_requests_decisions__key__get` | path: `key`* | — | 200: [AdminRequestView](../backend/contracts/openapi.json#L322) | StaffSession | Retain |
| [`GET /api/admin-requests/{identity}/attachment`](../backend/contracts/openapi.json#L16352) · `attachment_api_admin_requests__identity__attachment_get` | path: `identity`* | — | 200: [ReadLease](../backend/contracts/openapi.json#L10219) | StaffSession | Review |
| [`GET /api/admin-requests/{identity}/attachment/check`](../backend/contracts/openapi.json#L16808) · `check_attachment_api_admin_requests__identity__attachment_check_get` | path: `identity`*, query: `version`* | — | 200: [MediaReadCheck](../backend/contracts/openapi.json#L5769) | StaffSession | Retain |
| [`POST /api/admin-requests/{identity}/decision`](../backend/contracts/openapi.json#L17273) · `decide_request_api_admin_requests__identity__decision_post` | path: `identity`*, header: `Idempotency-Key`*, header: `Origin`* | [AdminDecision](../backend/contracts/openapi.json#L191) | 200: [AdminRequestView](../backend/contracts/openapi.json#L322) | SessionCSRF + StaffSession | [22.8 / 53.0](#approval-decisions) |
| [`GET /api/assessment-forms`](../backend/contracts/openapi.json#L17762) · `listAssessmentForms` | query: `limit`, query: `offset` | — | 200: [Page_FormDefinition_](../backend/contracts/openapi.json#L7456) | StaffSession | Retain |
| [`GET /api/assessment-pdf-imports/{key}`](../backend/contracts/openapi.json#L18233) · `recoverAssessmentPdfImport` | path: `key`* | — | 200: [PdfImportResult](../backend/contracts/openapi.json#L8178) | StaffSession | Retain |
| [`GET /api/assessment-pdf-originals/{identity}`](../backend/contracts/openapi.json#L18690) · `readOriginalAssessmentPdf` | path: `identity`* | — | 200: [PdfFile](../backend/contracts/openapi.json#L8129) | StaffSession | Review |
| [`GET /api/assessment-saves/{request_key}`](../backend/contracts/openapi.json#L19147) · `reconcileAssessmentSave` | path: `request_key`* | — | 200: [AssessmentRevision](../backend/contracts/openapi.json#L642); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | StaffSession | Review |
| [`GET /api/assessments/{assessment_id}`](../backend/contracts/openapi.json#L19628) · `getAssessment` | path: `assessment_id`* | — | 200: [AssessmentRevision](../backend/contracts/openapi.json#L642) | StaffSession | Review |
| [`GET /api/assessments/{assessment_id}/revisions`](../backend/contracts/openapi.json#L20085) · `listAssessmentHistory` | path: `assessment_id`*, query: `limit`, query: `offset` | — | 200: [Page_AssessmentRevision_](../backend/contracts/openapi.json#L7392) | StaffSession | Retain |
| [`POST /api/assessments/{assessment_id}/revisions`](../backend/contracts/openapi.json#L20085) · `saveAssessmentRevision` | path: `assessment_id`*, header: `Idempotency-Key`*, header: `Origin`* | [SaveAssessment](../backend/contracts/openapi.json#L11466) | 200: [AssessmentRevision](../backend/contracts/openapi.json#L642); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | SessionCSRF + StaffSession | Review |
| [`GET /api/client-creations/{request_key}`](../backend/contracts/openapi.json#L21078) · `reconcileClientCreation` | path: `request_key`* | — | 200: [CreatedClient](../backend/contracts/openapi.json#L2941); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | StaffSession | Retain |
| [`GET /api/client-deactivations/{request_key}`](../backend/contracts/openapi.json#L21558) · `reconcileClientDeactivation` | path: `request_key`* | — | 200: [DeactivationState](../backend/contracts/openapi.json#L3232); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | StaffSession | Retain |
| [`GET /api/client-detail-saves/{request_key}`](../backend/contracts/openapi.json#L22038) · `reconcileClientPersonalDetails` | path: `request_key`* | — | 200: [ClientDetailState](../backend/contracts/openapi.json#L2008); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | StaffSession | Retain |
| [`GET /api/client-note-saves/{request_key}`](../backend/contracts/openapi.json#L22518) · `reconcileClientNotes` | path: `request_key`* | — | 200: [NoteState](../backend/contracts/openapi.json#L6546); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | StaffSession | Retain |
| [`POST /api/client-onboarding/matches`](../backend/contracts/openapi.json#L22998) · `previewClientTrainerMatches` | query: `include_trainer_names`, header: `Idempotency-Key`*, header: `Origin`* | [MatchRequest](../backend/contracts/openapi.json#L5612) | 200: [MatchResult](../backend/contracts/openapi.json#L5673) | SessionCSRF + StaffSession | Review |
| [`GET /api/client-reactivations/{request_key}`](../backend/contracts/openapi.json#L23487) · `reconcileClientReactivation` | path: `request_key`* | — | 200: [ClientReactivationState](../backend/contracts/openapi.json#L2208); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | StaffSession | Retain |
| [`GET /api/client-renewals/{request_key}`](../backend/contracts/openapi.json#L23967) · `reconcileClientRenewal` | path: `request_key`* | — | 200: [ClientRenewalState](../backend/contracts/openapi.json#L2235); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | StaffSession | Retain |
| [`GET /api/client-trainer-assignments/{request_key}`](../backend/contracts/openapi.json#L24447) · `reconcileClientTrainerAssignment` | path: `request_key`* | — | 200: [AssignmentState](../backend/contracts/openapi.json#L1098); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | StaffSession | Retain |
| [`GET /api/client-weekly-schedules/{request_key}`](../backend/contracts/openapi.json#L24927) · `reconcileClientWeeklySchedule` | path: `request_key`* | — | 200: [ClientWeeklyState](../backend/contracts/openapi.json#L2513); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | StaffSession | Retain |
| [`GET /api/clients`](../backend/contracts/openapi.json#L25407) · `listClients` | query: `limit`, query: `offset` | — | 200: [Page_ClientSummary_](../backend/contracts/openapi.json#L7424) | StaffSession | Retain |
| [`POST /api/clients`](../backend/contracts/openapi.json#L25407) · `createClient` | header: `Idempotency-Key`*, header: `Origin`* | [CreateClient](../backend/contracts/openapi.json#L2812) | 200: [CreatedClient](../backend/contracts/openapi.json#L2941); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | SessionCSRF + StaffSession | Review |
| [`GET /api/clients/{client_id}`](../backend/contracts/openapi.json#L26378) · `getClient` | path: `client_id`* | — | 200: [ClientDetail](../backend/contracts/openapi.json#L1944) | StaffSession | Retain |
| [`GET /api/clients/{client_id}/assessment-records`](../backend/contracts/openapi.json#L26834) · `getClientAssessmentRecords` | path: `client_id`* | — | 200: [ClientAssessmentRecords](../backend/contracts/openapi.json#L1910) | StaffSession | Retain |
| [`GET /api/clients/{client_id}/deactivation`](../backend/contracts/openapi.json#L27291) · `reviewClientDeactivation` | path: `client_id`* | — | 200: [DeactivationReview](../backend/contracts/openapi.json#L3184) | StaffSession | Retain |
| [`POST /api/clients/{client_id}/deactivation`](../backend/contracts/openapi.json#L27291) · `deactivateClient` | path: `client_id`*, header: `Idempotency-Key`*, header: `Origin`* | [DeactivateClient](../backend/contracts/openapi.json#L3147) | 200: [DeactivationState](../backend/contracts/openapi.json#L3232); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | SessionCSRF + StaffSession | [34.2](#client-assignment) |
| [`GET /api/clients/{client_id}/notes`](../backend/contracts/openapi.json#L28258) · `getClientNotes` | path: `client_id`* | — | 200: [NoteView](../backend/contracts/openapi.json#L6566) | StaffSession | Retain |
| [`POST /api/clients/{client_id}/notes`](../backend/contracts/openapi.json#L28258) · `saveClientNotes` | path: `client_id`*, header: `Idempotency-Key`*, header: `Origin`* | [SaveNotes](../backend/contracts/openapi.json#L11810) | 200: [NoteState](../backend/contracts/openapi.json#L6546); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | SessionCSRF + StaffSession | Review |
| [`POST /api/clients/{client_id}/packages`](../backend/contracts/openapi.json#L29225) · `renewClientPackage` | path: `client_id`*, header: `Idempotency-Key`*, header: `Origin`* | [RenewPackage](../backend/contracts/openapi.json#L10576) | 200: [ClientRenewalState](../backend/contracts/openapi.json#L2235); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | SessionCSRF + StaffSession | Review |
| [`POST /api/clients/{client_id}/packages/{purchase_id}/reactivation`](../backend/contracts/openapi.json#L29738) · `reactivatePackage` | path: `client_id`*, path: `purchase_id`*, header: `Idempotency-Key`*, header: `Origin`* | [ReactivationDates](../backend/contracts/openapi.json#L10117) | 200: [PackageReactivationState](../backend/contracts/openapi.json#L7280); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | SessionCSRF + StaffSession | [37.2](#reactivation) |
| [`GET /api/clients/{client_id}/packages/{purchase_id}/reactivation-review`](../backend/contracts/openapi.json#L30261) · `reviewPackageReactivation` | path: `client_id`*, path: `purchase_id`* | — | 200: [PackageReactivationReview](../backend/contracts/openapi.json#L7215) | StaffSession | Review |
| [`POST /api/clients/{client_id}/packages/{purchase_id}/reactivation-review`](../backend/contracts/openapi.json#L30261) · `previewPackageReactivationDates` | path: `client_id`*, path: `purchase_id`*, header: `Idempotency-Key`*, header: `Origin`* | [ReactivationDates](../backend/contracts/openapi.json#L10117) | 200: [PackageReactivationReview](../backend/contracts/openapi.json#L7215) | SessionCSRF + StaffSession | [17.2](#reactivation) |
| [`POST /api/clients/{client_id}/personal-details`](../backend/contracts/openapi.json#L31224) · `saveClientPersonalDetails` | path: `client_id`*, header: `Idempotency-Key`*, header: `Origin`* | [SaveClientDetails](../backend/contracts/openapi.json#L11604) | 200: [ClientDetailState](../backend/contracts/openapi.json#L2008); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | SessionCSRF + StaffSession | Review |
| [`GET /api/clients/{client_id}/progress`](../backend/contracts/openapi.json#L31737) · `read_client_progress_api_clients__client_id__progress_get` | path: `client_id`*, query: `include_counts` | — | 200: [ClientProgress](../backend/contracts/openapi.json#L2109) | StaffSession | Retain |
| [`GET /api/clients/{client_id}/purchases/{purchase_id}/action-review`](../backend/contracts/openapi.json#L32203) · `reviewPackageAction` | path: `client_id`*, path: `purchase_id`*, query: `operation`* | — | 200: [PackageActionReview](../backend/contracts/openapi.json#L6996) | StaffSession | Review |
| [`POST /api/clients/{client_id}/purchases/{purchase_id}/actions`](../backend/contracts/openapi.json#L32682) · `savePackageAction` | path: `client_id`*, path: `purchase_id`*, header: `Idempotency-Key`*, header: `Origin`* | [SavePackageAction](../backend/contracts/openapi.json#L11896) | 200: [PackageActionState](../backend/contracts/openapi.json#L7063); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | SessionCSRF + StaffSession | [27.3 / 42.7](#package-changes-and-undo) |
| [`POST /api/clients/{client_id}/reactivation`](../backend/contracts/openapi.json#L33205) · `reactivateClient` | path: `client_id`*, header: `Idempotency-Key`*, header: `Origin`* | [ReactivationDates](../backend/contracts/openapi.json#L10117) | 200: [ClientReactivationState](../backend/contracts/openapi.json#L2208); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | SessionCSRF + StaffSession | [48.3](#reactivation) |
| [`GET /api/clients/{client_id}/reactivation-review`](../backend/contracts/openapi.json#L33718) · `reviewClientReactivation` | path: `client_id`* | — | 200: [ClientReactivationReview](../backend/contracts/openapi.json#L2149) | StaffSession | Review |
| [`POST /api/clients/{client_id}/reactivation-review`](../backend/contracts/openapi.json#L33718) · `previewClientReactivationDates` | path: `client_id`*, header: `Idempotency-Key`*, header: `Origin`* | [ReactivationDates](../backend/contracts/openapi.json#L10117) | 200: [ClientReactivationReview](../backend/contracts/openapi.json#L2149) | SessionCSRF + StaffSession | [13.2](#client-assignment) |
| [`POST /api/clients/{client_id}/renewal-matches`](../backend/contracts/openapi.json#L34661) · `previewClientRenewalMatches` | path: `client_id`*, query: `include_trainer_names`, header: `Idempotency-Key`*, header: `Origin`* | [RenewalMatchRequest](../backend/contracts/openapi.json#L10658) | 200: [MatchResult](../backend/contracts/openapi.json#L5673) | SessionCSRF + StaffSession | Review |
| [`GET /api/clients/{client_id}/renewal-review`](../backend/contracts/openapi.json#L35160) · `reviewClientPackageRenewal` | path: `client_id`* | — | 200: [RenewalReview](../backend/contracts/openapi.json#L10806) | StaffSession | Review |
| [`POST /api/clients/{client_id}/report-actions`](../backend/contracts/openapi.json#L35616) · `record_progress_report_api_clients__client_id__report_actions_post` | path: `client_id`*, header: `Idempotency-Key`*, header: `Origin`* | [ReportAction](../backend/contracts/openapi.json#L10964) | 200: [ReportEvent](../backend/contracts/openapi.json#L11009) | SessionCSRF + StaffSession | Review |
| [`GET /api/clients/{client_id}/report-history`](../backend/contracts/openapi.json#L36105) · `read_progress_report_history_api_clients__client_id__report_history_get` | path: `client_id`*, query: `purchase_id` | — | 200: array of [ReportEvent](../backend/contracts/openapi.json#L11009) | StaffSession | Retain |
| [`POST /api/clients/{client_id}/trainer-assignment`](../backend/contracts/openapi.json#L36582) · `saveClientTrainerAssignment` | path: `client_id`*, header: `Idempotency-Key`*, header: `Origin`* | [SaveAssignment](../backend/contracts/openapi.json#L11547) | 200: [AssignmentState](../backend/contracts/openapi.json#L1098); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | SessionCSRF + StaffSession | [73.0](#client-assignment) |
| [`GET /api/clients/{client_id}/trainer-assignment-review`](../backend/contracts/openapi.json#L37095) · `reviewClientTrainerAssignment` | path: `client_id`*, query: `purchaseId` | — | 200: [AssignmentReview](../backend/contracts/openapi.json#L953) | StaffSession | Review |
| [`POST /api/clients/{client_id}/weekly-schedule`](../backend/contracts/openapi.json#L37568) · `saveClientWeeklySchedule` | path: `client_id`*, header: `Idempotency-Key`*, header: `Origin`* | [SaveClientWeeklySchedule](../backend/contracts/openapi.json#L11645) | 200: [ClientWeeklyState](../backend/contracts/openapi.json#L2513); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | SessionCSRF + StaffSession | [71.5 / 37.1 / 20.0](#weekly-schedules) |
| [`GET /api/clients/{client_id}/weekly-schedule-review`](../backend/contracts/openapi.json#L38081) · `reviewClientWeeklySchedule` | path: `client_id`* | — | 200: [ClientWeeklyReview](../backend/contracts/openapi.json#L2346) | StaffSession | Review |
| [`POST /api/clients/{client_id}/weekly-schedule-review`](../backend/contracts/openapi.json#L38081) · `previewClientWeeklySchedule` | path: `client_id`*, header: `Idempotency-Key`*, header: `Origin`* | [SaveClientWeeklySchedule](../backend/contracts/openapi.json#L11645) | 200: [ClientWeeklyPreview](../backend/contracts/openapi.json#L2318) | SessionCSRF + StaffSession | [11.86](#weekly-schedules) |
| [`GET /api/clock`](../backend/contracts/openapi.json#L39024) · `staffClock` | — | — | 200: [ServerClock](../backend/contracts/openapi.json#L12176) | StaffSession | Retain |
| [`GET /api/content`](../backend/contracts/openapi.json#L39468) · `staffContent` | — | — | 200: array of [ContentState](../backend/contracts/openapi.json#L2668) | StaffSession | Review |
| [`POST /api/content`](../backend/contracts/openapi.json#L39468) · `saveContent` | header: `Idempotency-Key`*, header: `Origin`* | [SaveContent](../backend/contracts/openapi.json#L11670) | 200: [ContentState](../backend/contracts/openapi.json#L2668); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | SessionCSRF + StaffSession | Review |
| [`GET /api/content-saves/{request_key}`](../backend/contracts/openapi.json#L40417) · `reconcileContent` | path: `request_key`* | — | 200: [ContentState](../backend/contracts/openapi.json#L2668); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | StaffSession | Retain |
| [`GET /api/directory`](../backend/contracts/openapi.json#L40897) · `staffDirectory` | — | — | 200: [DirectorySnapshot](../backend/contracts/openapi.json#L4073) | StaffSession | Review |
| [`GET /api/exercise-library`](../backend/contracts/openapi.json#L41341) · `catalogue_api_exercise_library_get` | — | — | 200: [Catalogue](../backend/contracts/openapi.json#L1666) | StaffSession | Review |
| [`GET /api/exercise-library/media/{identity}`](../backend/contracts/openapi.json#L41785) · `read_api_exercise_library_media__identity__get` | path: `identity`* | — | 200: [ReadLease](../backend/contracts/openapi.json#L10219) | StaffSession | Review |
| [`GET /api/exercise-library/media/{identity}/check`](../backend/contracts/openapi.json#L42241) · `recheck_api_exercise_library_media__identity__check_get` | path: `identity`*, query: `version`* | — | 200: [MediaReadCheck](../backend/contracts/openapi.json#L5769) | StaffSession | Retain |
| [`POST /api/exercise-library/save-intents`](../backend/contracts/openapi.json#L42706) · `reserve_api_exercise_library_save_intents_post` | header: `Idempotency-Key`*, header: `Origin`* | [SaveLibrary](../backend/contracts/openapi.json#L11707) | 200: [LibraryIntentView](../backend/contracts/openapi.json#L5489) | SessionCSRF + StaffSession | [11.35](#exercise-library-and-sharing) |
| [`GET /api/exercise-library/save-intents/{key}`](../backend/contracts/openapi.json#L43183) · `recover_api_exercise_library_save_intents__key__get` | path: `key`* | — | 200: [LibraryIntentView](../backend/contracts/openapi.json#L5489); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | StaffSession | Retain |
| [`POST /api/exercise-library/save-intents/{key}/commit`](../backend/contracts/openapi.json#L43663) · `commit_api_exercise_library_save_intents__key__commit_post` | path: `key`*, header: `Idempotency-Key`*, header: `Origin`* | [OriginalLibraryAction](../backend/contracts/openapi.json#L6753) | 200: [LibraryExercise](../backend/contracts/openapi.json#L5422); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | SessionCSRF + StaffSession | [15.7](#exercise-library-and-sharing) |
| [`POST /api/exercise-library/save-intents/{key}/upload`](../backend/contracts/openapi.json#L44174) · `upload_api_exercise_library_save_intents__key__upload_post` | path: `key`*, header: `Idempotency-Key`*, header: `Origin`* | [OriginalLibraryAction](../backend/contracts/openapi.json#L6753) | 200: [UploadLease](../backend/contracts/openapi.json#L14310) | SessionCSRF + StaffSession | Retain |
| [`GET /api/message-read-saves/{request_key}`](../backend/contracts/openapi.json#L44661) · `reconcileMessageReadState` | path: `request_key`* | — | 200: [MessageReadState](../backend/contracts/openapi.json#L5851) | StaffSession | Retain |
| [`GET /api/messages`](../backend/contracts/openapi.json#L45117) · `personalMessages` | — | — | 200: array of [PersonalMessage](../backend/contracts/openapi.json#L8576) | StaffSession | Review |
| [`POST /api/messages/{message_id}/dismiss-renewal`](../backend/contracts/openapi.json#L45565) · `dismissRenewal` | path: `message_id`*, header: `Idempotency-Key`*, header: `Origin`* | [DismissRenewal](../backend/contracts/openapi.json#L4548) | 200: [RenewalState](../backend/contracts/openapi.json#L10929) | SessionCSRF + StaffSession | Review |
| [`POST /api/messages/{message_id}/read-state`](../backend/contracts/openapi.json#L46054) · `saveMessageReadState` | path: `message_id`*, header: `Idempotency-Key`*, header: `Origin`* | [SaveMessageRead](../backend/contracts/openapi.json#L11790) | 200: [MessageReadState](../backend/contracts/openapi.json#L5851) | SessionCSRF + StaffSession | Review |
| [`GET /api/owner-email-requests/{key}`](../backend/contracts/openapi.json#L46543) · `ownerEmailRequestReceipt` | path: `key`* | — | 200: [EmailState](../backend/contracts/openapi.json#L4746) | StaffSession | Retain |
| [`GET /api/owner-profile`](../backend/contracts/openapi.json#L46999) · `ownerProfile` | — | — | 200: [ProfileView](../backend/contracts/openapi.json#L9841) | StaffSession | Retain |
| [`POST /api/owner-profile`](../backend/contracts/openapi.json#L46999) · `saveOwnerProfile` | header: `Idempotency-Key`*, header: `Origin`* | [ProfileSave](../backend/contracts/openapi.json#L9822) | 200: [ProfileView](../backend/contracts/openapi.json#L9841) | SessionCSRF + StaffSession | Review |
| [`POST /api/owner-profile/email-change`](../backend/contracts/openapi.json#L47920) · `requestOwnerEmailChange` | header: `Idempotency-Key`*, header: `Origin`* | [EmailRequest](../backend/contracts/openapi.json#L4690) | 200: [EmailState](../backend/contracts/openapi.json#L4746) | SessionCSRF + StaffSession | [134.0](#staff-onboarding) |
| [`GET /api/owner-profile/saves/{key}`](../backend/contracts/openapi.json#L48399) · `ownerProfileReceipt` | path: `key`* | — | 200: [ProfileView](../backend/contracts/openapi.json#L9841) | StaffSession | Retain |
| [`POST /api/package-actions/{identity}/undo`](../backend/contracts/openapi.json#L48855) · `undo_api_package_actions__identity__undo_post` | path: `identity`*, header: `Idempotency-Key`*, header: `Origin`* | [UndoPackageDeletion](../backend/contracts/openapi.json#L14183) | 200: [PackageUndoState](../backend/contracts/openapi.json#L7365); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | SessionCSRF + StaffSession | [36.4](#package-changes-and-undo) |
| [`GET /api/package-actions/{identity}/undo-review`](../backend/contracts/openapi.json#L49368) · `undo_review_api_package_actions__identity__undo_review_get` | path: `identity`* | — | 200: [PackageUndoReview](../backend/contracts/openapi.json#L7313) | StaffSession | [14.9](#package-changes-and-undo) |
| [`GET /api/package-actions/{key}`](../backend/contracts/openapi.json#L49824) · `reconcilePackageAction` | path: `key`* | — | 200: [PackageActionState](../backend/contracts/openapi.json#L7063); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | StaffSession | Review |
| [`GET /api/package-reactivations/{request_key}`](../backend/contracts/openapi.json#L50304) · `reconcilePackageReactivation` | path: `request_key`* | — | 200: [PackageReactivationState](../backend/contracts/openapi.json#L7280); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | StaffSession | Retain |
| [`GET /api/package-undos/{key}`](../backend/contracts/openapi.json#L50784) · `undo_reconcile_api_package_undos__key__get` | path: `key`* | — | 200: [PackageUndoState](../backend/contracts/openapi.json#L7365); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | StaffSession | Retain |
| [`POST /api/packages`](../backend/contracts/openapi.json#L51264) · `savePackage` | header: `Idempotency-Key`*, header: `Origin`* | [SavePackage](../backend/contracts/openapi.json#L11859) | 200: [DirectoryPackage](../backend/contracts/openapi.json#L3404); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | SessionCSRF + StaffSession | Review |
| [`GET /api/packages/saves/{request_key}`](../backend/contracts/openapi.json#L51767) · `reconcilePackageSave` | path: `request_key`* | — | 200: [DirectoryPackage](../backend/contracts/openapi.json#L3404); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | StaffSession | Retain |
| [`POST /api/people/{person_id}/assessment-pdfs/export`](../backend/contracts/openapi.json#L52247) · `exportAssessmentPdfs` | path: `person_id`*, header: `Idempotency-Key`*, header: `Origin`* | [PdfExportBody](../backend/contracts/openapi.json#L8091) | 200: [PdfExportResult](../backend/contracts/openapi.json#L8106) | SessionCSRF + StaffSession | [629.7](#assessment-pdfs) |
| [`POST /api/people/{person_id}/assessment-pdfs/import`](../backend/contracts/openapi.json#L52737) · `importAssessmentPdfs` | path: `person_id`*, header: `Idempotency-Key`*, header: `Origin`* | [PdfImportBody](../backend/contracts/openapi.json#L8153) | 200: [PdfImportResult](../backend/contracts/openapi.json#L8178) | SessionCSRF + StaffSession | [480.1](#assessment-pdfs) |
| [`GET /api/people/{person_id}/assessment-pdfs/originals`](../backend/contracts/openapi.json#L53227) · `listOriginalAssessmentPdfs` | path: `person_id`*, query: `offset` | — | 200: [PdfOriginalPage](../backend/contracts/openapi.json#L8209) | StaffSession | Retain |
| [`POST /api/people/{person_id}/assessment-pdfs/review`](../backend/contracts/openapi.json#L53695) · `reviewAssessmentPdfs` | path: `person_id`*, header: `Origin`* | [PdfReviewBody](../backend/contracts/openapi.json#L8262) | 200: [PdfReviewResult](../backend/contracts/openapi.json#L8281) | SessionCSRF + StaffSession | [430.7](#assessment-pdfs) |
| [`GET /api/people/{person_id}/assessments`](../backend/contracts/openapi.json#L54173) · `listPersonAssessments` | path: `person_id`*, query: `limit`, query: `offset`, query: `formId` | — | 200: [Page_AssessmentRevision_](../backend/contracts/openapi.json#L7392) | StaffSession | Retain |
| [`POST /api/people/{person_id}/assessments`](../backend/contracts/openapi.json#L54173) · `createPersonAssessment` | path: `person_id`*, header: `Idempotency-Key`*, header: `Origin`* | [NewAssessment](../backend/contracts/openapi.json#L6263) | 200: [AssessmentRevision](../backend/contracts/openapi.json#L642); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | SessionCSRF + StaffSession | Review |
| [`GET /api/portal/admins`](../backend/contracts/openapi.json#L55184) · `readPortalAdminPage` | query: `page`, query: `query`, query: `status`, query: `gender` | — | 200: [AdminPage](../backend/contracts/openapi.json#L263) | SessionCSRF + StaffSession | Review |
| [`GET /api/portal/approvals`](../backend/contracts/openapi.json#L55680) · `readPortalApprovalPage` | query: `page`, query: `subject` | — | 200: [ApprovalPage](../backend/contracts/openapi.json#L501) | SessionCSRF + StaffSession | Review |
| [`GET /api/portal/catalogue/{resource}`](../backend/contracts/openapi.json#L56156) · `readPortalCataloguePage` | path: `resource`*, query: `page`, query: `subject`, query: `query`, query: `status`, query: `category`, query: `selection` | — | 200: [CataloguePage](../backend/contracts/openapi.json#L1690) | SessionCSRF + StaffSession | Retain |
| [`GET /api/portal/content`](../backend/contracts/openapi.json#L56692) · `readPortalContentPage` | query: `page`, query: `subject`, query: `query`, query: `status` | — | 200: [ContentPage](../backend/contracts/openapi.json#L2593) | SessionCSRF + StaffSession | Retain |
| [`GET /api/portal/context`](../backend/contracts/openapi.json#L57195) · `readPortalContext` | — | — | 200: [PortalContext](../backend/contracts/openapi.json#L9067) | SessionCSRF + StaffSession | Retain |
| [`GET /api/portal/directory`](../backend/contracts/openapi.json#L57640) · `readPortalDirectoryPage` | query: `resource`*, query: `page`, query: `subject`, query: `revision`, query: `query`, query: `status`, query: `kind`, query: `gender`, query: `trainer`, query: `assigned`, query: `frequency`, query: `prepare` | — | 200: [DirectoryResponse](../backend/contracts/openapi.json#L3826) | SessionCSRF + StaffSession | Review |
| [`GET /api/portal/inbox`](../backend/contracts/openapi.json#L58247) · `readPortalInbox` | query: `page`, query: `subject`, query: `category`, query: `query`, query: `start`, query: `end` | — | 200: [InboxPage](../backend/contracts/openapi.json#L5112) | SessionCSRF + StaffSession | Review |
| [`GET /api/portal/initial`](../backend/contracts/openapi.json#L58814) · `readPortalInitial` | — | — | 200: [InitialRead](../backend/contracts/openapi.json#L5264) | SessionCSRF + StaffSession | [Owner GET 254.5](#login-preparation) |
| [`GET /api/portal/remuneration`](../backend/contracts/openapi.json#L59259) · `readPortalPayOverview` | query: `cycle`, query: `page` | — | 200: [PayOverview](../backend/contracts/openapi.json#L7665) | SessionCSRF + StaffSession | Retain |
| [`GET /api/portal/remuneration-cycles`](../backend/contracts/openapi.json#L59744) · `readPortalPayCycles` | query: `page` | — | 200: [CyclePage](../backend/contracts/openapi.json#L2974) | SessionCSRF + StaffSession | Review |
| [`GET /api/portal/sessions`](../backend/contracts/openapi.json#L60203) · `readPortalSessionPage` | query: `page`, query: `query`, query: `period`, query: `status`, query: `start`, query: `end`, query: `client`, query: `prepare` | — | 200: [PreparedSessionPage](../backend/contracts/openapi.json#L9615) | SessionCSRF + StaffSession | Review |
| [`GET /api/portal/summary`](../backend/contracts/openapi.json#L60765) · `readPortalSummary` | — | — | 200: [HomeSummary](../backend/contracts/openapi.json#L5066) | SessionCSRF + StaffSession | Review |
| [`GET /api/portal/view`](../backend/contracts/openapi.json#L61210) · `readPortalView` | query: `view`*, query: `subject`, query: `start`, query: `end`, query: `revision` | — | 200: [ViewRead](../backend/contracts/openapi.json#L14332) | SessionCSRF + StaffSession | Review |
| [`GET /api/remuneration`](../backend/contracts/openapi.json#L61738) · `list_remuneration_api_remuneration_get` | — | — | 200: array of [PayView](../backend/contracts/openapi.json#L8060) | StaffSession | Review |
| [`GET /api/remuneration-approvals/{request_key}`](../backend/contracts/openapi.json#L62186) · `remuneration_approval_receipt_api_remuneration_approvals__request_key__get` | path: `request_key`* | — | 200: [PaySaved](../backend/contracts/openapi.json#L7940) | StaffSession | Retain |
| [`GET /api/remuneration-batches/{request_key}`](../backend/contracts/openapi.json#L62642) · `remuneration_batch_receipt_api_remuneration_batches__request_key__get` | path: `request_key`* | — | 200: array of [PaySaved](../backend/contracts/openapi.json#L7940) | StaffSession | Review |
| [`POST /api/remuneration/{cycle_key}/approval`](../backend/contracts/openapi.json#L63102) · `approve_all_remuneration_api_remuneration__cycle_key__approval_post` | path: `cycle_key`*, header: `Idempotency-Key`*, header: `Origin`* | [ApproveBatch](../backend/contracts/openapi.json#L605) | 200: array of [PaySaved](../backend/contracts/openapi.json#L7940) | SessionCSRF + StaffSession | Review |
| [`GET /api/remuneration/{cycle_key}/{trainer_id}`](../backend/contracts/openapi.json#L63594) · `remuneration_detail_api_remuneration__cycle_key___trainer_id__get` | path: `cycle_key`*, path: `trainer_id`* | — | 200: [PayRecord](../backend/contracts/openapi.json#L7722) | StaffSession | Review |
| [`POST /api/remuneration/{cycle_key}/{trainer_id}/approval`](../backend/contracts/openapi.json#L64059) · `approve_remuneration_api_remuneration__cycle_key___trainer_id__approval_post` | path: `cycle_key`*, path: `trainer_id`*, header: `Idempotency-Key`*, header: `Origin`* | [ApprovePay](../backend/contracts/openapi.json#L627) | 200: [PaySaved](../backend/contracts/openapi.json#L7940) | SessionCSRF + StaffSession | Review |
| [`GET /api/renewal-dismissal-saves/{request_key}`](../backend/contracts/openapi.json#L64557) · `reconcileRenewalDismissal` | path: `request_key`* | — | 200: [RenewalState](../backend/contracts/openapi.json#L10929) | StaffSession | Review |
| [`GET /api/report-actions/{request_key}`](../backend/contracts/openapi.json#L65013) · `recover_progress_report_api_report_actions__request_key__get` | path: `request_key`* | — | 200: [ReportEvent](../backend/contracts/openapi.json#L11009) | StaffSession | Retain |
| [`POST /api/report-email`](../backend/contracts/openapi.json#L65469) · `queue_email_api_report_email_post` | header: `Idempotency-Key`*, header: `Origin`* | [EmailReport](../backend/contracts/openapi.json#L4640) | 200: [EmailQueued](../backend/contracts/openapi.json#L4620) | SessionCSRF + StaffSession | [15.3](#report-delivery) |
| [`POST /api/report-email/review`](../backend/contracts/openapi.json#L65948) · `review_email_api_report_email_review_post` | header: `Idempotency-Key`*, header: `Origin`* | [ReportSelection](../backend/contracts/openapi.json#L11093) | 200: [EmailReview](../backend/contracts/openapi.json#L4724) | SessionCSRF + StaffSession | [11.1](#report-delivery) |
| [`GET /api/report-email/{key}`](../backend/contracts/openapi.json#L66427) · `recover_email_api_report_email__key__get` | path: `key`* | — | 200: [EmailQueued](../backend/contracts/openapi.json#L4620) | StaffSession | Retain |
| [`POST /api/report-sharing`](../backend/contracts/openapi.json#L66883) · `authorize_share_api_report_sharing_post` | header: `Idempotency-Key`*, header: `Origin`* | [ShareReport](../backend/contracts/openapi.json#L13283) | 200: [ReportReview](../backend/contracts/openapi.json#L11064); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | SessionCSRF + StaffSession | [9.6 / 15.4](#exercise-library-and-sharing) |
| [`GET /api/report-sharing/requests/{identity}`](../backend/contracts/openapi.json#L67386) · `recover_report_request_api_report_sharing_requests__identity__get` | path: `identity`* | — | 200: [ReportReview](../backend/contracts/openapi.json#L11064); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | StaffSession | Review |
| [`POST /api/report-sharing/review`](../backend/contracts/openapi.json#L67866) · `review_report_api_report_sharing_review_post` | header: `Idempotency-Key`*, header: `Origin`* | [ReportSelection](../backend/contracts/openapi.json#L11093) | 200: [ReportReview](../backend/contracts/openapi.json#L11064) | SessionCSRF + StaffSession | [16.6 / 22.4](#report-delivery) |
| [`GET /api/report-sharing/{key}`](../backend/contracts/openapi.json#L68345) · `recover_share_api_report_sharing__key__get` | path: `key`* | — | 200: [ReportReview](../backend/contracts/openapi.json#L11064); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | StaffSession | Review |
| [`GET /api/request-cancellations/{request_key}`](../backend/contracts/openapi.json#L68825) · `reconcileRequestCancellation` | path: `request_key`* | — | 200: [CancellationState](../backend/contracts/openapi.json#L1629) | StaffSession | Retain |
| [`GET /api/request-resolutions/{request_key}`](../backend/contracts/openapi.json#L69281) · `reconcileRequestResolution` | path: `request_key`* | — | 200: [ResolutionState](../backend/contracts/openapi.json#L11204); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | StaffSession | Retain |
| [`POST /api/requests/{request_id}/cancel`](../backend/contracts/openapi.json#L69761) · `cancelOwnedRequest` | path: `request_id`*, header: `Idempotency-Key`*, header: `Origin`* | [CancelRequest](../backend/contracts/openapi.json#L1614) | 200: [CancellationState](../backend/contracts/openapi.json#L1629) | SessionCSRF + StaffSession | Review |
| [`POST /api/requests/{request_id}/resolve`](../backend/contracts/openapi.json#L70250) · `resolveStaffRequest` | path: `request_id`*, header: `Idempotency-Key`*, header: `Origin`* | [ResolveRequest](../backend/contracts/openapi.json#L11244) | 200: [ResolutionState](../backend/contracts/openapi.json#L11204); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | SessionCSRF + StaffSession | [61.4](#approval-decisions) |
| [`GET /api/session-acknowledgements/{request_key}`](../backend/contracts/openapi.json#L70763) · `reconcile_session_acknowledgement_api_session_acknowledgements__request_key__get` | path: `request_key`* | — | 200: [AcknowledgementSaved](../backend/contracts/openapi.json#L62); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | StaffSession | Retain |
| [`GET /api/session-booking-saves/{request_key}`](../backend/contracts/openapi.json#L71243) · `reconcileSessionBooking` | path: `request_key`* | — | 200: [SessionBookingState](../backend/contracts/openapi.json#L12356); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | StaffSession | Retain |
| [`GET /api/session-calendar`](../backend/contracts/openapi.json#L71723) · `readSessionCalendar` | — | — | 200: [SessionCalendar](../backend/contracts/openapi.json#L12418) | StaffSession | Review |
| [`POST /api/session-changes/{identity}/undo`](../backend/contracts/openapi.json#L72167) · `undo_api_session_changes__identity__undo_post` | path: `identity`*, header: `Idempotency-Key`*, header: `Origin`* | [UndoChange](../backend/contracts/openapi.json#L14168) | 200: [UndoSaved](../backend/contracts/openapi.json#L14235); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | SessionCSRF + StaffSession | [59.3 / 30.4](#session-undo) |
| [`GET /api/session-changes/{identity}/undo-review`](../backend/contracts/openapi.json#L72680) · `review_api_session_changes__identity__undo_review_get` | path: `identity`* | — | 200: [UndoReview](../backend/contracts/openapi.json#L14198) | StaffSession | [255.8 / 15.4](#session-undo) |
| [`GET /api/session-changes/{request_key}`](../backend/contracts/openapi.json#L73136) · `reconcileTrainerSessionChange` | path: `request_key`* | — | 200: [SessionChangeState](../backend/contracts/openapi.json#L12542) | StaffSession | Retain |
| [`GET /api/session-handoffs/{request_key}`](../backend/contracts/openapi.json#L73592) · `recover_session_handoff_api_session_handoffs__request_key__get` | path: `request_key`* | — | 200: [HandoffSaved](../backend/contracts/openapi.json#L5035) | StaffSession | Retain |
| [`POST /api/session-media/intents`](../backend/contracts/openapi.json#L74048) · `reserve_api_session_media_intents_post` | header: `Idempotency-Key`*, header: `Origin`* | [SaveRecording](../backend/contracts/openapi.json#L11969) | 200: [RecordingIntent](../backend/contracts/openapi.json#L10287) | SessionCSRF + StaffSession | [30.1](#recording-upload) |
| [`GET /api/session-media/intents/{key}`](../backend/contracts/openapi.json#L74527) · `recover_api_session_media_intents__key__get` | path: `key`* | — | 200: [RecordingIntent](../backend/contracts/openapi.json#L10287) | StaffSession | Retain |
| [`POST /api/session-media/intents/{key}/commit`](../backend/contracts/openapi.json#L74983) · `commit_api_session_media_intents__key__commit_post` | path: `key`*, header: `Idempotency-Key`*, header: `Origin`* | [OriginalLibraryAction](../backend/contracts/openapi.json#L6753) | 200: [RecordingSaved](../backend/contracts/openapi.json#L10453) | SessionCSRF + StaffSession | [74.9](#recording-upload) |
| [`POST /api/session-media/intents/{key}/upload`](../backend/contracts/openapi.json#L75472) · `upload_api_session_media_intents__key__upload_post` | path: `key`*, header: `Idempotency-Key`*, header: `Origin`* | [OriginalLibraryAction](../backend/contracts/openapi.json#L6753) | 200: [UploadLease](../backend/contracts/openapi.json#L14310) | SessionCSRF + StaffSession | [16.1](#recording-upload) |
| [`GET /api/session-outcomes/{request_key}`](../backend/contracts/openapi.json#L75961) · `reconcile_session_outcome_api_session_outcomes__request_key__get` | path: `request_key`* | — | 200: [OutcomeSaved](../backend/contracts/openapi.json#L6893); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | StaffSession | Retain |
| [`GET /api/session-plans/{request_key}`](../backend/contracts/openapi.json#L76441) · `reconcile_session_plan_api_session_plans__request_key__get` | path: `request_key`* | — | 200: [PlanCopied](../backend/contracts/openapi.json#L8862) or [PlanSaved](../backend/contracts/openapi.json#L9033); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | StaffSession | Retain |
| [`GET /api/session-postponements/{request_key}`](../backend/contracts/openapi.json#L76929) · `reconcileSessionPostponement` | path: `request_key`* | — | 200: [PostponementState](../backend/contracts/openapi.json#L9452); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | StaffSession | Retain |
| [`GET /api/session-sign-offs/{request_key}`](../backend/contracts/openapi.json#L77409) · `reconcileSessionSignoff` | path: `request_key`* | — | 200: [SignoffRead](../backend/contracts/openapi.json#L13415) | StaffSession | Retain |
| [`GET /api/session-summaries/{request_key}`](../backend/contracts/openapi.json#L77865) · `reconcile_session_summary_api_session_summaries__request_key__get` | path: `request_key`* | — | 200: [SummarySaved](../backend/contracts/openapi.json#L13569); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | StaffSession | Retain |
| [`GET /api/session-undos/{key}`](../backend/contracts/openapi.json#L78345) · `reconcile_api_session_undos__key__get` | path: `key`* | — | 200: [UndoSaved](../backend/contracts/openapi.json#L14235); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | StaffSession | Retain |
| [`GET /api/sessions`](../backend/contracts/openapi.json#L78825) · `listSessions` | query: `limit`, query: `offset` | — | 200: [Page_SessionSummary_](../backend/contracts/openapi.json#L7488) | StaffSession | Retain |
| [`GET /api/sessions/{identity}/exercises/{item_id}/video`](../backend/contracts/openapi.json#L79295) · `read_api_sessions__identity__exercises__item_id__video_get` | path: `identity`*, path: `item_id`* | — | 200: [RecordingReadLease](../backend/contracts/openapi.json#L10371) or null | StaffSession | [25.3](#recording-playback) |
| [`GET /api/sessions/{identity}/exercises/{item_id}/video/check`](../backend/contracts/openapi.json#L79769) · `recheck_api_sessions__identity__exercises__item_id__video_check_get` | path: `identity`*, path: `item_id`*, query: `version`*, query: `assetId`* | — | 200: [MediaReadCheck](../backend/contracts/openapi.json#L5769) | StaffSession | [12.8](#recording-playback) |
| [`GET /api/sessions/{identity}/exercises/{item_id}/video/review`](../backend/contracts/openapi.json#L80254) · `review_api_sessions__identity__exercises__item_id__video_review_get` | path: `identity`*, path: `item_id`* | — | 200: [RecordingReview](../backend/contracts/openapi.json#L10411) | StaffSession | [16.5](#recording-playback) |
| [`GET /api/sessions/{session_id}`](../backend/contracts/openapi.json#L80720) · `getSession` | path: `session_id`* | — | 200: [SessionSummary](../backend/contracts/openapi.json#L13157) | StaffSession | Retain |
| [`POST /api/sessions/{session_id}/acknowledgement`](../backend/contracts/openapi.json#L81176) · `save_session_acknowledgement_api_sessions__session_id__acknowledgement_post` | path: `session_id`*, header: `Idempotency-Key`*, header: `Origin`* | [SaveAcknowledgement](../backend/contracts/openapi.json#L11381) | 200: [AcknowledgementSaved](../backend/contracts/openapi.json#L62); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | SessionCSRF + StaffSession | [29.1](#signing-and-completion) |
| [`GET /api/sessions/{session_id}/acknowledgement-review`](../backend/contracts/openapi.json#L81689) · `review_session_acknowledgement_api_sessions__session_id__acknowledgement_review_get` | path: `session_id`*, query: `signing` | — | 200: [AcknowledgementReview](../backend/contracts/openapi.json#L4) | StaffSession | [14.3 / 13.0](#signing-and-completion) |
| [`GET /api/sessions/{session_id}/attribution`](../backend/contracts/openapi.json#L82155) · `readSessionAttribution` | path: `session_id`* | — | 200: [AttributionRead](../backend/contracts/openapi.json#L1150) | StaffSession | Review |
| [`POST /api/sessions/{session_id}/booking`](../backend/contracts/openapi.json#L82611) · `saveSessionBooking` | path: `session_id`*, header: `Idempotency-Key`*, header: `Origin`* | [SaveSessionBooking](../backend/contracts/openapi.json#L12059) | 200: [SessionBookingState](../backend/contracts/openapi.json#L12356); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | SessionCSRF + StaffSession | Review |
| [`GET /api/sessions/{session_id}/booking-review`](../backend/contracts/openapi.json#L83124) · `reviewSessionBooking` | path: `session_id`* | — | 200: [SessionBookingReview](../backend/contracts/openapi.json#L12297) | StaffSession | Review |
| [`GET /api/sessions/{session_id}/change-review`](../backend/contracts/openapi.json#L83580) · `reviewTrainerSessionChange` | path: `session_id`*, query: `kind`* | — | 200: [SessionChangeReview](../backend/contracts/openapi.json#L12465) | StaffSession | Review |
| [`GET /api/sessions/{session_id}/client`](../backend/contracts/openapi.json#L84049) · `getSessionClient` | path: `session_id`* | — | 200: [SessionClient](../backend/contracts/openapi.json#L12599) | StaffSession | Review |
| [`POST /api/sessions/{session_id}/copy-plan`](../backend/contracts/openapi.json#L84505) · `copy_session_plan_api_sessions__session_id__copy_plan_post` | path: `session_id`*, header: `Idempotency-Key`*, header: `Origin`* | [CopyPlan](../backend/contracts/openapi.json#L2785) | 200: [PlanCopied](../backend/contracts/openapi.json#L8862); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | SessionCSRF + StaffSession | [52.7](#plan-review-and-copy) |
| [`GET /api/sessions/{session_id}/details`](../backend/contracts/openapi.json#L85018) · `readSessionDetails` | path: `session_id`* | — | 200: [SessionDetailRead](../backend/contracts/openapi.json#L12685) | StaffSession | Review |
| [`POST /api/sessions/{session_id}/handoff`](../backend/contracts/openapi.json#L85474) · `mark_session_handoff_api_sessions__session_id__handoff_post` | path: `session_id`*, header: `Idempotency-Key`*, header: `Origin`* | [MarkHandoff](../backend/contracts/openapi.json#L5597) | 200: [HandoffSaved](../backend/contracts/openapi.json#L5035) | SessionCSRF + StaffSession | [26.5](#session-undo) |
| [`GET /api/sessions/{session_id}/handoff-review`](../backend/contracts/openapi.json#L85963) · `review_session_handoff_api_sessions__session_id__handoff_review_get` | path: `session_id`* | — | 200: [HandoffReview](../backend/contracts/openapi.json#L4992) | StaffSession | Review |
| [`POST /api/sessions/{session_id}/outcome`](../backend/contracts/openapi.json#L86419) · `save_session_outcome_api_sessions__session_id__outcome_post` | path: `session_id`*, header: `Idempotency-Key`*, header: `Origin`* | [SaveOutcome](../backend/contracts/openapi.json#L11829) | 200: [OutcomeSaved](../backend/contracts/openapi.json#L6893); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | SessionCSRF + StaffSession | [40.1 / 37.5](#plan-and-notes) |
| [`GET /api/sessions/{session_id}/outcome-review`](../backend/contracts/openapi.json#L86932) · `review_session_outcome_api_sessions__session_id__outcome_review_get` | path: `session_id`* | — | 200: [OutcomeReview](../backend/contracts/openapi.json#L6760) | StaffSession | Review |
| [`POST /api/sessions/{session_id}/plan`](../backend/contracts/openapi.json#L87388) · `save_session_plan_api_sessions__session_id__plan_post` | path: `session_id`*, header: `Idempotency-Key`*, header: `Origin`* | [SavePlan](../backend/contracts/openapi.json#L11925) | 200: [PlanSaved](../backend/contracts/openapi.json#L9033); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | SessionCSRF + StaffSession | [64.1](#plan-and-notes) |
| [`GET /api/sessions/{session_id}/plan-review`](../backend/contracts/openapi.json#L87901) · `review_session_plan_api_sessions__session_id__plan_review_get` | path: `session_id`*, query: `include_catalogue` | — | 200: [PlanReview](../backend/contracts/openapi.json#L8981) | StaffSession | [17.0](#plan-review-and-copy) |
| [`POST /api/sessions/{session_id}/postponement`](../backend/contracts/openapi.json#L88367) · `postponeSession` | path: `session_id`*, header: `Idempotency-Key`*, header: `Origin`* | [PostponeSession](../backend/contracts/openapi.json#L9399) | 200: [PostponementState](../backend/contracts/openapi.json#L9452); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | SessionCSRF + StaffSession | [67.6 / 26.7](#booking-changes) |
| [`GET /api/sessions/{session_id}/postponement-review`](../backend/contracts/openapi.json#L88880) · `reviewSessionPostponement` | path: `session_id`* | — | 200: [PostponementReview](../backend/contracts/openapi.json#L9414) | StaffSession | Review |
| [`GET /api/sessions/{session_id}/previous-plan`](../backend/contracts/openapi.json#L89336) · `previous_session_plan_api_sessions__session_id__previous_plan_get` | path: `session_id`* | — | 200: [PreviousPlan](../backend/contracts/openapi.json#L9734) | StaffSession | [20.6](#plan-review-and-copy) |
| [`POST /api/sessions/{session_id}/sign-offs`](../backend/contracts/openapi.json#L89792) · `saveSessionSignoff` | path: `session_id`*, header: `Idempotency-Key`*, header: `Origin`* | [SaveSignoff](../backend/contracts/openapi.json#L12098) | 200: [SignoffRead](../backend/contracts/openapi.json#L13415) | SessionCSRF + StaffSession | [17.3 / 15.3](#signing-and-completion) |
| [`POST /api/sessions/{session_id}/summary`](../backend/contracts/openapi.json#L90281) · `save_session_summary_api_sessions__session_id__summary_post` | path: `session_id`*, header: `Idempotency-Key`*, header: `Origin`* | [SaveSummary](../backend/contracts/openapi.json#L12135) | 200: [SummarySaved](../backend/contracts/openapi.json#L13569); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | SessionCSRF + StaffSession | [25.6](#plan-and-notes) |
| [`GET /api/sessions/{session_id}/summary-review`](../backend/contracts/openapi.json#L90794) · `review_session_summary_api_sessions__session_id__summary_review_get` | path: `session_id`* | — | 200: [SummaryReview](../backend/contracts/openapi.json#L13539) | StaffSession | Review |
| [`POST /api/sessions/{session_id}/time-change`](../backend/contracts/openapi.json#L91250) · `requestSessionTimeChange` | path: `session_id`*, header: `Idempotency-Key`*, header: `Origin`* | [ChangeTime](../backend/contracts/openapi.json#L1856) | 200: [SessionChangeState](../backend/contracts/openapi.json#L12542) | SessionCSRF + StaffSession | [36.4 / 27.2](#booking-changes) |
| [`POST /api/sessions/{session_id}/trainer-change`](../backend/contracts/openapi.json#L91739) · `requestSessionTrainerChange` | path: `session_id`*, header: `Idempotency-Key`*, header: `Origin`* | [ChangeTrainer](../backend/contracts/openapi.json#L1889) | 200: [SessionChangeState](../backend/contracts/openapi.json#L12542) | SessionCSRF + StaffSession | [30.5 / 26.9](#booking-changes) |
| [`GET /api/staff/admins`](../backend/contracts/openapi.json#L92228) · `list_admins_api_staff_admins_get` | — | — | 200: array of [AdminDetails](../backend/contracts/openapi.json#L216) | StaffSession | Retain |
| [`POST /api/staff/admins`](../backend/contracts/openapi.json#L92228) · `createAdmin` | header: `Idempotency-Key`*, header: `Origin`* | [NewAdmin](../backend/contracts/openapi.json#L6210) | 200: [AdminCreated](../backend/contracts/openapi.json#L149) | SessionCSRF + StaffSession | [25.6](#approval-decisions) |
| [`GET /api/staff/admins/changes/{key}`](../backend/contracts/openapi.json#L93153) · `recover_admin_api_staff_admins_changes__key__get` | path: `key`* | — | 200: [AdminDetails](../backend/contracts/openapi.json#L216) | StaffSession | Retain |
| [`GET /api/staff/admins/{identity}`](../backend/contracts/openapi.json#L93609) · `get_admin_api_staff_admins__identity__get` | path: `identity`* | — | 200: [AdminDetails](../backend/contracts/openapi.json#L216) | StaffSession | Retain |
| [`POST /api/staff/admins/{identity}`](../backend/contracts/openapi.json#L93609) · `update_admin_api_staff_admins__identity__post` | path: `identity`*, header: `Idempotency-Key`*, header: `Origin`* | [AdminUpdate](../backend/contracts/openapi.json#L412) | 200: [AdminDetails](../backend/contracts/openapi.json#L216) | SessionCSRF + StaffSession | Retain |
| [`GET /api/staff/trainer-creations/{request_key}`](../backend/contracts/openapi.json#L94552) · `reconcileTrainerCreation` | path: `request_key`* | — | 200: [TrainerCreated](../backend/contracts/openapi.json#L13643); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | StaffSession | Retain |
| [`POST /api/staff/trainers`](../backend/contracts/openapi.json#L95032) · `createTrainer` | header: `Idempotency-Key`*, header: `Origin`* | [NewTrainer](../backend/contracts/openapi.json#L6417) | 200: [TrainerCreated](../backend/contracts/openapi.json#L13643); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | SessionCSRF + StaffSession | [44.5](#staff-onboarding) |
| [`GET /api/trainer-approval-saves/{request_key}`](../backend/contracts/openapi.json#L95535) · `reconcileTrainerApprovals` | path: `request_key`* | — | 200: [ApprovalState](../backend/contracts/openapi.json#L580); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | StaffSession | Retain |
| [`GET /api/trainer-availability-saves/{request_key}`](../backend/contracts/openapi.json#L96015) · `reconcileTrainerAvailability` | path: `request_key`* | — | 200: [AvailabilityState](../backend/contracts/openapi.json#L1272) | StaffSession | Retain |
| [`GET /api/trainer-deactivations/{request_key}`](../backend/contracts/openapi.json#L96471) · `reconcileTrainerDeactivation` | path: `request_key`* | — | 200: [TrainerDeactivationState](../backend/contracts/openapi.json#L13895); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | StaffSession | Retain |
| [`GET /api/trainer-detail-saves/{request_key}`](../backend/contracts/openapi.json#L96951) · `reconcileTrainerDetails` | path: `request_key`* | — | 200: [RateState](../backend/contracts/openapi.json#L10032); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | StaffSession | Retain |
| [`GET /api/trainer-email-requests/{key}`](../backend/contracts/openapi.json#L97431) · `reconcileTrainerEmailRequest` | path: `key`* | — | 200: [EmailState](../backend/contracts/openapi.json#L4746); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | StaffSession | Retain |
| [`GET /api/trainer-rate-saves/{request_key}`](../backend/contracts/openapi.json#L97911) · `reconcileTrainerRates` | path: `request_key`* | — | 200: [RateState](../backend/contracts/openapi.json#L10032) | StaffSession | Retain |
| [`GET /api/trainer-reactivations/{request_key}`](../backend/contracts/openapi.json#L98367) · `reconcileTrainerReactivation` | path: `request_key`* | — | 200: [ReactivationState](../backend/contracts/openapi.json#L10192); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | StaffSession | Retain |
| [`GET /api/trainers`](../backend/contracts/openapi.json#L98847) · `listTrainers` | query: `limit`, query: `offset` | — | 200: [Page_TrainerSummary_](../backend/contracts/openapi.json#L7520) | StaffSession | Retain |
| [`GET /api/trainers/{trainer_id}`](../backend/contracts/openapi.json#L99317) · `getTrainer` | path: `trainer_id`* | — | 200: [TrainerSummary](../backend/contracts/openapi.json#L14134) | StaffSession | Retain |
| [`POST /api/trainers/{trainer_id}/approvals`](../backend/contracts/openapi.json#L99773) · `saveTrainerApprovals` | path: `trainer_id`*, header: `Idempotency-Key`*, header: `Origin`* | [SaveApprovals](../backend/contracts/openapi.json#L11447) | 200: [ApprovalState](../backend/contracts/openapi.json#L580); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | SessionCSRF + StaffSession | Review |
| [`POST /api/trainers/{trainer_id}/availability`](../backend/contracts/openapi.json#L100286) · `saveTrainerAvailability` | path: `trainer_id`*, header: `Idempotency-Key`*, header: `Origin`* | [SaveAvailability](../backend/contracts/openapi.json#L11580) | 200: [AvailabilityState](../backend/contracts/openapi.json#L1272) | SessionCSRF + StaffSession | [27.1 / 10.7 / 16.8](#weekly-schedules) |
| [`POST /api/trainers/{trainer_id}/deactivation`](../backend/contracts/openapi.json#L100775) · `saveTrainerDeactivation` | path: `trainer_id`*, header: `Idempotency-Key`*, header: `Origin`* | [TrainerDeactivationSelection](../backend/contracts/openapi.json#L13770) | 200: [TrainerDeactivationState](../backend/contracts/openapi.json#L13895); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | SessionCSRF + StaffSession | [79.2](#trainer-deactivation) |
| [`GET /api/trainers/{trainer_id}/deactivation-review`](../backend/contracts/openapi.json#L101288) · `reviewTrainerDeactivation` | path: `trainer_id`* | — | 200: [TrainerDeactivationReview](../backend/contracts/openapi.json#L13706) | StaffSession | [358.3 / 14.8](#trainer-deactivation) |
| [`POST /api/trainers/{trainer_id}/deactivation-review`](../backend/contracts/openapi.json#L101288) · `previewTrainerDeactivation` | path: `trainer_id`*, header: `Idempotency-Key`*, header: `Origin`* | [TrainerDeactivationSelection](../backend/contracts/openapi.json#L13770) | 200: [TrainerDeactivationReview](../backend/contracts/openapi.json#L13706) | SessionCSRF + StaffSession | [14.0](#trainer-deactivation) |
| [`GET /api/trainers/{trainer_id}/email-change`](../backend/contracts/openapi.json#L102231) · `pendingTrainerEmailChange` | path: `trainer_id`* | — | 200: [PendingEmail](../backend/contracts/openapi.json#L8361) | StaffSession | Review |
| [`POST /api/trainers/{trainer_id}/email-change`](../backend/contracts/openapi.json#L102231) · `requestTrainerEmailChange` | path: `trainer_id`*, header: `Idempotency-Key`*, header: `Origin`* | [EmailRequest](../backend/contracts/openapi.json#L4690) | 200: [EmailState](../backend/contracts/openapi.json#L4746); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | SessionCSRF + StaffSession | [31.3](#staff-onboarding) |
| [`POST /api/trainers/{trainer_id}/personal-details`](../backend/contracts/openapi.json#L103198) · `saveTrainerDetails` | path: `trainer_id`*, header: `Idempotency-Key`*, header: `Origin`* | [SaveTrainerDetails](../backend/contracts/openapi.json#L12157) | 200: [RateState](../backend/contracts/openapi.json#L10032); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | SessionCSRF + StaffSession | Review |
| [`POST /api/trainers/{trainer_id}/rates`](../backend/contracts/openapi.json#L103711) · `saveTrainerRates` | path: `trainer_id`*, header: `Idempotency-Key`*, header: `Origin`* | [SaveRates](../backend/contracts/openapi.json#L11950) | 200: [RateState](../backend/contracts/openapi.json#L10032) | SessionCSRF + StaffSession | Review |
| [`GET /api/trainers/{trainer_id}/reactivation`](../backend/contracts/openapi.json#L104200) · `reviewTrainerReactivation` | path: `trainer_id`* | — | 200: [ReactivationReview](../backend/contracts/openapi.json#L10145) | StaffSession | Retain |
| [`POST /api/trainers/{trainer_id}/reactivation`](../backend/contracts/openapi.json#L104200) · `reactivateTrainer` | path: `trainer_id`*, header: `Idempotency-Key`*, header: `Origin`* | [ReactivateTrainer](../backend/contracts/openapi.json#L10076) | 200: [ReactivationState](../backend/contracts/openapi.json#L10192); 202: [ApprovalPending](../backend/contracts/openapi.json#L553) | SessionCSRF + StaffSession | Review |
| [`POST /auth/challenge`](../backend/contracts/openapi.json#L105167) · `staffChallenge` | header: `Origin`* | [Challenge](../backend/contracts/openapi.json#L1794) | 200: [AuthChallenge](../backend/contracts/openapi.json#L1208) or [SignedIn](../backend/contracts/openapi.json#L13376) | StaffFlow | Retain |
| [`POST /auth/change-password`](../backend/contracts/openapi.json#L105641) · `staffChangePassword` | header: `Origin`* | [ChangePassword](../backend/contracts/openapi.json#L1829) | 200: [PasswordChanged](../backend/contracts/openapi.json#L7552) | SessionCSRF + StaffSession | Retain |
| [`POST /auth/daily-mfa/confirm`](../backend/contracts/openapi.json#L106108) · `staffDailyMfaConfirm` | header: `Origin`* | [DailyMfaCode](../backend/contracts/openapi.json#L3045) | 200: [DailyMfaVerified](../backend/contracts/openapi.json#L3132) | SessionCSRF + StaffSession | Retain |
| [`POST /auth/daily-mfa/enroll`](../backend/contracts/openapi.json#L106575) · `staffDailyMfaEnroll` | header: `Origin`* | [Input](../backend/contracts/openapi.json#L5416) | 200: [DailyMfaEnrollment](../backend/contracts/openapi.json#L3069) | SessionCSRF + StaffSession | Retain |
| [`POST /auth/daily-mfa/verify`](../backend/contracts/openapi.json#L107042) · `staffDailyMfaVerify` | header: `Origin`* | [DailyMfaCode](../backend/contracts/openapi.json#L3045) | 200: [DailyMfaVerified](../backend/contracts/openapi.json#L3132) | SessionCSRF + StaffSession | Retain |
| [`GET /auth/email-change`](../backend/contracts/openapi.json#L107509) · `pendingStaffEmailChange` | — | — | 200: [PendingEmail](../backend/contracts/openapi.json#L8361) | StaffSession | Review |
| [`POST /auth/email-change/{change_id}/cancel`](../backend/contracts/openapi.json#L107953) · `cancelStaffEmailChange` | path: `change_id`*, header: `Origin`* | — | 200: [EmailState](../backend/contracts/openapi.json#L4746) | SessionCSRF + StaffSession | New |
| [`POST /auth/email-change/{change_id}/reconcile`](../backend/contracts/openapi.json#L108420) · `reconcileStaffEmailChange` | path: `change_id`*, header: `Origin`* | — | 200: [EmailState](../backend/contracts/openapi.json#L4746) | SessionCSRF + StaffSession | [18.3](#email-verification) |
| [`POST /auth/email-change/{change_id}/send`](../backend/contracts/openapi.json#L108887) · `sendStaffEmailCode` | path: `change_id`*, header: `Origin`* | — | 200: [EmailState](../backend/contracts/openapi.json#L4746) | SessionCSRF + StaffSession | [21.5](#email-verification) |
| [`POST /auth/email-change/{change_id}/verify`](../backend/contracts/openapi.json#L109354) · `verifyStaffEmailChange` | path: `change_id`*, header: `Origin`* | [EmailCode](../backend/contracts/openapi.json#L4602) | 200: [EmailState](../backend/contracts/openapi.json#L4746) | SessionCSRF + StaffSession | [19.8](#email-verification) |
| [`POST /auth/forgot-password`](../backend/contracts/openapi.json#L109831) · `staffForgotPassword` | header: `Origin`* | [ForgotPassword](../backend/contracts/openapi.json#L4926) | 200: [RecoveryStarted](../backend/contracts/openapi.json#L10535) | No declared staff security | Retain |
| [`GET /auth/policy`](../backend/contracts/openapi.json#L110292) · `staffAuthPolicy` | — | — | 200: [AuthPolicy](../backend/contracts/openapi.json#L1244) | No declared staff security | Retain |
| [`POST /auth/refresh`](../backend/contracts/openapi.json#L110731) · `staffRefresh` | header: `Origin`* | [Input](../backend/contracts/openapi.json#L5416) | 200: [Refreshed](../backend/contracts/openapi.json#L10549) | SessionCSRF + StaffSession | Retain |
| [`POST /auth/reset-password`](../backend/contracts/openapi.json#L111198) · `staffResetPassword` | header: `Origin`* | [ResetPassword](../backend/contracts/openapi.json#L11177) | 200: [PasswordReset](../backend/contracts/openapi.json#L7612) | StaffFlow | Retain |
| [`GET /auth/session`](../backend/contracts/openapi.json#L111664) · `staffSessionBootstrap` | — | — | 200: [SessionBootstrap](../backend/contracts/openapi.json#L12398) | StaffSession | Retain |
| [`POST /auth/sign-in`](../backend/contracts/openapi.json#L112108) · `staffSignIn` | header: `Origin`* | [SignIn](../backend/contracts/openapi.json#L13339) | 200: [AuthChallenge](../backend/contracts/openapi.json#L1208) | No declared staff security | Review |
| [`POST /auth/sign-out`](../backend/contracts/openapi.json#L112569) · `staffSignOut` | header: `Origin`* | [SignOut](../backend/contracts/openapi.json#L13364) | 200: [SignedOut](../backend/contracts/openapi.json#L13400) | SessionCSRF + StaffSession | Retain |
| [`GET /health/live`](../backend/contracts/openapi.json#L113036) · `healthLive` | — | — | 200: [Live](../backend/contracts/openapi.json#L5561) | No declared staff security | Retain |
| [`GET /health/ready`](../backend/contracts/openapi.json#L113475) · `healthReady` | — | — | 200: [Ready](../backend/contracts/openapi.json#L10253) | No declared staff security | Retain |
| [`GET /me`](../backend/contracts/openapi.json#L113914) · `staffMe` | — | — | 200: [SessionInfo](../backend/contracts/openapi.json#L12779) | StaffSession | Retain |

### Query structure and local timings

The [endpoint index](#http-endpoint-index) classifies every method and path. The 55 rewritten operations link to their implementation rules and measurements below. **Review** marks 64 candidates for further profiling. **Retain** marks 85 operations to revisit if evidence changes. **New** marks email cancellation, which has no comparable earlier route. These labels describe coverage. No timing is implied for unmeasured routes.

**How to read the figures.** Use the right-hand figure as a rough local reference for that scenario. SQL counts SQLAlchemy cursor executions, including batched statements. It excludes trigger internals, commits and network packets. Milliseconds measure the median local request against isolated PostgreSQL with simulated identity. They exclude public network latency, Lambda startup, real provider calls, file transfers and device rendering. The browser measurements below identify their own timing window. No production latency target or current AWS percentile has been measured here.

The comparison used matched requests and roles, typically six samples per version in alternating blocks. The representative schedule had 12 weekly sessions in 90 days. Email verification started at `3847a98`. Other command comparisons started at `e75a172` and used the cumulative changes for that group. Measured revisions differ. Do not add these independent scenarios together. Weekly preview, PDF handling and catalogue reservation use the later comparisons from `97f364a` where indicated.

#### Login preparation

After the challenge, the client requests one [authorized snapshot](../backend/app/api/portal_initial.py). The server groups the dashboard and eligible first pages, including their scoped details. Prepared records use the same access checks as direct reads. Opening a retained, authorized record needs no new foreground read.

| Verify through dashboard | HTTP requests | SQL executions |
| --- | ---: | ---: |
| Owner | 120 → 2 | 2,981 → 59 |
| Admin | 117 → 2 | 2,938 → 58 |
| Trainer | 21 → 2 | 593 → 54 |

The Owner’s two requests used ten executions for the challenge and 49 for `GET /api/portal/initial`. In a separate eight-pair local Chromium comparison, the optimized initial GET took 254.5 ms and Verify to visible dashboard took 460.5 ms. With a simulated 150 ms GET delay the dashboard took 548 ms. Password entry and the signed-out check precede this interval. The Owner payload was roughly 705 KiB.

For the Owner, requesting Sessions page two fell from eleven calls and 391 executions to one call and 16 executions. Opening those ten prepared session records made zero further calls. [Role parity tests](../backend/tests/test_directory_api.py) compare prepared projections with permitted direct reads.

#### Email verification

Send, verify and reconcile lock the actor and target, record intent before a provider write, then recheck identity, session epoch, MFA and lease. Recover a lost response by reading back the original request. A completed change cannot resend a code.

| Operation | Workload | SQL before → after | Local ms before → after |
| --- | --- | ---: | ---: |
| `POST /auth/email-change/{change_id}/send` | Send code as Trainer | 119 → 10 | 89.6 → 21.5 |
| `POST /auth/email-change/{change_id}/reconcile` | Reconcile lost verification | 99 → 11 | 77.2 → 18.3 |
| `POST /auth/email-change/{change_id}/verify` | Verify as Owner | 100 → 13 | 78.3 → 19.8 |

#### Staff onboarding

One [ordered locking query](../backend/app/api/staff_authority.py) checks staff, linked Trainer, identity, account and session. Reserve a unique address or invitation under lock. Revalidate after provider calls. The same retry key must never issue a second invitation.

| Operation | Workload | SQL before → after | Local ms before → after |
| --- | --- | ---: | ---: |
| `POST /api/owner-profile/email-change` | Reserve Owner email | 36 → 14 | 149.8 → 134.0 |
| `POST /api/trainers/{trainer_id}/email-change` | Reserve managed Trainer email | 47 → 20 | 38.9 → 31.3 |
| `POST /api/staff/trainers` | Create Trainer and invite | 91 → 30 | 68.7 → 44.5 |

#### Approval decisions

Read the scoped proposal with the actor’s receipt. Reuse [locks](../backend/app/api/transaction_locks.py) only in the transaction or savepoint that acquired them. Serialize cancellation against approval and recheck authority across external calls.

| Operation | Workload | SQL before → after | Local ms before → after |
| --- | --- | ---: | ---: |
| `POST /api/admin-requests/{identity}/decision` | Approve content | 43 → 20 | 33.9 → 22.8 |
| `POST /api/staff/admins` | Create Admin | 65 → 30 | 39.7 → 25.6 |
| `POST /api/requests/{request_id}/resolve` | Approve session time | 71 → 43 | 93.0 → 61.4 |
| `POST /api/admin-requests/{identity}/decision` | Approve Trainer creation | 122 → 49 | 80.3 → 53.0 |

#### Package changes and Undo

Read the purchase and reversible event by key. [Delete eligible bookings](../backend/app/api/package_action_save.py) by ID and version in a set. Scope notices to authorized recipients. Undo must check the latest event, expiry and credit history.

| Operation | Workload | SQL before → after | Local ms before → after |
| --- | --- | ---: | ---: |
| `POST /api/clients/{client_id}/purchases/{purchase_id}/actions` | Deactivate package | 41 → 13 | 40.2 → 27.3 |
| `POST /api/clients/{client_id}/purchases/{purchase_id}/actions` | Delete future sessions | 45 → 16 | 54.8 → 42.7 |
| `GET /api/package-actions/{identity}/undo-review` | Review deletion Undo | 46 → 8 | 32.3 → 14.9 |
| `POST /api/package-actions/{identity}/undo` | Undo deletion | 116 → 14 | 83.7 → 36.4 |

#### Reactivation

Read acknowledgements, debits and occupancy together for the locked bookings. Restore only records belonging to the selected deactivation. Recheck conflicts and calendar versions when applying the reviewed dates.

| Operation | Workload | SQL before → after | Local ms before → after |
| --- | --- | ---: | ---: |
| `POST /api/clients/{client_id}/packages/{purchase_id}/reactivation-review` | Preview new dates | 20 → 8 | 18.7 → 17.2 |
| `POST /api/clients/{client_id}/packages/{purchase_id}/reactivation` | Restore package | 69 → 18 | 57.6 → 37.2 |
| `POST /api/clients/{client_id}/reactivation` | Restore client | 217 → 37 | 128.1 → 48.3 |

#### Client assignment

Group lifecycle events by purchase and deduplicate weekly requirements. Limit [conflict reads](../backend/app/api/client_assignment.py) to eligible Trainers and overlapping intervals. Preserve historical responsibility and compare the locked scope with the preview.

| Operation | Workload | SQL before → after | Local ms before → after |
| --- | --- | ---: | ---: |
| `POST /api/clients/{client_id}/trainer-assignment` | Reassign current Trainer | 183 → 38 | 131.2 → 73.0 |
| `POST /api/clients/{client_id}/deactivation` | Deactivate client | 49 → 27 | 36.6 → 34.2 |
| `POST /api/clients/{client_id}/reactivation-review` | Preview client restoration | 20 → 9 | 16.1 → 13.2 |

#### Weekly schedules

Project only required booking and Trainer columns on preview. Share [conflict checks](../backend/app/api/calendar_conflicts.py) and exclude only bookings being moved. Save locks full rows, rechecks supervision and updates both endpoints together.

| Operation | Workload | SQL before → after | Local ms before → after |
| --- | --- | ---: | ---: |
| `POST /api/clients/{client_id}/weekly-schedule-review` | Preview with five clients | 22 → 10 | 12.59 → 11.86 |
| `POST /api/clients/{client_id}/weekly-schedule` | Save weekly edit | 182 → 36 | 133.2 → 71.5 |
| `POST /api/clients/{client_id}/weekly-schedule` | Propose weekly edit | 46 → 25 | 43.8 → 37.1 |
| `POST /api/clients/{client_id}/weekly-schedule` | Repeat weekly proposal | 32 → 15 | 26.7 → 20.0 |
| `POST /api/trainers/{trainer_id}/availability` | Propose availability | 30 → 15 | 29.3 → 27.1 |
| `POST /api/trainers/{trainer_id}/availability` | Repeat availability proposal | 23 → 9 | 16.7 → 10.7 |
| `POST /api/trainers/{trainer_id}/availability` | Save availability directly | 27 → 14 | 21.1 → 16.8 |

Preview timings use 40 warmed reads per version. At 30 clients the median changed from 14.24 to 13.74 ms and the 90th percentile was effectively flat. The SQL comparison retains the original baseline.

#### Trainer deactivation

Load sessions and alternatives together. [Index overlapping intervals](../backend/app/api/trainer_deactivation.py) once per review and group notice recipients. Recheck assignment and finality after locking before moving bookings and revoking access atomically.

| Operation | Workload | SQL before → after | Local ms before → after |
| --- | --- | ---: | ---: |
| `GET /api/trainers/{trainer_id}/deactivation-review` | First deactivation review | 24 → 13 | 400.9 → 358.3 |
| `GET /api/trainers/{trainer_id}/deactivation-review` | Repeat deactivation review | 24 → 13 | 18.0 → 14.8 |
| `POST /api/trainers/{trainer_id}/deactivation-review` | Review replacements | 25 → 13 | 20.1 → 14.0 |
| `POST /api/trainers/{trainer_id}/deactivation` | Deactivate Trainer and move 12 bookings | 238 → 41 | 172.7 → 79.2 |

#### Booking changes

Reuse the locked purchase roster and ordered Undo evidence. Use one clock for schedule checks and apply versioned position changes together. Review requests remain distinct from direct changes.

| Operation | Workload | SQL before → after | Local ms before → after |
| --- | --- | ---: | ---: |
| `POST /api/sessions/{session_id}/postponement` | Postpone booking | 176 → 37 | 126.6 → 67.6 |
| `POST /api/sessions/{session_id}/time-change` | Change time | 65 → 32 | 53.8 → 36.4 |
| `POST /api/sessions/{session_id}/trainer-change` | Change Trainer | 63 → 31 | 42.0 → 30.5 |
| `POST /api/sessions/{session_id}/postponement` | Request postponement | 44 → 26 | 36.0 → 26.7 |
| `POST /api/sessions/{session_id}/time-change` | Request time change | 45 → 25 | 35.7 → 27.2 |
| `POST /api/sessions/{session_id}/trainer-change` | Request Trainer change | 43 → 24 | 33.9 → 26.9 |

#### Session Undo

Group booking fingerprints and load only relevant [immutable evidence](../backend/app/api/session_mutation_journal.py). Check event order, custody and downstream dependencies. Repeat authorization across storage reads. Legacy handoff records opening only.

| Operation | Workload | SQL before → after | Local ms before → after |
| --- | --- | ---: | ---: |
| `GET /api/session-changes/{identity}/undo-review` | Review 12-session Undo, first visit | 137 → 26 | 297.9 → 255.8 |
| `POST /api/session-changes/{identity}/undo` | Undo postponement | 389 → 45 | 219.8 → 59.3 |
| `POST /api/sessions/{session_id}/handoff` | Record legacy opening | 45 → 24 | 33.1 → 26.5 |
| `GET /api/session-changes/{identity}/undo-review` | Review single Undo | 41 → 17 | 27.7 → 15.4 |
| `POST /api/session-changes/{identity}/undo` | Reverse one opening | 105 → 30 | 63.8 → 30.4 |

#### Plan review and copy

Read the eligible previous session and ordered rows in groups. Lock and recheck source and target, including signed history and client identity. Batch parent inserts, prescriptions and details. Do not copy recordings.

| Operation | Workload | SQL before → after | Local ms before → after |
| --- | --- | ---: | ---: |
| `GET /api/sessions/{session_id}/plan-review` | Review exercise plan | 36 → 13 | 31.8 → 17.0 |
| `GET /api/sessions/{session_id}/previous-plan` | Find previous plan | 52 → 18 | 37.3 → 20.6 |
| `POST /api/sessions/{session_id}/copy-plan` | Copy six exercises | 138 → 55 | 94.6 → 52.7 |

#### Plan and notes

Batch plan changes and versioned corrections. Preserve per-result history. A plan needs only an exercise name from the user. Send empty strings for missing weight, reps, rounds and rest, plus an empty details list when appropriate. Personal Notes retains measurements and stays out of the client summary. Summary saves do not rewrite exercise rows.

| Operation | Workload | SQL before → after | Local ms before → after |
| --- | --- | ---: | ---: |
| `POST /api/sessions/{session_id}/plan` | Replace plan | 100 → 39 | 96.9 → 64.1 |
| `POST /api/sessions/{session_id}/outcome` | Save six outcomes | 60 → 32 | 48.4 → 40.1 |
| `POST /api/sessions/{session_id}/outcome` | Correct six outcomes | 66 → 32 | 47.5 → 37.5 |
| `POST /api/sessions/{session_id}/summary` | Save client summary | 47 → 26 | 33.3 → 25.6 |

#### Signing and completion

Reuse the reviewed evidence and verify both required signatures against the locked session. Concurrent completion must produce one debit and the corresponding pay and notice effects. Missing exercise targets cannot create measured progress.

| Operation | Workload | SQL before → after | Local ms before → after |
| --- | --- | ---: | ---: |
| `GET /api/sessions/{session_id}/acknowledgement-review` | Review before signing | 30 → 13 | 21.4 → 14.3 |
| `POST /api/sessions/{session_id}/sign-offs` | Save client signature | 37 → 15 | 29.8 → 17.3 |
| `POST /api/sessions/{session_id}/sign-offs` | Save Trainer signature | 37 → 15 | 26.4 → 15.3 |
| `GET /api/sessions/{session_id}/acknowledgement-review` | Review both signatures | 30 → 13 | 20.5 → 13.0 |
| `POST /api/sessions/{session_id}/acknowledgement` | Complete session | 46 → 26 | 39.9 → 29.1 |

#### Recording upload

Read the scoped plan item and asset without rebuilding the full display. Reserve, authorize upload and verify the object before the locked commit. Keep ownership, size checks and recovery for a lost commit. Upload time is separate.

| Operation | Workload | SQL before → after | Local ms before → after |
| --- | --- | ---: | ---: |
| `POST /api/session-media/intents` | Reserve recording | 41 → 16 | 36.5 → 30.1 |
| `POST /api/session-media/intents/{key}/upload` | Issue upload permission | 41 → 15 | 34.6 → 16.1 |
| `POST /api/session-media/intents/{key}/commit` | Commit verified recording | 139 → 50 | 131.3 → 74.9 |

#### Recording playback

Check the scoped booking and active exercise directly. Issue a short-lived playback URL only for the current asset. Recheck its version after download to reject stale or replaced media.

| Operation | Workload | SQL before → after | Local ms before → after |
| --- | --- | ---: | ---: |
| `GET /api/sessions/{identity}/exercises/{item_id}/video/review` | Review recording | 36 → 13 | 23.7 → 16.5 |
| `GET /api/sessions/{identity}/exercises/{item_id}/video` | Issue playback URL | 75 → 24 | 49.7 → 25.3 |
| `GET /api/sessions/{identity}/exercises/{item_id}/video/check` | Check playback version | 37 → 12 | 25.6 → 12.8 |

#### Assessment PDFs

Authorize the Owner, check the person version, snapshot the answers and record preparation together. Release the connection before rendering. Retry with the original key after reauthorization. Review and confirmed import each parse the submission in one [isolated worker](../backend/app/assessment_pdf_worker.py) with per-document checks. Reparse the actual bytes and verify the review hash before committing all changes together.

| Operation | Workload | SQL before → after | Local ms before → after |
| --- | --- | ---: | ---: |
| `POST /api/people/{person_id}/assessment-pdfs/export` | Export 11 health forms | 21 → 12 | 668.7 → 629.7 |
| `POST /api/people/{person_id}/assessment-pdfs/review` | Review three PDFs | 20 → 9 | 1,193.2 → 430.7 |
| `POST /api/people/{person_id}/assessment-pdfs/import` | Import three PDFs | 36 → 21 | 1,153.8 → 480.1 |

The later timings cover six fixtures per version with one changed form and two blank returns. SQL counts use the earlier matched comparison. Single-file review and import were slightly slower at 410.1 and 414.2 ms. A later [connection lifetime fix](../backend/tests/test_assessment_pdf_exchange.py) releases the connection before rendering all eleven templates. Export timing predates that fix. The entire import batch shares 256 MiB, three CPU seconds and five wall seconds. Reject a failed batch without a partial write.

#### Exercise library and sharing

Check names by the trimmed-name index plus [exceptional candidates](../backend/migrations/versions/20261213_0061_exercise_names.py). Recheck names under lock at publication. When media is present, verify bytes outside the transaction and reauthorize before committing. Authorize report sharing separately and exclude private fields.

| Operation | Workload | SQL before → after | Local ms before → after |
| --- | --- | ---: | ---: |
| `POST /api/exercise-library/save-intents` | Reserve at 2,000 entries | 9 → 8 | 26.24 → 11.35 |
| `POST /api/exercise-library/save-intents/{key}/commit` | Publish exercise | 39 → 14 | 30.9 → 15.7 |
| `POST /api/report-sharing` | Authorize progress report | 17 → 7 | 15.9 → 9.6 |
| `POST /api/report-sharing` | Authorize session report | 26 → 17 | 20.5 → 15.4 |

The later reservation comparison used 24 samples per version. At 30 entries the median fell from 10.09 to 8.83 ms. The capacity check can still scan up to 2,001 names. The number of exceptional names affects the work.

#### Report delivery

Project only the requested report and recipient. Look up actor receipts by exact key or fingerprint in one query, giving the key precedence. Require another review for a changed recipient. Reusing a key for different content returns HTTP 409. Queueing does not prove delivery.

| Operation | Workload | SQL before → after | Local ms before → after |
| --- | --- | ---: | ---: |
| `POST /api/report-sharing/review` | Review progress report | 17 → 7 | 17.9 → 16.6 |
| `POST /api/report-email/review` | Review progress email | 18 → 8 | 16.4 → 11.1 |
| `POST /api/report-email` | Queue progress email | 23 → 12 | 19.5 → 15.3 |
| `POST /api/report-sharing/review` | Review session report | 26 → 17 | 25.0 → 22.4 |

#### Updating these measurements

Compare identical inputs, roles and response shapes. Verify persisted changes, denied access, concurrency and same-key recovery. Repeat with larger real-world rosters and longer histories, inspect query plans and record regressions too. Keep stress limits separate from normal workloads. Update the operation row, measurement scope and the [journey](journey.md) together.

### Request and response schema index

Source-derived schema navigation; required fields alone are not a complete payload specification. Follow the linked JSON for optional fields, bounds, enums and additional-property rules.

| Schema | Required fields / shape |
| --- | --- |
| [AcknowledgementReview](../backend/contracts/openapi.json#L4) | `sessionId`, `version`, `expected`, `previousMethod`, `used`, `total` |
| [AcknowledgementSaved](../backend/contracts/openapi.json#L62) | `sessionId`, `version`, `acknowledgementId`, `method`, `sequence`, `used`, `savedAt` |
| [AdminContact](../backend/contracts/openapi.json#L113) | `birthday`, `gender`, `id`, `phone_country_code`, `phone_number` |
| [AdminCreated](../backend/contracts/openapi.json#L149) | `id`, `name`, `email`, `role`, `invitation` |
| [AdminDecision](../backend/contracts/openapi.json#L191) | `expectedVersion`, `decision` |
| [AdminDetails](../backend/contracts/openapi.json#L216) | `id`, `version`, `status`, `details`, `approvalNeeded` |
| [AdminPage](../backend/contracts/openapi.json#L263) | `identity`, `page`, `pageCount`, `total`, `query`, `status`, `gender`, `items` |
| [AdminRequestView](../backend/contracts/openapi.json#L322) | `id`, `version`, `actorId`, `actorName`, `operation`, `area`, `body`, `status`, `createdAt`, `resolvedAt`, `resolvedBy` |
| [AdminUpdate](../backend/contracts/openapi.json#L412) | `expectedVersion`, `operation` |
| [ApprovalControls](../backend/contracts/openapi.json#L462) | `addClient`, `availability`, `fixedWeeklySchedule`, `managePackages`, `sessionTime`, `trainerReassignment` |
| [ApprovalPage](../backend/contracts/openapi.json#L501) | `identity`, `page`, `pageCount`, `total`, `subject`, `items` |
| [ApprovalPending](../backend/contracts/openapi.json#L553) | `requestId` |
| [ApprovalState](../backend/contracts/openapi.json#L580) | `id`, `version`, `approvalNeeded` |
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
| [Challenge](../backend/contracts/openapi.json#L1794) | object |
| [ChangePassword](../backend/contracts/openapi.json#L1829) | `currentPassword`, `newPassword` |
| [ChangeTime](../backend/contracts/openapi.json#L1856) | `expected`, `date`, `startsAt`, `endsAt` |
| [ChangeTrainer](../backend/contracts/openapi.json#L1889) | `expected`, `trainerId` |
| [ClientAssessmentRecords](../backend/contracts/openapi.json#L1910) | `id`, `version`, `businessDate`, `people` |
| [ClientDetail](../backend/contracts/openapi.json#L1944) | `id`, `version`, `name`, `kind`, `status`, `trainer_id`, `people` |
| [ClientDetailState](../backend/contracts/openapi.json#L2008) | `id`, `version`, `people` |
| [ClientOnboardingPolicy](../backend/contracts/openapi.json#L2036) | object |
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
| [CreateClient](../backend/contracts/openapi.json#L2812) | `packageId`, `packageVersion`, `startDate`, `sessionsPerWeek`, `genderPreference`, `clientPreferences`, `type`, `people`, `trainerId`, `trainerVersion`, `fixedWeeklySchedule`, `remarks` |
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
| [DirectoryClient](../backend/contracts/openapi.json#L3279) | `id`, `version`, `name`, `kind`, `status`, `trainer_id`, `start_date`, `last_attended_at`, `gender_preference`, `remarks`, `people`, `purchases` |
| [DirectoryPackage](../backend/contracts/openapi.json#L3404) | `id`, `version`, `revision`, `status`, `name`, `total_sessions`, `validity_days` |
| [DirectoryPage](../backend/contracts/openapi.json#L3453) | `identity`, `resource`, `subject`, `page`, `pageCount`, `total`, `query`, `status`, `kind`, `gender`, `trainer`, `trainerChoices`, `typeChoices`, `value` |
| [DirectoryPerson](../backend/contracts/openapi.json#L3614) | `id`, `version`, `position`, `name`, `birthday`, `email`, `phone_country_code`, `phone_number`, `gender`, `emergency_name`, `emergency_relationship`, `emergency_country_code`, `emergency_number` |
| [DirectoryPurchase](../backend/contracts/openapi.json#L3697) | `id`, `version`, `template_id`, `template_revision`, `name`, `total_sessions`, `validity_days`, `sessions_per_week`, `free_gym`, `start_date`, `end_date`, `purchased_trainer_id`, `trainer_name`, `trainer_id`, `status`, `stage`, `used`, `schedule` |
| [DirectoryResponse](../backend/contracts/openapi.json#L3826) | `identity`, `resource`, `subject`, `page`, `pageCount`, `total`, `query`, `status`, `kind`, `gender`, `trainer`, `trainerChoices`, `typeChoices`, `value` |
| [DirectoryScope](../backend/contracts/openapi.json#L4001) | `coachingNotes`, `personalWrite`, `personalNameWrite`, `rates`, `ownAvailability`, `authority` |
| [DirectorySlot](../backend/contracts/openapi.json#L4041) | `id`, `weekday`, `starts_at`, `ends_at` |
| [DirectorySnapshot](../backend/contracts/openapi.json#L4073) | `serverAt`, `businessDate`, `timeZone`, `packagePolicy`, `trainerOnboardingPolicy`, `schemaVersion`, `viewerId`, `clients`, `trainers`, `packages` |
| [DirectoryTrainer](../backend/contracts/openapi.json#L4408) | `approve_availability`, `approve_session_time`, `approve_session_trainer`, `approve_weekly_schedule`, `availability`, `birthday`, `can_add_client`, `can_manage_packages`, `email`, `gender`, `id`, `name`, `off_peak_rate_cents`, `peak_rate_cents`, `phone_country_code`, `phone_number`, `public_profile`, `qualifications`, `status`, `trainer_type`, `version` |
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
| [InitialRead](../backend/contracts/openapi.json#L5264) | `admins`, `approvals`, `clients`, `content`, `contentDetails`, `context`, `email`, `exerciseDetails`, `exercises`, `inbox`, `packages`, `pay`, `profile`, `sessions`, `summary`, `trainers`, `weeks` |
| [Input](../backend/contracts/openapi.json#L5416) | object |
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
| [NotePatch](../backend/contracts/openapi.json#L6515) | object |
| [NoteState](../backend/contracts/openapi.json#L6546) | `id`, `version` |
| [NoteView](../backend/contracts/openapi.json#L6566) | `id`, `version`, `remarks`, `healthNotes`, `people` |
| [OnboardingAvailability](../backend/contracts/openapi.json#L6604) | object |
| [OperationalTrainer](../backend/contracts/openapi.json#L6623) | `approve_availability`, `approve_session_time`, `approve_session_trainer`, `approve_weekly_schedule`, `availability`, `birthday`, `can_add_client`, `can_manage_packages`, `email`, `gender`, `id`, `name`, `phone_country_code`, `phone_number`, `public_profile`, `qualifications`, `status`, `trainer_type`, `version` |
| [OriginalLibraryAction](../backend/contracts/openapi.json#L6753) | object |
| [OutcomeReview](../backend/contracts/openapi.json#L6760) | `sessionId`, `version`, `expected`, `durationMinutes`, `trainerComments`, `rows`, `draftRows` |
| [OutcomeRow](../backend/contracts/openapi.json#L6811) | `id`, `resultId`, `planItemId`, `name`, `loadKg`, `reps`, `sets` |
| [OutcomeSaved](../backend/contracts/openapi.json#L6893) | `sessionId`, `version`, `durationMinutes`, `trainerComments`, `rows`, `savedAt` |
| [OwnerApprovalDefaults](../backend/contracts/openapi.json#L6937) | `addClient`, `availability`, `fixedWeeklySchedule`, `managePackages`, `sessionTime`, `trainerReassignment` |
| [OwnerTrainerOnboardingPolicy](../backend/contracts/openapi.json#L6980) | `approvalDefaults`, `availability`, `trainerRates` |
| [PackageActionReview](../backend/contracts/openapi.json#L6996) | `clientId`, `clientVersion`, `purchaseId`, `purchaseVersion`, `name`, `status`, `operation`, `expected`, `eligible` |
| [PackageActionState](../backend/contracts/openapi.json#L7063) | `id`, `clientId`, `purchaseId`, `purchaseVersion`, `status`, `deletedSessionIds`, `messageId`, `undoUntil` |
| [PackageDraft](../backend/contracts/openapi.json#L7139) | `name`, `total`, `status` |
| [PackagePolicy](../backend/contracts/openapi.json#L7184) | object |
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
| [PortalContext](../backend/contracts/openapi.json#L9067) | `adminContact`, `businessDate`, `canAddClient`, `canManagePackages`, `clientAssessmentWorkflows`, `clientAssignmentWrites`, `clientCreation`, `clientDeactivationWrites`, `clientNoteWrites`, `clientOnboardingPolicy`, `clientPersonalWrites`, `clientReactivationWrites`, `clientRenewalWrites`, `clientWeeklyScheduleWrites`, `contentWorkflows`, `currentPayCycle`, `exerciseLibraryWorkflows`, `identity`, `packageActionWrites`, `packagePolicy`, `packageReactivationWrites`, `personalMessages`, `progressReportWrites`, `readCaching`, `remunerationWorkflows`, `renewalDismissalWrites`, `requestCancellationWrites`, `requestResolutionWrites`, `schemaVersion`, `serverAt`, `sessionAcknowledgementWrites`, `sessionBookingWrites`, `sessionChangeWrites`, `sessionMediaWorkflows`, `sessionOutcomeWrites`, `sessionPlanWrites`, `sessionPostponementWrites`, `sessionReads`, `sessionSummaryWrites`, `sessionUndoWrites`, `timeZone`, `trainerApprovalWrites`, `trainerAvailabilityWrites`, `trainerCreation`, `trainerDeactivationWrites`, `trainerEmailApproval`, `trainerEmailCorrections`, `trainerEmailVerification`, `trainerEmailWrites`, `trainerOnboardingPolicy`, `trainerPersonalWrites`, `trainerProfilePolicy`, `trainerRateWrites`, `trainerReactivationWrites` |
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
| [SessionClientLabel](../backend/contracts/openapi.json#L12642) | `id`, `name`, `kind`, `status`, `inactiveFromPackages` |
| [SessionDetailRead](../backend/contracts/openapi.json#L12685) | `session`, `client`, `trainer`, `purchase`, `exercisePlan`, `retiredPlanItemIds`, `exerciseResults`, `acknowledgementHistory`, `signoffHistory`, `trainerComments`, `clientSummary`, `whatsappOpenedAt`, `whatsappOpenCount` |
| [SessionInfo](../backend/contracts/openapi.json#L12779) | `user`, `csrfToken`, `expiresAt`, `accessExpiresAt` |
| [SessionPage](../backend/contracts/openapi.json#L12825) | `identity`, `page`, `pageCount`, `total`, `query`, `period`, `status`, `start`, `end`, `businessDate`, `value` |
| [SessionPlanDetailRead](../backend/contracts/openapi.json#L12930) | `id`, `value` |
| [SessionPlanRead](../backend/contracts/openapi.json#L12949) | `id`, `version`, `name`, `weight`, `reps`, `rounds`, `rest`, `notes`, `customDetails`, `videoAttached` |
| [SessionPurchaseLabel](../backend/contracts/openapi.json#L13012) | `id`, `clientId`, `trainerId`, `name`, `status`, `stage`, `total`, `used`, `validityDays`, `startDate`, `endDate` |
| [SessionResultRead](../backend/contracts/openapi.json#L13090) | `id`, `planItemId`, `name`, `loadKg`, `reps`, `sets` |
| [SessionSignaturePoint](../backend/contracts/openapi.json#L13138) | `x`, `y` |
| [SessionSummary](../backend/contracts/openapi.json#L13157) | `id`, `version`, `client_id`, `purchase_id`, `trainer_id`, `schedule_state`, `training_date`, `starts_at`, `ends_at`, `status` |
| [SessionTrainerLabel](../backend/contracts/openapi.json#L13254) | `id`, `name`, `status` |
| [ShareReport](../backend/contracts/openapi.json#L13283) | `kind`, `targetId`, `purchaseId`, `expected`, `at` |
| [SignIn](../backend/contracts/openapi.json#L13339) | `email`, `password` |
| [SignOut](../backend/contracts/openapi.json#L13364) | object |
| [SignedIn](../backend/contracts/openapi.json#L13376) | `user`, `csrfToken`, `expiresAt` |
| [SignedOut](../backend/contracts/openapi.json#L13400) | `signedOut` |
| [SignoffRead](../backend/contracts/openapi.json#L13415) | `id`, `kind`, `signerName`, `signature`, `contentSha256`, `recordedAt`, `recordedBy` |
| [Staff](../backend/contracts/openapi.json#L13467) | `id`, `name`, `email`, `role`, `trainerId` |
| [SummaryReview](../backend/contracts/openapi.json#L13539) | `sessionId`, `version`, `expected`, `summary` |
| [SummarySaved](../backend/contracts/openapi.json#L13569) | `sessionId`, `version`, `summary`, `savedAt` |
| [TrainerApprovalDefaults](../backend/contracts/openapi.json#L13600) | `addClient`, `availability`, `fixedWeeklySchedule`, `managePackages`, `sessionTime`, `trainerReassignment` |
| [TrainerCreated](../backend/contracts/openapi.json#L13643) | `id`, `invitation` |
| [TrainerDeactivationChoice](../backend/contracts/openapi.json#L13669) | `id`, `name`, `version`, `error` |
| [TrainerDeactivationReview](../backend/contracts/openapi.json#L13706) | `id`, `version`, `name`, `accountId`, `accountVersion`, `expected`, `sessions` |
| [TrainerDeactivationSelection](../backend/contracts/openapi.json#L13770) | `expected`, `replacements` |
| [TrainerDeactivationSession](../backend/contracts/openapi.json#L13798) | `id`, `version`, `clientId`, `clientName`, `purchaseId`, `trainerId`, `scheduleState`, `date`, `startsAt`, `endsAt`, `choices` |
| [TrainerDeactivationState](../backend/contracts/openapi.json#L13895) | `id`, `version` |
| [TrainerDefaultRates](../backend/contracts/openapi.json#L13921) | object |
| [TrainerMatch](../backend/contracts/openapi.json#L13940) | `trainerId`, `trainerVersion`, `matches`, `total`, `schedule` |
| [TrainerOnboardingPolicy](../backend/contracts/openapi.json#L13989) | object |
| [TrainerProfilePatch](../backend/contracts/openapi.json#L14002) | object |
| [TrainerProfilePolicy](../backend/contracts/openapi.json#L14101) | object |
| [TrainerSummary](../backend/contracts/openapi.json#L14134) | `id`, `version`, `name`, `status` |
| [UndoChange](../backend/contracts/openapi.json#L14168) | `expected` |
| [UndoPackageDeletion](../backend/contracts/openapi.json#L14183) | `expected` |
| [UndoReview](../backend/contracts/openapi.json#L14198) | `id`, `messageId`, `expected`, `expiresAt`, `count` |
| [UndoSaved](../backend/contracts/openapi.json#L14235) | `id`, `actionId`, `status`, `undoneAt` |
| [UploadEvidence](../backend/contracts/openapi.json#L14268) | `name`, `type`, `size`, `sha256` |
| [UploadLease](../backend/contracts/openapi.json#L14310) | `url`, `headers` |
| [ViewRead](../backend/contracts/openapi.json#L14332) | `identity`, `view`, `subject`, `start`, `end`, `revision`, `unchanged`, `scope`, `value` |
| [ViewScope](../backend/contracts/openapi.json#L14430) | `clientProfile`, `trainerProfile`, `limitedClient`, `outcomeCorrection`, `authority` |
| [WeeklySavedClient](../backend/contracts/openapi.json#L14465) | `id`, `version` |

### Updating a contract

Change the owning route/schema/domain and browser service together; preserve [business invariants](business-rules.md) and stable operation names. Update the generated OpenAPI snapshot through its existing verification owner, refresh this index and the affected matrix evidence links, and run meaningful backend plus real-API browser coverage. Keep detailed change decisions and failures in [Journey](journey.md); a schema change alone is not source acceptance or deployment.

<a id="explicit-report-email-local-candidate-br-065"></a>

### Explicit report email (source implementation, BR-065)

`POST /api/report-email/review` accepts the existing progress ReportSelection and returns a recipient list plus an expected-content digest. It authenticates the current staff actor, scopes the client/purchase and checks required Admin approval without queueing. `POST /api/report-email` adds `expected` and requires Idempotency-Key/CSRF; it rechecks report/recipients, commits frozen individual intents plus a receipt, and returns `{requestId, queued}`. `GET /api/report-email/{key}` reads only the original actor's durable receipt. Duplicate keys with different intent conflict; identical report content for the same actor returns the earlier receipt even with a new key. No endpoint claims provider delivery. Missing configuration, missing recipient, changed report or missing approval returns a safe conflict; foreign records remain unavailable.

The excluded internal `POST /internal/email-dispatch` route requires a dedicated purpose-bound HMAC, exact bounded body and timestamp. It accepts no report or recipient input. It is not a staff endpoint and is not exposed in the public OpenAPI contract.

### Separate signatures and fillable PDF exchange

`POST /api/sessions/{session_id}/sign-offs` records immutable client or assigned-Trainer evidence without consuming credit. `signing=true` on acknowledgement review permits signatures for corrected completed sessions; ordinary completion still rejects an already signed completion. The saved content digest and current assignment determine whether signatures satisfy completion. Receipt reads recheck current session scope. A no-show requires Trainer evidence; normal completion requires both signatures and debits once.

The [configured portal](../src/services/defaultPortalServices.js) forwards [assessment PDF operations](../src/services/portalService.js) in API mode. The Owner walkthrough covers export, import and a reopened draft. The 11 December forwarding gap is historical.

The Owner-only assessment PDF API exports all 11 original-layout templates with current answers, readonly autofill and embedded export/person/form/version identities. Review uses POST solely to carry bounded PDF bytes and performs no durable write; it retains session authentication and CSRF but requires no idempotency key. Export and import are durable writes and require keys. A visible Owner toolbar may prepare one export before a download is requested. An export receipt proves preparation only. The authorized manifest and audit commit before rendering. If rendering is interrupted, the same key, person and version recover the same snapshot after authorization. Preparing an archive leaves answers and original-file history unchanged. Confirmed imports atomically save reviewed drafts and retain original bytes; empty fields preserve existing answers, completed records require explicit reassessment, and stale review hashes are rejected. Filenames and embedded identities must both match. Uploaded PDFs are parsed in a bounded subprocess; active content, flattened forms and foreign field identities are rejected. Original downloads remain Owner-only and audited.

The staff signing UI sends optional `trainerSignature` ink with the reviewed acknowledgement command. When present, the server requires the assigned Trainer, validates the current client signature for attended completion, and retains the Trainer signature in the same transaction as completion, credit and the original receipt. Rejection rolls back all these effects. Existing completion bodies with previously saved signatures remain supported; the optional field is omitted from legacy request digests to preserve original retry identity. Signing reviews and writes use PostgreSQL Singapore time from scheduled start onward, without a late-signing cutoff.

### Daily authenticator preparation — local, disabled by default

The three daily-MFA POST routes require the staff cookie, exact Origin and session CSRF. They return404 until daily_mfa_enabled is explicitly enabled. Enrollment requires full provider MFA within five minutes and binds encrypted pending material to that session. Confirmation and verification consume one time step per account atomically; requestId recovers the prior session result without advancing verifiedAt again. Verification attempts are bounded per account to six within ten minutes; successful verification clears the attempt window. Secret/code bodies are never logged; responses are no-store. When enabled, `/me` returns dailyMfa with enroll/locked/ready state, nextCheckAt and serverTime. Other protected reads/writes enforce the daily gate at principal resolution and again in the authoritative transaction, returning423 MFA_SETUP_REQUIRED or DAILY_MFA_REQUIRED. The configured frontend locks without retiring the authenticated workspace; successful verification refreshes authority and never replays domain writes. Runtime lifetime extension requires enabled daily MFA and matching Cognito configuration. Policy rollout and live-provider acceptance remain pending.

### Directory visibility and private notes

Trainer `/api/directory` clients follow current purchase assignments, regardless of purchase start, inactivity or credit exhaustion. This basic projection does not grant private coaching-note or write authority. Directory remarks are redacted unless an active started purchase with remaining credits grants coaching scope; health notes remain outside the projection. The profile requests private notes only when that scope is present. Session-specific authority remains independently enforced.

For active clients, `scope.personalWrite` also permits an active Trainer with the Owner’s `addClient` grant and an assigned active purchase with remaining credits, including a future start. The existing client detail save, retry and receipt lookup check current permission and assignment. Trainer contact requests send empty `remarks` and omit per-person `healthNotes`. The server preserves the stored values and rejects attempts to include private edits. Revocation changes the directory authority and blocks further saves or receipt reads.


### Trainer grants and session files

The four scheduling flags in `approvalNeeded` mean approval is required when true. The two explicit grants `addClient` and `managePackages` allow the action when true. Owner creation defaults to four false flags and both grants true. Admin creation defaults to the inverse. Context exposes `canAddClient` and `canManagePackages`. Either grant makes package choices available during initial preparation. Migration 0063 initializes the separate package grant to false for existing Trainers.

[Assessment operations](../backend/app/api/assessments.py) recheck the current grant and eligible assignment for Trainer reads, drafts, completion and receipt recovery. Form PDF exchange remains Owner-only. [Renewal](../backend/app/api/client_renewal.py) restricts the new Trainer purchase to self. [Package actions](../backend/app/api/package_action_review.py) also check ownership of every remaining booking. Review and commit enforce the same scope.

For session export, `videoIds` identifies exercise rows. The report review and authorization return PDF inputs, never recording bytes. Owner and assigned Trainer preparation can start in the dialog. Admin proposals require an explicit action. For each selected recording the browser uses the existing recording review, compares the session version, binds the asset ID to the read lease, verifies type, size and SHA-256 and performs the post-download ID and version check. The session-scoped `loadVideo` export result contains the blob and its expiry. Ordinary playback continues to return a blob or null. Native sharing and external delivery are outside the HTTP contract.

### Bounded Admin approval reads (local caching candidate)

`GET /api/portal/approvals?page=1` reads the actual frozen Admin operation proposals, separately from their inbox notices. It requires authenticated session binding and current operations authority. Owner sees all proposals; Admin sees only their own; Trainer is denied. SQL count and stable created-at-descending/ID ordering precede OFFSET/LIMIT10. Response: `identity`, `page`, `pageCount`, `total`, `subject:null`, `items:AdminRequestView[]`. `?subject=<UUID>` uses the identical actor scope, returns one complete review record, or404. It supports recovering an original pending decision outside the current page. No new AWS resource or database table is introduced.

The browser stores exact pages/subjects in per-login memory (approval freshness2min, three list pages, shared detail working set). Fresh opens share/reuse reads. Explicit Refresh can revalidate the visible page. Original uncertain decisions reconcile their actor-owned receipt separately and never use a cached result as proof of completion. Decisions continue to enforce reviewed versions and current authority transactionally. The generated contract includes these operations; whole-candidate CI and deployment acceptance remain pending.

### Negotiated bounded reads and selector projections (local caching candidate)

`SessionInfo.readCaching` negotiates the scoped read protocol. Enabled clients bootstrap `/api/portal/context` for capabilities, business date, calendar/pay bounds and client-creation eligibility without downloading full Clients/Trainers/Packages. Profile and passive email reads may run concurrently after authenticated identity. Existing full-directory clients remain compatible. Scoped endpoints preserve current session binding, daily-MFA enforcement and role/record authorization; a cache hit never authorizes a write.

`GET /api/portal/catalogue` accepts `selection=true` only for active package selection without a subject. This returns the normal bounded ten-row page, ordered by ID ascending to preserve the existing default package choice; catalogue management keeps its own ordering. Exact selected records load through the independently authorized subject query so pagination/search cannot silently replace a draft's selection. The optional `selection` response flag is omitted when false. Exercise selectors use bounded active catalogue pages and share their query identity with warm-up/library reads.

`GET /api/sessions/{session_id}/plan-review?include_catalogue=true` optionally returns `exerciseChoices`, an exact map from saved distinct names to `active`, `inactive` or `custom`. The server classifies all names in one query after checking session authority. Omission preserves the prior review payload. The editable draft uses this classification without sending it as command data; immutable plan-save input and receipt semantics are unchanged.

Browser cache entries are private to the current login and verified authority. Ordinary POST writes fence affected cache entries before and after the response, including ambiguous failures. Read-only trainer-matching/schedule/reactivation/PDF previews do not invalidate business data merely because they use POST. Unknown mutation dependencies remain conservatively invalidated. Only validated new Owner profile saves may advance an exact reviewed cached version; historical receipts never overwrite newer records. Known command families invalidate their affected domains, including query memberships and summaries; unknown commands conservatively invalidate all. This is domain-level dependency tracking, not per-record invalidation for every command. Validated historical media/library receipts invalidate the same affected domains without replaying the original mutation.
