# Database schema

*Documentation review · 31 December 2026, 11:52 SGT*

The source map covers **116 application PostgreSQL tables** through the 73 Alembic revisions ending at `20261231_0073`. It excludes migration bookkeeping (`alembic_version`), PostgreSQL system tables and test-only fixtures. The original inventory was reviewed against `68b2eb2`.

**Deployment distinction:** this is a source-derived schema map verified in disposable local PostgreSQL 17.11. It is not an inspection of deployed RDS or customer records; the deployed migration head remains separately verified during release. Table presence does not certify provider, device or production acceptance.

The schema owners are [SQLAlchemy models](../../backend/app/models), [Alembic migrations](../../backend/migrations/versions) and [database configuration](../../backend/app/database.py). [Business rules](../business-rules.md) own domain requirements; [Data lifecycle](../data-lifecycle.md) owns retention/deletion; [Runbook](../runbook.md) owns migration and restore operations. This document owns table structure and relationships.

[Revision 0063](../../backend/migrations/versions/20261214_0063_trainer_packages.py) separates `trainers.can_manage_packages` from client access and defaults it to false. [Revision 0064](../../backend/migrations/versions/20261215_0064_pending_clients.py) adds `clients.requires_intake` and `trainers.awaiting_availability`. Only intake clients may lack an assigned trainer. The mutation journal also accepts that missing assignment. [Revision 0065](../../backend/migrations/versions/20261215_0065_approval_batch.py) adds the indexed `remuneration_approvals.batch_id` and permits approvals in a started cycle. The deferred totals check still reconciles every line, minute and cent.

[Revision 0066](../../backend/migrations/versions/20261217_0066_admin_grants.py) adds three non-null flags to `staff_users`. Only Admin rows can enable them. All start false. Revoke grants before downgrade. The existing Admin management receipt keeps the reviewed permissions before and after each save.

