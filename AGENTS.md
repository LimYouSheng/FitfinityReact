# Fitfinity engineering

*Documentation review · 17 December 2026, 00:13 SGT*

Start with [docs/engineering.md](docs/engineering.md) for the reading order, task owners and verification gates.

## Start with the agreement

Follow the latest user instructions. Read [North Star](NORTH_STAR.md) and the current [Progress](PROGRESS.md) checkpoint. Recover the agreed behaviour, subsequent corrections, acceptance criteria and existing approvals. Check repository, branch, base ancestry, HEAD, worktree, open PRs and CI. Reconcile differences before dependent work. Preserve unfamiliar edits, stashes and failure evidence.

Read relevant [architecture](docs/architecture/adr.md), whole [business rules](docs/business-rules.md), [API contracts](docs/api-contract/index.md) and [code owners](docs/code-owners/index.md). Historical assumptions cannot override the current agreement.

## Choose the skills

Apply the short instructions below even without automatic discovery. Consult their reference sections for affected checks and exceptional cases.

| When | Skill |
| --- | --- |
| Every PR, including documentation and automation | [Testing](.agents/skills/fitfinity-testing/SKILL.md) and [documentation](.agents/skills/fitfinity-documentation/SKILL.md) |
| Implementation or review | [Code writing](.agents/skills/fitfinity-code-writing/SKILL.md) and testing |
| Failed, slow or queued checks | [CI diagnosis](.agents/skills/fitfinity-ci-diagnosis/SKILL.md) and testing |
| Dependency or security update | [Dependencies](.agents/skills/fitfinity-dependencies/SKILL.md) before editing or recommending merge |
| Release, configuration or recovery | [Deployment](.agents/skills/fitfinity-deployment/SKILL.md) |

## Execute

Keep one coherent outcome per PR. Reproduce defects, trace the real entry point through persistence and recovery, fix the owner, then verify affected callers and adjacent cases. Preserve identity, authorization, transactional integrity and idempotency. Never modify applied migrations. Reuse matching setup. Avoid competing heavy suites. Preserve exit codes, original failures and traces.

Report progress when work changes, including concrete blockers and the next step. Continue authorized work through its requested endpoint. Keep independent drafts separate. Track each approval by action, target, artifact and expiry. Reuse it within scope and distinguish any remaining GitHub review from user consent.

## Verify and publish

Use [development commands](docs/development.md#verification-commands) and the [pre-push checks](docs/development.md#engineering-preflight). Consolidate known failures before publishing. Review the complete diff, generated inventories, credentials and documentation. Stage exact paths and push only the intended task branch. Keep blocked PRs draft.

Never weaken assertions, suppress tests, force clicks, add sleeps or retries, raise timeouts or change runners to obtain green. Check final results for the exact SHA. Focused, cancelled, partial and skipped runs cannot individually establish full acceptance.

Require GitHub protections and successful `verify / frontend`, `verify / backend` and `verify / api-browser`. Only the [bounded CI policy](docs/deployment/workflows/index.md#application-ci-reuse) permits authenticated reuse of an identical full main baseline within seven days. Unknown files and policy changes require full execution. Current quality, infrastructure, backend checks and CodeQL still apply. Reuse cannot extend approvals or release evidence.

Routine eligible source merges are authorized unless the user directs otherwise. Merge only the tested head. Never bypass protection, push main directly, force push or enable unattended auto-merge. Verify fresh main separately. Distinguish local, CI, merged, deployed, physical-device and provider results. Keep one current handover and dated [history](docs/journey.md).

## Boundaries

Use synthetic records and isolated Docker PostgreSQL, storage and authentication for tests. Local Playwright and internal previews are permitted. Preserve TLS, proxy settings, hashes, secrets and user data. No resets, destructive cleanup, credential export, unrequested agents or standing services. Clean only resources owned by the run.

Source permission excludes AWS mutations, publishing or scanning images, deployment, IAM, waivers, paid services, real invitations, messages and provider actions. Require applicable authority. Never replay uncertain writes, first-create, bootstrap or deletion operations. Stop dependent work on a real blocker and continue independent authorized tasks.
