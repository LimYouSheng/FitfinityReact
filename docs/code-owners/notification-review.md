# Notification coverage and decisions

Reviewed on 14 December 2026 against `f3b2bb19` from PR #228 and reconciled with `e1266746` and the local permission changes. The 15 December 2026 batch approval adds one POST path and a private GET receipt. The change to client activity across packages adds no new notification writer. No push category has been approved. The [audience guide](notifications.md) describes the current app.

## Scope and evidence

The [API contract](../../backend/contracts/openapi.json) has 81 POST and 128 GET operations. Every POST is listed once below. The count includes previews, auth, transfer preparation and read receipts. A route may have more than one outcome. GETs cover reads, reviews, recovery, downloads, authentication and health. Opening a page, checking a receipt or replaying a command should never create another business alert. A recovered private verification notice concerns the existing request.

I traced message writers, the [Admin supervision path](../../backend/app/api/admin_supervision.py), [Undo journal](../../backend/app/api/session_mutation_journal.py), [inbox scope](../../backend/app/api/messages.py), [email events](../../backend/app/email_events.py), [dispatcher](../../backend/app/email_delivery.py), [staff invitation state](../../backend/app/api/staff_provisioning.py) and [service worker](../../public/sw.js). The inventory describes successful applied changes unless a row says otherwise. A supervised Admin action can create a review request before its domain write. Rejection, cancellation and conflict do not authorize the proposed changes.

The existing [message API tests](../../backend/tests/test_message_api.py) and three temporary local PostgreSQL probes passed 26 checks in total. The probes compared recipients before and after an Owner's direct booking transfer, client restoration and coaching note edit. They document existing behavior, including a missing recipient. This was source review plus targeted execution. No live accounts, mail providers or device pushes were exercised.

## Findings before enabling delivery

1. **Booking transfer loses a recipient.** The Owner transfer test produced a session update for the Owner and incoming Trainer only. [Direct booking](../../backend/app/api/session_booking_save.py) uses the resulting Trainer. [Client reassignment](../../backend/app/api/client_assignment_save.py) explicitly includes the previous Trainer. [Request resolution](../../backend/app/api/request_resolution.py) includes the incoming Trainer only on approval. Send an outgoing Trainer a separate, minimal removal notice. Do not copy a title with the client name or link to a record they can no longer open.
2. **Package responsibility can differ from client assignment.** Operations purchases target the client's Trainer. Trainer purchases target the purchase Trainer. Package restoration targets the purchase Trainer. A two-credit reminder after use targets the client's Trainer. Decide who follows up when the two differ, and notify whoever gains scheduled work.
3. **Delivery results need a private destination.** A report receipt confirms queueing. A provider accepting email does not prove receipt. The dispatcher tracks terminal failure and unknown outcomes. Staff invitations have a separate status path. Surface final failures and uncertainty privately to the initiator. Do not resend uncertain deliveries automatically or alert on every intermediate retry. A device share cannot confirm WhatsApp delivery.
4. **Access changes have different coverage.** Trainer permissions produce a message. Direct Admin access changes lack a dedicated one. Revoke delivery on deactivation. An access-change alert should never act as authorization.
5. **Completion semantics need a decision.** Individual sign-offs have no separate notice. Acknowledgement can queue the same client completion template for signature, late no-show and later correction, using the command key. Corrections preserve the debit count. Review the wording and whether a correction merits a new email before treating each acknowledgement as a new completion.
6. **Other writers can fill a gap.** Restoring a client produced a client-status receipt for the Trainer and a session-update receipt for the Owner via the Undo journal. A coaching note edit produced two generic saved-edit receipts. Neither body contained the synthetic private note. Do not derive push text from those generic kinds.
7. **Visibility and delivery are different.** An Admin may see older ordinary Owner notices. A newly added Admin must never receive historical pushes. No push subscription, push handler or notification click handler exists today. The badge can lag on unrelated screens.
8. **Permissions wording and filtering are inconsistent.** The [Trainer permissions writer](../../backend/app/api/trainer_approvals.py) still says “Autonomy and approvals saved” and the [local confirmation](../../src/features/trainers/TrainerProfileRoute.jsx) now says “Permissions saved.” Align the stored message with the current screen when updating the writer. Trainer details, permission changes, client details and some package operations all use `saved_edit`. They appear under Updates in both the [server category filter](../../backend/app/api/portal_inbox.py) and [local filter](../../src/features/messages/messageFilters.js). A push rule for that label would incorrectly include unrelated edits. Use the original domain operation and committed outcome.
9. **Transport needs a separate check.** The [API runs inside a VPC](../../backend/infrastructure/hosting_design.py). Outbound access to the required browser push service hosts is unverified. [Email dispatch](../deployment/email.md) drains pending work on a schedule, which would violate the no-backlog requirement for push. No infrastructure is changed by this audit.

