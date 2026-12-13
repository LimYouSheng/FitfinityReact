# API performance audit through round 17

The 17 local rounds cover 51 selected API operations. The two tables contain 68 local scenarios across those operations, including different roles and repeat visits. All 68 used fewer SQL executions, with reductions from 34.6% to 88.4%. Local median request times were lower in 64 scenarios. A small difference between two medians can be noise. The count excludes PR 217, the browser flow and separate scale and retry checks. No production latency or cost estimate follows from these measurements.

## PDF export connection lifetime

Two local tablet traces at `66d7143` recorded HTTP 503 on assessment export after 5.6 and 7.6 seconds. Rendering all eleven files held the only pooled connection and kept an authorized transaction idle. PostgreSQL closes idle transactions after five seconds. A trace duration alone cannot identify the database error for an individual request.

The Owner check, person version guard, form lookup, answer snapshot and audit remain in one transaction. Rendering begins after commit. If rendering fails, submitting the same key for the same person and version repeats authorization and renders the stored snapshot. The audit records preparation. It makes no claim about download or delivery.

The [PostgreSQL regression](../backend/tests/test_assessment_pdf_exchange.py) observed one checked-out connection during rendering before the fix, then zero at interruption and throughout all eleven files on replay. The 12-statement first export and 9-statement replay ceilings still apply. The timings below predate this change.

## Local browser recheck

At `66d7143`, 412 of 444 real API cases passed on the first run. All 32 remaining case identities passed in a separate one-worker run with the export correction. This isolated run preserved the original deadlines and used separate temporary storage for traces after a disk-full error. It cannot identify the cause of every earlier timeout or certify parallel execution.

The simulator passed 1,165 of 1,167 cases on the original run. Profile layout assertions now read geometry together. Calendar coverage keeps each role’s journey together, checks the Owner-to-Trainer transition and separately restores the Trainer calendar across viewport changes. All 12 focused cases passed across desktop, phone and tablet. The revised inventories require 1,173 simulator cases and 1,655 backend tests.

## Follow-up on the four slower measurements

The comparison below starts at the combined local branch `97f364a`. The original 17-round measurements remain below for historical comparison. The follow-up used the same synthetic inputs on both revisions in baseline, candidate, candidate, baseline order. The values are local HTTP request medians against isolated PostgreSQL with simulated authentication. They exclude provider and network delays.

| Action | Sample size per version | Before (ms) | After (ms) |
| --- | ---: | ---: | ---: |
| Export eleven forms before a three-file review | 6 | 668.7 | 629.7 |
| Review one PDF | 6 | 394.4 | 410.1 |
| Import one PDF | 6 | 390.9 | 414.2 |
| Export, review and import one returned form | 6 | 1,466.5 | 1,445.6 |
| Review three PDFs | 6 | 1,193.2 | 430.7 |
| Import three PDFs | 6 | 1,153.8 | 480.1 |
| Replay three-file import | 6 | 14.1 | 14.5 |
| Export, review and import three returned forms | 6 | 3,047.2 | 1,546.3 |
| Reserve exercise, 30 entries | 24 | 10.09 | 8.83 |
| Reserve exercise, 180 entries | 24 | 13.82 | 11.27 |
| Reserve exercise, 2,000 entries | 24 | 26.24 | 11.35 |
| Weekly preview, five scheduled clients | 40 | 12.59 | 11.86 |
| Weekly preview, 30 scheduled clients | 40 | 14.24 | 13.74 |

**Forms.** Every export prepared eleven templates. The client returned one changed balance form alone or with two blank forms. Each block discarded one warm-up for each workload. The combined rows use the median sum per fixture, excluding edits, retries and untimed checks. An additional eleven-file check with one change took 4.27 → 0.69 seconds to review and 4.18 → 0.69 seconds to import. This is one observation per side. A separate worker check filled every mapped answer in all eleven templates and compared identities, bytes and values. Three direct parser calls took 0.62–0.75 seconds each. These exclude HTTP and database work.

The final one-file sequence was effectively flat. Its review and import medians were slightly higher, offset by faster export. An intermediate export change left single-file import slower at 391.8 → 678.3 ms. A profile showed 279–313 ms spent in garbage collection during import in the same process as the test client. The final version closes each template reader immediately after cloning its pages. Repeat profiling showed no such major collection during the measured imports. This timing is specific to the local process and fixture.

