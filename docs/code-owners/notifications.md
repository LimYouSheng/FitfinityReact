# Notifications

*Last updated · 30 December 2026, 00:16 SGT*

[Approved policy](#approved-message-policy) · [Purchases by actor](#package-purchases-by-actor) · [Approved session wording](#approved-session-wording) · [Trainer and Admin approvals](#trainer-and-admin-approvals) · [Client and package management](#client-and-package-management) · [Renewal follow-ups](#renewal-follow-ups) · [Remuneration and rates](#remuneration-and-rates) · [Account, permissions and security](#account-permissions-and-security) · [Email templates](#approved-email-templates) · [Errors and connection banners](#errors-and-connection-banners) · [Staff and client channels](#channels-by-recipient) · [Messages](#current-messages-audience) · [Booking transfer](#direct-booking-transfer) · [Banners](#what-the-person-using-the-app-sees) · [POST inventory](#operation-inventory) · [Device alerts](#device-alerts)

## Approved Message policy

When a saved operation sends a message, each eligible recipient receives one copy. Stack all authorised changes inside that message. For a reassignment and time change, name both in one sentence and show **Trainer** above **Date & time**. Each group centres the earlier value under **Before** and the new value under **After**. For exercise changes show the exercise and field. Use only the values retained for that recipient, never a lookup of today’s records. Incoming Trainers receive their new assignment and slot. The package Trainer follows the reassignment. A departing cover receives only the old slot and a private removal notice. A successful creation shows one result banner when its destination is ready.

On a Trainer assignment check, withhold open client and session links until the server confirms access, even when the inbox count did not change. If a message becomes unavailable, refresh the inbox pages that contained it.

[Related records](../../backend/app/api/portal_message_context.py) are resolved from stored identifiers and current access. The API’s list, including an empty one, takes precedence over local data. [Local resolution](../../src/features/messages/messageLinks.js) must never infer a link from a name. A generic session notice links only to the session. A transfer can link the booking, the visible client and the new Trainer. A saved previous name alone does not authorise a profile link. A request can link both Trainers when it has both identifiers. Staff can only open authorised pay records, catalogue items and content. An outgoing Trainer gets no record links in the removal notice. Neither the author name nor an Admin name implies a profile link.

This matrix governs the API and demo. It separates the person making a change from every recipient. The [event registry](#device-alerts) lists the allowed roles. The [deployment checklist](../deployment/workflows/index.md#client-package-and-trainer-alerts) covers activation. A code release alone leaves new push switches off.

- **Message** means one unread inbox item and one blue banner with **View message** when the recipient is using the app. **Push** includes that Message plus a device alert if authorised, enabled and opted in.
- **Saved** means the actor gets one confirmation and a copy in their inbox marked as read. Suppress a second incoming banner and self-push. For an event where the actor has no inbox audience, show only local feedback. Private delivery problems still reach the initiator.
- **—** means no inbox item, incoming banner or push. Continue to refresh authorised views silently, preserving unsaved work. Never widen the recipient list to force a refresh.
- Only a committed change counts. Ignore unchanged submissions, retries, cancelled edits and previews. Capture the actor, their role, affected fields and safe before/after values at commit. Check access again before opening a link. Keep private notes, answers, contact details, financial values and security data out of messages. Lock screens get no names, dates or client details.
- Where a row has no separate actor column, apply **Saved** to the person making the change only if they are already a recipient. Other eligible users follow the table. A single account never receives both versions.

### A. Sessions and attendance

| Event | Owner | Admin | Trainer |
| --- | --- | --- | --- |
| Schedule an Open session, reschedule or postpone | Message | Message | Push to session Trainer |
| Change the session Trainer | Message | Message | Push to incoming Trainer, package Trainer and departing cover according to their roles |
| Create, change, copy or clear the exercise plan | — | — | Message to session Trainer only |
| Personal Notes, measurements, client-facing summary, recording, session handoff or individual signature | — | — | — |
| Completion, Late / No-show or attendance correction | Push | Push | Message to session Trainer. Message and push to a distinct active package Trainer |

Use the session Trainer for plans and time-only edits. For covered bookings, the package Trainer also receives the reassignment and attendance updates. Suppress self-push and duplicate copies. Show the previous and new slot, including “Date/time not set” for a postponement. For plans, identify added, removed or changed exercises and the affected session. Use “Exercise plan cleared” when the last item is removed. A Trainer editing their own plan gets **Saved**. No management copy. Keep [outgoing assignment details private](#direct-booking-transfer). A completed attendance change retains the separate client receipt and eligible package renewal follow-up.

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

**Owner or another Admin**

> **Package added**<br>
> Jamie Tan added a 12-session package for Amanda Lim and assigned it to Marcus Tan.<br>
> Validity · 05/10/2026 – 02/01/2027

**Assigned Trainer**

> **Package assigned to you**<br>
> Jamie Tan added a 12-session package for Amanda Lim and assigned it to you.<br>
> Validity · 05/10/2026 – 02/01/2027

Use “New client and package” for a combined creation. If Marcus adds his own purchase, management sees Marcus as both actor and assigned Trainer. His copy says “You added a 12-session package for Amanda Lim.” Keep the original actor after a reassignment. Use “Package added” for a subsequent purchase because the receipt does not distinguish renewal from a second concurrent package.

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

Name the person who took each action. Include the affected count, validity and credit impact. A combined deletion has one eligible Undo for 24 hours that restores both the package and all deleted sessions. Ordinary reactivation does not restore deleted bookings. Only the Owner or an Admin with Manage Client Packages may see the Undo action, open a review or restore the batch. Revoking this grant leaves the shared Message readable. Keep [existing scope checks](../../backend/app/api/package_action_review.py), including the purchase and remaining booking assignments. An affected cover Trainer receives only changes to their scheduled work. A Trainer cannot deactivate or delete sessions when another Trainer has unfinished bookings on that purchase. No package lifecycle email is added.

### D. Trainer management

An authorised Admin needs the named permission at the time of access. A staff member who makes a change gets the actor confirmation. Device copy contains no names, rates or contact details.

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

### Verification before rollout

1. Run the same actions through the demo and the API as Owner, two Admins with different grants, package Trainer, temporary cover and an unrelated Trainer. Check both delivery and absence across Messages, blue banners, pushes, email and related links. Verify unchanged, denied, failed and replayed saves create nothing.
2. Exercise all six purchase rows, including two overlapping packages with different Trainers. Check the actor label and role, one Message per recipient, one client email per eligible address, no booking spam and no renewal reminder on creation. Test permission denial for a Trainer selecting another Trainer.
3. Check Trainer changes as the affected user, the acting manager, a second authorised manager and a manager without the grant. Revoke the grant before opening a link. Test stale sessions, revoked devices, multiple replacements, one aggregated transfer per replacement and first sign-in after reactivation.
4. Keep a second authorised screen open while replacing a plan. A silent reader must see fresh data without getting a Message or losing a draft. Test active and background windows, disconnection and reconnection.
5. Keep device permissions off by default for new roles and events. Test the actor exclusion, recipient lookup, per-role flags, service worker and real device delivery separately. After deployment compare all 35 supported keys and their individual role flags with the approved policy.

## Inbox wording

[Messages](../../src/features/messages/MessagesPage.jsx) starts the read for each closed message independently. A quick reopen can share the pending read for that message. A late failure belongs to its original popup. It cannot dismiss a different message or issue another read acknowledgement. A renewal dismissal and its read acknowledgement have separate outcomes.

The [inbox formatter](../../src/features/messages/messageCopy.js) uses only the receipt already filtered for the signed-in reader. Use a short heading and one sentence explaining who did what. Show the sentence in the list and again when opened, followed by useful supporting details. Keep the dashboard renewal preview compact. The original title still identifies a record for search, accessible controls and pinning.

- Use “You” when the recorded actor ID matches the reader. Use the recorded actor name for peers. Keep the staff member who made the change distinct from the assigned Trainer.
- Show the previous and new times, the permission granted or removed, or the number of sessions affected when recorded. List multiple permission changes below the sentence. Use the session number recorded at sign-off. An older receipt without a number uses the client name alone.
- Keep legacy details if the event cannot be identified. Never supply a missing fact from the current profile or booking. Departing covers get only their private removal notice. Keep amounts, contact values, health answers and secrets out of previews.
- The tables below identify the source receipt fields and channel-specific text. Apply the sentence only in signed-in Messages. Preserve the existing actors, audience, read state, Undo eligibility, banner, lock-screen and email rules.

| Reader | Heading | Sentence |
| --- | --- | --- |
| Owner | New client and package | Jamie Tan added Amanda Lim and assigned the 12-session package to Marcus Tan. |
| Assigned Trainer | New client and package | Jamie Tan added Amanda Lim and assigned the 12-session package to you. |
| Admin who added the package | Package added | You added a 12-session package for Amanda Lim and assigned it to Marcus Tan. |
| Affected Trainer | Permissions updated | Chau granted you permission to manage client packages. |
| Owner or Admin | Attendance corrected | Marcus Tan changed Amanda Lim’s attendance from Late / No-show to Completed. |
| Session Trainer | Session updated | Chau moved Amanda Lim’s session from 14:00 to 16:00 on 28/12/2026. |

## Approved session wording

Use the [approved policy](#approved-message-policy) for the audience. These examples distinguish the confirmation on the acting device from incoming Messages.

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

Use DD/MM/YYYY and 24-hour times. Keep the full date and time below the sentence when the recipient can see the slot. Braces denote values from the committed transfer.

| Reader | Receipt title | Slot | Transfer facts |
| --- | --- | --- | --- |
| Incoming Trainer | Session assigned | New | {actor} reassigned {client}’s session to you. |
| Departing cover | Session reassigned | Previous | This session is no longer assigned to you. |
| Owner, authorized Admin or package Trainer following cover | Session reassigned · {client} | New | {previous Trainer} → {incoming Trainer} |

For a previously undated session, keep the private undated notice. Keep the departing cover’s receipt separate from the full update. The incoming Trainer and operations need distinct wording for their respective views. Keep the actor’s View message shortcut. A booking transfer has no Undo.

| Optional push recipient | Title | Body |
| --- | --- | --- |
| Incoming Trainer | New session assigned | Open OneFitfinity to view your updated schedule. |
| Package Trainer following cover | Session reassigned | Open OneFitfinity to view the new Trainer. |
| Departing cover | Session reassigned | A session has been removed from your schedule. |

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

Use actual dates, package terms, staff names and affected counts in the authorized inbox. These synthetic examples show stored facts before [inbox wording](#inbox-wording).

| Event or reader | Receipt title | Source details |
| --- | --- | --- |
| Trainer creates a client without a package | New client · Amanda Lim | Package pending<br>Created by Marcus Tan (Trainer) |
| Owner or Admin sees a new client with a package | New client and package · Amanda Lim | 12 sessions · 90 days<br>05/10/2026 – 02/01/2027<br>Added by Jamie Tan (Admin)<br>Package Trainer · Marcus Tan |
| Assigned Trainer | New client and package · Amanda Lim | 12 sessions · 90 days<br>05/10/2026 – 02/01/2027<br>Added by Jamie Tan (Admin) |
| Package added | Package added · Amanda Lim | 12 sessions · 90 days<br>05/10/2026 – 02/01/2027<br>Added by Jamie Tan (Admin)<br>Package Trainer · Marcus Tan |
| Owner or Admin sees a reassignment | Trainer reassigned · Amanda Lim | Marcus Tan → Evelyn Tan<br>8 upcoming sessions<br>Reassigned by Chau |
| Weekly schedule changed | Weekly schedule updated · Amanda Lim | Monday · 18:00–19:00<br>→ Wednesday · 19:00–20:00<br>Updated by Jamie Tan |
| Package deactivated | Package deactivated · Amanda Lim | 8 upcoming sessions deleted.<br>Credits and expiry remain unchanged.<br>Deactivated by Chau |
| Package reactivated | Package reactivated · Amanda Lim | Credits and expiry remain unchanged.<br>Deleted sessions were not restored.<br>Reactivated by Chau |

| Optional push event | Title | Body |
| --- | --- | --- |
| Trainer creates a client, with or without a package | New client | A trainer added a client. Open OneFitfinity to review. |
| New assignment | New client assigned | Open OneFitfinity to view your new client. |
| Assignment removed | Client reassigned | A client has been removed from your assignments. |
| Package added | New package added | Open OneFitfinity to view your updated schedule. |
| Schedule changed | Schedule updated | Your upcoming sessions have changed. |
| Client deactivated | Client deactivated | Your client assignments have changed. |
| Package deactivated | Package deactivated | Your upcoming sessions have changed. |

Ordinary client profile edits, coaching notes and health forms have no device push.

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

| Reader and event | Receipt title | Source details | Action |
| --- | --- | --- | --- |
| Affected Trainer, rates changed | Session rates updated | Changed · {rate categories}<br>Updated by {editor}<br>View your profile to check your new rates. | — |
| Management, rates changed | Session rates updated · {trainer} | Changed · {rate categories}<br>Updated by {editor} | — |
| Affected Trainer, either approval path | Remuneration approved | {start} – {end}<br>{sessions} completed sessions<br>Approved by {approver} | Remuneration · {YYYY-MM} |
| Management, individual approval | Remuneration approved · {trainer} | {start} – {end}<br>{sessions} completed sessions<br>Approved by {approver} | Remuneration · {YYYY-MM} |
| Management, Approve All | Remuneration approved | {start} – {end}<br>{count} trainers · {sessions} completed sessions<br>Approved by {approver} | View Remuneration |

Owners see management notices. Admins need Manage Trainer Rates for rates and Manage Remuneration for approvals. Approve All creates one consolidated management message for the batch and one private message for each approved Trainer. Each Trainer sees only their own result. Preserve the original actor and prevent duplicate notifications on recovery or retry.

| Optional push to the affected Trainer only | Body |
| --- | --- |
| Session rates updated | Open OneFitfinity to view your new rates. |
| Remuneration approved | Your remuneration is ready to view. |

## Account, permissions and security

See [channels](#channels-by-recipient) and [authorisation](#current-messages-audience). The transactional queue handles security emails. A reset Message requires confirmed provider and local success.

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

When an Owner changes an Admin's Danger Zone grants, confirm **Update permissions?** with “This will sign {admin} out on all devices.” and **Cancel** / **Confirm**. Use the actual editor's name in Messages. Offer links only to authorized destinations. Keep the Owner's copy about an Admin private from other Admins.

| Reader and event | Receipt title | Source details | Action |
| --- | --- | --- | --- |
| New Trainer, availability missing | Welcome to OneFitfinity | Add your availability to start receiving session assignments. | View Availability |
| New Trainer, setup complete | Welcome to OneFitfinity | Your profile is ready for client assignments. | — |
| Affected Trainer or Admin | Permissions updated | Your permissions have changed.<br>{permission} · {Enabled or Disabled}<br>Updated by {editor} | View Permissions |
| Owner, Admin permissions changed | Permissions updated · {admin} | {permission} · {Enabled or Disabled}<br>Updated by {editor} | View Permissions |
| Management, Trainer deactivated | Trainer deactivated · {trainer} | {count} upcoming sessions reassigned.<br>Deactivated by {editor} | — |
| Management, Trainer reactivated | Trainer reactivated · {trainer} | Reactivated by {editor} | — |

After a successful password change, send a private security email to the affected account's verified address. After a successful login email change, alert the **previous** verified address. Verification still goes to the proposed address. Keep security notices separate from invitations, recovery and verification codes. The existing Trainer deactivation email remains a separate lifecycle notice.

A reset can close sessions before delivery. After sign-in, the affected account sees the private reset Message. Show **First Sign-in** and missing availability separately on the Trainer profile. Clear each requirement independently.

| Optional push to the affected active account only | Body |
| --- | --- |
| Permissions updated | Sign in to OneFitfinity to review your access. |

Apply the [device controls](#device-controls) even when a change forces sign-out. Skip revoked or detached devices. Never replay on sign-in. Exclude credentials, codes and email addresses from lock screens. No push for deactivated accounts, successful logins or daily verification.

## Approved email templates

The [HTML renderer](../../backend/app/email_templates.py) separates session details, package details, balances, account updates, verification codes and help into bordered sections with filled headings. It retains the plain-text copy and escapes dynamic values. Client welcome, package, reminder, attendance and staff security messages use this renderer. Progress reports remain staff-shared PDFs. The [Cognito configuration](../../backend/infrastructure/cognito.json) separately owns the staff invitation and verification-code HTML. Apply and verify both templates in the target user pool after the application release. Retain the username and code placeholders, sign-in steps, Authenticator instructions and notification guidance. A successful application deployment alone does not verify the user pool.

Use the full OneFitfinity logo above the pink-to-purple rule, a dark title and lavender detail rows. Finish with the small app mark beside **OneFitfinity**, **105 Clementi Street 12, #01-26** and **Singapore 120105**. Keep the name and address as text even when images are blocked. The two public images come from the configured staff portal origin with no recipient parameters. Without that portal, omit the artwork. The [SES renderer](../../backend/app/email_templates.py) escapes dynamic text and appends the gym address to the plain-text alternative at send time. [Cognito](../../backend/infrastructure/cognito.json) serves the invitation and a shared verification-code template for password recovery and address verification. The Trainer address challenge uses SES. Keep credentials out of subjects, logs, Messages and push.

The numbered flows below are joined by the Owner or authorized Admin authenticator reset notice and the explicit progress report email. The package update renderer remains available without a separate automatic send trigger. Styling does not add delivery events.

### Staff email

**1. Your OneFitfinity staff account** · First Owner, new Admin or new Trainer

Use the shared [Cognito invitation](../../backend/infrastructure/cognito.json). Link the Trainer and Admin app names and the Staff Portal. In Step 1, keep 6 pixels between the email and temporary password blocks, with each value on its own line.

> Welcome to OneFitfinity!
>
> **Install the mobile app**
>
> Trainers, tap **OneFitfinity Trainer**.
>
> Admins, tap **OneFitfinity Admin**.
>
> **iPhone or iPad** — Open in Safari → Share → Add to Home Screen.
>
> **Android** — Open in Chrome → Install app.
>
> **Get Microsoft Authenticator**
>
> Already have it? Go to **Step 1 — Sign in**.
>
> Otherwise, install Microsoft Authenticator, review the privacy notice and tap **Skip** if asked to sign in to Microsoft.
>
> **Step 1 — Sign in**
>
> Sign in to the app or **Staff Portal** within 7 days.
>
> **Email**<br>
> {email}
>
> **Temporary password**<br>
> {temporary password}
>
> Enter the email above. Copy the temporary password into **Password** and tap **Sign In**. Choose a new password with 15–128 characters and no spaces.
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

Use the [shared timing and interaction rules](#what-the-person-using-the-app-sees) in both themes. These are the target defaults. Keep field validation and specific recovery instructions when a save may already have taken effect. For a confirmed version rejection, adapt the client examples below to the affected record. Show the outcome once, after the read, without flashing the original API error. Keep specific verified details such as a change of Trainer. Never announce unsaved edits when a receipt is still pending.

| Situation | Feedback |
| --- | --- |
| Offline startup | Checking your connection… |
| Lost connection, cloud indicator | You're offline. |
| Restored connection, green tick | Back online. |
| Maintenance | Maintenance in progress. We'll reconnect automatically. |
| Page unavailable | Couldn't load this page. Try again. |
| Confirmed save failure | Changes couldn't be saved. Try again. |
| Interrupted save with unknown outcome | We couldn't confirm your changes. Check before trying again. |
| Rejected edit after refreshing the client | The client changed and your edits weren’t saved — review the latest details before trying again. |
| Rejected edit when the client cannot be refreshed | Your edits weren’t saved and the latest client details couldn’t be loaded — try again later. |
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
- Operations includes the Owner and eligible Admins. Apply [current grants](#current-messages-audience) to existing receipts as well as new work. Personal confirmation and the recipient’s incoming banner are distinct.
- The unread badge uses the latest account-scoped summary or inbox count. Closing an unread message marks only that recipient’s receipt unless they explicitly marked it unread. Filtering and flagging preserve read state. Read status and business completion are separate.
- Keep [renewal dismissals, decisions and cancellations](../../src/services/apiMessages.js) independent by Message or request ID. Check the original private receipt first. A missing receipt plus an authorized current record can establish that a reminder or request has closed, changed or become unavailable. A partial page or a failed receipt check cannot settle it. Only a deliberate retry can repeat the original write.
- Apply the same rule to [retained Admin proposals](../../src/features/messages/AdminApprovalInbox.jsx). An interrupted decision leaves another proposal available. An account check that fails before submission leaves every permitted decision available and requires a fresh confirmation.
- Withdraw idle approval, cancellation, renewal and [Undo](../../src/features/messages/MessageUndo.jsx) confirmations when the reviewed record changes or the action expires. An unrelated change to read status preserves the confirmation. Keep one inline spinner on Confirm while a submitted action is pending.
- The [foreground listener](../../src/hooks/useMessageAlerts.js) uses a single authenticated WebSocket per visible staff window. Incoming signals contain only `messages`. The API reads new authorized IDs using a session-bound snapshot cursor. The first snapshot suppresses old history. Reconnect catches up after interruptions. There is no 15-second inbox poll.
- The blue “New message received.” banner offers **View message**. Signals invalidate retained reads for this login. Recheck access immediately, including during an edit. Keep authorised drafts in place. The signal alone cannot withdraw rights. A confirmed loss of editing rights hides the affected controls, and the API decides any submitted action. An unrelated staff member receives no signal. Profile and coaching-note changes reach distinct active package Trainers with remaining credits. Temporary cover alone does not qualify.
- A failed signal cannot undo a committed message. Manual inbox access and existing page freshness checks remain available. The delivery path is best effort and requires [separate activation](../deployment/workflows/index.md#live-inbox-and-device-alerts).

## Channels by recipient

An [email](../deployment/email.md#events) goes to an address. A Message belongs to an authorized staff inbox. A push goes to an authorized device. Action banners confirm local changes. A blue banner links to a new Message on any signed-in screen. A share sheet hands files to a chosen app and does not confirm receipt. None of these channels implies the others succeeded.

| Recipient | Email implemented in source | Messages | Device push when enabled |
| --- | --- | --- | --- |
| Client | Welcome with first package, later purchase, day-before training reminder, acknowledgement and a progress report only on explicit API request | None. A client has no staff login. | None. There is no client account to bind to a device. |
| Admin | Invitation, password recovery and verification at the proposed address | See the [approved matrix](#approved-message-policy) | See the [role allowlist](#device-alerts) |
| Trainer | Invitation, password recovery, verification at the proposed address and account deactivation | See the [approved matrix](#approved-message-policy) | See the [role allowlist](#device-alerts) |
| Owner | Initial invitation, password recovery and verification at the proposed address | See the [approved matrix](#approved-message-policy) | See the [role allowlist](#device-alerts) |

### Email triggers and exclusions

| Event | Delivery path and recipient | Exclusions and limitations |
| --- | --- | --- |
| [First Owner setup](../deployment/master-script/index.md#first-owner-invitation) | An authorized operator releases the shared Cognito invitation after verifying the first Owner link. | Linking alone sends no email. Never send an initial invitation to a confirmed Owner. |
| [Admin creation](../../backend/app/api/staff.py) or [Trainer creation](../../backend/app/api/trainer_creation.py) | Cognito setup invitation to the new staff account when invitations are enabled | A disabled action creates no invitation. Do not resend an uncertain invitation on retry. |
| Confirmed [password change or reset](../../backend/app/auth/service.py) | Private security notice to the account address | A failed or uncertain operation does not queue success mail. |
| Confirmed [staff login email change](../../backend/app/api/email_changes.py) or [Trainer verification](../../backend/app/api/trainer_email_verification.py) | Private security notice to the previous address | The verification code goes only to the proposed address. |
| [Forgot password](../../backend/app/auth/routes.py) | Cognito recovery to the eligible account's verified address | Authenticator codes come from the authenticator app. Never put credentials in Messages or push. |
| [Owner or Admin login address change](../../backend/app/api/email_changes.py) | Verification code to the proposed address | Owners and Admins can change their own login. The Owner can also start a change for an active Admin. Either the Owner or that Admin can verify it. The existing address stays active until verification. |
| [Trainer login address change](../../backend/app/api/trainer_email_verification.py) | Direct SES code to the new address for managed verification on initial send or explicit resend | Actor and recipient can differ. Only the affected Trainer gets the private notice. Opening Messages, cancelling and checking status do not send codes. |
| [Trainer deactivated](../../backend/app/api/trainer_deactivation_save.py) | Transactional SES email to the Trainer's contact address | No push to an inactive account. No matching automatic Admin termination email. |
| [Client created with a package](../../backend/app/api/client_creation.py) | One transactional welcome per person with an address, including Trainer and initial package terms | Creating a client without a package queues no welcome. Adding a package later uses the purchase notice. Couples receive separate mail. |
| [New package on an existing client](../../backend/app/api/client_renewal_save.py) | Transactional purchase summary to each person with an address | The package update template alone does not send mail on deactivation, deletion, restoration or Undo. |
| [Training reminder](../../backend/app/session_reminders.py) | One email per booked session, person and training date. The [evening dispatcher](../deployment/email.md#training-reminders) checks tomorrow’s schedule from 18:00 Singapore time. | Skip missing addresses, inactive records, archived packages, open, completed and cancelled sessions. No staff Message, push or settings. |
| [Session acknowledgement](../../backend/app/api/session_acknowledgements.py) | Per addressed client, use separate completion, no-show and correction receipts. | A correction confirms that no additional credit was deducted. |
| [Report email API](../../backend/app/api/report_email.py) | Explicit confirmation through the API queues the reviewed text progress report separately to each addressed person after any required approval | Progress uses device sharing. A preview, a PDF download and sharing videos do not send this email. No video, private notes or health form content. |

**Installation from an invitation.** The portal link opens Sign in. Choose **Install OneFitfinity** below **Forgot password?** to open a browser offer where supported. Chrome and Edge decide when the offer is available. Safari on macOS Sonoma or later uses File → Add to Dock. On iPhone and iPad use Safari → Share → Add to Home Screen. The action stays hidden in the installed window. Password forms request autocomplete off. The browser and password manager control save prompts.

The first Owner, Admins and Trainers use the same Cognito invitation, including the portal link, temporary credentials, Microsoft Authenticator instructions and installation links for Trainer and Admin. An Owner can sign in through the Staff Portal. Each account sets up one entry.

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

**Refresh after a confirmed save.** [App](../../src/App.jsx) uses [refreshConfirmed](../../src/hooks/usePortalActions.js) for decisions, cancellations, renewal removal and the Owner profile. Retry only the [failed read](../../src/services/readAfterSave.js) once while the current view remains active and the failure is transient. The [provider](../../src/components/PortalDataProvider.jsx) can report a refresh failure separately. Preserve the confirmed action and do not send it again.

## Current Messages audience

The [recipient check](../../backend/app/api/messages.py) governs personal inbox rows, unread totals, deep links, [live signals](../../backend/app/message_socket.py) and [push](../../backend/app/push_delivery.py). Admins may read ordinary Owner receipts, including earlier history. They have separate read state. Recheck each grouped permission even if a direct receipt exists. A disabled action in a group blocks that group. Rate, pay and Trainer permission grants are independent. Never inherit another Admin’s private account, recovery or email failure notice.

**Pinned Messages** appear first among the rows the reader can already see. [Messages](../../src/features/messages/MessagesPage.jsx) keeps up to 110 distinct pins per account in this browser. Unpin a Message before adding another at the limit. Restoring an older, longer list uses the newest 110 pins so the decoded [pinned parameter](../../backend/app/api/portal_inbox.py) stays within 4,096 characters. Pinning leaves read status unchanged.

Use the [event matrix](#approved-message-policy) for current actions. Historical Admin requests and decisions remain private to the originating Admin and Owners. Historical Trainer schedule proposals stay visible to the requester and operations. A proposed replacement gains no assignment before approval.

**Client assignments** follow each current purchased package, with the intake Trainer as fallback only before a first purchase. Temporary covers receive changes to their own bookings. A retained session plan Message requires the current session assignment. Removal notices do not grant access to former records. The [link resolver](../../backend/app/api/portal_message_context.py) rechecks current scope.

**Refresh and confirmation** are independent. A saved recording, Personal Notes, summary or individual sign-off can wake an authorised view without creating a Message. The socket carries a generic signal. The signed-in browser refreshes silently and defers replacing an open draft. The actor can mark their own read copy unread later. A terminal delivery problem still warrants a new incoming alert.

### Direct booking transfer

A [Trainer change](../../backend/app/api/session_changes.py) and a management [booking save](../../backend/app/api/session_booking_save.py) use the same delivery rules. Each reader receives one message. The Owner and eligible Admins can see both changes when the Trainer and time change together. The incoming Trainer sees only their assignment details. When A owns the package and hands a session to B, A keeps a linked reassignment record. When B hands it to C, A gets one linked update and watches the same booking read-only. B receives only the old slot and removal notice. C gets their own assignment. When the booking returns to A, the incoming copy takes precedence. Suppress duplicate copies and pushes to the actor.

When opening a previous change, use the Trainers recorded for that change and check access again. For example, after B passes the booking to C, the earlier A-to-B message can still point to the booking for an authorised reader. It must not add C’s profile to that earlier message.

Use the existing `assigned` switch for incoming and package Trainer alerts and `removed` for private removal. For completion, Late / No-show or correction, alert a distinct package Trainer through the corresponding attendance switch. Verify current authority again before sending, including delayed alerts. Old assignment and time updates disappear for a departed cover who has no other authority. [Profile access](../business-rules.md#br-015) and session links are independently checked on open.

| Reader | Message | Available actions |
| --- | --- | --- |
| Owner or eligible Admin | Session reassigned, client, previous and incoming Trainer, and both slots if changed | Open the session, client or authorised Trainer record. |
| Package Trainer following cover | Trainer change and both slots if changed | View the session and usual client profile. |
| Incoming Trainer | Session assigned, client, new time and who assigned it | Links follow the current permissions. |
| Departing cover with an active profile and login | **Session reassigned** with the previous slot and “This session is no longer assigned to you.” An undated booking says “An open session is no longer assigned to you.” | Read or flag in Sessions. No client, purchase, session or Trainer link, replacement details, new slot or Undo. |

A date or time change alone keeps the ordinary update. An unchanged save, a rejected proposal or a failed transaction sends no removal. Repeating the same command returns the original receipt. Historical Trainer requests keep their separate decision notices. The [demo](../../src/services/sessionService.js) follows the same recipient rules. This applies to future transfers only. No email is sent. Optional device alerts use separate assignment and removal wording.

## Event map

Use the [approved role matrix](#approved-message-policy) for business outcomes and the [operation inventory](#operation-inventory) to trace each write. The [demo inbox](../../src/app/messageInbox.js) applies the same recipient restrictions and never sends external notifications.

### Email reservations and delivery receipts

Each managed Trainer email reservation ID also identifies its private message. A retry cannot duplicate the notice. Missing receipts for older pending requests are restored at successful Trainer sign-in. Reading a notice never retrieves the pending address, sends a code or changes login. Superseded and completed states retire the unread reminder. Owner and Admin self-service changes use My Profile. The Owner can also start or verify an active Admin’s change from that Admin’s profile. These changes do not create a Trainer inbox notice.

Personal profile changes, authentication and outgoing delivery receipts have separate paths. Report queueing does not confirm delivery. Completion email and a conditional renewal reminder are distinct from a routine staff completion message. Device push requires an enabled policy and device consent. Incoming messages use WebSocket wakeups while connected.

## Operation inventory

The [API inventory](../api-contract/index.md) covers every HTTP operation. Every POST is listed once below. The count includes previews, auth, transfer preparation and read receipts. A route may have more than one outcome. GETs cover reads, reviews, recovery, downloads, authentication and health. Opening a page, checking a receipt or replaying a command should never create another business alert. A recovered private verification notice concerns the existing request.

Operations means eligible Owners and ordinary Admin visibility. Private and financial exceptions apply. Email entries describe conditional routes with configuration, recipient and authorization requirements. “None” means no direct outbound email found on that path.

| POST route | Event | Current staff inbox | Current email | Device rule or constraint | Source |
| --- | --- | --- | --- | --- | --- |
| `/api/admin-profile/email-change` | Start Admin email change | Private profile flow | Private verification flow | Review security alert to prior contact separately | [email_changes](../../backend/app/api/email_changes.py) |
| `/api/staff/admins/{admin_id}/email-change` | Owner starts an Admin login change | Owner and affected Admin only | Code to proposed address and security email to previous address on completion | No push | [email_changes](../../backend/app/api/email_changes.py) |
| `/api/admin-requests/{identity}/decision` | Admin decision | Originating Admin and Owners | None | Decision to requester | [admin_requests](../../backend/app/api/admin_requests.py), [admin_supervision](../../backend/app/api/admin_supervision.py) |
| `/api/assessments/{assessment_id}/revisions` | Assessment creation or revision | Current package Trainers on completion or correction. Include operations once when all required forms are complete | None | No push | [assessments](../../backend/app/api/assessments.py) |
| `/api/client-onboarding/matches` | Match trainers | Preview only | None | No push | [client_matching](../../backend/app/api/client_matching.py) |
| `/api/clients` | Create client | Operations and the package Trainer if present. One combined creation | Welcome only with an initial purchase | Trainer creates → operations. Operations creates → assigned Trainer | [client_creation](../../backend/app/api/client_creation.py) |
| `/api/clients/{client_id}/deactivation` | Deactivate client | Operations and assigned Trainer | None | Assignment removed, no detail link after lost access | [client_deactivation](../../backend/app/api/client_deactivation.py) |
| `/api/clients/{client_id}/notes` | Edit coaching notes | Current package Trainers only, without note contents | None | No push | [client_notes](../../backend/app/api/client_notes.py), [client_details](../../backend/app/api/client_details.py) |
| `/api/clients/{client_id}/packages` | Add client package | Operations and the purchase Trainer, with actor and role | Client package notice | Trainer adds → operations. Operations adds → purchase Trainer | [client_renewal_save](../../backend/app/api/client_renewal_save.py) |
| `/api/clients/{client_id}/packages/{purchase_id}/reactivation` | Reactivate package | Operations and relevant Trainer | None | Only changed work | [package_reactivation_save](../../backend/app/api/package_reactivation_save.py), [package_notice](../../backend/app/api/package_notice.py) |
| `/api/clients/{client_id}/packages/{purchase_id}/reactivation-review` | Check package reactivation | Preview only | None | No push | [package_reactivation_save](../../backend/app/api/package_reactivation_save.py) |
| `/api/clients/{client_id}/personal-details` | Edit client details | Operations and current package Trainers | None | No push | [client_details](../../backend/app/api/client_details.py) |
| `/api/clients/{client_id}/purchases/{purchase_id}/actions` | Deactivate package or delete upcoming sessions | Operations and affected staff, plus closed requests | None | Consolidate schedule impact per recipient | [package_action_save](../../backend/app/api/package_action_save.py), [package_notice](../../backend/app/api/package_notice.py) |
| `/api/clients/{client_id}/reactivation` | Reactivate client | Operations and affected Trainers | None | Affected Trainers | [client_reactivation_save](../../backend/app/api/client_reactivation_save.py), [session_mutation_journal](../../backend/app/api/session_mutation_journal.py) |
| `/api/clients/{client_id}/reactivation-review` | Review reactivation | Preview only | None | No push | [client_reactivation](../../backend/app/api/client_reactivation.py) |
| `/api/clients/{client_id}/renewal-matches` | Find renewal matches | Preview only | None | No push | [client_renewal](../../backend/app/api/client_renewal.py) |
| `/api/clients/{client_id}/report-actions` | Record progress export or handoff | Sharing history only | None | No push | [session_reports](../../backend/app/api/session_reports.py) |
| `/api/clients/{client_id}/trainer-assignment` | Reassign client | Operations and affected Trainers | None | Notify old and new Trainer safely | [client_assignment_save](../../backend/app/api/client_assignment_save.py) |
| `/api/clients/{client_id}/weekly-schedule` | Change weekly schedule | Operations and assigned Trainer | None | Affected staff after commit | [client_weekly_schedule_save](../../backend/app/api/client_weekly_schedule_save.py) |
| `/api/clients/{client_id}/weekly-schedule-review` | Review weekly change | Preview only | None | No push | [client_weekly_schedule](../../backend/app/api/client_weekly_schedule.py) |
| `/api/content` | Edit content | Owner and Admins with Manage Content | None | No push | [content](../../backend/app/api/content.py) |
| `/api/exercise-library/save-intents` | Reserve or upload library media | Preparation only | None | No push | [exercise_library](../../backend/app/api/exercise_library.py) |
| `/api/exercise-library/save-intents/{key}/commit` | Commit library edit | Owner and Admins with Manage Exercise Library | None | No push | [exercise_library](../../backend/app/api/exercise_library.py) |
| `/api/exercise-library/save-intents/{key}/upload` | Reserve or upload library media | Preparation only | None | No push | [exercise_library](../../backend/app/api/exercise_library.py) |
| `/api/portal/socket` | Connect to live inbox | None | None | Single-use ticket for this login | [device alerts](../../backend/app/api/device_alerts.py) |
| `/api/portal/device` | Enable device alerts | None | None | Link only this login after browser opt-in | [device alerts](../../backend/app/api/device_alerts.py) |
| `/api/portal/device/remove` | Disable device alerts | None | None | Remove only the current binding | [device alerts](../../backend/app/api/device_alerts.py) |
| `/api/messages/{message_id}/dismiss-renewal` | Dismiss renewal | Change existing reminder | None | Retire pending alerts | [renewal_dismissal](../../backend/app/api/renewal_dismissal.py) |
| `/api/messages/{message_id}/read-state` | Mark read or unread | Personal receipt only | None | Never notify on read or unread | [messages](../../backend/app/api/messages.py) |
| `/api/owner-profile` | Edit Owner profile | No dedicated notice | None | No push | [owner_profile](../../backend/app/api/owner_profile.py) |
| `/api/owner-profile/email-change` | Start Owner email change | Private profile flow | Private verification flow | Review security alert to prior contact separately | [email_changes](../../backend/app/api/email_changes.py) |
| `/api/package-actions/{identity}/undo` | Undo package action | Operations and affected staff | None | Consolidate restored schedule | [package_action_undo](../../backend/app/api/package_action_undo.py), [package_notice](../../backend/app/api/package_notice.py) |
| `/api/packages` | Create or edit catalogue package | Owner and Admins with Manage Package Catalogue | None | No push | [packages](../../backend/app/api/packages.py) |
| `/api/people/{person_id}/assessment-pdfs/export` | Export or import assessment PDFs | No dedicated notice | None | No health content in notices | [assessment_pdf_exchange](../../backend/app/api/assessment_pdf_exchange.py) |
| `/api/people/{person_id}/assessment-pdfs/import` | Export or import assessment PDFs | One draft import summary for current package Trainers | None | No push | [assessment_pdf_exchange](../../backend/app/api/assessment_pdf_exchange.py) |
| `/api/people/{person_id}/assessment-pdfs/review` | Review assessment import | Preview only | None | No push | [assessment_pdf_exchange](../../backend/app/api/assessment_pdf_exchange.py) |
| `/api/people/{person_id}/assessments` | Assessment creation or revision | Current package Trainers on completion. Include operations once for final required completion | None | No push | [assessments](../../backend/app/api/assessments.py) |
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
| `/api/sessions/{session_id}/acknowledgement` | Complete or acknowledge session | One attendance Message for operations, the session Trainer and the active package Trainer | Client completion, Late / No-show or correction receipt | Push to eligible operations staff and a distinct package Trainer. Separate renewal for the package Trainer and operations at the threshold | [session_acknowledgements](../../backend/app/api/session_acknowledgements.py) |
| `/api/sessions/{session_id}/booking` | Edit date, time or assigned Trainer | Operations, actor and resulting Trainer. On transfer include the package Trainer and send private removal to the departing cover. | None | Separate receipts in the same transaction | [session_booking_save](../../backend/app/api/session_booking_save.py) |
| `/api/sessions/{session_id}/copy-plan` | Copy plan | Session Trainer only | None | No push | [session_plans](../../backend/app/api/session_plans.py) |
| `/api/sessions/{session_id}/handoff` | Record explicit legacy handoff | No message or Undo | None | No push or delivery claim | [session_handoffs](../../backend/app/api/session_handoffs.py) |
| `/api/sessions/{session_id}/outcome` | Personal Notes and previously recorded measurements | No Message or Undo | None | Keep note text private | [session_outcomes](../../backend/app/api/session_outcomes.py) |
| `/api/sessions/{session_id}/plan` | Save or clear the plan | Session Trainer only | None | No push | [session_plans](../../backend/app/api/session_plans.py) |
| `/api/sessions/{session_id}/postponement` | Postpone session | Operations and relevant staff | None | Affected staff after commit | [session_postponement](../../backend/app/api/session_postponement.py) |
| `/api/sessions/{session_id}/sign-offs` | Save individual signature | No dedicated notice | None | No push per signature | [session_signoffs](../../backend/app/api/session_signoffs.py) |
| `/api/sessions/{session_id}/summary` | Save client-facing summary | No Message or Undo | None | Local feedback only | [session_summaries](../../backend/app/api/session_summaries.py) |
| `/api/sessions/{session_id}/time-change` | Change time or Trainer | Operations and session Trainer | None | Affected Trainer | [session_changes](../../backend/app/api/session_changes.py) |
| `/api/sessions/{session_id}/trainer-change` | Change time or Trainer | Operations, package Trainer, incoming Trainer and separate private removal | None | Incoming, package and departing cover Trainers | [session_changes](../../backend/app/api/session_changes.py) |
| `/api/staff/admins` | Create Admin | Owner and new Admin only | Staff invitation | No push | [staff](../../backend/app/api/staff.py), [staff_provisioning](../../backend/app/api/staff_provisioning.py) |
| `/api/staff/admins/{identity}` | Edit Admin status, access or profile | Owner and affected active Admin only | None | Permission change only, to an active bound Admin | [admin_management](../../backend/app/api/admin_management.py) |
| `/api/staff/trainers` | Create Trainer | Owner and authorised Admins, separate Trainer welcome | Staff invitation | Owner and Admins with Add and Edit Trainers | [trainer_creation](../../backend/app/api/trainer_creation.py) |
| `/api/trainers/{trainer_id}/approvals` | Change Trainer permissions | Owner, authorised Admins and affected Trainer | None | Management with Manage Trainer Permissions and affected Trainer | [trainer_approvals](../../backend/app/api/trainer_approvals.py) |
| `/api/trainers/{trainer_id}/availability` | Change availability | Owner, authorised Admins and submitting Trainer | None | Management with Manage Sessions and Schedules | [trainer_availability](../../backend/app/api/trainer_availability.py) |
| `/api/trainers/{trainer_id}/deactivation` | Deactivate Trainer and reassign work | Owner and authorised Admins. One summary per replacement | Termination queue | Management with lifecycle permission and each replacement | [trainer_deactivation_save](../../backend/app/api/trainer_deactivation_save.py) |
| `/api/trainers/{trainer_id}/deactivation-review` | Review Trainer deactivation | Preview only | None | No push | [trainer_deactivation_save](../../backend/app/api/trainer_deactivation_save.py) |
| `/api/trainers/{trainer_id}/email-change` | Start Trainer email change | Private affected Trainer notice | Verification flow | No address or code in push | [email_changes](../../backend/app/api/email_changes.py), [email_notices](../../backend/app/email_notices.py) |
| `/api/trainers/{trainer_id}/personal-details` | Edit Trainer details | Owner, authorised Admins and affected Trainer | None | Affected Trainer | [trainer_details](../../backend/app/api/trainer_details.py) |
| `/api/trainers/{trainer_id}/rates` | Change Trainer rates | Owner, Admins with Manage Trainer Rates and affected Trainer | None | Eligible management and affected Trainer | [trainer_rates](../../backend/app/api/trainer_rates.py) |
| `/api/trainers/{trainer_id}/reactivation` | Reactivate Trainer | Owner, authorised Admins and returning Trainer | None | Management with lifecycle permission | [trainer_reactivation](../../backend/app/api/trainer_reactivation.py) |
| `/auth/challenge` | Sign-in, MFA or credential action | No shared notice | Authentication provider as applicable | Keep authentication feedback private | [routes](../../backend/app/auth/routes.py) |
| `/auth/change-password` | Sign-in, MFA or credential action | No shared notice | Security email after confirmed success | Keep authentication feedback private | [routes](../../backend/app/auth/routes.py) |
| `/auth/authenticator/reset` | Owner resets an Admin or Trainer, or an authorised Admin resets a Trainer | Owner, authorised actor and target only after confirmed success | Linked staff email receives a reset-started security notice | Owner when a delegated Admin resets a Trainer | [recovery](../../backend/app/auth/recovery.py) |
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

### Verified routing differences

The [API](../../backend/app/api/messages.py) enforces access in SQL. The [demo](../../src/app/adminProjection.js) checks the simulated actor and grants. Only the API stages external delivery. Test that revoking access after a write prevents dispatch even when the Message already has a personal receipt. A successful inbox read, a socket signal and a provider accepting a push are separate observations. Verify the locked device independently.

## Device alerts

Use **OneFitfinity** whenever a lock-screen alert or email names the company. The service worker displays the title and body sent by the API. Check the [push registry](../../backend/app/alerts.py) and [rendered email](../../backend/tests/test_transactional_email.py) together when reviewing wording.

Flags default to off. Check the deployed policy separately. The [event registry](../../backend/app/alerts.py) defines supported events and recipients. Leave unlisted roles off. Each listed role still requires access to the event. Suppress alerts to the person who just performed the action, except private dispatch problems that require their attention. A package Undo that changes assigned work may trigger a schedule alert. A routine local save alone does not warrant a device alert.

| Event key | Allowed roles | Lock-screen title | Provider TTL |
| --- | --- | --- | --- |
| `approved` | Admin, Trainer | Request approved | 5 min |
| `assigned` | Trainer | New session assigned | 5 min |
| `availability_changed` | Owner, Admin | Availability updated | 5 min |
| `availability_initial` | Owner, Admin | Availability submitted | 5 min |
| `client` | Trainer | New client assigned | 0 s |
| `client_created` | Owner, Admin | New client | 5 min |
| `deactivated` | Trainer | Client deactivated | 0 s |
| `email_failed` | Owner, Admin, Trainer | Email couldn’t be sent | 5 min |
| `email_unknown` | Owner, Admin, Trainer | Delivery couldn’t be confirmed | 5 min |
| `package` | Trainer | New package added | 0 s |
| `package_added` | Owner, Admin | Package added | 5 min |
| `package_closed` | Trainer | Package deactivated | 0 s |
| `pay` | Trainer | Remuneration approved | 0 s |
| `permissions` | Admin, Trainer | Permissions updated | 5 min |
| `rates` | Trainer | Session rates updated | 0 s |
| `rejected` | Admin, Trainer | Request rejected | 5 min |
| `removed` | Trainer | Session reassigned | 5 min |
| `renewal` | Owner, Admin, Trainer | Renewal follow-up | 0 s |
| `replacement` | Trainer | Schedule updated | 5 min |
| `restored` | Trainer | Client restored | 0 s |
| `review_admin` | Owner | Approval required | 5 min |
| `review_trainer` | Owner, Admin | Approval required | 5 min |
| `schedule` | Trainer | Schedule updated | 5 min |
| `session_completed` | Owner, Admin, distinct package Trainer | Session completed | 5 min |
| `session_corrected` | Owner, Admin, distinct package Trainer | Attendance corrected | 5 min |
| `session_no_show` | Owner, Admin, distinct package Trainer | Late / No-show | 5 min |
| `superseded` | Trainer | Request could not be applied | 0 s |
| `trainer_created` | Owner, Admin | New Trainer | 5 min |
| `trainer_deactivated` | Owner, Admin | Trainer deactivated | 5 min |
| `trainer_permissions` | Owner, Admin | Permissions updated | 5 min |
| `trainer_profile` | Trainer | Profile updated | 5 min |
| `trainer_rates` | Owner, Admin | Rates updated | 5 min |
| `trainer_reactivated` | Owner, Admin | Trainer reactivated | 5 min |
| `trainer_reset` | Owner | Authenticator reset | 5 min |
| `unassigned` | Trainer | Client reassigned | 0 s |

An accepted attendance change creates one Message with the event title, client, scheduled slot and session Trainer. Corrections state that Late / No-show changed to Completed. Owners, the session Trainer and the active package Trainer receive inbox receipts. A Trainer filling both roles gets one copy. Admins see the Owner copy with their own read status. For a covered session, the current package Trainer can also receive a device alert. The session Trainer and the actor get no attendance push. Keep client and Trainer names out of the device alert. An idempotent retry creates no additional Message, push or credit debit. The renewal notice is separate and follows the package Trainer. Attendance has no Undo. [Enable the three delivery flags after rollout](../deployment/workflows/index.md#attendance-alerts).

A transfer needs a minimal removal alert for the departing cover with no client name or link to revoked records. Notify the replacement only after the assignment commits. Combine a new package and its bookings into one alert per affected recipient. The current package Trainer handles renewal follow-up for that package. A renewal suppresses the old reminder. Keep full details inside the authorized app.

A permission change only alerts a still-active account. Disable delivery to a deactivated account immediately. No alert for merely opening a record, a signature alone, private notes, health form contents, a file download or a share sheet handoff. A failed email and an uncertain email need different private feedback. A queued email is not proof of delivery.

## Device controls

- Support Admin, Trainer and Owner through one event registry. Give each event independent server-controlled flags for each role. Keep missing flags off. Use a single global stop control. No user-facing event preferences. Leave existing Messages, business approvals and email independent.
- Calculate the authorized recipients of the actual change first. A flag can narrow delivery only. Never send a private Trainer message to all Trainers or a financial message to an Admin without the corresponding grant. Separate the actor, the person affected and eligible reviewers. Decide the push flags for each after role review.
- Let a user opt in through the platform's permission prompt following an explicit gesture. Native browser and device settings govern revocation. Do not prompt on every visit or provide an in-app preference matrix. A denied device still has its regular Messages.
- Capture active opted-in bindings at commit and recheck login, authorization and policy before sending. A revoked session cannot receive a new push. The browser verifies the binding and expiry. A signed-in user can receive both a device notification and an in-app banner while using the app.
- The [dispatcher](../../backend/app/push_delivery.py) requests the provider time to live (TTL) listed for each event. Five minutes allows short delivery delays. Zero seconds requests immediate delivery with no provider retention. The application has no replay queue. Providers can discard a notification or deliver an accepted one after a later access change.
- Use **Enable notifications** in the profile menu. On Android Chrome check site permissions if OneFitfinity Staff has no separate system entry. Opening a notification goes to Messages through the normal sign-in and MFA checks. No notice includes private fields or authorizes an operation.

## Checks before activation

Prove each role flag and recipient intersection independently. Include an unrelated Trainer, another Admin, a removed Trainer, a reassigned session, private pay and a shared device. Verify zero sends for disabled flags, pre-existing unread and pending requests, denied permission, expired delivery windows, delayed jobs, expired subscriptions, retries of the original write, duplicate callbacks and rollback. Confirm one new eligible event after opt-in is delivered at most once per subscribed device. Verify Messages continue to work when push fails.