[Revision 0069](../../backend/migrations/versions/20261218_0069_device_alerts.py) adds the two push tables, the transaction marker `messages.delivery_xid` and the optional `email_deliveries.initiator_id` for private failure notices. The separate [WebSocket table](../deployment/workflows/index.md#live-inbox-and-device-alerts) holds temporary routing records only.

[Revision 0070](../../backend/migrations/versions/20261220_0070_first_sign_in.py) adds `staff_invitations.first_sign_in_pending`. Existing invited Trainers with a retained session, enrolled daily factor or recovery receipt are treated as established. Invited Trainers without any of that evidence appear Pending until they finish sign-in. The next successful login clears the flag in the same transaction as the new session. Sign-out, session cleanup and authenticator recovery leave it cleared.

[Revision 0073](../../backend/migrations/versions/20261231_0073_assign_later.py) allows a missing current Trainer on unfinished sessions, their archives and mutation snapshots. A session transfer can record an empty previous assignment. Completed sessions and package ownership still require a Trainer. Undo retains the original attribution. Downgrade refuses any retained null evidence.

[Revision 0072](../../backend/migrations/versions/20261221_0072_quiet_session_content.py) allows quiet handoff receipts and a single reversal of package deactivation with deletion.

[Revision 0071](../../backend/migrations/versions/20261220_0071_health_form_exchange.py) adds trainers.can_exchange_health_forms, enabled by default. Admins use the existing inverse assessments flag. Existing staff start with Manage Health Forms enabled. Mixed schedule, client, Trainer or session groups migrate to blocked. Pending requests stop the migration before it changes any settings.

## Overview

FastAPI persists staff identity, client/package/session state and immutable command/history evidence in PostgreSQL. Cognito owns provider authentication and S3 owns media objects; neither is a second relational database inside this schema.

```mermaid
flowchart LR
  API["FastAPI + SQLAlchemy"] --> DB["PostgreSQL · 116 application tables"]
  DB --> G0["Staff identity and authentication · 12"]
  DB --> G1["Clients and package purchases · 10"]
  DB --> G2["Sessions, plans and completion · 12"]
  DB --> G3["Requests, decisions and messages · 7"]
  DB --> G4["Assessments and financial/report evidence · 6"]
  DB --> G5["Content and protected media · 5"]
  DB --> G6["Archival and permitted Undo · 19"]
  DB --> G7["Command receipts and access evidence · 34"]
  DB --> G8["Owner contact profile and receipt · 2"]
  DB --> G9["Transactional email and receipt · 2"]
  DB --> G10["Session sign-offs and assessment PDF exchange · 4"]
```

## Reading the diagrams

These use crow’s-foot ER notation: `||` means exactly one, `o|` zero or one, and `o{` zero or many. A parent can have no children even when each child must reference a parent. Solid ER lines below show selected declared PostgreSQL foreign keys, not every relationship. `PK` means primary key; `UK` means unique constraint/index. Composite keys are written together; they must not be read as separate single-column relationships.

The inventories cover every application table once, with primary/unique keys and a source link. Diagrams intentionally omit most actor links and repeated receipt fields. Full columns, nullability, partial-index predicates, checks, deferral and trigger definitions remain in the linked source. IDs embedded in JSON or references to Cognito/S3 are not SQL foreign keys. Unique nullable columns follow PostgreSQL null semantics and do not require every row to have a value.

## PostgreSQL: Staff identity and authentication

```mermaid
erDiagram
  staff_users ||--o{ staff_identities : "user_id"
  staff_users ||--o| auth_accounts : "user_id"
  staff_users ||--o{ auth_flows : "user_id"
  staff_identities ||--o{ auth_sessions : "identity_id, user_id"
  staff_users o|--o| trainers : "user_id, user_role"
  trainers ||--o{ trainer_availability : "trainer_id"
  staff_users ||--o| admin_profiles : "user_id, user_role"
  admin_profiles ||--o{ admin_approval_requirements : "user_id"
```

Clients do not receive staff login accounts. `trainers.user_id` is nullable; a Trainer profile need not yet have an associated login. Trainer/Admin role membership uses composite `(user_id, user_role)` foreign keys to `staff_users(id, role)`. `admin_approval_requirements.user_id` references **admin_profiles.id**, despite its column name. Provider issuer/subject values identify external Cognito accounts; they are not foreign keys to Cognito. Session tokens are ciphertext, and browser handles are hashed.

| Table | Key | Purpose |
| --- | --- | --- |
| [`staff_users`](../../backend/app/models/people.py) | PK: `id`; UK: `email`; `id, role` | Staff login role, active status and account version; clients are not staff users. |
| [`staff_identities`](../../backend/app/models/people.py) | PK: `id`; UK: `id, user_id`; `issuer, subject`; `user_id, issuer` | Provider issuer/subject and username linked to the local staff account. |
| [`auth_accounts`](../../backend/app/models/authentication.py) | PK: `user_id` | Account-wide revocation epoch and pending authentication barrier. |
| [`auth_flows`](../../backend/app/models/authentication.py) | PK: `id`; UK: `handle_hash` | Expiring sign-in/recovery challenge state and bounded attempts. |
| [`authenticator_resets`](../../backend/app/models/authentication.py) | PK request UUID, actor and target identity FKs | Reset receipt and completion time |
| [`auth_daily_factors`](../../backend/app/models/authentication.py) | PK/FK: `user_id` → staff_users; pending session FK → auth_sessions | Encrypted active/pending daily factor, consumed step, bounded attempts and pending expiry; local feature remains off. |
| [`auth_sessions`](../../backend/app/models/authentication.py) | PK: `id`; UK: `handle_hash` | Hashed session handles, encrypted provider tokens, expiry and refresh leases. |
| [`trainers`](../../backend/app/models/people.py) | PK: `id`; UK: `email`; `user_id` | Trainer profile, rates, approval policy and optional staff-account association. |
| [`trainer_availability`](../../backend/app/models/people.py) | PK: `id`; UK: `trainer_id, weekday, starts_at, ends_at` | Trainer weekly availability intervals. |
| [`admin_profiles`](../../backend/app/models/staff.py) | PK: `id`; UK: `user_id` | Admin personal details linked to an Admin-role staff account. |
| [`admin_approval_requirements`](../../backend/app/models/admin_management.py) | PK: `user_id, area` | Inverse Admin permission flags. A required flag blocks the corresponding action. |
| [`staff_invitations`](../../backend/app/models/staff.py) | PK: `id`; UK: `request_key`; `user_id` | Provisioning, delivery evidence and first sign-in state for invited Trainers. The hourly limit uses an index on `(actor_id, created_at)`. |
| [`staff_email_changes`](../../backend/app/models/email_changes.py) | PK: `id`; UK: `actor_id, request_key`; `supersedes_id`; `new_email` (partial; see source); `user_id` (partial; see source) | Verified login-email changes, provider evidence and superseded attempts. |

## PostgreSQL: Clients and package purchases

```mermaid
erDiagram
  clients ||--o{ client_people : "client_id"
  clients ||--o{ package_purchases : "client_id"
  package_templates ||--o{ package_template_revisions : "template_id"
  package_template_revisions ||--o{ package_purchases : "template_id, template_revision"
  package_purchases ||--o{ purchase_schedule_slots : "purchase_id"
  package_purchases ||--o{ purchase_preferences : "purchase_id"
  assignment_events ||--o{ assignment_changes : "event_id"
```

Each purchase owns its Trainer and schedule independently. `clients.trainer_id` is the default association, not a substitute for every purchase’s assignment. The purchase links to an exact template revision with `(template_id, template_revision)`; purchased terms remain snapshots. Purchase validity periods may overlap, but the migrated database retains `uq_current_purchase`: unique `client_id` where `stage = 'current'`. This limits the designated current slot, not all active/queued purchases. The index is migration-owned and absent from current model index declarations; inspect migrated PostgreSQL rather than inferring constraints from models alone. Lifecycle history includes optional target references and a one-target check.

| Table | Key | Purpose |
| --- | --- | --- |
| [`clients`](../../backend/app/models/people.py) | PK: `id` | Individual/couple account, default Trainer, active status and general notes. |
| [`client_people`](../../backend/app/models/people.py) | PK: `id`; UK: `client_id, position` | Named people within a client account, personal/health/emergency details. |
| [`lifecycle_events`](../../backend/app/models/people.py) | PK: `id` | Attributable client, purchase or Trainer activation/deactivation history. |
| [`package_templates`](../../backend/app/models/training.py) | PK: `id` | Stable package catalogue identity and active status. |
| [`package_template_revisions`](../../backend/app/models/training.py) | PK: `id`; UK: `template_id, revision` | Numbered purchased-term definitions with actor evidence. |
| [`package_purchases`](../../backend/app/models/training.py) | PK: `id`; UK: `id, client_id`; `client_id` (partial; see source) | Client purchase, immutable original terms, current Trainer and lifecycle stage. |
| [`purchase_schedule_slots`](../../backend/app/models/training.py) | PK: `id`; UK: `id, purchase_id`; `purchase_id, weekday` | Current fixed-weekly slots and original purchased schedule snapshot. |
| [`purchase_preferences`](../../backend/app/models/training.py) | PK: `id`; UK: `purchase_id, weekday, starts_at, ends_at` | Preferred weekly time intervals attached to a purchase. |
| [`assignment_events`](../../backend/app/models/training.py) | PK: `id` | Client reassignment actor and old/new Trainer evidence. |
| [`assignment_changes`](../../backend/app/models/training.py) | PK: `id`; UK: `event_id, purchase_id`; `event_id, session_id` | Exact purchase/session changes belonging to a reassignment event. |

## PostgreSQL: Sessions, plans and completion

### Midnight bookings

PostgreSQL `TIME` stores the end of a day as `24:00:00`. This keeps the ordering constraints, interval comparisons and pay calculations exact. The [connection adapters](../../backend/app/postgres_time.py) preserve that boundary for individual times and arrays. Python has no hour 24, so [schedule calculations](../../backend/app/schedule_time.py) reserve `time.max` in memory for minute 1440. The app displays `00:00`. Existing 23:59 ends keep their original meaning.

No migration is required. Once a midnight end is stored, use an API build with these adapters when rolling back. Older Python readers cannot decode that value.

### Session tables

```mermaid
erDiagram
  package_purchases ||--o{ session_identities : "purchase_id, client_id"
  session_identities ||--o| training_sessions : "id, purchase_id, client_id"
  session_identities ||--o| session_trainer_attributions : "session_id"
  session_identities ||--o{ exercise_plan_items : "session_id"
  exercise_plan_items ||--o{ exercise_plan_details : "plan_item_id"
  exercise_plan_items o|--o| exercise_results : "plan_item_id, session_id"
  exercise_results ||--o{ exercise_result_revisions : "result_id"
  training_sessions ||--o{ acknowledgements : "session_id"
  training_sessions ||--o| credit_debits : "session_id, purchase_id, client_id"
```

`session_identities` survives when a live `training_sessions` row is archived; history, plans and several receipts reference this stable identity. Composite session/purchase/client and slot/purchase foreign keys prevent mixed scope. Booked sessions require a date/time/number; open sessions require those fields to be absent. The assignment history additionally links to a source session event. Acknowledgements reference live sessions; `credit_debits.session_id` is unique. Diagram edges omit secondary actor, Trainer and copied-from links to stay readable.

| Table | Key | Purpose |
| --- | --- | --- |
| [`session_identities`](../../backend/app/models/package_actions.py) | PK: `id`; UK: `id, purchase_id, client_id` | Stable session/purchase/client identity retained through archival. |
| [`training_sessions`](../../backend/app/models/training.py) | PK: `id`; UK: `id, purchase_id, client_id`; `purchase_id, session_number` | Live scheduled/open session, assigned Trainer, comments and summary. |
| [`session_events`](../../backend/app/models/communications.py) | PK: `id` | Session action/decision history and old/new scheduling or Trainer facts. |
| [`session_trainer_attributions`](../../backend/app/models/session_attribution.py) | PK: `session_id` | Original and performed-by Trainer attribution with evidence state. |
| [`session_trainer_assignment_history`](../../backend/app/models/session_attribution.py) | PK: `event_id` | Assignment history bound to its source session event. |
| [`exercises`](../../backend/app/models/training.py) | PK: `id`; UK: `lower(btrim(name::text))` | Exercise library description, active status and optional published media. |
| [`exercise_plan_items`](../../backend/app/models/training.py) | PK: `id`; UK: `id, session_id`; `session_id, position` | Ordered session plan, optional library source and retired-item marker. |
| [`exercise_plan_details`](../../backend/app/models/training.py) | PK: `id`; UK: `plan_item_id, detail_key`; `plan_item_id, position` | Ordered free-text instructions within a plan item. |
| [`exercise_results`](../../backend/app/models/training.py) | PK: `id`; UK: `session_id, plan_item_id` | Session outcomes, optional matching plan item and retired-result marker. |
| [`exercise_result_revisions`](../../backend/app/models/training.py) | PK: `id`; UK: `result_id, result_version` | Attributable immutable outcome revision history. |
| [`acknowledgements`](../../backend/app/models/training.py) | PK: `id`; UK: `id, session_id`; `session_id, sequence` | Session signature/no-show evidence and bounded acknowledgement sequence. |
| [`credit_debits`](../../backend/app/models/training.py) | PK: `id`; UK: `session_id` | One negative-one credit debit per completed session. |

## PostgreSQL: Requests, decisions and messages

```mermaid
erDiagram
  change_requests ||--o{ request_slots : "request_id"
  change_requests ||--o{ request_events : "request_id"
  change_requests o|--o{ messages : "request_id"
  messages ||--o{ message_receipts : "message_id"
  staff_users ||--o{ message_receipts : "user_id"
  admin_operation_requests ||--o| admin_operation_decisions : "proposal_id"
```

Scheduling requests and Admin operation proposals are different tables and authority paths. Admin proposals keep target/payload meaning in application-validated data; a UUID inside JSON is not a foreign key. Message kind/scope and access still require server validation. `message_receipts` is per-user read state; `message_read_receipts` below is the immutable command result used for recovery.

| Table | Key | Purpose |
| --- | --- | --- |
| [`change_requests`](../../backend/app/models/communications.py) | PK: `id` | Reviewed scheduling/change proposal, original scope and resolution state. |
| [`request_slots`](../../backend/app/models/communications.py) | PK: `id`; UK: `request_id, side, slot_identity` | Weekly intervals attached to a change request. |
| [`request_events`](../../backend/app/models/communications.py) | PK: `id`; UK: `request_id, sequence` | Attributable request decision history. |
| [`admin_operation_requests`](../../backend/app/models/admin_requests.py) | PK: `id`; UK: `actor_id, request_key` | Frozen Admin operation proposal, payload digest and resolution state. |
| [`admin_operation_decisions`](../../backend/app/models/admin_requests.py) | PK: `id`; UK: `actor_id, request_key`; `proposal_id` | Immutable Owner decision or originating-Admin cancellation evidence. |
| [`push_devices`](../../backend/app/models/push.py) | PK `endpoint_hash`, unique `binding` | Encrypted subscription bound to an authenticated session. |
| [`push_policy`](../../backend/app/models/push.py) | PK `singleton` | Operator-owned global and per-event role switches. Disabled by default. |
| [`messages`](../../backend/app/models/communications.py) | PK: `id` | Typed notifications linked to applicable domain records. |
| [`message_receipts`](../../backend/app/models/communications.py) | PK: `id`; UK: `message_id, user_id` | Per-user message delivery/read state. |

## PostgreSQL: Assessments and financial/report evidence

```mermaid
erDiagram
  client_people ||--o{ client_assessments : "client_person_id"
  assessment_form_versions ||--o{ client_assessments : "form_id, form_version"
  client_assessments ||--o{ client_assessment_revisions : "assessment_id, form_id, form_version"
  remuneration_approvals ||--o{ remuneration_lines : "approval_id, trainer_id"
  acknowledgements ||--o| remuneration_lines : "acknowledgement_id, session_id"
  clients ||--o{ report_audit : "client_id"
```

Assessment forms are keyed by `(form_id, version)`. The current assessment and revision tables have deferred composite links, including the current revision and previous-revision chain; these additional cyclic edges are omitted from the compact diagram. Database structure does not grant Trainers access to the initial assessment forms. Remuneration lines bind approval/Trainer and acknowledgement/session pairs, not just unrelated single-column IDs. Report audit rows are not PDF object storage.

| Table | Key | Purpose |
| --- | --- | --- |
| [`assessment_form_versions`](../../backend/app/models/assessments.py) | PK: `form_id, version` | Versioned assessment form definitions. |
| [`client_assessments`](../../backend/app/models/assessments.py) | PK: `id`; UK: `id, form_id, form_version` | Current assessment identity/version for a client person and form. |
| [`client_assessment_revisions`](../../backend/app/models/assessments.py) | PK: `id`; UK: `assessment_id, revision` | Immutable assessment payloads, revision chain and assessor evidence. |
| [`remuneration_approvals`](../../backend/app/models/evidence.py) | PK: `id`; UK: `id, trainer_id`; `trainer_id, cycle_key` | Approved Trainer pay cycle and frozen aggregate totals. |
| [`remuneration_lines`](../../backend/app/models/evidence.py) | PK: `id`; UK: `approval_id, session_id`; `session_id` | Session/acknowledgement-backed Trainer pay lines with frozen amounts. |
| [`report_audit`](../../backend/app/models/evidence.py) | PK: `id` | Attributable client/purchase report-generation evidence. |

## PostgreSQL: Content and protected media

```mermaid
erDiagram
  media_assets ||--o| media_deletions : "media_id"
  media_assets o|--o| library_save_intents : "upload_id"
  media_assets o|--o{ session_media_intents : "previous_media_id"
  media_assets o|--o{ exercises : "media_id"
```

PostgreSQL holds metadata and command intent; S3 holds video/image bytes. `(bucket, object_key)` is unique, not a cross-service foreign key. `media_assets.session_id` uses `ON DELETE SET NULL`; original session/plan IDs preserve upload scope without declared foreign keys. `library_save_intents.exercise_id` is allocated before publication and is also application-managed. A ready/expired/deleted flag does not itself prove S3 erasure. See [Data lifecycle](../data-lifecycle.md) for retention and cleanup boundaries.

| Table | Key | Purpose |
| --- | --- | --- |
| [`content_entries`](../../backend/app/models/media.py) | PK: `id`; UK: `key` | Managed content values and publication/active state. |
| [`media_assets`](../../backend/app/models/media.py) | PK: `id`; UK: `bucket, object_key` | Private object location, digest, upload state, original scope and logical expiry. |
| [`media_deletions`](../../backend/app/models/media.py) | PK: `id`; UK: `media_id` | Durable object cleanup work, claims and completion state. |
| [`library_save_intents`](../../backend/app/models/media.py) | PK: `id`; UK: `actor_id, request_key`; `upload_id` | Frozen exercise save plus optional upload association and terminal result. |
| [`session_media_intents`](../../backend/app/models/session_media.py) | PK: `id`; UK: `actor_id, request_key`; `upload_id` | Frozen session recording/upload command, processing/audio metadata and result. |

## PostgreSQL: Archival and permitted Undo

```mermaid
erDiagram
  session_identities ||--o{ session_archives : "session_id, purchase_id, client_id"
  package_action_receipts ||--o{ session_archives : "action_id"
  session_archives ||--o{ package_archived_media : "archive_id"
  package_action_receipts ||--o| package_deletion_undos : "action_id"
  session_mutations ||--o| session_mutation_undos : "mutation_id"
  session_mutations ||--o{ mutation_scopes : "mutation_id"
  session_mutations ||--o{ mutation_training_sessions : "mutation_id"
```

Archive rows preserve removed session state and links; they are not a second live schedule. Mutation snapshot tables all use `(mutation_id, entity_id, side)` with `before`/`after` sides. Only their `mutation_id` is a foreign key: copied entity IDs and captured values intentionally are not live-record foreign keys. `mutation_scopes.session_id` is application-managed. These records support guarded, time-limited Undo; they are not the planned mutation-testing suite, nor a database backup.

| Table | Key | Purpose |
| --- | --- | --- |
| [`package_action_receipts`](../../backend/app/models/package_actions.py) | PK: `id`; UK: `actor_id, request_key`; `message_id` | Frozen deactivate/delete-sessions action and result/Undo window. |
| [`session_archives`](../../backend/app/models/package_actions.py) | PK: `id`; UK: `action_id, session_id`; `session_id, original_version` | Preserved removed live session state bound to its package action. |
| [`package_deletion_undos`](../../backend/app/models/package_actions.py) | PK: `id`; UK: `action_id`; `actor_id, request_key` | Recorded reversal of an eligible package session-deletion action. |
| [`package_archived_media`](../../backend/app/models/package_actions.py) | PK: `id`; UK: `archive_id, media_id` | Media associated with an archived session. |
| [`package_action_requests`](../../backend/app/models/package_actions.py) | PK: `id`; UK: `action_id, request_id` | Requests affected by a package action. |
| [`session_mutations`](../../backend/app/models/session_mutations.py) | PK: `id`; UK: `actor_id, operation, request_key`; `message_id` | Reviewed mutation identity, actor, scope digest and Undo deadline. |
| [`session_mutation_undos`](../../backend/app/models/session_mutations.py) | PK: `id`; UK: `actor_id, request_key`; `mutation_id` | Attributable reversal receipt for a mutation. |
| [`mutation_scopes`](../../backend/app/models/session_mutations.py) | PK: `id` | Client/Trainer/session scope fingerprints used to reject unsafe Undo. |
| [`mutation_change_requests`](../../backend/app/models/session_mutations.py) | PK: `mutation_id, entity_id, side` | Before/after snapshots of change requests for guarded Undo. |
| [`mutation_clients`](../../backend/app/models/session_mutations.py) | PK: `mutation_id, entity_id, side` | Before/after snapshots of clients for guarded Undo. |
| [`mutation_exercise_plan_details`](../../backend/app/models/session_mutations.py) | PK: `mutation_id, entity_id, side` | Before/after snapshots of exercise plan details for guarded Undo. |
| [`mutation_exercise_plan_items`](../../backend/app/models/session_mutations.py) | PK: `mutation_id, entity_id, side` | Before/after snapshots of exercise plan items for guarded Undo. |
| [`mutation_exercise_results`](../../backend/app/models/session_mutations.py) | PK: `mutation_id, entity_id, side` | Before/after snapshots of exercise results for guarded Undo. |
| [`mutation_media_assets`](../../backend/app/models/session_mutations.py) | PK: `mutation_id, entity_id, side` | Before/after snapshots of media assets for guarded Undo. |
| [`mutation_package_purchases`](../../backend/app/models/session_mutations.py) | PK: `mutation_id, entity_id, side` | Before/after snapshots of package purchases for guarded Undo. |
| [`mutation_purchase_schedule_slots`](../../backend/app/models/session_mutations.py) | PK: `mutation_id, entity_id, side` | Before/after snapshots of purchase schedule slots for guarded Undo. |
| [`mutation_staff_users`](../../backend/app/models/session_mutations.py) | PK: `mutation_id, entity_id, side` | Before/after snapshots of staff users for guarded Undo. |
| [`mutation_trainers`](../../backend/app/models/session_mutations.py) | PK: `mutation_id, entity_id, side` | Before/after snapshots of trainers for guarded Undo. |
| [`mutation_training_sessions`](../../backend/app/models/session_mutations.py) | PK: `mutation_id, entity_id, side` | Before/after snapshots of training sessions for guarded Undo. |

## PostgreSQL: Command receipts and access evidence

```mermaid
erDiagram
  session_identities ||--o{ session_booking_receipts : "session_id"
  clients ||--o{ client_detail_receipts : "client_id"
  admin_profiles ||--o{ admin_management_receipts : "admin_id"
  client_assessments o|--o{ assessment_access : "assessment_id"
```

Most command receipts retain `(actor_id, request_key)` uniqueness, an original request digest and a frozen result. Exact unique keys are listed below rather than assuming every ledger has the same contract. Referenced domain rows and actor foreign keys are enforced where declared; JSON result contents and retry intent require application validation. A receipt is evidence of the recorded command, not proof of external email/share delivery.

| Table | Key | Purpose |
| --- | --- | --- |
| [`admin_management_receipts`](../../backend/app/models/admin_management.py) | PK: `id`; UK: `actor_id, request_key` | Original command and saved result for admin management. |
| [`api_receipts`](../../backend/app/models/api.py) | PK: `id`; UK: `actor_id, request_key` | Assessment command idempotency/result linked to its saved revision. |
| [`assessment_access`](../../backend/app/models/api.py) | PK: `id` | Audited access to a person’s assessment. |
| [`client_assignment_receipts`](../../backend/app/models/api.py) | PK: `id`; UK: `actor_id, request_key` | Original command and saved result for client assignment. |
| [`client_create_receipts`](../../backend/app/models/api.py) | PK: `id`; UK: `actor_id, request_key` | Original command and saved result for client create. |
| [`client_deactivation_receipts`](../../backend/app/models/api.py) | PK: `id`; UK: `actor_id, request_key` | Original command and saved result for client deactivation. |
| [`client_detail_receipts`](../../backend/app/models/api.py) | PK: `id`; UK: `actor_id, request_key` | Original command and saved result for client detail. |
| [`client_note_access`](../../backend/app/models/api.py) | PK: `id` | Audited access to client general health notes. |
| [`client_note_receipts`](../../backend/app/models/api.py) | PK: `id`; UK: `actor_id, request_key` | Original command and saved result for client note. |
| [`client_reactivation_receipts`](../../backend/app/models/api.py) | PK: `id`; UK: `actor_id, request_key` | Original command and saved result for client reactivation. |
| [`client_renewal_receipts`](../../backend/app/models/api.py) | PK: `id`; UK: `actor_id, request_key`; `purchase_id` | Original command and saved result for client renewal. |
| [`client_weekly_schedule_receipts`](../../backend/app/models/api.py) | PK: `id`; UK: `actor_id, request_key` | Original command and saved result for client weekly schedule. |
| [`content_save_receipts`](../../backend/app/models/api.py) | PK: `id`; UK: `actor_id, request_key` | Original command and saved result for content save. |
| [`message_read_receipts`](../../backend/app/models/api.py) | PK: `id`; UK: `actor_id, request_key` | Original command and saved result for message read. |
| [`package_reactivation_receipts`](../../backend/app/models/api.py) | PK: `id`; UK: `actor_id, request_key` | Original command and saved result for package reactivation. |
| [`package_save_receipts`](../../backend/app/models/api.py) | PK: `id`; UK: `actor_id, request_key` | Original command and saved result for package save. |
| [`renewal_dismissal_receipts`](../../backend/app/models/api.py) | PK: `id`; UK: `actor_id, request_key` | Original command and saved result for renewal dismissal. |
| [`renewal_dismissals`](../../backend/app/models/api.py) | PK: `id`; UK: `message_id` | Retained explicit renewal-notice dismissal evidence. |
| [`request_cancellation_receipts`](../../backend/app/models/api.py) | PK: `id`; UK: `actor_id, request_key` | Original command and saved result for request cancellation. |
| [`request_resolution_receipts`](../../backend/app/models/api.py) | PK: `id`; UK: `actor_id, request_key` | Original command and saved result for request resolution. |
| [`session_acknowledgement_receipts`](../../backend/app/models/api.py) | PK: `id`; UK: `actor_id, request_key` | Original command and saved result for session acknowledgement. |
| [`session_booking_receipts`](../../backend/app/models/api.py) | PK: `id`; UK: `actor_id, request_key` | Original command and saved result for session booking. |
| [`session_change_receipts`](../../backend/app/models/api.py) | PK: `id`; UK: `actor_id, request_key` | Original command and saved result for session change. |
| [`session_handoff_receipts`](../../backend/app/models/api.py) | PK: `id`; UK: `actor_id, request_key` | Original command and saved result for session handoff. |
| [`session_outcome_receipts`](../../backend/app/models/api.py) | PK: `id`; UK: `actor_id, request_key` | Original command and saved result for session outcome. |
| [`session_plan_receipts`](../../backend/app/models/api.py) | PK: `id`; UK: `actor_id, request_key` | Original command and saved result for session plan. |
| [`session_postponement_receipts`](../../backend/app/models/api.py) | PK: `id`; UK: `actor_id, request_key` | Original command and saved result for session postponement. |
| [`session_summary_receipts`](../../backend/app/models/api.py) | PK: `id`; UK: `actor_id, request_key` | Original command and saved result for session summary. |
| [`trainer_approval_receipts`](../../backend/app/models/api.py) | PK: `id`; UK: `actor_id, request_key` | Original command and saved result for trainer approval. |
| [`trainer_availability_receipts`](../../backend/app/models/api.py) | PK: `id`; UK: `actor_id, request_key` | Original command and saved result for trainer availability. |
| [`trainer_deactivation_receipts`](../../backend/app/models/api.py) | PK: `id`; UK: `actor_id, request_key` | Original command and saved result for trainer deactivation. |
| [`trainer_detail_receipts`](../../backend/app/models/api.py) | PK: `id`; UK: `actor_id, request_key` | Original command and saved result for trainer detail. |
| [`trainer_rate_receipts`](../../backend/app/models/api.py) | PK: `id`; UK: `actor_id, request_key` | Original command and saved result for trainer rate. |
| [`trainer_reactivation_receipts`](../../backend/app/models/api.py) | PK: `id`; UK: `actor_id, request_key` | Original command and saved result for trainer reactivation. |

## Constraint ownership

Database constraints protect structural invariants even if a writer bypasses the UI. Authenticated authority, exact reviewed intent, JSON semantics and external provider evidence still require server checks inside the owning transaction. Optimistic versions and row locks complement these constraints; a diagram is not an authorization policy.

| Rule | Current enforcement boundary |
| --- | --- |
| Identity, scope and uniqueness | PostgreSQL primary/foreign keys, composite bindings, unique/partial indexes and scalar CHECK constraints; exact coverage is table-specific. |
| Versions and preserved history | SQL triggers such as `ff_version`, `ff_immutable` and `ff_preserve_fields`, plus application transition rules. Not every field or table is immutable. |
| Purchase completeness and immutable terms | Purchase/session trigger functions and transaction-aware guards preserve original terms and validate related records. Deferred constraints permit coordinated writes before commit. |
| Completed sessions, credit and pay evidence | `ff_completion`, `ff_acknowledgement`, `ff_pay_line`, `ff_pay_totals` and unique/composite keys, with server completion/approval rules. |
| Assessment history and attribution | Revision-chain constraints and `ff_assessment_revision`; session-attribution capture/guard triggers retain original and performed-by evidence. Unknown legacy attribution is not invented. |
| Admin proposals, current assignment and permission | Server authorization/transaction checks plus `ff_admin_proposal_guard`; foreign keys alone cannot decide whether an actor may perform an operation. |
| Undo and archived sessions | Snapshot/archive constraints and `ff_mutation_undo`, `ff_package_deletion_undo`, `ff_session_archive` with application time, fingerprint and authority checks. |
| External identity and object effects | Application checks and durable attempt/cleanup evidence. No PostgreSQL foreign key proves Cognito delivery, object existence or S3 erasure. |

## Schema boundaries and maintenance

- PostgreSQL 17 is the database target; SQLite is not an acceptance substitute. Local test databases and deployed RDS are different instances of the application schema.
- Deactivation and logical expiry retain evidence; they do not mean cascading deletion. Consult actual `ON DELETE` clauses and lifecycle policy before designing removal.
- UUIDs and JSONB fields may hold sensitive client/health or command data; generic names do not make them public. Acknowledgement and sign-off signatures and imported assessment PDFs are stored as PostgreSQL bytes.
- Alembic owns migration order and SQL trigger installation. SQLAlchemy metadata alone does not describe every trigger or prove a populated upgrade is safe. Never rewrite applied migrations to match a diagram.
- For schema changes, apply the complete migration chain to disposable PostgreSQL, inspect final tables/columns/PK/FK/unique indexes/checks/triggers, compare model table coverage and update the affected inventories/diagrams. Separately verify populated migration, concurrency, authorization and recovery behavior with the existing backend/API-browser suites.


`backend/app/runtime-grants.json` is the explicit runtime privilege inventory for the 116 application tables plus `alembic_version`; it does not grant access to future tables. The private populated-upgrade service applies missing reviewed grants in the same transaction as migrations and refuses excessive grants, unexpected tables/owners, column grants, runtime memberships or future-table defaults. An already-current schema is verified without silently repairing its permissions. Historical bootstrap contracts remain unchanged. Source/test preparation is separate from observed deployed grants.

## Owner contacts

`owner_profiles` has a one-to-one primary key `user_id` and composite `(user_id,user_role)` foreign key to `staff_users(id,role)`, constrained to Owner. It holds phone country code/number, birthday and gender; name/email/version remain in `staff_users`. `owner_profile_receipts` retains actor identity/name, unique actor/request key, request SHA-256 and committed profile JSON. Its immutable trigger rejects update/delete. Runtime grants allow profile SELECT/INSERT/UPDATE and receipt SELECT/INSERT only. Migration0053 permits downgrade only when both new tables are empty. The local metadata-parity and populated-downgrade tests passed; live deployment remains at the previously observed0052.

## Transactional email

[`email_delivery.py`](../../backend/app/models/email_delivery.py) and migration 0054 add `email_deliveries` (PK id, unique event_key/recipient, immutable content, mutable bounded attempt/lease/provider state) and `email_report_receipts` (PK id, FK actor_id→staff_users, unique actor/request_key and actor/request_sha256, immutable historical receipt). The latter is retained for schema compatibility only. Progress PDF sharing uses its own audit and never creates delivery or email receipt rows. Runtime grants allow SELECT/INSERT/UPDATE on deliveries and SELECT/INSERT on receipts, without DELETE. These tables contain recipient addresses and message content; no automatic retention/deletion is implemented. Populated downgrade is rejected. SES acceptance does not establish inbox delivery.

## Trainer permission, session signatures and assessment PDFs

Revision 0055 introduced `trainers.can_add_client`. [BR-004](../business-rules.md#br-004) separates edits to personal details from health forms. [Revision 0071](../../backend/migrations/versions/20261220_0071_health_form_exchange.py) enables Manage Health Forms by default with trainers.can_exchange_health_forms and the inverse Admin assessments flag. It blocks mixed permission groups and stops on pending staff requests. [Revision 0063](../../backend/migrations/versions/20261214_0063_trainer_packages.py) adds `trainers.can_manage_packages BOOLEAN NOT NULL DEFAULT false`. It preserves existing client permissions and leaves existing Trainers without the new package grant. Downgrade refuses to discard enabled grants. The Owner’s new-Trainer creation defaults are applied in the application.

Revision 0056 adds `session_signoffs` (PK id, unique actor/request key). Each row identifies the session and trainer and binds the signature bytes to the reviewed content. [Sign-off model](../../backend/app/models/session_signoffs.py)

Revision 0057 adds `assessment_pdf_exports` and `assessment_pdf_imports` (PK id, unique actor/request key on each). Each references a client person. The export retains the form manifest and the import retains the reviewed result. `assessment_pdf_originals` (PK id, unique import/filename) stores the uploaded bytes and digest, links them to the import and export, and optionally references the resulting assessment revision. All four new tables have immutable-row triggers and SELECT/INSERT runtime grants. [PDF models](../../backend/app/models/assessment_pdf.py)

## Daily MFA storage

[Revision 0068](../../backend/migrations/versions/20261218_0068_trainer_authenticator_grant.py) adds `staff_users.reset_trainer_authenticators`. It defaults to false, can be true only for Admins and must be revoked before downgrade.

Revision 0058 added account factors and daily session timestamps. [Revision 0067](../../backend/migrations/versions/20261218_0067_shared_authenticator.py) adds a shared-factor flag, setup flow ID, encrypted setup, expiry and attempted time step. The partial unique index allows one unfinished reset per identity. Downgrade refuses to discard reset evidence or active or pending shared credentials.

### Withdrawing a pending email change

[Revision 0059](../../backend/migrations/versions/20261212_0059_email_withdrawal.py) adds the nullable staff reference `cancelled_by` to `staff_email_changes`. A cancellation records the actor, supersedes the request and releases its reservation and earlier corrected addresses in one transaction. The partial index supports retrieving the last cancelled request for send limits. Verified changes remain immutable.

[Revision 0060](../../backend/migrations/versions/20261212_0060_invitation_window.py) replaces the actor-only invitation index with an actor and creation time index. Existing invitations and permissions are unchanged. The downgrade restores the previous index.

### Exercise name lookup

[Revision 0061](../../backend/migrations/versions/20261213_0061_exercise_names.py) adds a non-unique partial index on exercise IDs for names with repeated spaces or characters outside printable ASCII. The existing unique index on the trimmed lowercase name remains in force. The application checks candidate names using the same Python normalization on reservation and publication. No existing name, table grant or HTTP contract changes. Downgrade drops only the new index.

### Initial exercise library

[Revision 0062](../../backend/migrations/versions/20261213_0062_starter_exercises.py) installs 49 active exercises in six categories only when the entire table is empty. A share row exclusive lock serializes the check and insert with writers during the upgrade. Ordinary reads remain possible. Any row, even inactive, preserves the existing catalogue as is. Each exercise receives a new UUID. No attachment, user message, fake Owner action or new table is created. Downgrading to 0061 retains the records and their versions. As with other populated databases the base downgrade refuses to discard domain data.
