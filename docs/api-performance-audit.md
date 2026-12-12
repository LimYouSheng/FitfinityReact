# API performance audit through round 6

## What changed for a normal package

The working example is 12 weekly sessions in 90 days, matching the [session export example](../src/features/sessions/sessionExport.test.js). This is a synthetic example, not a production usage survey. Five clients have separate 12-session packages with the same Trainer at different hours on the same weekday. One operation edits one client's package. The fixture also keeps the original two-session client. Changes to other clients would be a failure.

For that current package, reassignment went from **183 to 38 SQL executions** and **131.2 to 73.0 ms** locally. The earlier 99% figure came from a maximum-size queued package. The comparable current-purchase result is 79.2% fewer executions and 44.4% lower median request time. No standalone operation below reached the 98% SQL goal.

The [performance plan](api-performance.md) retains the history of both passes. Use this audit for the comparison with the original code. The workload, timing procedure and exclusions below apply to the table. A reduction of 98% on a login sequence does not imply that each API became 98% faster.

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

## Local verification

All 466 targeted PostgreSQL regression cases passed, along with the contract for 205 operations, test inventory, code health and lint. A separate comparison at 1, 5 and 30 scheduled clients compared main and local review JSON on the same rows. Weekly and assignment reviews before the change, after the time edit and after reassignment matched, as did the time preview and client restoration review. All 24 comparisons and the 39 weekly Undo hashes matched. These checks cover the listed cases. They do not establish equivalence for every input or replace hosted CI.
