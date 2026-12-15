# Who gets each notification

Reviewed 14 December 2026. [Event evidence and individual routes](notification-review.md) are separate from these audience rules. This is a design and audit. Device delivery is absent today. The Owner has deferred event selections.

## Channels by recipient

An [email](../deployment/email.md#events) goes to an address. A Message belongs to an authorized staff inbox. A push goes to an authorized device. A banner confirms an action only to the person using that screen. A share sheet hands files to a chosen app and does not confirm receipt. None of these channels implies the others succeeded.

| Recipient | Email implemented in source | Messages today | Device push proposed |
| --- | --- | --- | --- |
| Client | Welcome with first package, later purchase, acknowledgement and explicitly requested progress report | None. A client has no staff login. | None. There is no client account to bind to a device. |
| Admin | Invitation and password recovery | Ordinary shared operational notices and own supervised requests. No other Admin's private request, Trainer pay or rates. | Assigned reviews, own outcomes, eligible renewal follow-up, own active access changes and own sending problems |
| Trainer | Invitation, password recovery, verification at the proposed address and account deactivation | Own requests, affected work, private email changes, pay and rate notices | Own outcomes and changes to work, active permissions, renewals, pay, rates and own sending problems |
| Owner | Password recovery and verification at the proposed address | Operational receipts, review requests, outcomes and financial notices. No copy of private Trainer verification. | Eligible reviews, renewal follow-up and own sending problems |

### Email triggers and exclusions

| Event | Delivery path and recipient | Exclusions and limitations |
| --- | --- | --- |
| [Admin creation](../../backend/app/api/staff.py) or [Trainer creation](../../backend/app/api/trainer_creation.py) | Cognito setup invitation to the new staff account when invitations are enabled | A supervised request alone creates no invitation. Do not resend an uncertain invitation on retry. |
| [Forgot password](../../backend/app/auth/routes.py) | Cognito recovery to the eligible account's verified address | Authenticator codes come from the authenticator app. Never put credentials in Messages or push. |
| [Owner login address change](../../backend/app/api/email_changes.py) | Cognito verification to the proposed address | No Admin login-address change workflow. A reservation alone is not a delivery receipt. |
| [Trainer login address change](../../backend/app/api/trainer_email_verification.py) | Direct SES code to the new address for managed verification on initial send or explicit resend | Actor and recipient can differ. Only the affected Trainer gets the private notice. Opening Messages, cancelling and checking status do not send codes. |
| [Trainer deactivated](../../backend/app/api/trainer_deactivation_save.py) | Transactional SES email to the Trainer's contact address | No push to an inactive account. No matching automatic Admin termination email. |
| [Client created](../../backend/app/api/client_creation.py) | One transactional welcome per person with an address, including Trainer and initial package terms | No second package email on creation. Couples receive separate mail. |
| [New package on an existing client](../../backend/app/api/client_renewal_save.py) | Transactional purchase summary to each person with an address | The package update template alone does not send mail on deactivation, deletion, restoration or Undo. |
| [Session acknowledgement](../../backend/app/api/session_acknowledgements.py) | Transactional credit balance to each person with an address | Currently signature, late no-show and a later correction can use the same acknowledgement copy. Decide distinct wording and whether a correction needs mail. No separate mail per individual signature. |
| [Email Report](../../backend/app/api/report_email.py) | Explicit confirmation queues the reviewed text progress report separately to each addressed person after any required approval | A preview, a PDF download and sharing videos do not send this email. No video, private notes or health form content. |

The transactional paths depend on configuration, eligible addresses and a running dispatcher. A queued record or provider acceptance cannot establish inbox receipt. The [last developer readback](../deployment/email.md#developer-walkthrough-mail-preflight) reported the SES sandbox and a disabled schedule. Check current state before promising delivery. The existing email queue can contain older items. Never use it as a device push queue or enable it as a way to test push. No provider configuration changed in this audit.

There is no automatic client email for a schedule edit, transfer, postponement, upcoming session reminder, two-credit threshold, health form, birthday, plan save or new recording. A new trigger needs a separate decision. Staff do not automatically get client email copies.

## Current Messages audience

“Shared” means an Admin can see an ordinary Owner notice, including through existing history, with independent read state. “Direct” means a receipt is written to the recipient. An actor can see their own work. A shared notice conveys no right to approve a request. A dash means no dedicated inbox entry at that step. All recipients must still be authorized.

| Event | Admin | Trainer | Owner |
| --- | --- | --- | --- |
| Supervised Admin request and outcome | Originator only | — | Active Owners |
| Trainer request for time, Trainer, postponement, weekly schedule or availability | Shared | Requester, no proposed replacement | Active Owners |
| Trainer withdraws request | Shared | Requester | Active Owners |
| Decision on Trainer request | Shared, decision actor also direct | Original Trainer plus replacement only if approved | Active Owners |
| Admin created, changed, disabled or restored | — | — | — |
| Trainer created | Shared | New Trainer, separate copy | Active Owners |
| Trainer details or permissions changed | Shared | Affected Trainer | Active Owners |
| Trainer changes availability directly | Shared | Submitting Trainer | Active Owners |
| Trainer deactivated with reassignment | Shared status | Replacement per reassigned session | Active Owners get status |
| Trainer reactivated | Shared status | — | Active Owners |
| Trainer email change | No private copy | Affected Trainer only | No private copy |
| Trainer rates or remuneration approved | Never | Affected Trainer | Active Owners |
| Client created | Shared | Assigned Trainer, separate copy | Active Owners |
| Client contact, details or coaching notes edited | Shared | Assigned Trainer | Active Owners |
| Client moved between Trainers | Shared | Previous, incoming and affected purchase or booking Trainers | Active Owners |
| Client deactivated | Shared | Assigned Trainer, separate copy | Active Owners |
| Client reactivated | Shared Undo entry in tested case | Assigned Trainer | Undo entry in tested case |
| Fixed weekly schedule applied | Shared | Assigned Trainer | Active Owners |
| Package added by operations | Shared | Client's Trainer | Active Owners |
| Package added by Trainer or restored | Shared | Purchase Trainer | Active Owners |
| Package deactivated or future sessions deleted | Shared, actor also direct | Affected client, purchase and session Trainers | Active Owners |
| Two credits remain and follow-up is eligible | Shared | Client's Trainer | Active Owners |
| Direct booking edit in Session Overview | Shared, actor also direct | Resulting Trainer, outgoing Trainer missed | Active Owners |
| Applied Trainer change or postponement | Shared | Actor and resulting Trainer as applicable | Active Owners |
| Eligible plan, copy, outcome or summary edit | Shared Undo notice | Trainer actor and Trainers of journalled bookings if present | Active Owners |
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

An Admin approval request is separate from the final applied event. An acknowledgement can trigger the two-credit row. A Trainer email notice is private even when another staff member initiates the change. Private verification, invitations, termination, client welcome, package and session emails use other channels. A report email goes to reviewed recipients. No staff push may be inferred from a client email.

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
| Two credits remain, follow-up due | Eligible renewal staff | Client's current Trainer | Eligible renewal staff |
| Access or permissions changed | Affected active Admin | Affected active Trainer | — |
| Sending failed or delivery outcome unknown | Initiator | Initiator | Initiator |
| Session completion, no-show or corrections | — | — | — |
| Remuneration approved | — | Relevant Trainer | — |
| Rate changed | — | Relevant Trainer | — |

A transfer needs a minimal removal alert for the outgoing Trainer with no client name or link to revoked records. Tell a proposed replacement only after approval. Combine a new package and its bookings into one alert per affected recipient. If the client and purchase have different Trainers, the purchase Trainer handles the new work and the client's Trainer handles follow-up. A renewal suppresses the old reminder. Keep full details inside the authorized app.

A permission change only alerts a still-active account. Disable delivery to a deactivated account immediately. No alert for merely opening a record, a signature alone, private notes, health form contents, a file download or a share sheet handoff. A failed email and an uncertain email need different private feedback. A queued email is not proof of delivery.

## Agreed controls for future push

- Support Admin, Trainer and Owner through one event registry. Give each event independent server-controlled flags for each role. Keep missing flags off. Use a single global stop control. No user-facing event preferences. Leave existing Messages, business approvals and email independent.
- Calculate the authorized recipients of the actual change first. A flag can narrow delivery only. Never send a private Trainer message to all Trainers or a financial message to Admins. Separate the actor, the person affected and eligible reviewers. Decide the push flags for each after role review.
- Let a user opt in through the platform's permission prompt following an explicit gesture. Native browser and device settings govern revocation. Do not prompt on every visit or provide an in-app preference matrix. A denied device still has its regular Messages.
- **Live only.** At the original successful commit, capture only the active, already opted-in subscription identities and the event and policy generation. Drop absent or disabled targets then and there. Dispatch once immediately after commit with a short hard expiry, subject to a fresh authorization and generation check. No pending push queue, delayed batch, automatic retries, replay from receipts, scan of unread messages or historical backfill. An ambiguous send is dropped. No delivery on rollback.
- Use a unique one-shot claim per event, user and subscription. Never enumerate newly registered devices for a past event. Retiring an account binding or changing a policy invalidates outstanding work. An unresolved old request cannot generate a fresh alert on login, role change, enabling a flag, granting permission, update, reconnection or worker restart. A new decision on an old request is a distinct event.
- Request zero retention at the Web Push service with TTL 0. Use generic text and opaque identifiers. Expire stale attempts before sending. The OS controls timing after accepting a notification. Do not promise recall or exact display time. Prefer a missed alert to a delayed backlog.
- Opening an alert checks current account, MFA and object access before showing content. It never approves an operation or automatically marks an item read upon delivery. Disable or unlink devices on logout, account switch, access loss and invalid subscriptions.

## Checks before activation

Prove each role flag and recipient intersection independently. Include an unrelated Trainer, another Admin, a removed Trainer, a reassigned session, private pay and a shared device. Verify zero sends for disabled flags, pre-existing unread and pending requests, denied permission, offline recovery, delayed jobs, expired subscriptions, retries of the original write, duplicate callbacks and rollback. Confirm one new eligible event after opt-in is delivered at most once per subscribed device. Verify Messages continue to work when push fails.
