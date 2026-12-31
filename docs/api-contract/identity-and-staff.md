# Identity and staff

*Documentation review · 31 December 2026, 11:52 SGT*

[API menu](index.md) · [Shared rules](identity-and-staff.md#transport-authority-and-recovery) · [OpenAPI](../../backend/contracts/openapi.json)

## HTTP operations

<!-- workflows -->
[Session and account changes](#session-and-account-changes) · [Daily authenticator preparation](#daily-authenticator-preparation) · [Owner and Admin profiles](#owner-and-admin-profiles) · [Email verification](#email-verification) · [Staff onboarding](#staff-onboarding) · [Compatibility and permissions](#compatibility-and-permissions) · [Trainer details and availability](#trainer-details-and-availability) · [Trainer deactivation](#trainer-deactivation) · [Bounded Admin approval reads](#bounded-admin-approval-reads) · [Approval decisions](#approval-decisions)
<!-- /workflows -->

Choose a workflow to see its rules and routes together. Select a method and path for the full OpenAPI definition or a schema name for its fields. An asterisk marks a required parameter.

### Transport, authority and recovery

| Concern | Contract owner and interpretation |
| --- | --- |
| Frontend composition | [BR-001](../business-rules.md#br-001): asynchronous `load()` / `invoke()` boundary; explicit API/demo mode, no silent fallback. |
| Authentication | OpenAPI security schemes distinguish staff-session cookie, temporary challenge-flow cookie and session-bound `X-CSRF-Token`. Protected domain writes use current server authority; public health/auth routes and flow operations have their declared exceptions. See [auth routes](../../backend/app/auth/routes.py) and [OpenAPI configuration](../../backend/app/api/openapi.py). |
| Origin and secrets | POST operations declare the configured staff `Origin`; credentials remain server-side. Actual cookie/origin enforcement belongs to [auth security](../../backend/app/auth/security.py) and settings. |
| Request bodies | Each domain table links the route to its strict schema. Required/optional/nullable fields, enums, size bounds and UUID/date formats must be read from the exact schema; optional is not equivalent to nullable. Domain validation can be stricter than schema validation. |
| Versions and idempotency | [BR-009–011](../business-rules.md#br-009) govern reviewed intent, commit-time authority/version checks, actor-private receipt recovery and conflicts. Required key headers are identified per endpoint below; do not assume every read or authentication call accepts an idempotency key. |
| Errors | [ErrorEnvelope](../../backend/app/api/schemas.py) and OpenAPI response codes define safe `error.code`, `error.message`, `error.requestId`. Responses declare server `X-Request-ID` and `Cache-Control: no-store`; missing/foreign records must not leak scope. Per-endpoint error codes remain in the schema and implementation. |
| Staff permissions | Disabled actions return HTTP 403. New saves never submit a proposal. The historical HTTP 202 response is reserved for old receipt recovery. |
| Media | Upload-intent endpoints and metadata responses are API contracts; signed object transfers use private storage constraints and checksum verification. See [storage owner](../../backend/app/media_storage.py) and [ADR-006](../architecture/adr.md#adr-006). |
| Acceptance | Evidence owners in the matrix exercise actual isolated PostgreSQL/HTTP and browser persistence. Provider, physical-device and deployment acceptance remain separate. |

**State interpretation.** Reviewed draft → explicit submission → committed result or definitive rejection. Submission with no trustworthy result → unknown, original intent frozen → automatic receipt reads → committed receipt or the operation-specific safe retry decision. Committed receipt → fresh display read; a failed display read stays committed. Changed identity/authority retires private UI and may prevent further recovery without undoing the server commit. This explains the existing [BR-009–011](../business-rules.md#persistence-conflicts-and-recovery) and [adapter recovery](../../src/services/apiCommand.js); it adds no new state enum or API route. Specific provider/authentication ambiguity must follow its own owner, not the catalogue's receipt rules.

### Negotiated reads and selector projections

After creation the directory, Admin, catalogue and content list reads accept an optional UUID `locate` on page one. The server applies visibility, filters and normal ordering before selecting the page that contains the identifier. An absent or inaccessible identifier yields the normal first page. The response reports the actual page number. The client checks the returned row ID before drawing the outline.

`SessionInfo.readCaching` negotiates the scoped read protocol. Enabled clients bootstrap `/api/portal/context` for capabilities, business date, calendar/pay bounds and client-creation eligibility without downloading full Clients/Trainers/Packages. Profile and passive email reads may run concurrently after authenticated identity. Existing full-directory clients remain compatible. Scoped endpoints preserve current session binding, daily-MFA enforcement and role/record authorization; a cache hit never authorizes a write.

`GET /api/portal/catalogue/{resource}` accepts `selection=true` only for active package selection without a subject. This returns the normal bounded ten-row page, ordered by ID ascending to preserve the existing default package choice; catalogue management keeps its own ordering. Exact selected records load through the independently authorized subject query so pagination/search cannot silently replace a draft's selection. The optional `selection` response flag is omitted when false. Exercise selectors use bounded active catalogue pages and share their query identity with warm-up/library reads.

`GET /api/sessions/{session_id}/plan-review?include_catalogue=true` optionally returns `exerciseChoices`, an exact map from saved distinct names to `active`, `inactive` or `custom`. The server classifies all names in one query after checking session authority. Omission preserves the prior review payload. The editable draft uses this classification without sending it as command data; immutable plan-save input and receipt semantics are unchanged.

Browser cache entries are private to the current login and verified authority. Ordinary POST writes fence affected cache entries before and after the response, including ambiguous failures. Read-only trainer-matching/schedule/reactivation/PDF previews do not invalidate business data merely because they use POST. Unknown mutation dependencies remain conservatively invalidated. Only validated new Owner profile saves may advance an exact reviewed cached version; historical receipts never overwrite newer records. Known command families invalidate their affected domains, including query memberships and summaries; unknown commands conservatively invalidate all. This is domain-level dependency tracking, not per-record invalidation for every command. Validated historical media/library receipts invalidate the same affected domains without replaying the original mutation.

### Query structure and local timings

Each domain describes its query and transaction rules. The [historical measurements](../journey.md#api-workload-measurements-before-the-walkthrough-fixes) record sample sizes, SQL counts and response times for earlier versions. Recheck with matched roles, data and workloads before using them to assess a change.

### Reading the evidence

The [temporary profile grant](clients-and-packages.md#directory-visibility-and-private-notes) changes direct reads only. Session assignment, package authority and client editing are independent. Invalidate revoked details and their prepared reads on an authority change. Never use a cached profile as evidence for a write.

Each connected server row names actual PostgreSQL/HTTP and real-API browser evidence owners. Browser scenarios can cover several operations. Simulator tests supplement these tests; they do not establish persistence. Local execution uses temporary Docker PostgreSQL, synthetic records and a local signed-token Cognito substitute. Real Cognito, restart, physical devices and deployment acceptance remain separate.

Operations means Owner/Admin. Assigned-client edits require current assignment; historical report access is a separate read permission. Assigned-trainer edits require self or operations access. Session commands require the current assigned Trainer or operations access; direct booking-detail edits require operations access. Finer domain validators remain mandatory.

### Updating a contract

Change the route, validation and browser service together. Regenerate the snapshot with `python -c "from app.api.contract import SNAPSHOT, encode, generate_contract; SNAPSHOT.write_text(encode(generate_contract()))"` from `backend/`. Review permissions and evidence for each named operation and the [notification inventory](../code-owners/notifications.md#operation-inventory) for each POST. From the repository root run `node scripts/api-reference.mjs --write`, review the diff, then run `node scripts/api-reference.mjs` to verify the tables and coverage. The same check runs in `npm run verify:health`.

[API menu](index.md)

## Session and account changes

The session routes establish and renew staff access. Expired but otherwise valid access tokens return `TOKEN_EXPIRED` for refresh, including expiry between provider verification and the locked database check. The portal may retry a read once after renewal. It never automatically resubmits a write. Refresh cannot extend the configured expiry or accept revoked sessions.

### Login preparation

Validate the email and presence of the current password without rewriting the password. Existing credentials can use an older policy. Newly chosen passwords must be 15–128 characters without whitespace in the app and demo. Authenticator codes require six ASCII digits. The separate password recovery code follows the recovery endpoint’s own length and whitespace rules.

After a successful challenge, clients that negotiate `initialRead` can request `GET /api/portal/initial` with the current session and CSRF binding. It accepts no record selectors. One authorized snapshot includes the current role’s dashboard, four weekly calendars, first pages and their prepared records. An `initial_capacity` response (413) rolls back the combined read and selects the individual page flow. After an update, the client first verifies the restored session via `/me` and checks the daily MFA state. It then completes the same role-scoped preparation before showing the workspace, including when the saved route is Account. Ordinary tab returns reuse the current document. Directory preparation accepts only the default first page. Session preparation also works on later pages. Both use `prepare=true`. Ordinary reads omit the additional collections.

After the challenge, the client requests one [authorized snapshot](../../backend/app/api/portal_initial.py). The server groups the dashboard and eligible first pages, including their scoped details. Prepared records use the same access checks as direct reads. Opening a retained, authorized record needs no new foreground read.

<!-- routes auth/policy auth/sign-in auth/challenge auth/session me auth/refresh auth/sign-out auth/change-password auth/forgot-password auth/reset-password portal/context portal/initial -->
<!-- operations session-and-account-changes -->
| Method, path and operation | Parameters | Body | Success responses | Transport security |
| --- | --- | --- | --- | --- |
| [`GET /auth/policy`](../../backend/contracts/openapi.json#L111775) · `staffAuthPolicy` | — | — | 200 [AuthPolicy](../../backend/contracts/openapi.json#L1339) | — |
| [`POST /auth/sign-in`](../../backend/contracts/openapi.json#L113591) · `staffSignIn` | header `Origin`* | [SignIn](../../backend/contracts/openapi.json#L13690) | 200 [AuthChallenge](../../backend/contracts/openapi.json#L1303) | — |
| [`POST /auth/challenge`](../../backend/contracts/openapi.json#L107584) · `staffChallenge` | header `Origin`* | [Challenge](../../backend/contracts/openapi.json#L1979) | 200 [AuthChallenge](../../backend/contracts/openapi.json#L1303) or [SignedIn](../../backend/contracts/openapi.json#L13727) | StaffFlow |
| [`GET /auth/session`](../../backend/contracts/openapi.json#L113147) · `staffSessionBootstrap` | — | — | 200 [SessionBootstrap](../../backend/contracts/openapi.json#L12673) | StaffSession |
| [`GET /me`](../../backend/contracts/openapi.json#L115397) · `staffMe` | — | — | 200 [SessionInfo](../../backend/contracts/openapi.json#L13066) | StaffSession |
| [`POST /auth/refresh`](../../backend/contracts/openapi.json#L112214) · `staffRefresh` | header `Origin`* | [Input](../../backend/contracts/openapi.json#L5597) | 200 [Refreshed](../../backend/contracts/openapi.json#L10789) | SessionCSRF + StaffSession |
| [`POST /auth/sign-out`](../../backend/contracts/openapi.json#L114052) · `staffSignOut` | header `Origin`* | [SignOut](../../backend/contracts/openapi.json#L13715) | 200 [SignedOut](../../backend/contracts/openapi.json#L13751) | SessionCSRF + StaffSession |
| [`POST /auth/change-password`](../../backend/contracts/openapi.json#L108058) · `staffChangePassword` | header `Origin`* | [ChangePassword](../../backend/contracts/openapi.json#L2014) | 200 [PasswordChanged](../../backend/contracts/openapi.json#L7751) | SessionCSRF + StaffSession |
| [`POST /auth/forgot-password`](../../backend/contracts/openapi.json#L111314) · `staffForgotPassword` | header `Origin`* | [ForgotPassword](../../backend/contracts/openapi.json#L5103) | 200 [RecoveryStarted](../../backend/contracts/openapi.json#L10775) | — |
| [`POST /auth/reset-password`](../../backend/contracts/openapi.json#L112681) · `staffResetPassword` | header `Origin`* | [ResetPassword](../../backend/contracts/openapi.json#L11445) | 200 [PasswordReset](../../backend/contracts/openapi.json#L7811) | StaffFlow |
| [`GET /api/portal/context`](../../backend/contracts/openapi.json#L58616) · `readPortalContext` | — | — | 200 [PortalContext](../../backend/contracts/openapi.json#L9265) | SessionCSRF + StaffSession |
| [`GET /api/portal/initial`](../../backend/contracts/openapi.json#L61211) · `readPortalInitial` | — | — | 200 [InitialRead](../../backend/contracts/openapi.json#L5441) | SessionCSRF + StaffSession |
<!-- /operations session-and-account-changes -->

[API menu](index.md) · [Category workflows](#http-operations)

## Daily authenticator preparation

First sign-in uses the Cognito setup challenge once. With daily verification enabled the same entry unlocks a session after 24 hours. Before setup succeeds there is no authenticated workspace. A locked session returns `423 DAILY_MFA_REQUIRED`. POST verification requires the cookie, exact Origin and CSRF. A fresh code advances only that session. A repeated request ID returns its prior receipt. Six attempts per account are allowed in ten minutes.

The Owner can reset active Admins and Trainers. An Admin with **Reset Trainer Authenticators** can reset active Trainers only. Submit the profile ID, role, reviewed email, a new request UUID and the caller’s own fresh authenticator code. The server locks and rechecks the caller’s active role and permission after the provider check and before suspending sign-in. The receipt records the caller and target. A completed request returns its original completion time. Stop on an unknown outcome or `RESET_REVIEW_REQUIRED` and follow the [recovery runbook](../runbook.md#52-operator-assisted-lost-authenticator-recovery). Never resubmit under a new ID to resolve uncertainty. Status and reset return 404 before recovery activation. Activation requires the pool-scoped IAM grants, daily MFA, staff invitations and transactional mail.

Read reset eligibility on opening Security. Status uses the same access rules as reset. It is derived from the linked identity, reset receipt and enrollment record. A verified shared credential returns `available`. Pending enrollment and a completed reset without a replacement return `setup_pending`. Where local proof is missing, including new invitations and older accounts, the service checks the linked Cognito identity. A temporary password or confirmed login without MFA means setup is pending. Only a verified software token qualifies as registered. Failed identity checks return `unavailable`. Recheck on return and every 30 seconds while waiting in the visible tab. No reset is replayed. An unconfirmed outcome requires review.

The reset POST has a 30-second browser deadline. The separate gateway limit is 29 seconds. Neither limits when the staff member can start signing in. Each sign-in attempt has a five-minute challenge window.

<!-- routes auth/daily-mfa/verify auth/authenticator/reset auth/authenticator/status -->
<!-- operations daily-authenticator-preparation -->
| Method, path and operation | Parameters | Body | Success responses | Transport security |
| --- | --- | --- | --- | --- |
| [`POST /auth/daily-mfa/verify`](../../backend/contracts/openapi.json#L108525) · `staffDailyMfaVerify` | header `Origin`* | [DailyMfaCode](../../backend/contracts/openapi.json#L3255) | 200 [DailyMfaVerified](../../backend/contracts/openapi.json#L3316) | SessionCSRF + StaffSession |
| [`POST /auth/authenticator/reset`](../../backend/contracts/openapi.json#L106641) · `staffResetAuthenticator` | header `Origin`* | [AuthenticatorResetRequest](../../backend/contracts/openapi.json#L1367) | 200 [AuthenticatorResetResult](../../backend/contracts/openapi.json#L1413) | SessionCSRF + StaffSession |
| [`GET /auth/authenticator/status/{role}/{profile_id}`](../../backend/contracts/openapi.json#L107108) · `staffAuthenticatorStatus` | path `role`*, path `profile_id`* | — | 200 string | StaffSession |
<!-- /operations daily-authenticator-preparation -->

[API menu](index.md) · [Category workflows](#http-operations)

## Owner and Admin profiles

Owner profile GET/POST and actor-private save receipts use `/api/owner-profile`. Contact saves bind `expectedVersion` and `details`. Email must match the current account. `/api/owner-profile/email-change` reserves an address and initiates a Cognito code for the current Owner, with receipts at `/api/owner-email-requests/{key}`. Shared `/auth/email-change` send/verify/reconcile operations retain the existing Cognito identity, switch locally only after verified provider readback, and revoke sessions on completion.

The portal context includes `adminContact` only for the signed-in Admin with a contact record. It provides the current account ID, mobile number, birthday and gender for My Profile. The browser verifies the ID and role before using these fields. Only the Owner manages Admin accounts and their permissions.

If an Admin becomes inactive while the Owner edits that profile, the Owner can still view the entries but cannot save them against the inactive account. Reject a stale submission under the [changed record rule](../business-rules.md#changed-records). Deactivation ends the affected Admin’s sessions. It does not sign out the Owner.

An Admin starts a login email change from My Profile using the signed-in user’s `adminEmailVersion` as `expectedVersion`. The server binds the request and recovery receipt to that Admin. The request accepts no target user ID. The existing address stays active until verification succeeds. Continue with [email verification](#email-verification) for code delivery, confirmation and recovery.

**Browser operations**

| Named operation | Source status | Permission policy | Real API evidence owners |
| --- | --- | --- | --- |
| `ownerService.getProfile` | Connected | Owner self | [backend](../../backend/tests/test_owner_profile.py) · [browser](../../tests-api/owner-profile.spec.js) |
| `ownerService.saveProfile` | Connected | Owner self, versioned | [backend](../../backend/tests/test_owner_profile.py) · [browser](../../tests-api/owner-profile.spec.js) |
| `staffService.getAll` | Connected | Owner only | [`test_admin_management.py`](../../backend/tests/test_admin_management.py); [`admin-approvals.spec.js`](../../tests-api/admin-approvals.spec.js) |
| `staffService.getById` | Connected | Owner only | [`test_admin_management.py`](../../backend/tests/test_admin_management.py); [`admin-approvals.spec.js`](../../tests-api/admin-approvals.spec.js) |
| `staffService.update` | Connected | Owner only for details, permissions, Danger Zone and lifecycle | [`test_admin_management.py`](../../backend/tests/test_admin_management.py); [`admin-approvals.spec.js`](../../tests-api/admin-approvals.spec.js) |

<!-- routes owner-profile owner-profile/saves admin-profile/email-change admin-email-requests owner-profile/email-change owner-email-requests -->
<!-- operations owner-and-admin-profiles -->
| Method, path and operation | Parameters | Body | Success responses | Transport security |
| --- | --- | --- | --- | --- |
| [`GET /api/owner-profile`](../../backend/contracts/openapi.json#L47900) · `ownerProfile` | — | — | 200 [ProfileView](../../backend/contracts/openapi.json#L10071) | StaffSession |
| [`POST /api/owner-profile`](../../backend/contracts/openapi.json#L48342) · `saveOwnerProfile` | header `Idempotency-Key`*, header `Origin`* | [ProfileSave](../../backend/contracts/openapi.json#L10052) | 200 [ProfileView](../../backend/contracts/openapi.json#L10071) | SessionCSRF + StaffSession |
| [`GET /api/owner-profile/saves/{key}`](../../backend/contracts/openapi.json#L49300) · `ownerProfileReceipt` | path `key`* | — | 200 [ProfileView](../../backend/contracts/openapi.json#L10071) | StaffSession |
| [`POST /api/admin-profile/email-change`](../../backend/contracts/openapi.json#L15403) · `requestAdminEmailChange` | header `Idempotency-Key`*, header `Origin`* | [EmailRequest](../../backend/contracts/openapi.json#L4889) | 200 [EmailState](../../backend/contracts/openapi.json#L4923) | SessionCSRF + StaffSession |
| [`GET /api/admin-email-requests/{key}`](../../backend/contracts/openapi.json#L14947) · `adminEmailRequestReceipt` | path `key`* | — | 200 [EmailState](../../backend/contracts/openapi.json#L4923) | StaffSession |
| [`POST /api/owner-profile/email-change`](../../backend/contracts/openapi.json#L48821) · `requestOwnerEmailChange` | header `Idempotency-Key`*, header `Origin`* | [EmailRequest](../../backend/contracts/openapi.json#L4889) | 200 [EmailState](../../backend/contracts/openapi.json#L4923) | SessionCSRF + StaffSession |
| [`GET /api/owner-email-requests/{key}`](../../backend/contracts/openapi.json#L47444) · `ownerEmailRequestReceipt` | path `key`* | — | 200 [EmailState](../../backend/contracts/openapi.json#L4923) | StaffSession |
<!-- /operations owner-and-admin-profiles -->

[API menu](index.md) · [Category workflows](#http-operations)

## Email verification

With managed verification enabled, only the Owner can start a change for an active Admin. Use `GET /api/staff/admins/{admin_id}/email-change` for the managed pending request and `POST` on that path with the proposed email, expected version and an idempotency key. Resolve an interrupted request through `GET /api/managed-admin-email-requests/{key}`. The Owner cannot inspect a private Admin self-service request. The affected Admin can use the self read. The Owner or affected Admin can verify the code against the same request. Recheck role, identity and current address before completion. Preserve MFA and sign out only the affected account.

The [email editor](../../src/features/account/ProfileEmailEditor.jsx) retries a pending-change read once if it was superseded, interrupted by the network or failed with a server error. Reopening after a failed read asks for current status. A rejected version triggers a profile and pending-change check. A conflicting reservation triggers only the permitted pending-change read. These checks cannot send a code. Review the current address and confirm again before a new request. [Browser scenarios](../../tests-api/managed-admin-email.spec.js) exercise both verifiers.

The portal context exposes optional `trainerEmailApproval` and `trainerEmailVerification` flags. A Trainer can request their own address change. Managers review the versioned Trainer and any pending change. An Admin without Add and Edit Trainers cannot start a reservation. When managed verification is enabled a fresh reservation attempts delivery to the new address. The Owner, originating Admin or Trainer can use the send, verify, reconcile and cancel routes under their own authority. Only the affected account signs out after completion. `GET /auth/email-change` remains a self read. Managers read the Trainer’s pending request on the Trainer resource. The private `trainer_email_verification`, `trainer_email_superseded`, `trainer_email_cancelled` and `trainer_email_completed` messages contain no address, code or action.

`POST /auth/email-change/{change_id}/cancel` requires the current session, Origin and CSRF token. The holder, Owner or initiating Admin can withdraw an unverified request within their existing scope. The same actor may repeat cancellation for that ID after response loss. The receipt has state `superseded`. Cancellation records the actor and time, releases the address and any corrected predecessors, closes the private notice and retains the send budget. It never switches the login. Verification in progress must settle or be reconciled before cancellation. If a correction names a request already cancelled, the [reservation handler](../../backend/app/api/email_changes.py) returns HTTP 409 with `EMAIL_CHANGE_SUPERSEDED` even if the profile version stayed the same. Read the latest reservation and require a fresh decision before sending any code.

Send, verify and reconcile lock the actor and target, record intent before a provider write, then recheck identity, session epoch, MFA and lease. Recover a lost response by reading back the original request. A completed change cannot resend a code.

<!-- routes staff/admins/email-change managed-admin-email-requests trainers/email-change trainer-email-requests auth/email-change auth/email-change/send auth/email-change/verify auth/email-change/reconcile auth/email-change/cancel -->
<!-- operations email-verification -->
| Method, path and operation | Parameters | Body | Success responses | Transport security |
| --- | --- | --- | --- | --- |
| [`GET /api/staff/admins/{admin_id}/email-change`](../../backend/contracts/openapi.json#L94140) · `pendingManagedAdminEmailChange` | path `admin_id`* | — | 200 [PendingEmail](../../backend/contracts/openapi.json#L8559) | StaffSession |
| [`POST /api/staff/admins/{admin_id}/email-change`](../../backend/contracts/openapi.json#L94594) · `requestManagedAdminEmailChange` | path `admin_id`*, header `Idempotency-Key`*, header `Origin`* | [EmailRequest](../../backend/contracts/openapi.json#L4889) | 200 [EmailState](../../backend/contracts/openapi.json#L4923) | SessionCSRF + StaffSession |
| [`GET /api/managed-admin-email-requests/{key}`](../../backend/contracts/openapi.json#L45106) · `managedAdminEmailRequestReceipt` | path `key`* | — | 200 [EmailState](../../backend/contracts/openapi.json#L4923) | StaffSession |
| [`GET /api/trainers/{trainer_id}/email-change`](../../backend/contracts/openapi.json#L103705) · `pendingTrainerEmailChange` | path `trainer_id`* | — | 200 [PendingEmail](../../backend/contracts/openapi.json#L8559) | StaffSession |
| [`POST /api/trainers/{trainer_id}/email-change`](../../backend/contracts/openapi.json#L104159) · `requestTrainerEmailChange` | path `trainer_id`*, header `Idempotency-Key`*, header `Origin`* | [EmailRequest](../../backend/contracts/openapi.json#L4889) | 200 [EmailState](../../backend/contracts/openapi.json#L4923)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L620) | SessionCSRF + StaffSession |
| [`GET /api/trainer-email-requests/{key}`](../../backend/contracts/openapi.json#L98905) · `reconcileTrainerEmailRequest` | path `key`* | — | 200 [EmailState](../../backend/contracts/openapi.json#L4923)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L620) | StaffSession |
| [`GET /auth/email-change`](../../backend/contracts/openapi.json#L108992) · `pendingStaffEmailChange` | — | — | 200 [PendingEmail](../../backend/contracts/openapi.json#L8559) | StaffSession |
| [`POST /auth/email-change/{change_id}/send`](../../backend/contracts/openapi.json#L110370) · `sendStaffEmailCode` | path `change_id`*, header `Origin`* | — | 200 [EmailState](../../backend/contracts/openapi.json#L4923) | SessionCSRF + StaffSession |
| [`POST /auth/email-change/{change_id}/verify`](../../backend/contracts/openapi.json#L110837) · `verifyStaffEmailChange` | path `change_id`*, header `Origin`* | [EmailCode](../../backend/contracts/openapi.json#L4871) | 200 [EmailState](../../backend/contracts/openapi.json#L4923) | SessionCSRF + StaffSession |
| [`POST /auth/email-change/{change_id}/reconcile`](../../backend/contracts/openapi.json#L109903) · `reconcileStaffEmailChange` | path `change_id`*, header `Origin`* | — | 200 [EmailState](../../backend/contracts/openapi.json#L4923) | SessionCSRF + StaffSession |
| [`POST /auth/email-change/{change_id}/cancel`](../../backend/contracts/openapi.json#L109436) · `cancelStaffEmailChange` | path `change_id`*, header `Origin`* | — | 200 [EmailState](../../backend/contracts/openapi.json#L4923) | SessionCSRF + StaffSession |
<!-- /operations email-verification -->

[API menu](index.md) · [Category workflows](#http-operations)

## Staff onboarding

Apply the [identity and personal field rules](../business-rules.md#br-037) before sending the invitation. A pending invitation belongs to one login and one original request. If the operator loses permission to enter rates, check any already submitted invitation by its original key. Do not submit a modified copy without the rates.

The Owner manages Admin accounts and their [permissions](#compatibility-and-permissions). The save receipt belongs to the original actor. An Admin needs Add and Edit Trainers before an invitation can be reserved. A denied attempt creates no invitation or proposal.

One [ordered locking query](../../backend/app/api/staff_authority.py) checks staff, linked Trainer, identity, account and session. Reserve a unique address or invitation under lock. Revalidate after provider calls. The same retry key must never issue a second invitation.

Only the Owner who created an Admin may read that invitation through `GET /api/staff/admin-creations/{request_key}`. A matching receipt returns the same Admin fields as creation. Missing or unrelated keys return 404. Pending or sending means the provider outcome remains unresolved. A read cannot provision a user or send an invitation. Unknown delivery must never trigger an automatic resend.

Creating a Trainer requires Add and Edit Trainers. A successful transaction reserves the invitation before dispatch. Check `/api/staff/trainer-creations/{request_key}` for pending, sending, sent or unknown delivery. Never resend an uncertain invitation automatically.

**Browser operations**

| Named operation | Source status | Permission policy | Real API evidence owners |
| --- | --- | --- | --- |
| `staffService.createAdmin` | Connected | owner | [`test_admin_api.py`](../../backend/tests/test_admin_api.py); [`staff.spec.js`](../../tests-api/staff.spec.js) |
| `trainerService.create` | Connected | Owner or delegated Admin may submit rates. Other Admins use server defaults. | [`test_trainer_creation.py`](../../backend/tests/test_trainer_creation.py); [`staff.spec.js`](../../tests-api/staff.spec.js) |

<!-- routes portal/admins staff/admins staff/admins/changes staff/admin-creations staff/trainers staff/trainer-creations -->
<!-- operations staff-onboarding -->
| Method, path and operation | Parameters | Body | Success responses | Transport security |
| --- | --- | --- | --- | --- |
| [`GET /api/portal/admins`](../../backend/contracts/openapi.json#L56085) · `readPortalAdminPage` | query `page`, query `locate`, query `query`, query `status`, query `gender` | — | 200 [AdminPage](../../backend/contracts/openapi.json#L266) | SessionCSRF + StaffSession |
| [`GET /api/staff/admins`](../../backend/contracts/openapi.json#L92759) · `list_admins_api_staff_admins_get` | — | — | 200 List of [AdminDetails](../../backend/contracts/openapi.json#L216) | StaffSession |
| [`POST /api/staff/admins`](../../backend/contracts/openapi.json#L93205) · `createAdmin` | header `Idempotency-Key`*, header `Origin`* | [NewAdmin](../../backend/contracts/openapi.json#L6393) | 200 [AdminCreated](../../backend/contracts/openapi.json#L149) | SessionCSRF + StaffSession |
| [`GET /api/staff/admins/{identity}`](../../backend/contracts/openapi.json#L95083) · `get_admin_api_staff_admins__identity__get` | path `identity`* | — | 200 [AdminDetails](../../backend/contracts/openapi.json#L216) | StaffSession |
| [`POST /api/staff/admins/{identity}`](../../backend/contracts/openapi.json#L95537) · `update_admin_api_staff_admins__identity__post` | path `identity`*, header `Idempotency-Key`*, header `Origin`* | [AdminUpdate](../../backend/contracts/openapi.json#L415) | 200 [AdminDetails](../../backend/contracts/openapi.json#L216) | SessionCSRF + StaffSession |
| [`GET /api/staff/admins/changes/{key}`](../../backend/contracts/openapi.json#L93684) · `recover_admin_api_staff_admins_changes__key__get` | path `key`* | — | 200 [AdminDetails](../../backend/contracts/openapi.json#L216) | StaffSession |
| [`GET /api/staff/admin-creations/{request_key}`](../../backend/contracts/openapi.json#L92303) · `reconcileAdminCreation` | path `request_key`* | — | 200 [AdminCreated](../../backend/contracts/openapi.json#L149) | StaffSession |
| [`POST /api/staff/trainers`](../../backend/contracts/openapi.json#L96506) · `createTrainer` | header `Idempotency-Key`*, header `Origin`* | [NewTrainer](../../backend/contracts/openapi.json#L6600) | 200 [TrainerCreated](../../backend/contracts/openapi.json#L14107)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L620) | SessionCSRF + StaffSession |
| [`GET /api/staff/trainer-creations/{request_key}`](../../backend/contracts/openapi.json#L96026) · `reconcileTrainerCreation` | path `request_key`* | — | 200 [TrainerCreated](../../backend/contracts/openapi.json#L14107)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L620) | StaffSession |
<!-- /operations staff-onboarding -->

[API menu](index.md) · [Category workflows](#http-operations)

## Compatibility and permissions

An active Trainer can edit their own mobile number, birthday, gender, Trainer type and qualifications under [BR-037](../business-rules.md#br-037). The [Trainer write policy](../../backend/app/trainer_scope.py) checks the submitted field set. Any other field in the same command rejects the whole change. Manage Schedules controls scheduling separately. The Owner or an Admin with Add and Edit Trainers manages name and Public profile. Login email has its [own verification](#email-verification).

The Trainer profile revision covers the saved values, including the Trainer’s permissions. The authority fingerprint identifies the viewer, the selected Trainer, the account status and the viewer’s access. When a manager edits another Trainer, changing that Trainer’s permissions refreshes the revision while preserving the manager’s draft for review. When the Trainer edits their own profile, a change to their grants also changes their authority fingerprint. A change of login, subject or authority retires the previous review.

Admin permissions are saved with the [Admin account](#staff-onboarding). The routes here update Trainer permissions. Both screens show a check for direct action. The stored flag depends on the kind of permission.

| Screen | Checked | Unchecked | Default for new records |
| --- | --- | --- | --- |
| Admin Permissions | Direct action within scope, approvalNeeded false | Forbidden, approvalNeeded true | Nine default controls on. Both library controls and all four Danger Zone grants start off. |
| Manage Schedules | All four legacy schedule flags false | All four true | Enabled for Owner creation and off for Admin creation. |
| Trainer client, health and package grants | Positive grant true | Positive grant false | Owner creation starts with three enabled. Admin creation starts with health forms enabled. |

**Manage Client Packages** covers first purchases, renewals, deactivation, reactivation and deletion of eligible upcoming sessions. Creating a client and package together requires **Add and Edit Clients** as well. See [BR-038](../business-rules.md#br-038). **Change Package Trainer** governs package assignments. A single booking can change Trainer under the schedule permission. Permissions never extend client scope.

The Owner may include `dangerZone` when updating an Admin with `operation: "approvals"`. Supply all four booleans together. A new partial submission fails with 422. A retry of a pre-migration request can recover its original receipt. Omitting the object preserves the stored grants for older callers. Any change invalidates this Admin’s login sessions. A stale version conflicts and a retry uses the original request key.

| Danger Zone field | Access when true |
| --- | --- |
| Manage Trainer Rates (`trainerRates`) | View and edit rates and submit initial Trainer rates |
| Manage Remuneration (`remuneration`) | Read all pay cycles and details, approve individual Trainers and use Approve All |
| Manage Trainer Permissions (`trainerGrants`) | Edit the four Trainer permissions individually |
| Reset Trainer Authenticators (`resetTrainerAuthenticators`) | Check status and reset an active Trainer with the Admin’s own fresh code |

All four default to false. Admin session identity and Owner-managed Admin details expose these grants. Only the server’s locked staff row authorizes commands. Trainer creation requires Add and Edit Trainers. The assignment rule governs assignments and their reversal. New Trainer permission edits require the dedicated grant and take effect directly. Earlier proposals retain their request keys and decisions recheck the originating Admin’s current grants.

See [Admin defaults](../../src/app/adminApprovals.js), [Admin form mapping](../../src/features/staff/AdminManagementPage.jsx) and [Trainer form mapping](../../src/features/trainers/TrainerPermissions.jsx). Saving the same displayed state must round-trip without flipping the stored policy. Permission checks still apply to the record and actor at commit time.

Older installed apps can omit `approvalNeeded.managePackages`. Creation leaves that grant off. An edit preserves its stored value under the same version check. An explicit change requires the Owner or an Admin with Manage Trainer Permissions. Retries retain the original five-field request identity for both [creation](../../backend/app/api/trainer_creation.py) and [permission edits](../../backend/app/api/trainer_approvals.py).

The four schedule fields in approvalNeeded are inverse restrictions. A mixed group is blocked until explicitly enabled. The positive grants addClient, managePackages and healthFormExchange are independent. The last one covers editing and files together. An older edit omitting it preserves the stored grant. Context supplies blockedActions, canAddClient, canManagePackages, canExchangeHealthForms and canManageSchedules. Server checks use current database permissions.

**Browser operations**

| Named operation | Source status | Permission policy | Real API evidence owners |
| --- | --- | --- | --- |
| `trainerService.updateAutonomy` | Connected | Owner or Admin with Manage Trainer Permissions for all four controls | [`test_trainer_approvals.py`](../../backend/tests/test_trainer_approvals.py); [`records.spec.js`](../../tests-api/records.spec.js) |

<!-- routes trainers/approvals trainer-approval-saves -->
<!-- operations compatibility-and-permissions -->
| Method, path and operation | Parameters | Body | Success responses | Transport security |
| --- | --- | --- | --- | --- |
| [`POST /api/trainers/{trainer_id}/approvals`](../../backend/contracts/openapi.json#L101247) · `saveTrainerApprovals` | path `trainer_id`*, header `Idempotency-Key`*, header `Origin`* | [SaveApprovals](../../backend/contracts/openapi.json#L11722) | 200 [ApprovalState](../../backend/contracts/openapi.json#L647)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L620) | SessionCSRF + StaffSession |
| [`GET /api/trainer-approval-saves/{request_key}`](../../backend/contracts/openapi.json#L97009) · `reconcileTrainerApprovals` | path `request_key`* | — | 200 [ApprovalState](../../backend/contracts/openapi.json#L647)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L620) | StaffSession |
<!-- /operations compatibility-and-permissions -->

[API menu](index.md) · [Category workflows](#http-operations)

## Trainer details and availability

For invited Trainers, `awaiting_first_sign_in` stays true until successful authentication creates the first session. The active account can still sign in and can be scheduled with saved hours. Owner and Admin directory filters and profile badges show Pending while either `awaiting_first_sign_in` or `awaiting_availability` is true. Inactive takes precedence. The invitation receipt retains its own delivery status.

For trainers awaiting their first slot, `availability_pending_approval` is true when a pending availability request for the current trainer version contains a proposed slot. Only saved or approved availability clears `awaiting_availability`.

Trainer creation and self-service availability changes check every proposed window against [gym opening hours](../development.md#fixed-gym-hours) before writing. An invalid window returns `422 outside_opening_hours`. A confirmed replay keeps its original receipt.

An applied availability save advances the Trainer version exactly once, including when the first slot clears `awaiting_availability`. The response and the original receipt both return that version. Reading the receipt or replaying the identical key and input must leave hours, version and Message count unchanged.

Personal details, rates and availability each have their own save receipt. For a login address change, use [email verification](#email-verification).

An interrupted save belongs to the current sign-in and the selected staff member. A pending change for one person leaves other profiles available. After a definite version conflict, the editor preserves the proposed values and reads the latest version for that person. The next confirmation compares the current values with the proposal, including each changed day for availability. A failed refresh cannot submit the rejected version again.

**Browser operations**

| Named operation | Source status | Permission policy | Real API evidence owners |
| --- | --- | --- | --- |
| `trainerService.saveAvailability` | Connected | active Trainer editing self | [`test_trainer_availability.py`](../../backend/tests/test_trainer_availability.py); [`records.spec.js`](../../tests-api/records.spec.js) |
| `trainerService.getAll` | Connected | authenticated | [`test_directory_api.py`](../../backend/tests/test_directory_api.py); [`records.spec.js`](../../tests-api/records.spec.js) |
| `trainerService.getActive` | Connected | authenticated | [`test_directory_api.py`](../../backend/tests/test_directory_api.py); [`records.spec.js`](../../tests-api/records.spec.js) |
| `trainerService.getById` | Connected | authenticated | [`test_directory_api.py`](../../backend/tests/test_directory_api.py); [`records.spec.js`](../../tests-api/records.spec.js) |
| `trainerService.isSelectableForAvailability` | Local | authenticated | [directory unit tests](../../src/services/apiDirectory.test.js); no HTTP operation |
| `trainerService.update` | Connected | Manager profile/name edits; the five permitted fields on an active Trainer’s own profile; Owner or delegated rate editor for rates, verified email before switching | [profile](../../backend/tests/test_trainer_details.py); [rates](../../backend/tests/test_trainer_rates.py); [email](../../backend/tests/test_email_corrections.py); [browser](../../tests-api/email-corrections.spec.js) |

<!-- routes trainers trainers/personal-details trainer-detail-saves trainers/rates trainer-rate-saves trainers/availability trainer-availability-saves -->
<!-- operations trainer-details-and-availability -->
| Method, path and operation | Parameters | Body | Success responses | Transport security |
| --- | --- | --- | --- | --- |
| [`GET /api/trainers`](../../backend/contracts/openapi.json#L100321) · `listTrainers` | query `limit`, query `offset` | — | 200 [Page_TrainerSummary_](../../backend/contracts/openapi.json#L7719) | StaffSession |
| [`GET /api/trainers/{trainer_id}`](../../backend/contracts/openapi.json#L100791) · `getTrainer` | path `trainer_id`* | — | 200 [TrainerSummary](../../backend/contracts/openapi.json#L14632) | StaffSession |
| [`POST /api/trainers/{trainer_id}/personal-details`](../../backend/contracts/openapi.json#L104672) · `saveTrainerDetails` | path `trainer_id`*, header `Idempotency-Key`*, header `Origin`* | [SaveTrainerDetails](../../backend/contracts/openapi.json#L12432) | 200 [RateState](../../backend/contracts/openapi.json#L10291)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L620) | SessionCSRF + StaffSession |
| [`GET /api/trainer-detail-saves/{request_key}`](../../backend/contracts/openapi.json#L98425) · `reconcileTrainerDetails` | path `request_key`* | — | 200 [RateState](../../backend/contracts/openapi.json#L10291)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L620) | StaffSession |
| [`POST /api/trainers/{trainer_id}/rates`](../../backend/contracts/openapi.json#L105185) · `saveTrainerRates` | path `trainer_id`*, header `Idempotency-Key`*, header `Origin`* | [SaveRates](../../backend/contracts/openapi.json#L12225) | 200 [RateState](../../backend/contracts/openapi.json#L10291) | SessionCSRF + StaffSession |
| [`GET /api/trainer-rate-saves/{request_key}`](../../backend/contracts/openapi.json#L99385) · `reconcileTrainerRates` | path `request_key`* | — | 200 [RateState](../../backend/contracts/openapi.json#L10291) | StaffSession |
| [`POST /api/trainers/{trainer_id}/availability`](../../backend/contracts/openapi.json#L101760) · `saveTrainerAvailability` | path `trainer_id`*, header `Idempotency-Key`*, header `Origin`* | [SaveAvailability](../../backend/contracts/openapi.json#L11855) | 200 [AvailabilityState](../../backend/contracts/openapi.json#L1428) | SessionCSRF + StaffSession |
| [`GET /api/trainer-availability-saves/{request_key}`](../../backend/contracts/openapi.json#L97489) · `reconcileTrainerAvailability` | path `request_key`* | — | 200 [AvailabilityState](../../backend/contracts/openapi.json#L1428) | StaffSession |
<!-- /operations trainer-details-and-availability -->

[API menu](index.md) · [Category workflows](#http-operations)

## Trainer deactivation

Load sessions and alternatives together. [Index overlapping intervals](../../backend/app/api/trainer_deactivation.py) once per review and group notice recipients. Recheck assignment and finality after locking before moving bookings and revoking access atomically.

The review can preview a partial selection. The final `replacements` object must include exactly one entry per reviewed booking. A Trainer UUID assigns that booking. An explicit JSON `null` means **Assign Later**. A missing key, an extra key, an ineligible replacement or a stale review rejects the entire save. Preserve times, plans, credits, package ownership and original attribution. Reactivation leaves both replacement and deferred assignments alone.

Keep the reviewed replacement assignments with the original deactivation key. If the response is interrupted, the same Deactivate Trainer action checks that request. A positive receipt closes the existing attempt even if it arrived during a background refresh. Only a missing receipt and a deliberate retry can resend the original assignments under the same key. Another Trainer can be reviewed independently.

If a connection failure or rate limit interrupts verification before submission, the replacement choices remain editable. Use the same action to try again. For reactivation, a version change during account verification requires the operator to review the updated Trainer and confirm again before the browser submits the request.

**Browser operations**

| Named operation | Source status | Permission policy | Real API evidence owners |
| --- | --- | --- | --- |
| `trainerService.deactivate` | Connected | Owner or Admin with Trainer lifecycle access. Every reviewed session requires a replacement or explicit deferral | [`test_trainer_deactivation.py`](../../backend/tests/test_trainer_deactivation.py); [`records.spec.js`](../../tests-api/records.spec.js) |
| `trainerService.reactivate` | Connected | Owner/Admin | [`test_trainer_reactivation.py`](../../backend/tests/test_trainer_reactivation.py); [`records.spec.js`](../../tests-api/records.spec.js) |

<!-- routes trainers/deactivation-review trainers/deactivation trainer-deactivations trainers/reactivation trainer-reactivations -->
<!-- operations trainer-deactivation -->
| Method, path and operation | Parameters | Body | Success responses | Transport security |
| --- | --- | --- | --- | --- |
| [`GET /api/trainers/{trainer_id}/deactivation-review`](../../backend/contracts/openapi.json#L102762) · `reviewTrainerDeactivation` | path `trainer_id`* | — | 200 [TrainerDeactivationReview](../../backend/contracts/openapi.json#L14170) | StaffSession |
| [`POST /api/trainers/{trainer_id}/deactivation-review`](../../backend/contracts/openapi.json#L103216) · `previewTrainerDeactivation` | path `trainer_id`*, header `Idempotency-Key`*, header `Origin`* | [TrainerDeactivationSelection](../../backend/contracts/openapi.json#L14234) | 200 [TrainerDeactivationReview](../../backend/contracts/openapi.json#L14170) | SessionCSRF + StaffSession |
| [`POST /api/trainers/{trainer_id}/deactivation`](../../backend/contracts/openapi.json#L102249) · `saveTrainerDeactivation` | path `trainer_id`*, header `Idempotency-Key`*, header `Origin`* | [TrainerDeactivationSelection](../../backend/contracts/openapi.json#L14234) | 200 [TrainerDeactivationState](../../backend/contracts/openapi.json#L14366)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L620) | SessionCSRF + StaffSession |
| [`GET /api/trainer-deactivations/{request_key}`](../../backend/contracts/openapi.json#L97945) · `reconcileTrainerDeactivation` | path `request_key`* | — | 200 [TrainerDeactivationState](../../backend/contracts/openapi.json#L14366)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L620) | StaffSession |
| [`GET /api/trainers/{trainer_id}/reactivation`](../../backend/contracts/openapi.json#L105674) · `reviewTrainerReactivation` | path `trainer_id`* | — | 200 [ReactivationReview](../../backend/contracts/openapi.json#L10404) | StaffSession |
| [`POST /api/trainers/{trainer_id}/reactivation`](../../backend/contracts/openapi.json#L106128) · `reactivateTrainer` | path `trainer_id`*, header `Idempotency-Key`*, header `Origin`* | [ReactivateTrainer](../../backend/contracts/openapi.json#L10335) | 200 [ReactivationState](../../backend/contracts/openapi.json#L10451)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L620) | SessionCSRF + StaffSession |
| [`GET /api/trainer-reactivations/{request_key}`](../../backend/contracts/openapi.json#L99841) · `reconcileTrainerReactivation` | path `request_key`* | — | 200 [ReactivationState](../../backend/contracts/openapi.json#L10451)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L620) | StaffSession |
<!-- /operations trainer-deactivation -->

[API menu](index.md) · [Category workflows](#http-operations)

## Bounded Admin approval reads

These endpoints retain access to historical records under the original visibility rules. No current staff permission creates a new review item.

`GET /api/portal/approvals?page=1` reads the actual frozen Admin operation proposals, separately from their inbox notices. It requires authenticated session binding and current operations authority. Owner sees all proposals. Admin sees only their own. Trainer is denied. SQL count and stable created-at-descending/ID ordering precede OFFSET/LIMIT 10. The response contains `identity`, `page`, `pageCount`, `total`, `subject:null`, `items:AdminRequestView[]`. `?subject=<UUID>` uses the identical actor scope, returns one complete review record, or 404. It supports recovering an original pending decision outside the current page.

The browser stores exact pages/subjects in per-login memory (approval freshness of two minutes, three list pages, shared detail working set). Fresh opens share/reuse reads. Explicit Refresh can revalidate the visible page. Original uncertain decisions reconcile their actor-owned receipt separately and never use a cached result as proof of completion. Decisions continue to enforce reviewed versions and current authority transactionally. See [Approval decisions](#approval-decisions) for writes and lost responses.

<!-- routes portal/approvals admin-requests admin-requests/attachment admin-requests/attachment/check -->
<!-- operations bounded-admin-approval-reads -->
| Method, path and operation | Parameters | Body | Success responses | Transport security |
| --- | --- | --- | --- | --- |
| [`GET /api/portal/approvals`](../../backend/contracts/openapi.json#L57064) · `readPortalApprovalPage` | query `page`, query `subject` | — | 200 [ApprovalPage](../../backend/contracts/openapi.json#L568) | SessionCSRF + StaffSession |
| [`GET /api/admin-requests`](../../backend/contracts/openapi.json#L15882) · `list_requests_api_admin_requests_get` | — | — | 200 List of [AdminRequestView](../../backend/contracts/openapi.json#L325) | StaffSession |
| [`GET /api/admin-requests/{identity}/attachment`](../../backend/contracts/openapi.json#L16786) · `attachment_api_admin_requests__identity__attachment_get` | path `identity`* | — | 200 [ReadLease](../../backend/contracts/openapi.json#L10478) | StaffSession |
| [`GET /api/admin-requests/{identity}/attachment/check`](../../backend/contracts/openapi.json#L17242) · `check_attachment_api_admin_requests__identity__attachment_check_get` | path `identity`*, query `version`* | — | 200 [MediaReadCheck](../../backend/contracts/openapi.json#L5955) | StaffSession |
<!-- /operations bounded-admin-approval-reads -->

[API menu](index.md) · [Category workflows](#http-operations)

## Approval decisions

The decision routes remain for historical compatibility. The [permission rules](#compatibility-and-permissions) apply to all 15 Admin and four Trainer controls. An unchecked action is hidden and a stale command is rejected with HTTP 403. Do not turn a denial into a pending result or an HTTP 202 retry. A permitted command saves directly after validation. Recover interrupted commands through the original actor’s receipt. The upgrade requires zero pending staff requests. Remuneration approval and session acknowledgement retain their own rules.

<!-- routes admin-requests/decision admin-requests/decisions -->
<!-- operations approval-decisions -->
| Method, path and operation | Parameters | Body | Success responses | Transport security |
| --- | --- | --- | --- | --- |
| [`POST /api/admin-requests/{identity}/decision`](../../backend/contracts/openapi.json#L17707) · `decide_request_api_admin_requests__identity__decision_post` | path `identity`*, header `Idempotency-Key`*, header `Origin`* | [AdminDecision](../../backend/contracts/openapi.json#L191) | 200 [AdminRequestView](../../backend/contracts/openapi.json#L325) | SessionCSRF + StaffSession |
| [`GET /api/admin-requests/decisions/{key}`](../../backend/contracts/openapi.json#L16330) · `recover_decision_api_admin_requests_decisions__key__get` | path `key`* | — | 200 [AdminRequestView](../../backend/contracts/openapi.json#L325) | StaffSession |
<!-- /operations approval-decisions -->

[API menu](index.md) · [Category workflows](#http-operations)
