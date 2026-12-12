# API performance plan

## Scope and baseline

The [OpenAPI contract](../backend/contracts/openapi.json) has 205 HTTP operations. The performance baseline covers 204. The additional operation withdraws an email change and has no earlier performance baseline. The original 55 business operations are a different inventory. The audit covered 203 routes in five groups of 41, 41, 40, 40 and 41. Login preparation added one route. One user action may exercise several routes.

| Disposition | Count | Next decision |
| --- | ---: | --- |
| Merged in PR 217 | 4 | One login preparation read and three email transitions below |
| Local round 1 | 3 | Owner and Trainer email reservations and Trainer creation |
| Local round 2 | 3 | Admin decisions, staff request resolution and Admin creation |
| Local round 3 | 3 | Package actions, deletion Undo and Undo review |
| Local round 4 | 3 | Package reactivation, replacement date preview and client reactivation |
| Local round 5 | 3 | Deactivation, client reactivation preview and permanent Trainer assignment |
| Local round 6 | 3 | Weekly schedule edit, preview and Trainer availability |
| Local round 7 | 3 | Trainer deactivation review, preview and save |
| Local round 8 | 3 | Postponement, time changes and Trainer changes |
| Local round 9 | 3 | Session Undo review, reversal and handoff |
| Local round 10 | 3 | Plan review, previous plan and confirmed copy |
| Local round 11 | 3 | Plan, outcome and summary writes |
| Local round 12 | 3 | Acknowledgement review, signatures and completion |
| Local round 13 | 3 | Recording reservation, upload permission and commit |
| Local round 14 | 3 | Recording review, playback and validity checks |
| Local round 15 | 3 | Assessment PDF export, review and import |
| Local round 16 | 3 | Exercise publication and report sharing |
| Local round 17 | 3 | Report review and email queueing |
| Deferred targeted work | 64 | Revisit individual query plans, caller duplication or payload cost after measurements |
| Keep current implementation | 85 | Reopen on a demonstrated regression, access problem or load threshold |
| Email cancellation | 1 | New state transition with no prior measurement |
| Total | 205 | Reconcile against the schema whenever routes change |

The original rewrite shortlist had 54 operations. Three merged in PR 217. All 51 remaining operations have two local passes across 17 rounds. Of the 204 baseline operations, 149 are deferred or kept as implemented. This is a prioritization decision. Shared code can improve a deferred route without requiring its own rewrite.

## Matched workload audit

