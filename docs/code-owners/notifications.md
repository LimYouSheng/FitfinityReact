# Notifications

*Documentation review · 21 December 2026, 16:34 SGT*

[Proposed policy](#message-policy-for-review) · [Purchases by actor](#package-purchases-by-actor) · [Approved session wording](#approved-session-wording) · [Trainer and Admin approvals](#trainer-and-admin-approvals) · [Client and package management](#client-and-package-management) · [Renewal follow-ups](#renewal-follow-ups) · [Remuneration and rates](#remuneration-and-rates) · [Account, permissions and security](#account-permissions-and-security) · [Email templates](#approved-email-templates) · [Errors and connection banners](#errors-and-connection-banners) · [Staff and client channels](#channels-by-recipient) · [Messages](#current-messages-audience) · [Booking transfer](#direct-booking-transfer) · [Banners](#what-the-person-using-the-app-sees) · [POST inventory](#operation-inventory) · [Device alerts](#device-alerts)

## Message policy for review

**Proposed for the follow-up to [PR #250](https://github.com/LimYouSheng/FitfinityReact/pull/250).** The [current inbox audience](#current-messages-audience), [operation inventory](#operation-inventory) and [device registry](#device-alerts) describe the source at `d125aaca`. This proposal changes routing and copy. It does not enable delivery or grant access.

- **Message** means one unread inbox item and one blue banner with **View message** when the recipient is using the app. **Push** includes that Message plus a device alert if authorised, enabled and opted in.
- **Saved** means the actor gets one confirmation and a copy in their inbox marked as read. Suppress a second incoming banner and self-push. For an event where the actor has no inbox audience, show only local feedback. Private delivery problems still reach the initiator.
- **—** means no inbox item, incoming banner or push. Continue to refresh authorised views silently, preserving unsaved work. Never widen the recipient list to force a refresh.
- Only a committed change counts. Ignore unchanged submissions, retries, cancelled edits and previews. Capture the actor, their role, affected fields and safe before/after values at commit. Check access again before opening a link. Keep private notes, answers, contact details, financial values and security data out of messages. Lock screens get no names, dates or client details.
- Where a row has no separate actor column, apply **Saved** to the person making the change only if they are already a recipient. Other eligible users follow the table. A single account never receives both versions.

### A. Sessions and attendance

| Event | Owner | Admin | Trainer |
| --- | --- | --- | --- |
| Schedule an Open session, reschedule or postpone | Message | Message | Push to session Trainer |
| Change the session Trainer | Message | Message | Push to incoming and outgoing Trainers separately |
| Create, change, copy or clear the exercise plan | — | — | Message to session Trainer only |
| Personal Notes, measurements, client-facing summary, recording, session handoff or individual signature | — | — | — |
| Completion, Late / No-show or attendance correction | Push | Push | Message to session Trainer |

Use the session Trainer even during temporary cover. Show the previous and new slot, including “Date/time not set” for a postponement. For plans, identify added, removed or changed exercises and the affected session. Use “Exercise plan cleared” when the last item is removed. A Trainer editing their own plan gets **Saved**. No management copy. Keep [outgoing assignment details private](#direct-booking-transfer). A completed attendance change retains the separate client receipt and eligible package renewal follow-up.

“Exercise outcome saved” is not a second staff action. The [Personal Notes editor](../../src/features/sessions/SessionNotes.jsx) saves comments through the [outcome operation](../../src/features/sessions/ApiSessionDetailsRoute.jsx), preserving existing measured results. This neither completes a session nor turns exercise targets into measurements.

### B. Client management

Owner and Admin have the same audience and push rules throughout this section. Apply the actor rule individually. Client changes reach all relevant current package Trainers. A temporary cover assignment alone does not qualify.

| Event | Owner and Admin | Trainer |
| --- | --- | --- |
| Trainer creates a client without a package | Push | Saved for creator |
| Owner or Admin creates a client without a package | Message | — |
| Create client with package | One combined notice under [C](#package-purchases-by-actor) | Same transaction |
| Personal details changed | Message | Message |
| General coaching notes changed | — | Message without note text |
| Fixed weekly schedule changed | Message | Push to affected Trainers |
| Package Trainer changed | Message | Private Push to incoming and outgoing Trainers |
| Client deactivated or reactivated | Message | Push to affected Trainers |
| Health form draft or export, progress PDF sharing | — | — |
| Health form completed, import saved as draft or assessment recorded | — | Message without answers |
| Last required health form completed | Message | Message replacing the individual completion notice |

Show the field names that changed and the number of bookings moved. Combine a multi-form import into one receipt. An import is not completion. Keep progress sharing history without claiming delivery.

### C. Client packages

#### Package purchases by actor

Read each row by **who saved the purchase**, then by **who received the work**. An Admin acting on the purchase gets the same confirmation as an acting Owner. Other Admins receive the peer Message. Other Trainers are silent. A Trainer may add only a package assigned to themselves, subject to [creation](../../backend/app/api/client_creation.py) and [purchase checks](../../backend/app/api/client_renewal_save.py). A later reassignment is a separate action.

| Purchase | Added by | Owner | Admin | Package Trainer | Client email |
| --- | --- | --- | --- | --- | --- |
| New client and first package | Owner | Saved | Message | Push | Welcome |
| New client and first package | Admin | Message | Saved for actor, Message for peers | Push | Welcome |
| New client and first package | Trainer | Push | Push | Saved | Welcome |
| Existing client, first package, extra package or renewal | Owner | Saved | Message | Push | Package details |
| Existing client, first package, extra package or renewal | Admin | Message | Saved for actor, Message for peers | Push | Package details |
| Existing client, first package, extra package or renewal | Trainer | Push | Push | Saved | Package details |

A Trainer adding an initial package as part of client creation triggers the combined client alert. A Trainer adding a purchase to an existing client triggers only the package alert. One purchase produces one Message per eligible reader, including the initial client and all generated bookings. Send one client email per eligible address through the existing path. A later purchase belongs to the Trainer on that purchase, even if another Trainer has an active package for the same client. Buying a package never triggers the low-credit reminder.

**Example for the Owner and Admin**

> **Package added · Amanda Lim**<br>
> 12 sessions · 90 days<br>
> 05/10/2026 – 02/01/2027<br>
> Added by Jamie Tan (Admin)<br>
> Package Trainer · Marcus Tan

**Example for the assigned Trainer**

> **Package assigned to you · Amanda Lim**<br>
> 12 sessions · 90 days<br>
> 05/10/2026 – 02/01/2027<br>
> Added by Jamie Tan (Admin)

Use “New client and package” for a combined creation. If Marcus adds his own purchase, management sees “Added by Marcus Tan (Trainer)” and “Package Trainer · Marcus Tan”. His copy says “You added this package”. Keep the original actor after a reassignment. Existing purchases use “Package added” for a subsequent purchase, including a renewal. A separate renewal label would require an explicit distinction from a second concurrent package.

#### Changes to existing packages

| Action | Actor | Owner | Admin | Affected Trainer |
| --- | --- | --- | --- | --- |
| Deactivate, delete upcoming sessions, do both together or reactivate | Owner | Saved | Message | Push |
| Same actions | Admin | Message | Saved for actor, Message for peers | Push |
| Same actions within own scope | Trainer | Message | Message | Saved |
| Undo eligible deletion | Owner | Saved | Message | Push to affected Trainers |
| Undo eligible deletion | Authorised Admin | Message | Saved for actor, Message for peers | Push to affected Trainers |
| Low-credit follow-up | Automatic | Push | Push | Message to current package Trainer, plus push unless they made the debit |
| Dismiss follow-up | Authorised reader | — | — | — |

Name the person who took each action. Include the affected count, validity and credit impact. A combined deletion has one eligible Undo for 24 hours that restores both the package and all deleted sessions. Ordinary reactivation does not restore deleted bookings. Undo remains restricted to eligible operations staff. Keep [existing scope checks](../../backend/app/api/package_action_review.py), including the purchase and remaining booking assignments. An affected cover Trainer receives only changes to their scheduled work. A Trainer cannot deactivate or delete sessions when another Trainer has unfinished bookings on that purchase. No package lifecycle email is added.

### D. Trainer management

These are **proposed** device alerts. “Authorised” below means the named permission is enabled. When the acting person qualifies, use the actor confirmation instead of a self-push.

| Change | Owner | Admin | Affected Trainer | Private lock-screen text |
| --- | --- | --- | --- | --- |
| Trainer created | Push | Push with Add and Edit Trainers | Welcome Message and invitation email | A Trainer account was created. |
| Routine profile details | Message | Message with Add and Edit Trainers | Push for edits by another staff member | Your Trainer profile changed. |
| Initial availability submitted | Push | Push with Manage Sessions and Schedules | Saved | A Trainer submitted availability. |
| Availability changed or cleared | Push | Push with Manage Sessions and Schedules | Saved | Trainer availability changed. Review scheduling. |
| Trainer permissions changed | Push | Push with Manage Trainer Permissions | Push | Trainer access changed. / Your permissions changed. |
| Session rates changed | Push | Push with Manage Trainer Rates | Push | Trainer rates changed. / Your session rates changed. |
| Deactivated with or without reassignment | Push | Push with Deactivate and Reactivate Trainers | No device alert to inactive account. Keep existing email. | A Trainer was deactivated. Review coverage. |
| Replacement work assigned | Combined above | Combined above | One Push per replacement Trainer | New sessions were assigned to you. |
| Reactivated | Push | Push with Deactivate and Reactivate Trainers | Message after next sign-in | A Trainer was reactivated. |
| Trainer authenticator reset | Push | Confirmation for authorised actor only | Private Message after sign-in and existing security email | A Trainer authenticator was reset. |

Use the management or personal version as appropriate. Show exact availability changes, unchanged bookings, named permissions enabled or disabled, rate categories changed and reassigned counts inside the authorised app. Never show rate values in notifications. Batch multiple session transfers into one summary per replacement, with links only to their new work. A newly invited or reactivated user has no assumed live device. Do not replay missed pushes at sign-in.

### E–H. Other staff, pay, catalogue and delivery

| Event | Owner | Admin | Trainer |
| --- | --- | --- | --- |
| Admin created, profile edited or reactivated | Message | Affected account only, Message | — |
| Admin permissions changed | Saved | Affected active account only, Push | — |
| Admin deactivated | Saved | — | — |
| Admin authenticator reset | Saved | Private Message after sign-in | — |
| Login email, password or authentication | Private account flow only | Private account flow only | Private account flow only |
| Remuneration approved | Message | Message with Manage Remuneration | Push for own approval only |
| Exercise, package template or content changed | Message | Message with Manage Exercise Library, Manage Package Catalogue or Manage Content, respectively | — |
| Staff-triggered email failed or uncertain | Push to initiator only | Push to initiator only | Push to initiator only |
| Automated reminder failed or uncertain | Message to Owner | — | — |
| Successful email, temporary retry, read, search, download or device consent | — | — | — |

Approve All gives management one batch summary and each Trainer a private result. Include the cycle, count and approver without financial amounts. For email problems, identify the intended communication and an authorised link. Distinguish failure from uncertainty and never automatically resend an uncertain delivery. Keep historical approval decisions private. Connection and maintenance feedback stays outside Messages.

### Verification before adopting this proposal

1. Run the same actions through the demo and the API as Owner, two Admins with different grants, package Trainer, temporary cover and an unrelated Trainer. Check both delivery and absence across Messages, blue banners, pushes, email and related links. Verify unchanged, denied, failed and replayed saves create nothing.
2. Exercise all six purchase rows, including two overlapping packages with different Trainers. Check the actor label and role, one Message per recipient, one client email per eligible address, no booking spam and no renewal reminder on creation. Test permission denial for a Trainer selecting another Trainer.
3. Check Trainer changes as the affected user, the acting manager, a second authorised manager and a manager without the grant. Revoke the grant before opening a link. Test stale sessions, revoked devices, multiple replacements, one aggregated transfer per replacement and first sign-in after reactivation.
4. Keep a second authorised screen open while replacing a plan. A silent reader must see fresh data without getting a Message or losing a draft. Test active and background windows, disconnection and reconnection.
5. Keep device permissions off by default for new roles and events. Test the actor exclusion, recipient lookup, per-role flags, service worker and real device delivery separately. The existing rollout checklist remains scoped to its original event registry.

## Approved session wording

The remaining sections describe the current implementation and previously approved copy. Proposed additions are marked separately. See [verified differences](#findings-before-enabling-delivery) for gaps between the API, demo and proposed policy.

The [direct transfer flow](#direct-booking-transfer) keeps the previous Trainer’s receipt private.

| Action | Banner |
| --- | --- |
| Booking edit | Session updated. |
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

For a previously undated session, keep the private undated notice. Keep the outgoing Trainer’s receipt separate from the full update. The incoming Trainer and operations need distinct wording for their respective views. Keep the actor’s View message shortcut. A booking transfer has no Undo.

| Optional push recipient | Title | Body |
| --- | --- | --- |
| Incoming Trainer | New session assigned | Open Fitfinity to view your updated schedule. |
| Outgoing Trainer | Session reassigned | A session has been removed from your schedule. |

## Trainer and Admin approvals

All [staff permissions](../business-rules.md#br-003) use allow or block. No new approval request, reviewer banner or approval push follows a disabled action. A stale submission shows a permission error and leaves the record unchanged. An allowed save uses the event for the actual change. Older private decisions retain their original audience. Remuneration approval remains a separate event.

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
| Trainer creates a client without a package | New client · Amanda Lim | Package pending<br>Created by Marcus Tan |
| Owner or Admin sees a new client with a package | New client · Amanda Lim | Trainer · Marcus Tan<br>12 sessions · 90 days<br>Created by Jamie Tan |
| Assigned Trainer | New client assigned · Amanda Lim | 12 sessions · 90 days<br>Assigned by Jamie Tan |
| Package added | Package added · Amanda Lim | 12 sessions · 90 days<br>05/10/2026 – 02/01/2027<br>Added by Jamie Tan |
| Owner or Admin sees a reassignment | Trainer reassigned · Amanda Lim | Marcus Tan → Evelyn Tan<br>8 upcoming sessions<br>Reassigned by Chau |
| Weekly schedule changed | Weekly schedule updated · Amanda Lim | Monday · 18:00–19:00<br>→ Wednesday · 19:00–20:00<br>Updated by Jamie Tan |
| Package deactivated | Package deactivated · Amanda Lim | 8 upcoming sessions deleted.<br>Credits and expiry remain unchanged.<br>Deactivated by Chau |
| Package reactivated | Package reactivated · Amanda Lim | Credits and expiry remain unchanged.<br>Deleted sessions were not restored.<br>Reactivated by Chau |

| Optional push event | Title | Body |
| --- | --- | --- |
| Trainer creates a client, with or without a package | New client | A trainer added a client. Open Fitfinity to review. |
| New assignment | New client assigned | Open Fitfinity to view your new client. |
| Assignment removed | Client reassigned | A client has been removed from your assignments. |
| Package added | New package added | Open Fitfinity to view your updated schedule. |
| Schedule changed | Schedule updated | Your upcoming sessions have changed. |
| Client deactivated | Client deactivated | Your client assignments have changed. |
| Package deactivated | Package deactivated | Your upcoming sessions have changed. |

Ordinary profile edits, notes and health forms have no device push.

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
| Affected Trainer, either approval path | Remuneration approved | {start} – {end}<br>{sessions} completed sessions<br>Approved by {approver} | Remuneration · {YYYY-MM} |
| Management, individual approval | Remuneration approved · {trainer} | {start} – {end}<br>{sessions} completed sessions<br>Approved by {approver} | Remuneration · {YYYY-MM} |
| Management, Approve All | Remuneration approved | {start} – {end}<br>{count} trainers · {sessions} completed sessions<br>Approved by {approver} | View Remuneration |

Owners see management notices. Admins need Manage Trainer Rates for rates and Manage Remuneration for approvals. Approve All creates one consolidated management message for the batch and one private message for each approved Trainer. Each Trainer sees only their own result. Preserve the original actor and prevent duplicate notifications on recovery or retry.

| Optional push to the affected Trainer only | Body |
| --- | --- |
| Session rates updated | Open Fitfinity to view your new rates. |
| Remuneration approved | Your remuneration is ready to view. |

## Account, permissions and security

See [current channels](#channels-by-recipient) and [coverage gaps](#findings-before-enabling-delivery). Private security emails use the transactional queue. Device push is disabled by default.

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

**Additional security copy for review only.** The registry supports permissions. Login email and password changes use private security emails and have no matching push event yet.

| Optional push to the affected active account only | Body |
| --- | --- |
| Permissions updated | Sign in to Fitfinity to review your access. |
| Login email updated | Your login email has been changed. |
| Password changed | Your Fitfinity password has been changed. |

Apply the [device controls](#device-controls) even when a change forces sign-out. Skip revoked or detached devices. Never replay on sign-in. Exclude credentials, codes and email addresses from lock screens. No push for deactivated accounts, routine profile edits, successful logins or daily verification.

## Approved email templates

Use the OneFitfinity wordmark, pink-to-purple top rule, dark title, lavender detail rows and quiet footer from the session summary. The [SES renderer](../../backend/app/email_templates.py) escapes all dynamic text and preserves the frozen plain-text alternative. [Cognito](../../backend/infrastructure/cognito.json) serves the invitation and a shared verification-code template for password recovery and address verification. The Trainer address challenge uses SES. Keep credentials out of subjects, logs, Messages and push.

The numbered flows below are joined by the Owner or authorized Admin authenticator reset notice and the explicit progress report email. The package update renderer remains available without a separate automatic send trigger. Styling does not add delivery events.

### Staff email

**1. Your OneFitfinity staff account** · First Owner, new Admin or new Trainer

Use the shared [Cognito invitation](../../backend/infrastructure/cognito.json). Show the credentials on separate lines and make the portal and role names links.

> Welcome to OneFitfinity! Sign in within 7 days.
>
> **Email**<br>
> {email}
>
> **Temporary password**<br>
> {temporary password}
>
> Already use Microsoft Authenticator? Go to **Step 1 — Sign in**.
>
> Otherwise, install Microsoft Authenticator, review the privacy notice and tap **Skip** if asked to sign in to Microsoft.
>
> **Step 1 — Sign in**
>
> **Open Staff Portal** and enter the email above. Copy the temporary password into **Password** and tap **Sign In**. Choose a new password with 15–128 characters and no spaces.
>
> **Step 2 — Add your account**
>
> Copy the setup key from the portal. In Microsoft Authenticator, tap **+ → Other account → Enter code manually**.
>
> - **Account name** — Choose any name you’ll recognise, such as OneFitfinity.
> - **Secret key** — Paste the setup key from the portal.
>
> Tap **Finish** or **Save**.
>
> **Step 3 — Verify**
>
> Return to the portal, enter the current 6-digit code and tap **Verify**. Use this same entry for sign-in and daily verification. Keep one entry per email address.
>
> Keep this email private.
>
> **Step 4 — Enable notifications**
>
> On iPhone or iPad, open your role link in Safari → Share → Add to Home Screen. Open the app from your Home Screen and sign in.
>
> Fitfinity Owner · Fitfinity Admin · Fitfinity Trainer
>
> On Android, you can also install the app from Chrome → Install app.
>
> Tap your profile icon at the top right → **Enable notifications** → **Allow**.

Display the code on its own line for recovery and verification. Keep verification at the proposed address separate from the security alert at the previous verified address. Notify only the affected account after a confirmed change.

| Event and recipient | Subject | Body |
| --- | --- | --- |
| 2. Password reset request, verified address | Your OneFitfinity verification code | Enter this code in OneFitfinity to continue.<br><br>**{code}**<br><br>Keep this code private. If you didn’t request it, ignore this email. |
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
- The [foreground listener](../../src/hooks/useMessageAlerts.js) uses a single authenticated WebSocket per visible staff window. Incoming signals contain only `messages`. The API reads new authorized IDs using a session-bound snapshot cursor. The first snapshot suppresses old history. Reconnect catches up after interruptions. There is no 15-second inbox poll.
- The blue “New message received.” banner offers **View message**. Signals invalidate retained reads for this login. Refresh the visible data without navigating or replacing active drafts. After editing, recheck access and refresh. An unrelated staff member receives no signal. Profile and coaching-note changes reach distinct active package Trainers with remaining credits. Temporary cover alone does not qualify.
- A failed signal cannot undo a committed message. Manual inbox access and existing page freshness checks remain available. The delivery path is best effort and requires [separate activation](../deployment/workflows/index.md#live-inbox-and-device-alerts).

## Channels by recipient

An [email](../deployment/email.md#events) goes to an address. A Message belongs to an authorized staff inbox. A push goes to an authorized device. Action banners confirm local changes. A blue banner links to a new Message on any signed-in screen. A share sheet hands files to a chosen app and does not confirm receipt. None of these channels implies the others succeeded.

| Recipient | Email implemented in source | Messages today | Device push when enabled |
| --- | --- | --- | --- |
| Client | Welcome with first package, later purchase, day-before training reminder, acknowledgement and explicitly requested progress report | None. A client has no staff login. | None. There is no client account to bind to a device. |
| Admin | Invitation, password recovery and verification at the proposed address | Ordinary shared operational notices. Rate and pay notices require their respective grants. Other Admins’ requests remain private. | Eligible attendance and renewal alerts, own active access changes, historical decisions and own sending problems |
| Trainer | Invitation, password recovery, verification at the proposed address and account deactivation | Own requests, affected work, private email changes, pay and rate notices | Own outcomes and changes to work, active permissions, renewals, pay, rates and own sending problems |
| Owner | Password recovery and verification at the proposed address | Operational receipts, review requests, outcomes and financial notices. No copy of private Trainer verification. | Trainer-created clients, eligible attendance and renewal alerts, historical reviews and own sending problems |

### Email triggers and exclusions

| Event | Delivery path and recipient | Exclusions and limitations |
| --- | --- | --- |
| [First Owner setup](../deployment/master-script/index.md#first-owner-invitation) | An authorized operator releases the shared Cognito invitation after verifying the first Owner link. | Linking alone sends no email. Never send an initial invitation to a confirmed Owner. |
| [Admin creation](../../backend/app/api/staff.py) or [Trainer creation](../../backend/app/api/trainer_creation.py) | Cognito setup invitation to the new staff account when invitations are enabled | A disabled action creates no invitation. Do not resend an uncertain invitation on retry. |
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

The first Owner, Admins and Trainers use the same Cognito invitation, including the portal link, temporary credentials, Microsoft Authenticator instructions and optional role-specific installation links. Each account sets up one entry.

The transactional paths depend on configuration, eligible addresses and a running dispatcher. A queued record or provider acceptance cannot establish inbox receipt. Follow [mail preflight](../deployment/email.md#developer-walkthrough-mail-preflight) to check the current sandbox, schedule and backlog before promising delivery. The existing email queue can contain older items. Never use it as a device push queue or enable it as a way to test push.

There is no automatic client email for a schedule edit, transfer, postponement, renewal threshold, health form, birthday, plan save or new recording. A new trigger needs a separate decision. Staff do not automatically get client email copies.

## What the person using the app sees

The [banner](../../src/components/NotificationProvider.jsx) displays one result at a time. Success, warning and information normally disappear after six seconds. Mouse hover and keyboard focus pause dismissal. Holding a tap or click pauses the remaining time. Release or cancellation resumes it, including outside the banner. An error has no timer. A newer result can replace any of them. A banner cannot substitute for a notice someone needs after they leave the page.

**View message** is available on a signed-in session booking edit, time or Trainer change, or postponement when the operation returns an inbox ID for the actor. The shortcut uses normal navigation and the existing authorized inbox reader. It never guesses from a title, an unread count or the newest row. Closing a loaded message uses the normal personal read receipt. Dismissing or replacing a banner does nothing to that receipt. A password reset, error or ordinary save without a receipt has no shortcut. The new control creates no message, email or push.

| Surface | Feedback in the current code | Assessment |
| --- | --- | --- |
| [Password recovery](../../src/features/account/SignInPage.jsx) | After a confirmed reset, show “Password reset. Sign in with your new password.” once in the success banner above sign-in. | Show the recovery request response in the information banner. No password, code or email address in the banner. |
| [Sessions](../../src/features/sessions/SessionDetailsRoute.jsx) | Banners for edits, plans, videos, Personal Notes, summaries, signatures, acknowledgement, changes and postponements | Keep immediate confirmations local. Differentiate submitted requests and applied work. |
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
| Historical Admin request and outcome | Originator only | — | Active Owners |
| Historical Trainer schedule request | Shared | Requester, no proposed replacement | Active Owners |
| Historical Trainer withdrawal | Shared | Requester | Active Owners |
| Historical Trainer decision | Shared, decision actor also direct | Original Trainer plus replacement only if approved | Active Owners |
| Admin permissions changed | Affected Admin only | — | Private Owner receipt |
| Trainer created | Shared | New Trainer, separate copy | Active Owners |
| Trainer details or permissions changed | Shared | Affected Trainer | Active Owners |
| Trainer changes availability directly | Shared | Submitting Trainer | Active Owners |
| Trainer deactivated with reassignment | Shared status | Replacement per reassigned session | Active Owners get status |
| Trainer reactivated | Shared status | — | Active Owners |
| Trainer email change | No private copy | Affected Trainer only | No private copy |
| Trainer rates changed | Shared with Manage Trainer Rates only | Affected Trainer | Active Owners |
| Remuneration approved, individually or in bulk | Shared with Manage Remuneration only | Each approved Trainer sees their own result | Active Owners |
| Trainer creates client without a package | Shared | — | Active Owners |
| Owner or Admin creates client without a package | — | — | — |
| Client created with a package | Shared | Assigned Trainer, separate copy | Active Owners |
| Client contact, details or coaching notes edited | Shared | All current package Trainers | Active Owners |
| Client moved between Trainers | Shared | Previous, incoming and affected purchase or booking Trainers | Active Owners |
| Client deactivated | Shared | Assigned Trainer, separate copy | Active Owners |
| Client reactivated | Status update | Assigned Trainer | Status update |
| Fixed weekly schedule applied | Shared | Assigned Trainer | Active Owners |
| Package added by operations | Shared | Package Trainer | Active Owners |
| Package added by Trainer or restored | Shared | Purchase Trainer | Active Owners |
| Package deactivated or future sessions deleted | Shared, actor also direct | Purchase and affected session Trainers | Active Owners |
| Eligible [renewal threshold](#renewal-follow-ups) reached | Shared | Package Trainer | Active Owners |
| Direct booking edit in Session Overview | Shared, actor also direct | Assigned Trainer gets the update. Previous Trainer gets a [private removal](#direct-booking-transfer) on transfer only. | Active Owners |
| Applied Trainer change or postponement | Shared | Actor and resulting Trainer as applicable | Active Owners |
| Session recording changes, Personal Notes, session summary or session WhatsApp opening | No message | No message | No message |
| Exercise plan saved, cleared or copied through the API | — | — | — |
| Undo upcoming session deletion | Prior recipients and actor, shared where applicable | Prior recipients and actor | Prior recipients and actor |
| Progress report action recorded | Shared | Trainer referenced by the client record | Active Owners |
| Explicit legacy session handoff | — | — | — |
| Catalogue package | Active Admins direct | — | Active Owners |
| Exercise library or content | Shared, library actor also direct | — | Active Owners |
| Individual signature only | — | — | — |
| Completed, Late / No-show or corrected | Shared | Session Trainer | Active Owners |
| Assessment, form import or export | — | — | — |
| Terminal email failure or unknown outcome | Initiator only | Initiator only | Initiator only |
| Device share or download | — | — | — |
| Personal Owner profile, password, MFA or login | — | — | — |
| Preview, upload preparation, search, read state or dismissal | — | — | — |

Only applied changes trigger new operational notices. An acknowledgement can trigger the renewal row. A Trainer email notice is private even when another staff member initiates the change. Private verification, invitations, termination, client welcome, package and session emails use other channels. A report email goes to reviewed recipients. No staff push may be inferred from a client email.

### Direct booking transfer

When an Owner or authorized Admin changes one session’s Trainer in Session Overview, the [booking save](../../backend/app/api/session_booking_save.py) writes two separate messages in the same transaction.

| Reader | Message | Available actions |
| --- | --- | --- |
| Owner or authorized Admin | Session reassigned, client, new time and previous → incoming Trainer | The actor’s View message opens this update. |
| Incoming Trainer | Session assigned, client, new time and who assigned it | Links follow the current permissions. |
| Outgoing Trainer with an active profile and login | **Session reassigned** with the previous slot and “This session is no longer assigned to you.” An undated booking says “An open session is no longer assigned to you.” | Read or flag in Sessions. No client, purchase, session or Trainer link, replacement details, new slot or Undo. |

A date or time change alone keeps the ordinary update. An unchanged save, a rejected proposal or a failed transaction sends no removal. Repeating the same command returns the original receipt. Historical Trainer requests keep their separate decision notices. The [demo](../../src/services/sessionService.js) follows the same recipient rules. This applies to future transfers only. No email is sent. Optional device alerts use separate assignment and removal wording.

## Event map

| Event | Audience | Action and end state | Source |
| --- | --- | --- | --- |
| Historical Admin proposal or decision | Originating Admin and active Owners | Retain the original private decision. Private payload stays outside notice text. | admin_supervision.py, admin_requests.py |
| Trainer email reservation or correction | Affected Trainer only | Read the private request, replacement or completion notice. Verification lives on the profile. | email_changes.py, ../email_notices.py |
| Trainer created | Operations and new Trainer, separate copies | The welcome asks for missing availability. The profile remains Pending until first sign-in and a saved slot. Invitations are separate. | trainer_creation.py |
| Trainer details or permission edit | Operations and affected Trainer | View the permitted profile. | trainer_details.py, trainer_approvals.py |
| Trainer rates | Owners, Admins with Manage Trainer Rates and affected Trainer | Review permitted rate details. | trainer_rates.py |
| Availability changed | Operations and submitting Trainer | A direct save replaces time slots. Existing bookings keep their times. | trainer_availability.py |
| Trainer deactivation, replacement or return | Operations for status, replacement Trainers for reassigned work | Review affected assignments. Reactivation is a separate status change. | trainer_deactivation_save.py, trainer_reactivation.py |
| Client created with a package or assigned | Operations and affected Trainers | Review setup on the profile. Assignment alone does not imply Active status. | client_creation.py, client_assignment_save.py |
| Client contact, personal detail or coaching note edit | Operations and all current package Trainers | Coaching notes use a generic notice without the note text. | client_details.py, client_notes.py |
| Client deactivated | Operations and assigned active Trainer | Separate retention and assignment notices. | client_deactivation.py |
| Client reactivated | Assigned active Trainer and a status notice for the Owner in the tested restoration | Review restored client. | client_reactivation_save.py, session_mutation_journal.py |
| Purchase or reactivation | Operations and purchase Trainer | A purchase identifies the person adding the package. Reactivation keeps the existing credit and expiry rules. | client_renewal_save.py, package_reactivation_save.py, package_notice.py |
| Package deactivation or upcoming session deletion | Operations and affected staff | One message covers every session deleted together. Undo lasts 24 hours and reverses any simultaneous deactivation. | package_action_save.py, package_action_undo.py, package_notice.py |
| Low remaining credit | Operations and relevant Trainer | View renewals, dismiss when permitted, or renew. Reminder history remains. | session_acknowledgements.py, client_creation.py, renewal_dismissal.py |
| Weekly schedule | Operations and assigned Trainer | Show previous and new weekly slots after a committed change. | client_weekly_schedule_save.py |
| Booking, change or postponement | Operations and affected staff | A direct transfer gives the outgoing Trainer a separate removal. A proposed replacement sees no details before approval. | session_booking_save.py, session_changes.py, session_postponement.py |
| Decision or cancellation | Operations and concerned staff | Read final decision. No repeat resolution of a closed request. | request_resolution.py, request_cancellation.py |
| Booking changes | Recipients with current scope | Booking alerts continue without Undo. | session_mutation_journal.py, session_acknowledgements.py |
| Recording change, Personal Notes, client-facing summary or session handoff | No inbox notice | Keep local feedback and private history. | session_media.py, session_outcomes.py, session_summaries.py, session_handoffs.py |
| Completion, Late / No-show or correction | Operations and session Trainer | One attendance Message. An eligible debit may also trigger a separate renewal. | session_acknowledgements.py |
| Remuneration approval | Owners, Admins with Manage Remuneration and relevant Trainer | Review authorized cycle. Admin visibility requires Manage Remuneration. | remuneration.py |
| Package setup, exercise library and content edits | Active operations users with writer-specific actor copies | View the related record when permitted. | packages.py, exercise_library.py, content.py |

### Email reservations and delivery receipts

Each managed Trainer email reservation ID also identifies its private message. A retry cannot duplicate the notice. Missing receipts for older pending requests are restored at successful Trainer sign-in. Reading a notice never retrieves the pending address, sends a code or changes login. Superseded and completed states retire the unread reminder. Owner and Admin address changes use My Profile without a Trainer inbox notice.

Personal profile changes, authentication and outgoing delivery receipts have separate paths. Report queueing does not confirm delivery. Completion email and a conditional renewal reminder are distinct from a routine staff completion message. Device push requires an enabled policy and device consent. Incoming messages use WebSocket wakeups while connected.

## Operation inventory

The [API inventory](../api-contract/index.md) covers every HTTP operation. Every POST is listed once below. The count includes previews, auth, transfer preparation and read receipts. A route may have more than one outcome. GETs cover reads, reviews, recovery, downloads, authentication and health. Opening a page, checking a receipt or replaying a command should never create another business alert. A recovered private verification notice concerns the existing request.

Operations means eligible Owners and ordinary Admin visibility. Private and financial exceptions apply. Email entries describe conditional routes with configuration, recipient and authorization requirements. “None” means no direct outbound email found on that path. The final recommendation column contains proposals only.

| POST route | Event | Current staff inbox | Current email | Recommendation for review | Source |
| --- | --- | --- | --- | --- | --- |
| `/api/admin-profile/email-change` | Start Admin email change | Private profile flow | Private verification flow | Review security alert to prior contact separately | [email_changes](../../backend/app/api/email_changes.py) |
| `/api/admin-requests/{identity}/decision` | Admin decision | Originating Admin and Owners | None | Decision to requester | [admin_requests](../../backend/app/api/admin_requests.py), [admin_supervision](../../backend/app/api/admin_supervision.py) |
| `/api/assessments/{assessment_id}/revisions` | Assessment creation or revision | No dedicated notice | None | Keep draft and answers private | [assessments](../../backend/app/api/assessments.py) |
| `/api/client-onboarding/matches` | Match trainers | Preview only | None | No push | [client_matching](../../backend/app/api/client_matching.py) |
| `/api/clients` | Create client | Operations for Trainer-created clients. With a package, operations and the assigned Trainer. No renewal reminder on creation | Welcome only with an initial purchase | Owner and Admin for Trainer-created clients, assigned Trainer for new work | [client_creation](../../backend/app/api/client_creation.py) |
| `/api/clients/{client_id}/deactivation` | Deactivate client | Operations and assigned Trainer | None | Assignment removed, no detail link after lost access | [client_deactivation](../../backend/app/api/client_deactivation.py) |
| `/api/clients/{client_id}/notes` | Edit coaching notes | Operations and assigned Trainer get generic notice | None | No push and never include note text | [client_notes](../../backend/app/api/client_notes.py), [client_details](../../backend/app/api/client_details.py) |
| `/api/clients/{client_id}/packages` | Add client package | Operations and the purchase Trainer | Client package notice | Distinguish the actor and the package Trainer. A Trainer can only purchase for themselves | [client_renewal_save](../../backend/app/api/client_renewal_save.py) |
| `/api/clients/{client_id}/packages/{purchase_id}/reactivation` | Reactivate package | Operations and relevant Trainer | None | Only changed work | [package_reactivation_save](../../backend/app/api/package_reactivation_save.py), [package_notice](../../backend/app/api/package_notice.py) |
| `/api/clients/{client_id}/packages/{purchase_id}/reactivation-review` | Check package reactivation | Preview only | None | No push | [package_reactivation_save](../../backend/app/api/package_reactivation_save.py) |
| `/api/clients/{client_id}/personal-details` | Edit client details | Operations and assigned Trainer | None | No push | [client_details](../../backend/app/api/client_details.py) |
| `/api/clients/{client_id}/purchases/{purchase_id}/actions` | Deactivate package or delete upcoming sessions | Operations and affected staff, plus closed requests | None | Consolidate schedule impact per recipient | [package_action_save](../../backend/app/api/package_action_save.py), [package_notice](../../backend/app/api/package_notice.py) |
| `/api/clients/{client_id}/reactivation` | Reactivate client | Assigned Trainer plus Owner via the change journal | None | Consolidate restored work | [client_reactivation_save](../../backend/app/api/client_reactivation_save.py), [session_mutation_journal](../../backend/app/api/session_mutation_journal.py) |
| `/api/clients/{client_id}/reactivation-review` | Review reactivation | Preview only | None | No push | [client_reactivation](../../backend/app/api/client_reactivation.py) |
| `/api/clients/{client_id}/renewal-matches` | Find renewal matches | Preview only | None | No push | [client_renewal](../../backend/app/api/client_renewal.py) |
| `/api/clients/{client_id}/report-actions` | Record progress export or handoff | Operations and current client Trainer | None | No push or delivery claim | [session_reports](../../backend/app/api/session_reports.py) |
| `/api/clients/{client_id}/trainer-assignment` | Reassign client | Operations and affected Trainers | None | Notify old and new Trainer safely | [client_assignment_save](../../backend/app/api/client_assignment_save.py) |
| `/api/clients/{client_id}/weekly-schedule` | Change weekly schedule | Operations and assigned Trainer | None | Affected staff after commit | [client_weekly_schedule_save](../../backend/app/api/client_weekly_schedule_save.py) |
| `/api/clients/{client_id}/weekly-schedule-review` | Review weekly change | Preview only | None | No push | [client_weekly_schedule](../../backend/app/api/client_weekly_schedule.py) |
| `/api/content` | Edit content | Operations | None | No push | [content](../../backend/app/api/content.py) |
| `/api/exercise-library/save-intents` | Reserve or upload library media | Preparation only | None | No push | [exercise_library](../../backend/app/api/exercise_library.py) |
| `/api/exercise-library/save-intents/{key}/commit` | Commit library edit | Operations | None | No push | [exercise_library](../../backend/app/api/exercise_library.py) |
| `/api/exercise-library/save-intents/{key}/upload` | Reserve or upload library media | Preparation only | None | No push | [exercise_library](../../backend/app/api/exercise_library.py) |
| `/api/portal/socket` | Connect to live inbox | None | None | Single-use ticket for this login | [device alerts](../../backend/app/api/device_alerts.py) |
| `/api/portal/device` | Enable device alerts | None | None | Link only this login after browser opt-in | [device alerts](../../backend/app/api/device_alerts.py) |
| `/api/portal/device/remove` | Disable device alerts | None | None | Remove only the current binding | [device alerts](../../backend/app/api/device_alerts.py) |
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
| `/api/report-email` | Queue report email | Private final failure or unknown outcome for the initiating staff member | Explicit email queue | Flag final failure or unknown to sender | [report_email](../../backend/app/api/report_email.py), [email_delivery](../../backend/app/email_delivery.py) |
| `/api/report-email/review` | Review report email | Preview only | None | No push | [report_email](../../backend/app/api/report_email.py) |
| `/api/report-sharing` | Authorize PDF sharing | No delivery claim. Check Manage Sessions and Schedules for Admins | None | No push | [report_sharing](../../backend/app/api/report_sharing.py) |
| `/api/report-sharing/review` | Review sharing | Preview only | None | No push | [report_sharing](../../backend/app/api/report_sharing.py) |
| `/api/requests/{request_id}/cancel` | Cancel request | Operations and cancelling Trainer | None | Withdraw stale request alert | [request_cancellation](../../backend/app/api/request_cancellation.py) |
| `/api/requests/{request_id}/resolve` | Decide Trainer request | Operations and affected staff | None | Decision to requester, replacement only if applied | [request_resolution](../../backend/app/api/request_resolution.py) |
| `/api/session-media/intents` | Reserve or upload video | Preparation only | None | No push | [session_media](../../backend/app/api/session_media.py) |
| `/api/session-media/intents/{key}/commit` | Commit or remove video | No message or Undo | None | No push or playback link | [session_media](../../backend/app/api/session_media.py) |
| `/api/session-media/intents/{key}/upload` | Reserve or upload video | Preparation only | None | No push | [session_media](../../backend/app/api/session_media.py) |
| `/api/sessions/{session_id}/acknowledgement` | Complete or acknowledge session | One attendance Message for operations and the session Trainer | Client completion, Late / No-show or correction receipt | Separate renewal for the package Trainer and operations at the threshold | [session_acknowledgements](../../backend/app/api/session_acknowledgements.py) |
| `/api/sessions/{session_id}/booking` | Edit date, time or assigned Trainer | Operations, actor and resulting Trainer. Private removal for the outgoing Trainer on transfer. | None | Separate receipts in the same transaction | [session_booking_save](../../backend/app/api/session_booking_save.py) |
| `/api/sessions/{session_id}/copy-plan` | Copy plan | No direct inbox notice or Undo | None | Session Trainer only, no push | [session_plans](../../backend/app/api/session_plans.py) |
| `/api/sessions/{session_id}/handoff` | Record explicit legacy handoff | No message or Undo | None | No push or delivery claim | [session_handoffs](../../backend/app/api/session_handoffs.py) |
| `/api/sessions/{session_id}/outcome` | Personal Notes and previously recorded measurements | No Message or Undo | None | Keep note text private | [session_outcomes](../../backend/app/api/session_outcomes.py) |
| `/api/sessions/{session_id}/plan` | Save or clear the plan | No direct inbox notice or Undo | None | Session Trainer only, no push | [session_plans](../../backend/app/api/session_plans.py) |
| `/api/sessions/{session_id}/postponement` | Postpone session | Operations and relevant staff | None | Affected staff after commit | [session_postponement](../../backend/app/api/session_postponement.py) |
| `/api/sessions/{session_id}/sign-offs` | Save individual signature | No dedicated notice | None | No push per signature | [session_signoffs](../../backend/app/api/session_signoffs.py) |
| `/api/sessions/{session_id}/summary` | Save client-facing summary | No Message or Undo | None | Local feedback only | [session_summaries](../../backend/app/api/session_summaries.py) |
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
| `/auth/authenticator/reset` | Owner resets an Admin or Trainer, or an authorised Admin resets a Trainer | Caller sees confirmation | Linked staff email receives a reset-started security notice | No codes, secrets or reset links | [recovery](../../backend/app/auth/recovery.py) |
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
6. **Session work stays quiet.** Recording changes, Personal Notes, client summaries and opening WhatsApp for a session create no inbox item, email, push or Undo. Keep local feedback for the person saving. Booking changes and completion retain their own alerts.
7. **Visibility and delivery are different.** An Admin may see older ordinary Owner notices. A newly added Admin must never receive historical pushes. The [device binding](../../src/hooks/useMessageAlerts.js) and [service worker](../../public/sw.js) support push and notification clicks. A supported event still needs an enabled role, valid binding and device consent.
8. **Unchanged submissions.** [Trainer permissions](../../backend/app/api/trainer_approvals.py) and [rates](../../backend/app/api/trainer_rates.py) can write Messages even when their push comparison finds no change. [Admin permission edits](../../backend/app/api/admin_management.py) check for a change before writing a Message. [Availability](../../backend/app/api/trainer_availability.py) rejects unchanged slots. Compare effective values before creating notices.
9. **Transport needs a separate check.** The [API runs inside a VPC](../../backend/infrastructure/hosting_design.py). Outbound access to the required browser push service hosts is unverified. [Email dispatch](../deployment/email.md) drains pending work on a schedule, which would violate the no-backlog requirement for push. Keep email retry processing separate from immediate push delivery.

### Verified routing differences

| Area | Evidence in PR #250 | Follow-up before rollout of the proposed rules |
| --- | --- | --- |
| Plans | [API](../../backend/app/api/session_plans.py) writes history and a receipt only. [Demo](../../src/services/sessionService.js) uses the [shared edit writer](../../src/services/editMessage.js) for both save and copy. [Demo tests](../../src/services/editMessage.test.js) check the Trainer selector without excluding management. | Send only to the assigned session Trainer. Check Owner and Admin absence for creation, edit, copy and clearing. |
| Client management | [Client creation](../../backend/app/api/client_creation.py) sends operations a notice for a Trainer-created client even without a package. Owner or Admin creation without a purchase currently sends none. Admins see ordinary Owner receipts. The current `client_created` push allows Owners only. | For Admin parity, change both [allowed roles](../../backend/app/alerts.py) and [shared recipient selection](../../backend/app/push_delivery.py) before any policy update. Test one combined creation with and without a package. |
| Purchases | New-client notices use “Created by” or “Assigned by”. [Later purchases](../../backend/app/api/client_renewal_save.py) already use “Added by” with the actor name. Only the package Trainer is eligible for `package` push. Self-push is suppressed. | Show the actor’s role and the assigned Trainer separately. Add management routing for Trainer purchases of existing clients. Never send both purchase and creation pushes for one action. |
| Trainer management | Creation, profile, availability and reactivation currently have no dedicated push. Deactivation [stages individual replacement assignments](../../backend/app/api/trainer_deactivation_save.py). Existing rate and access pushes target affected staff. | Add scoped management events and replacement summaries. A permission flag alone cannot create a recipient or a new event. Recheck grants on read and delivery. |
| Inbox copy | The [inbox projection](../../backend/app/api/messages.py) rewrites Trainer rate and permission text, even if a writer supplies more detail. The [session journal](../../backend/app/api/session_mutation_journal.py) can fall back to “The change was saved.” | Preserve safe changes through writing and projection. Do not infer historical changes from today’s record. |
| Progress and email | [Progress report actions](../../backend/app/api/session_reports.py) currently create a Message. [Terminal email notices](../../backend/app/email_delivery.py) require an active initiator. Scheduled reminders have none. | Retain progress history silently. Propose Owner oversight for terminal automated mail problems without disclosing the address. |
| Refresh | [Socket routing](../../backend/app/message_socket.py) depends on visible Message IDs. The [foreground listener](../../src/hooks/useMessageAlerts.js) refreshes on incoming Messages. | Separately invalidate authorised silent views without inventing Messages, replaying a write or clearing drafts. |

## Device alerts

Flags default to off. Check the deployed policy separately. The [event registry](../../backend/app/alerts.py) defines supported events and recipients. A dash means leave the role off. Each cell describes only users with access to that event. Suppress alerts to the person who just performed the action, except private dispatch problems that require their attention. A package Undo that changes assigned work may trigger a schedule alert. A routine local save alone does not warrant a device alert.

| Event | Admin | Trainer | Owner |
| --- | --- | --- | --- |
| Decision or conflict closes a request | Originating Admin | Requesting Trainer | — |
| Requester withdraws a request | — | — | — |
| Trainer adds a client with or without a package (`client_created`) | — | — | Active Owners |
| Client assigned, transferred, removed or restored | — | Affected Trainers | — |
| Booking, time, assignment, weekly schedule, postponement, cancellation or Undo changes work | — | Trainers gaining or losing sessions | — |
| New or renewed package | — | Purchase Trainer | — |
| Package reaches its renewal threshold | Eligible renewal staff | Current package Trainer | Eligible renewal staff |
| Access or permissions changed | Affected active Admin | Affected active Trainer | — |
| Sending failed or delivery outcome unknown | Initiator | Initiator | Initiator |
| Session completed (`session_completed`) | Active Admins | — | Active Owners |
| Late / No-show (`session_no_show`) | Active Admins | — | Active Owners |
| Attendance corrected (`session_corrected`) | Active Admins | — | Active Owners |
| Remuneration approved | — | Relevant Trainer | — |
| Rate changed | — | Relevant Trainer | — |

An accepted attendance change creates one Message with the event title, client, scheduled slot and session Trainer. Corrections state that Late / No-show changed to Completed. Owners and the assigned session Trainer receive inbox receipts. Admins see the Owner copy with their own read status. The actor gets no push. Keep client and Trainer names out of the device alert. An idempotent retry creates no additional Message, push or credit debit. The renewal notice is separate and follows the package Trainer. Attendance has no Undo. [Enable the three delivery flags after rollout](../deployment/workflows/index.md#attendance-alerts).

A transfer needs a minimal removal alert for the outgoing Trainer with no client name or link to revoked records. Tell a proposed replacement only after approval. Combine a new package and its bookings into one alert per affected recipient. The current package Trainer handles renewal follow-up for that package. A renewal suppresses the old reminder. Keep full details inside the authorized app.

A permission change only alerts a still-active account. Disable delivery to a deactivated account immediately. No alert for merely opening a record, a signature alone, private notes, health form contents, a file download or a share sheet handoff. A failed email and an uncertain email need different private feedback. A queued email is not proof of delivery.

## Device controls

- Support Admin, Trainer and Owner through one event registry. Give each event independent server-controlled flags for each role. Keep missing flags off. Use a single global stop control. No user-facing event preferences. Leave existing Messages, business approvals and email independent.
- Calculate the authorized recipients of the actual change first. A flag can narrow delivery only. Never send a private Trainer message to all Trainers or a financial message to an Admin without the corresponding grant. Separate the actor, the person affected and eligible reviewers. Decide the push flags for each after role review.
- Let a user opt in through the platform's permission prompt following an explicit gesture. Native browser and device settings govern revocation. Do not prompt on every visit or provide an in-app preference matrix. A denied device still has its regular Messages.
- Capture active opted-in bindings at commit and recheck login, authorization and policy before sending. A revoked session cannot receive a new push. The browser verifies the binding and expiry. A signed-in user can receive both a device notification and an in-app banner while using the app.
- Use a five-minute provider delivery window for permission, review, approval, rejection, session assignment or removal, schedule and final email problem alerts. Other events use zero retention. The application has no replay queue. Providers control actual delivery and may discard a notification or deliver an accepted one after a later access change.
- Use **Enable notifications** in the profile menu. On Android Chrome check site permissions if OneFitfinity Staff has no separate system entry. Opening a notification goes to Messages through the normal sign-in and MFA checks. No notice includes private fields or authorizes an operation.

## Checks before activation

Prove each role flag and recipient intersection independently. Include an unrelated Trainer, another Admin, a removed Trainer, a reassigned session, private pay and a shared device. Verify zero sends for disabled flags, pre-existing unread and pending requests, denied permission, expired delivery windows, delayed jobs, expired subscriptions, retries of the original write, duplicate callbacks and rollback. Confirm one new eligible event after opt-in is delivered at most once per subscribed device. Verify Messages continue to work when push fails.
