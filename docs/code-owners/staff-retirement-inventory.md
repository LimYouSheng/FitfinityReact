# Staff app retirement inventory

*Source review · 1 January 2027 · [f9ea35d0](https://github.com/LimYouSheng/FitfinityReact/tree/f9ea35d097e2eff5d93f42de7d068a1ee5729342)*

This is the baseline for the [campaign in Progress](../../PROGRESS.md#delivery-order). Counts describe the merged source at #286. Recheck the relevant consumers on the candidate revision before deleting anything. The [code owner map](index.md) describes current responsibilities.

## What the numbers mean

The largest task is moving test coverage to the real staff app. PR count reflects the separate reviews for proving a replacement and retiring the original. It cannot measure defect frequency. At this revision, 95% of functions in shared frontend modules score 14 or below and 95% of Python functions score 10 or below. The main cross-feature maintenance risk is concentrated in API load, command dispatch and capability decisions. Protect their behaviour before simplifying them.

## Test inventory

Playwright discovery found 41 frontend files with 376 cases per profile and 33 real API files with 206 cases per profile. Across desktop, phone and tablet that gives 1,128 frontend runs and 618 real API runs. The 38 navigation journeys in each API profile already cover the retired M4 navigation suite. Compare actual titles, roles, assertions and results. Matching totals alone cannot establish parity.

The table uses filenames under `tests/` without `.spec.js`. Each file appears once. Mixed suites require case-by-case review.

| Gate | Behaviour | Files | Per profile |
| --- | --- | --- | ---: |
| M1 | Profile menus, sidebar and walkthroughs | `m3-profile-navigation`, `m4-sidebar-sections`, `m4-staff-acceptance` | 11 |
| M2 | Staff accounts | `admin-access`, `m3-trainer-onboarding`, `trainer-deactivation` | 27 |
| M2 | Clients and assessments | `m3-client-onboarding`, `assessment-onboarding` | 22 |
| M2 | Packages | `m3-code-health-packages`, `m4-client-packages`, `renewal-followups` | 44 |
| M3 | Schedules and sessions | `m3-schedule-approvals`, `m3-session-approvals`, `session-actions` | 27 |
| M3 | Messages and pay | `m3-notifications`, `m3-remuneration-messages`, `m4-message-categories`, `m4-request-cancellation` | 27 |
| M3 | Library and completion | `m3-exercise-library`, `m4-frontend-completion` | 20 |
| M4 | Touch and device interactions | `dropdown-touch`, `m4-physical-acceptance` | 30 |
| M4 | Cross-feature cases | `smoke` | 50 |
| M4 | Offline and updates | `m4-pwa` | 8 |
| M1–M5 | Identity and directories | `m6-authentication`, `m6-directory`, `m6-trainer-availability`, `m6-trainer-creation`, `m6-trainer-deactivation` | 42 |
| M2–M5 | Client and package operations | `m6-assessments`, `m6-client-assignment`, `m6-client-deactivation`, `m6-client-reactivation`, `m6-client-renewal`, `m6-client-weekly-schedule`, `m6-package-reactivation`, `m6-renewal-dismissal` | 46 |
| M3–M5 | Content, messages and sessions | `m6-content`, `m6-messages`, `m6-request-cancellation`, `m6-session-reads` | 22 |
| | **Total** | **41 files** | **376** |

- The 17 M6 files use the HTTP simulator for 110 cases per profile. `admin-access` combines six demo cases and seven simulator cases. A simulated response can check a difficult timing or fault condition. Only real API cases verify server authority and database persistence.
- Check the 50 smoke cases by feature. Keep device interaction and negative assertions even when another test already visits that page. Preserve both PWA mount paths, offline privacy, multiple tabs, updates and rollback.
- The demo-only modules below have 89 direct source consumers outside production code. There are 66 unit test files, three `src/test` helpers, 16 browser specs and four test support files. These counts overlap the suite table. Transitive fixtures, configuration, generated paths and worker entry points also need review.
- Trace `tests/visual/oracle/portal.jsx`, `tests/visual/oracle/scenario.js` and loading fixtures as well as the master walkthroughs. Maintain 1,530 visual comparisons, three master runs and the 3,181 unit cases in 228 files until an individual mapping supports a change. Convert fixture setup to synthetic server responses or narrow test data without cloning the app’s old business logic.

## Runtime inventory

Both Vite builds used the same source and configuration with `VITE_PORTAL_MODE` set separately to `api` and `demo`, a root base, empty API base URL and no environment file. Inspect generated app and worker chunk module IDs and rendered exports. Normalise worker query suffixes for file counts. Count physical lines, including blanks and comments, in production JS/JSX under `src`. Exclude tests, test helpers and dependencies.

| Source scope | Files | Lines |
| --- | ---: | ---: |
| Present in both builds | 358 | 31,251 |
| Only in the demo build | 29 | 3,828 |
| Total | 387 | 35,079 |

The demo-only group is 10.9% of this frontend source. Those modules are already excluded from the API build, so removing them does not predict a similar download or latency improvement. Both builds together account for every production module scanned. A module can still contain unused exports or unreachable branches.

### Demo-only files

All paths below are relative to `src/`. `services/defaultPortalServices.js` imports the demo adapter dynamically. The Vite demo preload check, the caller and its reachable dependencies must remain compatible at every merge.

| Area | Files | Lines |
| --- | --- | ---: |
| Adapter, storage and identity | `services/mockPortalAdapter.js`, `services/mockPortalOperations.js`, `services/mockDb.js`, `services/authService.js`, `services/portalAuthorization.js` | 535 |
| Seed data | `data/mockExercises.js`, `data/mockPackages.js`, `data/mockPolicy.js`, `data/seed.js` | 475 |
| People and packages | `services/ownerService.js`, `services/staffService.js`, `services/trainerService.js`, `services/clientService.js`, `services/packageService.js` | 957 |
| Sessions and messages | `app/sessionPostponement.js`, `services/sessionMutation.js`, `services/sessionService.js`, `services/editMessage.js`, `services/messageService.js`, `services/requestService.js`, `services/remunerationService.js` | 1,255 |
| Forms and content | `services/assessmentPdfText.js`, `services/mockAssessmentPdf.worker.js`, `services/mockAssessments.js`, `services/contentService.js` | 339 |
| Library and media | `services/exerciseLibraryMedia.js`, `services/exerciseLibraryService.js`, `services/exerciseVideoRetention.js`, `services/exerciseVideoStore.js` | 267 |

### Shared files

Vite rendered the following 49 exports from 22 shared modules only in demo app chunks. The table records export names, not permission to remove the definitions. Check internal calls, other consumers, public contracts, test imports and build variants first. Remove an export alone when the implementation still has callers.

| File under `src/app/` | Exports to trace |
| --- | --- |
| `adminApprovals.js` | `defaultAdminApprovals` |
| `adminProjection.js` | `adminProjection` |
| `bookingAvailability.js` | `requireSessionSlotAvailable` |
| `clientOnboarding.js` | `buildClientRecord`, `clientPersonalDetails`, `nextClientId` |
| `clientPackages.js` | `cleanClientProgressRecords`, `ensureClientPackageReferences`, `requireActiveClient`, `requireActiveSessionClient` |
| `clientReactivation.js` | `applyClientReactivationDates` |
| `exerciseCatalog.js` | `exerciseCatalog` |
| `messageInbox.js` | `messageForUser`, `normalizeMessageReceipts` |
| `packageLifecycle.js` | `deactivatePurchase`, `normalizePackageLifecycle` |
| `packageRenewal.js` | `buildPackageRenewal` |
| `packages.js` | `packageValidityDays`, `selectedPackage` |
| `permissions.js` | `canExchangeForms`, `editsClientDetails` |
| `progress.js` | `PROGRESS_REPORT_ACTIONS`, `updateClientProgress` |
| `rejectedReview.js` | `staleEdit`, `staleRecord` |
| `remuneration.js` | `cycleTrainers`, `payCycle`, `rateCents`, `remunerationCycles`, `remunerationDraft`, `remunerationRecord`, `sessionPaySource`, `sessionRateBand` |
| `renewals.js` | `appendRenewalMessage`, `migrateRenewalMessages`, `renewalStatus` |
| `scheduleChanges.js` | `applyWeeklySchedule`, `businessNow`, `requireActiveActor`, `sameAvailability`, `sameSlots`, `weeklyScheduleChanges` |
| `sessionRules.js` | `renumberPackageSessions` |
| `status.js` | `activeTrainers` |
| `trainerOnboarding.js` | `buildTrainerRecord`, `nextTrainerId` |
| `trainerReassignment.js` | `applyTrainerReassignment` |
| `video.js` | `exerciseVideoExpired`, `exerciseVideoExpiresAt` |

A separate import check found six more exports with only demo callers outside their own modules. `SCHEDULE_FIELDS`, `exerciseResultsFor`, `sessionSigningContent`, `sortActiveFirst`, `normalizeTrainerEmail` and `PortalContractError` all have internal references. Trace these separately. For example, the loss of the demo caller does not make active-first sorting obsolete.

Shared behaviour also survives inside functions that both builds use. The API output still includes the two demo storage keys, `switchDemoIdentity` and `role-switcher`. Their presence alone does not mean a user can switch roles. Review these paths independently of the export table.

| Entry point | Remove when unused | Preserve |
| --- | --- | --- |
| `defaultPortalServices.js`, `portalContracts.js`, `vite.config.js` | Default demo fallback, adapter selection, demo preload and demo identity contract | API setup, clear invalid configuration failures, unavailable operations and receipt checks |
| `App.jsx`, `AppShell.jsx`, sign-in and staff routes | Demo account choices, role switch controls and local account creation branches | Real identity changes, sign-in, MFA, role scope, invitation and recovery |
| `PortalDataProvider.jsx`, `demoStorage.js` and message hooks | Demo database and session keys, demo-only cross-tab events | Real session isolation, reloads, live events and fast cached returns |
| Client, assessment and session export screens | Demo-only restrictions and fixture fallbacks | Assigned and cover access, read-only states, PDF and recording sharing, supported older records |
| Tests, CI and build scripts | Obsolete preview and seed assumptions | Actual API mode, explicit fault fixtures, full inventories and protected release checks |

### CI and build dependencies

The [browser build](../../.github/workflows/verify.yml) still sets `VITE_PORTAL_MODE` to `demo`. It builds the root and subpath previews as well as a separate API test bundle. The [quality verifier](../../scripts/verify-quality.mjs) checks all three outputs, the PWA paths, source SHA and artifact identity. Preserve those checks when migrating the preview targets. The [negative tests](../../scripts/verify-quality.test.mjs) must continue to reject an incomplete artifact and accidental staff Pages publication.

A search for the two storage keys, `selectDemoIdentity` and `demoSignedIn` matched 36 JS/JSX/MJS files, eight under `src` and 28 under `tests`. These overlap the import inventory. Classify each match as a runtime dependency, test setup or protective assertion. Also check configuration defaults, indirect service lookups and generated bundles. A clean search alone cannot prove successful removal. Published historical Pages content is a separate hosting decision.

## Cyclomatic complexity

Use ESLint 10.11.0 classic `complexity` with maximum zero to enumerate production JS/JSX functions. For Python use Ruff 0.16.7 `C901` with isolated configuration and `lint.mccabe.max-complexity=0` across the 189 files under `backend/app`. The two tools count decisions differently. These are prioritisation signals, not defect counts or proposed CI limits.

| Scope | Functions | Median | 95th percentile | Over 10 | Over 20 | Over 50 | Highest |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Shared frontend files | 5,629 | 2 | 14 | 407 | 165 | 34 | 222 |
| Demo-only files | 815 | 1 | 10 | 39 | 10 | 1 | 63 |
| Service worker | 27 | 1 | 9 | 1 | 0 | 0 | 11 |
| Python app | 1,146 | 2 | 10 | 46 | 7 | 0 | 32 |

Of 175 frontend functions over 20, 165 are in files present in both builds. All 12 scores above 100 are in shared modules. ESLint counts conditional rendering, short circuits, optional chains and default parameters. The control column below counts explicit conditionals, loops, non-default cases and catches within that function. Nested functions are measured separately.

| Frontend function | Source at #286 | Score | Explicit control decisions |
| --- | --- | ---: | ---: |
| `StaffPortal` | `src/App.jsx:156` | 222 | 28 |
| `ClientOnboardingForm` | `src/features/clients/ClientOnboardingForm.jsx:70` | 202 | 0 |
| `load callback` | `src/services/apiPortalAdapter.js:708` | 181 | 64 |
| `SessionDetailsPage` | `src/features/sessions/SessionDetailsPage.jsx:29` | 163 | 0 |
| `directoryCapabilities` | `src/services/apiPortalContext.js:26` | 148 | 61 |
| `TrainerProfilePage` | `src/features/trainers/TrainerProfilePage.jsx:44` | 138 | 1 |
| `invoke` | `src/services/apiPortalAdapter.js:1088` | 135 | 62 |
| `MessageInbox` | `src/features/messages/MessagesPage.jsx:102` | 115 | 0 |
| `SessionOverview` | `src/features/sessions/SessionOverview.jsx:38` | 114 | 0 |
| `ProfileEmailEditor` | `src/features/account/ProfileEmailEditor.jsx:18` | 108 | 5 |
| `shortCopy` | `src/features/messages/messageCopy.js:62` | 108 | 29 |
| `ApiSessionDetailsRoute` | `src/features/sessions/ApiSessionDetailsRoute.jsx:28` | 104 | 1 |

The adapter’s load, dispatch and directory capability logic deserves the first design review. Characterise permission boundaries, fast reads, in-flight identity changes, stale writes, lost replies and cache invalidation before extracting behaviour. For component-heavy functions, focus on a single form, page or presentation responsibility with behavioural and visual parity. Re-run the same measurements after deletion.

| Python function | Source at #286 | Score |
| --- | --- | ---: |
| `read_pdf` | `backend/app/assessment_pdf.py:200` | 32 |
| `validate_deployment` | `backend/app/config.py:73` | 32 |
| `snapshot` | `backend/app/api/directory.py:121` | 30 |
| `audience` | `backend/app/push_delivery.py:71` | 24 |
| `reserve_account` | `backend/app/api/email_changes.py:111` | 23 |
| `scope_digest` | `backend/app/api/session_mutation_journal.py:116` | 22 |
| `review_snapshot` | `backend/app/api/admin_review.py:11` | 21 |

## Stale code review

The review compared both build graphs, static imports, local calls, tests, history and release checks. An absent reference can also mean registration, generated calls, external use or a historical fixture. The classifications below describe the evidence at #286.

### Backend removal scheduled under S1

[PR #246](https://github.com/LimYouSheng/FitfinityReact/pull/246) removed the imports and calls to `review_snapshot` in `backend/app/api/admin_review.py` and `pending_slots` in `backend/app/api/pending_slots.py`. There are 133 and 20 lines respectively. The tracked Python files contain no other imports or calls to either helper. Both files are scheduled for removal together with the references that must track current source.

- Check normal and denied mutations, concurrent Trainer availability and weekly schedule updates, and reads and recovery of retained requests. Confirm no runtime loader, public operation or test requires either module.
- The [image test fixture](../../backend/infrastructure/image_test_fixture.py) and [migration integrity checks](../../backend/infrastructure/verify-db-migrations.py) explicitly list `app/api/admin_review.py`. Update the fixture and test together. Exercise missing and modified files for a live replacement in addition to the surviving checks. Verify a valid current image still passes. No applied migration changes.
- Both names appear in `scan-waiver-source-fixture.json` for a specific historical image. Preserve that snapshot and its rejection tests. Removing current source must not transfer that image’s approval to a new build.

### Other candidates for S2

| Evidence | Disposition |
| --- | --- |
| Only three tests call `directChangeAllowed` and `routeTrainerChange` in `permissions.js`. The latter test uses `sessionTime`. | Move the allow/block assertions to the actual Admin and Trainer checks, including `canSchedule`, hidden actions and server refusal. Delete the obsolete wrappers once proven. |
| The `sessions` positional argument of `packageDraftForClient` is unused. | Check the current signature and every caller, including dialog tests, before removing a parameter. Preserve actual schedule validation. |
| Python `matching_schedule`, `renumber_purchase` and `used_credits` have test callers without an identified live caller. | Map assertions to live matching windows, locked renumbering and persisted credit results. Keep any needed test-only calculation in test support. |
| Five of 62 portal forwards lack an identified direct UI caller. They are `readSessionClient`, `reconcilePackageAction`, `readAssessmentHistory`, `readOriginalAssessmentPdfs` and `readOriginalAssessmentPdf`. | Check indirect dispatch, contracts, recovery and history before pruning a forward. Keep server operations and working recovery until separately proven obsolete. |
| `MAX_SOURCE_EXERCISE_VIDEO_BYTES`, `assessmentHistoryKey`, `originalPdfHistoryKey`, `reportHistoryKey` and `openReport` are used locally but have no identified external import. | Narrow exports where safe. Keep implementations used within their files. |
| Of 646 distinct CSS class selectors, 33 had no simple literal match. [#230](https://github.com/LimYouSheng/FitfinityReact/pull/230) and [#232](https://github.com/LimYouSheng/FitfinityReact/pull/232) removed corresponding markup for `report-history-head`, `report-history-row`, `strength-progress-export`, `strength-progress-share`, `package-progress-grid`, `package-progress-title` and `stats-grid`. | Review these seven selectors first. Preserve other selectors in the same rules, generated calendar and notification classes, absence assertions and screenshot baselines. |

Retain model-registration imports such as `runtime_grants.py`, the PDF subprocess entry point `assessment_pdf_worker.py`, historical migrations, legitimate compatibility reads and supported older recordings. A keyword search cannot establish that these are unused. Reconcile current build, CI and documentation references when code retires. Preserve dated evidence even if it mentions a removed path.
