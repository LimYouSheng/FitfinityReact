# Reporting and operations

*Documentation review · 31 December 2026, 11:59 SGT*

[API menu](index.md) · [Shared rules](identity-and-staff.md#transport-authority-and-recovery) · [OpenAPI](../../backend/contracts/openapi.json)

## HTTP operations

<!-- workflows -->
[Session export](#session-export) · [Pay review](#pay-review) · [Messages and reminders](#messages-and-reminders) · [Content management](#content-management) · [Dashboard and catalogue reads](#dashboard-and-catalogue-reads) · [Clock and service health](#clock-and-service-health)
<!-- /workflows -->

Choose a workflow to see its rules and routes together. Select a method and path for the full OpenAPI definition or a schema name for its fields. An asterisk marks a required parameter.

## Session export

[Single-session cover](../business-rules.md#br-015) grants a temporary profile read. It does not grant permission to export progress. The server checks the selected purchase’s Trainer at review, authorisation and report-action recording. The same client can have other packages with different Trainers. An assigned Trainer can prepare the summary of a live booking. A Trainer with read-only oversight or completed cover history cannot authorise that session’s export.

For session export, `videoIds` identifies exercise rows. The report review and authorization return PDF inputs, never recording bytes. Owner and assigned Trainer preparation can start in the dialog. Admin requests that include recordings send the positive session version in `recordingVersion`. The review verifies that version, includes it in the frozen inputs and returns `directRecordingShare` for the current Admin. Opening the dialog calls only review. An Admin requires **Manage Sessions and Schedules** for PDF and recording sharing. When disabled, hide sharing and deny the request. Review of a stale version returns 409. Prior requests without the version still cover captions alone. The authorization response and recovery use the frozen inputs, independent of the current direct-access flag. The browser can fetch the next selected recording while processing the current one. It uses one encoder and hands off files only when the entire selection is ready and unexpired. For each selected recording the browser uses the existing recording review, compares the session version, binds the asset ID to the read lease, verifies type, size and SHA-256 and performs the post-download ID and version check. The session-scoped `loadVideo` export result contains the blob and its expiry. Ordinary playback continues to return a blob or null. After verification, the browser builds one separate indexed MP4 per selected recording, with H.264 video and AAC for any audio. The ZIP and native share use the same prepared files. Stored originals and their checksums remain unchanged. Native sharing and external delivery are outside the HTTP contract. See [recording playback](sessions-and-media.md#recording-playback) for the lease and its final check.

For progress, review and authorisation supply the measurements for one purchase. Only the device shares the PDF. There is no report recipient lookup, email submission or email receipt route. See [Progress and report history](clients-and-packages.md#progress-and-report-history) for the separate share audit.

When a Trainer returns during [Progress sharing](../../src/features/clients/StrengthProgress.jsx), missing measurements during the return check do not mean the report is empty. Withhold sharing until the current read finishes. If the same authorised client, purchase, versions and measurements return, the original review can finish. Changed inputs retire the old PDF. Only an explicit tap can hand a file to the device. A history receipt check never shares the file again.

Keep the [selected files](../../src/features/sessions/SessionSummaryExport.jsx) tied to the authorised person and reviewed session. If a selected video expires, identify the exercise and require the user to deselect it. Never substitute the PDF or share a partial set. A client rename, changed report inputs, withdrawn access or closed review invalidates a pending handoff. Recheck before handing a report to the device, even if the files were prepared earlier.

When the caller includes the summary, use the saved client summary if present. Otherwise the review and PDF use the same automatic text as the session page. Before completion, show “Planned exercises (N).” or “No exercises planned.” After completion, show “Exercises completed (N).” or “No exercises recorded as completed.” Use the booked duration in both cases. If the latest acknowledgement is Late / no-show, show only “Late / no-show. No exercises recorded as completed.” A correction restores the completed wording. Never include private notes.

<!-- routes report-sharing/review report-sharing report-sharing/requests -->
<!-- operations session-export -->
| Method, path and operation | Parameters | Body | Success responses | Transport security |
| --- | --- | --- | --- | --- |
| [`POST /api/report-sharing/review`](../../backend/contracts/openapi.json#L69374) · `review_report_api_report_sharing_review_post` | header `Idempotency-Key`*, header `Origin`* | [ReportSelection](../../backend/contracts/openapi.json#L11349) | 200 [ReportReview](../../backend/contracts/openapi.json#L11309) | SessionCSRF + StaffSession |
| [`POST /api/report-sharing`](../../backend/contracts/openapi.json#L68391) · `authorize_share_api_report_sharing_post` | header `Idempotency-Key`*, header `Origin`* | [ShareReport](../../backend/contracts/openapi.json#L13622) | 200 [ReportReview](../../backend/contracts/openapi.json#L11309)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L620) | SessionCSRF + StaffSession |
| [`GET /api/report-sharing/{key}`](../../backend/contracts/openapi.json#L69853) · `recover_share_api_report_sharing__key__get` | path `key`* | — | 200 [ReportReview](../../backend/contracts/openapi.json#L11309)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L620) | StaffSession |
| [`GET /api/report-sharing/requests/{identity}`](../../backend/contracts/openapi.json#L68894) · `recover_report_request_api_report_sharing_requests__identity__get` | path `identity`* | — | 200 [ReportReview](../../backend/contracts/openapi.json#L11309)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L620) | StaffSession |
<!-- /operations session-export -->

[API menu](index.md) · [Category workflows](#http-operations)

## Pay review

For one Trainer or [Approve All](../../src/features/remuneration/ApproveAll.jsx), a temporary check on return keeps an open confirmation visible. Pause Confirm and keep Cancel available. If the pay details change, retire the obsolete review. A rejected individual approval closes the popup before the new breakdown arrives. A submitted action stays with its original receipt. Reconnecting can read the cycle again without approving it.

The cycle list accepts any combination of `year` (YYYY), `month` (01–12) and `status` (`current` or `closed`). Omit an option to include all values. A cycle from 16 December to 15 January belongs to January of the new year. The server scopes history to the signed-in user before it derives available `years`, then filters before counting and paging. An empty match returns page 1 of 1 with zero items. Opening a cycle shows totals and the authorized breakdown.

Owners and Admins with Manage Remuneration can approve a Trainer as soon as all eligible sessions are complete. Approve All requires visible amounts, every eligible Trainer ready and at least one outstanding approval. Submit the full set of outstanding revisions together. A stale review cannot partially apply the batch. Trainers see only their own pay. Other Admins have no access. See [remuneration](../business-rules.md#br-043).

**Browser operations**

| Named operation | Source status | Permission policy | Real API evidence owners |
| --- | --- | --- | --- |
| `remunerationService.list` | Connected | Owner or delegated pay manager for all Trainers, Trainer self only | [backend](../../backend/tests/test_remuneration_api.py); [browser](../../tests-api/remuneration.spec.js) |
| `remunerationService.detail` | Connected | Owner or delegated pay manager for all Trainers, Trainer self only | [backend](../../backend/tests/test_remuneration_api.py); [browser](../../tests-api/remuneration.spec.js) |
| `remunerationService.approve` | Connected | Owner or delegated pay manager. A reviewed trainer can be approved as soon as all eligible sessions are complete. Approval is immutable and recovery is private. | [backend](../../backend/tests/test_remuneration_api.py); [browser](../../tests-api/remuneration.spec.js) |
| `remunerationService.approveAll` | Connected | Owner or delegated pay manager. Review the full ready cycle and submit all outstanding revisions together. Recover the batch with the original actor and request key. | [API and persistence](../../backend/tests/test_remuneration_api.py) |

<!-- routes portal/remuneration-cycles portal/remuneration remuneration remuneration/approval remuneration-approvals remuneration-batches -->
<!-- operations pay-review -->
| Method, path and operation | Parameters | Body | Success responses | Transport security |
| --- | --- | --- | --- | --- |
| [`GET /api/portal/remuneration-cycles`](../../backend/contracts/openapi.json#L62141) · `readPortalPayCycles` | query `page`, query `year`, query `month`, query `status` | — | 200 [CyclePage](../../backend/contracts/openapi.json#L3176) | SessionCSRF + StaffSession |
| [`GET /api/portal/remuneration`](../../backend/contracts/openapi.json#L61656) · `readPortalPayOverview` | query `cycle`, query `page`, query `complete` | — | 200 [PayOverview](../../backend/contracts/openapi.json#L7864) | SessionCSRF + StaffSession |
| [`GET /api/remuneration`](../../backend/contracts/openapi.json#L64660) · `list_remuneration_api_remuneration_get` | — | — | 200 List of [PayView](../../backend/contracts/openapi.json#L8259) | StaffSession |
| [`GET /api/remuneration/{cycle_key}/{trainer_id}`](../../backend/contracts/openapi.json#L66516) · `remuneration_detail_api_remuneration__cycle_key___trainer_id__get` | path `cycle_key`*, path `trainer_id`* | — | 200 [PayRecord](../../backend/contracts/openapi.json#L7921) | StaffSession |
| [`POST /api/remuneration/{cycle_key}/approval`](../../backend/contracts/openapi.json#L66024) · `approve_all_remuneration_api_remuneration__cycle_key__approval_post` | path `cycle_key`*, header `Idempotency-Key`*, header `Origin`* | [ApproveBatch](../../backend/contracts/openapi.json#L672) | 200 List of [PaySaved](../../backend/contracts/openapi.json#L8139) | SessionCSRF + StaffSession |
| [`POST /api/remuneration/{cycle_key}/{trainer_id}/approval`](../../backend/contracts/openapi.json#L66981) · `approve_remuneration_api_remuneration__cycle_key___trainer_id__approval_post` | path `cycle_key`*, path `trainer_id`*, header `Idempotency-Key`*, header `Origin`* | [ApprovePay](../../backend/contracts/openapi.json#L694) | 200 [PaySaved](../../backend/contracts/openapi.json#L8139) | SessionCSRF + StaffSession |
| [`GET /api/remuneration-approvals/{request_key}`](../../backend/contracts/openapi.json#L65108) · `remuneration_approval_receipt_api_remuneration_approvals__request_key__get` | path `request_key`* | — | 200 [PaySaved](../../backend/contracts/openapi.json#L8139) | StaffSession |
| [`GET /api/remuneration-batches/{request_key}`](../../backend/contracts/openapi.json#L65564) · `remuneration_batch_receipt_api_remuneration_batches__request_key__get` | path `request_key`* | — | 200 List of [PaySaved](../../backend/contracts/openapi.json#L8139) | StaffSession |
<!-- /operations pay-review -->

[API menu](index.md) · [Category workflows](#http-operations)

## Messages and reminders

The inbox accepts up to 4,096 characters for the pinned ID list. The app keeps up to 110 distinct message IDs per account. At the limit, unpin one message before adding another. The [inbox search](../../backend/app/api/portal_inbox.py) includes the wording shown to the reader, including “You”, combined booking changes, times and older content titles. Apply that match before calculating totals and ordering the page. The browser uses that same page for results and the empty state. A date range reaches the API only after both populated bounds are valid and ordered.

Recheck related records with the current identity. A package Trainer following a transfer gets the linked update and subsequent attendance changes. A departing cover gets a private, unlinked removal. The current covering Trainer may follow the client link while their grant lasts. See [recipient wording and push rules](../code-owners/notifications.md#direct-booking-transfer).

When a Trainer’s assignment needs a fresh check, discard cached message details that link to a client or session. This includes a WebSocket update with no new message. A denied message detail also invalidates inbox pages containing its ID. Unrelated loaded pages keep their current data. See [cache handling](../../src/services/portalReadState.js) and the [handoff regression](../../src/services/portalReadState.test.js).

Use the [current recipient rules](../code-owners/notifications.md#current-messages-audience) for inbox reads. An Admin sees eligible shared Owner notices with independent read state. Recheck current grants and assignments before opening a protected record or delivering a push. The actor’s own copy starts read, except for delivery problems requiring attention. Shared access alone does not select a device for push. Check the [supported events](../code-owners/notifications.md#device-alerts) separately.

Reading a message and dismissing a renewal reminder are separate actions. Use the matching receipt to check an interrupted write. The [approval queue](identity-and-staff.md#bounded-admin-approval-reads) retains historical proposals referenced by older notices.

**Browser operations**

| Named operation | Source status | Permission policy | Real API evidence owners |
| --- | --- | --- | --- |
| `messageService.dismissRenewal` | Connected | visible renewal; Owner/Admin or current assigned Trainer | [`test_renewal_dismissal_api.py`](../../backend/tests/test_renewal_dismissal_api.py); [`records.spec.js`](../../tests-api/records.spec.js) |
| `messageService.markRead` | Connected | current message visibility; independent recipient state | [`test_message_api.py`](../../backend/tests/test_message_api.py); [`records.spec.js`](../../tests-api/records.spec.js) |
| `messageService.markUnread` | Connected | current message visibility; independent recipient state | [`test_message_api.py`](../../backend/tests/test_message_api.py); [`records.spec.js`](../../tests-api/records.spec.js) |

<!-- routes portal/inbox portal/alerts portal/socket portal/device portal/device/remove messages messages/read-state message-read-saves messages/dismiss-renewal renewal-dismissal-saves -->
<!-- operations messages-and-reminders -->
| Method, path and operation | Parameters | Body | Success responses | Transport security |
| --- | --- | --- | --- | --- |
| [`GET /api/portal/inbox`](../../backend/contracts/openapi.json#L60643) · `readPortalInbox` | query `page`, query `subject`, query `category`, query `query`, query `start`, query `end`, query `read`, query `pinned` | — | 200 [InboxPage](../../backend/contracts/openapi.json#L5289) | SessionCSRF + StaffSession |
| [`GET /api/portal/alerts`](../../backend/contracts/openapi.json#L56600) · `readMessageAlerts` | query `cursor` | — | 200 [AlertPage](../../backend/contracts/openapi.json#L475) | SessionCSRF + StaffSession |
| [`POST /api/portal/socket`](../../backend/contracts/openapi.json#L63218) · `openMessageSocket` | header `Idempotency-Key`*, header `Origin`* | — | 200 [SocketTicket](../../backend/contracts/openapi.json#L13818) | SessionCSRF + StaffSession |
| [`POST /api/portal/device`](../../backend/contracts/openapi.json#L59061) · `subscribeDevice` | header `Idempotency-Key`*, header `Origin`* | [Subscription](../../backend/contracts/openapi.json#L13972) | 200 [Binding](../../backend/contracts/openapi.json#L1512) | SessionCSRF + StaffSession |
| [`POST /api/portal/device/remove`](../../backend/contracts/openapi.json#L59540) · `removeDevice` | header `Idempotency-Key`*, header `Origin`* | [Binding](../../backend/contracts/openapi.json#L1512) | 200 [Binding](../../backend/contracts/openapi.json#L1512) | SessionCSRF + StaffSession |
| [`GET /api/messages`](../../backend/contracts/openapi.json#L46018) · `personalMessages` | — | — | 200 List of [PersonalMessage](../../backend/contracts/openapi.json#L8774) | StaffSession |
| [`POST /api/messages/{message_id}/read-state`](../../backend/contracts/openapi.json#L46955) · `saveMessageReadState` | path `message_id`*, header `Idempotency-Key`*, header `Origin`* | [SaveMessageRead](../../backend/contracts/openapi.json#L12065) | 200 [MessageReadState](../../backend/contracts/openapi.json#L6037) | SessionCSRF + StaffSession |
| [`GET /api/message-read-saves/{request_key}`](../../backend/contracts/openapi.json#L45562) · `reconcileMessageReadState` | path `request_key`* | — | 200 [MessageReadState](../../backend/contracts/openapi.json#L6037) | StaffSession |
| [`POST /api/messages/{message_id}/dismiss-renewal`](../../backend/contracts/openapi.json#L46466) · `dismissRenewal` | path `message_id`*, header `Idempotency-Key`*, header `Origin`* | [DismissRenewal](../../backend/contracts/openapi.json#L4817) | 200 [RenewalState](../../backend/contracts/openapi.json#L11174) | SessionCSRF + StaffSession |
| [`GET /api/renewal-dismissal-saves/{request_key}`](../../backend/contracts/openapi.json#L67479) · `reconcileRenewalDismissal` | path `request_key`* | — | 200 [RenewalState](../../backend/contracts/openapi.json#L11174) | StaffSession |
<!-- /operations messages-and-reminders -->

[API menu](index.md) · [Category workflows](#http-operations)

## Content management

Titles and bodies require visible content. Limit titles to 180 characters and bodies to 20,000. A key contains lowercase ASCII letters or digits with single hyphens or slashes between groups, up to 120 characters.

Content and exercise searches accept up to 180 characters so a full title or exercise name fits.

An Admin needs **Manage Content** to save. Disabled actions fail without a proposal. The app checks the original content receipt in the background after an interrupted submission. The editor keeps the same Save or Create action.

**Browser operations**

| Named operation | Source status | Permission policy | Real API evidence owners |
| --- | --- | --- | --- |
| `contentService.save` | Connected | Owner/Admin | [`test_content_api.py`](../../backend/tests/test_content_api.py); [`records.spec.js`](../../tests-api/records.spec.js) |

<!-- routes portal/content content content-saves -->
<!-- operations content-management -->
| Method, path and operation | Parameters | Body | Success responses | Transport security |
| --- | --- | --- | --- | --- |
| [`GET /api/portal/content`](../../backend/contracts/openapi.json#L58095) · `readPortalContentPage` | query `page`, query `locate`, query `subject`, query `query`, query `status` | — | 200 [ContentPage](../../backend/contracts/openapi.json#L2795) | SessionCSRF + StaffSession |
| [`GET /api/content`](../../backend/contracts/openapi.json#L39913) · `staffContent` | — | — | 200 List of [ContentState](../../backend/contracts/openapi.json#L2870) | StaffSession |
| [`POST /api/content`](../../backend/contracts/openapi.json#L40359) · `saveContent` | header `Idempotency-Key`*, header `Origin`* | [SaveContent](../../backend/contracts/openapi.json#L11945) | 200 [ContentState](../../backend/contracts/openapi.json#L2870)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L620) | SessionCSRF + StaffSession |
| [`GET /api/content-saves/{request_key}`](../../backend/contracts/openapi.json#L40862) · `reconcileContent` | path `request_key`* | — | 200 [ContentState](../../backend/contracts/openapi.json#L2870)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L620) | StaffSession |
<!-- /operations content-management -->

[API menu](index.md) · [Category workflows](#http-operations)

## Dashboard and catalogue reads

Use these portal reads for the dashboard, a scoped view or catalogue selection. The [selector rules](../api-contract/identity-and-staff.md#negotiated-reads-and-selector-projections) cover pagination, prepared records and package selection.

<!-- routes portal/summary portal/view portal/catalogue -->
<!-- operations dashboard-and-catalogue-reads -->
| Method, path and operation | Parameters | Body | Success responses | Transport security |
| --- | --- | --- | --- | --- |
| [`GET /api/portal/summary`](../../backend/contracts/openapi.json#L63687) · `readPortalSummary` | — | — | 200 [HomeSummary](../../backend/contracts/openapi.json#L5243) | SessionCSRF + StaffSession |
| [`GET /api/portal/view`](../../backend/contracts/openapi.json#L64132) · `readPortalView` | query `view`*, query `subject`, query `start`, query `end`, query `revision` | — | 200 [ViewRead](../../backend/contracts/openapi.json#L14765) | SessionCSRF + StaffSession |
| [`GET /api/portal/catalogue/{resource}`](../../backend/contracts/openapi.json#L57540) · `readPortalCataloguePage` | path `resource`*, query `page`, query `locate`, query `subject`, query `query`, query `status`, query `category`, query `selection` | — | 200 [CataloguePage](../../backend/contracts/openapi.json#L1875) | SessionCSRF + StaffSession |
<!-- /operations dashboard-and-catalogue-reads -->

[API menu](index.md) · [Category workflows](#http-operations)

## Clock and service health

The clock provides server time. Liveness checks whether the service is running. Readiness checks whether it can serve traffic.

<!-- routes clock health/live health/ready -->
<!-- operations clock-and-service-health -->
| Method, path and operation | Parameters | Body | Success responses | Transport security |
| --- | --- | --- | --- | --- |
| [`GET /api/clock`](../../backend/contracts/openapi.json#L39469) · `staffClock` | — | — | 200 [ServerClock](../../backend/contracts/openapi.json#L12451) | StaffSession |
| [`GET /health/live`](../../backend/contracts/openapi.json#L114519) · `healthLive` | — | — | 200 [Live](../../backend/contracts/openapi.json#L5742) | — |
| [`GET /health/ready`](../../backend/contracts/openapi.json#L114958) · `healthReady` | — | — | 200 [Ready](../../backend/contracts/openapi.json#L10512) | — |
<!-- /operations clock-and-service-health -->

[API menu](index.md) · [Category workflows](#http-operations)