## What the person using the app sees

The [banner](../../src/components/NotificationProvider.jsx) displays one result at a time. Success, warning and information normally disappear after six seconds. Hover and focus pause dismissal. An error has no timer. A newer result can replace any of them. A banner cannot substitute for a notice someone needs after they leave the page.

| Surface | Feedback in the current code | Assessment |
| --- | --- | --- |
| [Sessions](../../src/features/sessions/SessionDetailsRoute.jsx) | Banners for edits, plans, videos, outcomes, summaries, signatures, acknowledgement, changes and postponements | Keep immediate confirmations local. Differentiate submitted requests and applied work. |
| [Client](../../src/features/clients/ClientProfileRoute.jsx) and [Trainer](../../src/features/trainers/TrainerProfileRoute.jsx) | Save and change banners, including warning states for removal | Keep receipt recovery separate from a fresh write. Alert other staff when responsibilities change. |
| [Messages, catalogue, requests and creation](../../src/App.jsx) | Decision, cancellation, renewal dismissal, Undo, creation and library feedback. Read state changes the row. | Quiet read changes are appropriate. Do not send a push for reading a push. |
| [Owner](../../src/features/owner/OwnerProfilePage.jsx) and [Admin management](../../src/features/staff/AdminManagementPage.jsx) | Updated fields or closed editor on success, local failures | Affected Admin access merits separate review. A self-edit needs no shared notice. |
| [Forms](../../src/features/clients/ClientAssessmentWorkspace.jsx) and [PDF exchange](../../src/features/clients/AssessmentPdfExchange.jsx) | Save feedback, import review and reload, download or local error | No general staff push. A refreshed list alone gives little confirmation of which forms were imported. |
| [Report email](../../src/features/clients/ReportEmailButton.jsx) and [session files](../../src/features/sessions/SessionSummaryExport.jsx) | Queue confirmation, specific file or share errors, quiet picker cancellation | Keep queueing, device handoff and receipt distinct. Add private delivery exceptions for email only. |
| [Account email](../../src/features/account/ProfileEmailEditor.jsx), passwords and MFA | Private editor or authentication feedback | Never put codes, addresses or secrets into a shared notice. |
| [Admin invitation](../../src/features/staff/CreateAdminDialog.jsx) and Trainer invitation | Local invitation outcome. A Trainer creation warning can be replaced by a later refresh warning. | Preserve uncertain invitation state until resolved. |
| [Remuneration](../../src/features/remuneration/ApiRemunerationRoute.jsx) | Approval confirmation | Keep amounts and rates private. |

**Refresh feedback gap.** In [App](../../src/App.jsx), the local reload helper catches a rejected refresh and resolves with null. The surrounding catches for decision, cancellation and renewal removal cannot show their tailored warnings. Owner profile also receives this helper. The [provider](../../src/components/PortalDataProvider.jsx) can still surface the read error. Make the confirmed write and failed refresh distinguishable so staff do not repeat a successful action.

## Candidate events for review

See the [role matrix and live-only delivery rules](notification-roles.md) before choosing flags.

| # | Trigger | Possible device recipient | Limit |
| --- | --- | --- | --- |
| 1 | Approval required for a Trainer or supervised Admin request | Eligible reviewer | No advance alert to proposed replacements |
| 2 | Approved, rejected, cancelled or closed by conflict | Requester or reviewer who needs the change | Retire pending alerts |
| 3 | Client assigned, transferred, removed or restored | Affected Trainers | No client details after access loss |
| 4 | Booking, weekly schedule, change of time or Trainer, postponement, package impact, deletion or Undo | Trainers whose work changes | One alert for the change, even for many bookings |
| 5 | Two credits remaining | Responsible Trainer and eligible operations staff | Once per eligible purchase. Suppress when renewed or dismissed |
| 6 | Access or permissions changed | Affected active user | Disabled account devices must be detached |
| 7 | Sending failed or outcome unknown | Initiating staff member | Distinguish failure from uncertainty |
| 8 | Session completed | Designated operational recipient, if needed | No alert per signature |
| 9 | New package or renewal | Responsible Trainer | Combine with any new schedule alert |
| 10 | Remuneration approved | Relevant Trainer only | No amounts or Admin copies |
| 11 | Rate changed | Relevant Trainer only | No rates or Admin copies |