Each review and each confirmed import now uses one fresh [worker](../backend/app/assessment_pdf_worker.py) for the submission. The 256 MiB address-space, three CPU seconds and five wall seconds now apply to the whole batch. Unusually complex submissions may hit the limits sooner. Every document retains its own size and content validation. Failed batches produce no partial result. Confirmed imports reparse the submitted bytes before checking the review hash. No worker or clinical data is shared between requests. Export generates text appearances per page, uses explicit blank appearances and preserves checkbox states. Device memory and live Lambda timing remain unmeasured.

**Library.** Each block reserved twelve unique names after one untimed reservation. Every tenth stored name contained an accent. Reservation used eight executions instead of nine. In the 2,000-entry check, PostgreSQL combined the existing trimmed-name index with [the new partial index](../backend/migrations/versions/20261213_0061_exercise_names.py). The latter yielded 200 candidates. The API still applies Python whitespace and lowercase rules to those candidates. The capacity check still scans up to 2,001 rows on the server. A catalogue dominated by exceptional names may see less benefit. The command retains the original actor lock and rechecks names at publication.

**Weekly schedule.** The same 12-session change was previewed twenty times per block after an untimed preview. Each response had to match the first and include all twelve changes. Read-only review and preview now project the booking and Trainer columns they use. Save still reads full locked rows. Preview uses ten SQL executions. The smaller changes in weekly timing are within normal local variation. At 30 clients the 90th percentile was 16.57 → 16.63 ms.

**Verification.** The 95 combined regression cases passed, as did the affected domain checks and the 62 schema and migration cases. The offline infrastructure suite passed all 1,219 cases. These runs overlap and have different scopes. Contract and inventory checks cover 205 API operations and 1,654 backend test cases. The full backend inventory was not executed. After the last template reader change all 19 PDF cases passed again. A separate compatibility test submitted eleven files generated by the previous exporter, imported one changed measurement, retried the same request and matched all eleven original downloads byte for byte.

## What changed for a 12-session package

The working example is 12 weekly sessions in 90 days, matching the [session export example](../src/features/sessions/sessionExport.test.js). The data is synthetic. The actual distribution of package sizes in production is unknown. Five clients have separate 12-session packages with the same Trainer at different hours on the same weekday. One operation edits one client's package. The fixture also keeps the original two-session client. Changes to other clients would be a failure.

For that current package, reassignment went from **183 to 38 SQL executions** and **131.2 to 73.0 ms** locally. The earlier 99% figure came from a maximum-size queued package. The comparable current-purchase result is 79.2% fewer executions and 44.4% lower median request time. No standalone operation below reached the 98% SQL goal.

