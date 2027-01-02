# Clients and packages

*Documentation review · 2 January 2027, 21:34 SGT*

[API menu](index.md) · [Shared rules](identity-and-staff.md#transport-authority-and-recovery) · [OpenAPI](../../backend/contracts/openapi.json)

## HTTP operations

<!-- workflows -->
[Client activity and attendance](#client-activity-and-attendance) · [Directory visibility and private notes](#directory-visibility-and-private-notes) · [Client onboarding and renewal](#client-onboarding-and-renewal) · [Assessment exchange](#assessment-exchange) · [Assessment PDFs](#assessment-pdfs) · [Package command examples](#package-command-examples) · [Package changes and Undo](#package-changes-and-undo) · [Reactivation](#reactivation) · [Client assignment](#client-assignment) · [Weekly schedules](#weekly-schedules) · [Progress and report history](#progress-and-report-history)
<!-- /workflows -->

Choose a workflow to see its rules and routes together. Select a method and path for the full OpenAPI definition or a schema name for its fields. An asterisk marks a required parameter.

## Client activity and attendance

Directory status filtering, counts and ordering use participation across all purchases under [BR-039](../business-rules.md#br-039). The stored lifecycle `status` still controls manual deactivation. `DirectoryClient.last_attended_at` is nullable and uses the Singapore offset. It covers all authorized signed and completed visits, independently of history pagination. A Trainer sees only visits they trained. Session labels may include `inactiveFromPackages: true` when no purchase has usable credits and the client has purchase history. A client without purchase history has no exhaustion flag. Absence means false. The server calculates the flag across purchases because a calendar range or single session can contain only part of the purchase history. No additional profile request or contact fields are needed.

For Pending clients, `intake_remaining` contains the number of incomplete forms for each person in directory order. Each count is between 0 and 11 and uses distinct forms whose current revision is completed. This field is null for clients outside intake and viewers without form access. The directory exposes no answers. When the field is absent or null, the UI must not infer a count. Purchase records determine whether a package is missing.

Calendar and detail responses use the same intake rule as the directory. A session client label includes `intakePending` only when true. It carries no assessment answers or per-person counts. The stored lifecycle and package exhaustion indicators remain independent. See [calendar and session details](sessions-and-media.md#calendar-and-session-details).

**Browser operations**

| Named operation | Source status | Permission policy | Real API evidence owners |
| --- | --- | --- | --- |
| `clientService.getAll` | Connected | authenticated | [`test_directory_api.py`](../../backend/tests/test_directory_api.py); [`records.spec.js`](../../tests-api/records.spec.js) |
| `clientService.getById` | Connected | authenticated | [`test_directory_api.py`](../../backend/tests/test_directory_api.py); [`test_client_notes.py`](../../backend/tests/test_client_notes.py); [`records.spec.js`](../../tests-api/records.spec.js) |

<!-- routes directory portal/directory clients -->
<!-- operations client-activity-and-attendance -->
| Method, path and operation | Parameters | Body | Success responses | Transport security |
| --- | --- | --- | --- | --- |
| [`GET /api/directory`](../../backend/contracts/openapi.json#L41342) · `staffDirectory` | — | — | 200 [DirectorySnapshot](../../backend/contracts/openapi.json#L4327) | StaffSession |
| [`GET /api/portal/directory`](../../backend/contracts/openapi.json#L60019) · `readPortalDirectoryPage` | query `resource`*, query `page`, query `locate`, query `subject`, query `revision`, query `query`, query `status`, query `kind`, query `gender`, query `trainer`, query `assigned`, query `frequency`, query `prepare` | — | 200 [DirectoryResponse](../../backend/contracts/openapi.json#L4070) | SessionCSRF + StaffSession |
| [`GET /api/clients`](../../backend/contracts/openapi.json#L25841) · `listClients` | query `limit`, query `offset` | — | 200 [Page_ClientSummary_](../../backend/contracts/openapi.json#L7623) | StaffSession |
| [`POST /api/clients`](../../backend/contracts/openapi.json#L26309) · `createClient` | header `Idempotency-Key`*, header `Origin`* | [CreateClient](../../backend/contracts/openapi.json#L3014) | 200 [CreatedClient](../../backend/contracts/openapi.json#L3143)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L620) | SessionCSRF + StaffSession |
| [`GET /api/clients/{client_id}`](../../backend/contracts/openapi.json#L26812) · `getClient` | path `client_id`* | — | 200 [ClientDetail](../../backend/contracts/openapi.json#L2129) | StaffSession |
<!-- /operations client-activity-and-attendance -->

[API menu](index.md) · [Category workflows](#http-operations)

## Directory visibility and private notes

The shared directory accepts queries up to 400 characters. Client names can include two people and the separator ` & ` within that limit. Each person’s name is limited to 200 characters. Creation and editing check the combined value before writing. Trainer and Admin search fields accept a complete staff name up to 200 characters. The Admin endpoint applies the same 200-character limit.

In the Trainer’s Assigned Clients list, request the clients page with `assigned=true` and the selected `trainer` ID. Omit `frequency` or send 0 for all frequencies. Values 1–7 select sessions per week. Match active current or queued purchases for this Trainer before counting and paging unique clients. Another Trainer’s package cannot qualify the client. Show one row with the client’s name and type. Open the client’s Package tab for purchase details.

[Client notes](../../src/features/clients/useClientNotes.js) must match the profile and individual versions. A superseded read can repeat once. A newer version for the same client or person triggers one profile refresh. Only a matching read under current access can display those notes. A second conflict stops automatic recovery. A denial removes retained notes.

An interrupted Save belongs to the same login and client. Health / Limitation Notes and Remarks each retain their own field, reviewed version and key. Reopening one panel restores only its matching request. Other panels and clients remain usable. A combined patch must wait for any overlapping save. The server still checks the shared client version on every write and rejects stale edits. After a version rejection, the editor keeps the proposed contact details or note. The next confirmation compares the proposal with a fresh authorised read of the same client and people.

During a profile access check, keep the review and original values visible with Confirm disabled and Cancel available. Resume the same decision when the check confirms unchanged permission. Under the [access rules](../business-rules.md#access-and-identity), confirmed loss of viewing access closes the affected editor and confirmation and clears private state immediately. Losing only the right to edit hides new actions. Preserve the open review and let the API decide its submission. Keep an already submitted Save locked while viewing remains authorised. On refusal, close the obsolete review, refresh permitted details and explain once. A late receipt check cannot resubmit after access is revoked. Omitting a grant from a response or failing to read a receipt does not establish a permission change. Restoring lost viewing access requires a new review.

A direct profile read and a preloaded profile for the same authorised client can both return `scope.temporaryCover` for a Trainer with [active cover](../business-rules.md#br-015). This permits viewing the profile, coaching notes, progress and saved health forms through their scoped reads. It adds no roster member, mutation, PDF exchange, report export or unrelated booking. Check current authority on every request. The flag explains access to coaching notes. It does not cancel a separate qualifying purchase for this client, even one with a future start. Evaluate contact edits, health forms and own-purchase commands independently under [BR-004](../business-rules.md#br-004) and [BR-038](../business-rules.md#br-038). A covering Trainer cannot review or submit client deactivation (403) or a package action on the covered purchase (404), including with another actor’s valid review. See the [HTTP regression](../../backend/tests/test_directory_api.py). Discard stale details on denial. Other purchases can independently grant access.

Trainer `/api/directory` clients follow current purchase assignments, regardless of purchase start, inactivity or credit exhaustion. This basic projection does not grant private coaching-note or write authority. Directory remarks are redacted unless an active started purchase with remaining credits grants coaching scope. Health notes remain outside the projection. A separate profile read can request private notes with coaching scope or active cover. Cover alone grants no note edits. Session-specific authority remains independently enforced.

For active clients, `scope.personalWrite` also permits an active Trainer with the `addClient` grant and an assigned active purchase with remaining credits, including a future start. The existing client detail save, retry and receipt lookup check current permission and assignment. Trainer contact requests send empty `remarks` and omit per-person `healthNotes`. The server preserves the stored values and rejects attempts to include private edits. Revocation changes the directory authority and blocks further saves or receipt reads.

**Browser operations**

| Named operation | Source status | Permission policy | Real API evidence owners |
| --- | --- | --- | --- |
| `clientService.update` | Connected: contacts, optional fields, general health notes and remarks | Owner or staff with Add and Edit Clients can edit in-scope contacts. Coaching notes use separate assignment rules. Saved forms follow profile read scope. Manage Health Forms requires an independent eligible assignment for Trainer edits and exchange. | [`test_client_details.py`](../../backend/tests/test_client_details.py); [`test_client_notes.py`](../../backend/tests/test_client_notes.py); [`records.spec.js`](../../tests-api/records.spec.js) |

<!-- routes clients/personal-details client-detail-saves clients/notes client-note-saves -->
<!-- operations directory-visibility-and-private-notes -->
| Method, path and operation | Parameters | Body | Success responses | Transport security |
| --- | --- | --- | --- | --- |
| [`POST /api/clients/{client_id}/personal-details`](../../backend/contracts/openapi.json#L31658) · `saveClientPersonalDetails` | path `client_id`*, header `Idempotency-Key`*, header `Origin`* | [SaveClientDetails](../../backend/contracts/openapi.json#L11879) | 200 [ClientDetailState](../../backend/contracts/openapi.json#L2193)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L620) | SessionCSRF + StaffSession |
| [`GET /api/client-detail-saves/{request_key}`](../../backend/contracts/openapi.json#L22472) · `reconcileClientPersonalDetails` | path `request_key`* | — | 200 [ClientDetailState](../../backend/contracts/openapi.json#L2193)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L620) | StaffSession |
| [`GET /api/clients/{client_id}/notes`](../../backend/contracts/openapi.json#L28692) · `getClientNotes` | path `client_id`* | — | 200 [NoteView](../../backend/contracts/openapi.json#L6749) | StaffSession |
| [`POST /api/clients/{client_id}/notes`](../../backend/contracts/openapi.json#L29146) · `saveClientNotes` | path `client_id`*, header `Idempotency-Key`*, header `Origin`* | [SaveNotes](../../backend/contracts/openapi.json#L12085) | 200 [NoteState](../../backend/contracts/openapi.json#L6729)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L620) | SessionCSRF + StaffSession |
| [`GET /api/client-note-saves/{request_key}`](../../backend/contracts/openapi.json#L22952) · `reconcileClientNotes` | path `request_key`* | — | 200 [NoteState](../../backend/contracts/openapi.json#L6729)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L620) | StaffSession |
<!-- /operations directory-visibility-and-private-notes -->

[API menu](index.md) · [Category workflows](#http-operations)

## Client onboarding and renewal

[Matching](../../src/features/clients/useClientMatches.js) prefers the authorised Trainer name returned by the preview. An older response without a name requires an active roster match by ID and version. If that check fails, repeat the preview once for the same draft. A second mismatch leaves the choice unavailable. A late response cannot select a Trainer for a different draft or submit a purchase.

When editing General Information from Review & Confirm, keep the selected Trainer and time while the [match request](../../src/services/apiClientCreation.js) is unchanged. Correcting contact details returns directly to the review. A changed request, package version or visit to availability still requires fresh matching. The API checks the booking again on save.

Check [the permission combinations](../business-rules.md#br-038) before showing **Add package now**. Creating a client without a purchase requires **Add and Edit Clients**. Matching and submitting a first purchase at signup also require **Manage Client Packages**. Omitting the package leaves the client Pending. A subsequent purchase on an eligible existing client requires only the package grant. A disabled control returns HTTP 403 before the write. Refresh permissions on rejection and preserve the unsaved personal details.

Client creation accepts an omitted or empty `NewPerson.email` (default empty string). A supplied address still requires validation. Trainer/staff email remains mandatory. Blank-recipient welcome events are not queued, and adding an email later does not replay historical emails. Date display uses DD/MM/YYYY while API dates retain ISO YYYY-MM-DD. See [client creation](#client-activity-and-attendance) for the POST route.

For a new package at signup or renewal, the request field `startDate` carries **Available from**. The earliest permitted value is tomorrow in Singapore (`minimumStartDate`). Keep that input when editing or retrying. Matching checks every proposed booking, including the last one if the first visit falls later in the week. The save rechecks conflicts and uses the earliest generated session as the purchase’s `startDate`. The inclusive end date is that day plus `validityDays - 1`. Review, saved packages and email use these effective dates. Rescheduling does not recalculate them. Existing purchases keep their dates.

Onboarding and renewal matching accept an optional `sessionMinutes` (1–1439 whole minutes, default 60). A proposal must fit inside both availability windows and the [gym opening hours](../development.md#fixed-gym-hours) on every purchased date. Matching clips existing Trainer windows to gym hours. Creation and renewal recheck every fixed slot before reserving any session. Set `includeWindows` to true to receive `windows` alongside the suggested schedule for a new match. Each inner array represents one valid combination of weekdays. Choose one range per weekday within that combination and a whole-minute start that fits the full session. Omitting the flag preserves the original response. Renewal matching keeps the exact reviewed times when a saved schedule is supplied for that Trainer. The purchase command accepts the reviewed start/end times and rechecks coverage and conflicts during the write.

Use the reviewed package’s `templateId` for renewal even if the catalogue page does not include it. An unavailable template requires a new selection. A failed list or detail read can be retried outside the disabled field. Adding a first package from an existing profile starts with an empty selection. A pending match, an error and a successful search with no available Trainer are separate results. If the Singapore business date advances during review, check the start date again before accepting a new request.

[Renewal](../../backend/app/api/client_renewal.py) restricts the new Trainer purchase to self. See [Messages and reminders](reporting-and-operations.md#messages-and-reminders) for dismissal and its receipt.

**Browser operations**

| Named operation | Source status | Permission policy | Real API evidence owners |
| --- | --- | --- | --- |
| `clientService.create` | Connected | Owner or Add and Edit Clients, plus Manage Client Packages for an initial purchase | [`test_client_creation.py`](../../backend/tests/test_client_creation.py); [`test_client_matching.py`](../../backend/tests/test_client_matching.py); [`records.spec.js`](../../tests-api/records.spec.js) |
| `clientService.renewPackage` | Connected | Owner or Manage Client Packages within BR-038 scope | [`test_client_renewal_review.py`](../../backend/tests/test_client_renewal_review.py); [`test_client_renewal_save.py`](../../backend/tests/test_client_renewal_save.py); [`test_purchase_activation.py`](../../backend/tests/test_purchase_activation.py); [`records.spec.js`](../../tests-api/records.spec.js) |

<!-- routes client-onboarding/matches client-creations clients/renewal-review clients/renewal-matches clients/packages client-renewals -->
<!-- operations client-onboarding-and-renewal -->
| Method, path and operation | Parameters | Body | Success responses | Transport security |
| --- | --- | --- | --- | --- |
| [`POST /api/client-onboarding/matches`](../../backend/contracts/openapi.json#L23432) · `previewClientTrainerMatches` | query `include_trainer_names`, header `Idempotency-Key`*, header `Origin`* | [MatchRequest](../../backend/contracts/openapi.json#L5793) | 200 [MatchResult](../../backend/contracts/openapi.json#L5859) | SessionCSRF + StaffSession |
| [`GET /api/client-creations/{request_key}`](../../backend/contracts/openapi.json#L21512) · `reconcileClientCreation` | path `request_key`* | — | 200 [CreatedClient](../../backend/contracts/openapi.json#L3143)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L620) | StaffSession |
| [`GET /api/clients/{client_id}/renewal-review`](../../backend/contracts/openapi.json#L35605) · `reviewClientPackageRenewal` | path `client_id`* | — | 200 [RenewalReview](../../backend/contracts/openapi.json#L11051) | StaffSession |
| [`POST /api/clients/{client_id}/renewal-matches`](../../backend/contracts/openapi.json#L35106) · `previewClientRenewalMatches` | path `client_id`*, query `include_trainer_names`, header `Idempotency-Key`*, header `Origin`* | [RenewalMatchRequest](../../backend/contracts/openapi.json#L10898) | 200 [MatchResult](../../backend/contracts/openapi.json#L5859) | SessionCSRF + StaffSession |
| [`POST /api/clients/{client_id}/packages`](../../backend/contracts/openapi.json#L29659) · `renewClientPackage` | path `client_id`*, header `Idempotency-Key`*, header `Origin`* | [RenewPackage](../../backend/contracts/openapi.json#L10816) | 200 [ClientRenewalState](../../backend/contracts/openapi.json#L2430)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L620) | SessionCSRF + StaffSession |
| [`GET /api/client-renewals/{request_key}`](../../backend/contracts/openapi.json#L24401) · `reconcileClientRenewal` | path `request_key`* | — | 200 [ClientRenewalState](../../backend/contracts/openapi.json#L2430)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L620) | StaffSession |
<!-- /operations client-onboarding-and-renewal -->

[API menu](index.md) · [Category workflows](#http-operations)

## Assessment exchange

The person, form version and occasion identify the answers. Short text accepts up to 500 characters and multiline text up to 4,000. Validate dates, numeric bounds and allowed options before saving. Keep zero values distinct from blank answers. The answer payload must fit 65,536 bytes. A couple shares a profile, while each person has independent pending saves and imports.

A version rejection closes the submitted form or import and refreshes the authorised records. Recheck the saved answers even when the client and person versions are unchanged. Ordinary visits can reuse a fresh read.

An interrupted save belongs to one login, client and person. Check the original receipt only for that pair. A temporary failure keeps the attempt available. A definitive denial on the receipt retires that attempt and the separate saved-form read still checks current assignment. Opening another client must never offer the previous client’s draft. Retrying the same PDF preparation for the same person and revision reuses the original request ID while the toolbar remains mounted and eligible.

[Assessment operations](../../backend/app/api/assessments.py) check current assignment for reads. Manage Health Forms separately gates edits, completion, recovery of a save and [file exchange](#assessment-pdfs). Revocation preserves access to saved forms within scope and blocks every write and file operation.

**Browser operations**

| Named operation | Source status | Permission policy | Real API evidence owners |
| --- | --- | --- | --- |
| `clientService.saveAssessment` | Connected | Owner or staff with Manage Health Forms within BR-004 scope | [`test_assessment_workflows.py`](../../backend/tests/test_assessment_workflows.py); [`records.spec.js`](../../tests-api/records.spec.js) |

<!-- routes assessment-forms clients/assessment-records people/assessments assessments assessments/revisions assessment-saves -->
<!-- operations assessment-exchange -->
| Method, path and operation | Parameters | Body | Success responses | Transport security |
| --- | --- | --- | --- | --- |
| [`GET /api/assessment-forms`](../../backend/contracts/openapi.json#L18196) · `listAssessmentForms` | query `limit`, query `offset` | — | 200 [Page_FormDefinition_](../../backend/contracts/openapi.json#L7655) | StaffSession |
| [`GET /api/clients/{client_id}/assessment-records`](../../backend/contracts/openapi.json#L27268) · `getClientAssessmentRecords` | path `client_id`* | — | 200 [ClientAssessmentRecords](../../backend/contracts/openapi.json#L2095) | StaffSession |
| [`GET /api/people/{person_id}/assessments`](../../backend/contracts/openapi.json#L55074) · `listPersonAssessments` | path `person_id`*, query `limit`, query `offset`, query `formId` | — | 200 [Page_AssessmentRevision_](../../backend/contracts/openapi.json#L7591) | StaffSession |
| [`POST /api/people/{person_id}/assessments`](../../backend/contracts/openapi.json#L55571) · `createPersonAssessment` | path `person_id`*, header `Idempotency-Key`*, header `Origin`* | [NewAssessment](../../backend/contracts/openapi.json#L6446) | 200 [AssessmentRevision](../../backend/contracts/openapi.json#L709)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L620) | SessionCSRF + StaffSession |
| [`GET /api/assessments/{assessment_id}`](../../backend/contracts/openapi.json#L20062) · `getAssessment` | path `assessment_id`* | — | 200 [AssessmentRevision](../../backend/contracts/openapi.json#L709) | StaffSession |
| [`GET /api/assessments/{assessment_id}/revisions`](../../backend/contracts/openapi.json#L20519) · `listAssessmentHistory` | path `assessment_id`*, query `limit`, query `offset` | — | 200 [Page_AssessmentRevision_](../../backend/contracts/openapi.json#L7591) | StaffSession |
| [`POST /api/assessments/{assessment_id}/revisions`](../../backend/contracts/openapi.json#L20998) · `saveAssessmentRevision` | path `assessment_id`*, header `Idempotency-Key`*, header `Origin`* | [SaveAssessment](../../backend/contracts/openapi.json#L11741) | 200 [AssessmentRevision](../../backend/contracts/openapi.json#L709)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L620) | SessionCSRF + StaffSession |
| [`GET /api/assessment-saves/{request_key}`](../../backend/contracts/openapi.json#L19581) · `reconcileAssessmentSave` | path `request_key`* | — | 200 [AssessmentRevision](../../backend/contracts/openapi.json#L709)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L620) | StaffSession |
<!-- /operations assessment-exchange -->

[API menu](index.md) · [Category workflows](#http-operations)

## Assessment PDFs

An unresolved PDF import blocks a queued app update while the original request remains recoverable. Retire its private input on an explicit loss of the account-wide exchange grant or a confirmed denial from that receipt endpoint. A network error, incomplete context or a read-only profile for another client leaves it recoverable. Distinguish a failed receipt check from a rejected retry using the original command state. When the command ends, remove its Check action so it cannot start another import.

The [configured portal](../../src/services/defaultPortalServices.js) forwards [assessment PDF operations](../../src/services/portalService.js) through the same controls in the demo and API modes. The Owner walkthrough covers export, import and a reopened draft.

**Export**

The permission-checked assessment PDF API exports all 11 original-layout templates with current answers, readonly autofill and embedded export/person/form/version identities. Review uses POST solely to carry bounded PDF bytes and performs no durable write. It retains session authentication and CSRF but requires no idempotency key. Export and import are durable writes and require keys. A permitted staff toolbar may prepare one export before a download is requested. An export receipt proves preparation only. The authorized manifest and audit commit before rendering. If rendering is interrupted, the same key, person and version recover the same snapshot after authorization. Preparing an archive leaves answers and original-file history unchanged.

**Import**

A tap opens the file picker synchronously. If access verification is still running on return, hold the selection in memory for the same person and revision. Do not read files or request a preview until access is verified. Expiration of the wait requires a new tap.

Import Forms accepts 1–11 individual PDFs for a single person, one per form. Extract any ZIP before selecting files. Import inside an opened form accepts only its matching PDF. Review returns `replace` for each eligible form or `blocked` for a voided form. One blocked item prevents saving the whole batch.

The 65,536-byte limit applies to the [UTF-8 JSON answer payload](../../backend/app/assessment_validation.py) after validation restores numeric types. The [PDF parser](../../backend/app/assessment_pdf.py) accounts for numeric text such as 1.50 taking more space during extraction than the validated number. Only reject an input early when it is already too large even with the shortest valid numeric values. The final check counts quotes for text answers and rejects even one byte over the limit.

**Confirmation**

On confirmation, every selected form becomes Draft, even if the answers are unchanged. Blanks erase earlier answers. An existing draft receives a new revision. A completed form gets a new draft occasion and keeps its original completion in history. Save all drafts and original files in one transaction. The server rejects stale review hashes. Filenames and embedded identities must both match. Uploaded PDFs are parsed in a bounded subprocess. Active content, flattened forms and foreign field identities are rejected. Original downloads require Manage Health Forms within the same client scope. The server audits each download.

Authorize form access, check the person version, snapshot the answers and record preparation together. Release the connection before rendering. Retry with the original key after reauthorization. Review and confirmed import each parse the submission in one [isolated worker](../../backend/app/assessment_pdf_worker.py) with per-document checks. Reparse the actual bytes and verify the review hash before committing all changes together.

<!-- routes people/assessment-pdfs/export people/assessment-pdfs/review people/assessment-pdfs/import assessment-pdf-imports people/assessment-pdfs/originals assessment-pdf-originals -->
<!-- operations assessment-pdfs -->
| Method, path and operation | Parameters | Body | Success responses | Transport security |
| --- | --- | --- | --- | --- |
| [`POST /api/people/{person_id}/assessment-pdfs/export`](../../backend/contracts/openapi.json#L53148) · `exportAssessmentPdfs` | path `person_id`*, header `Idempotency-Key`*, header `Origin`* | [PdfExportBody](../../backend/contracts/openapi.json#L8290) | 200 [PdfExportResult](../../backend/contracts/openapi.json#L8305) | SessionCSRF + StaffSession |
| [`POST /api/people/{person_id}/assessment-pdfs/review`](../../backend/contracts/openapi.json#L54596) · `reviewAssessmentPdfs` | path `person_id`*, header `Origin`* | [PdfReviewBody](../../backend/contracts/openapi.json#L8461) | 200 [PdfReviewResult](../../backend/contracts/openapi.json#L8480) | SessionCSRF + StaffSession |
| [`POST /api/people/{person_id}/assessment-pdfs/import`](../../backend/contracts/openapi.json#L53638) · `importAssessmentPdfs` | path `person_id`*, header `Idempotency-Key`*, header `Origin`* | [PdfImportBody](../../backend/contracts/openapi.json#L8352) | 200 [PdfImportResult](../../backend/contracts/openapi.json#L8377) | SessionCSRF + StaffSession |
| [`GET /api/assessment-pdf-imports/{key}`](../../backend/contracts/openapi.json#L18667) · `recoverAssessmentPdfImport` | path `key`* | — | 200 [PdfImportResult](../../backend/contracts/openapi.json#L8377) | StaffSession |
| [`GET /api/people/{person_id}/assessment-pdfs/originals`](../../backend/contracts/openapi.json#L54128) · `listOriginalAssessmentPdfs` | path `person_id`*, query `offset` | — | 200 [PdfOriginalPage](../../backend/contracts/openapi.json#L8408) | StaffSession |
| [`GET /api/assessment-pdf-originals/{identity}`](../../backend/contracts/openapi.json#L19124) · `readOriginalAssessmentPdf` | path `identity`* | — | 200 [PdfFile](../../backend/contracts/openapi.json#L8328) | StaffSession |
<!-- /operations assessment-pdfs -->

[API menu](index.md) · [Category workflows](#http-operations)

## Package command examples

Package drafts accept an explicit `validityDays` from 1 to 3650. Omitting it preserves the legacy calculation. Existing purchase snapshots remain immutable.

**Worked contract examples — synthetic data only.** These are illustrative fixtures, not captured traffic, available records or instructions to invoke a live endpoint. The package catalogue is a representative transactional workflow. Session/media/authentication operations have their own schemas and recovery owners. Cookie values, CSRF tokens and credentials are omitted. All POST examples assume a valid current operations session, exact configured `Origin`, JSON content type, session-bound `X-CSRF-Token` and the actor's UUID `Idempotency-Key`. Responses carry the server-generated `X-Request-ID` and `Cache-Control: no-store`. `example-request-id` below is a fictional support ID, not an authentication value.

**Create and successful response.** `POST /api/packages`, with `Idempotency-Key: 11111111-1111-4111-8111-111111111111`, accepts `{"draft":{"name":"Example Strength Package","total":12,"status":"active"}}`. Illustrative HTTP 200: `{"id":"22222222-2222-4222-8222-222222222222","version":1,"revision":1,"status":"active","name":"Example Strength Package","total_sessions":12,"validity_days":90}`. The server derives 90 validity days from 12 sessions and supplies identity/version/revision. Existing purchased packages are not rewritten. See [package command owner](../../backend/app/api/packages.py) and [HTTP registration](../../backend/app/api/routes.py).

**Reviewed update and stale rejection.** An update uses a new command key and the reviewed version: `{"id":"22222222-2222-4222-8222-222222222222","expectedVersion":1,"draft":{"name":"Example Strength Package","total":24,"status":"active"}}`. If another actor has already advanced the version, HTTP 409 is `{"error":{"code":"state_conflict","message":"Record changed or is read-only. Refresh and review it.","requestId":"example-request-id"}}`. Do not resubmit the stale draft with an invented version. Refresh and let the user review the new state. Only a definitive rejection permits a newly reviewed intent. No write from this rejected attempt is committed.

**Key conflict and permission rejection.** Reusing a successfully recorded key with a different body returns HTTP 409: `{"error":{"code":"idempotency_conflict","message":"Review this request before retrying.","requestId":"example-request-id"}}`. This says the requested replacement was rejected. It does not erase the earlier successful command. A Trainer attempting the operations-only package save receives HTTP 403: `{"error":{"code":"forbidden","message":"This action requires operational access.","requestId":"example-request-id"}}`. Neither hidden buttons nor a guessed package ID grants access. Missing/foreign-record handling in other domains may intentionally use 404 instead of exposing existence.

**Input rejection and expired session.** A package total outside 1–365 or an update missing its paired ID/version is rejected as HTTP 422: `{"error":{"code":"validation_error","message":"Request validation failed.","requestId":"example-request-id"}}`. A no-longer-valid session can receive HTTP 401: `{"error":{"code":"SESSION_EXPIRED","message":"Your session has ended. Sign in again.","requestId":"example-request-id"}}`. Retire private UI and follow sign-in recovery. Do not adopt another account's outstanding command or infer that an earlier ambiguous write did not commit.

**Uncertain outcome and original receipt.** A timeout, `ECONNRESET` or lost HTTP response has **no trustworthy response body**. There is no invented `unknown` server status or JSON success envelope. Freeze the original body/key. The app automatically reads `GET /api/packages/saves/11111111-1111-4111-8111-111111111111` using the original actor's current authorized session. HTTP 200 returns the original `DirectoryPackage` result shown above, even if a subsequent edit changed the live record. It is a receipt, not a fresh directory snapshot. Refresh the directory separately. If the receipt read succeeds but the refresh fails, preserve committed status and offer refresh recovery instead of saving again.

**Receipt not found versus receipt unavailable.** The package reconciliation route serializes with its command's catalogue lock. A definitive authorized HTTP 404 is `{"error":{"code":"not_found","message":"The requested resource was not found.","requestId":"example-request-id"}}`. Only this matching owner/command recovery path may then allow an explicit confirmed retry of the same original body/key after current-authority checks. An arbitrary 404 or an unreadable/expired/forbidden receipt is not proof of no effect. Identical replay returns the original result without another version, notice or purchase change. A repeat network error or 503 leaves the outcome unresolved. Do not issue a new key, alter the frozen intent or run an automatic retry loop.

**Browser operations**

| Named operation | Source status | Permission policy | Real API evidence owners |
| --- | --- | --- | --- |
| `packageService.save` | Connected | operations | [`test_package_api.py`](../../backend/tests/test_package_api.py); [`persistence.spec.js`](../../tests-api/persistence.spec.js) |

<!-- routes packages packages/saves -->
<!-- operations package-command-examples -->
| Method, path and operation | Parameters | Body | Success responses | Transport security |
| --- | --- | --- | --- | --- |
| [`POST /api/packages`](../../backend/contracts/openapi.json#L52165) · `savePackage` | header `Idempotency-Key`*, header `Origin`* | [SavePackage](../../backend/contracts/openapi.json#L12134) | 200 [DirectoryPackage](../../backend/contracts/openapi.json#L3638)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L620) | SessionCSRF + StaffSession |
| [`GET /api/packages/saves/{request_key}`](../../backend/contracts/openapi.json#L52668) · `reconcilePackageSave` | path `request_key`* | — | 200 [DirectoryPackage](../../backend/contracts/openapi.json#L3638)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L620) | StaffSession |
<!-- /operations package-command-examples -->

[API menu](index.md) · [Category workflows](#http-operations)

## Package changes and Undo

If an Undo reply is lost, check its receipt first. A deliberate retry must still match the original review. A missing receipt alone cannot establish that an Undo expired. Once the server confirms ineligibility, release that action so another eligible message can be used.

[Package actions](../../backend/app/api/package_action_review.py) check ownership of every remaining booking. If no sessions qualify for deletion, the confirmation stays disabled and offers no Undo. Deactivation remains available without the deletion option. Review and commit enforce the same scope. The purchase field `has_unfinished_cover` considers every outstanding session, including bookings outside the loaded calendar. After an interrupted deactivation or deletion, the app reads the receipt automatically. If still unresolved, pressing the original action again checks the receipt first. Only confirmed absence permits submitting the same details and key again. A failed receipt read keeps the details locked. A definitive rejection of the write releases the request.

The server issues one Undo on the message for an actual deletion batch. Within 24 hours, the Owner or an Admin with Manage Client Packages can restore every deleted session together. A combined deactivation and deletion also reactivates the purchase. A separate deletion leaves it inactive. Review current access, booking conflicts, expiry, credits and original media before committing. Recover an interrupted response with the same private key.

**Browser operations**

| Named operation | Source status | Permission policy | Real API evidence owners |
| --- | --- | --- | --- |
| `clientService.deactivatePackage` | Connected | Owner or Manage Client Packages within BR-038 scope | [backend](../../backend/tests/test_package_actions.py); [media](../../backend/tests/test_package_media.py); [browser](../../tests-api/package-actions.spec.js) |
| `clientService.reactivatePackage` | Connected | Owner or Manage Client Packages within BR-038 scope | [`test_package_reactivation_review.py`](../../backend/tests/test_package_reactivation_review.py); [`test_package_reactivation_save.py`](../../backend/tests/test_package_reactivation_save.py); [`records.spec.js`](../../tests-api/records.spec.js) |
| `clientService.deletePackageSessions` | Connected | Owner or Manage Client Packages within BR-038 scope | [backend](../../backend/tests/test_package_actions.py); [media](../../backend/tests/test_package_media.py); [browser](../../tests-api/package-actions.spec.js) |
| `messageService.undo` | Connected | Owner or Admin with Manage Client Packages, within 24 hours of the deletion | [Server](../../backend/tests/test_package_actions.py) and [browser](../../tests-api/session-undo.spec.js) |

<!-- routes clients/purchases/action-review clients/purchases/actions package-actions package-actions/undo-review package-actions/undo package-undos -->
<!-- operations package-changes-and-undo -->
| Method, path and operation | Parameters | Body | Success responses | Transport security |
| --- | --- | --- | --- | --- |
| [`GET /api/clients/{client_id}/purchases/{purchase_id}/action-review`](../../backend/contracts/openapi.json#L32648) · `reviewPackageAction` | path `client_id`*, path `purchase_id`*, query `operation`* | — | 200 [PackageActionReview](../../backend/contracts/openapi.json#L7195) | StaffSession |
| [`POST /api/clients/{client_id}/purchases/{purchase_id}/actions`](../../backend/contracts/openapi.json#L33127) · `savePackageAction` | path `client_id`*, path `purchase_id`*, header `Idempotency-Key`*, header `Origin`* | [SavePackageAction](../../backend/contracts/openapi.json#L12171) | 200 [PackageActionState](../../backend/contracts/openapi.json#L7262)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L620) | SessionCSRF + StaffSession |
| [`GET /api/package-actions/{key}`](../../backend/contracts/openapi.json#L50725) · `reconcilePackageAction` | path `key`* | — | 200 [PackageActionState](../../backend/contracts/openapi.json#L7262)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L620) | StaffSession |
| [`GET /api/package-actions/{identity}/undo-review`](../../backend/contracts/openapi.json#L50269) · `undo_review_api_package_actions__identity__undo_review_get` | path `identity`* | — | 200 [PackageUndoReview](../../backend/contracts/openapi.json#L7512) | StaffSession |
| [`POST /api/package-actions/{identity}/undo`](../../backend/contracts/openapi.json#L49756) · `undo_api_package_actions__identity__undo_post` | path `identity`*, header `Idempotency-Key`*, header `Origin`* | [UndoPackageDeletion](../../backend/contracts/openapi.json#L14686) | 200 [PackageUndoState](../../backend/contracts/openapi.json#L7564)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L620) | SessionCSRF + StaffSession |
| [`GET /api/package-undos/{key}`](../../backend/contracts/openapi.json#L51685) · `undo_reconcile_api_package_undos__key__get` | path `key`* | — | 200 [PackageUndoState](../../backend/contracts/openapi.json#L7564)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L620) | StaffSession |
<!-- /operations package-changes-and-undo -->

[API menu](index.md) · [Category workflows](#http-operations)

## Reactivation

Use **Deactivate and Reactivate Clients** for the whole client. Use **Manage Client Packages** to restore one inactive purchase on an active client. For a Trainer, require their own purchase and no remaining non-cancelled, unfinished booking assigned to someone else. Review and save recheck access. The saved receipt belongs to the original actor. Restoring a purchase preserves its Trainer. It grants no authority to transfer a package.

If daily verification or a temporary service failure interrupts a lifecycle action before submission, retain the review and allow the same confirmation after verification. Keep the dates and choices fixed for an unresolved write and check its original receipt before retrying. A conflicting server version requires a fresh review.

Read acknowledgements, debits and occupancy together for the locked bookings. Restore only records belonging to the selected deactivation. Recheck conflicts and calendar versions when applying the reviewed dates. If the dates move, [renumber](../../backend/app/api/client_reactivation_save.py) the bookings in each affected purchase in chronological order. Include completed sessions in that order without changing their dates or outcomes.

**Browser operations**

| Named operation | Source status | Permission policy | Real API evidence owners |
| --- | --- | --- | --- |
| `clientService.deactivate` | Connected | Owner or Admin with Deactivate and Reactivate Clients | [`test_client_deactivation_api.py`](../../backend/tests/test_client_deactivation_api.py); [`records.spec.js`](../../tests-api/records.spec.js) |
| `clientService.reactivate` | Connected; open-session retention | Owner or Admin with Deactivate and Reactivate Clients | [`test_client_reactivation_review.py`](../../backend/tests/test_client_reactivation_review.py); [`test_client_reactivation_save.py`](../../backend/tests/test_client_reactivation_save.py); [`records.spec.js`](../../tests-api/records.spec.js) |

<!-- routes clients/deactivation client-deactivations clients/reactivation-review clients/reactivation client-reactivations clients/packages/reactivation-review clients/packages/reactivation package-reactivations -->
<!-- operations reactivation -->
| Method, path and operation | Parameters | Body | Success responses | Transport security |
| --- | --- | --- | --- | --- |
| [`GET /api/clients/{client_id}/deactivation`](../../backend/contracts/openapi.json#L27725) · `reviewClientDeactivation` | path `client_id`* | — | 200 [DeactivationReview](../../backend/contracts/openapi.json#L3397) | StaffSession |
| [`POST /api/clients/{client_id}/deactivation`](../../backend/contracts/openapi.json#L28179) · `deactivateClient` | path `client_id`*, header `Idempotency-Key`*, header `Origin`* | [DeactivateClient](../../backend/contracts/openapi.json#L3360) | 200 [DeactivationState](../../backend/contracts/openapi.json#L3445)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L620) | SessionCSRF + StaffSession |
| [`GET /api/client-deactivations/{request_key}`](../../backend/contracts/openapi.json#L21992) · `reconcileClientDeactivation` | path `request_key`* | — | 200 [DeactivationState](../../backend/contracts/openapi.json#L3445)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L620) | StaffSession |
| [`GET /api/clients/{client_id}/reactivation-review`](../../backend/contracts/openapi.json#L34163) · `reviewClientReactivation` | path `client_id`* | — | 200 [ClientReactivationReview](../../backend/contracts/openapi.json#L2344) | StaffSession |
| [`POST /api/clients/{client_id}/reactivation-review`](../../backend/contracts/openapi.json#L34617) · `previewClientReactivationDates` | path `client_id`*, header `Idempotency-Key`*, header `Origin`* | [ReactivationDates](../../backend/contracts/openapi.json#L10376) | 200 [ClientReactivationReview](../../backend/contracts/openapi.json#L2344) | SessionCSRF + StaffSession |
| [`POST /api/clients/{client_id}/reactivation`](../../backend/contracts/openapi.json#L33650) · `reactivateClient` | path `client_id`*, header `Idempotency-Key`*, header `Origin`* | [ReactivationDates](../../backend/contracts/openapi.json#L10376) | 200 [ClientReactivationState](../../backend/contracts/openapi.json#L2403)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L620) | SessionCSRF + StaffSession |
| [`GET /api/client-reactivations/{request_key}`](../../backend/contracts/openapi.json#L23921) · `reconcileClientReactivation` | path `request_key`* | — | 200 [ClientReactivationState](../../backend/contracts/openapi.json#L2403)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L620) | StaffSession |
| [`GET /api/clients/{client_id}/packages/{purchase_id}/reactivation-review`](../../backend/contracts/openapi.json#L30695) · `reviewPackageReactivation` | path `client_id`*, path `purchase_id`* | — | 200 [PackageReactivationReview](../../backend/contracts/openapi.json#L7414) | StaffSession |
| [`POST /api/clients/{client_id}/packages/{purchase_id}/reactivation-review`](../../backend/contracts/openapi.json#L31159) · `previewPackageReactivationDates` | path `client_id`*, path `purchase_id`*, header `Idempotency-Key`*, header `Origin`* | [ReactivationDates](../../backend/contracts/openapi.json#L10376) | 200 [PackageReactivationReview](../../backend/contracts/openapi.json#L7414) | SessionCSRF + StaffSession |
| [`POST /api/clients/{client_id}/packages/{purchase_id}/reactivation`](../../backend/contracts/openapi.json#L30172) · `reactivatePackage` | path `client_id`*, path `purchase_id`*, header `Idempotency-Key`*, header `Origin`* | [ReactivationDates](../../backend/contracts/openapi.json#L10376) | 200 [PackageReactivationState](../../backend/contracts/openapi.json#L7479)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L620) | SessionCSRF + StaffSession |
| [`GET /api/package-reactivations/{request_key}`](../../backend/contracts/openapi.json#L51205) · `reconcilePackageReactivation` | path `request_key`* | — | 200 [PackageReactivationState](../../backend/contracts/openapi.json#L7479)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L620) | StaffSession |
<!-- /operations reactivation -->

[API menu](index.md) · [Category workflows](#http-operations)

## Client assignment

Sessions awaiting a Trainer retain their package and client. Reactivation reviews show **Needs trainer** for these rows. Deletion and its existing Undo preserve the missing assignment and historical attribution. Permanent reassignment can fill a deferred session as part of the reviewed package change. Ordinary Trainer package controls still require ownership of all unfinished bookings.

The Owner or an Admin with **Change Package Trainer** can transfer the selected active purchase. **Manage Client Packages** alone cannot transfer it. Cover for one booking uses the [session schedule](sessions-and-media.md) and leaves the purchase assignment intact.

Group lifecycle events by purchase and deduplicate weekly requirements. Limit [conflict reads](../../backend/app/api/client_assignment.py) to eligible Trainers and overlapping intervals. Preserve historical responsibility and compare the locked scope with the preview.

**Browser operations**

| Named operation | Source status | Permission policy | Real API evidence owners |
| --- | --- | --- | --- |
| `clientService.reassignTrainer` | Connected | Owner or Admin with Change Package Trainer on an eligible active purchase | [`test_client_assignment_review.py`](../../backend/tests/test_client_assignment_review.py); [`test_client_assignment_save.py`](../../backend/tests/test_client_assignment_save.py); [`records.spec.js`](../../tests-api/records.spec.js) |

<!-- routes clients/trainer-assignment-review clients/trainer-assignment client-trainer-assignments -->
<!-- operations client-assignment -->
| Method, path and operation | Parameters | Body | Success responses | Transport security |
| --- | --- | --- | --- | --- |
| [`GET /api/clients/{client_id}/trainer-assignment-review`](../../backend/contracts/openapi.json#L37540) · `reviewClientTrainerAssignment` | path `client_id`*, query `purchaseId` | — | 200 [AssignmentReview](../../backend/contracts/openapi.json#L1034) | StaffSession |
| [`POST /api/clients/{client_id}/trainer-assignment`](../../backend/contracts/openapi.json#L37027) · `saveClientTrainerAssignment` | path `client_id`*, header `Idempotency-Key`*, header `Origin`* | [SaveAssignment](../../backend/contracts/openapi.json#L11822) | 200 [AssignmentState](../../backend/contracts/openapi.json#L1186)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L620) | SessionCSRF + StaffSession |
| [`GET /api/client-trainer-assignments/{request_key}`](../../backend/contracts/openapi.json#L24881) · `reconcileClientTrainerAssignment` | path `request_key`* | — | 200 [AssignmentState](../../backend/contracts/openapi.json#L1186)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L620) | StaffSession |
<!-- /operations client-assignment -->

[API menu](index.md) · [Category workflows](#http-operations)

## Weekly schedules

A booking left for later assignment returns `ClientWeeklySession.trainerId` as `null`. Preview and save keep it unassigned when moving the booking. The package Trainer is a separate role. Assign the session Trainer through Session Overview → Edit.

Review the existing slots and future bookings, then preview the same slot IDs with distinct weekdays and valid start and end times. A weekday or time change replaces manual overrides on all eligible upcoming bookings for that schedule. The preview reports the affected count. Blocked changes return HTTP 403. Recheck the original schedule and booking versions before applying. Keep the original dates and times in the change history and renumber in date order. A weekly edit offers no Undo under [BR-016](../business-rules.md#br-016). If a proposed date falls beyond the calendar, reject preview and save with HTTP 422 and preserve the original times. See [BR-041](../business-rules.md#br-041).

Project only required booking and Trainer columns on preview. Share [conflict checks](../../backend/app/api/calendar_conflicts.py) and exclude only bookings being moved. Save locks full rows, rechecks schedule permission and updates both endpoints together.

**Browser operations**

| Named operation | Source status | Permission policy | Real API evidence owners |
| --- | --- | --- | --- |
| `clientService.saveFixedWeeklySchedule` | Connected | Owner, Admin with Manage Sessions and Schedules or the assigned active Trainer with Manage Schedules, including before the purchase start date. Private-note eligibility is separate; Trainer approval control enforced server-side | [`test_client_weekly_schedule.py`](../../backend/tests/test_client_weekly_schedule.py); [`records.spec.js`](../../tests-api/records.spec.js) |

<!-- routes clients/weekly-schedule-review clients/weekly-schedule client-weekly-schedules -->
<!-- operations weekly-schedules -->
| Method, path and operation | Parameters | Body | Success responses | Transport security |
| --- | --- | --- | --- | --- |
| [`GET /api/clients/{client_id}/weekly-schedule-review`](../../backend/contracts/openapi.json#L38526) · `reviewClientWeeklySchedule` | path `client_id`* | — | 200 [ClientWeeklyReview](../../backend/contracts/openapi.json#L2541) | StaffSession |
| [`POST /api/clients/{client_id}/weekly-schedule-review`](../../backend/contracts/openapi.json#L38980) · `previewClientWeeklySchedule` | path `client_id`*, header `Idempotency-Key`*, header `Origin`* | [SaveClientWeeklySchedule](../../backend/contracts/openapi.json#L11920) | 200 [ClientWeeklyPreview](../../backend/contracts/openapi.json#L2513) | SessionCSRF + StaffSession |
| [`POST /api/clients/{client_id}/weekly-schedule`](../../backend/contracts/openapi.json#L38013) · `saveClientWeeklySchedule` | path `client_id`*, header `Idempotency-Key`*, header `Origin`* | [SaveClientWeeklySchedule](../../backend/contracts/openapi.json#L11920) | 200 [ClientWeeklyState](../../backend/contracts/openapi.json#L2715)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L620) | SessionCSRF + StaffSession |
| [`GET /api/client-weekly-schedules/{request_key}`](../../backend/contracts/openapi.json#L25361) · `reconcileClientWeeklySchedule` | path `request_key`* | — | 200 [ClientWeeklyState](../../backend/contracts/openapi.json#L2715)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L620) | StaffSession |
<!-- /operations weekly-schedules -->

[API menu](index.md) · [Category workflows](#http-operations)

## Progress and report history

The progress read accepts a one-based `page` and the existing `include_counts` option. A profile with more than 2,000 measurements or package counts may arrive with `progressDeferred` during initial preparation. On demand the browser reads pages of at most 2,000, checking `window.page`, `window.total`, `window.packageTotal` and the same `window.revision` before combining them. Re-read if the underlying history changes. Smaller histories fit in a single response without page metadata. A report for a selected purchase includes its complete history.

Only one device share can be active at a time. After it opens, retain any unconfirmed history entry by login, client and purchase, including when verification fails before the history write. Another purchase can proceed independently. A background refresh clears the failure banner automatically when the private receipt matches the login, client, purchase, action ID and type. A missing or unrelated receipt cannot clear it. Only a deliberate Share on the original purchase can retry its history write with the same action ID. Recovery never opens device sharing again, even if all measurements have since been removed.

During an access check the existing PDF and Share controls stay disabled. Preserve an authorised Open PDF fallback when access remains unchanged. Discard the prepared file when the account, purchase or sharing grant changes.

Read progress and prior actions for the selected client. Recover a report action using its original request key. The [sharing API](reporting-and-operations.md#session-export) authorises the selected PDF. Recording a share only saves history. The server never emails a progress report.

**Browser operations**

| Named operation | Source status | Permission policy | Real API evidence owners |
| --- | --- | --- | --- |
| `clientService.recordProgressReportAction` | Connected | Scoped client report access, including retained historical/inactive reads | [backend](../../backend/tests/test_progress_reports_api.py); [browser](../../tests-api/progress-reports.spec.js) |
| `clientService.progressReportHistory` | Connected | Owner/Admin only | [backend](../../backend/tests/test_progress_reports_api.py); [browser](../../tests-api/progress-reports.spec.js) |

<!-- routes clients/progress clients/report-history clients/report-actions report-actions -->
<!-- operations progress-and-report-history -->
| Method, path and operation | Parameters | Body | Success responses | Transport security |
| --- | --- | --- | --- | --- |
| [`GET /api/clients/{client_id}/progress`](../../backend/contracts/openapi.json#L32171) · `read_client_progress_api_clients__client_id__progress_get` | path `client_id`*, query `include_counts`, query `page` | — | 200 [ClientProgress](../../backend/contracts/openapi.json#L2294) | StaffSession |
| [`GET /api/clients/{client_id}/report-history`](../../backend/contracts/openapi.json#L36550) · `read_progress_report_history_api_clients__client_id__report_history_get` | path `client_id`*, query `purchase_id` | — | 200 List of [ReportEvent](../../backend/contracts/openapi.json#L11254) | StaffSession |
| [`POST /api/clients/{client_id}/report-actions`](../../backend/contracts/openapi.json#L36061) · `record_progress_report_api_clients__client_id__report_actions_post` | path `client_id`*, header `Idempotency-Key`*, header `Origin`* | [ReportAction](../../backend/contracts/openapi.json#L11209) | 200 [ReportEvent](../../backend/contracts/openapi.json#L11254) | SessionCSRF + StaffSession |
| [`GET /api/report-actions/{request_key}`](../../backend/contracts/openapi.json#L67935) · `recover_progress_report_api_report_actions__request_key__get` | path `request_key`* | — | 200 [ReportEvent](../../backend/contracts/openapi.json#L11254) | StaffSession |
<!-- /operations progress-and-report-history -->

[API menu](index.md) · [Category workflows](#http-operations)