Routine confirmations can stay in the app. Keep verification, assessment data, private notes and file contents off devices' lock screens. A future push would need per-device opt-in, current recipient checks at dispatch and on open, revocation on logout or account switch, and deduplication per business change, recipient and subscription. Use generic wording such as “Your schedule changed”. Require the current login and MFA before opening details. Delivery alone must never mark a message read, approve a change or mutate a record.

## Operation inventory

Operations means eligible Owners and ordinary Admin visibility. Private and financial exceptions apply. Email entries describe conditional routes with configuration, recipient and authorization requirements. “None” means no direct outbound email found on that path. The final recommendation column contains proposals only.

| POST route | Event | Current staff inbox | Current email | Recommendation for review | Source |
| --- | --- | --- | --- | --- | --- |
| `/api/admin-profile/email-change` | Start Admin email change | Private profile flow | Private verification flow | Review security alert to prior contact separately | [email_changes](../../backend/app/api/email_changes.py) |
| `/api/admin-requests/{identity}/decision` | Admin decision | Originating Admin and Owners | None | Decision to requester | [admin_requests](../../backend/app/api/admin_requests.py), [admin_supervision](../../backend/app/api/admin_supervision.py) |
| `/api/assessments/{assessment_id}/revisions` | Assessment creation or revision | No dedicated notice | None | Keep draft and answers private | [assessments](../../backend/app/api/assessments.py) |
| `/api/client-onboarding/matches` | Match trainers | Preview only | None | No push | [client_matching](../../backend/app/api/client_matching.py) |
| `/api/clients` | Create client | Operations and assigned Trainer, conditional renewal | Client welcome | Notify assigned Trainer of new work | [client_creation](../../backend/app/api/client_creation.py) |
| `/api/clients/{client_id}/deactivation` | Deactivate client | Operations and assigned Trainer | None | Assignment removed, no detail link after lost access | [client_deactivation](../../backend/app/api/client_deactivation.py) |
| `/api/clients/{client_id}/notes` | Edit coaching notes | Operations and assigned Trainer get generic notice | None | No push and never include note text | [client_notes](../../backend/app/api/client_notes.py), [client_details](../../backend/app/api/client_details.py) |
| `/api/clients/{client_id}/packages` | Add client package | Operations and client Trainer for staff purchase or purchase Trainer for self-service | Client package notice | Check assignment if different from purchasing Trainer | [client_renewal_save](../../backend/app/api/client_renewal_save.py) |
| `/api/clients/{client_id}/packages/{purchase_id}/reactivation` | Reactivate package | Operations and relevant Trainer | None | Only changed work | [package_reactivation_save](../../backend/app/api/package_reactivation_save.py), [package_notice](../../backend/app/api/package_notice.py) |
| `/api/clients/{client_id}/packages/{purchase_id}/reactivation-review` | Check package reactivation | Preview only | None | No push | [package_reactivation_save](../../backend/app/api/package_reactivation_save.py) |
| `/api/clients/{client_id}/personal-details` | Edit client details | Operations and assigned Trainer | None | No push | [client_details](../../backend/app/api/client_details.py) |
| `/api/clients/{client_id}/purchases/{purchase_id}/actions` | Deactivate package or delete upcoming sessions | Operations and affected staff, plus closed requests | None | Consolidate schedule impact per recipient | [package_action_save](../../backend/app/api/package_action_save.py), [package_notice](../../backend/app/api/package_notice.py) |
| `/api/clients/{client_id}/reactivation` | Reactivate client | Assigned Trainer plus Owner via Undo journal | None | Consolidate restored work | [client_reactivation_save](../../backend/app/api/client_reactivation_save.py), [session_mutation_journal](../../backend/app/api/session_mutation_journal.py) |
| `/api/clients/{client_id}/reactivation-review` | Review reactivation | Preview only | None | No push | [client_reactivation](../../backend/app/api/client_reactivation.py) |
| `/api/clients/{client_id}/renewal-matches` | Find renewal matches | Preview only | None | No push | [client_renewal](../../backend/app/api/client_renewal.py) |
| `/api/clients/{client_id}/report-actions` | Record progress export or handoff | Operations and current client Trainer | None | No push or delivery claim | [session_reports](../../backend/app/api/session_reports.py) |
| `/api/clients/{client_id}/trainer-assignment` | Reassign client | Operations and affected Trainers | None | Notify old and new Trainer safely | [client_assignment_save](../../backend/app/api/client_assignment_save.py) |
| `/api/clients/{client_id}/weekly-schedule` | Change weekly schedule | Operations and assigned Trainer | None | Reviewers if pending, affected staff once applied | [client_weekly_schedule_save](../../backend/app/api/client_weekly_schedule_save.py) |
| `/api/clients/{client_id}/weekly-schedule-review` | Review weekly change | Preview only | None | No push | [client_weekly_schedule](../../backend/app/api/client_weekly_schedule.py) |
| `/api/content` | Edit content | Operations | None | No push | [content](../../backend/app/api/content.py) |
| `/api/exercise-library/save-intents` | Reserve or upload library media | Preparation only | None | No push | [exercise_library](../../backend/app/api/exercise_library.py) |
| `/api/exercise-library/save-intents/{key}/commit` | Commit library edit | Operations | None | No push | [exercise_library](../../backend/app/api/exercise_library.py) |
| `/api/exercise-library/save-intents/{key}/upload` | Reserve or upload library media | Preparation only | None | No push | [exercise_library](../../backend/app/api/exercise_library.py) |
| `/api/messages/{message_id}/dismiss-renewal` | Dismiss renewal | Change existing reminder | None | Retire pending alerts | [renewal_dismissal](../../backend/app/api/renewal_dismissal.py) |
| `/api/messages/{message_id}/read-state` | Mark read or unread | Personal receipt only | None | Never notify on read or unread | [messages](../../backend/app/api/messages.py) |
| `/api/owner-profile` | Edit Owner profile | No dedicated notice | None | No push | [owner_profile](../../backend/app/api/owner_profile.py) |
| `/api/owner-profile/email-change` | Start Owner email change | Private profile flow | Private verification flow | Review security alert to prior contact separately | [email_changes](../../backend/app/api/email_changes.py) |
| `/api/package-actions/{identity}/undo` | Undo package action | Operations and affected staff | None | Consolidate restored schedule | [package_action_undo](../../backend/app/api/package_action_undo.py), [package_notice](../../backend/app/api/package_notice.py) |
| `/api/packages` | Create or edit catalogue package | Active operations staff | None | No push | [packages](../../backend/app/api/packages.py) |
| `/api/people/{person_id}/assessment-pdfs/export` | Export or import assessment PDFs | No dedicated notice | None | No health content in notices | [assessment_pdf_exchange](../../backend/app/api/assessment_pdf_exchange.py) |
| `/api/people/{person_id}/assessment-pdfs/import` | Export or import assessment PDFs | No dedicated notice | None | No health content in notices | [assessment_pdf_exchange](../../backend/app/api/assessment_pdf_exchange.py) |
| `/api/people/{person_id}/assessment-pdfs/review` | Review assessment import | Preview only | None | No push | [assessment_pdf_exchange](../../backend/app/api/assessment_pdf_exchange.py) |
| `/api/people/{person_id}/assessments` | Assessment creation or revision | No dedicated notice | None | Keep draft and answers private | [assessments](../../backend/app/api/assessments.py) |
| `/api/remuneration/{cycle_key}/approval` | Approve all outstanding ready trainers together | Owner and each relevant Trainer for their own record | None | Same audience as individual approval | [remuneration](../../backend/app/api/remuneration.py) |
| `/api/remuneration/{cycle_key}/{trainer_id}/approval` | Approve pay | Owner and relevant Trainer only | None | Optional private alert without amount | [remuneration](../../backend/app/api/remuneration.py) |
| `/api/report-email` | Queue report email | No delivery result message | Explicit email queue | Flag final failure or unknown to sender | [report_email](../../backend/app/api/report_email.py), [email_delivery](../../backend/app/email_delivery.py) |
| `/api/report-email/review` | Review report email | Preview only | None | No push | [report_email](../../backend/app/api/report_email.py) |
| `/api/report-sharing` | Authorize PDF sharing | No delivery claim, approval when required | None | No push except separate approval workflow | [report_sharing](../../backend/app/api/report_sharing.py) |
| `/api/report-sharing/review` | Review sharing | Preview only | None | No push | [report_sharing](../../backend/app/api/report_sharing.py) |
| `/api/requests/{request_id}/cancel` | Cancel request | Operations and cancelling Trainer | None | Withdraw stale request alert | [request_cancellation](../../backend/app/api/request_cancellation.py) |
| `/api/requests/{request_id}/resolve` | Decide Trainer request | Operations and affected staff | None | Decision to requester, replacement only if applied | [request_resolution](../../backend/app/api/request_resolution.py) |
| `/api/session-changes/{identity}/undo` | Undo eligible change | Previous recipients and reversing actor within scope | None | Only if schedule changed | [session_undo_save](../../backend/app/api/session_undo_save.py) |
| `/api/session-media/intents` | Reserve or upload video | Preparation only | None | No push | [session_media](../../backend/app/api/session_media.py) |
| `/api/session-media/intents/{key}/commit` | Commit or remove video | Operations, actor and relevant Trainer | None | No push or playback link | [session_media](../../backend/app/api/session_media.py) |
| `/api/session-media/intents/{key}/upload` | Reserve or upload video | Preparation only | None | No push | [session_media](../../backend/app/api/session_media.py) |
| `/api/sessions/{session_id}/acknowledgement` | Complete or acknowledge session | Conditional renewal at two credits, no routine completion message from writer | Client completion | One active low-credit reminder per purchase | [session_acknowledgements](../../backend/app/api/session_acknowledgements.py) |
| `/api/sessions/{session_id}/booking` | Edit date, time or assigned Trainer | Operations, actor and resulting Trainer | None | Gap for outgoing Trainer when replaced | [session_booking_save](../../backend/app/api/session_booking_save.py) |
| `/api/sessions/{session_id}/copy-plan` | Copy plan, save outcome, plan or summary | Undo journal notice on eligible changes | None | No push, never include private notes | [session_mutation_journal](../../backend/app/api/session_mutation_journal.py) |
| `/api/sessions/{session_id}/handoff` | Record explicit legacy handoff | Owners and actor, ordinary Admin visibility | None | No push or delivery claim | [session_handoffs](../../backend/app/api/session_handoffs.py) |
| `/api/sessions/{session_id}/outcome` | Copy plan, save outcome, plan or summary | Undo journal notice on eligible changes | None | No push, never include private notes | [session_mutation_journal](../../backend/app/api/session_mutation_journal.py) |
| `/api/sessions/{session_id}/plan` | Copy plan, save outcome, plan or summary | Undo journal notice on eligible changes | None | No push, never include private notes | [session_mutation_journal](../../backend/app/api/session_mutation_journal.py) |
| `/api/sessions/{session_id}/postponement` | Postpone session | Operations and relevant staff | None | Reviewers if pending, affected staff once applied | [session_postponement](../../backend/app/api/session_postponement.py) |
| `/api/sessions/{session_id}/sign-offs` | Save individual signature | No dedicated notice | None | No push per signature | [session_signoffs](../../backend/app/api/session_signoffs.py) |
| `/api/sessions/{session_id}/summary` | Copy plan, save outcome, plan or summary | Undo journal notice on eligible changes | None | No push, never include private notes | [session_mutation_journal](../../backend/app/api/session_mutation_journal.py) |
| `/api/sessions/{session_id}/time-change` | Change time or Trainer | Operations and relevant staff | None | Reviewers if pending, replacement only on application | [session_changes](../../backend/app/api/session_changes.py) |
| `/api/sessions/{session_id}/trainer-change` | Change time or Trainer | Operations and relevant staff | None | Reviewers if pending, replacement only on application | [session_changes](../../backend/app/api/session_changes.py) |
| `/api/staff/admins` | Create Admin | No dedicated notice | Staff invitation | Invitation status stays private | [staff](../../backend/app/api/staff.py), [staff_provisioning](../../backend/app/api/staff_provisioning.py) |
| `/api/staff/admins/{identity}` | Edit Admin status, access or profile | No dedicated notice | None | Review affected Admin access notice, unlink disabled devices | [admin_management](../../backend/app/api/admin_management.py) |
| `/api/staff/trainers` | Create Trainer | Operations and new Trainer separately | Staff invitation | No push on creation | [trainer_creation](../../backend/app/api/trainer_creation.py) |
| `/api/trainers/{trainer_id}/approvals` | Change Trainer permissions | Operations and affected Trainer | None | Refresh access and consider private notice | [trainer_approvals](../../backend/app/api/trainer_approvals.py) |
| `/api/trainers/{trainer_id}/availability` | Change availability | Operations and submitting actor per writer | None | Reviewers if pending, Trainer self-service only | [trainer_availability](../../backend/app/api/trainer_availability.py) |
| `/api/trainers/{trainer_id}/deactivation` | Deactivate Trainer and reassign work | Operations and replacement Trainers | Termination queue | One alert per replacement, unlink former account | [trainer_deactivation_save](../../backend/app/api/trainer_deactivation_save.py) |
| `/api/trainers/{trainer_id}/deactivation-review` | Review Trainer deactivation | Preview only | None | No push | [trainer_deactivation_save](../../backend/app/api/trainer_deactivation_save.py) |
| `/api/trainers/{trainer_id}/email-change` | Start Trainer email change | Private affected Trainer notice | Verification flow | No address or code in push | [email_changes](../../backend/app/api/email_changes.py), [email_notices](../../backend/app/email_notices.py) |
| `/api/trainers/{trainer_id}/personal-details` | Edit Trainer details | Operations and affected Trainer | None | No push | [trainer_details](../../backend/app/api/trainer_details.py) |
| `/api/trainers/{trainer_id}/rates` | Change Trainer rates | Owners and affected Trainer only | None | No pay data on lock screen | [trainer_rates](../../backend/app/api/trainer_rates.py) |
| `/api/trainers/{trainer_id}/reactivation` | Reactivate Trainer | Operations | None | Require fresh device association after sign-in | [trainer_reactivation](../../backend/app/api/trainer_reactivation.py) |
| `/auth/challenge` | Sign-in, MFA or credential action | No shared notice | Authentication provider as applicable | Keep authentication feedback private | [routes](../../backend/app/auth/routes.py) |
| `/auth/change-password` | Sign-in, MFA or credential action | No shared notice | Authentication provider as applicable | Keep authentication feedback private | [routes](../../backend/app/auth/routes.py) |
| `/auth/daily-mfa/confirm` | Sign-in, MFA or credential action | No shared notice | Authentication provider as applicable | Keep authentication feedback private | [routes](../../backend/app/auth/routes.py) |
| `/auth/daily-mfa/enroll` | Sign-in, MFA or credential action | No shared notice | Authentication provider as applicable | Keep authentication feedback private | [routes](../../backend/app/auth/routes.py) |
| `/auth/daily-mfa/verify` | Sign-in, MFA or credential action | No shared notice | Authentication provider as applicable | Keep authentication feedback private | [routes](../../backend/app/auth/routes.py) |
| `/auth/email-change/{change_id}/cancel` | Cancel, reconcile or verify email | Personal state, updates Trainer notice when applicable | Verification flow | Never expose code or address | [email_changes](../../backend/app/api/email_changes.py), [trainer_email_verification](../../backend/app/api/trainer_email_verification.py) |
| `/auth/email-change/{change_id}/reconcile` | Cancel, reconcile or verify email | Personal state, updates Trainer notice when applicable | Verification flow | Never expose code or address | [email_changes](../../backend/app/api/email_changes.py), [trainer_email_verification](../../backend/app/api/trainer_email_verification.py) |
| `/auth/email-change/{change_id}/send` | Send email code | Private verification flow | Verification code | No push in place of verification | [email_changes](../../backend/app/api/email_changes.py), [trainer_email_verification](../../backend/app/api/trainer_email_verification.py) |
| `/auth/email-change/{change_id}/verify` | Cancel, reconcile or verify email | Personal state, updates Trainer notice when applicable | Verification flow | Never expose code or address | [email_changes](../../backend/app/api/email_changes.py), [trainer_email_verification](../../backend/app/api/trainer_email_verification.py) |
| `/auth/forgot-password` | Sign-in, MFA or credential action | No shared notice | Authentication provider as applicable | Keep authentication feedback private | [routes](../../backend/app/auth/routes.py) |
| `/auth/refresh` | Refresh session | No shared notice | None | No push | [routes](../../backend/app/auth/routes.py) |
| `/auth/reset-password` | Sign-in, MFA or credential action | No shared notice | Authentication provider as applicable | Keep authentication feedback private | [routes](../../backend/app/auth/routes.py) |
| `/auth/sign-in` | Sign-in, MFA or credential action | No shared notice | Authentication provider as applicable | Keep authentication feedback private | [routes](../../backend/app/auth/routes.py) |
| `/auth/sign-out` | Sign out | No shared notice | None | Detach device from account | [routes](../../backend/app/auth/routes.py) |
