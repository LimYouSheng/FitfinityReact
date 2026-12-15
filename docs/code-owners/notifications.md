# In-app notification audit

Reviewed on 14 December 2026 against `f3b2bb19` and reconciled with `e1266746`. See the [complete operation inventory and proposed event list](notification-review.md) for evidence and pending decisions. Each source name below is relative to [backend/app/api](../../backend/app/api/) unless indicated.

See [channels by recipient](notification-roles.md#channels-by-recipient) for the Client, Admin, Trainer and Owner email paths, current Messages and proposed device alerts.

## Delivery and privacy

- The actor's immediate banner confirms the outcome of an action. A persistent message requires a Message and a recipient receipt. Provider email uses a separate dispatch or Cognito call. Reading a message cannot trigger provider delivery.
- In the table, operations means active Owners plus the shared Admin visibility rules. Admins can see ordinary nonfinancial Owner notices even when added later. They cannot inherit remuneration, Trainer rates or another Admin's approval activity. A private Trainer receipt has no Owner copy. The API checks recipient scope before returning message details or accepting a read-state command.
- The unread badge uses the latest account-scoped summary or inbox count. Opening an unread message marks only that recipient's receipt. Filtering does not mark it read. Bulk operations affect selected rows. Read status and business completion are separate.
- The current dashboard summary and open inbox have a two-minute freshness window. Visible timers check for stale reads at 30-second intervals. A refresh can arrive later due to connectivity, in-flight work or a failed request. Cached data remains visible. An unrelated open route has no guarantee of a live badge update. There is no push subscription. Polling pauses while hidden. A write invalidates the writer's affected entries and does not directly edit another device's memory.

## Event map

| Event | Audience | Action and end state | Source |
| --- | --- | --- | --- |
| Admin proposal or decision | Originating Admin and active Owners | Review via Approvals. Approval, rejection or conflict follows the supervised operation. Private payload stays outside notice text. | admin_supervision.py, admin_requests.py |
| Trainer email reservation or approved correction | Affected Trainer only | Read the private request, replacement or completion notice. Verification lives on the profile. | email_changes.py, ../email_notices.py |
| Trainer created | Operations and new Trainer, separate copies | View record. An invitation is separate. | trainer_creation.py |
| Trainer details or permission edit | Operations and affected Trainer | View the permitted profile. | trainer_details.py, trainer_approvals.py |
| Trainer rates | Owners and affected Trainer | Review permitted rate details. | trainer_rates.py |
| Availability change or proposal | Operations and submitting Trainer | Direct update or a reviewed request. Trainer may cancel a pending request. | trainer_availability.py |
| Trainer deactivation, replacement or return | Operations for status, replacement Trainers for reassigned work | Review affected assignments. Reactivation is a separate status change. | trainer_deactivation_save.py, trainer_reactivation.py |
| Client created or assigned | Operations and affected Trainers | Review client and current assignments. | client_creation.py, client_assignment_save.py |
| Client contact, personal detail or coaching note edit | Operations and assigned Trainer | Coaching notes use a generic notice without the note text. | client_details.py, client_notes.py |
| Client deactivated | Operations and assigned active Trainer | Separate retention and assignment notices. | client_deactivation.py |
| Client reactivated | Assigned active Trainer and an Undo entry for the Owner in the tested restoration | Review restored client. | client_reactivation_save.py, session_mutation_journal.py |
| Purchase renewal or reactivation | Operations and the client's Trainer for operations purchases, purchase Trainer for self-service or restoration | Review purchase and eligibility. | client_renewal_save.py, package_reactivation_save.py, package_notice.py |
| Package deactivation or upcoming session deletion | Operations and affected staff | Eligible deletion has a bounded Undo. Closed actions remain historical. | package_action_save.py, package_action_undo.py, package_notice.py |
| Low remaining credit | Operations and relevant Trainer | View renewals, dismiss when permitted, or renew. Reminder history remains. | session_acknowledgements.py, client_creation.py, renewal_dismissal.py |
| Weekly schedule | Operations and assigned Trainer | Review a proposal or see the committed change. | client_weekly_schedule_save.py |
| Booking, change or postponement | Operations and affected staff | Direct Owner replacement omits the outgoing Trainer. Replacements see approved changes only. | session_booking_save.py, session_changes.py, session_postponement.py |
| Decision or cancellation | Operations and concerned staff | Read final decision. No repeat resolution of a closed request. | request_resolution.py, request_cancellation.py |
| Session edits and handoffs | Operations, actor and affected Trainers as scoped by writer | View affected session and use eligible Undo. A reversal cannot recall external delivery. | session_mutation_journal.py, session_reports.py |
| Session video change | Operations, actor and relevant Trainer | View session. No media bytes or private playback links in the notice. | session_media.py |
| Session undo | Original recipients and reversing actor | Read the reversal. | session_undo_save.py |
| Remuneration approval | Owners and relevant Trainer | Review authorized cycle. Admin access excluded. | remuneration.py |
| Package setup, exercise library and content edits | Active operations users with writer-specific actor copies | View the related record when permitted. | packages.py, exercise_library.py, content.py |

## Gaps and decisions

Each server-generated reservation ID also identifies its private message. A retry cannot duplicate the notice. Missing receipts for older pending requests are restored at successful Trainer sign-in. Reading a notice never retrieves the pending address, sends a code or changes login. Superseded and completed states retire the unread reminder. Owner self-service stays in Owner Profile.

Owner self-service, authentication and outgoing delivery receipts have separate paths. Report queueing does not confirm delivery. Completion email and a conditional renewal reminder are distinct from a routine staff completion message. Device push and background polling remain disabled.
