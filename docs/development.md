# Continuous development guide

*Documentation review · 2 January 2027, 22:30 SGT*

[Staff CI](../.github/workflows/ci.yml) verifies PRs, main and manual runs. For a demo preview, download the [browser build artifact](deployment/workflows/index.md#staff-verification-and-downloadable-builds) from a successful full run. The last staff Pages site stays at its previous deployment. AWS coordination remains separately protected and opt-in. GitHub macOS WebKit gates provide the browser evidence. Keep 30-minute PWA view retention separate from the configured server session lifetime. Physical device and live email checks remain separate.

> **Guidance only, not a strict requirement.** These workflows are practical examples. [AGENTS](../AGENTS.md) owns engineering rules and action boundaries; this guide does not expand merge, deployment or provider authority.

**Where development left off:** read the [current task, evidence and ordered resume steps](../PROGRESS.md) before starting. Progress is the single current checkpoint; [Journey](journey.md#complete-journey) retains decisions and completed receipts.

Commands assume the repository root. GitHub is canonical; a checkout or attached ZIP is a revision snapshot. Establish its branch and revision before combining work.

## Fixed gym hours

- [Opening hours](../backend/app/opening-hours.json) are shared by the staff app and API. The current schedule is 05:00–midnight every day in Singapore time. No additional AWS settings or database migration are needed.
- Keep `weekly` keyed by the full English names Monday through Sunday. Each day takes one pair of zero-padded 24-hour strings in opening and closing order, or `null` for closed. Use `24:00` only as the closing boundary. Enter `00:00` in the end field to finish at midnight. See the [storage convention](architecture/database-schema.md#midnight-bookings). Overnight shifts, split hours and holiday overrides are outside this schedule.
- Copy that file unchanged to `src/opening-hours.json` in OneFitfinityWeb. Compare the two files before releasing. Both use fixed build inputs. Rebuild and release both projects when hours change.
- Check [hours tests](../backend/tests/test_opening_hours.py), client matching, first availability, the closing boundary and a closed day. Check that the website’s Home, About, footer and search data agree. Use test fixtures for examples and keep unconfirmed times out of published files.

## Recording conversion dependencies

The previous browser path passed the original container to sharing. The new path uses [Mediabunny 1.66.8](https://www.npmjs.com/package/mediabunny/v/1.66.8) and its [AAC encoder 1.66.8](https://www.npmjs.com/package/@mediabunny/aac-encoder/v/1.66.8). The encoder accepts Mediabunny ^1.0.0. Neither package declares a Node engine range. The Vite 8.3.8 requirement (^20.19.0 or >=22.12.0) stays unchanged. Local checks used Node 24.19.0, Linux Chromium and WebKit through Playwright 1.64.1. No Python, PostgreSQL, service image or OS target changes.

Compatible packets can be remuxed locally. Other video needs browser decoding and WebCodecs H.264 encoding. If native AAC encoding is unavailable, the optional worker uses WebAssembly. No fixed browser version guarantees installed codec support. An unsupported device can retain the original and explicitly deselect a failed conversion. Sharing requires a compatible device. No new service, external upload or data migration is involved. Rollback restores the prior browser export path and leaves stored media intact. Include [licenses and sources](../public/media-licenses.txt) for MPL 2.0 and the unmodified LGPL 2.1 or later FFmpeg component. Check physical devices, CSP worker support and the extra cached chunks before release.

## Choose a development workflow

| Way | Best suited to | Where work happens | How changes return |
| --- | --- | --- | --- |
| [1. Local VS Code](#1-local-development-with-vs-code) | Interactive editing, debugging and local browser checks | Your computer and task branch | Reviewed commit, push and draft PR |
| [2. Cloud Containers](#2-development-with-cloud-containers) | Repository investigation, implementation and isolated verification | Connected repository and managed workspace | Task branch and draft PR |
| [3. ZIP attached to chat](#3-development-through-a-zip-attached-to-chat) | Review when repository access is unavailable | Identified source snapshot | Reviewed patch integrated into a task branch, then normal CI |

All three routes converge on the same source review and verification process. A chat response or ZIP is not a deployment pipeline.

## What to read before changing code

Start with [AGENTS](../AGENTS.md), [North Star](../NORTH_STAR.md) and [Progress](../PROGRESS.md), then follow AGENTS' task directory.

- [Business rules](business-rules.md): current requirements; [API contracts](api-contract/index.md): the service operation matrix and detailed schemas; [Journey](journey.md): complete dated evidence.
- [Architecture](architecture/adr.md) and [diagrams](architecture/diagram.md): component responsibilities and test coverage.
- [Code owners](code-owners/index.md): feature and BR-to-module navigation.
- [Versions](versions.md): configured and locked dependencies, not deployed versions.
- [Runbook](runbook.md): routine operations, monitoring, incidents and dependencies.
- [Deployment](deployment/index.md): CloudShell setup, workflow explanations, configuration, recovery and infrastructure inventory.
- [Developer UAT](uat/developer.md) covers device, interruption and access checks. Use the [role checklists](uat/README.md) for everyday staff tasks.

## 1. Local development with VS Code

### Clone or refresh safely

Use approved GitHub authentication; never embed tokens in remote URLs. For a first checkout:

```bash
git clone https://github.com/LimYouSheng/FitfinityReact.git
cd FitfinityReact
git status --short
git remote -v
code .
```

Open the repository root with VS Code's Open Folder if `code` is unavailable. Inspect format-on-save changes and use the repository's existing lint/style conventions.

For an existing clean checkout, inspect branch, HEAD, remote and open PRs first. An example task branch flow is:

```bash
git fetch origin
git switch main
git pull --ff-only origin main
git switch -c fix/short-task-name
```

Use `feat/…` or `docs/…` as appropriate. Preserve unfamiliar edits, stashes, caches and failure evidence; do not reset or automatically stash them. Inspect divergence instead of rewriting history. Fitfinity uses the existing checkout and one active branch; additional worktrees or agents require a user request.

### Install and run

Use the current [setup reference](#development-setup) and [version inventory](versions.md), rather than old chat versions. Check the selected Node, npm, Python and Docker versions before setup:

```bash
node --version
npm --version
python3 --version
docker compose version
npm ci
npm run dev
```

`npm ci` installs reviewed locked dependencies; do not broadly update dependencies just to start. Reuse matching installations and browser caches. Python runs the FastAPI backend and verification/infrastructure tooling. Docker is required for isolated real-database verification.

Use the URL printed by Vite. Default local composition is demo; an API build must explicitly select its API origin and mode. A demo or static preview does not prove backend persistence. The subpath demo build uses `/FitfinityReact/`; root and Pages builds have separate checks. See [configuration](deployment/workflows/index.md#10-configuration) for API/test composition and feature switches.

Use VS Code and browser breakpoints to reproduce a problem. Record steps, expected/actual behavior, perceived delays and redacted evidence. Routine development and isolated tests require no production database or AWS credentials.

### Real API tests with disposable PostgreSQL

The commands below use a POSIX shell (macOS/Linux, or Windows with WSL2 plus Docker Desktop integration). Node24.15+ within major24 and a running Docker daemon/Compose are required. The database and Python runtime run in containers; a separate local Python install is not required for these two npm wrappers. Use the repository root, close any existing local API-test stack on ports4180/4181, and keep production credentials out of this session.

```bash
npm ci
docker info
npx playwright install --with-deps chromium webkit
npm run verify:backend
npm run test:api-browser
```

`verify:backend` creates its own Compose project with isolated PostgreSQL and S3-compatible storage, applies migrations and runs backend/infrastructure checks. `test:api-browser` first builds the API frontend, starts a separate isolated database/storage/API project, seeds synthetic identities and runs the browser suite. Each wrapper removes its own containers and volumes on completion, including normal test failure; these are not servers to leave running for manual use. After abrupt process termination, inspect `docker compose ls` and remove only the specific abandoned test project, never another developer's project. A focused command such as `npm run test:api-browser -- tests-api/staff.spec.js --workers=1` is useful for diagnosis but is not full-suite acceptance.

The suites use real FastAPI, migrations, PostgreSQL, JWT verification, cookies, CSRF and storage IO. Cognito/invitation delivery is substituted locally. They never use RDS, production PostgreSQL or paid AWS services. Browser downloads/container registries still require network access; preserve proxy/CA trust in Cloud Containers rather than disabling TLS. On Windows, run these wrappers inside WSL2 because they use POSIX process/user IDs.

### Manual browser session with the isolated API

Use a dedicated project name and the existing browser harness; it serves the built frontend and real API together. This test database is disposable, not a durable development database. Ports4180 and4181 must be free; do not run the automated API suite simultaneously.

```bash
npm run build:api-test
export FITFINITY_BROWSER_UID="$(id -u)"
export FITFINITY_BROWSER_GID="$(id -g)"
docker compose -p fitfinity-manual-api -f backend/compose.yaml -f backend/compose.browser.yaml --profile test --profile browser up -d --build --wait browser-api
curl --fail http://127.0.0.1:4180/health/ready
curl --fail -H 'X-Fitfinity-Browser-Worker: 0' http://127.0.0.1:4180/auth/policy
```

The user/group exports let the container read your mounted checkout without changing file permissions. The harness deliberately requires a bounded worker header, including for frontend files. A normal browser opened directly at the address receives400; it does not mean the database failed. On a computer with a graphical desktop and installed Playwright Chromium, open this dedicated browser context so every request carries the same isolated worker identity:

```bash
node --input-type=module <<'JS'
import { chromium } from '@playwright/test'
const browser = await chromium.launch({ headless: false })
const context = await browser.newContext({
  extraHTTPHeaders: { 'X-Fitfinity-Browser-Worker': '0' },
})
const page = await context.newPage()
await page.goto('http://127.0.0.1:4180')
await new Promise(resolve => browser.on('disconnected', resolve))
JS
```

Synthetic sign-in: `owner@example.test`, `admin@example.test` or `trainer@example.test`; password `browser-test-password-only`; authenticator code `123456`. These are local fixture identities, not usable Cognito/customer credentials. Use Owner for Admin management. Writes survive browser reload while that API process/database is running. The fixture creates fresh migrated/seeded databases at startup; an API restart or teardown is not a way to retain manual-test data. Invitations/recovery use local substitutes, so this does not accept email delivery, real Cognito or physical devices.

Worker databases live for the API process lifetime, not for one Playwright invocation. Before rerunning write scenarios against a manually retained server, restart only that owned synthetic API service so fixtures begin from freshly seeded databases; otherwise earlier successful writes can invalidate initial-state assertions. Prefer the disposable `test:api-browser` wrapper for complete runs.

This is a built frontend, not Vite hot reload: rebuild with `npm run build:api-test` after UI changes and open a fresh context to avoid a retained service-worker build. Restart the owned API service after backend changes, understanding that its synthetic data will be recreated. Inspect errors with `docker compose -p fitfinity-manual-api -f backend/compose.yaml -f backend/compose.browser.yaml --profile test --profile browser logs browser-api`. Close the browser and remove only this test stack when finished:

```bash
docker compose -p fitfinity-manual-api -f backend/compose.yaml -f backend/compose.browser.yaml --profile test --profile browser down --volumes --remove-orphans
```

Cloud Containers may reuse an inspected, dependency-matching test image through `FITFINITY_BROWSER_BACKEND_IMAGE` and an inspected browser image through `FITFINITY_BROWSER_RUNNER_IMAGE`; those are environment-specific accelerators, not prerequisites or production images. The published commands above use the checked-in Docker build. Do not copy another environment's image name without verifying its inputs.

### Persistent local backend — a different workflow

For database/backend development with records retained across restarts, the base Compose file owns a named local PostgreSQL volume and a one-shot migration service:

```bash
docker compose -p fitfinity-local -f backend/compose.yaml up -d --build --wait api
curl --fail http://127.0.0.1:8080/health/live
curl --fail http://127.0.0.1:8080/health/ready
docker compose -p fitfinity-local -f backend/compose.yaml logs api migrate
docker compose -p fitfinity-local -f backend/compose.yaml down
```

The dependency chain starts `db`, completes `alembic upgrade head`, then starts `api`. Plain `down` retains this project's `dev-postgres` volume; adding `--volumes` deliberately deletes those local records. No database port is exposed on the host. Authentication is disabled by default and this stack has no synthetic staff seed or local identity substitute: successful health checks do **not** enable interactive staff workflows. Use the isolated browser workflow above for those. Real Cognito configuration requires its separately reviewed configuration/authority; do not point local tests at production. The base `api`/`migrate` services build the runtime stage, which compiles the checksum-pinned Lambda adapter source with its locked dependencies in a Rust build stage; the isolated test stage intentionally does not. AWS runtime builds target linux/amd64; the native source recipe also selects aarch64 musl on arm64 hosts (not verified by the current CI). Builds require access to Docker Hub, GitHub source downloads, Rust distribution servers and crates.io. The Rust compiler is not installed in the final application image.

### Iterate and verify

Edit the existing owning module and meaningful affected tests. Run focused checks from the [command reference](#verification-commands), then applicable full gates. Trace permission, persistence, stale/conflicting requests and interrupted writes through the authoritative backend boundary. For new writes, exercise UI save and reload or fresh-login persistence against isolated Docker PostgreSQL, with foreign-record and unauthorized cases.

Install matching Playwright browsers/system dependencies when needed; do not upgrade the package just to obtain an executable. Fitfinity permits Codex browser preparation and Playwright execution. Simulator tests establish frontend contracts; real API tests exercise FastAPI, migrations, PostgreSQL and protected storage with a synthetic Cognito provider. Real Cognito, physical devices and deployed AWS acceptance remain separate.

## 2. Development with Cloud Containers

Connect the intended repository/account and verify workspace readiness, branch, HEAD, working tree, remote main, open PRs and CI. A reused workspace may contain unfinished work. Follow its runtime instructions and network/CA policy; check credential presence without printing values.

A useful task prompt supplies:

```text
Repository and branch/revision:
Goal or reproducible bug:
Expected behavior and relevant BR IDs:
Observed behavior and redacted evidence:
Scope and work to preserve:
Deliverable: reviewed change and draft PR
Test boundary: isolated Docker PostgreSQL; no production/provider actions
```

Ask the agent to inspect the owning code, implement a coherent change, verify it, update the owning documents and publish a draft PR. Existing source-merge authority applies only after exact-head gates and GitHub requirements. AWS image publication, deployment and real provider actions require separate authority.

Use managed credentials and scoped connections. Do not paste secrets/customer data into chat, source, screenshots or archives. An access error does not justify replacing injected credentials, bypassing network policy or disabling TLS. If Docker or trust is unavailable, record the blocker; SQLite and simulator tests do not substitute for required PostgreSQL evidence.

Inspect the exact pushed head and its CI. Preserve the first failure, diagnose its cause and keep assertions, inventories and budgets intact. At a pause, record branch/HEAD, PR/run links, performed checks, blockers and the next action. Do not imply unattended monitoring after the turn ends.

## 3. Development through a ZIP attached to chat

### Prepare an identifiable source snapshot

Prefer a clean committed revision. Inspect tracked paths for secrets and customer data before packaging; Git archive is not a privacy scrubber and includes tracked dotfiles.

```bash
git status --short
git rev-parse HEAD
git ls-files
git archive --format=zip --output=../fitfinity-source.zip HEAD
```

Record the full source SHA and archive checksum: `shasum -a 256 ../fitfinity-source.zip` on macOS or `sha256sum ../fitfinity-source.zip` on Linux. Name the archive by task/revision where practical. `git archive HEAD` excludes uncommitted changes; supply a reviewed patch with its baseline if those changes matter.

Include required source, manifests/locks, workflows, AGENTS, docs and tests. Exclude credentials, `.env` files, customer/provider exports, `.git`, dependencies, build output, caches and unrelated logs. Tracked sensitive files require removal from the delivery and exposure remediation; `.gitignore` does not remove tracked files.

Attach the archive with repository, branch, full SHA, checksum, task and expected outcome. State whether repository/tool access is available. Archive-only work cannot establish remote GitHub status or claim a push.

### Review the returned changes

Request a changed-file summary, patch or complete changed files, test evidence, limitations and baseline. Inspect archive paths before extraction; reject traversal, unsafe symlinks and case collisions. Extract into an isolated directory, never blindly over the active checkout.

Integrate into a branch matching the supplied baseline. Review deletions/configuration carefully and use `git apply --check` before applying a returned patch. Reconcile intervening changes explicitly; do not force mismatched patches. Restore local secrets through secure setup.

Run affected checks on the integrated bytes and use the normal PR process. Snapshot test reports do not replace final-head CI. Fitfinity has no documented guarded installer delivery workflow; do not run an unreviewed bundled installer script.

## GitHub publishing and what CI does

### Review, commit and push

Inspect the diff and stage only intended files, replacing these example paths and branch:

```bash
git status --short
git diff
git diff --check
git add path/to/changed-file path/to/related-test
git diff --cached
git commit -m "Describe the concrete change"
git push -u origin fix/short-task-name
```

Open/update a draft PR against main. Keep the title/body aligned with the final scope and report meaningful validation and remaining acceptance. Do not force-push or push directly to main. Fetch and inspect upstream changes; if needed, merge main into the branch, resolve conflicts in owning files and verify the resulting head.

Dependent draft PRs may target an unmerged task branch with exact ancestry recorded. The current PR workflow filters for base `main`, so a stacked PR may have no automatic checks until retargeted. After its dependency merges, reconcile with main, retarget and require complete checks for the final head; dependency CI is not child acceptance.

### Expected Actions behavior

| Action | Expected behavior | What it does not establish |
| --- | --- | --- |
| PR opened/updated against main | Reusable verification runs frontend, backend and API-browser gates. Full runs retain all three browser builds for download | Merge, AWS publication or deployment |
| Frontend gate | Locked npm audit, lint/verifier regressions, units, builds, PWA/simulator browsers and source health | Real database or provider acceptance |
| Backend gate | Container, isolated PostgreSQL/storage and offline infrastructure verification | AWS infrastructure execution |
| API-browser gate | Five real-API shards plus the three-device master walkthrough. The aggregate requires each discovered case exactly once | Real Cognito, physical-device or live AWS acceptance |
| Authorized source merge | Fresh main verification can queue the separately protected AWS coordinator | Lambda updated or production accepted |
| Manual AWS image workflow | Exact main revision, fresh verification and existing release/approval gates | Automatic runtime deployment; dispatch still needs authority |
| Manual AWS rollout step | Authenticates a completed full verification run for the current main SHA and CodeQL, then validates the selected target and reviewed action | Live operation or health until the corresponding protected receipt succeeds |
| Dependabot generation | Grouped version proposals; security proposals may arrive separately | A patch merged or deployed |

[Workflows](../.github/workflows) own executable behavior; the [Deployment](deployment/workflows/index.md#6-deployments-and-rollback) owns release procedures. API-browser evidence includes browser-process diagnostics (`pw:browser`) and PDF readiness timing annotations. Direct real-API fixture requests use `tests-api/fixtures.js`’s `apiRequest` (including negative-status checks), while intercepted requests use `fetchRoute`, to close pooled test connections. Real loopback socket tests and a direct-call source guard enforce that lifecycle; browser-originated traffic is unchanged. Preserve original failing logs/traces and distinguish failed, cancelled, queued and approval-blocked jobs. A green update-generation job is not application CI. Keep a PR draft until ready; all three required gates and GitHub requirements must pass for the exact final head before the authorized source merge. Verify main separately; deployment/provider acceptance remains separate again.

## Current engineering expectations

[AGENTS](../AGENTS.md) remains the rules authority. Use existing owners, preserve business invariants and unknown work, keep verification strict and report implemented/tested/merged/deployed/accepted states accurately. Update the unique owning document rather than copying its rules here. Preserve stable BR IDs and their code-owner mappings, the full Journey and milestone roadmap.

Dependency updates follow the [runbook](runbook.md#3-dependency-maintenance-and-dependabot). Run `npm run versions:refresh` after a locked install when inventory inputs change, review the [generated inventory](versions.md), then run `npm run verify:dependencies`. The consistency gate checks generated inventory. Review explanations and deployed state separately. Do not use `npm audit fix --force` as routine setup.

## Development setup

Use Node24.15.0 or newer within major24, Python3.12, Git and Docker Compose. `.nvmrc` owns the selected Node major for local `nvm use` and every setup-node workflow; `package.json` engines owns the supported patch floor. `npm run verify:dependencies` checks the actual runtime against every locked npm engine requirement. Install frontend dependencies with `npm ci` from the reviewed lockfile; reuse matching dependencies, prepared images and Playwright caches during routine work. Backend versions and hashes are owned by `backend/pyproject.toml`, its requirements files and `backend/Dockerfile`.

`npm run dev` starts Vite; `npm run build` creates `dist/`; `npm run preview` serves it locally. `npm run build:pages-test` creates the `/FitfinityReact/` demo export. Local ports are not public preview URLs.

## Engineering preflight

Run `node scripts/preflight.mjs` from the repository root with project dependencies installed and Python 3 available. Refresh `origin/main` first. Preflight checks the full branch diff and uncommitted files against the hosted screenshot policy. UI changes and uncertain scope run all 1,530 strict screenshot checks. Regression contributes 414 checks and each Oracle theme contributes 558. GitHub Actions runs the three suites in parallel. Eligible infrastructure-only changes skip rendering. A focused screenshot pass is insufficient for publication, since menus and headings also appear in loading states and behind dialogs.

Preflight compares the actual workflow job matrix with the release verifier, checks dependencies, lint, code health and quality guards, and checks Vitest discovery against the result verifier. Run the affected suites separately. Discovery alone says nothing about whether the tests pass.

For a clean, reviewed task branch, use `node scripts/preflight.mjs && git push --set-upstream origin HEAD` to stop publication on any failed check. This leaves existing Git hooks intact. Review the branch name and complete diff first. Keep unrelated work separate and never push directly to main.

`npm run test:api-browser` builds and verifies the portal automatically. For direct wrapper runs, use `npm run build:api-test` after input changes. The ignored receipt in `work/api-build-receipt.json` binds source and output bytes. A missing or stale receipt stops the browser wrapper before Docker starts.

Run `node scripts/run-report.mjs RUN_ID` with GitHub CLI read access to inspect the latest attempt. The report checks job ownership and completeness for up to 100 jobs and flags failed or unfinished steps. For AWS it distinguishes eligibility and a completed coordinator. Compare logs, source, image, health and final receipts before deciding on recovery. The command makes no changes.

## Verification commands

| Command | Scope |
| --- | --- |
| `npm run verify:lint` / `verify:health` | Semantic lint, source ownership, API documentation and notification coverage |
| `npm run verify:quality-checker` / `verify:health-checker` | Verifier regressions |
| `npm test -- --reporter=verbose` | Frontend units; append a real test path for focused work |
| `node scripts/api-reference.mjs` | Compare named services, notification routes and generated API tables with source |
| `npm run verify:assessments` | Assessment form parity |
| `npm run verify:backend` | Full backend against isolated Docker PostgreSQL and S3-compatible storage, including offline infrastructure checks |
| `npm run verify:infrastructure` | Offline infrastructure checks alone |
| `CI=true npm run test:e2e -- --reporter=list` | Root/Pages/API-fixture builds, PWA and simulator browser suite |
| `npm run test:master` | Stateful Owner and Trainer walkthrough on desktop Chromium, phone WebKit and tablet WebKit with isolated services |
| `npm run test:api-browser` | Real frontend/FastAPI/migrations/PostgreSQL and protected-media browser suite |

The [full-suite diagram](architecture/diagram.md#full-verification-suite) explains existing test scopes and planned mutation, performance, security, telemetry and operational verification. Planned suites have no executable command here until implemented.

CI runs five real-API shards in parallel. Each shard runs desktop, phone and tablet in sequence against its own backend and temporary storage. Playwright uses one worker in **tablet shards 1, 2 and 5** to avoid competing WebKit renders during the purchase, client onboarding, connected session and Trainer form journeys. The other twelve partitions use two. Keep concurrent actions inside each journey intact. The [execution and report checks](../scripts/verify-api-shards.mjs) enforce the worker count on every partition. Device and worker identity select a database. Each journey retains its state through fresh sign-ins and simultaneous edits.

The discovery check compares all fifteen partitions with the complete 756-case inventory. Each device includes the [Owner and Admin verification paths](../tests-api/managed-admin-email.spec.js) for an Owner-initiated email change. The runner validates each device’s worker count before merging reports. The `verify / api-browser` gate checks the recorded `workersByProject` values and requires every case to pass exactly once across five successful shards. Missing, duplicated, skipped, retried or failed cases fail the gate.

The [workflow](../.github/workflows/verify.yml) calls `npm run test:api-browser` with `-- --shard=1/5 --reporter=list,json` through `-- --shard=5/5 --reporter=list,json` and sets `PLAYWRIGHT_JSON_OUTPUT_FILE` for each result. During staff cleanup, run browsers on GitHub. Use `--list` for local discovery. Compare both the longest job and total runner time with the [four-shard baseline](journey.md#five-api-browser-shards). Check the actual file placement as coverage grows, especially for the serial tablet groups. GitHub allows 60 minutes per simulator profile and backend group, 20 minutes each for quality, units, browser build, the master walkthrough and each API shard, and five minutes per aggregate gate. These limits are distinct from test and database timeouts.

For a failed tablet API case, open the shard’s trace ZIP for action history, DOM snapshots, sources and network activity. The result directory also holds the failure screenshot. The tablet API project omits continuous trace filmstrips to reduce WebKit rendering work. The master walkthrough, frontend profiles and strict visual suites keep their existing capture settings.

For invited staff, use [the shared password step](../tests/invitation-password.js). Wait for the Choose a new password heading to be visible and focused before filling either field. Verify both entries before pressing Continue once. Keep the caller’s authenticator checks. If a setup key is missing, inspect the preceding screen and whether a challenge request was sent. Keep passwords and setup keys out of reports.

The separate [master regression](../tests-api/master.walkthrough.js) runs with application verification. Run `npm run test:master` with Docker and local Chromium and WebKit installed. It builds the API test client and runs one worker with a separate database per device. Each device keeps the same records through sign-out, Trainer onboarding, the second purchase and signing. The browser uses the real API, migrations, PostgreSQL and local object storage. Cognito, outgoing mail and camera input are synthetic. The [master browser configuration](../playwright.master.config.js) uses Chromium virtual camera and microphone devices through the browser capture API. The app records, processes and uploads the clip. The OS share boundary captures the files handed off for byte comparisons. Chromium must save and reopen the real encoded clip with captions and audible sound. Browsers without a recorder must explain the limitation and still accept a saved clip through Attach. The Owner reschedules through the session editor. The separate stale command must still be rejected. The [interaction checks](../tests-api/masterInteractions.js) exercise browser Back, Stay, Cancel, Forward and Close, then compare the exact inbox receipt before and after closing. The Trainer edits a plan through a browser offline interval, cancels the save and reopens it. Rapid mouse or touch presses must produce only one write per operation for the Owner profile, booking, form import, plan, signature and completion. The scenario verifies durable state after reload, one credit used, one completion email and one pay entry. [Concurrent editing](../tests-api/masterConcurrency.js) signs the original Owner back in using an independent browser context while the Trainer stays signed in. One check holds the Trainer confirmation open during an Owner save. The second submits different summaries together. A stale review can stop before writing or the server can reject a competing write with HTTP 409. Only one version advance per round is valid. Check the losing draft before Cancel, then verify both screens and both authorized reads against the winner. These edits cannot use credits or create signatures. [Developer UAT](uat/developer.md#owner-and-trainer-walkthrough) still covers real mail, device capture and sharing.

The [Owner profile step](../tests-api/master.walkthrough.js) registers the POST listener before the repeat press. Verify the response, unchanged Owner ID and email, one version increase and every edited field before reload. Match the exact heading on both sides of reload and compare a fresh profile read with the committed response. The original and edited names differ only in capitalization, so a case-insensitive heading alone can pass before the write starts.

On the fresh database the Owner first verifies 49 active starter entries before creating any synthetic exercise. The Trainer opens the exercise picker with a blank search. Before typing, the master test checks that the menu and first library choice are in view and compares all displayed first-page names with the active catalogue API. It searches for a starter beyond the first page, selects the new library exercise, adds a custom exercise, saves the plan and checks the names again after reload. The Owner creates a synthetic library entry in this journey. These checks do not establish that a deployed database contains exercises.

The `master-regression` job is separate from the 756 API cases. The API aggregate requires all five shards and the master job. [Report validation](../scripts/verify-master.mjs) rejects missing or reordered checkpoints, incomplete devices, skips, retries and extra cases. CI retains the log, JSON and any failure traces for 14 days under `fitfinity-master-<run>-<attempt>`. The same application scope and verified baseline rules apply. An earlier baseline without this job cannot attest to it.

Linux API-browser preparation uses [prepare-browser-apt.py](../scripts/prepare-browser-apt.py) to select one ready HTTPS Ubuntu archive. Bounded probes validate signed metadata for the configured suites and a package-index checksum before writing a direct archive URI. Original suites, components, signing-key bindings and separate security sources remain unchanged; ordinary APT still verifies release validity and package hashes. If no approved archive passes, preparation fails without changing sources. This avoids keeping an unreachable mirror in subsequent index/package queues; readiness does not guarantee later network availability.

CI runs quality checks, frontend units, browser builds, backend checks, infrastructure checks, three backend test groups and five API shards in parallel. Frontend units, the shared browser build, API shards and the master walkthrough use `ubuntu-24.04`. Desktop Chromium, phone WebKit and tablet WebKit each run 376 cases with one browser worker on `macos-15`. Each profile verifies the commit of the shared build before testing its root, Pages and API fixtures. Quality and backend jobs use `ubuntu-latest`. The aggregate checks require complete evidence from their dependencies.

Backend ownership is explicit in [test-groups.json](../backend/scripts/test-groups.json): identity/clients, scheduling/packages and records/platform. Each group discovers the complete 1,814-case inventory before selecting whole files, owns separate Docker PostgreSQL/storage and retains setup/call/teardown outcomes. New/unassigned or duplicate files fail. Backend source checks also collect all cases in two fresh processes and require identical stable IDs; random scenario data must not make case identities vary between shards. The [group verifier](../scripts/verify-ci-groups.mjs) checks complete identity coverage and successful dependencies under the unchanged frontend/backend gate names; missing, duplicated, failed, skipped or wrong-source backend receipts are rejected. Local full-suite commands remain available. `FITFINITY_TEST_GROUP=<group> FITFINITY_BACKEND_RECEIPT=/absolute/path/report.json node scripts/verify-backend.mjs` selects a diagnostic group; it is not complete acceptance.

Browser jobs consume one build artifact bound to the current source SHA and run attempt. Browser and backend jobs retain disk/process or Docker resource snapshots around execution. This is diagnostic evidence, not a latency or memory-peak benchmark. Automatic one/two-case runtime recycling is not enabled: restart frequency must follow measured PostgreSQL/browser lifecycle needs, and restarting hundreds of processes adds overhead. Revisit measured growth/leaks before selecting a batch size; preserve complete transaction/race/restart scenarios and cleanup.

The real-API cache scenarios partition own profile, each client tab, and Trainer/session views while retaining every first-page record. They assert no transient shimmers, repeat reads or document reloads. Sign-in helpers synchronize the initial preparation lifecycle before checking Dashboard; an already cached session is verified by its rendered identity, not an expected network request. Scenario deadlines remain unchanged.

Required CI and evidence rules belong to [AGENTS](../AGENTS.md#verify-and-publish). Test inventories are defined by the verifiers, not historical counts in documentation.

Browser media compatibility is a feature-specific acceptance question under the [coverage matrix](#browser-testing-coverage), not a blanket browser support guarantee. Conversion depends on recording APIs and input codecs, with explicit original-file fallback. Actual Samsung/iPad capture and audio playback still require physical UAT. Browser preparation uses no microphone permission; it processes audio already present in the selected clip.

Dependency updates: run `npm ci`, then `npm run versions:refresh` and review `docs/versions.md`; `npm run verify:dependencies` is the read-only CI/local gate. It validates Python manifest/runtime/test pins, Node/Action/Compose consistency, React pairing, browser metadata and the security override before checking generated inventory. Refresh is not permission to accept a version change or rewrite a security/resource guard. The generator requires the lock-matching installed Playwright package.

For failed/queued CI, follow the [CI diagnosis skill](../.agents/skills/fitfinity-ci-diagnosis/SKILL.md) for exact-run evidence and bounded experiments; this document remains the setup/command owner.


### Staff navigation migration

[API navigation](../tests-api/navigation.spec.js) runs against the API-mode frontend, FastAPI and isolated PostgreSQL with the local identity provider. Each test signs in through the UI, completes MFA and checks the role and account returned by `/me`. The expected menu comes from the test, independently of the app’s menu. No demo identity switch, saved login or route substitute sets up these cases.

The API suite owns the [route checks](../tests-api/navigation-journeys.js) and [history checks](../tests-api/navigation-history.js). It verifies the signed-in identity and waits for the portal to finish loading before each journey. The table maps the [retired demo cases](journey.md#retiring-the-duplicate-navigation-runs) to the current tests per device. Both suites use the same desktop Chromium, phone WebKit and tablet WebKit profiles. The navigation tests now run on the API suite’s Ubuntu runners. The remaining frontend cases still run on macOS.

| Journey | Retired demo | Current API | What must hold |
| --- | ---: | ---: | --- |
| Owner and Trainer navigation | 15 | 15 | All ten Owner and five Trainer destinations. Reopening the same route preserves history depth. Back, native Forward, swipe, Messages and Home restore the right screen without horizontal overflow. |
| Admin navigation | 0 | 9 | All nine destinations across the seeded roles. The account with the remuneration grant can open pay. Admin management stays hidden. |
| Restricted Admin | 0 | 1 | Remuneration stays hidden without the grant. Profile and Messages remain reachable. |
| Change Password | 1 | 3 | A swipe returns each role to its own profile. Back returns to Dashboard. |
| Cancel creation | 3 | 3 | Content, Packages and Exercise Library restore the list without an extra history entry. Package and exercise controls keep their positions. |
| Unsaved content | 1 | 1 | Stay preserves the title. Leave discards it and returns once. |
| Closed pay cycle | 2 | 2 | Owner and Trainer open one of 22 completed sessions. After reload, browser Back, the Back button, Forward and swipe restore the session, expanded groups, visible amounts and correct parent. Only the Owner can see the Trainer table. |
| Client history | 1 | 1 | A name change arrives during the swipe. Return to page two of three and then to the original client search. |
| Assigned Clients | 1 | 1 | Open the client from a Trainer profile. Swipe back to the selected tab and search, then to Trainers. |
| Renewal message | 1 | 1 | Change the calendar month and open a renewal. The first swipe closes the popup. The next restores the chosen month. |
| Calendar day | 1 | 1 | Close a booked day by swiping, reopen it and select a session. Swipe back to the same day with no dialog left open. |
| **M4 navigation** | **26** | **38** | **114 API runs across three devices cover all 78 retired journeys plus 36 additional checks.** |

Three more [profile journeys](../tests-api/navigation-profiles.js) run on each device alongside the [macOS profile scenarios](../tests/m3-profile-navigation.spec.js). Each checks the active label, selected button, mobile menu closure and viewport bounds. All use the [independent tab lists](../tests/profile-tabs.js).

| Profile | Required behaviour on each device |
| --- | --- |
| Owner viewing a client | Visit all six sections. Save starts disabled and becomes available after editing the email. Back opens the warning. Stay keeps the edit. Cancel discards it. Package opens and the stored email, client and person versions remain unchanged. |
| Owner viewing a Trainer | Verify the complete tab list including Security. Visit Permissions, Availability and Assigned Clients, verify the linked client, open the frequency filter, check All frequencies and all seven weekly choices, then return to Overview. |
| Trainer viewing their own profile | Check the signed-in greeting and Trainer name. Verify the three personal sections and absence of Assigned Clients. Open Clients, search for the assigned person and keep that result after filtering for Individual. |

The [API sidebar and staff suite](../tests-api/staff-shell.spec.js) also runs eight journeys per device. The [sidebar checks](../tests/sidebar-interactions.js) and [staff checks](../tests/staff-navigation.js) are shared with the [macOS sidebar](../tests/m4-sidebar-sections.spec.js) and [macOS account](../tests/m4-staff-acceptance.spec.js) suites. The API tests use normal sign-in and sign-out in the same browser, including the account changes. They read the signed-in staff identity from `/me`. No API response is replaced.

| Journey | What must hold |
| --- | --- |
| Drawer scrolling | Keep the profile fixed, allow sidebar scrolling, restore the page offset and release the lock at desktop width. |
| Categories | Start collapsed and show at most one expanded section. |
| Width boundary | Keep the correct targets and pointer behaviour at 780 and 781 pixels in both directions. |
| Role change | Messages reveals System. Signing in as a Trainer clears the previous expansion and hides Management. |
| Keyboard | Enter and Space toggle sections. Forward and reverse Tab skip hidden links. Keep Option-Tab on macOS WebKit. |
| Delayed image | Deliver the actual logo between pointer down and up. Verify stable geometry and successful navigation. Only this case blocks service workers. |
| Owner profile | Compare the saved Owner details, cancel editing and verify one Back event to Clients, Forward and no horizontal overflow. |
| Restricted profile | Open Content and an unknown route. After a Trainer signs in, the API must refuse the Owner profile with HTTP 403. Verify the unavailable heading, the exact staff message, absence of General Information and both URLs. My Profile must open the Trainer’s own record. |

All eleven macOS cases per profile use [the staff bundle and controlled HTTP](../tests/navigation-api-fixture.js). Sign in as the Owner and complete the authenticator step. For a role change, sign out before switching the server fixture to the assigned Trainer, then sign in again. Use the Owner’s synthetic directory with one Trainer and one client. An empty exercise catalogue supports the breakpoint check. The controlled client cancellation must send no personal-details write and leave the directory record unchanged. The matching isolated API test checks server records.

The [quality check](../scripts/verify-quality.test.mjs) compares the eleven frontend titles, 41 API navigation titles and eight API sidebar and staff titles per profile against lists independent of both the portal and the tests. Replacing a journey across all three devices fails even when the totals stay the same. The [shared inventory check](../scripts/verify-api-shards.mjs) requires the same scenario on each device in complete discovery, even if a substitution would leave every total unchanged. Each aggregate then matches the actual results to those identities. A partial shard is checked against the complete set during aggregation. Test discovery alone does not establish a passing run.

The [browser seed](../backend/tests/browser_server.py) uses the two-session template for eleven historical purchases per device. The 22 separate bookings fall in the cycle ending 15 September 2020. Each has signed completion evidence and a credit debit. The API refresh case saves through the versioned personal details endpoint, advances the test clock beyond the five-minute cache interval and verifies the updated server record. A separate client supplies the assigned profile, renewal and booked day. The API calendar uses the server’s Singapore date. In December, choose the previous month to stay within the allowed year.

### Admin account migration

All thirteen [macOS Admin cases](../tests/admin-access.spec.js) use the staff build with controlled HTTP. Keep the seven recovery, role and creation cases alongside the six below. The [API suite](../tests-api/admin-accounts.spec.js) runs the six journeys against FastAPI and PostgreSQL with synthetic invitations. The [inventory check](../scripts/verify-quality.test.mjs) verifies all thirteen frontend and six API titles on each device.

| Original case | Additional API evidence |
| --- | --- |
| Owner creates Admin through System | Complete the [invitation](../tests-api/invited-account.js) and verify the new account. The Admin cannot view rates, Admin navigation or remuneration. Create a Trainer without sending rates. Check the Admin receives neither rate and the Owner sees the stored defaults in cents. |
| Required fields and dismissal | Verify Continue, touch or mouse, keyboard, dropdown, date, Back, Stay and Leave. No creation request may be sent. Compare the complete Admin list before and after. |
| Trainer opens a direct URL | Check both `owner-profile/create-admin` and `admins/new`. Require Page unavailable, the staff build’s exact message, no form and HTTP 403 for the Admin directory. |
| My Profile and Back | Complete the invitation. From an existing Trainer, open the new Admin’s own profile, reload and return to the same Trainer and URL. Confirm the signed-in account is unchanged. |
| Browser without `randomUUID` | Keep `getRandomValues` available. Check the request ID and stored Admin ID, released submit button, closed popup and one active record after reload. |
| Duplicate name on page two | The [seed](../backend/tests/browser_server.py) has five `ack` scopes on three devices before Acm Operations. A fixed ID places the older namesake after the new one. Require the new email outlined on row six and the original on row seven. Check both records using the server’s located page. |

Both suites check “This workflow is not available yet.” for denied routes and keep [shared interactions](../tests/admin-interactions.js) on the current staff origin. On macOS, sign out of the Owner account before signing in with the created Admin identity. Verify the Trainer creation request omits rates and the restricted response contains neither pay field. Verify default pay against PostgreSQL in the API suite. The duplicate-name scenario keeps an inactive row and checks the returned order, selected page and highlighted email.

### Trainer onboarding on macOS

The [twelve macOS cases](../tests/m3-trainer-onboarding.spec.js) run on the staff build with [controlled HTTP](../tests/auth-api-fixture.js). Use the test server’s own origin for every navigation, including the shared relative URLs. Sign the Owner in with MFA. Fail on any page error. Check each stage on desktop, phone and tablet. The [title inventory](../scripts/verify-quality.test.mjs) requires every case on all three profiles.

- For each unsaved form, compare the directory and check for unexpected requests, receipts, invitations or messages. A rejected duplicate must leave the same data after one request. The corrected submission must produce a single receipt.
- For a successful confirmation, require one active Trainer waiting for first sign-in. Check each person’s inbox through their own session. The Owner has zero unread messages in this fixture. Sign out, complete the invitation and MFA and require one unread welcome for the new Trainer.
- Check the selected Sunday time and Trainer in the client request. Verify the new client and purchase reference that Trainer. Sign in as the Trainer and check their profile controls and client list. The other Trainer’s client must be absent.

The [shared step check](../tests/onboarding-step.js) measures Back and Continue in the same layout on the Trainer and client forms. Require a single submit button beside Back, positive dimensions, no overlap and bottom edges within two pixels. A matching response can move the entire row between separate reads.

The macOS fixtures supply controlled responses. The real API cases below check database writes, recipient selection, matching, access and bookings independently. Keep both suites and the [interrupted invitation cases](../tests/m6-trainer-creation.spec.js).

### Trainer creation before confirmation

All twelve [original cases](../tests/m3-trainer-onboarding.spec.js) still run on macOS. The [API draft suite](../tests-api/trainer-drafts.spec.js) uses the [same interactions](../tests/trainer-onboarding.js) after an Owner signs in with MFA against the isolated server. For each device and case, compare the viewer and stored Trainers before and after. Observe the real requests and fail on any Trainer creation attempt or page error.

| Original form step | Expected result on desktop, phone and tablet |
| --- | --- |
| General Information and Training & Rates | Check the required markers, qualification layout, invalid values, phone prefix, default rates, review step controls and page width. |
| Reset and Back | Remove an availability block and return through the earlier steps. Keep the time values, rate, name and permissions. |
| Time blocks | Reject overlaps and unfinished days. Accept adjacent blocks and check the complete time fields, picker hit areas and button alignment. |
| Close and Leave | Check taps or mouse clicks, the dropdown, date picker, keyboard and outside dismissal. Stay keeps the name. Leave returns to Trainers. |
| Edit email in review | Block an empty email. Show the corrected address and keep Sunday availability. |
| Edit availability in review | Require Add Time for a selected day. Keep both days and the two reviewed permission values. |
| Long qualifications | Wrap text without horizontal overflow. Check each Edit button and retain both entries on Stay. |

### Trainer creation and first sign-in

The [API creation suite](../tests-api/trainer-creation.spec.js) and [macOS onboarding suite](../tests/m3-trainer-onboarding.spec.js) use the same [review and confirmation steps](../tests/trainer-confirmation.js). On desktop, phone and tablet, sign in as the Owner, submit through the form and check the spinner, banner, highlighted row and opened profile. Match the successful response to the request receipt and one active Trainer awaiting first sign-in. Verify the Sunday hours and every other Trainer’s unchanged record. The server uses isolated PostgreSQL and a synthetic invitation provider.

| Original case | Independent staff API evidence |
| --- | --- |
| Confirm, cancel and retry | Cancel keeps Review & Confirm open. No creation request or directory change precedes the single confirmed save. |
| Profile, rates and messages | Check the Malaysian phone number, birthday, both rates, seven stored permission values and availability after opening the profile. Reload it. The Owner’s copy is read and the unread count is unchanged. Complete the invitation and MFA. Verify the linked Trainer identity, cleared first sign-in flag and separate unread welcome. |
| Duplicate email | Submit the uppercase address of an existing Trainer. Require the conflict response, one banner and no inline duplicate. Check the directory before correcting only the email. Save once and preserve the original Trainer. |
| Review edits | Check all four summary sections. Edit the rate and turn off Manage Schedules. Verify no early submission, then check the qualification, both rates and the seven underlying values for the four displayed permissions. |

The API reports each viewer’s read state separately. Its read timestamp belongs to that recipient’s receipt. The macOS case checks the read timestamp against the confirmation time and verifies the unread count in the header. The [backend tests](../backend/tests/test_trainer_creation.py) verify the two message rows, account identity, invitation count and rollback.

### Automatic Trainer matching

The [two-account journey](../tests-api/connected-trainer.spec.js) completes the set of twelve API onboarding cases per device. The [macOS journey](../tests/m3-trainer-onboarding.spec.js) also signs in as the invited Trainer. Both use [the same Sunday availability, selection and profile checks](../tests/trainer-matching.js).

1. An Owner creates a Trainer with Sunday availability from 14:00 to 15:00. Verify the active record is still waiting for first sign-in.
2. Use the server’s Singapore date to pick a Sunday at least a week ahead. Create a client with the two-session package. The new Trainer sorts first among equally suitable matches. Require alternatives and check the selected value without choosing a Trainer manually. Check the selected hour and the creation receipt.
3. Complete the new Trainer’s invitation and MFA. Verify the signed-in account is linked to that Trainer. Open Profile through the menu. Phone is editable, name and email are locked in General Information, and public visibility and manager controls stay hidden. Cancel without saving.
4. Open Clients. Require the new client and only that assignment in the new Trainer’s directory. Match the receipt, package, Trainer and both booked Sundays to the calendar. Require one creation request per record and no page errors.

### Trainer replacement coverage

For desktop, phone and tablet, run the two [macOS cases](../tests/trainer-deactivation.spec.js) and both [real API cases](../tests-api/trainer-replacements.spec.js). They share [pointer, eligibility and profile checks](../tests/trainer-replacements.js). Both suites sign an Owner into the staff build with MFA. The macOS cases use [controlled HTTP responses](../tests/trainer-deactivation-api-fixture.js). The API cases use [isolated PostgreSQL records](../backend/tests/browser_server.py).

| Action | Evidence |
| --- | --- |
| Scroll from a replacement field with ten bookings | A cancelled gesture scrolls the dialog without making a choice. Chromium exercises a native touch sequence. WebKit checks cancellation and scroll position separately. Mouse release opens the list, touch devices also reopen by tap, and Escape and backdrop leave the review intact. Attach the event sequence on failure. |
| Cancel after choosing a replacement | Stay keeps the choice and Leave closes the review in both suites. Require no save, an active Trainer and the same ten bookings. Verify no receipt on macOS and read the bookings again from PostgreSQL in the API case. |
| Review and confirm | Exclude the departing Trainer, an inactive Trainer and one with a half-hour conflict. Allow a free Trainer without saved hours. Check the disabled action and unchanged bookings before submission. Reopen the inactive profile from the list. On macOS, supply the conflict response and require one exact replacement, one receipt and the original client and package. The API case creates the actual overlapping bookings and verifies one submission, unchanged conflicting sessions and purchase terms, the cover indicator and loss of access for the signed-in Trainer. |

Keep the [twelve-booking case](../tests-api/records.spec.js) separate. It checks both pages, Assign Later, reactivation and later assignment. Keep [controlled recovery](../tests/m6-trainer-deactivation.spec.js) and [server persistence and replay](../backend/tests/test_trainer_deactivation.py). The [inventory check](../scripts/verify-quality.test.mjs) requires the two titles in each suite on each device and rejects the old API total.

### Client creation before matching

Keep all seventeen [macOS onboarding cases](../tests/m3-client-onboarding.spec.js). The [six API cases](../tests-api/onboarding-drafts.spec.js) share the [form checks](../tests/client-onboarding.js) and [layout checks](../tests/client-form-layout.js) with them. Each runs on desktop, phone and tablet. Use the isolated server’s business date plus seven days. Keep the historical date in the original demo suite.

| Action | Required evidence |
| --- | --- |
| Start an individual client | One section at a time, ten required fields, correct label highlights, optional remarks and the package toggle changing the step count. Missing details, date and availability block progression. |
| Set the birthday and rotate | Check input and label geometry, calendar and menu bounds, the selected birthday and full time fields. On tablet simulate an installed app, edit in portrait, return to landscape and verify focus and values. |
| Scroll a short form | Check two directions, fixed background and reachable controls without changing styles. Use Chromium touch events and wheel input. Mobile WebKit checks the actual scroll container. Physical touch feel still needs a device. |
| Close after entering details | Protect fields, calendar and dropdown from unintended dismissal. Stay keeps the entered name. Leave returns to Clients. |
| Open from the Owner dashboard | Check the 36-pixel action, Calendar, Add Client route, no horizontal overflow and return to the same greeting. |
| Sign in as a restricted Trainer | Check the actual permission, missing shortcut and denial of the Add Trainer route. The [connected journey](../tests-api/sessionJourney.js) separately exercises the permitted Trainer shortcut. |

Check the signed-in viewer, clients, Trainers, templates and session rows before and after. Fail on page errors or a client or Trainer creation request. The [inventory guard](../scripts/verify-quality.test.mjs) requires all seventeen macOS titles, six entry cases, four matching cases and five individual saves per device.

### Client matching and review

The [API checks](../tests-api/onboarding-matching.spec.js) share [form actions and assertions](../tests/client-matching.js) with the original macOS cases. Use the signed-in Owner’s business date and two 90-day offers from the [isolated test data](../backend/tests/browser_server.py). Only two Trainers work the selected early hour. Check each preview request and its returned Trainer IDs, versions, days and time windows, then verify the selection on screen.

| Action | Required evidence |
| --- | --- |
| Remove and restore both days | Keep times, frequency, start date, name and remarks. Returning to matching requests a new result for the same two days. |
| Change from 12 to 24 sessions and twice a week | One day fails validation. Adding Wednesday excludes the Trainer who only works Monday. Both matching days appear. |
| Enter Sunday, then switch to Monday | An empty response disables selection and review. Keep the same dialog. Monday restores automatic selection without an extra search button. |
| Review the five steps | Show the entered contact, emergency contact, birthday, remarks, time and selected Trainer. Verify four Edit actions, no editable fields and no early creation action. |

The [shared persistence check](../tests-api/client-draft.js) compares directory and session records before and after each journey. No creation request or page error is allowed. Keep all seven original save journeys until their writes, receipts and resulting records have independent coverage.

### Individual client saves

Run [these five journeys](../tests-api/onboarding-saves.spec.js) on all three devices. Share [the confirmation and review actions](../tests/client-confirmation.js) with the macOS tests. [Save verification](../tests-api/client-purchase.js) checks one form submission, the saved receipt, the matching profile and purchase, all twelve weeks of numbered visits and the inclusive 90-day expiry. Use the isolated Owner and Trainer for each device. The early bookings start 14 and 28 weeks after the first Monday used for previews, so one case cannot reserve another case’s slot.

| Action | Required evidence |
| --- | --- |
| Switch days and change the time | Reject 19:01, retain 18:15 through review and Back, then check every Monday visit ends at 19:15. Keep the birthday and profile after reload. The Owner sees a read confirmation. The assigned Trainer signs in separately and sees an unread assignment. |
| Cancel the final confirmation | Return to review without a creation request or directory change. Confirm once and check the saved Trainer. |
| Edit the name in review | A blank name prevents return. Return directly to review with the corrected name, original Trainer and remarks. [Check that the match runs once](../src/features/clients/ClientPackageAccess.test.jsx) and that no record keeps the previous name. |
| Edit the purchase in review | Require two days, reject an unavailable Sunday, then save 24 visits on Monday and Wednesday. |
| Reserve the final available time | Create a separate purchase overlapping part of the second Monday. Exclude that Trainer, save all twelve visits with the other and verify that a third client cannot be booked. |

Keep the two couple cases in the original suite pending real purchase and assessment evidence.

### Service worker activation in browser checks

The [update tests](../tests/m4-pwa.spec.js) and [authentication cache check](../tests/m6-authentication.spec.js) use [the same startup check](../tests/active-shell.js). A successful worker script download can precede installation. Observe the controller in the document on animation frames within the five-second assertion budget. Once active, inspect the registration and controlling worker for the current page. Require both to be activated with the expected script and scope, then check the ready registration and a successful cached document response. If activation stalls, the assertion shows the observed state. Keep the existing checks for offline behaviour, waiting updates, cache isolation and private data.

### Client checks on return

In the [interrupted report](../tests-api/progress-reports.spec.js) and [concurrent notes](../tests-api/offline-recovery.spec.js) journeys, a warning can clear before the profile finishes checking access. [Focus the client profile](../tests-api/fixtures.js) and wait for the identity, portal context and specific client response. For a recovered progress report, also wait for that client’s measurements and confirm the original history receipt before tapping the enabled Share button. Check that no duplicate handoff or write occurred.

## Pagination coverage

Exercise the real Previous and Next controls with more than ten rows. Check row identity, disabled limits and the effect of selecting or opening a later row. A page count alone cannot catch a rendering loop or a closed picker. The 18 views below include two session tabs that share one component.

| Views | Test owner | Evidence |
| --- | --- | --- |
| Admin, Trainers, Assigned Clients, package templates, Content | `src/App.pagination.test.jsx` | Three pages, open last row, Back, return to first page |
| Remuneration, PT Package picker | `src/App.pagination.test.jsx` | Open pay cycle and filter from page two. Hold the package response and check repeated input, keyboard focus and selection across pages |
| Clients, Sessions | `ClientsPage.test.jsx`, `SessionsPage.test.jsx` | Exact page reads, cached return and correct later record |
| Client Upcoming Sessions, Session History, Past Packages, strength charts, Past Progress | `ClientHistoryProgress.test.jsx` | Independent pages, expansion, Back and linked purchases |
| Exercise library, exercise picker, Messages | `ExerciseLibraryPage.test.jsx`, `exerciseCatalogIntegration.test.jsx`, `MessagesPage.test.jsx` | Catalogue traversal, picking from a later page, filters and no incidental read receipt |
| Trainer replacement review | `ApiTrainerDeactivationButton.test.jsx`, [replacement cases](#trainer-replacement-coverage), `tests/m6-trainer-deactivation.spec.js`, `tests-api/records.spec.js` | Full profile navigation, cancellation and reopening, Owner and Admin choices, then persistence through reactivation and later assignment |

## Browser testing coverage

In interactive browser tests, call [`waitForDialogLayout(target)`](../tests/dialog-layout.js) before reading popup dimensions or gesture coordinates each time a dialog opens. Pass the dialog locator or a control inside it. WebKit can report slightly different heights for equal rows during the opening slide. The helper waits only for `dialog-arrive` on the enclosing card so loading indicators can keep running. Keep the original size and alignment assertions.

This section owns configured browser coverage and its limits; [Versions](versions.md#browser-engines) owns the generated package/engine inventory. Every dependency PR needs the [before/after support comparison](../.agents/skills/fitfinity-dependencies/SKILL.md#required-support-range-comparison-in-every-dependency-pr). **Upstream-supported ranges, repository configuration and verified coverage are three different claims.** No customer minimum-browser policy or continuous supported range is established by this matrix.

Use [the locked engines and revisions](versions.md#browser-engines) for browser installation. Desktop exercises Chromium and both mobile projects exercise WebKit. Device descriptors emulate viewports and input. Verify native share sheets, camera permissions and installed-app behavior on hardware.

[playwright.config.js](../playwright.config.js) defines these projects; [playwright.api.config.js](../playwright.api.config.js) reuses them. Descriptor fields below come from the installed Playwright1.64.1 device registry; screen/scale/user-agent settings are emulation inputs, not physical hardware or OS evidence.

| Project | Engine / descriptor | Viewport, CSS pixels | Screen, CSS pixels / scale | Mobile / touch | Evidence limit |
| --- | --- | --- | --- | --- | --- |
| desktop-chromium | Chromium / Desktop Chrome |1280 ×720 |1920 ×1080 /1 |no /no | Descriptor's Windows user agent does not establish Windows execution; CI runs browser profiles on macOS and API shards on Ubuntu |
| phone | WebKit / iPhone13 |390 ×664 |390 ×844 /3 |yes /yes | Emulation, not a physical iPhone, iOS version or installed Safari release |
| tablet | WebKit / iPad(gen7) |810 ×1080 |No separate screen field in this descriptor /2 |yes /yes | Emulation, not physical iPadOS/Safari acceptance |

Playwright1.64 forwards descriptor screen dimensions ([upstream release notes](https://github.com/microsoft/playwright/releases/tag/v1.64.0)); viewport alone does not fully describe the profile. The descriptor user-agent's OS/version text is not an observed OS. Capture actual browser/host versions when an acceptance claim requires them.

Record physical results in [Developer UAT](uat/developer.md). Include the device, software version, deployed revision, result and observed delays. Keep the originals blank. The [staff PDFs](uat/README.md) pair each task with the saved reference for that device. When a task changes, check the matching picture, action labels and outcome in both copies. Verify that the form entries survive saving and reopening. A customer minimum-browser policy requires a separate explicit decision and evidence; developer tooling requirements do not automatically change customer support policy.

CodeQL runs independently of application verification in [codeql.yml](../.github/workflows/codeql.yml): JavaScript/TypeScript and Python in parallel on PRs/main pushes, manual dispatch and Mondays09:00 Singapore. Both use `build-mode: none` on GitHub-hosted Ubuntu with the Action’s Node24 runtime; this adds no customer browser/runtime support requirement. Inspect Security → Code scanning for findings. Review full main-branch SARIF and the alert list as well as PR reports: a sparse PR report does not establish a complete clean baseline. Finding assessment and severity-based merge protection remain separate from successful workflow execution. The reviewed dispositions, targeted probes and alert-management limitations live in [False positives](security/false-positives.md). Existing three application aggregate gates remain required.

The credential-free [AWS release preparation workflow](../.github/workflows/aws-release-prepare.yml) runs alongside application verification on PR/main and manually. Frontend and schema preparation run alongside the production image build with respective limits of 20 and 35 minutes. After building the `runtime` target as `fitfinity-runtime-preparation`, run `bash backend/scripts/check-release-runtime.sh` to migrate an isolated database and test the exact image. The check removes its temporary Compose project and volume on exit. Full application CI and the ECR scan remain separate. See [Deployment6.2](deployment/workflows/index.md#62-deployment-preparation-and-acceptance) for the remaining release blockers and exact artifact limits.

The Owner contact suite covers reviewed saves and uncertain-response recovery. See the [current inventories](#current-implementation-versus-historical-receipts). The Exercise Library preview regression covers unusable metadata, playable video, decoder failure and replacement recovery; the real-API media-security suite retains rejection, inertness and fresh-login byte persistence across all browser profiles.

Session-video component regressions cover late saved-preview success, missing/error replies after replacement, rejected replacement duration, and an old download error during conversion. These unit checks establish UI request ownership; real-API browser CI remains the persistence evidence.

Manual AWS release preparation can also package reviewed private-probe bindings without credentials; the deployment guide owns its inputs and activation boundaries. Three additional offline cases bind the review to source/SQL and exact template bytes; infrastructure inventory is705 after the subsequent lifecycle regressions.

The protected manual `aws-schema-probe.yml` lifecycle uses the existing offline infrastructure gate and never runs as a PR deployment. Its offline probes cover create/collect/cleanup ownership, stale/malformed artifacts, failed/uncertain outcomes and exact invocation bytes; these simulate AWS, unlike the separately retained PostgreSQL probe tests. The initial receipt recorded716 infrastructure and154 workflow/quality cases; current inventories are below. Activation and grants are owned by the deployment guide.

### Checking a portable deployment configuration

From the repository root, run `python3 backend/infrastructure/verify-portable-onboarding.py -v` to exercise the actual offline command on an independent synthetic client. It prepares both packages, verifies their input and template byte hashes, compares the target with GitHub's resolver, checks for developer identifiers and rejects mixed resources, credential fields and attempts to overwrite a package. The complete credential-free infrastructure gate includes this suite. Use `npm run verify:infrastructure` for the full inventory. [Fresh-account setup](deployment/master-script/index.md#first-setup-in-a-fresh-aws-account) · [Existing developer adoption](deployment/master-script/index.md#adopting-an-existing-installation) · [Infrastructure suite inventory](../backend/scripts/verify-infrastructure.py)

The real-API browser harness now seeds each isolated PostgreSQL database through its test control role, then runs application requests through a unique restricted login using `backend/app/runtime-grants.json`. It grants only explicit current-table operations and removes the database’s public temporary-object permission. Owned databases and roles are removed at teardown. This exercises application permissions without using deployed RDS or production credentials; it does not establish live Cognito, deployed grants or device acceptance.

The protected rollout accepts a successful exact-current-main verification run ID. It authenticates the complete job inventory and CodeQL before AWS authentication. Private input files remain local, and reviewed metadata flows through environment variables. The offline lifecycle cases exercise a feature release and a source rollback that preserves the deployed schema, plus rejection of an incompatible rollback. These use simulated AWS, GitHub artifact retrieval and public health responses. [Rollout workflow](../.github/workflows/aws-rollout.yml) · [Lifecycle regressions](../backend/infrastructure/verify-release-lifecycle.py) · [Operator procedure](deployment/workflows/index.md#protected-release-operations)

### Infrastructure-only verification

The shared verification workflow runs fresh quality/backend-check/infrastructure gates for every head. Heavy application jobs may reuse full main evidence under [the seven-day identical-input policy](deployment/workflows/index.md#application-ci-reuse); current-source CodeQL and required aggregate checks remain mandatory. The scope job summary identifies the baseline run or why full execution was selected. Never treat an arbitrary skipped job as acceptance.

Workflow-file contract checks run in the host quality suite, where `.github/workflows` exists. Offline Python infrastructure tests must also pass in the backend-only `/app` container layout; a full-repository mount alone does not establish this. The PR infrastructure step streams and retains its log using `tee` with `pipefail`.


### Partial CI reruns and evidence

Browser build consumers use the artifact ID returned by the successful producer, which may belong to an earlier attempt of the same run. Each group retains its attempt-specific reports/logs and, only after success, publishes a current result artifact scoped to the run and group. Collectors use current results across retained and rerun jobs while still requiring all dependency jobs and every expected case to pass. Backend receipts must match the same source/run and have a positive producer attempt no later than the consumer. A failed rerun cannot use an older successful receipt to pass its aggregate. This does not explain or erase an earlier test failure; original artifacts remain available for diagnosis.

### Strict UI screenshot regression

`playwright.visual.config.js` owns a separate visual suite in `tests/visual`, with 138 scenarios (414 cases) at desktop 1440×1000, iPad 1180×820 and phone 390×844 viewports. It renders actual components and synthetic demo routes; fixtures do not prove real authentication, database persistence, camera behavior or physical Safari acceptance. The normal browser and API suites remain required and retain their inventories. Ten loading/update scenarios cover session, owner, health, Admin list/detail, content, update available/edit/recording states, and the cold-open connection ripple. Value loaders require exactly one visible non-collapsed bar; unknown statuses cannot use outcome colours. Record/Attach are the explicit equal-half-width exception to the fixed-width video action group and must clear the modal divider. The session detail case covers the no-show state, a client correction, and the original trainer evidence in both themes. The visual-only video fixture controls conversion and request outcomes for 23 popup states; its preparation substitute is loaded only by the visual Vite configuration. Real recording, conversion and persistence remain covered separately.

The [revision 16 PDF](https://drive.google.com/file/d/1PjjdFg5Sa3-AKHDUEZr5iBFMVElKXd6_/view) covers the first 246 illustrated pages. The [repository Oracle](../tests/visual/oracle/screens.json) adds 96 pages for the weekly editor, Trainer list of sessions, both final signing paths and the Admin’s read-only and editable views of Trainer permissions, staff authenticator status, reset, banners and sign-out confirmation, session layouts, grouped Undo, video playback and downtime. Pages 261–296 pair eighteen security and permission workflows including delegated Trainer recovery and the collapsed and expanded Admin sections across both themes. Pages 297–322 pair thirteen states for pending people, long names, calendar alignment, assigned clients, package deletion and restoration, recording feedback and service recovery. Pages 323–328 show the Trainer and Admin permission explanations and the saved recording while its expiry loads. Pages 329–336 show creation confirmation, disabled Confirm with its spinner, the newly outlined row and a combined Trainer and time change. Pages 337–344 show the same cover symbol in Sessions, Calendar, Session Overview and the temporary client profile, with help anchored to the icon. The repository maps 342 illustrated pages to 186 distinct states at 1440×900, 1024×768 and 390×844. Pages 1 and 118 are document indexes. Page 108 renders the badge palette in both themes. Both theme jobs cover the same 186 states per device. The current catalog has 156 paired states, 26 dark-only entries and four light-only entries. For a missing counterpart, the test runs the same workflow in the other theme and appends that theme to the reference filename. Each theme contributes 558 cases. With the 414 existing regression cases, a complete run requires 1,530 comparisons. The inventory checks cover page numbers, case identities and viewport counts. A rendered fixture needs its own review against the design before it becomes a reference. A passing screenshot check establishes parity with the saved reference. For a current UI review, render the selected revision and identify the commit, environment, role, device and theme alongside the image. Mark synthetic data explicitly. Keep design examples and earlier captures separate from evidence of the deployed build.

Use the pinned Debian/Node image in `tests/visual/Dockerfile` with the repository's installed lockfile dependencies. `ui-visual.yml` first runs a lightweight path-scope check. Changes confined to documented control-plane paths skip screenshot rendering; application inputs, unknown paths, and changes to the visual workflow/scope policy still render. Deleted and renamed paths are included, and a failed scope check does not silently bypass screenshots. When required, separate jobs install dependencies with `npm ci`, build the renderer and run `node scripts/verify-visual.mjs` with `dark`, `light` or `regression` in parallel. Each uploads its own comparison artifacts and the final check requires all three to pass. The local command without arguments runs all three suites. Application CI reuse is a separate decision; changing the visual workflow currently requires a full application run. Normal verification forbids baseline creation, requires zero differing pixels beyond the user-approved0.01 perceptual colour threshold, and rejects skipped/retried/missing/duplicate/foreign cases. The small colour tolerance addresses measured1–2 RGB-level rounding at antialiased borders; it is not permission to ignore shifted controls, changed text or missing content. One-pixel button movement and a single high-contrast pixel must still fail. No text or controls are masked. The test-only Vite configuration disables file watching and HMR so generated trace files cannot reload the page under test. iPad screenshots simulate landscape. Page checks reject blocking rotation dialogs. The onboarding browser journey also changes an installed iPad draft in portrait, returns to landscape and checks the saved field values and focus without submitting. Calendar popovers use viewport screenshots: full-page screenshot resizing would otherwise trigger their responsive placement while capturing. Dates, locale, timezone, seed data, viewport and theme are fixed; static screenshots stop animations, while the cloud regression separately checks split/rejoin geometry. Failed comparisons retain expected/actual/diff images and traces under `work/visual-results`.

The visual test server keeps its Vite cache in `work/visual-vite-cache` so worktrees sharing dependencies cannot replace each other’s React modules during PDF generation. Keep the fixtures in UTF-8 like the portal. The Progress reference shows the loaded report. Both screenshot suites check for an enabled Share action, no loading indicator and no error banner before capture.

Reference updates are a review operation, never a CI repair command: capture the affected screenshots with `npx playwright test --config=playwright.visual.config.js --update-snapshots` inside the same image, compare them with the user's agreed requirements, inspect every changed reference and review the code/test diff. Generated pixels alone are not design approval. After review, rerun the normal verification command without update flags. Do not accept a new image merely because it matches a changed implementation. Font/browser/runtime changes require explicit baseline review, not wider pixel tolerance. This independent workflow is additional CI coverage; branch protection must require its check before it can be described as a merge-blocking GitHub requirement.

Loading/loaded visual parity scenarios use the actual page components and shell at each configured viewport. Check shimmer containment and bar/control overlap before comparing separately reviewed references; a successful capture or inventory discovery is not screenshot acceptance.

Session pagination preparation is verified in `portalSessionPagePreparation.test.js` (all records, shared in-flight reads, visibility, eviction, invalidation, partial failures and expiry) and the adapter integration in `portalInitialPreparation.test.js` (page2 details and repeat navigation with no extra HTTP reads). These checks do not replace browser/device acceptance.


### Current implementation versus historical receipts

Use [Progress](../PROGRESS.md) for source/PR/deployment state. Journey preserves earlier “local candidate” and deferred-work receipts; they do not override current code. Portal read caching and initial preparation include a combined read for fresh logins, authenticated update reloads and installed apps restored in a new document. Other API groups and AWS performance still need measurement. The unit verifier requires 3,185 cases in 228 files. The backend collects 1,814 cases. The master walkthrough compares the downloaded PDF and saved recording to the files passed to the simulated native picker. Recipient delivery needs a device check. The frontend browser suite requires 1,128 cases and the integrated API browser suite requires 756. The regression suite covers 138 scenarios and each Oracle theme covers 186 scenarios at three viewport sizes for a total of 1,530 comparisons. Read [Runbook performance diagnosis](runbook.md#performance-diagnosis-before-capacity-changes) before proposing Lambda capacity or another identity cache.