The [follow-up measurements](api-performance-audit.md#follow-up-on-the-four-slower-measurements) compare the combined round 17 branch with the next local revision. They supersede the earlier observations for PDF processing, exercise reservation and weekly preview. The original tables preserve what was measured in each round.

Use [the 12-session comparison](api-performance-audit.md) for local performance expectations. It supersedes the earlier one-off examples. Each result identifies the operation, role, baseline and work performed. Large artificial packages exercise boundary conditions only. Keep their numbers out of speed claims.

For future work, start with the visible user operation. Use regular packages with bookings split across clients and Trainers. Increase the number of clients or history entries independently. Match the old and new request, authorization, response, committed effects and retries before interpreting the measurements. Report slowdowns alongside improvements. Retain a maximum input check where it guards a contract. Never use it as the representative workload.

## Local comparison

These are historical PR 217 measurements. Later local work also affected email verification. See the [matched rerun](api-performance-audit.md) for current results.

Counts are SQLAlchemy cursor executions for successful synthetic requests against PostgreSQL. These are a proxy for database work. They exclude transaction protocol messages, trigger internals, provider calls and network packets. Each standalone email request uses one HTTP POST in every version. The 98% reduction is a target per path. It cannot be inferred from the combined login result.

| Scenario | Original SQL | First pass SQL | Second pass SQL | Focused SQL | Reduction from original |
| --- | ---: | ---: | ---: | ---: | ---: |
| Owner Verify through initial preparation | 2,981 | 108 | 59 | 59 | 98.0% |
| Admin Verify through initial preparation | 2,938 | 119 | 58 | 58 | 98.0% |
| Trainer Verify through initial preparation | 593 | 93 | 54 | 54 | 90.9% |
| Trainer sends a code | 119 | 119 | 80 | 18 | 84.9% |
| Owner verifies the new address | 100 | 100 | 66 | 19 | 81.0% |
| Trainer reconciles after lost verification response | 99 | 99 | 68 | 15 | 84.8% |

Login counts cover the challenge POST and the subsequent reads. Owner HTTP calls fell from 120 to 2, Admin from 117 to 2 and Trainer from 21 to 2. The Owner total is 10 statements for challenge plus 49 for `GET /api/portal/initial`. Session page two went from 11 HTTP calls and 391 statements to one call and 16 statements. The ten already prepared detail opens incurred zero calls. Login figures are from the second pass, whose portal implementation is retained in the focused candidate. Password entry and the signed-out check are outside this window. See the [original experiment](journey.md#12-december-2026-singapore--local-portal-performance-comparison).

The other three operations are `POST /auth/email-change/{change_id}/send`, `/verify` and `/reconcile`. Reproduce the send and recovery cases with `test_lost_verification_response_reconciles_without_repeating_code` and Owner verification with `test_owner_email_requires_code_and_keeps_identity`. Count only the indicated successful POST. Manager confirmation is a separate case, measured at 29 statements. The synthetic provider does not establish live delivery or AWS latency.

At 98% the three email budgets would be 2, 2 and 1 statements. The current design checks a live session, commits an intent before a provider write, rechecks authority after it and retains durable recovery evidence. Reconciliation can also switch an address, close a notice and revoke sessions. Keep those boundaries. No new index or AWS resource is required for this change. Session handle, Trainer user, account, identity and change ID have indexed lookups. Check the revocation backlog separately as account session history grows.

The matched successful requests took 79.21 → 53.14 ms for send, 68.71 → 17.19 ms for verify, and 71.00 → 26.13 ms for recovery. Each is a single local observation under differing machine load. These values are neither production latency estimates nor stable median improvements.

### Dashboard timing

The original 390 × 844 Chromium measurement used three Owner sessions per cell. Verify to dashboard took 2,853 ms before the first pass, 438 ms after it and 435 ms after the second pass. With 150 ms added to each GET the medians were 10,270, 525 and 609 ms. The first pass removed most of the delay by grouping requests. The response still carries roughly 705 KiB of data across the two calls.

A separate alternating comparison used the same browser bundle, local PostgreSQL and simulated identity with first-pass and focused backends. Each condition had eight pairs with fresh browser contexts and databases, for 32 successful logins. Every login made exactly two successful requests after password entry. Paint measures from the Verify click through two animation frames after the visible dashboard appeared. Request time ends before the simulated delivery delay. Times are medians in milliseconds.

| Delay per GET | First pass initial GET | Focused initial GET | First pass paint | Focused paint |
| --- | ---: | ---: | ---: | ---: |
| None | 284 | 254.5 | 442 | 460.5 |
| 150 ms | 277.5 | 256.5 | 586.5 | 548 |

The initial GET improved in both conditions. The local paint median increased by 18.5 ms and the delayed median fell by 38.5 ms. The samples include outliers up to 1,523 ms. The evidence supports fewer queries and a large improvement over the original app. It does not establish a consistent paint improvement over the first pass or a production percentile.

### Scale check

The PostgreSQL fixture grew from 1 to 1,000 Trainers and clients, with two sessions per purchase. The table shows the 1,000-record case. Times are medians of three warm requests after one warm-up. The fixture uses a simulated identity provider.

| Read | First pass SQL | Second pass SQL | First pass ms | Second pass ms |
| --- | ---: | ---: | ---: | ---: |
| Client page | 40 | 22 | 102.83 | 82.48 |
| Trainer page | 34 | 19 | 37.15 | 27.93 |
| Session page | 30 | 16 | 31.07 | 17.48 |
| Initial GET | 92 | 49 | 290.57 | 207.99 |

Client, Trainer and session pages retained the same statement counts at all four sizes. Initial GET used 41 statements at 10 records and 49 at 1,000. Its response grew from 192,208 to 811,376 bytes. The Trainer choices, calendar window and exact totals still need work as matching data grows. The 2,000-choice and 4 MiB response limits remain. Test beyond the boundary and confirm safe fallback before assuming larger sites are covered.

## How to run each round

1. Freeze the route list and baseline SHA. Run the same dataset, actor, status, page and provider fixture before and after. Separate successful, rejected, concurrent and lost-response paths. Capture HTTP calls, SQL executions, rows, provider calls, bytes and end-to-end time separately. Use alternating runs and report sample sizes. Separate warm requests from cold starts.
2. Trace repeated reads and row-by-row loops. Inspect representative PostgreSQL plans with buffers on isolated synthetic data at growing cardinalities. Check key selectivity, rows visited, sorts and deep pages. A lower statement count alone cannot prove scaling. Add an index only with plan evidence and a reviewed migration. Measure write cost.
3. Batch independent reads per permission scope. Keep locks in domain order, external calls outside transactions and receipts tied to the original actor and key. Never cache a write authorization, duplicate a send, skip a fresh video check or use an earlier session’s data.
4. Assert count ceilings and unchanged output. Test role isolation, expiry, MFA, sign-out, stale writes, rollback, retries of reads and uncertain command recovery. Check that cache hits display immediately, hidden tabs do not poll, writes update local views and refresh stays quiet. Compare phone, tablet and desktop journeys for changed UI paths.
5. Publish per-operation results and exceptions before widening scope. Preserve evidence for missed targets. Reconcile this inventory and the handover, then follow [project verification](development.md#verification-commands). Review each PR separately. Deployment and provider acceptance are separate checkpoints.

## Round 1 local results

The three Owner actions below each use one POST. The original tree is `e75a172`. We used isolated PostgreSQL, synthetic accounts and simulated Cognito and mail. Two runs per version in original, candidate, candidate, original order used six fresh fixtures each. The first fixture of each run was excluded from timings. The remaining ten observations per version include the full handler, authorization, writes, provider simulation and response. The first write in each fixture is the Owner email change, so its time includes first-use work. These medians do not estimate deployed latency.

| Operation | SQL before → after | SQL reduction | Provider reads | Median request ms | Response bytes |
| --- | ---: | ---: | ---: | ---: | ---: |
| Owner email reservation and first code | 36 → 21 | 41.7% | 3 → 2 | 146.78 → 134.10 | 112 |
| Managed Trainer email reservation and first code | 47 → 29 | 38.3% | 3 → 2 | 38.27 → 29.70 | 117 |
| Trainer creation and invitation | 91 → 46 | 49.5% | 5 → 4 | 65.74 → 42.69 | 65 |

Provider reads count Cognito user checks. Trainer creation also went from two configuration checks to one. Each successful creation still performs one identity setup and one invitation send. Replaying the same key sends nothing. Replays fell from 15 to 8 SQL executions for Owner email, 17 to 10 for Trainer email and 46 to 17 for creation. Read the limits in the [Owner](../backend/tests/test_owner_profile.py), [managed email](../backend/tests/test_email_changes.py) and [Trainer](../backend/tests/test_trainer_creation.py) HTTP tests.

The three POSTs missed the 98% target. The reservation transaction now prepares delivery before commit. External actions run after commit. Each provider transition retains fresh checks of local authority, identity and the operation lease. A pending Admin proposal sends nothing. Separate Owner approval rechecks the original Admin. Never remove those checks to reduce SQL counts.

[Migration 0060](../backend/migrations/versions/20261212_0060_invitation_window.py) replaces the actor-only invitation index with `(actor_id, created_at)`. The hourly check stops at the tenth match. For a single actor with only older invitations, PostgreSQL used a sequential scan at 100 rows and an index-only scan at 1,000 and 10,000 rows. At 10,000, the median time of five warm EXPLAIN ANALYZE executions fell from 1.089 to 0.011 ms and shared buffer hits from 244 to 2. This measures just the limit query. Median single-row insert time across 20 warm samples was 0.091 ms before and 0.080 ms after. The sample cannot establish an insert speedup.

### Round 1 second pass

We repeated the same four-run comparison against first pass `6921fee` with ten measured requests per operation per version. The first-pass medians here are from this second experiment. SQL counts include the provider checks' local database work. The number of HTTP requests, simulated provider calls and response sizes stayed the same across these two versions.

| Operation | Original SQL → pass 1 → pass 2 | Reduction from original | Same-key replay SQL, pass 1 → pass 2 | Median ms, pass 1 → pass 2 |
| --- | ---: | ---: | ---: | ---: |
| Owner email | 36 → 21 → 14 | 61.1% | 8 → 5 | 134.23 → 130.32 |
| Managed Trainer email | 47 → 29 → 20 | 57.4% | 10 → 6 | 29.51 → 28.88 |
| Trainer creation | 91 → 46 → 31 | 65.9% | 17 → 10 | 43.91 → 40.95 |

[Staff authorization](../backend/app/api/staff_authority.py) locks the actor, linked Trainer when applicable, identity, account and session in order within one PostgreSQL statement. Only the query shape is reused. Each transaction still checks the current actor and role, revocation, expiry, identity and daily MFA. We also combined the linked user and Trainer lookup, included the cancelled request's send counters with the active identity and saved a new invitation with its initial lease. Cancellation still releases the address and preserves the hourly send limit.

For the Trainer authorization statement, we added 100, 1,000 and 10,000 synthetic users with linked Trainers, identities, accounts and sessions, updated table statistics and ran PostgreSQL EXPLAIN ANALYZE with buffers. At 100 PostgreSQL chose sequential scans. At both larger sizes all five tables used index scans, each returning one row in one loop, with 20 shared buffer hits in total. At 10,000 the median of five warm executions was 0.085 ms, excluding planning. This measures one lookup on a local database. The full requests still fall short of the 98% target. Measure live provider and network costs separately before changing the transaction boundaries.

## Round 2 local results

We measured three POST routes on top of `7356c2f`. The Admin decision route has two samples because approving a Trainer invitation also provisions an identity. Each request and each same-key retry used one HTTP call. The baseline and candidate ran in that order and then in reverse order against isolated PostgreSQL databases with synthetic data and simulated providers. Each run had six fresh fixtures. Excluding the first fixture per run left ten measured responses per operation per version.

| Scenario | SQL before → after | Reduction | Retry SQL | Cognito reads | Median ms | Response bytes |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Owner approves content | 43 → 23 | 46.5% | 27 → 7 | 2 → 1 | 34.59 → 24.41 | 448 |
| Owner approves Trainer creation | 113 → 53 | 53.1% | 58 → 16 | 6 → 4 | 81.22 → 49.98 | 843 |
| Owner approves a time change | 71 → 56 | 21.1% | 15 → 6 | 1 → 1 | 83.13 → 68.22 | 187 |
| Owner creates an Admin | 65 → 31 | 52.3% | 27 → 11 | 4 → 4 | 37.30 → 25.58 | 125 |

The [SQL and provider limits](../backend/tests/request_budget.py) wrap the existing HTTP tests for [content approval](../backend/tests/test_admin_approvals.py), [Trainer approval](../backend/tests/test_admin_domain_approvals.py), [time changes](../backend/tests/test_request_resolution.py) and [Admin creation](../backend/tests/test_admin_api.py). To compare timings, prepare the Owner and Admin identities once per fresh fixture, then run content approval, new Admin creation, time approval and Trainer approval in that order. Repeat each POST with the original key immediately. Exclude setup, proposal submission and subsequent GETs. Time the entire TestClient POST and count the database engine's cursor executions on that request only.

Ordinary [Admin decisions](../backend/app/api/admin_requests.py) use one authenticated transaction. Publication and Undo still verify external bytes outside the transaction and recheck the actor before commit. Invitations validate the originating Admin and approved proposal at each provider boundary. [Provisioning](../backend/app/api/staff_provisioning.py) checks address conflicts and the shared hourly quota in one indexed query. Approval and creation each kept one identity setup and one invitation send. Same-key retries sent nothing.

[Session request approval](../backend/app/api/request_application.py) locks the original Trainer and any proposed replacement, in ID order. Interactive booking reviews still load the full selection. At 100, 1,000 and 10,000 additional Trainers the previous lookup returned 101, 1,001 and 2,001 records, hitting the 2,000-record directory limit in the last case. A time change at that size returned HTTP 503 on `7356c2f` and HTTP 200 on the candidate. The targeted lookup returned one row in all fixtures and used an index for both larger fixtures. At 10,000 the query's median execution time across five warm PostgreSQL EXPLAIN ANALYZE runs fell from 1.138 to 0.020 ms and shared hits from 4,003 to 4. This is one query within the request. No new index or migration was needed in round 2.

[Undo history](../backend/app/api/session_mutation_journal.py) reads child fields with their IDs and skips empty dependent lookups. The original and current digest calculations matched in session, client and Trainer scopes for an empty plan, a plan with detail and a replacement plan. Session-time approval retains domain effects, version checks, notice recipients, the decision receipt and typed compensation records. None of the full write paths reached the 98% SQL reduction target. Measure AWS network and provider latency separately.

## Both local batches against main

A separate alternating comparison used `e75a172` and the first combined version `3a062e4` with the same PostgreSQL and simulated providers. Two runs per version each included six fresh fixtures per batch. We excluded the first fixture per batch per run and used ten timings per case per version. Each row is a single POST. The two approvals exercise the same Admin decision route with different proposals. The original Trainer approval took 122 statements on main, then 113 after round 1. The earlier tables isolate each round. Times are local medians and include application and database work.

| Scenario | SQL on main → combined | Reduction | Replay SQL | Median ms on main → combined |
| --- | ---: | ---: | ---: | ---: |
| Owner email | 36 → 14 | 61.1% | 15 → 5 | 137.96 → 132.76 |
| Managed Trainer email | 47 → 20 | 57.4% | 17 → 6 | 35.99 → 29.25 |
| Direct Trainer creation | 91 → 31 | 65.9% | 46 → 10 | 61.05 → 41.41 |
| Approve content | 43 → 23 | 46.5% | 27 → 7 | 34.96 → 23.20 |
| Approve Trainer creation | 122 → 53 | 56.6% | 60 → 16 | 82.00 → 49.49 |
| Approve session-time change | 71 → 56 | 21.1% | 15 → 6 | 76.66 → 68.29 |
| Create Admin | 65 → 31 | 52.3% | 27 → 11 | 40.95 → 26.25 |

## Round 2 second pass

We retested main (`e75a172`), the first pass (`3a062e4`) and the second pass in that order, then in reverse. Each run used six fresh PostgreSQL fixtures with simulated providers. Excluding the first fixture per run left ten timings per version per scenario. Times are local median milliseconds for a successful POST. Replay uses the same key immediately. The four rows exercise three routes.

| Scenario | SQL main → first → second | Replay SQL main → first → second | Median ms main → first → second | SQL saved vs main | Time saved vs main |
| --- | ---: | ---: | ---: | ---: | ---: |
| Approve content | 43 → 23 → 20 | 27 → 7 → 5 | 34.06 → 23.50 → 21.60 | 53.5% | 36.6% |
| Approve Trainer creation | 122 → 53 → 49 | 60 → 16 → 14 | 78.13 → 49.20 → 46.28 | 59.8% | 40.8% |
| Approve session-time change | 71 → 56 → 43 | 15 → 6 → 5 | 72.28 → 67.12 → 56.14 | 39.4% | 22.3% |
| Create Admin | 65 → 31 → 30 | 27 → 11 → 11 | 39.34 → 26.85 → 24.95 | 53.8% | 36.6% |

One of each write took 301 → 163 → 142 SQL executions. Replays took 129 → 40 → 35. The shared invitation query also reduced direct Trainer creation from 31 to 30. A separate round 1 count check confirmed 14, 20 and 30 on first execution and 5, 6 and 10 on replay. Across the seven scenarios this gives 475 → 228 → 206 executions and 207 → 61 → 56 on replay. These totals weight the scenarios equally. No single write reached the 98% target. Measure hosted latency separately.

An ordinary decision reads the scoped proposal and the actor's receipt together. [Command locks](../backend/app/api/transaction_locks.py) can be reused only within the exact transaction or savepoint that acquired them. Verification across a provider call still requires a fresh authorization check. Staff reservation checks the locked invitation and quota together, giving a matching retry priority over the hourly limit. Provider call counts and response sizes were unchanged from the first pass.

Booking changes reuse the complete set of locked sessions for numbering. [Undo capture](../backend/app/api/session_mutation_journal.py) combines single-record reads across tables and probes optional child records together. Only query shapes are cached. The prior and current digests matched in 36 comparisons covering empty, populated and replaced plans, recording, outcome and acknowledgement states across session, Client and Trainer scopes, including absent IDs.

## Round 3 local results

[Package actions](../backend/app/api/package_action_routes.py) cover three endpoints. We exercised the action POST twice, once to deactivate without deleting bookings and once to delete upcoming sessions on the inactive purchase. Each row measures one HTTP request. The two action previews and the final stale review are outside the table. Main (`e75a172`) and the round 2 branch (`5bef970`) used identical SQL counts here.

| Two future bookings, no video | SQL before → after | SQL saved | Median ms main → round 2 → round 3 | Same-key retry SQL | Response bytes |
| --- | ---: | ---: | ---: | ---: | ---: |
| Deactivate | 31 → 15 | 51.6% | 30.44 → 30.63 → 27.99 | 15 → 5 | 278 |
| Delete upcoming sessions | 35 → 18 | 48.6% | 35.11 → 38.15 → 30.51 | 15 → 5 | 380 |
| Review Undo | 26 → 9 | 65.4% | 23.31 → 22.50 → 15.16 | GET | 843 |
| Undo | 66 → 17 | 74.2% | 48.36 → 48.98 → 25.06 | 15 → 5 | 104 |

We ran the three versions in the order shown and then in reverse against isolated PostgreSQL 17 with synthetic data and simulated Cognito. Each run used six fresh purchases, each with one retained exercise plan. We excluded the first fixture in each run, leaving ten timings per version per scenario. The three POSTs each replayed immediately with the same key. The four requests together took 158 → 59 cursor executions, a 62.7% reduction. The three retries took 45 → 15. Response sizes stayed the same. Without media, Undo now uses one provider read instead of two. With one video, the separate local storage check measured 27 → 10 executions for review and 71 → 31 for Undo, retaining both provider checks.

### Package size and history

| Future bookings | Deactivate SQL | Delete SQL | Review Undo SQL | Undo SQL |
| ---: | ---: | ---: | ---: | ---: |
| 2 | 31 → 15 | 35 → 18 | 26 → 9 | 66 → 17 |
| 12 | 41 → 15 | 45 → 18 | 46 → 9 | 116 → 17 |

The two- and twelve-session examples each use one scheduled booking a week. The earlier maximum-size case is retained in regression coverage only. A cursor execution can include a batch of parameters. Database triggers, content hashes, writes, payloads and time still scale with the number of bookings. Media, renumbering and pending requests can add work.

A separate 150-cycle test deleted and restored the same 12 bookings each time. PostgreSQL EXPLAIN ANALYZE with buffers showed a sequential scan at 12 and 360 archive rows. At 720, 1,200 and 1,800 rows it used a bitmap heap scan backed by an existing index. The archive scan returned 12 rows at every size and used three shared block hits at 1,800. Round 3 adds no index or migration.

[Review](../backend/app/api/package_action_review.py) locks the client before the purchase, then locks the bookings before reading protected IDs and content hashes together. [Deletion](../backend/app/api/package_action_save.py) retains the booked records needed for numbering and batches archive links, cleanup lookups and separately addressed request notices. [Undo](../backend/app/api/package_action_undo.py) checks archive hashes and schedule conflicts together. It restores the exact original IDs with increasing versions. When video bytes require verification, the database transaction closes before storage access and a fresh authorization and review follow it.

[Package tests](../backend/tests/test_package_actions.py) enforce the SQL ceilings at 2, 12 and 365 bookings. They cover credit preservation, stale review, rollback, expiry, recipient isolation, duplicate commands and original attribution. [Media tests](../backend/tests/test_package_media.py) check the one-video budgets, missing bytes, expiry and sign-out during verification. Five direct comparisons with the prior code matched for deactivation, deletion, credited sessions and Undo with and without a recording.

## Round 4 local results

The [three POSTs](../backend/app/api/routes.py) preview replacement dates for one purchase, restore that purchase, and restore a client. Each measured request used an Owner, a single purchase with two retained bookings, and a one-day shift for each booking. We first deactivated the purchase, read the review, previewed and saved the new dates, then deactivated the client, read the client review and saved a second one-day shift. Each write replayed immediately with the same key. Setup, deactivation and initial GETs are outside the table.

| Operation | SQL main → round 3 → round 4 | SQL saved vs main | Median ms main → round 3 → round 4 | Response bytes |
| --- | ---: | ---: | ---: | ---: |
| Package date preview | 20 → 20 → 9 | 55.0% | 17.83 → 16.36 → 16.64 | 942 |
| Restore purchase | 39 → 39 → 21 | 46.2% | 42.30 → 37.87 → 30.41 | 126 |
| Restore client | 85 → 64 → 39 | 54.1% | 63.79 → 58.15 → 44.49 | 75 |
| Replay purchase | 15 → 15 → 6 | 60.0% | 11.38 → 11.73 → 8.10 | 126 |
| Replay client | 15 → 15 → 6 | 60.0% | 12.53 → 12.30 → 8.16 | 75 |

Main (`e75a172`), round 3 (`583f625`) and round 4 ran in that order and then in reverse with six fresh fixtures per run. We excluded each run's first fixture, leaving ten local timings per operation per version on PostgreSQL 17 with simulated Cognito. Response sizes matched. Each request made one provider read throughout. The three initial requests took 144 → 123 → 69 SQL cursor executions. The preview's 0.28 ms increase over round 3 is small and this sample does not establish a speedup over that version.

### Reactivation scale and correctness

The scale test adds a weekly purchase with a retained exercise plan to a client who already has two bookings. Package preview and save move all bookings in the new purchase. Client restoration moves both purchases, including the two existing bookings. Each cell shows main → round 4 cursor executions.

| New purchase size | Package preview | Restore purchase | Restore client |
| ---: | ---: | ---: | ---: |
| 2 | 20 → 9 | 39 → 21 | 117 → 41 |
| 12 | 20 → 9 | 69 → 21 | 247 → 41 |

These are first-pass results. The two writes cover different sets of purchases. The [matched workload](api-performance-audit.md) uses the same current package for both operations. Calendar reads, processing and payload size can still grow.

A separate client reactivation check held the calendar dates unchanged and varied the number of purchases. Restoring 2, 12 and 50 purchases took 53, 93 and 245 cursor executions on round 3. Round 4 used 35 at every size. Every restored purchase retained a distinct lifecycle event linked to the same client reactivation.

[Calendar review](../backend/app/api/client_reactivation.py) sorts proposed intervals for the same client and checks other occupancy by date, time, client and Trainer after locking. PostgreSQL EXPLAIN ANALYZE with buffers used sequential scans for the 14-booking fixture and both existing calendar indexes (`ix_session_client_calendar`, `ix_session_trainer_calendar`) for the 367-booking fixture. No new index or migration was needed.

[Client restoration](../backend/app/api/client_reactivation_save.py) applies reviewed changes by locked ID and version, with separate lifecycle evidence per restored purchase. [Single-purchase restoration](../backend/app/api/package_reactivation_save.py) retains all other purchase states. The [Undo journal](../backend/app/api/session_mutation_journal.py) partitions the client's ordered evidence to retain a separate digest for each changed booking. Local comparisons matched 52 serialized reviews and 15 digests against the previous implementation. [Regression checks](../backend/tests/test_client_reactivation_save.py) cover SQL limits, retry receipts, successful reversal of two future calendars and rejection when bookings have already started.

## Rounds 3 and 4 second pass

We repeated the two-booking scenarios in both directions against main (`e75a172`), the combined first passes (`4aab357`) and the second pass. Each version used two runs of six fresh fixtures with the first fixture of each run excluded. The table shows ten measured requests per operation per version on local PostgreSQL 17 with simulated Cognito. Each row still represents one HTTP request. Response sizes matched and provider reads stayed the same between passes.

### Package actions

| Operation | SQL main → first → second | Saved vs main | Median ms main → first → second |
| --- | ---: | ---: | ---: |
| Deactivate | 31 → 15 → 13 | 58.1% | 31.64 → 27.49 → 25.68 |
| Delete upcoming sessions | 35 → 18 → 16 | 54.3% | 36.98 → 29.56 → 29.11 |
| Review Undo | 26 → 9 → 8 | 69.2% | 21.80 → 15.84 → 13.72 |
| Undo | 66 → 17 → 14 | 78.8% | 49.31 → 25.84 → 23.88 |

The four requests used 158 → 59 → 51 SQL cursor executions. The three same-key retries used 45 → 15 → 15. The second pass held at 13, 16, 8 and 14 executions from 2 through 365 future bookings without media or pending requests. With one recording, review held at 10 and Undo fell from 31 to 29. Both authorization checks still run around video verification.

[Package notices](../backend/app/api/package_notice.py) insert the message and create one unread receipt for each authorized recipient in the same statement. [Deletion](../backend/app/api/package_action_save.py) sends one set of ID and version pairs to PostgreSQL. The previous driver batch counted as a single cursor execution even when it sent a separate delete for every booking. A missing version match aborts the transaction. [Undo](../backend/app/api/package_action_undo.py) skips the asset lookup only when the archives contain no media links.

### Reactivation

| Operation | SQL main → first → second | Saved vs main | Median ms main → first → second |
| --- | ---: | ---: | ---: |
| Package date preview | 20 → 9 → 8 | 60.0% | 16.48 → 16.39 → 14.95 |
| Restore purchase | 39 → 21 → 18 | 53.8% | 38.26 → 29.64 → 27.61 |
| Restore client | 85 → 39 → 35 | 58.8% | 60.37 → 44.51 → 40.66 |

The three requests used 144 → 69 → 61 SQL cursor executions. The two same-key retries used 30 → 12 → 12. [Calendar checks](../backend/app/api/client_reactivation.py) now read acknowledgements, debits and occupancy together after the locks. [Client restoration](../backend/app/api/client_reactivation_save.py) retains locked originals for Undo and resolves the active Trainer when inserting the receipt.

With a second purchase, the preview, purchase restoration and client restoration held at 8, 18 and 38 for 2, 12, 100 and 365 added bookings. The largest cases exercise input limits only. PostgreSQL used both calendar indexes. Restoring 2, 12 and 50 purchases without changing dates took 32 executions at each size, down from 35. No index or schema change was needed.

The seven small scenarios together used 302 → 128 → 112 executions. The second pass removed another 12.5% compared with the first passes. No individual small scenario reached 98%. The seven local medians improved by 1.5% to 13.4% over the first passes. The smallest changes may reflect timing noise. Cursor counts exclude work inside database functions and triggers. They do not measure network packets, AWS latency or user-visible load times.

## Round 5 local results

The Owner reassigned a current purchase with one historical booking and one future booking, deactivated the client and previewed a one-day shift. Both writes replayed immediately with the same command key. The initial reviews are outside the measurements. Each row is a separate HTTP request with one simulated Cognito user read. Each version ran twice on PostgreSQL 17 with six synthetic clients per run, excluding the first for ten timings per operation. The columns compare main (`e75a172`), round 4 (`0af5896`), pass one and pass two. Response sizes matched.

| Operation | SQL executions | Median ms | Bytes |
| --- | ---: | ---: | ---: |
| Assign Trainer | 71 → 53 → 39 → 35 | 67.55 → 70.14 → 60.31 → 61.83 | 157 |
| Deactivate client | 48 → 39 → 28 → 25 | 36.87 → 37.64 → 31.84 → 30.92 | 77 |
| Preview reactivation | 20 → 18 → 9 → 9 | 15.70 → 17.74 → 12.63 → 13.01 | 891 |
| Replay assignment | 15 → 15 → 6 → 6 | 11.94 → 13.46 → 10.03 → 9.64 | 157 |
| Replay deactivation | 15 → 15 → 6 → 6 | 11.10 → 11.26 → 9.44 → 8.41 | 77 |

The three initial requests used 139 → 110 → 76 → 69 SQL cursor executions. Both retries together used 30 → 30 → 12 → 12. The total fell 50.4% from main and 37.3% from round 4. None of these small requests met the 98% goal. Cursor executions exclude trigger work and can include driver batches. Local request time does not establish AWS latency.

### Passes and scale

Pass one reused the existing staff authorization and transaction locks, batched purchase lifecycle events, and applied [versioned changes](../backend/app/api/locked_updates.py) to already locked rows. The [Undo journal](../backend/app/api/session_mutation_journal.py) collects the evidence for changed bookings together. A queued purchase retains its own booking scopes without adding an unrelated client-wide dependency.

Pass two deduplicated weekly availability requirements, grouped finality and clock reads, and limited [competing bookings](../backend/app/api/client_assignment.py) to eligible Trainers and overlapping times. Separate Owner and assigned Trainer messages keep their original recipients. [Preview](../backend/app/api/client_reactivation.py) omits unused booking text and Trainer profile details. Its nine executions include a separate read for the lifecycle cause and fresh evidence after locking.

| Scenario | SQL main → round 4 → first → second |
| --- | ---: |
| Assign 2 queued bookings | 72 → 57 → 41 → 37 |
| Assign 12 queued bookings | 172 → 97 → 41 → 37 |
| Deactivate 2 purchases | 51 → 43 → 29 → 26 |
| Deactivate 12 purchases | 81 → 73 → 29 → 26 |
| Deactivate 50 purchases | 195 → 187 → 29 → 26 |
| Preview at all tested sizes | 20 → 18 → 9 → 9 |

One fixture per size reassigned a queued purchase with a retained exercise plan and 2 or 12 bookings in the table. A second set grew the roster to 2, 12 and 50 purchases without changing the number of eligible sessions on the current purchase. The two workloads are independent. Booking history, updates and evidence still grow with the number of sessions. The full Trainer roster remains locked in ID order for the review hash. No schema or index change was introduced.

The matched current-purchase reassignment used 183 → 38 SQL executions for 12 sessions. The previous 99% reduction applied to an artificial maximum-sized queued package. It overstated typical savings. In the small fixture the second pass reduced queries but assignment and preview medians rose slightly from pass one.

PostgreSQL EXPLAIN ANALYZE with buffers used the existing Trainer ID index when a candidate had no bookings on the 367-row calendar. It scanned the table when the original Trainer owned the calendar. Comparisons against round 4 matched 12 serialized reviews and 379 individual Undo hashes across 2, 12 and 365 queued bookings.

## Round 6 local results

[Weekly edits](../backend/app/api/client_weekly_schedule.py) and [Trainer availability](../backend/app/api/trainer_availability.py) use the checked staff transaction. The first pass kept authorization and decision locks, read only the current purchase and relevant Trainers, and grouped the database clock and finality checks. It also retained the locked originals and derived the individual Undo fingerprints while reading the client scope.

Pass two shares [conflict detection](../backend/app/api/calendar_conflicts.py) with calendar restoration. Only the original bookings being moved are excluded. Unchanged bookings remain blockers. [Versioned updates](../backend/app/api/locked_updates.py) apply start and end together. [Pending proposal reads](../backend/app/api/pending_slots.py) group old and proposed slots by request ID, preserving separate notices for the Owner and Trainer.

The columns compare main `e75a172`, round 5 `7d8866c`, pass one and pass two. The small fixture has one historical and one future booking. Medians use ten samples per version across forward and reverse runs, excluding each first sample. The last three rows measure counts on a twelve-session package. See the [matched audit](api-performance-audit.md) for the corresponding timings.

| Scenario | SQL executions | Median ms |
| --- | ---: | ---: |
| Preview weekly edit | 22 → 22 → 10 → 10 | 19.7 → 18.4 → 18.2 → 23.1 |
| Save weekly edit | 70 → 50 → 34 → 33 | 67.9 → 55.5 → 46.9 → 54.2 |
| Replay weekly save | 15 → 15 → 6 → 6 | 13.0 → 11.9 → 8.4 → 9.2 |
| Propose edit | 46 → 44 → 28 → 25 | 44.9 → 41.5 → 36.9 → 38.7 |
| Replay proposal | 19 → 19 → 6 → 6 | 14.1 → 12.4 → 8.9 → 10.1 |
| Repeat proposal | 32 → 32 → 16 → 15 | 24.7 → 22.8 → 15.5 → 17.7 |
| Propose availability | 30 → 30 → 17 → 15 | 27.2 → 24.9 → 21.6 → 22.9 |
| Replay availability proposal | 18 → 18 → 5 → 5 | 13.2 → 11.3 → 7.6 → 8.1 |
| Repeat availability proposal | 23 → 23 → 10 → 9 | 16.4 → 13.4 → 9.8 → 10.1 |
| Save availability directly | 27 → 27 → 14 → 14 | 19.8 → 16.9 → 14.1 → 15.1 |
| Replay direct save | 18 → 18 → 5 → 5 | 12.0 → 10.6 → 7.0 → 7.5 |
| Preview 12 sessions | 22 → 22 → 10 → 10 | single size check |
| Save 12 sessions | 182 → 100 → 48 → 36 | single size check |
| Propose edit for 12 sessions | 46 → 44 → 28 → 25 | single size check |

On one upcoming booking the second pass takes longer locally than the first. It removes repeated work on larger calendars. Across 1, 5 and 30 twelve-session clients, the second pass returned 20 total cursor rows for weekly preview and 128 for save in each case. The first pass returned 20, 68 and 368 for preview and 128, 176 and 476 for save. This counts rows reported to the driver, including writes. It does not measure internal PostgreSQL rows visited. No migration or HTTP change was needed.

## Round 7 local results

Each trial closed one Trainer account with two completed sessions and 12 future bookings on another current purchase. The replacement had an active linked account. Enqueuing the termination email and the 12 separate assignment notices were included. The [command](../backend/app/api/trainer_deactivation_save.py) retained the permanent client and package assignments, an event per booking, one receipt, independent Undo scopes and atomic revocation.

The columns compare main `e75a172`, round 6 `ce9a3bf`, pass one and pass two. Six measured fixtures per version ran in forward then reverse order, dropping one warm-up per block. Each fixture created a new test application. A second GET in the reverse block isolated repeat review timing (three samples). The first request includes local test application initialization. No row estimates AWS startup. All calls made one simulated provider user read.

| Operation | SQL executions | Median ms |
| --- | ---: | ---: |
| First review | 24 → 24 → 14 → 13 | 400.9 → 407.5 → 415.5 → 358.3 |
| Repeat review | 24 → 24 → 14 → 13 | 18.0 → 21.0 → 16.1 → 14.8 |
| Preview | 25 → 25 → 14 → 13 | 20.1 → 20.0 → 15.3 → 14.0 |
| Save | 238 → 157 → 45 → 41 | 172.7 → 145.2 → 84.2 → 79.2 |
| Retry | 15 → 15 → 6 → 6 | 12.7 → 13.5 → 9.2 → 11.1 |

Pass one combined authorization, membership reads, updates, receipts and Undo evidence. Pass two grouped notice recipients and [indexed the overlapping intervals in memory](../backend/app/api/trainer_deactivation.py) once per review. The post-lock membership check and finality reads share one snapshot. The save used 82.8% fewer executions and took 54.1% less median time than main. The second pass was slower than the first for retries.

At five clients with 12 bookings each the save used 962 → 597 → 45 → 41 executions. Growing the calendar to 30 scheduled clients while still moving 60 bookings left those counts unchanged. PostgreSQL chose a sequential scan on the dense calendar, reading 302 nonmoving rows and filtering 60 in one loop. The query plan took under 1 ms locally. Trainer choices, matching conflicts and notices still increase processing and response size. The review retains the complete Trainer list for its version evidence. No schema change was made.

All nine compared reviews and previews with partial and complete selections matched main. All 135 Undo hashes matched. The [linked replacement test](../backend/tests/test_trainer_deactivation.py) splits 60 bookings across two recipients, checks exact routing and replays the save before undoing it.

## Round 8 local results

A Trainer performed three direct changes and made the same requests under supervision on three other sessions. The test repeated each key immediately and checked the receipt and persisted booking state. There were six measured samples per version. Each call included one simulated provider read.

SQL executions and local median milliseconds compare main `e75a172`, round 7 `66b044e`, pass one and pass two. The test ran in both orders with one warm-up omitted per block. Times include the test client and PostgreSQL. They exclude live AWS latency.

| Operation | SQL executions | Median ms |
| --- | ---: | ---: |
| postpone | 176 → 97 → 49 → 37 | 126.6 → 105.9 → 82.3 → 67.6 |
| postponeretry | 19 → 19 → 6 → 6 | 14.4 → 13.2 → 10.5 → 9.9 |
| time | 65 → 48 → 34 → 32 | 53.8 → 46.7 → 43.7 → 36.4 |
| timeretry | 19 → 19 → 5 → 5 | 13.8 → 15.8 → 10.1 → 8.9 |
| trainer | 63 → 46 → 32 → 31 | 42.0 → 44.4 → 35.6 → 30.5 |
| trainerretry | 19 → 19 → 5 → 5 | 13.8 → 13.0 → 9.3 → 9.2 |
| request-postpone | 44 → 39 → 26 → 26 | 36.0 → 33.4 → 28.9 → 26.7 |
| request-postponeretry | 19 → 19 → 6 → 6 | 13.8 → 13.7 → 8.8 → 9.4 |
| request-time | 45 → 40 → 26 → 25 | 35.7 → 33.3 → 29.9 → 27.2 |
| request-timeretry | 19 → 19 → 5 → 5 | 13.2 → 12.2 → 9.2 → 8.2 |
| request-trainer | 43 → 38 → 24 → 24 | 33.9 → 28.7 → 26.4 → 26.9 |
| request-trainerretry | 19 → 19 → 5 → 5 | 13.4 → 12.5 → 9.7 → 7.4 |

Pass one reused the authorized lock, the complete purchase roster and the ordered Undo evidence. Pass two computed both schedule checks against the same clock and applied versioned position changes together. At 1, 5 and 30 clients on 12-session packages, SQL counts stayed fixed. The regression postpones session one, verifies the 11 new positions and untouched neighboring purchases, then undoes the change and checks every original position.

## Round 9 local results

The Owner postponed the first booking on a 12-session package, reviewed and undid it, then recorded and reversed a legacy WhatsApp opening on a separate eligible booking. The test checked the original order, opening count and same-key receipts. Six measured samples per version used five clients with 12 bookings each. Separate runs at one and 30 such clients exercised the identical actions.

SQL executions and local median milliseconds compare main `e75a172`, round 8 `ac09291`, pass one and pass two. The test ran in both orders with one warm-up omitted per block. Times include the test client and PostgreSQL. They exclude live AWS latency.

| Operation | SQL executions | Median ms |
| --- | ---: | ---: |
| review | 137 → 66 → 36 → 26 | 297.9 → 267.0 → 253.9 → 255.8 |
| undo | 389 → 247 → 135 → 45 | 219.8 → 168.8 → 109.7 → 59.3 |
| undoretry | 15 → 15 → 6 → 6 | 13.5 → 12.4 → 9.9 → 8.5 |
| handoff | 45 → 37 → 27 → 24 | 33.1 → 30.1 → 29.6 → 26.5 |
| handoffretry | 15 → 15 → 5 → 5 | 13.1 → 13.0 → 8.5 → 8.3 |
| single-review | 41 → 35 → 27 → 17 | 27.7 → 22.5 → 22.2 → 15.4 |
| single-undo | 105 → 93 → 45 → 30 | 63.8 → 59.0 → 33.9 → 30.4 |
| single-undoretry | 15 → 15 → 6 → 6 | 12.2 → 11.1 → 9.0 → 8.4 |

Pass one grouped booking fingerprints and reused a locked review for commands without external storage reads. That reduced provider reads on those reversals from two to one. Admin supervision still uses its own approval path. Pass two selected the relevant immutable snapshot tables, locked live values in lifecycle order, grouped version changes and checked overlapping bookings together. Restoring the chronology preserves both the correction event version and the subsequent position version. Handoff records an opening only and makes no delivery claim.

The first 12-booking review includes the first request to this router in a new test application. Seven additional reviews of the same mutation returned identical data within each version. Their medians were 69.1 ms on main and 25.2 ms after pass two. This difference between first and repeat visits is a local test effect.

## Round 10 local results

The Owner created a source plan, reviewed its exercise choices, loaded the previous plan for a later booking and copied it into that blank target. Each measured call made one simulated provider read. The comparison used six samples per version with five additional scheduled clients. The two- and ten-exercise probes included one and 30 additional clients respectively. They are scale checks, separate from timing.

SQL executions and local median milliseconds compare main `e75a172`, round 9 `be0fd4c`, pass one and pass two. The test ran in both orders with one warm-up omitted per block. Times include the test client and PostgreSQL. They exclude live AWS latency.

| Operation | SQL executions | Median ms |
| --- | ---: | ---: |
| review | 36 → 36 → 23 → 13 | 31.8 → 26.1 → 27.4 → 17.0 |
| previous | 52 → 52 → 36 → 18 | 37.3 → 37.0 → 38.8 → 20.6 |
| copy | 138 → 130 → 90 → 55 | 94.6 → 87.1 → 79.5 → 52.7 |
| copyretry | 15 → 15 → 5 → 5 | 13.5 → 12.7 → 12.2 → 9.5 |

Pass one reused the target review under its original locks and combined finality checks. Pass two projected the locked rows in display order and grouped parent inserts, prescription updates and detail lookups. Signed history retains full evidence verification. The test compares every exercise, its new owner ID, version, custom details, source plan, saved target and repeated receipt. The later plan-write batch also changes the shared receipt projection.

## Round 11 local results

The Owner replaced one exercise with six on the first booking of a current 12-session package, recorded six loads, corrected each and saved a client-facing summary. Each action ran again with the same key and was read independently. Six measured samples per version used five clients. The one- and 30-client checks used two and ten exercises respectively. Every request had one simulated provider lookup.

SQL executions and local median milliseconds compare main `e75a172`, round 10 `b5e19a4`, pass one and pass two. The test ran in both orders with one warm-up omitted per block. Times include the test client and PostgreSQL. They exclude live AWS latency.

| Operation | SQL executions | Median ms |
| --- | ---: | ---: |
| plan | 100 → 60 → 51 → 39 | 96.9 → 93.6 → 87.2 → 64.1 |
| planretry | 15 → 14 → 5 → 5 | 12.3 → 13.3 → 10.6 → 9.9 |
| outcome | 60 → 52 → 37 → 32 | 48.4 → 49.6 → 40.7 → 40.1 |
| outcomeretry | 15 → 15 → 5 → 5 | 12.1 → 14.4 → 10.0 → 9.7 |
| correct | 66 → 58 → 42 → 32 | 47.5 → 48.5 → 40.4 → 37.5 |
| correctretry | 15 → 15 → 5 → 5 | 13.2 → 12.2 → 9.8 → 9.4 |
| summary | 47 → 37 → 26 → 26 | 33.3 → 33.5 → 30.4 → 25.6 |
| summaryretry | 15 → 15 → 5 → 5 | 11.0 → 11.8 → 8.7 → 8.2 |

Pass one reused locked authorization and aggregate records. Pass two grouped versioned corrections, retained per-result revisions and built the receipts with the same projections as fresh reads. The summary path has no per-exercise writes. Its second pass retained independent immutable history and the retry receipt.

The correction path used 32 executions for two, six and ten exercises, with sums of positive cursor row counts of 48, 92 and 136. These totals include repeated reads and affected rows. They do not count distinct records or network exchanges. The shared plan-save projection also affects confirmed copies. Round 10 reports the results before this later change.

## Round 12 local results

The Trainer recorded the client's and Trainer's signatures separately on the first booking of a 12-session purchase, reviewed both and confirmed completion. Each write was repeated with its original key. Six timing samples per version used five clients. Two- and ten-exercise checks ran with one and 30 clients respectively. Each call included one simulated provider read. The timing excludes external email delivery.

SQL executions and local median milliseconds compare main `e75a172`, round 11 `edb2374`, pass one and pass two. The test ran in both orders with one warm-up omitted per block. Times include the test client and PostgreSQL. They exclude live AWS latency.

| Operation | SQL executions | Median ms |
| --- | ---: | ---: |
| review | 30 → 28 → 13 → 13 | 21.4 → 21.7 → 16.0 → 14.3 |
| client | 37 → 35 → 19 → 15 | 29.8 → 30.8 → 22.9 → 17.3 |
| clientretry | 22 → 22 → 9 → 9 | 18.7 → 16.9 → 12.1 → 13.5 |
| trainer | 37 → 35 → 19 → 15 | 26.4 → 26.1 → 20.0 → 15.3 |
| trainerretry | 22 → 22 → 9 → 9 | 16.4 → 17.6 → 12.0 → 10.4 |
| signed-review | 30 → 28 → 13 → 13 | 20.5 → 21.4 → 14.1 → 13.0 |
| complete | 46 → 44 → 27 → 26 | 39.9 → 38.8 → 35.0 → 29.1 |
| completeretry | 19 → 19 → 5 → 5 | 14.1 → 18.9 → 11.4 → 9.5 |

Pass one combined the Singapore time, prior acknowledgement and credit balance reads. Pass two shared the current signature set and authenticated review within the same transaction. The persistent debit path retains its own final eligibility and version checks. A later correction invalidates the earlier content signatures without deleting their history. A stale retry still needs access to its original booking.

## Round 13 local results

The Owner attached a generated 12-second, 1,676,020-byte WebM to a scoped exercise. Each version used six measured samples with five additional clients, plus one- and 30-client probes. Upload measures issuing the signed permission. The test separately put the bytes to local object storage, committed, requested playback and compared the full download. Commit includes one verification read and two simulated provider checks. Every other measured request used one provider check. Storage transfer costs on AWS can differ.

SQL executions and local median milliseconds compare main `e75a172`, round 12 `a077dc8`, pass one and pass two. The test ran in both orders with one warm-up omitted per block. Times include the test client and PostgreSQL. They exclude live AWS latency.

| Operation | SQL executions | Median ms |
| --- | ---: | ---: |
| reserve | 41 → 26 → 17 → 16 | 36.5 → 32.7 → 36.2 → 30.1 |
| reserveretry | 14 → 14 → 5 → 5 | 12.3 → 14.6 → 9.3 → 9.9 |
| upload | 41 → 26 → 17 → 15 | 34.6 → 22.0 → 19.1 → 16.1 |
| commit | 139 → 83 → 55 → 50 | 131.3 → 98.7 → 81.6 → 74.9 |
| commitretry | 14 → 14 → 5 → 5 | 12.6 → 12.9 → 10.4 → 9.4 |

Pass one reused the plan and asset review inside the second transaction. Pass two avoided the full plan display projection, kept the locked media evidence, reused PostgreSQL transaction time within the same transaction and combined recipient lookup. The media check still binds the item, plan versions, asset, original session and expiry. Original-key replays return the private receipt.

## Round 14 local results

After committing the same 12-second clip, the test compared the recording ID in the review and signed lease, downloaded the exact bytes and rechecked the lease. The data transfer sits between the timed requests. Playback made two simulated provider reads, the other requests one apiece. Six measured samples per version used five additional scheduled clients. One and 30 additional clients were tested separately.

SQL executions and local median milliseconds compare main `e75a172`, round 13 `6571cd3`, pass one and pass two. The test ran in both orders with one warm-up omitted per block. Times include the test client and PostgreSQL. They exclude live AWS latency.

| Operation | SQL executions | Median ms |
| --- | ---: | ---: |
| review | 36 → 22 → 14 → 13 | 23.7 → 18.6 → 19.5 → 16.5 |
| play | 75 → 44 → 28 → 24 | 49.7 → 33.6 → 33.1 → 25.3 |
| check | 37 → 22 → 14 → 12 | 25.6 → 17.8 → 15.6 → 12.8 |

Pass one reused the locked local authority checks in each transaction. Pass two checked the scoped booking and active item directly for playback, retained signed-history validation and read the original attachment time through the unique upload key. Regression tests also replace an asset with a matching version, remove it, check expiration and deny unauthorized reads. The benchmark measures an unsigned booking. A signed booking still verifies its evidence.

On a separately completed booking with both signatures, the same clip was viewed four times on each version. After one warm-up the three repeats gave the following local medians.

- Review went from 36 to 24 SQL executions and 24.8 to 15.5 ms.
- Play went from 75 to 52 SQL executions and 50.5 to 35.7 ms.
- Check went from 37 to 26 SQL executions and 27.4 to 17.4 ms.

## Round 15 local results

An Owner exported 11 templates for a synthetic client. Three came back, one with a balance measurement and two blank. Review had to show the change, import had to keep all three originals, and replay had to return the original receipt. The regression test downloaded each original for exact comparison, replayed the export and checked that a later blank submission produced no extra revision.

SQL executions and local median milliseconds compare main `e75a172`, round 14 `c2e34f1`, pass one and pass two. The test ran in both orders with one warm-up omitted per block. Times include the test client and PostgreSQL. They exclude live AWS latency.

| Operation | SQL executions | Median ms |
| --- | ---: | ---: |
| export | 21 → 21 → 12 → 12 | 700.7 → 656.5 → 668.3 → 669.9 |
| review | 20 → 20 → 11 → 9 | 1139.5 → 1168.4 → 1177.4 → 1245.7 |
| import | 36 → 36 → 23 → 21 | 1132.1 → 1198.0 → 1117.8 → 1187.4 |
| importretry | 16 → 16 → 7 → 7 | 17.0 → 15.3 → 12.5 → 15.3 |

Pass one reused transaction authority and the locked person on import. Pass two loaded scoped manifests and their trusted form versions in sets, including on export replay. The parser still runs in isolation for each file. The one-file and eleven-file checks with one and 30 scheduled clients respectively held review at 9 executions and import at 21. Only one form changed in either case. The eleven-file review took 4.48 seconds and import 4.20 seconds in the final single samples. Each export response was about 2.77 MB. Peak parent process memory across the first full test block was about 237 MiB on main and 239 MiB after both passes. This includes the harness and excludes parser subprocesses. Phone memory and live network latency remain unmeasured.

The initial comparison showed slower review and import. A second run with no concurrent checks used main, final, final, main and the same warm-up exclusions. Six measurements per version gave export 651.2 → 653.9 ms, review 1,117.4 → 1,145.8 ms, import 1,101.5 → 1,091.0 ms and import replay 17.4 → 11.8 ms. Review was slower in both samples. There is no demonstrated speedup for the full PDF workflow.

## Round 16 local results

An Owner added an exercise to a catalogue with 30 synthetic entries. The report used one of five scheduled clients and four signed workouts with six movements per workout. The test checked every name, weight, set and repetition count in progress, the session ID and summary, the absence of a private comment, and same-key retries. No file transfer or email delivery occurred. Each test application made an untimed catalogue read first. Earlier observations where the reservation absorbed the first request to the test app are excluded.

SQL executions and local median milliseconds compare main `e75a172`, round 15 `889e6f3`, pass one and pass two. The test ran in both orders with one warm-up omitted per block. Times include the test client and PostgreSQL. They exclude live AWS latency.

| Operation | SQL executions | Median ms |
| --- | ---: | ---: |
| reserve | 18 → 18 → 9 → 9 | 18.9 → 17.7 → 18.7 → 19.1 |
| reserveretry | 14 → 14 → 5 → 5 | 13.2 → 11.8 → 8.5 → 8.5 |
| commit | 39 → 39 → 17 → 14 | 30.9 → 29.0 → 19.4 → 15.7 |
| commitretry | 14 → 14 → 5 → 5 | 13.2 → 12.3 → 10.0 → 7.8 |
| progress | 17 → 17 → 8 → 7 | 15.9 → 14.8 → 11.1 → 9.6 |
| progressretry | 17 → 17 → 8 → 7 | 15.3 → 14.8 → 11.0 → 10.0 |
| session | 26 → 26 → 17 → 17 | 20.5 → 20.0 → 16.1 → 15.4 |
| sessionretry | 26 → 26 → 17 → 17 | 18.6 → 19.0 → 15.4 → 15.1 |

Pass one reused locked authority checks. A publication with no object to verify now uses one transaction and one simulated provider read. Uploads still verify bytes outside the transaction and reauthorize before publication. Pass two reused the transaction lock, left the final intent, target and asset checks to the locked commit, read only exercise IDs and names during duplicate checks and reused the scoped client for progress with a separate coaching permission check. The duplicate check still scans bounded names to preserve whitespace and case handling. Session and progress reports use the same authorization endpoint. Additional runs used 6 and 180 catalogue entries with one and 30 scheduled clients, respectively, and one and six signed workouts.

An intermediate pass still read the intent and target three times. Removing the duplicate preparation step brought publication from 16 to 14 executions. Main and final were measured again in both orders after this change. For comparison, the earlier matched samples put reservation at 17.6 → 18.2 ms, publication at 26.3 → 19.8 ms, progress authorization at 13.2 → 10.5 ms and session authorization at 17.1 → 16.9 ms. Small timing differences across these runs should be treated as noise.

Publication used 14 executions at both ends of the scale check. Cursor row counts grew from 17 to 191 as the catalogue grew from 6 to 180 entries. Constant query count does not imply constant work. The existing unique index trims and lowercases names, while duplicate detection also collapses internal whitespace.

## Round 17 local results

An Owner reviewed four signed workouts from a 12-session package, previewed email for one synthetic recipient, queued the progress report, retried the request and reviewed one session. The benchmark checked the six movements and all points, excluded the private Trainer comment and verified one pending delivery with zero attempts. The session review used the same route as progress. The existing email endpoint rejected a session report with HTTP 404. Device sharing and live SES delivery were outside this test.

SQL executions and local median milliseconds compare main `e75a172`, round 16 `ffec85d`, pass one and pass two. The test ran in both orders with one warm-up omitted per block. Times include the test client and PostgreSQL. They exclude live AWS latency.

| Operation | SQL executions | Median ms |
| --- | ---: | ---: |
| progress-review | 17 → 16 → 7 → 7 | 17.9 → 19.5 → 18.7 → 16.6 |
| progress-email-review | 18 → 17 → 8 → 8 | 16.4 → 16.0 → 12.2 → 11.1 |
| progress-queue | 23 → 22 → 13 → 12 | 19.5 → 21.5 → 17.0 → 15.3 |
| progress-queueretry | 14 → 14 → 5 → 5 | 10.3 → 13.6 → 9.0 → 6.9 |
| session-review | 26 → 26 → 17 → 17 | 25.0 → 29.6 → 24.6 → 22.4 |

Pass one reused the locked staff authority check. Pass two searched the actor's receipts by key or fingerprint in one statement and gave the exact key precedence. A changed recipient must be reviewed again. Reusing the first key for the second recipient or the second key for the first must return HTTP 409 even when both contents have a receipt. Tests also cover stale review, disabled mail, foreign actors, Owner approval for Admins and transaction rollback. One and 30 scheduled clients had one and six signed workouts on the selected package for the scale checks. One simulated provider read was required per measured request.

A separate PostgreSQL plan check copied the receipt table shape and indexes into a temporary table with ten actors. A key match and a content match belonged to different rows for the same actor. At 100 receipts PostgreSQL used a sequential scan. At 10,000 receipts it combined both unique indexes with a bitmap OR and read the two matches. The exact key won at both sizes. This check isolates the lookup and does not represent ten thousand live deliveries.

## Optimization rounds

For any later batch, record the existing baseline before changing a route. In pass one, remove measured redundant work and prove the intended behavior. In pass two, trace the resulting queries again and test larger datasets, query plans and edge cases. Record the reason when a further change would compromise correctness or add work. Before advancing, compare both passes with the original, check the persisted effects and authorization, verify failure and retry behavior, run the affected regression and contract checks and update this record and the current checkpoint. Preserve the last verified state if a new attempt fails. Keep local work separate from publication and deployment.

Rounds 1–17 are local. Each row contains exactly three method and path pairs. Shared tests may span adjacent rows.

| Round | Scope | Operations | Main check |
| ---: | --- | --- | --- |
| 1 | Owner and Trainer email reservations, Trainer invitation | `POST /api/owner-profile/email-change` · `POST /api/trainers/{trainer_id}/email-change` · `POST /api/staff/trainers` | Reuse validated actor and recipient lookups. Preserve address uniqueness, approval and single invitation delivery. |
| 2 | Admin decisions, request resolution and provisioning | `POST /api/admin-requests/{identity}/decision` · `POST /api/requests/{request_id}/resolve` · `POST /api/staff/admins` | Load the reviewed request and role evidence once. Race cancellation and approval, check recipient scope and idempotency. |
| 3 | Package actions and undo | `POST /api/clients/{client_id}/purchases/{purchase_id}/actions` · `POST /api/package-actions/{identity}/undo` · `GET /api/package-actions/{identity}/undo-review` | Fetch current purchase and latest reversible event by key. Verify credit history, expiry and stale undo rejection. |
| 4 | Purchase and client reactivation | `POST /api/clients/{client_id}/packages/{purchase_id}/reactivation` · `POST /api/clients/{client_id}/packages/{purchase_id}/reactivation-review` · `POST /api/clients/{client_id}/reactivation` | Batch eligible retained bookings and conflicts. Restore only records that belong to the selected lifecycle event. |
| 5 | Client deactivation, reactivation preview and assignment | `POST /api/clients/{client_id}/deactivation` · `POST /api/clients/{client_id}/reactivation-review` · `POST /api/clients/{client_id}/trainer-assignment` | Group purchase and trainer reads. Preserve historical attribution and compare preview with committed scope. |
| 6 | Weekly schedule, preview and Trainer availability | `POST /api/clients/{client_id}/weekly-schedule` · `POST /api/clients/{client_id}/weekly-schedule-review` · `POST /api/trainers/{trainer_id}/availability` | Use bounded time windows and indexed Trainer/date lookups. Recheck overlap and supervision on save. |
| 7 | Trainer deactivation | `POST /api/trainers/{trainer_id}/deactivation` · `GET /api/trainers/{trainer_id}/deactivation-review` · `POST /api/trainers/{trainer_id}/deactivation-review` | Read remaining sessions and alternatives in sets. Test conflicting replacements and atomic account revocation. |
| 8 | Session postponement, time and Trainer changes | `POST /api/sessions/{session_id}/postponement` · `POST /api/sessions/{session_id}/time-change` · `POST /api/sessions/{session_id}/trainer-change` | Share conflict reads and indexed attribution. Keep approval and direct execution equivalent. |
| 9 | Session undo, review and handoff | `POST /api/session-changes/{identity}/undo` · `GET /api/session-changes/{identity}/undo-review` · `POST /api/sessions/{session_id}/handoff` | Select the latest event and current custody by ID. Keep freshness, undo dependencies and access checks. |
| 10 | Plan copy, review and previous plan | `POST /api/sessions/{session_id}/copy-plan` · `GET /api/sessions/{session_id}/plan-review` · `GET /api/sessions/{session_id}/previous-plan` | Load eligible prior session and all rows in bounded queries. Prevent cross-client or stale copies. |
| 11 | Plan, outcome and summary writes | `POST /api/sessions/{session_id}/plan` · `POST /api/sessions/{session_id}/outcome` · `POST /api/sessions/{session_id}/summary` | Reuse versioned session context and batch child rows. Preserve measurements, private fields and transaction rollback. |
| 12 | Acknowledgement, review and signatures | `POST /api/sessions/{session_id}/acknowledgement` · `GET /api/sessions/{session_id}/acknowledgement-review` · `POST /api/sessions/{session_id}/sign-offs` | Join reviewed evidence once. Race double completion and verify one debit, notice and pay event. |
| 13 | Video reserve, upload and commit | `POST /api/session-media/intents` · `POST /api/session-media/intents/{key}/upload` · `POST /api/session-media/intents/{key}/commit` | Separate DB counts from object-store calls. Keep single-use ownership, byte bounds and uncertain commit recovery. |
| 14 | Video playback, recheck and review | `GET /api/sessions/{identity}/exercises/{item_id}/video` · `GET /api/sessions/{identity}/exercises/{item_id}/video/check` · `GET /api/sessions/{identity}/exercises/{item_id}/video/review` | Use active asset keys. Recheck after download and test replacement, deactivation and stale receipts. |
| 15 | Assessment PDF export, import and review | `POST /api/people/{person_id}/assessment-pdfs/export` · `POST /api/people/{person_id}/assessment-pdfs/import` · `POST /api/people/{person_id}/assessment-pdfs/review` | Batch version reads. Keep per-person scope, immutable input, audit and safe cancellation. Measure memory separately. |
| 16 | Exercise publication and report share authorization | `POST /api/exercise-library/save-intents` · `POST /api/exercise-library/save-intents/{key}/commit` · `POST /api/report-sharing` | Consolidate permission reads per action. Keep media intents, recipient isolation and audit boundaries independent. |
| 17 | Report email, email review and share review | `POST /api/report-email` · `POST /api/report-email/review` · `POST /api/report-sharing/review` | Read scoped report rows once per review. Verify private-field exclusion and no duplicate mail on lost responses. |

## Deferred targeted work (64)

These routes remain in regression coverage. The audit group identifies the source review, independent of the local rounds.

| Audit group | Operations |
| ---: | --- |
| 1 | `GET /auth/email-change` · `GET /api/portal/approvals` · `GET /api/portal/admins` |
| 1 | `POST /auth/sign-in` · `GET /api/admin-requests` · `GET /api/admin-requests/{identity}/attachment` |
| 1 | `POST /api/owner-profile` · `POST /api/requests/{request_id}/cancel` |
| 2 | `GET /api/portal/directory` · `GET /api/portal/summary` · `POST /api/client-onboarding/matches` |
| 2 | `POST /api/clients` · `POST /api/clients/{client_id}/packages` · `GET /api/clients/{client_id}/packages/{purchase_id}/reactivation-review` |
| 2 | `POST /api/clients/{client_id}/personal-details` · `GET /api/clients/{client_id}/purchases/{purchase_id}/action-review` · `GET /api/clients/{client_id}/reactivation-review` |
| 2 | `POST /api/clients/{client_id}/renewal-matches` · `GET /api/clients/{client_id}/renewal-review` · `GET /api/clients/{client_id}/trainer-assignment-review` |
| 2 | `GET /api/clients/{client_id}/weekly-schedule-review` · `GET /api/package-actions/{key}` · `POST /api/packages` |
| 2 | `GET /api/renewal-dismissal-saves/{request_key}` · `GET /api/directory` |
| 3 | `GET /api/portal/sessions` · `GET /api/portal/view` · `GET /api/session-calendar` |
| 3 | `GET /api/sessions/{session_id}/attribution` · `POST /api/sessions/{session_id}/booking` · `GET /api/sessions/{session_id}/booking-review` |
| 3 | `GET /api/sessions/{session_id}/change-review` · `GET /api/sessions/{session_id}/client` · `GET /api/sessions/{session_id}/details` |
| 3 | `GET /api/sessions/{session_id}/handoff-review` · `GET /api/sessions/{session_id}/outcome-review` · `GET /api/sessions/{session_id}/postponement-review` |
| 3 | `GET /api/sessions/{session_id}/summary-review` |
| 4 | `GET /api/trainers/{trainer_id}/email-change` · `GET /api/portal/inbox` · `GET /api/portal/remuneration-cycles` |
| 4 | `GET /api/content` · `POST /api/content` · `GET /api/messages` |
| 4 | `POST /api/messages/{message_id}/dismiss-renewal` · `POST /api/messages/{message_id}/read-state` · `GET /api/exercise-library` |
| 4 | `GET /api/remuneration` · `GET /api/remuneration/{cycle_key}/{trainer_id}` · `POST /api/remuneration/{cycle_key}/{trainer_id}/approval` |
| 4 | `POST /api/trainers/{trainer_id}/approvals` · `POST /api/trainers/{trainer_id}/personal-details` · `POST /api/trainers/{trainer_id}/rates` |
| 4 | `POST /api/trainers/{trainer_id}/reactivation` |
| 5 | `POST /api/clients/{client_id}/notes` · `GET /api/exercise-library/media/{identity}` · `GET /api/assessment-pdf-originals/{identity}` |
| 5 | `GET /api/assessment-saves/{request_key}` · `GET /api/assessments/{assessment_id}` · `POST /api/assessments/{assessment_id}/revisions` |
| 5 | `POST /api/people/{person_id}/assessments` · `POST /api/clients/{client_id}/report-actions` · `GET /api/report-sharing/requests/{identity}` |
| 5 | `GET /api/report-sharing/{key}` |

## Keep current implementation (85)

These routes remain in regression coverage. The audit group identifies the source review, independent of the local rounds.

| Audit group | Operations |
| ---: | --- |
| 1 | `POST /auth/challenge` · `GET /me` · `GET /api/portal/context` |
| 1 | `GET /api/owner-profile` · `POST /auth/change-password` · `POST /auth/daily-mfa/confirm` |
| 1 | `POST /auth/daily-mfa/enroll` · `POST /auth/daily-mfa/verify` · `POST /auth/forgot-password` |
| 1 | `GET /auth/policy` · `POST /auth/refresh` · `POST /auth/reset-password` |
| 1 | `GET /auth/session` · `POST /auth/sign-out` · `GET /api/owner-email-requests/{key}` |
| 1 | `GET /api/request-cancellations/{request_key}` · `GET /api/request-resolutions/{request_key}` · `GET /api/admin-requests/decisions/{key}` |
| 1 | `GET /api/admin-requests/{identity}/attachment/check` · `GET /api/owner-profile/saves/{key}` · `GET /api/staff/admins` |
| 1 | `GET /api/staff/admins/changes/{key}` · `GET /api/staff/admins/{identity}` · `POST /api/staff/admins/{identity}` |
| 1 | `GET /api/staff/trainer-creations/{request_key}` |
| 2 | `GET /api/client-creations/{request_key}` · `GET /api/client-deactivations/{request_key}` · `GET /api/client-detail-saves/{request_key}` |
| 2 | `GET /api/client-reactivations/{request_key}` · `GET /api/client-renewals/{request_key}` · `GET /api/client-trainer-assignments/{request_key}` |
| 2 | `GET /api/client-weekly-schedules/{request_key}` · `GET /api/clients` · `GET /api/clients/{client_id}` |
| 2 | `GET /api/clients/{client_id}/deactivation` · `GET /api/package-reactivations/{request_key}` · `GET /api/package-undos/{key}` |
| 2 | `GET /api/packages/saves/{request_key}` |
| 3 | `GET /api/session-acknowledgements/{request_key}` · `GET /api/session-booking-saves/{request_key}` · `GET /api/session-changes/{request_key}` |
| 3 | `GET /api/session-handoffs/{request_key}` · `GET /api/session-outcomes/{request_key}` · `GET /api/session-plans/{request_key}` |
| 3 | `GET /api/session-postponements/{request_key}` · `GET /api/session-sign-offs/{request_key}` · `GET /api/session-summaries/{request_key}` |
| 3 | `GET /api/session-undos/{key}` · `GET /api/sessions` · `GET /api/sessions/{session_id}` |
| 4 | `GET /api/portal/remuneration` · `GET /api/portal/catalogue/{resource}` · `GET /api/portal/content` |
| 4 | `GET /health/live` · `GET /health/ready` · `GET /api/clock` |
| 4 | `GET /api/content-saves/{request_key}` · `GET /api/message-read-saves/{request_key}` · `GET /api/remuneration-approvals/{request_key}` |
| 4 | `GET /api/trainer-approval-saves/{request_key}` · `GET /api/trainer-availability-saves/{request_key}` · `GET /api/trainer-deactivations/{request_key}` |
| 4 | `GET /api/trainer-detail-saves/{request_key}` · `GET /api/trainer-email-requests/{key}` · `GET /api/trainer-rate-saves/{request_key}` |
| 4 | `GET /api/trainer-reactivations/{request_key}` · `GET /api/trainers` · `GET /api/trainers/{trainer_id}` |
| 4 | `GET /api/trainers/{trainer_id}/reactivation` |
| 5 | `GET /api/clients/{client_id}/notes` · `GET /api/clients/{client_id}/assessment-records` · `GET /api/clients/{client_id}/progress` |
| 5 | `GET /api/client-note-saves/{request_key}` · `GET /api/exercise-library/media/{identity}/check` · `GET /api/exercise-library/save-intents/{key}` |
| 5 | `POST /api/exercise-library/save-intents/{key}/upload` · `GET /api/session-media/intents/{key}` · `GET /api/assessment-forms` |
| 5 | `GET /api/assessment-pdf-imports/{key}` · `GET /api/assessments/{assessment_id}/revisions` · `GET /api/people/{person_id}/assessment-pdfs/originals` |
| 5 | `GET /api/people/{person_id}/assessments` · `GET /api/clients/{client_id}/report-history` · `GET /api/report-actions/{request_key}` |
| 5 | `GET /api/report-email/{key}` |
