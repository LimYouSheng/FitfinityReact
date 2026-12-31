# Sessions and media

*Documentation review · 31 December 2026, 11:52 SGT*

[API menu](index.md) · [Shared rules](identity-and-staff.md#transport-authority-and-recovery) · [OpenAPI](../../backend/contracts/openapi.json)

## HTTP operations

<!-- workflows -->
[Calendar and session details](#calendar-and-session-details) · [Booking constraints](#booking-constraints) · [Decision and recovery examples](#decision-and-recovery-examples) · [Plan review and copy](#plan-review-and-copy) · [Plan and notes](#plan-and-notes) · [Evidence and credit integrity](#evidence-and-credit-integrity) · [Private recording lifecycle](#private-recording-lifecycle) · [Recording playback](#recording-playback) · [Exercise library and sharing](#exercise-library-and-sharing)
<!-- /workflows -->

Choose a workflow to see its rules and routes together. Select a method and path for the full OpenAPI definition or a schema name for its fields. An asterisk marks a required parameter.

## Calendar and session details

After [Assign Later](identity-and-staff.md#trainer-deactivation), the session and booking position carry `trainerId: null`. Session details carry `trainer: null`, and the Trainer directory in the calendar omits any placeholder. Package `trainerId` and original attribution are unchanged. Both changes into and out of the unassigned state appear in attribution history. A null current Trainer never creates a Trainer profile link or a cover grant.

The booking keeps its existing `scheduleState`. A booked session still occupies the client’s time. Date search, calendar placement and History use its retained date. An open booking has no date or number. Session booking writes still require a real active Trainer and valid times. Postponement can remove the date without changing the assignment. Sign-off requires an assigned Trainer.

[One-session cover](../business-rules.md#br-015) gives the package Trainer read-only oversight in the calendar, session list and client’s session lists. The current covering Trainer can conduct the booking. Handing it on removes that temporary booking grant. An attribution entry alone is insufficient. A performed session remains readable. Evaluate session scope independently of client profile access.

Use calendar and session reads for lists and individual bookings. Client labels follow the [directory rules](clients-and-packages.md#client-activity-and-attendance). Use the dedicated detail, client and attribution routes for the selected session.

The optional `status=not_completed` filter matches both `scheduled` (Not planned) and `planned` within the requested period and role scope. It excludes completed bookings, including Late / No-show, and cancellations. The response echoes the filter without changing any row status.

Apply filters before pagination and use the session ID to break date and time ties. Keep eligible undated Open sessions first even with date filters. Upcoming orders by ascending date and start time. History orders by descending date and start time, including overdue unfinished sessions. All puts unfinished sessions (`scheduled` and `planned`) in ascending order before completed sessions (including Late / no-show) and legacy cancellations in descending order.

Direct and preloaded client history pages can include `lateNoShowIds` for current Late / No-show entries on that page. The field is omitted when none remain. A corrected entry drops out and its original sign-off stays in the session history. Progress orders same-day results by start time before using the session ID to break ties.

Direct and preloaded session details include `trainer.onboardingPending` only when the active assigned Trainer still needs to sign in for the first time or supply initial availability. Calendar and list labels omit this flag. The detail view combines it with `client.intakePending` for one display badge. Neither flag grants or revokes signing rights. The server checks booking time, role, assignment and lifecycle independently.

**Browser operations**

| Named operation | Source status | Permission policy | Real API evidence owners |
| --- | --- | --- | --- |
| `sessionService.markWhatsAppOpened` | Connected | Current assigned Trainer or Owner/Admin; active client/purchase; training date reached | [backend](../../backend/tests/test_session_handoffs_api.py); [browser](../../tests-api/session-handoffs.spec.js); opening compatibility only, no delivery claim |

<!-- routes session-calendar portal/sessions sessions sessions/details sessions/client sessions/attribution -->
<!-- operations calendar-and-session-details -->
| Method, path and operation | Parameters | Body | Success responses | Transport security |
| --- | --- | --- | --- | --- |
| [`GET /api/session-calendar`](../../backend/contracts/openapi.json#L73231) · `readSessionCalendar` | — | — | 200 [SessionCalendar](../../backend/contracts/openapi.json#L12693) | StaffSession |
| [`GET /api/portal/sessions`](../../backend/contracts/openapi.json#L62654) · `readPortalSessionPage` | query `page`, query `query`, query `period`, query `status`, query `start`, query `end`, query `client`, query `prepare` | — | 200 [PreparedSessionPage](../../backend/contracts/openapi.json#L9835) | SessionCSRF + StaffSession |
| [`GET /api/sessions`](../../backend/contracts/openapi.json#L78892) · `listSessions` | query `limit`, query `offset` | — | 200 [Page_SessionSummary_](../../backend/contracts/openapi.json#L7687) | StaffSession |
| [`GET /api/sessions/{session_id}`](../../backend/contracts/openapi.json#L80787) · `getSession` | path `session_id`* | — | 200 [SessionSummary](../../backend/contracts/openapi.json#L13454) | StaffSession |
| [`GET /api/sessions/{session_id}/details`](../../backend/contracts/openapi.json#L85085) · `readSessionDetails` | path `session_id`* | — | 200 [SessionDetailRead](../../backend/contracts/openapi.json#L12965) | StaffSession |
| [`GET /api/sessions/{session_id}/client`](../../backend/contracts/openapi.json#L84116) · `getSessionClient` | path `session_id`* | — | 200 [SessionClient](../../backend/contracts/openapi.json#L12874) | StaffSession |
| [`GET /api/sessions/{session_id}/attribution`](../../backend/contracts/openapi.json#L82222) · `readSessionAttribution` | path `session_id`* | — | 200 [AttributionRead](../../backend/contracts/openapi.json#L1238) | StaffSession |
<!-- /operations calendar-and-session-details -->

[API menu](index.md) · [Category workflows](#http-operations)

## Booking constraints

For availability, matching, purchases and booking changes, use `00:00` in `to` or `endsAt` for midnight at the end of the selected Singapore day. Directory and Message time fields retain seconds, so this value reads back as `00:00:00`. The start date and weekday stay unchanged. A slot from 23:00 to 00:00 lasts 60 minutes. Exclude its end from overlap checks. Reject 23:00–00:01, equal start and end times, and a midnight end when the gym closes earlier. Do not submit `24:00` as an API time.

New dates and times must fit within the [configured hours](../development.md#fixed-gym-hours). Single bookings and weekly changes outside the schedule return `422 outside_opening_hours`. A replacement date during reactivation reports the problem on the affected row. Existing times and historical records remain readable.

[Booking validation](../../backend/app/api/session_booking_review.py) rechecks the reviewed version, pending requests, active Trainer and occupancy for both the Trainer and client. A manager may correct one unfinished booking outside the Trainer’s declared hours or purchase validity without rewriting package terms. Completed sessions still occupy their time. Scheduling an Open session requires a future start in Singapore. A Trainer time request requires both the original and proposed starts to be in the future.

A management booking transfer returns the ordinary update in `messageId`. A Trainer who transfers their own session receives their private removal ID when that notice is created. After the transfer [session visibility](../business-rules.md#br-015) is distinct from message links. The [private removal](../code-owners/notifications.md#direct-booking-transfer) has its own ID and one recipient. It uses the previous slot from the locked booking. Both messages commit with the booking. Recovery or a duplicate save returns the original result without sending another message.

### Booking changes

Reuse the locked purchase roster and ordered booking evidence. Use one clock for schedule checks and apply versioned position changes together. Review requests remain distinct from direct changes.

**Browser operations**

| Named operation | Source status | Permission policy | Real API evidence owners |
| --- | --- | --- | --- |
| `sessionService.previewPostponement` | Connected | session | [backend](../../backend/tests/test_session_postponement_api.py); [browser](../../tests-api/session-postponement.spec.js); see Progress |
| `sessionService.postpone` | Connected | session | [backend](../../backend/tests/test_session_postponement_api.py); [browser](../../tests-api/session-postponement.spec.js); see Progress |
| `sessionService.updateDetails` | Connected | operationsSession | [backend](../../backend/tests/test_session_booking_api.py); [browser](../../tests-api/session-booking.spec.js); see Progress |

<!-- routes sessions/booking-review sessions/booking session-booking-saves sessions/postponement-review sessions/postponement session-postponements sessions/handoff-review sessions/handoff session-handoffs -->
<!-- operations booking-constraints -->
| Method, path and operation | Parameters | Body | Success responses | Transport security |
| --- | --- | --- | --- | --- |
| [`GET /api/sessions/{session_id}/booking-review`](../../backend/contracts/openapi.json#L83191) · `reviewSessionBooking` | path `session_id`* | — | 200 [SessionBookingReview](../../backend/contracts/openapi.json#L12572) | StaffSession |
| [`POST /api/sessions/{session_id}/booking`](../../backend/contracts/openapi.json#L82678) · `saveSessionBooking` | path `session_id`*, header `Idempotency-Key`*, header `Origin`* | [SaveSessionBooking](../../backend/contracts/openapi.json#L12334) | 200 [SessionBookingState](../../backend/contracts/openapi.json#L12631)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L620) | SessionCSRF + StaffSession |
| [`GET /api/session-booking-saves/{request_key}`](../../backend/contracts/openapi.json#L72751) · `reconcileSessionBooking` | path `request_key`* | — | 200 [SessionBookingState](../../backend/contracts/openapi.json#L12631)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L620) | StaffSession |
| [`GET /api/sessions/{session_id}/postponement-review`](../../backend/contracts/openapi.json#L88947) · `reviewSessionPostponement` | path `session_id`* | — | 200 [PostponementReview](../../backend/contracts/openapi.json#L9629) | StaffSession |
| [`POST /api/sessions/{session_id}/postponement`](../../backend/contracts/openapi.json#L88434) · `postponeSession` | path `session_id`*, header `Idempotency-Key`*, header `Origin`* | [PostponeSession](../../backend/contracts/openapi.json#L9614) | 200 [PostponementState](../../backend/contracts/openapi.json#L9667)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L620) | SessionCSRF + StaffSession |
| [`GET /api/session-postponements/{request_key}`](../../backend/contracts/openapi.json#L77476) · `reconcileSessionPostponement` | path `request_key`* | — | 200 [PostponementState](../../backend/contracts/openapi.json#L9667)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L620) | StaffSession |
| [`GET /api/sessions/{session_id}/handoff-review`](../../backend/contracts/openapi.json#L86030) · `review_session_handoff_api_sessions__session_id__handoff_review_get` | path `session_id`* | — | 200 [HandoffReview](../../backend/contracts/openapi.json#L5169) | StaffSession |
| [`POST /api/sessions/{session_id}/handoff`](../../backend/contracts/openapi.json#L85541) · `mark_session_handoff_api_sessions__session_id__handoff_post` | path `session_id`*, header `Idempotency-Key`*, header `Origin`* | [MarkHandoff](../../backend/contracts/openapi.json#L5778) | 200 [HandoffSaved](../../backend/contracts/openapi.json#L5212) | SessionCSRF + StaffSession |
| [`GET /api/session-handoffs/{request_key}`](../../backend/contracts/openapi.json#L74139) · `recover_session_handoff_api_session_handoffs__request_key__get` | path `request_key`* | — | 200 [HandoffSaved](../../backend/contracts/openapi.json#L5212) | StaffSession |
<!-- /operations booking-constraints -->

[API menu](index.md) · [Category workflows](#http-operations)

## Decision and recovery examples

**Historical scheduling decisions.** Current changes require Manage Schedules for the assigned Trainer or Manage Sessions and Schedules for an Admin. Allowed changes save directly after validation. Denials never enqueue a request. The following example applies only to historical decisions.

 An Owner/Admin reviewing pending request `00000003-1111-4111-8111-111111111111` at version 1 submits `POST /api/requests/{request_id}/resolve` with its own new command UUID and `{"expectedVersion":1,"decision":"approved"}`. Illustrative HTTP 200: `{"id":"00000003-1111-4111-8111-111111111111","version":2,"status":"approved","at":"2026-10-28T02:00:00Z","by":{"id":"00000004-1111-4111-8111-111111111111","name":"Example Owner"}}`. Approval rechecks current proposal, Trainer availability and domain constraints under the decision lock. It commits the supported change and decision notice atomically. Choosing `{"expectedVersion":1,"decision":"rejected"}` for a still-pending version-1 proposal instead returns the same response shape with `status: "rejected"`, without applying the requested schedule change. These are alternative scenarios, not two sequential decisions on one proposal. A competing decision or changed scheduling evidence returns HTTP 409 `{"error":{"code":"state_conflict","message":"Record changed or is read-only. Refresh and review it.","requestId":"example-request-id"}}`. Do not fabricate version 2 to force a second decision. A Trainer cannot approve/reject through this operations-only route. The operations permission rejection is HTTP 403.

If the decision response is lost, `GET /api/request-resolutions/{request_key}` returns the original actor's `ResolutionState` without applying the proposal again. Another actor's missing receipt does not establish that the decision never happened. Changed key intent returns HTTP 409 `{"error":{"code":"idempotency_conflict","message":"Check the original request decision.","requestId":"example-request-id"}}`. Preserve the original decision and key while recovery is unavailable. See [decision implementation](../../backend/app/api/request_resolution.py) and [real-API browser evidence](../../tests-api/request-resolution.spec.js).

The [portal](../../src/services/apiMessages.js) keeps decisions and cancellations separate by request ID. On a missing receipt, a fresh recipient-scoped Message can establish that the request has closed or changed. An interrupted decision leaves other requests available for independent review. [Historical Admin decisions](../../src/services/apiAdminRequests.js) use the same rule with a private receipt and an authorized proposal read. A closed or changed proposal withdraws any idle confirmation. A submitted action keeps its progress indicator until it settles.

If an [account check](../../src/features/sessions/useSessionSchedule.js) fails before a Trainer sends a time or replacement change, leave the draft editable and require confirmation on the next Save. Only a request that may have reached the server can keep the original terms locked for recovery.

A [definitive version rejection](../../src/app/rejectedReview.js) closes the submitted popup and refreshes the session automatically. Keep one error banner even if the booking becomes final or changes hands. Keep any still-authorized inline draft editable and obtain a new review before another submission. Never repeat a rejected write automatically.

The [browser deadline](../../src/services/apiClient.js) for each foreground review or detail GET is 15 seconds, including the response body. A stalled [summary review](../../src/features/sessions/ApiSessionDetailsRoute.test.jsx) releases the confirmation, leaves the draft editable and discards a late response. If the save succeeded and refreshing details fails, retry only the read once on transient failure. A keyed write has its own 30-second deadline. An uncertain write permits automatic receipt checks only.

**Browser operations**

| Named operation | Source status | Permission policy | Real API evidence owners |
| --- | --- | --- | --- |
| `sessionService.requestTimeChange` | Connected | Current assigned active Trainer; Manage Schedules | [backend](../../backend/tests/test_session_changes_api.py); [browser](../../tests-api/session-changes.spec.js); see Progress |
| `sessionService.requestTrainerChange` | Connected | Current assigned active Trainer; active replacement and Manage Schedules | [backend](../../backend/tests/test_session_changes_api.py); [browser](../../tests-api/session-changes.spec.js); see Progress |
| `requestService.resolve` | Connected | Historical request decisions only | [`test_request_resolution.py`](../../backend/tests/test_request_resolution.py); [`request-resolution.spec.js`](../../tests-api/request-resolution.spec.js) |
| `requestService.cancel` | Connected | active requesting Trainer | [`test_request_cancellation.py`](../../backend/tests/test_request_cancellation.py); [`records.spec.js`](../../tests-api/records.spec.js) |

After a handoff, a Trainer must still have session access to replay a plan, outcome, summary, recording, WhatsApp opening, postponement or time change. Both the receipt lookup and an exact retry return 404 after temporary access ends. The package Trainer retains read access.

If the outgoing Trainer lost the response to their own successful transfer, the receipt lookup and identical retry can still confirm that change. With no remaining session access, `SessionTransferConfirmation` gives the original session ID and version, message ID, applied outcome, trainer change kind and null request ID. It contains no booking details and grants no access to the client.

<!-- routes sessions/change-review sessions/time-change sessions/trainer-change session-changes requests/resolve request-resolutions requests/cancel request-cancellations -->
<!-- operations decision-and-recovery-examples -->
| Method, path and operation | Parameters | Body | Success responses | Transport security |
| --- | --- | --- | --- | --- |
| [`GET /api/sessions/{session_id}/change-review`](../../backend/contracts/openapi.json#L83647) · `reviewTrainerSessionChange` | path `session_id`*, query `kind`* | — | 200 [SessionChangeReview](../../backend/contracts/openapi.json#L12740) | StaffSession |
| [`POST /api/sessions/{session_id}/time-change`](../../backend/contracts/openapi.json#L91317) · `requestSessionTimeChange` | path `session_id`*, header `Idempotency-Key`*, header `Origin`* | [ChangeTime](../../backend/contracts/openapi.json#L2041) | 200 [SessionChangeState](../../backend/contracts/openapi.json#L12817) | SessionCSRF + StaffSession |
| [`POST /api/sessions/{session_id}/trainer-change`](../../backend/contracts/openapi.json#L91806) · `requestSessionTrainerChange` | path `session_id`*, header `Idempotency-Key`*, header `Origin`* | [ChangeTrainer](../../backend/contracts/openapi.json#L2074) | 200 [SessionChangeState](../../backend/contracts/openapi.json#L12817) or [SessionTransferConfirmation](../../backend/contracts/openapi.json#L13585) | SessionCSRF + StaffSession |
| [`GET /api/session-changes/{request_key}`](../../backend/contracts/openapi.json#L73675) · `reconcileTrainerSessionChange` | path `request_key`* | — | 200 [SessionChangeState](../../backend/contracts/openapi.json#L12817) or [SessionTransferConfirmation](../../backend/contracts/openapi.json#L13585) | StaffSession |
| [`POST /api/requests/{request_id}/resolve`](../../backend/contracts/openapi.json#L71758) · `resolveStaffRequest` | path `request_id`*, header `Idempotency-Key`*, header `Origin`* | [ResolveRequest](../../backend/contracts/openapi.json#L11512) | 200 [ResolutionState](../../backend/contracts/openapi.json#L11472)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L620) | SessionCSRF + StaffSession |
| [`GET /api/request-resolutions/{request_key}`](../../backend/contracts/openapi.json#L70789) · `reconcileRequestResolution` | path `request_key`* | — | 200 [ResolutionState](../../backend/contracts/openapi.json#L11472)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L620) | StaffSession |
| [`POST /api/requests/{request_id}/cancel`](../../backend/contracts/openapi.json#L71269) · `cancelOwnedRequest` | path `request_id`*, header `Idempotency-Key`*, header `Origin`* | [CancelRequest](../../backend/contracts/openapi.json#L1799) | 200 [CancellationState](../../backend/contracts/openapi.json#L1814) | SessionCSRF + StaffSession |
| [`GET /api/request-cancellations/{request_key}`](../../backend/contracts/openapi.json#L70333) · `reconcileRequestCancellation` | path `request_key`* | — | 200 [CancellationState](../../backend/contracts/openapi.json#L1814) | StaffSession |
<!-- /operations decision-and-recovery-examples -->

[API menu](index.md) · [Category workflows](#http-operations)

## Plan review and copy

Use the latest visible nonempty plan for that client on a strictly earlier training date. Order by date, start time and session ID, newest first. Skip Open sessions and plans with no current exercises. Save time does not determine the source. See [previous_context](../../backend/app/api/session_plans.py). Lock and recheck source and target, including signed history and client identity. Batch parent inserts, prescriptions and details. Do not copy recordings.

**Browser operations**

| Named operation | Source status | Permission policy | Real API evidence owners |
| --- | --- | --- | --- |
| `sessionService.previousPlanFor` | Connected | Current assigned Trainer or operations; reviewed source/target scope | [backend](../../backend/tests/test_previous_session_plan_api.py); [browser](../../tests-api/previous-plan.spec.js) |
| `sessionService.copyPreviousPlan` | Connected | Current assigned Trainer or operations; reviewed source/target scope | [backend](../../backend/tests/test_previous_session_plan_api.py); [browser](../../tests-api/previous-plan.spec.js) |

<!-- routes sessions/previous-plan sessions/plan-review sessions/copy-plan -->
<!-- operations plan-review-and-copy -->
| Method, path and operation | Parameters | Body | Success responses | Transport security |
| --- | --- | --- | --- | --- |
| [`GET /api/sessions/{session_id}/previous-plan`](../../backend/contracts/openapi.json#L89403) · `previous_session_plan_api_sessions__session_id__previous_plan_get` | path `session_id`* | — | 200 [PreviousPlan](../../backend/contracts/openapi.json#L9964) | StaffSession |
| [`GET /api/sessions/{session_id}/plan-review`](../../backend/contracts/openapi.json#L87968) · `review_session_plan_api_sessions__session_id__plan_review_get` | path `session_id`*, query `include_catalogue` | — | 200 [PlanReview](../../backend/contracts/openapi.json#L9179) | StaffSession |
| [`POST /api/sessions/{session_id}/copy-plan`](../../backend/contracts/openapi.json#L84572) · `copy_session_plan_api_sessions__session_id__copy_plan_post` | path `session_id`*, header `Idempotency-Key`*, header `Origin`* | [CopyPlan](../../backend/contracts/openapi.json#L2987) | 200 [PlanCopied](../../backend/contracts/openapi.json#L9060)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L620) | SessionCSRF + StaffSession |
<!-- /operations plan-review-and-copy -->

[API menu](index.md) · [Category workflows](#http-operations)

## Plan and notes

Batch plan changes and versioned corrections. Preserve per-result history. A retained row requires an exercise name. After confirmation the user can save an empty list to clear a previously saved plan without consuming credit or erasing earlier result and media evidence. Send empty strings for missing weight, reps, rounds and rest, plus an empty details list when appropriate. The Personal Notes editor calls the outcome endpoint with staff comments and existing measurements. It preserves those measurements, excludes the comments from the client summary and sends no inbox Message. A changed plan writes session history and a [private Message](../code-owners/notifications.md#approved-message-policy) for the session Trainer. A copy or clear follows the same rule. Owner and Admin views refresh silently. Summary saves do not rewrite exercise rows.

**Browser operations**

| Named operation | Source status | Permission policy | Real API evidence owners |
| --- | --- | --- | --- |
| `sessionService.saveExercisePlan` | Connected | Owner/Admin or current assigned active Trainer; active editable session. Send an explicit empty `items` array to clear an existing plan | [backend](../../backend/tests/test_session_plans_api.py); [browser](../../tests-api/session-plans.spec.js) |
| `sessionService.saveOutcome` | Connected | Owner/Admin or currently assigned active Trainer; terminal ad-hoc cover stays read-only | [backend](../../backend/tests/test_session_outcomes_api.py); [browser](../../tests-api/session-outcomes.spec.js) |
| `sessionService.saveClientSummary` | Connected | Owner/Admin or current assigned active Trainer; terminal cover read-only | [backend](../../backend/tests/test_session_summaries_api.py); [browser](../../tests-api/session-summaries.spec.js) |

<!-- routes sessions/plan session-plans sessions/outcome-review sessions/outcome session-outcomes sessions/summary-review sessions/summary session-summaries -->
<!-- operations plan-and-notes -->
| Method, path and operation | Parameters | Body | Success responses | Transport security |
| --- | --- | --- | --- | --- |
| [`POST /api/sessions/{session_id}/plan`](../../backend/contracts/openapi.json#L87455) · `save_session_plan_api_sessions__session_id__plan_post` | path `session_id`*, header `Idempotency-Key`*, header `Origin`* | [SavePlan](../../backend/contracts/openapi.json#L12200) | 200 [PlanSaved](../../backend/contracts/openapi.json#L9231)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L620) | SessionCSRF + StaffSession |
| [`GET /api/session-plans/{request_key}`](../../backend/contracts/openapi.json#L76988) · `reconcile_session_plan_api_session_plans__request_key__get` | path `request_key`* | — | 200 [PlanCopied](../../backend/contracts/openapi.json#L9060) or [PlanSaved](../../backend/contracts/openapi.json#L9231)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L620) | StaffSession |
| [`GET /api/sessions/{session_id}/outcome-review`](../../backend/contracts/openapi.json#L86999) · `review_session_outcome_api_sessions__session_id__outcome_review_get` | path `session_id`* | — | 200 [OutcomeReview](../../backend/contracts/openapi.json#L6953) | StaffSession |
| [`POST /api/sessions/{session_id}/outcome`](../../backend/contracts/openapi.json#L86486) · `save_session_outcome_api_sessions__session_id__outcome_post` | path `session_id`*, header `Idempotency-Key`*, header `Origin`* | [SaveOutcome](../../backend/contracts/openapi.json#L12104) | 200 [OutcomeSaved](../../backend/contracts/openapi.json#L7086)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L620) | SessionCSRF + StaffSession |
| [`GET /api/session-outcomes/{request_key}`](../../backend/contracts/openapi.json#L76508) · `reconcile_session_outcome_api_session_outcomes__request_key__get` | path `request_key`* | — | 200 [OutcomeSaved](../../backend/contracts/openapi.json#L7086)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L620) | StaffSession |
| [`GET /api/sessions/{session_id}/summary-review`](../../backend/contracts/openapi.json#L90861) · `review_session_summary_api_sessions__session_id__summary_review_get` | path `session_id`* | — | 200 [SummaryReview](../../backend/contracts/openapi.json#L13997) | StaffSession |
| [`POST /api/sessions/{session_id}/summary`](../../backend/contracts/openapi.json#L90348) · `save_session_summary_api_sessions__session_id__summary_post` | path `session_id`*, header `Idempotency-Key`*, header `Origin`* | [SaveSummary](../../backend/contracts/openapi.json#L12410) | 200 [SummarySaved](../../backend/contracts/openapi.json#L14027)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L620) | SessionCSRF + StaffSession |
| [`GET /api/session-summaries/{request_key}`](../../backend/contracts/openapi.json#L78412) · `reconcile_session_summary_api_session_summaries__request_key__get` | path `request_key`* | — | 200 [SummarySaved](../../backend/contracts/openapi.json#L14027)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L620) | StaffSession |
<!-- /operations plan-and-notes -->

[API menu](index.md) · [Category workflows](#http-operations)

## Evidence and credit integrity

A [session review](../../src/features/sessions/reviewSession.js) belongs to the displayed booking and signers. Check the current names, authority, session number and signing evidence before accepting a signature. A correction to a displayed name can invalidate an open review even when the booking version has stayed the same. Keep already recorded signatures intact. Recheck a stale opener once, without creating another signature. The [acknowledgement review](../../backend/app/api/session_acknowledgements.py) includes the Trainer’s current name.

### Signing and completion

Compare the reviewed session with the refreshed record before opening the signature dialog. A different booking, participant name, plan, result, attendance outcome, summary or signature history requires review of the refreshed record before signing. A local validation error leaves the entry editable. A lost response requires checking the original receipt.

The Trainer selects Complete Session inside the signature dialog to submit the reviewed acknowledgement and Trainer signature in one command. If the outcome is unknown, check the original receipt before any retry. Verify the evidence against the locked session. An attended completion needs both signatures. Late / no-show uses the assigned Trainer signature with no client signature. Concurrent completion must produce one debit and the corresponding pay and notice effects. Missing exercise targets cannot create measured progress.

`POST /api/sessions/{session_id}/sign-offs` records immutable client or assigned-Trainer evidence without consuming credit. `signing=true` on acknowledgement review permits signatures for corrected completed sessions. Ordinary completion still rejects an already signed completion. The saved content digest and current assignment determine whether signatures satisfy completion. Receipt reads recheck current session scope. A no-show requires Trainer evidence. Normal completion requires both signatures and debits once.

The staff signing UI sends optional `trainerSignature` ink with the reviewed acknowledgement command. When present, the server requires the assigned Trainer, validates the current client signature for attended completion, and retains the Trainer signature in the same transaction as completion, credit and the original receipt. Rejection rolls back all these effects. Existing completion bodies with previously saved signatures remain supported. The optional field is omitted from legacy request digests to preserve original retry identity. Signing reviews and writes use PostgreSQL Singapore time from scheduled start onward, without a late-signing cutoff.

A no-show uses one credit. A later client signature retains the original Trainer evidence and updates attendance without a second debit. The correction receipt uses a distinct subject and confirms the unchanged debit count.

### No-show example and recovery

**Acknowledgement and exactly-once credits.** First read `GET /api/sessions/{session_id}/acknowledgement-review`. Use its returned `expected` unchanged. For a session whose scheduled start has passed and whose required Trainer evidence is already saved, a compatibility no-show example is `POST /api/sessions/{session_id}/acknowledgement` with `{"expected":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","method":"late_no_show","note":"Example missed session"}`. The repeated `a` value is a schema-valid placeholder, not a valid live review fingerprint. Illustrative HTTP 200: `{"sessionId":"00000005-1111-4111-8111-111111111111","version":4,"acknowledgementId":"00000006-1111-4111-8111-111111111111","method":"late_no_show","sequence":1,"used":1,"savedAt":"2026-10-28T02:00:00Z"}`. Here `used: 1` assumes no prior debit on that purchase. The server calculates the actual balance. The acknowledgement, one debit, attendance Message, eligible renewal notice and receipt commit together. An accepted correction adds a distinct Message without another debit. An idempotent replay adds neither. See [attendance recipients and device policy](../code-owners/notifications.md#device-alerts). A current client signature blocks a conflicting no-show. To correct a no-show, obtain a fresh review and submit the client name and ink with method `signature` and no `trainerSignature`. The correction retains the original trainer evidence and commits the client signature, second acknowledgement and receipt without another debit. No external message delivery is implied.

Sessions before their scheduled start, Open/cancelled sessions, a changed review or exhausted eligible credits reject through the domain conflict path. Invalid method or missing/invalid required signature evidence returns HTTP 422 `{"error":{"code":"validation_error","message":"Request validation failed.","requestId":"example-request-id"}}`. A signature must contain actual bounded ink and a signer name. A fake signature payload is intentionally not supplied. An eligible later no-show-to-signature correction has a fresh reviewed intent and a new immutable acknowledgement, while retaining the original and exactly one debit. There is no generic acknowledgement Undo. For a lost response, `GET /api/session-acknowledgements/{request_key}` returns the original `AcknowledgementSaved`. Neither receipt read nor identical replay adds a debit. Follow [acknowledgement implementation](../../backend/app/api/session_acknowledgements.py) and [browser evidence](../../tests-api/session-acknowledgements.spec.js).

**Browser operations**

| Named operation | Source status | Permission policy | Real API evidence owners |
| --- | --- | --- | --- |
| `sessionService.signoff` | Connected | Assigned Trainer captures client or Trainer evidence at or after the scheduled start | [backend](../../backend/tests/test_session_signoffs_api.py) · [browser](../../tests-api/session-acknowledgements.spec.js) |
| `sessionService.acknowledge` | Connected | Current assigned Trainer or operations; terminal cover read-only | [backend](../../backend/tests/test_session_acknowledgements_api.py); [browser](../../tests-api/session-acknowledgements.spec.js) |

<!-- routes sessions/acknowledgement-review sessions/sign-offs session-sign-offs sessions/acknowledgement session-acknowledgements -->
<!-- operations evidence-and-credit-integrity -->
| Method, path and operation | Parameters | Body | Success responses | Transport security |
| --- | --- | --- | --- | --- |
| [`GET /api/sessions/{session_id}/acknowledgement-review`](../../backend/contracts/openapi.json#L81756) · `review_session_acknowledgement_api_sessions__session_id__acknowledgement_review_get` | path `session_id`*, query `signing` | — | 200 [AcknowledgementReview](../../backend/contracts/openapi.json#L4) | StaffSession |
| [`POST /api/sessions/{session_id}/sign-offs`](../../backend/contracts/openapi.json#L89859) · `saveSessionSignoff` | path `session_id`*, header `Idempotency-Key`*, header `Origin`* | [SaveSignoff](../../backend/contracts/openapi.json#L12373) | 200 [SignoffRead](../../backend/contracts/openapi.json#L13766) | SessionCSRF + StaffSession |
| [`GET /api/session-sign-offs/{request_key}`](../../backend/contracts/openapi.json#L77956) · `reconcileSessionSignoff` | path `request_key`* | — | 200 [SignoffRead](../../backend/contracts/openapi.json#L13766) | StaffSession |
| [`POST /api/sessions/{session_id}/acknowledgement`](../../backend/contracts/openapi.json#L81243) · `save_session_acknowledgement_api_sessions__session_id__acknowledgement_post` | path `session_id`*, header `Idempotency-Key`*, header `Origin`* | [SaveAcknowledgement](../../backend/contracts/openapi.json#L11656) | 200 [AcknowledgementSaved](../../backend/contracts/openapi.json#L62)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L620) | SessionCSRF + StaffSession |
| [`GET /api/session-acknowledgements/{request_key}`](../../backend/contracts/openapi.json#L72271) · `reconcile_session_acknowledgement_api_session_acknowledgements__request_key__get` | path `request_key`* | — | 200 [AcknowledgementSaved](../../backend/contracts/openapi.json#L62)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L620) | StaffSession |
<!-- /operations evidence-and-credit-integrity -->

[API menu](index.md) · [Category workflows](#http-operations)

## Private recording lifecycle

### Recording upload

Read the scoped plan item and asset without rebuilding the full display. Reserve, authorize upload and verify the object before the locked commit. Keep ownership, size checks and recovery for a lost commit. Upload time is separate.

**Private recording — reserve, upload and commit are separate.** After a current video review, `POST /api/session-media/intents` with `Idempotency-Key: 00000007-1111-4111-8111-111111111111` accepts `{"sessionId":"00000005-1111-4111-8111-111111111111","exerciseId":"00000008-1111-4111-8111-111111111111","expected":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","remove":false,"upload":{"name":"example-recording.mp4","type":"video/mp4","size":1024,"sha256":"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc"},"duration":10,"source":"attached","caption":"Example exercise","processingStatus":"deferred","audioIncluded":false}`. The review digest and checksum are illustrative placeholders. A real upload must match actual bytes and the current server review. HTTP 200 reservation example: `{"key":"00000007-1111-4111-8111-111111111111","state":"pending","uploadUntil":"2026-10-28T02:05:00Z","result":null}`. Pending means an intent exists, not a published recording.

`POST /api/session-media/intents/{key}/upload` takes `{}` and the same key in the URL and `Idempotency-Key` header. It returns an `UploadLease`. Use its exact URL/fields and signed transfer constraints, without persisting credentials or changing the frozen metadata. No reusable signed URL is included here. After transfer, `POST /api/session-media/intents/{key}/commit` takes the same empty object/key. The server verifies bytes outside the transaction, then rechecks current authority and original evidence before publishing. Illustrative HTTP 200: `{"sessionId":"00000005-1111-4111-8111-111111111111","exerciseId":"00000008-1111-4111-8111-111111111111","version":5,"savedAt":"2026-10-28T02:01:00Z","media":{"id":"00000009-1111-4111-8111-111111111111","name":"example-recording.mp4","type":"video/mp4","size":1024,"attachedAt":"2026-10-28T02:01:00Z","expiresAt":"2026-11-04T02:01:00Z"}}`. Expiry is seven days from commit, not from the browser clock or later playback. Client duration/audio/processing claims do not prove transcoding. Successful browser conversion submits `processingStatus: "complete"` and `audioIncluded: false` for unchecked audio or `true` for the selected original-audio option. An unconverted original submits `processingStatus: "deferred"` and `audioIncluded: null`. This describes the client preparation result, not an assertion that a silent source contains speech. `RecordingMedia` does not project these processing fields. Use the protected saved bytes to verify actual playback. The seven-day read cutoff remains separate from the selected monthly physical cleanup policy in [Business rules](../business-rules.md#br-049).

**Recording uncertainty and expiry.** If reserve/commit loses its response, `GET /api/session-media/intents/{key}` can return the pending shape above, or `{"key":"00000007-1111-4111-8111-111111111111","state":"completed","uploadUntil":"2026-10-28T02:05:00Z","result":{"sessionId":"00000005-1111-4111-8111-111111111111","exerciseId":"00000008-1111-4111-8111-111111111111","version":5,"savedAt":"2026-10-28T02:01:00Z","media":{"id":"00000009-1111-4111-8111-111111111111","name":"example-recording.mp4","type":"video/mp4","size":1024,"attachedAt":"2026-10-28T02:01:00Z","expiresAt":"2026-11-04T02:01:00Z"}}}`. A completed result ends original-command recovery. Do not create a replacement upload/key to discover whether the first save committed. A pending result alone does not prove that object bytes are absent. An expired pending command rejects preparation/commit with HTTP 409 `{"error":{"code":"SAVE_EXPIRED","message":"The original recording save expired.","requestId":"example-request-id"}}`. An intent may still project `pending` after its deadline until cleanup marks it expired. The deadline is nevertheless enforced on preparation. A mismatched path/header key or changed review returns the domain conflict response. Reusing the reserved key with different metadata returns HTTP 409 `{"error":{"code":"idempotency_conflict","message":"Check the original recording save.","requestId":"example-request-id"}}`. Expiry or changed authority does not authorize attaching stale bytes. Recover/review through this domain's own lifecycle. See [recording routes](../../backend/app/api/session_media_routes.py), [intent owner](../../backend/app/api/session_media.py) and [browser evidence](../../tests-api/session-media.spec.js).

**Browser operations**

| Named operation | Source status | Permission policy | Real API evidence owners |
| --- | --- | --- | --- |
| `sessionService.saveVideo` | Connected | Current scoped reads; Owner/Admin or assigned Trainer writes; final/inactive records read-only | [backend](../../backend/tests/test_session_media_api.py); [browser](../../tests-api/session-media.spec.js) |
| `sessionService.removeVideo` | Connected | Current scoped reads; Owner/Admin or assigned Trainer writes; final/inactive records read-only | [backend](../../backend/tests/test_session_media_api.py); [browser](../../tests-api/session-media.spec.js) |

<!-- routes sessions/exercises/video/review session-media/intents session-media/intents/upload session-media/intents/commit -->
<!-- operations private-recording-lifecycle -->
| Method, path and operation | Parameters | Body | Success responses | Transport security |
| --- | --- | --- | --- | --- |
| [`GET /api/sessions/{identity}/exercises/{item_id}/video/review`](../../backend/contracts/openapi.json#L80321) · `review_api_sessions__identity__exercises__item_id__video_review_get` | path `identity`*, path `item_id`* | — | 200 [RecordingReview](../../backend/contracts/openapi.json#L10651) | StaffSession |
| [`POST /api/session-media/intents`](../../backend/contracts/openapi.json#L74595) · `reserve_api_session_media_intents_post` | header `Idempotency-Key`*, header `Origin`* | [SaveRecording](../../backend/contracts/openapi.json#L12244) | 200 [RecordingIntent](../../backend/contracts/openapi.json#L10527) | SessionCSRF + StaffSession |
| [`GET /api/session-media/intents/{key}`](../../backend/contracts/openapi.json#L75074) · `recover_api_session_media_intents__key__get` | path `key`* | — | 200 [RecordingIntent](../../backend/contracts/openapi.json#L10527) | StaffSession |
| [`POST /api/session-media/intents/{key}/upload`](../../backend/contracts/openapi.json#L76019) · `upload_api_session_media_intents__key__upload_post` | path `key`*, header `Idempotency-Key`*, header `Origin`* | [OriginalLibraryAction](../../backend/contracts/openapi.json#L6946) | 200 [UploadLease](../../backend/contracts/openapi.json#L14743) | SessionCSRF + StaffSession |
| [`POST /api/session-media/intents/{key}/commit`](../../backend/contracts/openapi.json#L75530) · `commit_api_session_media_intents__key__commit_post` | path `key`*, header `Idempotency-Key`*, header `Origin`* | [OriginalLibraryAction](../../backend/contracts/openapi.json#L6946) | 200 [RecordingSaved](../../backend/contracts/openapi.json#L10693) | SessionCSRF + StaffSession |
<!-- /operations private-recording-lifecycle -->

[API menu](index.md) · [Category workflows](#http-operations)

## Recording playback

A saved preview that was already open can play through the seven-day expiry. Closing it ends that viewing. Check current eligibility before opening it again, including on a cached return. Loss of viewing permission still removes the private preview immediately. A removal targets the reviewed recording only. If it expires or is replaced before confirmation, the old confirmation cannot delete its replacement. See [BR-050](../business-rules.md#br-050) and the [recording checks](../../src/features/sessions/ApiSessionDetailsRoute.test.jsx).

On a version conflict while opening a recording, force one current detail read, then repeat the review once for the same exercise using the refreshed version. Keep the dialog open while authority and exercise identity still match. Stop on dismissal, lost access, removed exercise or changed record scope. Do not retry uploads or deletes. A second conflict uses normal failure handling. Export keeps its frozen reviewed selection.

A rejected recording upload or removal closes the popup. The [editor](../../src/features/sessions/ExercisePlanEditor.jsx) can restore the prepared clip in memory when the user reopens the same authorized exercise with the same caption and recording. Saving again requires a fresh review and explicit action.

### Recording playback

**Recording playback.** A successful video read returns a `RecordingReadLease` or null. After checking the bytes, send the lease's UUID and version to the same exercise's `/video/check?version=2&assetId=00000005-1111-4111-8111-111111111111`. Playback requires current access and a matching live asset. Replacement, removal, expiry or a version mismatch returns HTTP 409. A missing or malformed ID returns HTTP 422. Deploy the paired client and API together. Older clients must update before playing recordings. Library and admin attachments keep their existing `ReadLease` contract.

**Browser operations**

| Named operation | Source status | Permission policy | Real API evidence owners |
| --- | --- | --- | --- |
| `sessionService.loadVideo` | Connected | Current scoped reads; Owner/Admin or assigned Trainer writes; final/inactive records read-only | [backend](../../backend/tests/test_session_media_api.py); [browser](../../tests-api/session-media.spec.js) |

<!-- routes sessions/exercises/video sessions/exercises/video/check -->
<!-- operations recording-playback -->
| Method, path and operation | Parameters | Body | Success responses | Transport security |
| --- | --- | --- | --- | --- |
| [`GET /api/sessions/{identity}/exercises/{item_id}/video`](../../backend/contracts/openapi.json#L79362) · `read_api_sessions__identity__exercises__item_id__video_get` | path `identity`*, path `item_id`* | — | 200 [RecordingReadLease](../../backend/contracts/openapi.json#L10611) or null | StaffSession |
| [`GET /api/sessions/{identity}/exercises/{item_id}/video/check`](../../backend/contracts/openapi.json#L79836) · `recheck_api_sessions__identity__exercises__item_id__video_check_get` | path `identity`*, path `item_id`*, query `version`*, query `assetId`* | — | 200 [MediaReadCheck](../../backend/contracts/openapi.json#L5955) | StaffSession |
<!-- /operations recording-playback -->

[API menu](index.md) · [Category workflows](#http-operations)

## Exercise library and sharing

Exercise names allow 180 characters and descriptions allow 2,000. Reject empty attachments, unsupported formats, filenames over 255 characters and files above 50 MiB before library upload. A plan can contain descriptive targets. A measured load accepts up to four decimal places, and measured reps and rounds must be whole numbers. Keep invalid entries in the editor for correction.

Check names by the trimmed-name index plus [exceptional candidates](../../backend/migrations/versions/20261213_0061_exercise_names.py). Recheck names under lock at publication. When media is present, verify bytes outside the transaction and reauthorize before committing. Authorize report sharing separately and exclude private fields. See [session export](reporting-and-operations.md#session-export) for sharing authorization.

[Report authorization](../../src/services/apiReportSharing.js) checks the current actor, purchase, report and selected content. A lost check for one selection leaves other reports available. The browser retains up to eight interrupted checks per login and requires a new review after eviction. On returning to a selection, check its private receipt before an explicit retry. Revalidate historical approvals against current permissions and content. These checks cannot open the device share sheet or write the separate [progress history](../../src/services/apiProgressReports.js).

**Browser operations**

| Named operation | Source status | Permission policy | Real API evidence owners |
| --- | --- | --- | --- |
| `exerciseLibraryService.loadMedia` | Connected | authenticated | [backend](../../backend/tests/test_exercise_library_api.py); [storage](../../backend/tests/test_media_storage.py); [browser](../../tests-api/exercise-library.spec.js) |
| `exerciseLibraryService.getAll` | Connected | authenticated | [backend](../../backend/tests/test_exercise_library_api.py); [storage](../../backend/tests/test_media_storage.py); [browser](../../tests-api/exercise-library.spec.js) |
| `exerciseLibraryService.save` | Connected | operations | [backend](../../backend/tests/test_exercise_library_api.py); [storage](../../backend/tests/test_media_storage.py); [browser](../../tests-api/exercise-library.spec.js) |

<!-- routes exercise-library exercise-library/save-intents exercise-library/save-intents/upload exercise-library/save-intents/commit exercise-library/media exercise-library/media/check -->
<!-- operations exercise-library-and-sharing -->
| Method, path and operation | Parameters | Body | Success responses | Transport security |
| --- | --- | --- | --- | --- |
| [`GET /api/exercise-library`](../../backend/contracts/openapi.json#L41786) · `catalogue_api_exercise_library_get` | — | — | 200 [Catalogue](../../backend/contracts/openapi.json#L1851) | StaffSession |
| [`POST /api/exercise-library/save-intents`](../../backend/contracts/openapi.json#L43151) · `reserve_api_exercise_library_save_intents_post` | header `Idempotency-Key`*, header `Origin`* | [SaveLibrary](../../backend/contracts/openapi.json#L11982) | 200 [LibraryIntentView](../../backend/contracts/openapi.json#L5670) | SessionCSRF + StaffSession |
| [`GET /api/exercise-library/save-intents/{key}`](../../backend/contracts/openapi.json#L43628) · `recover_api_exercise_library_save_intents__key__get` | path `key`* | — | 200 [LibraryIntentView](../../backend/contracts/openapi.json#L5670)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L620) | StaffSession |
| [`POST /api/exercise-library/save-intents/{key}/upload`](../../backend/contracts/openapi.json#L44619) · `upload_api_exercise_library_save_intents__key__upload_post` | path `key`*, header `Idempotency-Key`*, header `Origin`* | [OriginalLibraryAction](../../backend/contracts/openapi.json#L6946) | 200 [UploadLease](../../backend/contracts/openapi.json#L14743) | SessionCSRF + StaffSession |
| [`POST /api/exercise-library/save-intents/{key}/commit`](../../backend/contracts/openapi.json#L44108) · `commit_api_exercise_library_save_intents__key__commit_post` | path `key`*, header `Idempotency-Key`*, header `Origin`* | [OriginalLibraryAction](../../backend/contracts/openapi.json#L6946) | 200 [LibraryExercise](../../backend/contracts/openapi.json#L5603)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L620) | SessionCSRF + StaffSession |
| [`GET /api/exercise-library/media/{identity}`](../../backend/contracts/openapi.json#L42230) · `read_api_exercise_library_media__identity__get` | path `identity`* | — | 200 [ReadLease](../../backend/contracts/openapi.json#L10478) | StaffSession |
| [`GET /api/exercise-library/media/{identity}/check`](../../backend/contracts/openapi.json#L42686) · `recheck_api_exercise_library_media__identity__check_get` | path `identity`*, query `version`* | — | 200 [MediaReadCheck](../../backend/contracts/openapi.json#L5955) | StaffSession |
<!-- /operations exercise-library-and-sharing -->

[API menu](index.md) · [Category workflows](#http-operations)
