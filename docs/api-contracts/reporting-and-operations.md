# Reporting and operations

*Documentation review · 16 December 2026, 13:05 SGT*

[API contracts](../api-contracts.md) · [HTTP operations](#http-operations) · [Schema index](../api-contracts.md#request-and-response-schema-index)

## Session export

For session export, `videoIds` identifies exercise rows. The report review and authorization return PDF inputs, never recording bytes. Owner and assigned Trainer preparation can start in the dialog. Admin proposals require an explicit action. For each selected recording the browser uses the existing recording review, compares the session version, binds the asset ID to the read lease, verifies type, size and SHA-256 and performs the post-download ID and version check. The session-scoped `loadVideo` export result contains the blob and its expiry. Ordinary playback continues to return a blob or null. Native sharing and external delivery are outside the HTTP contract.

The automatic summary uses the latest acknowledgement. Late / no-show excludes planned exercises and duration. Correcting attendance restores the normal summary. An explicitly saved client summary takes precedence.

<a id="explicit-report-email-local-candidate-br-065"></a>

## Explicit report email (BR-065)

`POST /api/report-email/review` accepts the existing progress ReportSelection and returns a recipient list plus an expected-content digest. It authenticates the current staff actor, scopes the client/purchase and checks required Admin approval without queueing. `POST /api/report-email` adds `expected` and requires Idempotency-Key/CSRF; it rechecks report/recipients, commits frozen individual intents plus a receipt, and returns `{requestId, queued}`. `GET /api/report-email/{key}` reads only the original actor's durable receipt. Duplicate keys with different intent conflict; identical report content for the same actor returns the earlier receipt even with a new key. No endpoint claims provider delivery. Missing configuration, missing recipient, changed report or missing approval returns a safe conflict; foreign records remain unavailable.

The excluded internal `POST /internal/email-dispatch` route requires a dedicated purpose-bound HMAC, exact bounded body and timestamp. It accepts no report or recipient input. It is not a staff endpoint and is not exposed in the public OpenAPI contract.

## Pay review

Owners can approve a Trainer as soon as all eligible sessions are complete. Approve All requires visible amounts, every eligible Trainer ready and at least one outstanding approval. Submit the full set of outstanding revisions together. A stale review cannot partially apply the batch. Trainers see only their own pay. Admins have no access. See [remuneration](../business-rules.md#br-043).

## Query and transaction rules

### Report delivery

Project only the requested report and recipient. Look up actor receipts by exact key or fingerprint in one query, giving the key precedence. Require another review for a changed recipient. Reusing a key for different content returns HTTP 409. Queueing does not prove delivery.

## HTTP operations

An asterisk marks a required parameter. Follow the route for all error responses and the schema for optional fields and constraints. The server also checks domain permissions.

<!-- operations -->
| Method, path and operation | Parameters | Body | Success responses | Transport security |
| --- | --- | --- | --- | --- |
| [`GET /api/clock`](../../backend/contracts/openapi.json#L39030) · `staffClock` | — | — | 200 [ServerClock](../../backend/contracts/openapi.json#L12176) | StaffSession |
| [`GET /api/content`](../../backend/contracts/openapi.json#L39474) · `staffContent` | — | — | 200 List of [ContentState](../../backend/contracts/openapi.json#L2668) | StaffSession |
| [`POST /api/content`](../../backend/contracts/openapi.json#L39920) · `saveContent` | header `Idempotency-Key`*, header `Origin`* | [SaveContent](../../backend/contracts/openapi.json#L11670) | 200 [ContentState](../../backend/contracts/openapi.json#L2668)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L553) | SessionCSRF + StaffSession |
| [`GET /api/content-saves/{request_key}`](../../backend/contracts/openapi.json#L40423) · `reconcileContent` | path `request_key`* | — | 200 [ContentState](../../backend/contracts/openapi.json#L2668)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L553) | StaffSession |
| [`GET /api/message-read-saves/{request_key}`](../../backend/contracts/openapi.json#L44667) · `reconcileMessageReadState` | path `request_key`* | — | 200 [MessageReadState](../../backend/contracts/openapi.json#L5851) | StaffSession |
| [`GET /api/messages`](../../backend/contracts/openapi.json#L45123) · `personalMessages` | — | — | 200 List of [PersonalMessage](../../backend/contracts/openapi.json#L8576) | StaffSession |
| [`POST /api/messages/{message_id}/dismiss-renewal`](../../backend/contracts/openapi.json#L45571) · `dismissRenewal` | path `message_id`*, header `Idempotency-Key`*, header `Origin`* | [DismissRenewal](../../backend/contracts/openapi.json#L4548) | 200 [RenewalState](../../backend/contracts/openapi.json#L10929) | SessionCSRF + StaffSession |
| [`POST /api/messages/{message_id}/read-state`](../../backend/contracts/openapi.json#L46060) · `saveMessageReadState` | path `message_id`*, header `Idempotency-Key`*, header `Origin`* | [SaveMessageRead](../../backend/contracts/openapi.json#L11790) | 200 [MessageReadState](../../backend/contracts/openapi.json#L5851) | SessionCSRF + StaffSession |
| [`GET /api/portal/catalogue/{resource}`](../../backend/contracts/openapi.json#L56162) · `readPortalCataloguePage` | path `resource`*, query `page`, query `subject`, query `query`, query `status`, query `category`, query `selection` | — | 200 [CataloguePage](../../backend/contracts/openapi.json#L1690) | SessionCSRF + StaffSession |
| [`GET /api/portal/content`](../../backend/contracts/openapi.json#L56698) · `readPortalContentPage` | query `page`, query `subject`, query `query`, query `status` | — | 200 [ContentPage](../../backend/contracts/openapi.json#L2593) | SessionCSRF + StaffSession |
| [`GET /api/portal/inbox`](../../backend/contracts/openapi.json#L58253) · `readPortalInbox` | query `page`, query `subject`, query `category`, query `query`, query `start`, query `end`, query `read`, query `pinned` | — | 200 [InboxPage](../../backend/contracts/openapi.json#L5112) | SessionCSRF + StaffSession |
| [`GET /api/portal/remuneration`](../../backend/contracts/openapi.json#L59265) · `readPortalPayOverview` | query `cycle`, query `page`, query `complete` | — | 200 [PayOverview](../../backend/contracts/openapi.json#L7665) | SessionCSRF + StaffSession |
| [`GET /api/portal/remuneration-cycles`](../../backend/contracts/openapi.json#L59750) · `readPortalPayCycles` | query `page` | — | 200 [CyclePage](../../backend/contracts/openapi.json#L2974) | SessionCSRF + StaffSession |
| [`GET /api/portal/summary`](../../backend/contracts/openapi.json#L60771) · `readPortalSummary` | — | — | 200 [HomeSummary](../../backend/contracts/openapi.json#L5066) | SessionCSRF + StaffSession |
| [`GET /api/portal/view`](../../backend/contracts/openapi.json#L61216) · `readPortalView` | query `view`*, query `subject`, query `start`, query `end`, query `revision` | — | 200 [ViewRead](../../backend/contracts/openapi.json#L14337) | SessionCSRF + StaffSession |
| [`GET /api/remuneration`](../../backend/contracts/openapi.json#L61744) · `list_remuneration_api_remuneration_get` | — | — | 200 List of [PayView](../../backend/contracts/openapi.json#L8060) | StaffSession |
| [`GET /api/remuneration-approvals/{request_key}`](../../backend/contracts/openapi.json#L62192) · `remuneration_approval_receipt_api_remuneration_approvals__request_key__get` | path `request_key`* | — | 200 [PaySaved](../../backend/contracts/openapi.json#L7940) | StaffSession |
| [`GET /api/remuneration-batches/{request_key}`](../../backend/contracts/openapi.json#L62648) · `remuneration_batch_receipt_api_remuneration_batches__request_key__get` | path `request_key`* | — | 200 List of [PaySaved](../../backend/contracts/openapi.json#L7940) | StaffSession |
| [`POST /api/remuneration/{cycle_key}/approval`](../../backend/contracts/openapi.json#L63108) · `approve_all_remuneration_api_remuneration__cycle_key__approval_post` | path `cycle_key`*, header `Idempotency-Key`*, header `Origin`* | [ApproveBatch](../../backend/contracts/openapi.json#L605) | 200 List of [PaySaved](../../backend/contracts/openapi.json#L7940) | SessionCSRF + StaffSession |
| [`GET /api/remuneration/{cycle_key}/{trainer_id}`](../../backend/contracts/openapi.json#L63600) · `remuneration_detail_api_remuneration__cycle_key___trainer_id__get` | path `cycle_key`*, path `trainer_id`* | — | 200 [PayRecord](../../backend/contracts/openapi.json#L7722) | StaffSession |
| [`POST /api/remuneration/{cycle_key}/{trainer_id}/approval`](../../backend/contracts/openapi.json#L64065) · `approve_remuneration_api_remuneration__cycle_key___trainer_id__approval_post` | path `cycle_key`*, path `trainer_id`*, header `Idempotency-Key`*, header `Origin`* | [ApprovePay](../../backend/contracts/openapi.json#L627) | 200 [PaySaved](../../backend/contracts/openapi.json#L7940) | SessionCSRF + StaffSession |
| [`GET /api/report-actions/{request_key}`](../../backend/contracts/openapi.json#L65019) · `recover_progress_report_api_report_actions__request_key__get` | path `request_key`* | — | 200 [ReportEvent](../../backend/contracts/openapi.json#L11009) | StaffSession |
| [`POST /api/report-email`](../../backend/contracts/openapi.json#L65475) · `queue_email_api_report_email_post` | header `Idempotency-Key`*, header `Origin`* | [EmailReport](../../backend/contracts/openapi.json#L4640) | 200 [EmailQueued](../../backend/contracts/openapi.json#L4620) | SessionCSRF + StaffSession |
| [`POST /api/report-email/review`](../../backend/contracts/openapi.json#L65954) · `review_email_api_report_email_review_post` | header `Idempotency-Key`*, header `Origin`* | [ReportSelection](../../backend/contracts/openapi.json#L11093) | 200 [EmailReview](../../backend/contracts/openapi.json#L4724) | SessionCSRF + StaffSession |
| [`GET /api/report-email/{key}`](../../backend/contracts/openapi.json#L66433) · `recover_email_api_report_email__key__get` | path `key`* | — | 200 [EmailQueued](../../backend/contracts/openapi.json#L4620) | StaffSession |
| [`POST /api/report-sharing`](../../backend/contracts/openapi.json#L66889) · `authorize_share_api_report_sharing_post` | header `Idempotency-Key`*, header `Origin`* | [ShareReport](../../backend/contracts/openapi.json#L13288) | 200 [ReportReview](../../backend/contracts/openapi.json#L11064)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L553) | SessionCSRF + StaffSession |
| [`GET /api/report-sharing/requests/{identity}`](../../backend/contracts/openapi.json#L67392) · `recover_report_request_api_report_sharing_requests__identity__get` | path `identity`* | — | 200 [ReportReview](../../backend/contracts/openapi.json#L11064)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L553) | StaffSession |
| [`POST /api/report-sharing/review`](../../backend/contracts/openapi.json#L67872) · `review_report_api_report_sharing_review_post` | header `Idempotency-Key`*, header `Origin`* | [ReportSelection](../../backend/contracts/openapi.json#L11093) | 200 [ReportReview](../../backend/contracts/openapi.json#L11064) | SessionCSRF + StaffSession |
| [`GET /api/report-sharing/{key}`](../../backend/contracts/openapi.json#L68351) · `recover_share_api_report_sharing__key__get` | path `key`* | — | 200 [ReportReview](../../backend/contracts/openapi.json#L11064)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L553) | StaffSession |
| [`GET /health/live`](../../backend/contracts/openapi.json#L113042) · `healthLive` | — | — | 200 [Live](../../backend/contracts/openapi.json#L5561) | — |
| [`GET /health/ready`](../../backend/contracts/openapi.json#L113481) · `healthReady` | — | — | 200 [Ready](../../backend/contracts/openapi.json#L10253) | — |
<!-- /operations -->
