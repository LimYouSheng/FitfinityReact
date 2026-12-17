# Notifications

*Documentation review · 17 December 2026, 17:40 SGT*

[Approved session wording](#approved-session-wording) · [Trainer and Admin approvals](#trainer-and-admin-approvals) · [Client and package management](#client-and-package-management) · [Renewal follow-ups](#renewal-follow-ups) · [Remuneration and rates](#remuneration-and-rates) · [Account, permissions and security](#account-permissions-and-security) · [Email templates](#approved-email-templates) · [Errors and connection banners](#errors-and-connection-banners) · [Staff and client channels](#channels-by-recipient) · [Messages](#current-messages-audience) · [Booking transfer](#direct-booking-transfer) · [Banners](#what-the-person-using-the-app-sees) · [POST inventory](#operation-inventory) · [Proposed device alerts](#proposed-device-alerts-for-review)

## Approved session wording

The [direct transfer flow](#direct-booking-transfer) keeps the previous Trainer’s receipt private. Device push remains proposed.

| Action | Banner |
| --- | --- |
| Booking edit | Session updated. |
| Time change request | Session change submitted for approval. |
| Postponement request | Postponement submitted for approval. |
| Postponement applied | Session postponed. |
| Plan save | Exercise plan saved. |
| Personal notes | Personal notes saved. |
| Client summary | Client summary saved. |
| Client signature | Client signature saved. |
| Trainer completes session | Session completed. |
| No-show | No-show recorded. |

Use DD/MM/YYYY and 24-hour times. Show the date and time on their own line above the sentence or transfer details. Braces denote values from the committed transfer.

| Reader | Message title | Slot | Message body |
| --- | --- | --- | --- |
| Incoming Trainer | Session assigned · {client} | New | {actor} assigned this session to you. |
| Outgoing Trainer | Session reassigned | Previous | This session is no longer assigned to you. |
| Owner or authorized Admin | Session reassigned · {client} | New | {previous Trainer} → {incoming Trainer} |

For a previously undated session, keep the private undated notice. Keep the outgoing Trainer’s receipt separate from the full update. The incoming Trainer and operations need distinct wording for their respective views. Keep the actor’s View message shortcut and applicable Undo on the authorized update.

| Future push recipient | Title | Body |
| --- | --- | --- |
| Incoming Trainer | New session assigned | Open Fitfinity to view your updated schedule. |
| Outgoing Trainer | Session reassigned | A session has been removed from your schedule. |

## Trainer and Admin approvals

Reject opens the existing confirmation. Confirming rejects the request immediately without a reason field or an additional step.

| Event | Banner |
| --- | --- |
| Trainer submits | Request submitted for approval. |
| Admin submits | Request submitted for Owner approval. |
| Reviewer approves | Request approved. |
| Reviewer rejects | Request rejected. |
| Requester cancels | Request cancelled. |
| Review is stale | This record has changed. Review the latest details. |

Use the specific change and its subject in Messages. Keep the existing comparison for the authorized reviewer, with Reject and Approve. Only Owners review supervised Admin requests. Eligible Owners and Admins review Trainer requests. Keep supervised Admin decisions private to the requesting Admin and Owners.

| Reader and event | Example title | Body lines |
| --- | --- | --- |
| Reviewer receives a Trainer request | Session time change · Amanda Lim | Requested by Marcus Tan<br>05/10/2026 · 10:00–11:00<br>→ 05/10/2026 · 14:00–15:00 |
| Owner receives an Admin request | Client details change · Amanda Lim | Requested by Jamie Tan<br>Show the existing field comparison. |
| Requester receives approval | Session time change approved · Amanda Lim | Approved by Chau<br>05/10/2026 · 14:00–15:00 |
| Requester receives rejection | Session time change rejected · Amanda Lim | Rejected by Chau<br>The original booking remains unchanged. |
| Reviewer receives cancellation | Session time change cancelled · Amanda Lim | Cancelled by Marcus Tan |

Apply the same structure to availability, Trainer changes, postponements, fixed weekly schedules and supervised Admin edits. Describe the actual record that stays unchanged. Show the final approved details only after a successful decision. Keep the existing request reference available to open the correct review.

| Future push recipient | Title | Body |
| --- | --- | --- |
| Eligible reviewer | Approval required | A new request is awaiting your review. |
| Requester | Request approved | Your request has been approved. |
| Requester | Request rejected | Your request has been rejected. |
| Requester after a conflict closes the request | Request could not be applied | Open Fitfinity to review the latest details. |

Cancellation has no device push. Device push remains proposed.

## Client and package management

Combine a new client, the initial package and generated bookings into one notification per eligible recipient. A twelve-session package should never generate twelve separate alerts. The [current audience](#current-messages-audience) describes the existing implementation.

| Action | Banner |
| --- | --- |
| Create client | Client created. |
| Edit details | Client details saved. |
| Edit notes | Notes saved. |
| Edit weekly schedule | Weekly schedule updated. |
| Reassign Trainer | Package trainer reassigned. |
| Deactivate client | Client deactivated. |
| Reactivate client | Client reactivated. |
| Add package | Package added. |
| Deactivate package | Package deactivated. |
| Reactivate package | Package reactivated. |
| Delete upcoming sessions | Upcoming sessions deleted. |
| Undo deletion | Upcoming sessions restored. |

Use actual dates, package terms, staff names and affected counts in the authorized inbox. The following examples use synthetic records.

| Event or reader | Message title | Body lines |
| --- | --- | --- |
| Owner or Admin sees a new client with a package | New client · Amanda Lim | Trainer · Marcus Tan<br>12 sessions · 90 days<br>Created by Jamie Tan |
| Assigned Trainer | New client assigned · Amanda Lim | 12 sessions · 90 days<br>Assigned by Jamie Tan |
| Package added | Package added · Amanda Lim | 12 sessions · 90 days<br>05/10/2026 – 02/01/2027<br>Added by Jamie Tan |
| Owner or Admin sees a reassignment | Trainer reassigned · Amanda Lim | Marcus Tan → Evelyn Tan<br>8 upcoming sessions<br>Reassigned by Chau |
| Weekly schedule changed | Weekly schedule updated · Amanda Lim | Monday · 18:00–19:00<br>→ Wednesday · 19:00–20:00<br>Updated by Jamie Tan |
| Package deactivated | Package deactivated · Amanda Lim | 8 upcoming sessions deleted.<br>Credits and expiry remain unchanged.<br>Deactivated by Chau |
| Package reactivated | Package reactivated · Amanda Lim | Credits and expiry remain unchanged.<br>Deleted sessions were not restored.<br>Reactivated by Chau |

| Future push event | Title | Body |
| --- | --- | --- |
| New assignment | New client assigned | Open Fitfinity to view your new client. |
| Assignment removed | Client reassigned | A client has been removed from your assignments. |
| Package added | New package added | Open Fitfinity to view your updated schedule. |
| Schedule changed | Schedule updated | Your upcoming sessions have changed. |
| Client deactivated | Client deactivated | Your client assignments have changed. |
| Package deactivated | Package deactivated | Your upcoming sessions have changed. |

Ordinary profile edits, notes and health forms have no device push. Device push remains proposed.

### Package notification recipients

Route package notices and renewal follow-ups to the Trainer currently assigned to the specific package (`purchase.trainer_id`). Keep Owner and authorized Admin visibility. The original purchase attribution, client-level assignment and a temporary session replacement do not determine the package recipient.

- Route [packages added by operations](../../backend/app/api/client_renewal_save.py) and [renewal reminders](../../backend/app/api/session_acknowledgements.py) with [renewal dismissal](../../backend/app/api/renewal_dismissal.py) and the [demo](../../src/app/renewals.js).
- Check a client with two packages assigned to different Trainers. Verify each package notice reaches its own Trainer. For renewal, preserve the existing eligibility check when another usable package exists.
- After permanent reassignment, verify new reminders and dismissal follow the new package Trainer. A one-session cover changes only the affected session notifications.

## Renewal follow-ups

[The API](../../backend/app/api/session_acknowledgements.py) and [the demo](../../src/app/renewals.js) check the balance after a new debit. Create at most one follow-up per purchase. With the default threshold of two, use the smaller of two and the original session count minus one.

| Package | First qualifying balance | Example detail |
| --- | --- | --- |
| 12 sessions | 2 remaining | 10 / 12 sessions used |
| 3 sessions | 2 remaining | 1 / 3 sessions used |
| 2 sessions | 1 remaining | 1 / 2 sessions used |
| 1 session | 0 remaining | 1 / 1 sessions used |

Use **Renewal follow-up · {client}**. Show usage, remaining sessions and the expiry date, plus the package Trainer for management. A first chargeable no-show counts. Creation, restoration, a correction and replay never trigger a new debit reminder. Suppress follow-up while another unexpired active purchase has sessions available, including a future package. Retain the original message and each reader’s own history. Removing a follow-up leaves package and credit records untouched.

## Remuneration and rates

[Approval receipts](../../backend/app/api/remuneration.py) identify the approver, cycle and completed session count. Batch approval creates a consolidated management receipt.

Use the recorded approver or editor's name, including an authorized Admin. Keep amounts and rates out of banners, Messages and push. The authorized remuneration breakdown retains its amount visibility control. Approval does not confirm payment. These events send no automatic email.

| Action | Banner |
| --- | --- |
| Update rates | Trainer rates updated. |
| Approve one Trainer | Remuneration approved. |
| Approve All | Remuneration approved for {count} trainers. |
| Stale review | Remuneration has changed. Review the latest details. |
| Missing rates | Set trainer rates before approving. |

Use the committed cycle dates and completed session count. For Approve All, count only the Trainers and sessions in the approved batch. Use singular wording for a count of one.

| Reader and event | Message title | Body lines | Action |
| --- | --- | --- | --- |
| Affected Trainer, rates changed | Session rates updated | Updated by {editor}<br>View your profile to check your new rates. | — |
| Management, rates changed | Session rates updated · {trainer} | Updated by {editor} | — |
| Affected Trainer, either approval path | Remuneration approved | {start} – {end}<br>{sessions} completed sessions<br>Approved by {approver} | View Remuneration |
| Management, individual approval | Remuneration approved · {trainer} | {start} – {end}<br>{sessions} completed sessions<br>Approved by {approver} | — |
| Management, Approve All | Remuneration approved | {start} – {end}<br>{count} trainers · {sessions} completed sessions<br>Approved by {approver} | View Remuneration |

Owners see management notices. Admins need Manage Trainer Rates for rates and Manage Remuneration for approvals. Approve All creates one consolidated management message for the batch and one private message for each approved Trainer. Each Trainer sees only their own result. Preserve the original actor and prevent duplicate notifications on recovery or retry.

| Future push to the affected Trainer only | Body |
| --- | --- |
| Session rates updated | Open Fitfinity to view your new rates. |
| Remuneration approved | Your remuneration is ready to view. |

## Account, permissions and security

See [current channels](#channels-by-recipient) and [coverage gaps](#findings-before-enabling-delivery). Private security emails use the transactional queue. Device push is pending.

| Acting user's action or outcome | Banner |
| --- | --- |
| Create Trainer | Trainer created. |
| Create Admin | Admin created. |
| Account created with uncertain invitation delivery | Account created. Invitation delivery could not be confirmed. |
| Edit own profile | Profile updated. |
| Edit Trainer details | Trainer details saved. |
| Edit Admin details | Admin details saved. |
| Update permissions | Permissions updated. |
| Deactivate account | Account deactivated. |
| Reactivate account | Account reactivated. |
| Send verification code | Verification code sent. |
| Resend verification code | New verification code sent. |
| Verify own login email change | Email updated. Sign in with your new email. |
| Change password | Password changed. Please sign in again. |
| Reset password | Password reset. Sign in with your new password. |
| Session expired | Your session has expired. Please sign in again. |

When an Owner changes an Admin's Danger Zone grants, confirm **Update permissions?** with “This will sign {admin} out on all devices.” and **Cancel** / **Save**. Use the actual editor's name in Messages. Offer links only to authorized destinations. Keep the Owner's copy about an Admin private from other Admins.

| Reader and event | Message title | Body lines | Action |
| --- | --- | --- | --- |
| New Trainer, availability missing | Welcome to OneFitfinity | Add your availability to start receiving session assignments. | View Availability |
| New Trainer, setup complete | Welcome to OneFitfinity | Your profile is ready for client assignments. | — |
| Affected Trainer or Admin | Permissions updated | Your permissions have changed.<br>Updated by {editor} | View Permissions |
| Owner, Admin permissions changed | Permissions updated · {admin} | Updated by {editor} | View Permissions |
| Management, Trainer deactivated | Trainer deactivated · {trainer} | {count} upcoming sessions reassigned.<br>Deactivated by {editor} | — |
| Management, Trainer reactivated | Trainer reactivated · {trainer} | Reactivated by {editor} | — |

After a successful password change, send a private security email to the affected account's verified address. After a successful login email change, alert the **previous** verified address. Verification still goes to the proposed address. Keep security notices separate from invitations, recovery and verification codes. The existing Trainer deactivation email remains a separate lifecycle notice.

| Future push to the affected active account only | Body |
| --- | --- |
| Permissions updated | Sign in to Fitfinity to review your access. |
| Login email updated | Your login email has been changed. |
| Password changed | Your Fitfinity password has been changed. |

Apply the [device controls](#agreed-controls-for-future-push) even when a change forces sign-out. Skip revoked or detached devices. Never replay on sign-in. Exclude credentials, codes and email addresses from lock screens. No push for deactivated accounts, routine profile edits, successful logins or daily verification.

## Approved email templates

The twelve templates below cover staff and client email. [Transactional mail](../../backend/app/email_templates.py) renders escaped HTML with a text alternative. Cognito controls invitations, recovery and some verification wording. The design uses a text wordmark for transactional mail. Delivery requires separate configuration.

Use the OneFitfinity logo, a white background, dark text, purple headings and primary buttons, and light grey dividers between details. Provide a mobile layout and a plain-text alternative. Use DD/MM/YYYY and Singapore time in 24-hour format. Keep temporary credentials and codes out of subject lines, logs, Messages and push. Substitute only the fields for each event. End every email with “OneFitfinity”.

### Staff email

**1. Your OneFitfinity staff account** · New Trainer or Admin

Retain the [existing invitation](../../backend/infrastructure/cognito.json) setup guidance, password requirements, seven-day validity and optional home-screen instructions. Show the sign-in email and temporary password in separate labeled fields. Use **Open Staff Portal** for the configured portal link.

> Welcome to OneFitfinity!
>
> Use the following credentials to sign in within 7 days.
>
> **Email**<br>
> {email}
>
> **Temporary password**<br>
> {temporary password}
>
> **Open Staff Portal**
>
> **First time using Microsoft Authenticator?**
>
> - Install Microsoft Authenticator.
> - Accept the privacy notice and choose your optional data-sharing preference.
> - Tap Skip if prompted to sign in to Microsoft.
>
> **Set up your OneFitfinity account**
>
> 1. Sign in using the credentials above.
> 2. Create your new password.
> 3. Copy the setup key displayed in the portal.
> 4. Open Microsoft Authenticator and tap **+ → Other account → Enter code manually**.
> 5. Enter the following details.
>    - Account name (top) — OneFitfinity sign-in
>    - Secret key (bottom) — Paste the setup key
> 6. Tap Finish or Save.
> 7. Return to the portal and enter the six-digit verification code.
>
> If prompted to configure daily verification, repeat the setup using the new key and name it **OneFitfinity daily**.
>
> Keep your password and verification codes private.

Display the code on its own line for recovery and verification. Keep verification at the proposed address separate from the security alert at the previous verified address. Notify only the affected account after a confirmed change.

| Event and recipient | Subject | Body |
| --- | --- | --- |
| 2. Password reset request, verified address | Reset your OneFitfinity password | Your password reset code is<br><br>**{code}**<br><br>Enter this code in the portal to reset your password.<br><br>If you did not request this, you can ignore this email. |
| 3. Login email verification, proposed address | Verify your OneFitfinity email | Your verification code is<br><br>**{code}**<br><br>Enter this code to confirm your new login email.<br><br>If you did not request this change, contact your administrator. |
| 4. Password changed, verified address | Your OneFitfinity password has changed | Your password was changed successfully.<br><br>If this wasn't you, contact your administrator immediately. |
| 5. Login email changed, previous verified address | Your OneFitfinity login email has changed | Your login email was updated successfully.<br><br>If this wasn't you, contact your administrator immediately. |
| 6. Trainer deactivated, Trainer contact address | Your OneFitfinity account has been deactivated | Hi {name},<br><br>Your trainer account has been deactivated.<br><br>Please contact the team if you have any questions. |

### Client email

Start each message with “Hi {name},”. Send separate, individually addressed emails to each person in a couple who has an email address. Use the [package Trainer](#package-notification-recipients) for welcome and purchase messages. Session notices show the Trainer for that booking. Use the committed package balance for all receipts.

| Event | Subject | Before the details | After the details |
| --- | --- | --- | --- |
| 7. Client created with first package | Welcome to OneFitfinity | Welcome to OneFitfinity! Your trainer is {trainer}.<br><br>**Your package** | Your trainer will help you arrange your sessions. No app login is required. |
| 8. New package or renewal for an existing client | Your new OneFitfinity package | Your new package has been added. | — |
| 9. Session completed with client signature | Your OneFitfinity session is complete | Your session has been completed. | — |
| 10. Late / No-show | Your OneFitfinity attendance update | Your session was recorded as Late / No-show. One session has been deducted from your package. | Please contact your trainer if this is incorrect. |
| 11. Late / No-show corrected to Completed | Your OneFitfinity attendance has been corrected | Your attendance has been updated from Late / No-show to Completed.<br><br>No additional session has been deducted. | — |
| 12. Training reminder | Your OneFitfinity session is tomorrow | Your training session is tomorrow. | — |

| Template | Detail rows in order |
| --- | --- |
| 7 | Package, Validity ({start} – {end}), Sessions used ({used} / {total}), Sessions remaining |
| 8 | Trainer, then the same rows as 7 |
| 9 and 10 | Date, Time ({start time} – {end time}), Trainer, Sessions used ({used} / {total}), Sessions remaining, Package expiry |
| 11 | Date, Time, Sessions used, Sessions remaining, Package expiry |
| 12 | Date (DD/MM/YYYY), Time ({start time} – {end time} SGT), Trainer |

Send one welcome when the initial package is included. A client created without a package gets no email until a later purchase, which uses template 8. Send one attendance receipt for the committed outcome, never one per signature. A later correction uses template 11 without a second deduction. Avoid duplicate delivery on retries.

No automatic email for schedule changes, postponements, Trainer reassignment, the renewal threshold, health forms or remuneration approvals. Progress uses the device share sheet in the UI. Keep the explicit report API separate from automatic events.

## Errors and connection banners

[Sign-in](../../src/features/account/SignInPage.jsx) now uses shared banners for all notification messages. Session expiry and failed renewal use warnings. A recovery request shows the neutral account-eligibility response as information. A confirmed password reset shows success. Errors use the persistent error banner. Keep password rules, field labels and authenticator instructions in the form. Dismiss obsolete notices on Back, on a new attempt and when leaving that step. Preserve a newer banner that replaced one of these notices.

Use the [shared timing and interaction rules](#what-the-person-using-the-app-sees) in both themes. These are the target defaults. Keep field validation and specific recovery instructions when a save may already have taken effect.

| Situation | Feedback |
| --- | --- |
| Offline startup | Checking your connection… |
| Lost connection, cloud indicator | You're offline. |
| Restored connection, green tick | Back online. |
| Maintenance | Maintenance in progress. We'll reconnect automatically. |
| Page unavailable | Couldn't load this page. Try again. |
| Confirmed save failure | Changes couldn't be saved. Try again. |
| Interrupted save with unknown outcome | We couldn't confirm your changes. Check before trying again. |
| Concurrent edit | This record has changed. Review the latest version. |
| Record unavailable | This record is no longer available. |
| Permission revoked | You no longer have permission to perform this action. |
| Approval already processed | This request has already been reviewed. |
| Confirmed duplicate | This request has already been submitted. |
| Incorrect credentials | Incorrect email or password. |
| Incorrect authenticator code | Incorrect verification code. Try again. |
| Expired email code | Verification code expired. Request a new code. |
| Too many attempts | Too many attempts. Please try again later. |
| Expired session | Your session has expired. Please sign in again. |
| Account deactivated after sign-in | Your account has been deactivated. Contact your administrator. |
| Invalid file | Unsupported file format. |
| File too large | File exceeds the allowed size. |
| Import unsuccessful | Import failed. Check the selected files. |
| Recording failed | Recording failed. Please try again. |
| Camera permission denied | Allow camera access to record videos. |
| Video upload failed | Video upload failed. Try again. |
| PDF generation failed | Couldn't generate the PDF. Try again. |
| Share failed | Couldn't share the file. Try again. |
| Email queued | Email queued. |
| Email send failed | Email couldn't be sent. |
| Email delivery uncertain | Email delivery could not be confirmed. |
| Missing address | No email address available. |

Preserve authorized drafts after conflicts. Reconcile an interrupted save against the original request before any retry. Keep cancelled shares and successful automatic background email silent. Do not infer a permission change from a missing record.

## Delivery and privacy

- The actor's immediate banner confirms the outcome of an action. A persistent message requires a Message and a recipient receipt. Provider email uses a separate dispatch or Cognito call. Reading a message cannot trigger provider delivery.
- In the table, operations means active Owners plus the shared Admin visibility rules. Admins can see ordinary nonfinancial Owner notices even when added later. Pay and rate notices require their respective Danger Zone grants. Another Admin's approval activity stays private. A private Trainer receipt has no Owner copy. The API checks recipient scope before returning message details or accepting a read-state command.
- The unread badge uses the latest account-scoped summary or inbox count. Closing an unread message marks only that recipient’s receipt unless they explicitly marked it unread. Filtering and flagging preserve read state. Read status and business completion are separate.
- The current dashboard summary and open inbox have a two-minute freshness window. Visible timers check for stale reads at 30-second intervals. A refresh can arrive later due to connectivity, in-flight work or a failed request. Cached data remains visible. An unrelated open route has no guarantee of a live badge update. There is no push subscription. Polling pauses while hidden. A write invalidates the writer's affected entries and does not directly edit another device's memory.

## Channels by recipient

An [email](../deployment/email.md#events) goes to an address. A Message belongs to an authorized staff inbox. A push goes to an authorized device. A banner confirms an action only to the person using that screen. A share sheet hands files to a chosen app and does not confirm receipt. None of these channels implies the others succeeded.

| Recipient | Email implemented in source | Messages today | Device push proposed |
| --- | --- | --- | --- |
| Client | Welcome with first package, later purchase, day-before training reminder, acknowledgement and explicitly requested progress report | None. A client has no staff login. | None. There is no client account to bind to a device. |
| Admin | Invitation, password recovery and verification at the proposed address | Ordinary shared operational notices and own supervised requests. Rate and pay notices require their respective grants. Other Admins’ requests remain private. | Assigned reviews, own outcomes, eligible renewal follow-up, own active access changes and own sending problems |
| Trainer | Invitation, password recovery, verification at the proposed address and account deactivation | Own requests, affected work, private email changes, pay and rate notices | Own outcomes and changes to work, active permissions, renewals, pay, rates and own sending problems |
| Owner | Password recovery and verification at the proposed address | Operational receipts, review requests, outcomes and financial notices. No copy of private Trainer verification. | Eligible reviews, renewal follow-up and own sending problems |

### Email triggers and exclusions

| Event | Delivery path and recipient | Exclusions and limitations |
| --- | --- | --- |
| [Admin creation](../../backend/app/api/staff.py) or [Trainer creation](../../backend/app/api/trainer_creation.py) | Cognito setup invitation to the new staff account when invitations are enabled | A supervised request alone creates no invitation. Do not resend an uncertain invitation on retry. |
| Confirmed [password change or reset](../../backend/app/auth/service.py) | Private security notice to the account address | A failed or uncertain operation does not queue success mail. |
| Confirmed [staff login email change](../../backend/app/api/email_changes.py) or [Trainer verification](../../backend/app/api/trainer_email_verification.py) | Private security notice to the previous address | The verification code goes only to the proposed address. |
| [Forgot password](../../backend/app/auth/routes.py) | Cognito recovery to the eligible account's verified address | Authenticator codes come from the authenticator app. Never put credentials in Messages or push. |
| [Owner or Admin login address change](../../backend/app/api/email_changes.py) | Cognito verification to the proposed address from My Profile | Each role may change only its own login. The existing address stays active until verification. |
| [Trainer login address change](../../backend/app/api/trainer_email_verification.py) | Direct SES code to the new address for managed verification on initial send or explicit resend | Actor and recipient can differ. Only the affected Trainer gets the private notice. Opening Messages, cancelling and checking status do not send codes. |
| [Trainer deactivated](../../backend/app/api/trainer_deactivation_save.py) | Transactional SES email to the Trainer's contact address | No push to an inactive account. No matching automatic Admin termination email. |
| [Client created with a package](../../backend/app/api/client_creation.py) | One transactional welcome per person with an address, including Trainer and initial package terms | Creating a client without a package queues no welcome. Adding a package later uses the purchase notice. Couples receive separate mail. |
| [New package on an existing client](../../backend/app/api/client_renewal_save.py) | Transactional purchase summary to each person with an address | The package update template alone does not send mail on deactivation, deletion, restoration or Undo. |
| [Training reminder](../../backend/app/session_reminders.py) | One email per booked session, person and training date. The [evening dispatcher](../deployment/email.md#training-reminders) checks tomorrow’s schedule from 18:00 Singapore time. | Skip missing addresses, inactive records, archived packages, open, completed and cancelled sessions. No staff Message, push or settings. |
| [Session acknowledgement](../../backend/app/api/session_acknowledgements.py) | Per addressed client, use separate completion, no-show and correction receipts. | A correction confirms that no additional credit was deducted. |
| [Report email API](../../backend/app/api/report_email.py) | Explicit confirmation through the API queues the reviewed text progress report separately to each addressed person after any required approval | Progress uses device sharing. A preview, a PDF download and sharing videos do not send this email. No video, private notes or health form content. |

**Installation from an invitation.** The portal link opens Sign in. Choose **Install OneFitfinity** below **Forgot password?** to open a browser offer where supported. Chrome and Edge decide when the offer is available. Safari on macOS Sonoma or later uses File → Add to Dock. On iPhone and iPad use Safari → Share → Add to Home Screen. The action stays hidden in the installed window. Password forms request autocomplete off. The browser and password manager control save prompts.

Trainer and Admin invitations use the Cognito template with Microsoft Authenticator setup, temporary credentials and a portal link. The daily verification entry is conditional on a second setup prompt.

The transactional paths depend on configuration, eligible addresses and a running dispatcher. A queued record or provider acceptance cannot establish inbox receipt. Follow [mail preflight](../deployment/email.md#developer-walkthrough-mail-preflight) to check the current sandbox, schedule and backlog before promising delivery. The existing email queue can contain older items. Never use it as a device push queue or enable it as a way to test push.

There is no automatic client email for a schedule edit, transfer, postponement, renewal threshold, health form, birthday, plan save or new recording. A new trigger needs a separate decision. Staff do not automatically get client email copies.

## What the person using the app sees

The [banner](../../src/components/NotificationProvider.jsx) displays one result at a time. Success, warning and information normally disappear after six seconds. Mouse hover and keyboard focus pause dismissal. Holding a tap or click pauses the remaining time. Release or cancellation resumes it, including outside the banner. An error has no timer. A newer result can replace any of them. A banner cannot substitute for a notice someone needs after they leave the page.

**View message** is available on a signed-in session booking edit, time or Trainer change, or postponement when the operation returns an inbox ID for the actor. The shortcut uses normal navigation and the existing authorized inbox reader. It never guesses from a title, an unread count or the newest row. Closing a loaded message uses the normal personal read receipt. Dismissing or replacing a banner does nothing to that receipt. A password reset, error or ordinary save without a receipt has no shortcut. The new control creates no message, email or push.

| Surface | Feedback in the current code | Assessment |
| --- | --- | --- |
| [Password recovery](../../src/features/account/SignInPage.jsx) | After a confirmed reset, show “Password reset. Sign in with your new password.” once in the success banner above sign-in. | Show the recovery request response in the information banner. No password, code or email address in the banner. |
| [Sessions](../../src/features/sessions/SessionDetailsRoute.jsx) | Banners for edits, plans, videos, outcomes, summaries, signatures, acknowledgement, changes and postponements | Keep immediate confirmations local. Differentiate submitted requests and applied work. |
| [Client](../../src/features/clients/ClientProfileRoute.jsx) and [Trainer](../../src/features/trainers/TrainerProfileRoute.jsx) | Save and change banners, including warning states for removal | Keep receipt recovery separate from a fresh write. Alert other staff when responsibilities change. |
| [Messages, catalogue, requests and creation](../../src/App.jsx) | Decision, cancellation, renewal dismissal, Undo, creation and library feedback. Read state changes the row. | Quiet read changes are appropriate. Do not send a push for reading a push. |
| [Owner](../../src/features/owner/OwnerProfilePage.jsx) and [Admin management](../../src/features/staff/AdminManagementPage.jsx) | Updated fields or closed editor on success, local failures | Affected Admin access merits separate review. A self-edit needs no shared notice. |
| [Forms](../../src/features/clients/ClientAssessmentWorkspace.jsx) and [PDF exchange](../../src/features/clients/AssessmentPdfExchange.jsx) | Save feedback, import review and reload, download or local error | No general staff push. A refreshed list alone gives little confirmation of which forms were imported. |
| [Report email API](../../src/services/apiReportEmail.js) and [session files](../../src/features/sessions/SessionSummaryExport.jsx) | Progress uses Share only. The separate email API confirms queueing. File errors show a banner and picker cancellation is quiet. | Keep queueing, device handoff and receipt distinct. Add private delivery exceptions for email only. |
| [Account email](../../src/features/account/ProfileEmailEditor.jsx), passwords and MFA | Private editor or authentication feedback | Never put codes, addresses or secrets into a shared notice. |
| [Admin invitation](../../src/features/staff/CreateAdminDialog.jsx) and Trainer invitation | Local invitation outcome. A Trainer creation warning can be replaced by a later refresh warning. | Preserve uncertain invitation state until resolved. |
| [Remuneration](../../src/features/remuneration/ApiRemunerationRoute.jsx) | Approval confirmation | Keep amounts and rates private. |

**Refresh feedback gap.** In [App](../../src/App.jsx), the local reload helper catches a rejected refresh and resolves with null. The surrounding catches for decision, cancellation and renewal removal cannot show their tailored warnings. Owner profile also receives this helper. The [provider](../../src/components/PortalDataProvider.jsx) can still surface the read error. Make the confirmed write and failed refresh distinguishable so staff do not repeat a successful action.

## Current Messages audience

“Shared” means an Admin can see an ordinary Owner notice, including through existing history, with independent read state. “Direct” means a receipt is written to the recipient. An actor can see their own work. A shared notice conveys no right to approve a request. A dash means no dedicated inbox entry at that step. All recipients must still be authorized.

| Event | Admin | Trainer | Owner |
| --- | --- | --- | --- |
| Supervised Admin request and outcome | Originator only | — | Active Owners |
| Trainer request for time, Trainer, postponement, weekly schedule or availability | Shared | Requester, no proposed replacement | Active Owners |
| Trainer withdraws request | Shared | Requester | Active Owners |
| Decision on Trainer request | Shared, decision actor also direct | Original Trainer plus replacement only if approved | Active Owners |
| Admin permissions changed | Affected Admin only | — | Private Owner receipt |
| Trainer created | Shared | New Trainer, separate copy | Active Owners |
| Trainer details or permissions changed | Shared | Affected Trainer | Active Owners |
| Trainer changes availability directly | Shared | Submitting Trainer | Active Owners |
| Trainer deactivated with reassignment | Shared status | Replacement per reassigned session | Active Owners get status |
| Trainer reactivated | Shared status | — | Active Owners |
| Trainer email change | No private copy | Affected Trainer only | No private copy |
| Trainer rates changed | Shared with Manage Trainer Rates only | Affected Trainer | Active Owners |
| Remuneration approved, individually or in bulk | Shared with Manage Remuneration only | Each approved Trainer sees their own result | Active Owners |
| Client created without a package | — | — | — |
| Client created with a package | Shared | Assigned Trainer, separate copy | Active Owners |
| Client contact, details or coaching notes edited | Shared | Assigned Trainer | Active Owners |
| Client moved between Trainers | Shared | Previous, incoming and affected purchase or booking Trainers | Active Owners |
| Client deactivated | Shared | Assigned Trainer, separate copy | Active Owners |
| Client reactivated | Shared Undo entry in tested case | Assigned Trainer | Undo entry in tested case |
| Fixed weekly schedule applied | Shared | Assigned Trainer | Active Owners |
| Package added by operations | Shared | Package Trainer | Active Owners |
| Package added by Trainer or restored | Shared | Purchase Trainer | Active Owners |
| Package deactivated or future sessions deleted | Shared, actor also direct | Purchase and affected session Trainers | Active Owners |
| Eligible [renewal threshold](#renewal-follow-ups) reached | Shared | Package Trainer | Active Owners |
| Direct booking edit in Session Overview | Shared, actor also direct | Assigned Trainer gets the update. Previous Trainer gets a [private removal](#direct-booking-transfer) on transfer only. | Active Owners |
| Applied Trainer change or postponement | Shared | Actor and resulting Trainer as applicable | Active Owners |
| Eligible outcome or summary edit | Shared Undo notice | Trainer actor and Trainers of journalled bookings if present | Active Owners |
| Exercise plan saved, cleared or copied | — | — | — |
| Session video committed or removed | Shared, actor also direct | Session Trainer and actor if different | Active Owners |
| Eligible package or session Undo | Prior recipients and actor, shared where applicable | Prior recipients and actor | Prior recipients and actor |
| Progress report action recorded | Shared | Current client Trainer | Active Owners |
| Explicit legacy session handoff | Shared, actor also direct | Only when actor | Active Owners |
| Catalogue package | Active Admins direct | — | Active Owners |
| Exercise library or content | Shared, library actor also direct | — | Active Owners |
| Signature, session acknowledgement or no-show | — | — | — |
| Assessment, form import or export | — | — | — |
| Report email result, device share or download | — | — | — |
| Personal Owner profile, password, MFA or login | — | — | — |
| Preview, upload preparation, search, read state or dismissal | — | — | — |

An Admin approval request is separate from the final applied event. An acknowledgement can trigger the renewal row. A Trainer email notice is private even when another staff member initiates the change. Private verification, invitations, termination, client welcome, package and session emails use other channels. A report email goes to reviewed recipients. No staff push may be inferred from a client email.

### Direct booking transfer

When an Owner or authorized Admin changes one session’s Trainer in Session Overview, the [booking save](../../backend/app/api/session_booking_save.py) writes two separate messages in the same transaction. A supervised Admin proposal waits for approval.

| Reader | Message | Available actions |
| --- | --- | --- |
| Owner or authorized Admin | Session reassigned, client, new time and previous → incoming Trainer | The actor’s View message opens this update. |
| Incoming Trainer | Session assigned, client, new time and who assigned it | Links follow the current permissions. |
| Outgoing Trainer with an active profile and login | **Session reassigned** with the previous slot and “This session is no longer assigned to you.” An undated booking says “An open session is no longer assigned to you.” | Read or flag in Sessions. No client, purchase, session or Trainer link, replacement details, new slot or Undo. |

A date or time change alone keeps the ordinary update. An unchanged save, a rejected proposal or a failed transaction sends no removal. Repeating the same command returns the original receipt. Trainer requests keep their separate decision notices. The [demo](../../src/services/sessionService.js) follows the same recipient rules. This applies to future transfers only. No email or device push is sent.

## Event map

| Event | Audience | Action and end state | Source |
| --- | --- | --- | --- |
| Admin proposal or decision | Originating Admin and active Owners | Review via Approvals. Approval, rejection or conflict follows the supervised operation. Private payload stays outside notice text. | admin_supervision.py, admin_requests.py |
| Trainer email reservation or approved correction | Affected Trainer only | Read the private request, replacement or completion notice. Verification lives on the profile. | email_changes.py, ../email_notices.py |
| Trainer created | Operations and new Trainer, separate copies | Without hours both notices say Pending. The first saved or approved slot activates the Trainer. Invitations are separate. | trainer_creation.py |
| Trainer details or permission edit | Operations and affected Trainer | View the permitted profile. | trainer_details.py, trainer_approvals.py |
| Trainer rates | Owners, Admins with Manage Trainer Rates and affected Trainer | Review permitted rate details. | trainer_rates.py |
| Availability change or proposal | Operations and submitting Trainer | Direct update or a reviewed request. Trainer may cancel a pending request. | trainer_availability.py |
| Trainer deactivation, replacement or return | Operations for status, replacement Trainers for reassigned work | Review affected assignments. Reactivation is a separate status change. | trainer_deactivation_save.py, trainer_reactivation.py |
| Client created with a package or assigned | Operations and affected Trainers | Review setup on the profile. Assignment alone does not imply Active status. | client_creation.py, client_assignment_save.py |
| Client contact, personal detail or coaching note edit | Operations and assigned Trainer | Coaching notes use a generic notice without the note text. | client_details.py, client_notes.py |
| Client deactivated | Operations and assigned active Trainer | Separate retention and assignment notices. | client_deactivation.py |
| Client reactivated | Assigned active Trainer and an Undo entry for the Owner in the tested restoration | Review restored client. | client_reactivation_save.py, session_mutation_journal.py |
| Purchase renewal or reactivation | Operations and the client's Trainer for operations purchases, purchase Trainer for self-service or restoration | Review purchase and eligibility. | client_renewal_save.py, package_reactivation_save.py, package_notice.py |
| Package deactivation or upcoming session deletion | Operations and affected staff | Eligible deletion has a bounded Undo. Closed actions remain historical. | package_action_save.py, package_action_undo.py, package_notice.py |
| Low remaining credit | Operations and relevant Trainer | View renewals, dismiss when permitted, or renew. Reminder history remains. | session_acknowledgements.py, client_creation.py, renewal_dismissal.py |
| Weekly schedule | Operations and assigned Trainer | Review a proposal or see the committed change. | client_weekly_schedule_save.py |
| Booking, change or postponement | Operations and affected staff | A direct transfer gives the outgoing Trainer a separate removal. A proposed replacement sees no details before approval. | session_booking_save.py, session_changes.py, session_postponement.py |
| Decision or cancellation | Operations and concerned staff | Read final decision. No repeat resolution of a closed request. | request_resolution.py, request_cancellation.py |
| Session edits and handoffs | Operations, actor and affected Trainers as scoped by writer | View affected session and use eligible Undo. A reversal cannot recall external delivery. | session_mutation_journal.py, session_reports.py |
| Session video change | Operations, actor and relevant Trainer | View session. No media bytes or private playback links in the notice. | session_media.py |
| Session undo | Original recipients and reversing actor | Read the reversal. | session_undo_save.py |
| Remuneration approval | Owners, Admins with Manage Remuneration and relevant Trainer | Review authorized cycle. Admin visibility requires Manage Remuneration. | remuneration.py |
| Package setup, exercise library and content edits | Active operations users with writer-specific actor copies | View the related record when permitted. | packages.py, exercise_library.py, content.py |

### Email reservations and delivery receipts

Each managed Trainer email reservation ID also identifies its private message. A retry cannot duplicate the notice. Missing receipts for older pending requests are restored at successful Trainer sign-in. Reading a notice never retrieves the pending address, sends a code or changes login. Superseded and completed states retire the unread reminder. Owner and Admin address changes use My Profile without a Trainer inbox notice.

Personal profile changes, authentication and outgoing delivery receipts have separate paths. Report queueing does not confirm delivery. Completion email and a conditional renewal reminder are distinct from a routine staff completion message. Device push and background polling remain disabled.

## Operation inventory

The [API inventory](../api-contract/index.md) covers every HTTP operation. Every POST is listed once below. The count includes previews, auth, transfer preparation and read receipts. A route may have more than one outcome. GETs cover reads, reviews, recovery, downloads, authentication and health. Opening a page, checking a receipt or replaying a command should never create another business alert. A recovered private verification notice concerns the existing request.

Operations means eligible Owners and ordinary Admin visibility. Private and financial exceptions apply. Email entries describe conditional routes with configuration, recipient and authorization requirements. “None” means no direct outbound email found on that path. The final recommendation column contains proposals only.

| POST route | Event | Current staff inbox | Current email | Recommendation for review | Source |
| --- | --- | --- | --- | --- | --- |
| `/api/admin-profile/email-change` | Start Admin email change | Private profile flow | Private verification flow | Review security alert to prior contact separately | [email_changes](../../backend/app/api/email_changes.py) |
| `/api/admin-requests/{identity}/decision` | Admin decision | Originating Admin and Owners | None | Decision to requester | [admin_requests](../../backend/app/api/admin_requests.py), [admin_supervision](../../backend/app/api/admin_supervision.py) |
| `/api/assessments/{assessment_id}/revisions` | Assessment creation or revision | No dedicated notice | None | Keep draft and answers private | [assessments](../../backend/app/api/assessments.py) |
| `/api/client-onboarding/matches` | Match trainers | Preview only | None | No push | [client_matching](../../backend/app/api/client_matching.py) |
| `/api/clients` | Create client | With a package, operations and assigned Trainer, plus conditional renewal | Welcome only with an initial purchase | Notify assigned Trainer of new work | [client_creation](../../backend/app/api/client_creation.py) |
| `/api/clients/{client_id}/deactivation` | Deactivate client | Operations and assigned Trainer | None | Assignment removed, no detail link after lost access | [client_deactivation](../../backend/app/api/client_deactivation.py) |
| `/api/clients/{client_id}/notes` | Edit coaching notes | Operations and assigned Trainer get generic notice | None | No push and never include note text | [client_notes](../../backend/app/api/client_notes.py), [client_details](../../backend/app/api/client_details.py) |
| `/api/clients/{client_id}/packages` | Add client package | Operations and the purchase Trainer | Client package notice | Check assignment if different from purchasing Trainer | [client_renewal_save](../../backend/app/api/client_renewal_save.py) |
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
| `/api/remuneration/{cycle_key}/approval` | Approve all outstanding ready trainers together | Owners, Admins with Manage Remuneration and each approved Trainer for their own record | None | Same audience as individual approval | [remuneration](../../backend/app/api/remuneration.py) |
| `/api/remuneration/{cycle_key}/{trainer_id}/approval` | Approve pay | Owners, Admins with Manage Remuneration and the relevant Trainer | None | Optional private alert without amount | [remuneration](../../backend/app/api/remuneration.py) |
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
| `/api/sessions/{session_id}/acknowledgement` | Complete or acknowledge session | Conditional renewal at the package threshold, no routine completion message from writer | Completion or correction receipt | One active low-credit reminder per purchase | [session_acknowledgements](../../backend/app/api/session_acknowledgements.py) |
| `/api/sessions/{session_id}/booking` | Edit date, time or assigned Trainer | Operations, actor and resulting Trainer. Private removal for the outgoing Trainer on transfer. | None | Separate receipts in the same transaction | [session_booking_save](../../backend/app/api/session_booking_save.py) |
| `/api/sessions/{session_id}/copy-plan` | Copy plan | No direct inbox notice or Undo | None | No push | [session_plans](../../backend/app/api/session_plans.py) |
| `/api/sessions/{session_id}/handoff` | Record explicit legacy handoff | Owners and actor, ordinary Admin visibility | None | No push or delivery claim | [session_handoffs](../../backend/app/api/session_handoffs.py) |
| `/api/sessions/{session_id}/outcome` | Save outcome or summary | Undo journal notice on eligible changes | None | No push, never include private notes | [session_mutation_journal](../../backend/app/api/session_mutation_journal.py) |
| `/api/sessions/{session_id}/plan` | Save or clear the plan | No direct inbox notice or Undo | None | No push | [session_plans](../../backend/app/api/session_plans.py) |
| `/api/sessions/{session_id}/postponement` | Postpone session | Operations and relevant staff | None | Reviewers if pending, affected staff once applied | [session_postponement](../../backend/app/api/session_postponement.py) |
| `/api/sessions/{session_id}/sign-offs` | Save individual signature | No dedicated notice | None | No push per signature | [session_signoffs](../../backend/app/api/session_signoffs.py) |
| `/api/sessions/{session_id}/summary` | Save outcome or summary | Undo journal notice on eligible changes | None | No push, never include private notes | [session_mutation_journal](../../backend/app/api/session_mutation_journal.py) |
| `/api/sessions/{session_id}/time-change` | Change time or Trainer | Operations and relevant staff | None | Reviewers if pending, replacement only on application | [session_changes](../../backend/app/api/session_changes.py) |
| `/api/sessions/{session_id}/trainer-change` | Change time or Trainer | Operations and relevant staff | None | Reviewers if pending, replacement only on application | [session_changes](../../backend/app/api/session_changes.py) |
| `/api/staff/admins` | Create Admin | No dedicated notice | Staff invitation | Invitation status stays private | [staff](../../backend/app/api/staff.py), [staff_provisioning](../../backend/app/api/staff_provisioning.py) |
| `/api/staff/admins/{identity}` | Edit Admin status, access or profile | Private permission change to the affected Admin and acting Owner | None | Unlink disabled devices | [admin_management](../../backend/app/api/admin_management.py) |
| `/api/staff/trainers` | Create Trainer | Operations and new Trainer separately | Staff invitation | No push on creation | [trainer_creation](../../backend/app/api/trainer_creation.py) |
| `/api/trainers/{trainer_id}/approvals` | Change Trainer permissions | Operations and affected Trainer | None | Refresh access and consider private notice | [trainer_approvals](../../backend/app/api/trainer_approvals.py) |
| `/api/trainers/{trainer_id}/availability` | Change availability | Operations and submitting actor per writer | None | Reviewers if pending, Trainer self-service only | [trainer_availability](../../backend/app/api/trainer_availability.py) |
| `/api/trainers/{trainer_id}/deactivation` | Deactivate Trainer and reassign work | Operations and replacement Trainers | Termination queue | One alert per replacement, unlink former account | [trainer_deactivation_save](../../backend/app/api/trainer_deactivation_save.py) |
| `/api/trainers/{trainer_id}/deactivation-review` | Review Trainer deactivation | Preview only | None | No push | [trainer_deactivation_save](../../backend/app/api/trainer_deactivation_save.py) |
| `/api/trainers/{trainer_id}/email-change` | Start Trainer email change | Private affected Trainer notice | Verification flow | No address or code in push | [email_changes](../../backend/app/api/email_changes.py), [email_notices](../../backend/app/email_notices.py) |
| `/api/trainers/{trainer_id}/personal-details` | Edit Trainer details | Operations and affected Trainer | None | No push | [trainer_details](../../backend/app/api/trainer_details.py) |
| `/api/trainers/{trainer_id}/rates` | Change Trainer rates | Owners, Admins with Manage Trainer Rates and the affected Trainer | None | No pay data on lock screen | [trainer_rates](../../backend/app/api/trainer_rates.py) |
| `/api/trainers/{trainer_id}/reactivation` | Reactivate Trainer | Operations | None | Require fresh device association after sign-in | [trainer_reactivation](../../backend/app/api/trainer_reactivation.py) |
| `/auth/challenge` | Sign-in, MFA or credential action | No shared notice | Authentication provider as applicable | Keep authentication feedback private | [routes](../../backend/app/auth/routes.py) |
| `/auth/change-password` | Sign-in, MFA or credential action | No shared notice | Security email after confirmed success | Keep authentication feedback private | [routes](../../backend/app/auth/routes.py) |
| `/auth/daily-mfa/confirm` | Sign-in, MFA or credential action | No shared notice | Authentication provider as applicable | Keep authentication feedback private | [routes](../../backend/app/auth/routes.py) |
| `/auth/daily-mfa/enroll` | Sign-in, MFA or credential action | No shared notice | Authentication provider as applicable | Keep authentication feedback private | [routes](../../backend/app/auth/routes.py) |
| `/auth/daily-mfa/verify` | Sign-in, MFA or credential action | No shared notice | Authentication provider as applicable | Keep authentication feedback private | [routes](../../backend/app/auth/routes.py) |
| `/auth/email-change/{change_id}/cancel` | Cancel, reconcile or verify email | Personal state, updates Trainer notice when applicable | Verification flow | Never expose code or address | [email_changes](../../backend/app/api/email_changes.py), [trainer_email_verification](../../backend/app/api/trainer_email_verification.py) |
| `/auth/email-change/{change_id}/reconcile` | Cancel, reconcile or verify email | Personal state, updates Trainer notice when applicable | Security email to previous address on confirmed change | Never expose code or address | [email_changes](../../backend/app/api/email_changes.py), [trainer_email_verification](../../backend/app/api/trainer_email_verification.py) |
| `/auth/email-change/{change_id}/send` | Send email code | Private verification flow | Verification code | No push in place of verification | [email_changes](../../backend/app/api/email_changes.py), [trainer_email_verification](../../backend/app/api/trainer_email_verification.py) |
| `/auth/email-change/{change_id}/verify` | Cancel, reconcile or verify email | Personal state, updates Trainer notice when applicable | Security email to previous address on confirmed change | Never expose code or address | [email_changes](../../backend/app/api/email_changes.py), [trainer_email_verification](../../backend/app/api/trainer_email_verification.py) |
| `/auth/forgot-password` | Sign-in, MFA or credential action | No shared notice | Authentication provider as applicable | Keep authentication feedback private | [routes](../../backend/app/auth/routes.py) |
| `/auth/refresh` | Refresh session | No shared notice | None | No push | [routes](../../backend/app/auth/routes.py) |
| `/auth/reset-password` | Sign-in, MFA or credential action | No shared notice | Security email after confirmed success | Keep authentication feedback private | [routes](../../backend/app/auth/routes.py) |
| `/auth/sign-in` | Sign-in, MFA or credential action | No shared notice | Authentication provider as applicable | Keep authentication feedback private | [routes](../../backend/app/auth/routes.py) |
| `/auth/sign-out` | Sign out | No shared notice | None | Detach device from account | [routes](../../backend/app/auth/routes.py) |

## Findings before enabling delivery

1. **Booking transfer privacy.** Keep the [private removal](#direct-booking-transfer) separate from the full booking update. Check both inboxes after a simultaneous Trainer and time change.
2. **Package recipients.** Verify the [package Trainer](#package-notification-recipients) independently of the client-level assignment and any one-session cover.
3. **Delivery results need a private destination.** A report receipt confirms queueing. A provider accepting email does not prove receipt. The dispatcher tracks terminal failure and unknown outcomes. Staff invitations have a separate status path. Surface final failures and uncertainty privately to the initiator. Do not resend uncertain deliveries automatically or alert on every intermediate retry. A device share cannot confirm WhatsApp delivery.
4. **Access changes.** A Trainer or Admin permission receipt never grants access. Enforce live permissions on open and revoke future delivery on deactivation.
5. **Attendance.** Keep credit receipts separate from messages. A signature correction leaves the original debit unchanged.
6. **Other writers can fill a gap.** Restoring a client produced a client-status receipt for the Trainer and a session-update receipt for the Owner via the Undo journal. A coaching note edit produced two generic saved-edit receipts. Neither body contained the synthetic private note. Do not derive push text from those generic kinds.
7. **Visibility and delivery are different.** An Admin may see older ordinary Owner notices. A newly added Admin must never receive historical pushes. No push subscription, push handler or notification click handler exists today. The badge can lag on unrelated screens.
8. **Permission events.** The [writer](../../backend/app/api/trainer_approvals.py) and [profile](../../src/features/trainers/TrainerProfileRoute.jsx) use “Permissions saved”. The shared `saved_edit` category also includes unrelated edits. Use the committed domain operation to select recipients.
9. **Transport needs a separate check.** The [API runs inside a VPC](../../backend/infrastructure/hosting_design.py). Outbound access to the required browser push service hosts is unverified. [Email dispatch](../deployment/email.md) drains pending work on a schedule, which would violate the no-backlog requirement for push. No infrastructure is changed by this audit.

## Proposed device alerts for review

All flags remain off. These are recommendations for new events after activation. A dash means leave the role off. Each cell describes only users with access to that event. Suppress alerts to the person who just performed the action, except private dispatch problems that require their attention. Keep routine saves and Undo receipts in Messages.

| Event | Admin | Trainer | Owner |
| --- | --- | --- | --- |
| Supervised Admin request needs approval | — | — | Eligible reviewers |
| Trainer request needs approval | Eligible reviewers | — | Eligible reviewers |
| Decision or conflict closes a request | Originating Admin | Requesting Trainer | — |
| Requester withdraws a request | — | — | — |
| Client assigned, transferred, removed or restored | — | Affected Trainers | — |
| Booking, time, assignment, weekly schedule, postponement, cancellation or Undo changes work | — | Trainers gaining or losing sessions | — |
| New or renewed package | — | Purchase Trainer | — |
| Package reaches its renewal threshold | Eligible renewal staff | Current package Trainer | Eligible renewal staff |
| Access or permissions changed | Affected active Admin | Affected active Trainer | — |
| Sending failed or delivery outcome unknown | Initiator | Initiator | Initiator |
| Session completion, no-show or corrections | — | — | — |
| Remuneration approved | — | Relevant Trainer | — |
| Rate changed | — | Relevant Trainer | — |

A transfer needs a minimal removal alert for the outgoing Trainer with no client name or link to revoked records. Tell a proposed replacement only after approval. Combine a new package and its bookings into one alert per affected recipient. The current package Trainer handles renewal follow-up for that package. A renewal suppresses the old reminder. Keep full details inside the authorized app.

A permission change only alerts a still-active account. Disable delivery to a deactivated account immediately. No alert for merely opening a record, a signature alone, private notes, health form contents, a file download or a share sheet handoff. A failed email and an uncertain email need different private feedback. A queued email is not proof of delivery.

## Candidate events for review

See the [role matrix and live-only delivery rules](#proposed-device-alerts-for-review) before choosing flags.

| # | Trigger | Possible device recipient | Limit |
| --- | --- | --- | --- |
| 1 | Approval required for a Trainer or supervised Admin request | Eligible reviewer | No advance alert to proposed replacements |
| 2 | Approved, rejected, cancelled or closed by conflict | Requester or reviewer who needs the change | Retire pending alerts |
| 3 | Client assigned, transferred, removed or restored | Affected Trainers | No client details after access loss |
| 4 | Booking, weekly schedule, change of time or Trainer, postponement, package impact, deletion or Undo | Trainers whose work changes | One alert for the change, even for many bookings |
| 5 | Renewal threshold reached | Responsible Trainer and eligible operations staff | Once per eligible purchase. Suppress when renewed or dismissed |
| 6 | Access or permissions changed | Affected active user | Disabled account devices must be detached |
| 7 | Sending failed or outcome unknown | Initiating staff member | Distinguish failure from uncertainty |
| 8 | Session completed | Designated operational recipient, if needed | No alert per signature |
| 9 | New package or renewal | Responsible Trainer | Combine with any new schedule alert |
| 10 | Remuneration approved | Relevant Trainer only | No amounts or Admin copies |
| 11 | Rate changed | Relevant Trainer only | No rates or Admin copies |

Routine confirmations can stay in the app. Keep verification, assessment data, private notes and file contents off devices' lock screens. A future push would need per-device opt-in, current recipient checks at dispatch and on open, revocation on logout or account switch, and deduplication per business change, recipient and subscription. Use generic wording such as “Your schedule changed”. Require the current login and MFA before opening details. Delivery alone must never mark a message read, approve a change or mutate a record.

## Agreed controls for future push

- Support Admin, Trainer and Owner through one event registry. Give each event independent server-controlled flags for each role. Keep missing flags off. Use a single global stop control. No user-facing event preferences. Leave existing Messages, business approvals and email independent.
- Calculate the authorized recipients of the actual change first. A flag can narrow delivery only. Never send a private Trainer message to all Trainers or a financial message to an Admin without the corresponding grant. Separate the actor, the person affected and eligible reviewers. Decide the push flags for each after role review.
- Let a user opt in through the platform's permission prompt following an explicit gesture. Native browser and device settings govern revocation. Do not prompt on every visit or provide an in-app preference matrix. A denied device still has its regular Messages.
- **Live only.** At the original successful commit, capture only the active, already opted-in subscription identities and the event and policy generation. Drop absent or disabled targets then and there. Dispatch once immediately after commit with a short hard expiry, subject to a fresh authorization and generation check. No pending push queue, delayed batch, automatic retries, replay from receipts, scan of unread messages or historical backfill. An ambiguous send is dropped. No delivery on rollback.
- Use a unique one-shot claim per event, user and subscription. Never enumerate newly registered devices for a past event. Retiring an account binding or changing a policy invalidates outstanding work. An unresolved old request cannot generate a fresh alert on login, role change, enabling a flag, granting permission, update, reconnection or worker restart. A new decision on an old request is a distinct event.
- Request zero retention at the Web Push service with TTL 0. Use generic text and opaque identifiers. Expire stale attempts before sending. The OS controls timing after accepting a notification. Do not promise recall or exact display time. Prefer a missed alert to a delayed backlog.
- Opening an alert checks current account, MFA and object access before showing content. It never approves an operation or automatically marks an item read upon delivery. Disable or unlink devices on logout, account switch, access loss and invalid subscriptions.

## Checks before activation

Prove each role flag and recipient intersection independently. Include an unrelated Trainer, another Admin, a removed Trainer, a reassigned session, private pay and a shared device. Verify zero sends for disabled flags, pre-existing unread and pending requests, denied permission, offline recovery, delayed jobs, expired subscriptions, retries of the original write, duplicate callbacks and rollback. Confirm one new eligible event after opt-in is delivered at most once per subscribed device. Verify Messages continue to work when push fails.