The [performance plan](api-performance.md) retains the history of both passes. Use this audit for the comparison with the original code. The initial table covers the merged changes and rounds 1–6. The [follow-up](#matched-follow-up) covers rounds 7–17. A reduction of 98% on a login sequence does not imply that each API became 98% faster.

## Browser check

Local Chromium at 390 × 844 used a fresh context and separate synthetic database per role. Both builds ran the same verification flow. Each row starts at Verify and ends after two animation frames with the dashboard visible. The signed-out session check and password entry precede this interval. Each challenge and every prepared read succeeded. The counters below are fresh runs of the pre-217 application at `3847a98` and the round 6 local application. One visit per role per build verifies request counts. A concurrent test run makes the wall-clock observations unsuitable for latency claims.

| Action | HTTP requests | SQL executions | Response bytes |
| --- | ---: | ---: | ---: |
| Owner login preparation | 120 → 2 | 2,981 → 59 | 719,788 → 721,770 |
| Admin login preparation | 117 → 2 | 2,938 → 58 | 709,715 → 711,673 |
| Trainer login preparation | 21 → 2 | 593 → 54 | 34,864 → 34,901 |
| Owner opens prepared Sessions list | 0 → 0 | 0 → 0 | 0 |
| Owner goes to page two | 11 → 1 | 391 → 16 | Not measured |
| Owner opens all ten page-two records | 0 → 0 | 0 → 0 | 0 |

The HTTP reduction came from grouping reads. The Owner response still carries roughly 705 KiB. The page-two test waits for all ten session IDs and opens each overview. It does not prove physical-device memory retention or elapsed time on AWS. [Role comparisons](../backend/tests/test_directory_api.py) compare prepared views to permitted direct reads, including four weeks, notes, progress, assessments, assigned clients and Trainer email visibility.

## Matched requests

PR 217 email operations compare against `3847a98`. Rounds 1–6 compare against main `e75a172`, which already contains PR 217. The right side is the cumulative round 6 implementation. Approving content and approving a Trainer exercise the same decision route. Different outcomes for a route are shown separately. Rows are independent actions, not a single user journey to sum.

Each row times one TestClient HTTP request against isolated PostgreSQL with simulated Cognito. Both versions used the same input shape, user role, provider outcomes and request sequence. The sequence was baseline, local, local, baseline. Four independent fixtures ran per block and the first in each block was excluded from the median. That leaves six measured requests per side. All six counts were stable for each operation. Each side used the same response byte counts. Equal sizes alone cannot establish correctness.

SQL means SQLAlchemy cursor executions. A single execution can update many rows. Triggers, commits, protocol exchanges and network packets are outside that count. The provider column counts simulated user reads only. SQL and time saved are separate measures. Negative time saved means a slower local median. Setup, preceding GETs and subsequent verification queries are excluded. Every same-key retry checked the original response for equality. A dash means a same-key retry was outside that scenario.

| Round | Action | SQL | SQL saved | Median ms | Time saved | Provider user reads | Same-key SQL |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 217 | Send code as Trainer | 119 → 10 | 91.6% | 89.6 → 21.5 | 76.0% | 6 → 2 | — |
| 217 | Reconcile lost verification | 99 → 11 | 88.9% | 77.2 → 18.3 | 76.3% | 5 → 1 | — |
| 217 | Verify as Owner | 100 → 13 | 87.0% | 78.3 → 19.8 | 74.7% | 7 → 2 | — |
| 1 | Reserve Owner email | 36 → 14 | 61.1% | 149.8 → 134.0 | 10.6% | 3 → 2 | 15 → 5 |
| 1 | Reserve managed Trainer email | 47 → 20 | 57.4% | 38.9 → 31.3 | 19.5% | 3 → 2 | 17 → 6 |
| 1 | Create Trainer and invite | 91 → 30 | 67.0% | 68.7 → 44.5 | 35.2% | 5 → 4 | 46 → 10 |
| 2 | Approve content | 43 → 20 | 53.5% | 33.9 → 22.8 | 32.8% | 2 → 1 | 27 → 5 |
| 2 | Create Admin | 65 → 30 | 53.8% | 39.7 → 25.6 | 35.5% | 4 → 4 | 27 → 11 |
| 2 | Approve session time | 71 → 43 | 39.4% | 93.0 → 61.4 | 34.0% | 1 → 1 | 15 → 5 |
| 2 | Approve Trainer creation | 122 → 49 | 59.8% | 80.3 → 53.0 | 34.0% | 6 → 4 | 60 → 14 |
| 3 | Deactivate package | 41 → 13 | 68.3% | 40.2 → 27.3 | 31.9% | 1 → 1 | 15 → 5 |
| 3 | Delete future sessions | 45 → 16 | 64.4% | 54.8 → 42.7 | 22.1% | 1 → 1 | 15 → 5 |
| 3 | Review deletion Undo | 46 → 8 | 82.6% | 32.3 → 14.9 | 53.7% | 1 → 1 | — |
| 3 | Undo deletion | 116 → 14 | 87.9% | 83.7 → 36.4 | 56.5% | 2 → 1 | 15 → 5 |
| 4 | Preview new dates | 20 → 8 | 60.0% | 18.7 → 17.2 | 8.3% | 1 → 1 | — |
| 4 | Restore package | 69 → 18 | 73.9% | 57.6 → 37.2 | 35.4% | 1 → 1 | 15 → 6 |
| 4 | Restore client | 217 → 37 | 82.9% | 128.1 → 48.3 | 62.3% | 1 → 1 | 15 → 6 |
| 5 | Reassign current Trainer | 183 → 38 | 79.2% | 131.2 → 73.0 | 44.4% | 1 → 1 | 15 → 6 |
| 5 | Deactivate client | 49 → 27 | 44.9% | 36.6 → 34.2 | 6.4% | 1 → 1 | 15 → 6 |
| 5 | Preview client restoration | 20 → 9 | 55.0% | 16.1 → 13.2 | 17.8% | 1 → 1 | — |
| 6 | Preview weekly edit | 22 → 10 | 54.5% | 20.8 → 21.2 | -2.0% | 1 → 1 | — |
| 6 | Save weekly edit | 182 → 36 | 80.2% | 133.2 → 71.5 | 46.4% | 1 → 1 | 15 → 6 |
| 6 | Propose weekly edit | 46 → 25 | 45.7% | 43.8 → 37.1 | 15.3% | 1 → 1 | 19 → 6 |
| 6 | Repeat weekly proposal | 32 → 15 | 53.1% | 26.7 → 20.0 | 24.8% | 1 → 1 | — |
| 6 | Propose availability | 30 → 15 | 50.0% | 29.3 → 27.1 | 7.8% | 1 → 1 | 18 → 5 |
| 6 | Repeat availability proposal | 23 → 9 | 60.9% | 16.7 → 10.7 | 36.0% | 1 → 1 | — |
| 6 | Save availability directly | 27 → 14 | 48.1% | 21.1 → 16.8 | 20.1% | 1 → 1 | 18 → 5 |

## What the benchmarks checked

- **Email and onboarding.** Simulated delivery, Owner and managed Trainer reservations, retained identity, one invitation per creation, invalid-code rejection, provider success with a lost response, and recovery without repeating verification. There were no real emails or provider charges.
- **Decisions.** An Admin submitted a request and the Owner decided it. The timed action excludes preparing that request. Trainer creation excluded optional rates. The time-change case starts from a seeded pending request. Admin creation is a separate action.
- **Package actions.** The 12-session queued package included an exercise plan. After deactivation and deletion, Undo restored all 12 IDs and the retained exercise. A second review after Undo was rejected. Timings exclude video transfer.
- **Reactivation.** A frozen current package moved one day on restoration. After the client was deactivated, client restoration moved the same dates forward another day. The final check verified both statuses and every scheduled date.
- **Assignment.** The benchmark selected the replacement by ID. An earlier probe assumed the first candidate was the intended Trainer and failed on a larger roster. That probe is excluded. The [shared calendar regression](../backend/tests/test_client_assignment_save.py) checks client, package and session assignments for all five clients. The [fixture](../backend/tests/domain_fixtures.py) uses matching calendar hours.
- **Weekly edits and availability.** The [schedule tests](../backend/tests/test_client_weekly_schedule.py) reject overlapping changes, verify the exact changed times and undo the full calendar. [Availability tests](../backend/tests/test_trainer_availability.py) distinguish four pending proposals, reversed slot order, duplicate requests, notices and direct changes. Pending submissions leave the current schedule intact.

## Repeated preview reads and roster size

The short sample showed a 0.4 ms increase for weekly preview. A separate run warmed each unchanged preview once per block and timed 20 identical reads per block, alternating versions in the same order as above. All 40 responses per version per cell matched their warm-up. No write was repeated to measure a read. These medians and 90th percentiles describe warm local requests only.

| Action | Scheduled clients | Median ms | 90th percentile ms |
| --- | ---: | ---: | ---: |
| Weekly preview | 5 | 16.58 → 13.28 | 23.48 → 17.87 |
| Weekly preview | 30 | 25.65 → 11.45 | 28.20 → 15.01 |
| Package restoration preview | 5 | 14.63 → 11.29 | 15.48 → 14.40 |
| Package restoration preview | 30 | 14.39 → 10.40 | 19.59 → 14.03 |

The 30-client workload uses six Trainers and 360 scheduled bookings plus the two original fixture bookings. Only 12 move. The 1-, 5- and 30-client checks each took 38 SQL executions for assignment and 36 for weekly save. For preview the old weekly query returned 30, 78 and 383 rows across its statements. The new one returned 20 each time. PostgreSQL chose sequential scans on the small calendar and `ix_session_client_calendar` and `ix_session_trainer_calendar` on the larger one. These are single-request scale checks. They say nothing about throughput with simultaneous users.

The original 365-session package remains a boundary test only. Keep large calendars distributed across clients when measuring normal requests. Use separate measurements for completed history, media, multi-user contention, network latency, provider delays and Lambda startup before making production predictions.

## Verification through round 6

All 466 targeted PostgreSQL regression cases passed, along with the contract for 205 operations, test inventory, code health and lint. A separate comparison at 1, 5 and 30 scheduled clients compared main and local review JSON on the same rows. Weekly and assignment reviews before the change, after the time edit and after reassignment matched, as did the time preview and client restoration review. All 24 comparisons and the 39 weekly Undo hashes matched. These checks cover the listed cases. They do not establish equivalence for every input or replace hosted CI.

## Matched follow-up

These are per-round measurements against the same main baseline, `e75a172`. The last column reflects time saved based on rounded medians. A negative number is slower. [Pass-by-pass results](api-performance.md#round-7-local-results) include intermediate versions, retries, separate workload sizes and provider boundaries. Do not sum the times. The requests serve different workflows, and later shared changes can affect earlier rows.

| Round | Action | SQL | SQL saved | Median ms | Time saved |
| ---: | --- | ---: | ---: | ---: | ---: |
| 7 | First deactivation review | 24 → 13 | 45.8% | 400.9 → 358.3 | 10.6% |
| 7 | Repeat deactivation review | 24 → 13 | 45.8% | 18.0 → 14.8 | 17.8% |
| 7 | Review replacements | 25 → 13 | 48.0% | 20.1 → 14.0 | 30.3% |
| 7 | Deactivate Trainer and move 12 bookings | 238 → 41 | 82.8% | 172.7 → 79.2 | 54.1% |
| 8 | Postpone booking | 176 → 37 | 79.0% | 126.6 → 67.6 | 46.6% |
| 8 | Change time | 65 → 32 | 50.8% | 53.8 → 36.4 | 32.3% |
| 8 | Change Trainer | 63 → 31 | 50.8% | 42.0 → 30.5 | 27.4% |
| 8 | Request postponement | 44 → 26 | 40.9% | 36.0 → 26.7 | 25.8% |
| 8 | Request time change | 45 → 25 | 44.4% | 35.7 → 27.2 | 23.8% |
| 8 | Request Trainer change | 43 → 24 | 44.2% | 33.9 → 26.9 | 20.6% |
| 9 | Review 12-session Undo, first visit | 137 → 26 | 81.0% | 297.9 → 255.8 | 14.1% |
| 9 | Undo postponement | 389 → 45 | 88.4% | 219.8 → 59.3 | 73.0% |
| 9 | Record legacy opening | 45 → 24 | 46.7% | 33.1 → 26.5 | 19.9% |
| 9 | Review single Undo | 41 → 17 | 58.5% | 27.7 → 15.4 | 44.4% |
| 9 | Reverse one opening | 105 → 30 | 71.4% | 63.8 → 30.4 | 52.4% |
| 10 | Review exercise plan | 36 → 13 | 63.9% | 31.8 → 17.0 | 46.5% |
| 10 | Find previous plan | 52 → 18 | 65.4% | 37.3 → 20.6 | 44.8% |
| 10 | Copy six exercises | 138 → 55 | 60.1% | 94.6 → 52.7 | 44.3% |
| 11 | Replace plan | 100 → 39 | 61.0% | 96.9 → 64.1 | 33.8% |
| 11 | Save six outcomes | 60 → 32 | 46.7% | 48.4 → 40.1 | 17.1% |
| 11 | Correct six outcomes | 66 → 32 | 51.5% | 47.5 → 37.5 | 21.1% |
| 11 | Save client summary | 47 → 26 | 44.7% | 33.3 → 25.6 | 23.1% |
| 12 | Review before signing | 30 → 13 | 56.7% | 21.4 → 14.3 | 33.2% |
| 12 | Save client signature | 37 → 15 | 59.5% | 29.8 → 17.3 | 41.9% |
| 12 | Save Trainer signature | 37 → 15 | 59.5% | 26.4 → 15.3 | 42.0% |
| 12 | Review both signatures | 30 → 13 | 56.7% | 20.5 → 13.0 | 36.6% |
| 12 | Complete session | 46 → 26 | 43.5% | 39.9 → 29.1 | 27.1% |
| 13 | Reserve recording | 41 → 16 | 61.0% | 36.5 → 30.1 | 17.5% |
| 13 | Issue upload permission | 41 → 15 | 63.4% | 34.6 → 16.1 | 53.5% |
| 13 | Commit verified recording | 139 → 50 | 64.0% | 131.3 → 74.9 | 43.0% |
| 14 | Review recording | 36 → 13 | 63.9% | 23.7 → 16.5 | 30.4% |
| 14 | Issue playback URL | 75 → 24 | 68.0% | 49.7 → 25.3 | 49.1% |
| 14 | Check playback version | 37 → 12 | 67.6% | 25.6 → 12.8 | 50.0% |
| 15 | Export 11 health forms | 21 → 12 | 42.9% | 700.7 → 669.9 | 4.4% |
| 15 | Review three PDFs | 20 → 9 | 55.0% | 1139.5 → 1245.7 | -9.3% |
| 15 | Import three PDFs | 36 → 21 | 41.7% | 1132.1 → 1187.4 | -4.9% |
| 16 | Reserve exercise | 18 → 9 | 50.0% | 18.9 → 19.1 | -1.1% |
| 16 | Publish exercise | 39 → 14 | 64.1% | 30.9 → 15.7 | 49.2% |
| 16 | Authorize progress report | 17 → 7 | 58.8% | 15.9 → 9.6 | 39.6% |
| 16 | Authorize session report | 26 → 17 | 34.6% | 20.5 → 15.4 | 24.9% |
| 17 | Review progress report | 17 → 7 | 58.8% | 17.9 → 16.6 | 7.3% |
| 17 | Review progress email | 18 → 8 | 55.6% | 16.4 → 11.1 | 32.3% |
| 17 | Queue progress email | 23 → 12 | 47.8% | 19.5 → 15.3 | 21.5% |
| 17 | Review session report | 26 → 17 | 34.6% | 25.0 → 22.4 | 10.4% |


## How to read the completed audit

The initial comparison and the follow-up use the same main revision. Later batches were measured on top of earlier changes. These numbers describe the version checked for each round. The combined branch has separate regression checks. A booking with video, a signed booking and an unsigned one can follow different paths. For example, the [signed playback check](api-performance.md#round-14-local-results) used 52 executions after optimization, compared with 24 for an unsigned booking.

Four scenarios had slower medians in the comparison tables.

| Scenario | What the follow-up showed |
| --- | --- |
| Weekly edit preview | The original increase was 0.4 ms. A longer warm comparison at five clients went from 16.58 to 13.28 ms. |
| Three-file PDF review | The isolated repeat also ran slower, from 1,117.4 to 1,145.8 ms. File parsing still dominates. |
| Three-file PDF import | The isolated repeat went from 1,101.5 to 1,091.0 ms. The two comparisons differ in direction. |
| Library reservation | The increase was 0.2 ms. Repeated samples also showed little change. Publishing the reserved item is a separate action. |

For Trainer deactivation and 12-session Undo review, the first visits include startup work. Repeat review took 18.0 → 14.8 ms and 69.1 → 25.2 ms, respectively. For library and report checks, a catalogue request preceded the timed calls on all versions.

SQL count alone cannot show whether a query visits more rows as data grows. The library still checks normalized names across the bounded catalogue. Report history grows with the selected client's recorded results. Media transfer, PDF processing and external providers have separate costs. No live emails were sent.

## Combined local verification

After round 17, all 80 cases, including parameterized variants, from the 62 added or changed test functions passed together on the combined branch. The final report and approval group also passed all 43 cases. These runs overlap. The only warning came from the Starlette test client using a deprecated AnyIO alias. Contract validation covered 205 operations. The 51 local method and path pairs were all distinct and present in that contract. Test inventory, code health, lint and backend checks passed. These are targeted local results. Hosted CI, live providers and deployment remain unverified for this branch.
