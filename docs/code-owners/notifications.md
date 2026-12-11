# In-app notification audit

Reviewed 12 December 2026 Singapore against main `883129dc` and the Trainer email change on this branch. The table maps the server paths that write durable Messages. Each source name below is relative to [backend/app/api](../../backend/app/api/) unless indicated. A row describes the implemented delivery path. Only the targeted tests in [Journey](../journey.md) were run specifically for this change.

## Delivery and privacy

- The actor's immediate banner confirms the outcome of an action. A persistent message requires a Message and a recipient receipt. Provider email uses a separate dispatch or Cognito call. Reading a message cannot trigger provider delivery.
- In the table, operations means active Owners plus the shared Admin visibility rules. Admins can see ordinary nonfinancial Owner notices even when added later. They cannot inherit remuneration, Trainer rates or another Admin's approval activity. A private Trainer receipt has no Owner copy. The API checks recipient scope before returning message details or accepting a read-state command.
- The unread badge uses the latest account-scoped summary or inbox count. Opening an unread message marks only that recipient's receipt. Filtering does not mark it read. Bulk operations affect selected rows. Read status and business completion are separate.
- The current dashboard summary and open inbox have a two-minute freshness window. Visible timers check for stale reads at 30-second intervals. A refresh can arrive later due to connectivity, in-flight work or a failed request. Cached data remains visible. An unrelated open route has no guarantee of a live badge update. There is no push subscription. Polling pauses while hidden. A write invalidates the writer's affected entries and does not directly edit another device's memory.

## Event map

| Event | Audience | Action and end state | Source |
| --- | --- | --- | --- |
| Admin proposal or decision | Originating Admin and active Owners | Review via Approvals. Approval, rejection or conflict follows the supervised operation. Private payload stays outside notice text. | admin_supervision.py, admin_requests.py |
| Trainer email request or approved correction | Affected Trainer only | Review the exact address, explicitly send and verify. Completed or superseded notices are history only. | email_changes.py, ../email_notices.py |
| Trainer created | Operations and new Trainer, separate copies | View record. An invitation is separate. | trainer_creation.py |
| Trainer details or permission edit | Operations and affected Trainer | View the permitted profile. | trainer_details.py, trainer_approvals.py |
| Trainer rates | Owners and affected Trainer | Review permitted rate details. | trainer_rates.py |
| Availability change or proposal | Operations and submitting Trainer | Direct update or a reviewed request. Trainer may cancel a pending request. | trainer_availability.py |
| Trainer deactivation, replacement or return | Operations for status, replacement Trainers for reassigned work | Review affected assignments. Reactivation is a separate status change. | trainer_deactivation_save.py, trainer_reactivation.py |
| Client created or assigned | Operations and affected Trainers | Review client and current assignments. | client_creation.py, client_assignment_save.py |
| Client contact or personal detail edit | Operations and assigned Trainer | View permitted profile fields. | client_details.py |
| Client deactivated | Operations and assigned active Trainer | Separate retention and assignment notices. | client_deactivation.py |
| Client reactivated | Assigned active Trainer | Review restored client. No separate Owner copy at this writer. | client_reactivation_save.py |
| Purchase renewal or reactivation | Operations and purchase Trainer | Review purchase and eligibility. | client_renewal_save.py, package_reactivation_save.py |
| Package deactivation or upcoming session deletion | Operations and affected staff | Eligible deletion has a bounded Undo. Closed actions remain historical. | package_action_save.py, package_action_undo.py |
| Low remaining credit | Operations and relevant Trainer | View renewals, dismiss when permitted, or renew. Reminder history remains. | session_acknowledgements.py, client_creation.py, renewal_dismissal.py |
| Weekly schedule | Operations and assigned Trainer | Review a proposal or see the committed change. | client_weekly_schedule_save.py |
| Booking, change or postponement | Operations and affected staff | View session, review or cancel a pending request, or use eligible Undo. | session_booking_save.py, session_changes.py, session_postponement.py |
| Decision or cancellation | Operations and concerned staff | Read final decision. No repeat resolution of a closed request. | request_resolution.py, request_cancellation.py |
| Session edits and handoffs | Operations, actor and affected Trainers as scoped by writer | View affected session and use eligible Undo. A reversal cannot recall external delivery. | session_mutation_journal.py, session_reports.py |
| Session video change | Operations, actor and relevant Trainer | View session. No media bytes or private playback links in the notice. | session_media.py |
| Session undo | Original recipients and reversing actor | Read the reversal. | session_undo_save.py |
| Remuneration approval | Owners and relevant Trainer | Review authorized cycle. Admin access excluded. | remuneration.py |
| Package setup, exercise library and content edits | Active operations users with writer-specific actor copies | View the related record when permitted. | packages.py, exercise_library.py, content.py |

## Gaps and decisions

The previous reservation path lacked a Trainer receipt. The fix uses the server-generated change UUID as the immutable message ID, so retries cannot create duplicate prompts. Opening the notification rechecks the signed-in user's pending address, including when a cached profile status was empty. A mismatched ID cannot show the new address or send from an older message. Existing pending reservations without a receipt are recovered at the next successful Trainer sign-in. The ordinary Owner self-service flow remains in the Owner email editor.

Client notes are audited separately. Owner self-service, authentication and outbound report delivery have their own verification or receipt flows. They do not automatically become shared inbox entries. The asymmetry in client reactivation notices and the absence of a live cross-page badge guarantee are review findings. Only the affected Trainer receives the new message. Device push and background polling remain disabled.
