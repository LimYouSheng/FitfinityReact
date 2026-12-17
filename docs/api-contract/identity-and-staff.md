# Identity and staff

*Documentation review · 17 December 2026, 15:28 SGT*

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
| Approval submissions | A supervised operation with approvalNeeded set to true returns HTTP 202 `ApprovalPending`, not a saved domain record. Original actor/key recovery returns202 while pending, the original domain receipt after approval, or409 `approval_closed` after rejection/cancellation. Downloads/uploads are exempt; library publication is gated at commit. Report authorization projects only persisted report-visible content. Approved report recovery rechecks the content digest; it returns preparation inputs rather than a delivery receipt. The browser requires a separate explicit Share click. Autonomous report authorization is read-only and has no durable mutation receipt; an uncertain attempt checks first and only an explicit retry can repeat that authorization. |
| Media | Upload-intent endpoints and metadata responses are API contracts; signed object transfers use private storage constraints and checksum verification. See [storage owner](../../backend/app/media_storage.py) and [ADR-006](../architecture/adr.md#adr-006). |
| Acceptance | Evidence owners in the matrix exercise actual isolated PostgreSQL/HTTP and browser persistence. Provider, physical-device and deployment acceptance remain separate. |

**State interpretation.** Reviewed draft → explicit submission → committed result or definitive rejection. Submission with no trustworthy result → unknown, original intent frozen → explicit receipt Check → committed receipt or the operation-specific safe retry decision. Committed receipt → fresh display read; a failed display read stays committed. Changed identity/authority retires private UI and may prevent further recovery without undoing the server commit. This explains the existing [BR-009–011](../business-rules.md#persistence-conflicts-and-recovery) and [adapter recovery](../../src/services/apiCommand.js); it adds no new state enum or API route. Specific provider/authentication ambiguity must follow its own owner, not the catalogue's receipt rules.

### Negotiated reads and selector projections

`SessionInfo.readCaching` negotiates the scoped read protocol. Enabled clients bootstrap `/api/portal/context` for capabilities, business date, calendar/pay bounds and client-creation eligibility without downloading full Clients/Trainers/Packages. Profile and passive email reads may run concurrently after authenticated identity. Existing full-directory clients remain compatible. Scoped endpoints preserve current session binding, daily-MFA enforcement and role/record authorization; a cache hit never authorizes a write.

`GET /api/portal/catalogue/{resource}` accepts `selection=true` only for active package selection without a subject. This returns the normal bounded ten-row page, ordered by ID ascending to preserve the existing default package choice; catalogue management keeps its own ordering. Exact selected records load through the independently authorized subject query so pagination/search cannot silently replace a draft's selection. The optional `selection` response flag is omitted when false. Exercise selectors use bounded active catalogue pages and share their query identity with warm-up/library reads.

`GET /api/sessions/{session_id}/plan-review?include_catalogue=true` optionally returns `exerciseChoices`, an exact map from saved distinct names to `active`, `inactive` or `custom`. The server classifies all names in one query after checking session authority. Omission preserves the prior review payload. The editable draft uses this classification without sending it as command data; immutable plan-save input and receipt semantics are unchanged.

Browser cache entries are private to the current login and verified authority. Ordinary POST writes fence affected cache entries before and after the response, including ambiguous failures. Read-only trainer-matching/schedule/reactivation/PDF previews do not invalidate business data merely because they use POST. Unknown mutation dependencies remain conservatively invalidated. Only validated new Owner profile saves may advance an exact reviewed cached version; historical receipts never overwrite newer records. Known command families invalidate their affected domains, including query memberships and summaries; unknown commands conservatively invalidate all. This is domain-level dependency tracking, not per-record invalidation for every command. Validated historical media/library receipts invalidate the same affected domains without replaying the original mutation.

### Query structure and local timings

Each domain describes its query and transaction rules. The [historical measurements](../journey.md#api-workload-measurements-before-the-walkthrough-fixes) record sample sizes, SQL counts and response times for earlier versions. Recheck with matched roles, data and workloads before using them to assess a change.

### Reading the evidence

Each connected server row names actual PostgreSQL/HTTP and real-API browser evidence owners. Browser scenarios can cover several operations. Simulator tests supplement these tests; they do not establish persistence. Local execution uses temporary Docker PostgreSQL, synthetic records and a local signed-token Cognito substitute. Real Cognito, restart, physical devices and deployment acceptance remain separate.

Operations means Owner/Admin. Assigned-client edits require current assignment; historical report access is a separate read permission. Assigned-trainer edits require self or operations access. Session commands require the current assigned Trainer or operations access; direct booking-detail edits require operations access. Finer domain validators remain mandatory.

### Updating a contract

Change the route, validation and browser service together. Regenerate the snapshot with `python -c "from app.api.contract import SNAPSHOT, encode, generate_contract; SNAPSHOT.write_text(encode(generate_contract()))"` from `backend/`. Review permissions and evidence for each named operation and the [notification inventory](../code-owners/notifications.md#operation-inventory) for each POST. From the repository root run `node scripts/api-reference.mjs --write`, review the diff, then run `node scripts/api-reference.mjs` to verify the tables and coverage. The same check runs in `npm run verify:health`.

[API menu](index.md)

## Session and account changes

The session routes establish and renew staff access. Expired but otherwise valid access tokens return `TOKEN_EXPIRED` for refresh. Refresh cannot extend the configured expiry or accept revoked sessions.

### Login preparation

After a successful challenge, clients that negotiate `initialRead` can request `GET /api/portal/initial` with the current session and CSRF binding. It accepts no record selectors. One authorized snapshot includes the current role’s dashboard, four weekly calendars, first pages and their prepared records. An `initial_capacity` response (413) rolls back the combined read and selects the individual page flow. After an update, the client first verifies the restored session via `/me` and checks the daily MFA state. It then completes the same role-scoped preparation before showing the workspace, including when the saved route is Account. Ordinary tab returns reuse the current document. Directory preparation accepts only the default first page. Session preparation also works on later pages. Both use `prepare=true`. Ordinary reads omit the additional collections.

After the challenge, the client requests one [authorized snapshot](../../backend/app/api/portal_initial.py). The server groups the dashboard and eligible first pages, including their scoped details. Prepared records use the same access checks as direct reads. Opening a retained, authorized record needs no new foreground read.

<!-- routes auth/policy auth/sign-in auth/challenge auth/session me auth/refresh auth/sign-out auth/change-password auth/forgot-password auth/reset-password portal/context portal/initial -->
<!-- operations session-and-account-changes -->
| Method, path and operation | Parameters | Body | Success responses | Transport security |
| --- | --- | --- | --- | --- |
| [`GET /auth/policy`](../../backend/contracts/openapi.json#L110416) · `staffAuthPolicy` | — | — | 200 [AuthPolicy](../../backend/contracts/openapi.json#L1257) | — |
| [`POST /auth/sign-in`](../../backend/contracts/openapi.json#L112232) · `staffSignIn` | header `Origin`* | [SignIn](../../backend/contracts/openapi.json#L13388) | 200 [AuthChallenge](../../backend/contracts/openapi.json#L1221) | — |
| [`POST /auth/challenge`](../../backend/contracts/openapi.json#L105291) · `staffChallenge` | header `Origin`* | [Challenge](../../backend/contracts/openapi.json#L1807) | 200 [AuthChallenge](../../backend/contracts/openapi.json#L1221) or [SignedIn](../../backend/contracts/openapi.json#L13425) | StaffFlow |
| [`GET /auth/session`](../../backend/contracts/openapi.json#L111788) · `staffSessionBootstrap` | — | — | 200 [SessionBootstrap](../../backend/contracts/openapi.json#L12442) | StaffSession |
| [`GET /me`](../../backend/contracts/openapi.json#L114038) · `staffMe` | — | — | 200 [SessionInfo](../../backend/contracts/openapi.json#L12828) | StaffSession |
| [`POST /auth/refresh`](../../backend/contracts/openapi.json#L110855) · `staffRefresh` | header `Origin`* | [Input](../../backend/contracts/openapi.json#L5461) | 200 [Refreshed](../../backend/contracts/openapi.json#L10593) | SessionCSRF + StaffSession |
| [`POST /auth/sign-out`](../../backend/contracts/openapi.json#L112693) · `staffSignOut` | header `Origin`* | [SignOut](../../backend/contracts/openapi.json#L13413) | 200 [SignedOut](../../backend/contracts/openapi.json#L13449) | SessionCSRF + StaffSession |
| [`POST /auth/change-password`](../../backend/contracts/openapi.json#L105765) · `staffChangePassword` | header `Origin`* | [ChangePassword](../../backend/contracts/openapi.json#L1842) | 200 [PasswordChanged](../../backend/contracts/openapi.json#L7597) | SessionCSRF + StaffSession |
| [`POST /auth/forgot-password`](../../backend/contracts/openapi.json#L109955) · `staffForgotPassword` | header `Origin`* | [ForgotPassword](../../backend/contracts/openapi.json#L4971) | 200 [RecoveryStarted](../../backend/contracts/openapi.json#L10579) | — |
| [`POST /auth/reset-password`](../../backend/contracts/openapi.json#L111322) · `staffResetPassword` | header `Origin`* | [ResetPassword](../../backend/contracts/openapi.json#L11221) | 200 [PasswordReset](../../backend/contracts/openapi.json#L7657) | StaffFlow |
| [`GET /api/portal/context`](../../backend/contracts/openapi.json#L57265) · `readPortalContext` | — | — | 200 [PortalContext](../../backend/contracts/openapi.json#L9111) | SessionCSRF + StaffSession |
| [`GET /api/portal/initial`](../../backend/contracts/openapi.json#L58884) · `readPortalInitial` | — | — | 200 [InitialRead](../../backend/contracts/openapi.json#L5309) | SessionCSRF + StaffSession |
<!-- /operations session-and-account-changes -->

[API menu](index.md) · [Category workflows](#http-operations)

## Daily authenticator preparation

The three daily-MFA POST routes require the staff cookie, exact Origin and session CSRF. They return 404 until daily_mfa_enabled is explicitly enabled. Enrollment requires full provider MFA within five minutes and binds encrypted pending material to that session. Confirmation and verification consume one time step per account atomically. RequestId recovers the prior session result without advancing verifiedAt again. Verification attempts are bounded per account to six within ten minutes. Successful verification clears the attempt window. Secret/code bodies are never logged. Responses are no-store. When enabled, `/me` returns dailyMfa with enroll/locked/ready state, nextCheckAt and serverTime. Other protected reads/writes enforce the daily gate at principal resolution and again in the authoritative transaction, returning423 MFA_SETUP_REQUIRED or DAILY_MFA_REQUIRED. The configured frontend locks without retiring the authenticated workspace. Successful verification refreshes authority and never replays domain writes. Runtime lifetime extension requires enabled daily MFA and matching Cognito configuration.

<!-- routes auth/daily-mfa/enroll auth/daily-mfa/confirm auth/daily-mfa/verify -->
<!-- operations daily-authenticator-preparation -->
| Method, path and operation | Parameters | Body | Success responses | Transport security |
| --- | --- | --- | --- | --- |
| [`POST /auth/daily-mfa/enroll`](../../backend/contracts/openapi.json#L106699) · `staffDailyMfaEnroll` | header `Origin`* | [Input](../../backend/contracts/openapi.json#L5461) | 200 [DailyMfaEnrollment](../../backend/contracts/openapi.json#L3090) | SessionCSRF + StaffSession |
| [`POST /auth/daily-mfa/confirm`](../../backend/contracts/openapi.json#L106232) · `staffDailyMfaConfirm` | header `Origin`* | [DailyMfaCode](../../backend/contracts/openapi.json#L3066) | 200 [DailyMfaVerified](../../backend/contracts/openapi.json#L3153) | SessionCSRF + StaffSession |
| [`POST /auth/daily-mfa/verify`](../../backend/contracts/openapi.json#L107166) · `staffDailyMfaVerify` | header `Origin`* | [DailyMfaCode](../../backend/contracts/openapi.json#L3066) | 200 [DailyMfaVerified](../../backend/contracts/openapi.json#L3153) | SessionCSRF + StaffSession |
<!-- /operations daily-authenticator-preparation -->

[API menu](index.md) · [Category workflows](#http-operations)

## Owner and Admin profiles

Owner profile GET/POST and actor-private save receipts use `/api/owner-profile`. Contact saves bind `expectedVersion` and `details`. Email must match the current account. `/api/owner-profile/email-change` reserves an address and initiates a Cognito code for the current Owner, with receipts at `/api/owner-email-requests/{key}`. Shared `/auth/email-change` send/verify/reconcile operations retain the existing Cognito identity, switch locally only after verified provider readback, and revoke sessions on completion.

The portal context includes `adminContact` only for the signed-in Admin with a contact record. It provides the current account ID, mobile number, birthday and gender for My Profile. The browser verifies the ID and role before using these fields. The Owner-only management and approval settings stay separate.

An Admin starts a login email change from My Profile using the signed-in user’s `adminEmailVersion` as `expectedVersion`. The server binds the request and recovery receipt to that Admin. The request accepts no target user ID. The existing address stays active until verification succeeds. Continue with [email verification](#email-verification) for code delivery, confirmation and recovery.

**Browser operations**

| Named operation | Source status | Permission policy | Real API evidence owners |
| --- | --- | --- | --- |
| `ownerService.getProfile` | Connected | Owner self | [backend](../../backend/tests/test_owner_profile.py) · [browser](../../tests-api/owner-profile.spec.js) |
| `ownerService.saveProfile` | Connected | Owner self, versioned | [backend](../../backend/tests/test_owner_profile.py) · [browser](../../tests-api/owner-profile.spec.js) |
| `staffService.getAll` | Connected | Owner only | [`test_admin_management.py`](../../backend/tests/test_admin_management.py); [`admin-approvals.spec.js`](../../tests-api/admin-approvals.spec.js) |
| `staffService.getById` | Connected | Owner only | [`test_admin_management.py`](../../backend/tests/test_admin_management.py); [`admin-approvals.spec.js`](../../tests-api/admin-approvals.spec.js) |
| `staffService.update` | Connected | Owner only for details, approval settings, Danger Zone and lifecycle | [`test_admin_management.py`](../../backend/tests/test_admin_management.py); [`admin-approvals.spec.js`](../../tests-api/admin-approvals.spec.js) |

<!-- routes owner-profile owner-profile/saves admin-profile/email-change admin-email-requests owner-profile/email-change owner-email-requests -->
<!-- operations owner-and-admin-profiles -->
| Method, path and operation | Parameters | Body | Success responses | Transport security |
| --- | --- | --- | --- | --- |
| [`GET /api/owner-profile`](../../backend/contracts/openapi.json#L47069) · `ownerProfile` | — | — | 200 [ProfileView](../../backend/contracts/openapi.json#L9885) | StaffSession |
| [`POST /api/owner-profile`](../../backend/contracts/openapi.json#L47511) · `saveOwnerProfile` | header `Idempotency-Key`*, header `Origin`* | [ProfileSave](../../backend/contracts/openapi.json#L9866) | 200 [ProfileView](../../backend/contracts/openapi.json#L9885) | SessionCSRF + StaffSession |
| [`GET /api/owner-profile/saves/{key}`](../../backend/contracts/openapi.json#L48469) · `ownerProfileReceipt` | path `key`* | — | 200 [ProfileView](../../backend/contracts/openapi.json#L9885) | StaffSession |
| [`POST /api/admin-profile/email-change`](../../backend/contracts/openapi.json#L15039) · `requestAdminEmailChange` | header `Idempotency-Key`*, header `Origin`* | [EmailRequest](../../backend/contracts/openapi.json#L4735) | 200 [EmailState](../../backend/contracts/openapi.json#L4791) | SessionCSRF + StaffSession |
| [`GET /api/admin-email-requests/{key}`](../../backend/contracts/openapi.json#L14583) · `adminEmailRequestReceipt` | path `key`* | — | 200 [EmailState](../../backend/contracts/openapi.json#L4791) | StaffSession |
| [`POST /api/owner-profile/email-change`](../../backend/contracts/openapi.json#L47990) · `requestOwnerEmailChange` | header `Idempotency-Key`*, header `Origin`* | [EmailRequest](../../backend/contracts/openapi.json#L4735) | 200 [EmailState](../../backend/contracts/openapi.json#L4791) | SessionCSRF + StaffSession |
| [`GET /api/owner-email-requests/{key}`](../../backend/contracts/openapi.json#L46613) · `ownerEmailRequestReceipt` | path `key`* | — | 200 [EmailState](../../backend/contracts/openapi.json#L4791) | StaffSession |
<!-- /operations owner-and-admin-profiles -->

[API menu](index.md) · [Category workflows](#http-operations)

## Email verification

The portal context exposes optional `trainerEmailApproval` and `trainerEmailVerification` flags. A Trainer can request their own address change. Managers review the versioned Trainer and any pending change. A supervised Admin proposal sends nothing until approved. When managed verification is enabled a fresh reservation attempts delivery to the new address. The Owner, originating Admin or Trainer can use the send, verify, reconcile and cancel routes under their own authority. Only the affected account signs out after completion. `GET /auth/email-change` remains a self read. Managers read the Trainer’s pending request on the Trainer resource. The private `trainer_email_verification`, `trainer_email_superseded`, `trainer_email_cancelled` and `trainer_email_completed` messages contain no address, code or action.

`POST /auth/email-change/{change_id}/cancel` requires the current session, Origin and CSRF token. The holder, Owner or initiating Admin can withdraw an unverified request within their existing scope. The same actor may repeat cancellation for that ID after response loss. The receipt has state `superseded`. Cancellation records the actor and time, releases the address and any corrected predecessors, closes the private notice and retains the send budget. It never switches the login. Verification in progress must settle or be reconciled before cancellation.

Send, verify and reconcile lock the actor and target, record intent before a provider write, then recheck identity, session epoch, MFA and lease. Recover a lost response by reading back the original request. A completed change cannot resend a code.

<!-- routes trainers/email-change trainer-email-requests auth/email-change auth/email-change/send auth/email-change/verify auth/email-change/reconcile auth/email-change/cancel -->
<!-- operations email-verification -->
| Method, path and operation | Parameters | Body | Success responses | Transport security |
| --- | --- | --- | --- | --- |
| [`GET /api/trainers/{trainer_id}/email-change`](../../backend/contracts/openapi.json#L102355) · `pendingTrainerEmailChange` | path `trainer_id`* | — | 200 [PendingEmail](../../backend/contracts/openapi.json#L8405) | StaffSession |
| [`POST /api/trainers/{trainer_id}/email-change`](../../backend/contracts/openapi.json#L102809) · `requestTrainerEmailChange` | path `trainer_id`*, header `Idempotency-Key`*, header `Origin`* | [EmailRequest](../../backend/contracts/openapi.json#L4735) | 200 [EmailState](../../backend/contracts/openapi.json#L4791)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L566) | SessionCSRF + StaffSession |
| [`GET /api/trainer-email-requests/{key}`](../../backend/contracts/openapi.json#L97555) · `reconcileTrainerEmailRequest` | path `key`* | — | 200 [EmailState](../../backend/contracts/openapi.json#L4791)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L566) | StaffSession |
| [`GET /auth/email-change`](../../backend/contracts/openapi.json#L107633) · `pendingStaffEmailChange` | — | — | 200 [PendingEmail](../../backend/contracts/openapi.json#L8405) | StaffSession |
| [`POST /auth/email-change/{change_id}/send`](../../backend/contracts/openapi.json#L109011) · `sendStaffEmailCode` | path `change_id`*, header `Origin`* | — | 200 [EmailState](../../backend/contracts/openapi.json#L4791) | SessionCSRF + StaffSession |
| [`POST /auth/email-change/{change_id}/verify`](../../backend/contracts/openapi.json#L109478) · `verifyStaffEmailChange` | path `change_id`*, header `Origin`* | [EmailCode](../../backend/contracts/openapi.json#L4647) | 200 [EmailState](../../backend/contracts/openapi.json#L4791) | SessionCSRF + StaffSession |
| [`POST /auth/email-change/{change_id}/reconcile`](../../backend/contracts/openapi.json#L108544) · `reconcileStaffEmailChange` | path `change_id`*, header `Origin`* | — | 200 [EmailState](../../backend/contracts/openapi.json#L4791) | SessionCSRF + StaffSession |
| [`POST /auth/email-change/{change_id}/cancel`](../../backend/contracts/openapi.json#L108077) · `cancelStaffEmailChange` | path `change_id`*, header `Origin`* | — | 200 [EmailState](../../backend/contracts/openapi.json#L4791) | SessionCSRF + StaffSession |
<!-- /operations email-verification -->

[API menu](index.md) · [Category workflows](#http-operations)

## Staff onboarding

The Owner manages Admin accounts and their [permissions](#compatibility-and-permissions). The save receipt belongs to the original actor. Trainer creation can require an [Owner decision](#approval-decisions) before the invitation is reserved.

One [ordered locking query](../../backend/app/api/staff_authority.py) checks staff, linked Trainer, identity, account and session. Reserve a unique address or invitation under lock. Revalidate after provider calls. The same retry key must never issue a second invitation.

Supervised Trainer creation returns HTTP 202 before creating an account or sending an invitation. Approval reserves the Trainer and the original Admin invitation atomically. Dispatch follows the transaction. Check `/api/staff/trainer-creations/{request_key}` for pending, sending, sent or unknown delivery. Replaying approval cannot resend a sent or uncertain invitation. Each provider transition checks current Owner and originating Admin authority. A delivery failure leaves the approved decision intact.

**Browser operations**

| Named operation | Source status | Permission policy | Real API evidence owners |
| --- | --- | --- | --- |
| `staffService.createAdmin` | Connected | owner | [`test_admin_api.py`](../../backend/tests/test_admin_api.py); [`staff.spec.js`](../../tests-api/staff.spec.js) |
| `trainerService.create` | Connected | Owner or delegated Admin may submit rates. Other Admins use server defaults. | [`test_trainer_creation.py`](../../backend/tests/test_trainer_creation.py); [`staff.spec.js`](../../tests-api/staff.spec.js) |

<!-- routes portal/admins staff/admins staff/admins/changes staff/trainers staff/trainer-creations -->
<!-- operations staff-onboarding -->
| Method, path and operation | Parameters | Body | Success responses | Transport security |
| --- | --- | --- | --- | --- |
| [`GET /api/portal/admins`](../../backend/contracts/openapi.json#L55254) · `readPortalAdminPage` | query `page`, query `query`, query `status`, query `gender` | — | 200 [AdminPage](../../backend/contracts/openapi.json#L266) | SessionCSRF + StaffSession |
| [`GET /api/staff/admins`](../../backend/contracts/openapi.json#L92352) · `list_admins_api_staff_admins_get` | — | — | 200 List of [AdminDetails](../../backend/contracts/openapi.json#L216) | StaffSession |
| [`POST /api/staff/admins`](../../backend/contracts/openapi.json#L92798) · `createAdmin` | header `Idempotency-Key`*, header `Origin`* | [NewAdmin](../../backend/contracts/openapi.json#L6255) | 200 [AdminCreated](../../backend/contracts/openapi.json#L149) | SessionCSRF + StaffSession |
| [`GET /api/staff/admins/{identity}`](../../backend/contracts/openapi.json#L93733) · `get_admin_api_staff_admins__identity__get` | path `identity`* | — | 200 [AdminDetails](../../backend/contracts/openapi.json#L216) | StaffSession |
| [`POST /api/staff/admins/{identity}`](../../backend/contracts/openapi.json#L94187) · `update_admin_api_staff_admins__identity__post` | path `identity`*, header `Idempotency-Key`*, header `Origin`* | [AdminUpdate](../../backend/contracts/openapi.json#L415) | 200 [AdminDetails](../../backend/contracts/openapi.json#L216) | SessionCSRF + StaffSession |
| [`GET /api/staff/admins/changes/{key}`](../../backend/contracts/openapi.json#L93277) · `recover_admin_api_staff_admins_changes__key__get` | path `key`* | — | 200 [AdminDetails](../../backend/contracts/openapi.json#L216) | StaffSession |
| [`POST /api/staff/trainers`](../../backend/contracts/openapi.json#L95156) · `createTrainer` | header `Idempotency-Key`*, header `Origin`* | [NewTrainer](../../backend/contracts/openapi.json#L6462) | 200 [TrainerCreated](../../backend/contracts/openapi.json#L13702)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L566) | SessionCSRF + StaffSession |
| [`GET /api/staff/trainer-creations/{request_key}`](../../backend/contracts/openapi.json#L94676) · `reconcileTrainerCreation` | path `request_key`* | — | 200 [TrainerCreated](../../backend/contracts/openapi.json#L13702)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L566) | StaffSession |
<!-- /operations staff-onboarding -->

[API menu](index.md) · [Category workflows](#http-operations)

## Compatibility and permissions

Admin permissions are saved with the [Admin account](#staff-onboarding). The routes here update Trainer permissions. Both screens show a check for direct action. The stored flag depends on the kind of permission.

| Screen | Checked | Unchecked | Default for new records |
| --- | --- | --- | --- |
| Admin Permissions | Direct action within role scope, `approvalNeeded[field] = false` | Owner must approve, stored as `true` | 15 checked. Only Manage the Exercise Library and Manage content require approval. |
| Trainer scheduling permissions | Direct action, stored as `false` | Approval required, stored as `true` | Owner creation starts with four checked. Admin creation starts with four unchecked. |
| Trainer client and package grants | Grant enabled, stored as `true` | No grant, stored as `false` | Both checked for Owner creation. Admin creation starts with both unchecked. Changing either requires Manage Trainer Permissions. |

The Owner may include `dangerZone` when updating an Admin with `operation: "approvals"`. Supply all three booleans together. Omitting the object preserves the stored grants for older callers. Any change invalidates this Admin’s login sessions. A stale version conflicts and a retry uses the original request key.

| Danger Zone field | Access when true |
| --- | --- |
| Manage Trainer Rates (`trainerRates`) | View and edit rates and submit initial Trainer rates |
| Manage Remuneration (`remuneration`) | Read all pay cycles and details, approve individual Trainers and use Approve All |
| Manage Trainer Permissions (`trainerGrants`) | Edit any of the four scheduling permissions and two client and package permissions, individually |

All three default to false. Admin session identity and Owner-managed Admin details expose these grants. Only the server’s locked staff row authorizes commands. The Trainer creation approval rule still applies. The assignment rule governs assignments and their reversal. New Trainer permission edits require the dedicated grant and take effect directly. Earlier proposals retain their request keys and decisions recheck the originating Admin’s current grants.

See [Admin defaults](../../src/app/adminApprovals.js), [Admin form mapping](../../src/features/staff/AdminManagementPage.jsx) and [Trainer form mapping](../../src/features/trainers/TrainerPermissions.jsx). Saving the same displayed state must round-trip without flipping the stored policy. Permission checks still apply to the record and actor at commit time.

Older installed apps can omit `approvalNeeded.managePackages`. Creation leaves that grant off. An edit preserves its stored value under the same version check. An explicit change requires the Owner or an Admin with Manage Trainer Permissions. Retries retain the original five-field request identity for both [creation](../../backend/app/api/trainer_creation.py) and [permission edits](../../backend/app/api/trainer_approvals.py).

The four scheduling flags in `approvalNeeded` mean approval is required when true. The two explicit grants `addClient` and `managePackages` allow the action when true. Owner creation defaults to four false flags and both grants true. Admin creation defaults to the inverse. Context exposes `canAddClient` and `canManagePackages`. Either grant makes package choices available during initial preparation. Migration 0063 initializes the separate package grant to false for existing Trainers.

**Browser operations**

| Named operation | Source status | Permission policy | Real API evidence owners |
| --- | --- | --- | --- |
| `trainerService.updateAutonomy` | Connected | Owner or Admin with Manage Trainer Permissions for all six controls | [`test_trainer_approvals.py`](../../backend/tests/test_trainer_approvals.py); [`records.spec.js`](../../tests-api/records.spec.js) |

<!-- routes trainers/approvals trainer-approval-saves -->
<!-- operations compatibility-and-permissions -->
| Method, path and operation | Parameters | Body | Success responses | Transport security |
| --- | --- | --- | --- | --- |
| [`POST /api/trainers/{trainer_id}/approvals`](../../backend/contracts/openapi.json#L99897) · `saveTrainerApprovals` | path `trainer_id`*, header `Idempotency-Key`*, header `Origin`* | [SaveApprovals](../../backend/contracts/openapi.json#L11491) | 200 [ApprovalState](../../backend/contracts/openapi.json#L593)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L566) | SessionCSRF + StaffSession |
| [`GET /api/trainer-approval-saves/{request_key}`](../../backend/contracts/openapi.json#L95659) · `reconcileTrainerApprovals` | path `request_key`* | — | 200 [ApprovalState](../../backend/contracts/openapi.json#L593)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L566) | StaffSession |
<!-- /operations compatibility-and-permissions -->

[API menu](index.md) · [Category workflows](#http-operations)

## Trainer details and availability

For trainers awaiting their first slot, `availability_pending_approval` is true when a pending availability request for the current trainer version contains a proposed slot. Only saved or approved availability clears `awaiting_availability`.

Personal details, rates and availability each have their own save receipt. For a login address change, use [email verification](#email-verification).

**Browser operations**

| Named operation | Source status | Permission policy | Real API evidence owners |
| --- | --- | --- | --- |
| `trainerService.saveAvailability` | Connected | active Trainer editing self | [`test_trainer_availability.py`](../../backend/tests/test_trainer_availability.py); [`records.spec.js`](../../tests-api/records.spec.js) |
| `trainerService.getAll` | Connected | authenticated | [`test_directory_api.py`](../../backend/tests/test_directory_api.py); [`records.spec.js`](../../tests-api/records.spec.js) |
| `trainerService.getActive` | Connected | authenticated | [`test_directory_api.py`](../../backend/tests/test_directory_api.py); [`records.spec.js`](../../tests-api/records.spec.js) |
| `trainerService.getById` | Connected | authenticated | [`test_directory_api.py`](../../backend/tests/test_directory_api.py); [`records.spec.js`](../../tests-api/records.spec.js) |
| `trainerService.isSelectableForAvailability` | Local | authenticated | [directory unit tests](../../src/services/apiDirectory.test.js); no HTTP operation |
| `trainerService.update` | Connected | Manager profile/name edits; own active Trainer non-name profile fields; Owner or delegated rate editor for rates, verified email before switching | [profile](../../backend/tests/test_trainer_details.py); [rates](../../backend/tests/test_trainer_rates.py); [email](../../backend/tests/test_email_corrections.py); [browser](../../tests-api/email-corrections.spec.js) |

<!-- routes trainers trainers/personal-details trainer-detail-saves trainers/rates trainer-rate-saves trainers/availability trainer-availability-saves -->
<!-- operations trainer-details-and-availability -->
| Method, path and operation | Parameters | Body | Success responses | Transport security |
| --- | --- | --- | --- | --- |
| [`GET /api/trainers`](../../backend/contracts/openapi.json#L98971) · `listTrainers` | query `limit`, query `offset` | — | 200 [Page_TrainerSummary_](../../backend/contracts/openapi.json#L7565) | StaffSession |
| [`GET /api/trainers/{trainer_id}`](../../backend/contracts/openapi.json#L99441) · `getTrainer` | path `trainer_id`* | — | 200 [TrainerSummary](../../backend/contracts/openapi.json#L14203) | StaffSession |
| [`POST /api/trainers/{trainer_id}/personal-details`](../../backend/contracts/openapi.json#L103322) · `saveTrainerDetails` | path `trainer_id`*, header `Idempotency-Key`*, header `Origin`* | [SaveTrainerDetails](../../backend/contracts/openapi.json#L12201) | 200 [RateState](../../backend/contracts/openapi.json#L10076)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L566) | SessionCSRF + StaffSession |
| [`GET /api/trainer-detail-saves/{request_key}`](../../backend/contracts/openapi.json#L97075) · `reconcileTrainerDetails` | path `request_key`* | — | 200 [RateState](../../backend/contracts/openapi.json#L10076)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L566) | StaffSession |
| [`POST /api/trainers/{trainer_id}/rates`](../../backend/contracts/openapi.json#L103835) · `saveTrainerRates` | path `trainer_id`*, header `Idempotency-Key`*, header `Origin`* | [SaveRates](../../backend/contracts/openapi.json#L11994) | 200 [RateState](../../backend/contracts/openapi.json#L10076) | SessionCSRF + StaffSession |
| [`GET /api/trainer-rate-saves/{request_key}`](../../backend/contracts/openapi.json#L98035) · `reconcileTrainerRates` | path `request_key`* | — | 200 [RateState](../../backend/contracts/openapi.json#L10076) | StaffSession |
| [`POST /api/trainers/{trainer_id}/availability`](../../backend/contracts/openapi.json#L100410) · `saveTrainerAvailability` | path `trainer_id`*, header `Idempotency-Key`*, header `Origin`* | [SaveAvailability](../../backend/contracts/openapi.json#L11624) | 200 [AvailabilityState](../../backend/contracts/openapi.json#L1285) | SessionCSRF + StaffSession |
| [`GET /api/trainer-availability-saves/{request_key}`](../../backend/contracts/openapi.json#L96139) · `reconcileTrainerAvailability` | path `request_key`* | — | 200 [AvailabilityState](../../backend/contracts/openapi.json#L1285) | StaffSession |
<!-- /operations trainer-details-and-availability -->

[API menu](index.md) · [Category workflows](#http-operations)

## Trainer deactivation

Load sessions and alternatives together. [Index overlapping intervals](../../backend/app/api/trainer_deactivation.py) once per review and group notice recipients. Recheck assignment and finality after locking before moving bookings and revoking access atomically.

**Browser operations**

| Named operation | Source status | Permission policy | Real API evidence owners |
| --- | --- | --- | --- |
| `trainerService.deactivate` | Connected | Owner/Admin only; all remaining active-client/purchase sessions require available replacements | [`test_trainer_deactivation.py`](../../backend/tests/test_trainer_deactivation.py); [`records.spec.js`](../../tests-api/records.spec.js) |
| `trainerService.reactivate` | Connected | Owner/Admin | [`test_trainer_reactivation.py`](../../backend/tests/test_trainer_reactivation.py); [`records.spec.js`](../../tests-api/records.spec.js) |

<!-- routes trainers/deactivation-review trainers/deactivation trainer-deactivations trainers/reactivation trainer-reactivations -->
<!-- operations trainer-deactivation -->
| Method, path and operation | Parameters | Body | Success responses | Transport security |
| --- | --- | --- | --- | --- |
| [`GET /api/trainers/{trainer_id}/deactivation-review`](../../backend/contracts/openapi.json#L101412) · `reviewTrainerDeactivation` | path `trainer_id`* | — | 200 [TrainerDeactivationReview](../../backend/contracts/openapi.json#L13765) | StaffSession |
| [`POST /api/trainers/{trainer_id}/deactivation-review`](../../backend/contracts/openapi.json#L101866) · `previewTrainerDeactivation` | path `trainer_id`*, header `Idempotency-Key`*, header `Origin`* | [TrainerDeactivationSelection](../../backend/contracts/openapi.json#L13829) | 200 [TrainerDeactivationReview](../../backend/contracts/openapi.json#L13765) | SessionCSRF + StaffSession |
| [`POST /api/trainers/{trainer_id}/deactivation`](../../backend/contracts/openapi.json#L100899) · `saveTrainerDeactivation` | path `trainer_id`*, header `Idempotency-Key`*, header `Origin`* | [TrainerDeactivationSelection](../../backend/contracts/openapi.json#L13829) | 200 [TrainerDeactivationState](../../backend/contracts/openapi.json#L13954)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L566) | SessionCSRF + StaffSession |
| [`GET /api/trainer-deactivations/{request_key}`](../../backend/contracts/openapi.json#L96595) · `reconcileTrainerDeactivation` | path `request_key`* | — | 200 [TrainerDeactivationState](../../backend/contracts/openapi.json#L13954)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L566) | StaffSession |
| [`GET /api/trainers/{trainer_id}/reactivation`](../../backend/contracts/openapi.json#L104324) · `reviewTrainerReactivation` | path `trainer_id`* | — | 200 [ReactivationReview](../../backend/contracts/openapi.json#L10189) | StaffSession |
| [`POST /api/trainers/{trainer_id}/reactivation`](../../backend/contracts/openapi.json#L104778) · `reactivateTrainer` | path `trainer_id`*, header `Idempotency-Key`*, header `Origin`* | [ReactivateTrainer](../../backend/contracts/openapi.json#L10120) | 200 [ReactivationState](../../backend/contracts/openapi.json#L10236)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L566) | SessionCSRF + StaffSession |
| [`GET /api/trainer-reactivations/{request_key}`](../../backend/contracts/openapi.json#L98491) · `reconcileTrainerReactivation` | path `request_key`* | — | 200 [ReactivationState](../../backend/contracts/openapi.json#L10236)<br>202 [ApprovalPending](../../backend/contracts/openapi.json#L566) | StaffSession |
<!-- /operations trainer-deactivation -->

[API menu](index.md) · [Category workflows](#http-operations)

## Bounded Admin approval reads

`GET /api/portal/approvals?page=1` reads the actual frozen Admin operation proposals, separately from their inbox notices. It requires authenticated session binding and current operations authority. Owner sees all proposals. Admin sees only their own. Trainer is denied. SQL count and stable created-at-descending/ID ordering precede OFFSET/LIMIT 10. The response contains `identity`, `page`, `pageCount`, `total`, `subject:null`, `items:AdminRequestView[]`. `?subject=<UUID>` uses the identical actor scope, returns one complete review record, or 404. It supports recovering an original pending decision outside the current page.

The browser stores exact pages/subjects in per-login memory (approval freshness of two minutes, three list pages, shared detail working set). Fresh opens share/reuse reads. Explicit Refresh can revalidate the visible page. Original uncertain decisions reconcile their actor-owned receipt separately and never use a cached result as proof of completion. Decisions continue to enforce reviewed versions and current authority transactionally. See [Approval decisions](#approval-decisions) for writes and lost responses.

<!-- routes portal/approvals admin-requests admin-requests/attachment admin-requests/attachment/check -->
<!-- operations bounded-admin-approval-reads -->
| Method, path and operation | Parameters | Body | Success responses | Transport security |
| --- | --- | --- | --- | --- |
| [`GET /api/portal/approvals`](../../backend/contracts/openapi.json#L55750) · `readPortalApprovalPage` | query `page`, query `subject` | — | 200 [ApprovalPage](../../backend/contracts/openapi.json#L514) | SessionCSRF + StaffSession |
| [`GET /api/admin-requests`](../../backend/contracts/openapi.json#L15518) · `list_requests_api_admin_requests_get` | — | — | 200 List of [AdminRequestView](../../backend/contracts/openapi.json#L325) | StaffSession |
| [`GET /api/admin-requests/{identity}/attachment`](../../backend/contracts/openapi.json#L16422) · `attachment_api_admin_requests__identity__attachment_get` | path `identity`* | — | 200 [ReadLease](../../backend/contracts/openapi.json#L10263) | StaffSession |
| [`GET /api/admin-requests/{identity}/attachment/check`](../../backend/contracts/openapi.json#L16878) · `check_attachment_api_admin_requests__identity__attachment_check_get` | path `identity`*, query `version`* | — | 200 [MediaReadCheck](../../backend/contracts/openapi.json#L5814) | StaffSession |
<!-- /operations bounded-admin-approval-reads -->

[API menu](index.md) · [Category workflows](#http-operations)

## Approval decisions

A supervised Admin action creates a proposal. For example, `POST /api/content` returns HTTP 202 `{"approvalPending":true,"requestId":"33333333-3333-4333-8333-333333333333","message":"Submitted for Owner approval. No changes have been applied."}`. The same actor repeating the same intent receives the original proposal. A supervised [package save](clients-and-packages.md#package-command-examples) follows the same rule. Each command keeps its own receipt.

The Owner can submit `{"expectedVersion":1,"decision":"approved"}` or choose `rejected`. The originating Admin can cancel with `cancelled`. A successful decision returns the next version, terminal status, resolver and timestamp. Approval rechecks the reviewed record and active Admin. A stale record or deactivated Admin leaves the proposal pending and returns HTTP 409 without applying the change.

Recover an interrupted decision with its own actor-private receipt. A pending proposal is a known result. These rules cover supervised client, Trainer, assessment, scheduling and session changes. Downloads and uploads are exempt. [Exercise Library](sessions-and-media.md#exercise-library-and-sharing) approval covers the full details and attachment proposal at Save. Progress and session PDF sharing have separate approval settings.

Read the scoped proposal with the actor’s receipt. Reuse [locks](../../backend/app/api/transaction_locks.py) only in the transaction or savepoint that acquired them. Serialize cancellation against approval and recheck authority across external calls.

<!-- routes admin-requests/decision admin-requests/decisions -->
<!-- operations approval-decisions -->
| Method, path and operation | Parameters | Body | Success responses | Transport security |
| --- | --- | --- | --- | --- |
| [`POST /api/admin-requests/{identity}/decision`](../../backend/contracts/openapi.json#L17343) · `decide_request_api_admin_requests__identity__decision_post` | path `identity`*, header `Idempotency-Key`*, header `Origin`* | [AdminDecision](../../backend/contracts/openapi.json#L191) | 200 [AdminRequestView](../../backend/contracts/openapi.json#L325) | SessionCSRF + StaffSession |
| [`GET /api/admin-requests/decisions/{key}`](../../backend/contracts/openapi.json#L15966) · `recover_decision_api_admin_requests_decisions__key__get` | path `key`* | — | 200 [AdminRequestView](../../backend/contracts/openapi.json#L325) | StaffSession |
<!-- /operations approval-decisions -->

[API menu](index.md) · [Category workflows](#http-operations)
