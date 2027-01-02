# GitHub deployment workflows and recovery

*Documentation review · 2 January 2027, 18:58 SGT*

The release workflow consolidates normal stages into one protected `coordinate` job after source eligibility, using existing dedicated roles and a single environment approval. It stores original stage inputs, run/attempt, source/profile, artifact hashes, operation and stack identities, and verified outcomes in the durable release record and uploaded `release-evidence` directory. Resume follows verified rollout; cleanup verification completes the release. A current schema skips only upgrade-worker stages. Failed or uncertain runs hold without replay; do not feed a coordinator run ID to manual child readers, which still authenticate their original workflow producers. Reconcile the retained stage receipts and resource state before explicit recovery. The successful developer release below verifies its specific path. CloudShell configuration and scheduled email activation remain separate operations.

[Deployment index](../index.md) · [Manual steps and input sources](manual.md)

## 6. Deployments and rollback

### Trainer deactivation with Assign Later

Release the staff app, API and [migration 0073](../../../backend/migrations/versions/20261231_0073_assign_later.py) together through the coordinated workflow. Existing deployments on 0072 keep their current settings until the migration runs. This change requires no new AWS resources, IAM permissions or manual database updates.

1. Before release, verify the target, backup and reviewed migration plan from 0072 to 0073.
2. After the workflow resumes and health checks pass, verify the schema revision. Use the [developer checklist](../../uat/developer.md) with test accounts to verify a mixed batch, loss of access for the deactivated Trainer, unchanged dates and later assignment through Edit.
3. If recovery is needed, preserve the original release evidence. An older app can fail to read unassigned sessions. The downgrade refuses to restore required Trainer columns if a booking, archive or change record still holds a missing Trainer. Use the coordinated forward recovery procedure in that case. Never invent a Trainer or discard history to force a rollback.

### Trainer package grant and session export

Release the UI and API together with [migration 0063](../../../backend/migrations/versions/20261214_0063_trainer_packages.py), [0064](../../../backend/migrations/versions/20261215_0064_pending_clients.py), [0065](../../../backend/migrations/versions/20261215_0065_approval_batch.py), [0066](../../../backend/migrations/versions/20261217_0066_admin_grants.py), [0067](../../../backend/migrations/versions/20261218_0067_shared_authenticator.py), [0068](../../../backend/migrations/versions/20261218_0068_trainer_authenticator_grant.py), [0069](../../../backend/migrations/versions/20261218_0069_device_alerts.py), [0070](../../../backend/migrations/versions/20261220_0070_first_sign_in.py), [0071](../../../backend/migrations/versions/20261220_0071_health_form_exchange.py) and matching [runtime grants](../../../backend/app/runtime-grants.json). Revision 0070 adds a Trainer first sign-in flag. Compare the [backfill rules](../../architecture/database-schema.md) with existing invitations before release. Apply the [Cognito invitation update](manual.md#delivery-setup-and-verification) separately. Revisions 0066 and 0068 default delegated Admin permissions to off. Revoke each revision’s grants before downgrading it. Revision 0063 starts existing Trainers with package management disabled. Verify the deployed schema and a new Owner-created Trainer’s four defaults separately. Downgrade guards protect enabled grants, intake and availability state, unassigned journal entries and batch approval evidence. Follow the normal compatibility checks before rollback.

Before 0071, count pending rows in admin_operation_requests and change_requests. Resolve any through the previous release first. The migration aborts if either count is nonzero. Verify mixed groups are off and Manage Health Forms starts on. Confirm one restricted Admin and Trainer can open saved forms without edit or file actions. Restore from the pre-release backup if historical permission values must be recovered. Downgrading the column alone cannot restore them.

Session sharing uses the existing protected recording storage and browser picker. It needs no additional AWS resources or messaging credentials. Verify the [device handoff](../../uat/developer.md#forms-and-file-sharing) after deployment. An image exception for an earlier runtime does not cover this candidate.

### Staff verification and downloadable builds

[Staff CI](../../../.github/workflows/ci.yml) calls [shared verification](../../../.github/workflows/verify.yml) for pull requests to main, pushes to main and manual runs. Full runs retain `dist/`, `dist-pages/`, `dist-api-test/` and `browser-build-sha.txt` together in the `fitfinity-browser-build-<run>-<attempt>` artifact. Open the run summary to download the build. Check its commit and the completed gates before using it. A failed run can contain partial evidence.

CI no longer publishes the staff demo. The last Pages deployment and its settings remain untouched. The public website has its own repository. For release verification use a successful push or manual run from `ci.yml` for the current main commit. Earlier Pages results cannot establish a new CI baseline or qualify a release. The enabled AWS coordinator still requires separate environment approval.

### Temporary developer image exception

Read the [developer policy](../../../backend/infrastructure/developer-scan-waiver.json) for the exact digest, target, findings and expiry. The [earlier receipts](../../journey.md#prior-developer-waiver-and-coordinator-receipts) do not authorize another image or attempt.

[Scan waiver validation](../../../backend/infrastructure/scan_waiver.py) binds the actual immutable-ID developer target fingerprint and reviewed application/Docker/lock/migration inputs. A new publication records the current acceptance decision. An existing publication receipt can instead be explicitly reaccepted by its complete canonical JSON SHA256 in the reviewed policy; the original receipt is never rewritten. [Downstream validation](../../../backend/infrastructure/release_image_validation.py) always checks fresh complete live scan evidence and current approval first, then requires either the matching publication decision or that exact approved original receipt hash. New, missing, duplicated or changed findings, other images/targets, changed runtime inputs, changed original receipts, revoked approval and expiry are rejected. Strict clean-scan acceptance remains independent. The exception does not authorize client production, customer records or bypass source, freshness, migration, backup, health or environment-approval gates.

After successful image publication, inspect `scan_acceptance`: `kind: developer_exception`, policy hash, runtime hash, image digest and expiry must be present. `scan_policy_passed` means the reviewed policy accepted the image, not that it has no vulnerabilities. Private database and rollout validation re-evaluate the live scan and exception; release evidence also rechecks an exception receipt. Retain the original failed scan artifact. If any binding changes, stop and review; do not expand the exception automatically.

Before expiry, LimYouSheng must either stop developer testing or deploy a newly scanned remediated image. Expiry blocks further acceptance/deployment steps; it does **not** automatically shut down an already running application. Review current upstream Debian remediation, rebuild and rescan when the runtime is corrected, and retire the exception. Exact published-image native-library reachability remains unverified; historical source analysis and local probes are recorded in Journey.

The Actions sidebar uses Title Case with CI, AWS and Legacy AWS prefixes. Open Actions → select a workflow → select a run → Summary to read What It Does, When To Use It and What To Expect. The guide appears after its publishing step runs; queued, rejected-before-guide or approval-waiting jobs may not show it yet. The shared verification summary identifies the retained browser builds. The sidebar itself has no custom description field. Preserve the three required check names. For fresh release evidence, select the current entry point below. Successful main CI can queue an enabled coordinator. The protected job still needs its environment review. Legacy means a developer-specific earlier procedure retained for explicit diagnosis/recovery, not a step to run during every release.

| Workflow | Trigger and purpose | Needed when |
| --- | --- | --- |
| [CI - Staff Verification](../../../.github/workflows/ci.yml) | Pull requests to main, main pushes and manual runs call shared verification | Required source checks and current-main release evidence |
| [CI - Application Verification](../../../.github/workflows/verify.yml) | Called by other workflows; unit, lint, backend, browser and real-API groups | Shared required verification; not a separate manual deployment |
| [CI - Infrastructure Verification](../../../.github/workflows/infrastructure.yml) | Called by AWS workflows or manually; offline operator regressions | Infrastructure safety checks without AWS changes |
| [CI - CodeQL Security Analysis](../../../.github/workflows/codeql.yml) | PR/main, weekly Monday09:00 Singapore or manual; JavaScript/Python analysis | Continuous code security scanning |
| [AWS - Coordinate Release](../../../.github/workflows/aws-release.yml) | Successful main CI or manual main dispatch | [Choose the inputs](manual.md#choose-the-coordinator-inputs) for an authorized complete release or supported recovery |
| [AWS - Prepare Release Evidence](../../../.github/workflows/aws-release-prepare.yml) | PR/main/manual; builds frontend/runtime evidence and reviewed packages | Release preparation; builds do not publish or deploy to AWS |
| [AWS - Observe Current Release](../../../.github/workflows/aws-release-observe.yml) | Manual; reads current Lambda/hosting/RDS metadata | Readiness and diagnosis; does not query private SQL schema |
| [AWS - Build Scan And Publish Image](../../../.github/workflows/aws-image.yml) | Manual; verifies source, builds/scans and publishes image candidate | A new approved image; publication alone does not switch Lambda |
| [AWS - Release Maintenance](../../../.github/workflows/aws-maintenance.yml) | Manual; pause/drain evidence, maintenance state and RDS snapshot/check | Controlled release maintenance and recovery; mutation depends on mode |
| [AWS - Inspect Private Database Schema](../../../.github/workflows/aws-schema-probe.yml) | Manual; creates a temporary private worker, collects schema/grant metadata and cleans up | Fresh private database evidence; SQL observation is read-only but worker creation/deletion changes AWS |
| [AWS - Upgrade Private Database Schema](../../../.github/workflows/aws-schema-upgrade.yml) | Manual; creates/invokes a private migration worker and cleans up | A required reviewed forward migration, with backup and maintenance evidence |
| [AWS - Roll Out And Resume Application](../../../.github/workflows/aws-rollout.yml) | Manual; upload, reviewed changeset, execute/verify, resume, health and finalize | Release application artifacts and restore service; phases retain separate review/evidence |
| [Legacy AWS - Verify Developer Infrastructure](../../../.github/workflows/aws-verify.yml) | Manual; read-only audit of the original developer foundation | Existing developer infrastructure diagnosis; target-bound observation is the normal current release path |
| [Legacy AWS - Evaluate Existing Test Image](../../../.github/workflows/aws-image-accept.yml) | Manual; evaluates an already published developer test image | Earlier image acceptance/provenance investigation; no image publication |
| [Legacy AWS - Prove Private Test Runtime](../../../.github/workflows/aws-private-runtime.yml) | Manual; plan/collect/run/cleanup a private developer runtime proof | Earlier isolated runtime acceptance or retained-operation cleanup; not routine rollout |
| [Legacy AWS - Manage Test Hosting](../../../.github/workflows/aws-test-hosting.yml) | Manual; original persistent developer hosting setup/rollback/recovery | Original hosting operations or their recovery; current releases use the target-bound rollout workflow |

Keep the current verification and release stages: they separate read-only evidence, credentials, database writes, application rollout and uncertain-operation recovery. Not every workflow is used in each release. The four legacy wrappers still bind the original developer repository/account; they are not the portable client deployment interface. Retire them only after checking retained operation receipts and documenting replacement/recovery paths. Naming them Legacy neither disables them nor authorizes their execution. Existing environment approvals, enablement flags and main/source restrictions still apply.

### 6.1 Verified image publication

Follow the [standalone scan form](manual.md#run-a-standalone-image-scan) and [receipt checks](manual.md#read-the-image-receipt). The [image workflow](../../../.github/workflows/aws-image.yml) authenticates existing exact-source CI before protected approval and again before AWS authentication. It publishes to ECR without switching Lambda, running migrations or enabling customer communications. A normal coordinator performs its own image stage.

The [verification consumer](../../../backend/infrastructure/release_verification.py) checks the selected main run and attempt, the full verification inventory including five API-browser shards or an [authorized baseline](#application-ci-reuse), and same-source CodeQL. Both checks retain `image-verification.json`. The build, publication and scan remain specific to this candidate. Check account, role, source, run, attempt and scan evidence before acceptance. Historical candidates retain their original provenance rules.

Deployment verification audit: the portable image workflow now consumes existing full CI, and rollout already did. Observe, schema probe, schema upgrade and maintenance call only offline infrastructure verification. Preparation builds source artifacts but does not run the full application suite. Legacy image acceptance, private-runtime and test-hosting utilities still call full CI; they are outside the portable sequence and retain their existing recovery contracts until separately retired or adapted. Ordinary PR/main verification remains unchanged.

The [Dockerfile](../../../backend/Dockerfile) uses a [digest-pinned Debian 13 distroless base](../../versions.md#runtime-and-images) for the Lambda runtime. The Python stage supplies CPython, locked wheels and selected Debian libraries with package records and copyrights. The release image excludes the shell, Perl and optional desktop, terminal, DBM and libuuid bindings. Use direct Python commands for migrations and private workers. Refresh the runtime digest separately from the Python stage’s APT upgrades, including for OpenSSL and glibc fixes.

Release preparation boots the resulting image against disposable PostgreSQL using [the runtime check](../../../backend/scripts/check-release-runtime.sh). Check the migration, readiness, native imports, package records and PDF subprocess before publication. The new image must still pass the ECR policy. A local module check cannot waive a critical finding.

The runtime Dockerfile builds Lambda Web Adapter 1.0.1 from the official upstream commit and checksum-pinned archive, using its Cargo.lock with `cargo build --locked`. The Rust compiler runs only in the build stage; only the static linux/amd64 adapter binary enters the production image. Preparation and publication use this same recipe. No Public ECR token or registry pull is required. Cold builds additionally download the Rust builder, target standard library and locked crates; this removes the observed Public ECR quota dependency, not all external download failure risks. Preserve the existing build deadlines and reject checksum or lockfile failures.

New portable image roles grant private ECR publication/scan permissions only. The previously installed developer image role still has the reviewed Public ECR token grants; source changes do not revoke deployed IAM. Those unused grants can be removed through the owning CloudFormation stack in a separately reviewed cleanup, without blocking this build. Earlier authentication and metadata failures remain recorded in Journey. No source build or local check establishes AWS scan, runtime or device acceptance.

Image identity verification uses [Buildx metadata](https://docs.docker.com/reference/cli/docker/buildx/build/#write-build-result-metadata-to-a-file---metadata-file) through `image_build_identity.py`, shared by preparation and publication. Config-bearing exports bind containerimage.config.digest; exports without that optional field require containerimage.descriptor with an accepted single-image media type and the exact output digest. The local inspected ID must match the declared build identity. Publication verifies the full registry manifest hash against the build manifest identity when supplied, and independently checks config identity when supplied; at least one binding is mandatory. Only after that check may a manifest-only result supply the config digest for downstream receipts. Reject index descriptors, mismatched/malformed metadata and foreign manifests; never infer config from Docker inspect Id. Source labels, non-root user, architecture and registry/repository/tag checks remain. Preparation captures safe metadata/version evidence and runs the shared guard without AWS credentials or publication. An upload followed by failed identity verification is an unaccepted remote candidate even when image_published remains false; preserve its run/tag and cloud_write_attempts, and do not blindly repeat/delete it.

### 6.2 Deployment preparation and acceptance

Use **AWS - Observe Current Release** on reviewed main for the selected target. After offline infrastructure checks, its protected job associates the hosting role with a read-only session policy. It reports the hosting stack ID/template digest, Lambda latest and serving alias versions/images/configuration, concurrency and RDS metadata. The 14-day report excludes runtime values, stack parameters and download URLs. The private catalog probe provides the database evidence. [Observation workflow](../../../.github/workflows/aws-release-observe.yml)

For database-state evidence, [read-schema.sql](../../../backend/infrastructure/read-schema.sql) uses a repeatable-read, read-only transaction with bounded lock/statement waits and ends with ROLLBACK. It reports the actual `public.alembic_version`, public table/column catalog, constraints/triggers/indexes, effective `fitfinity_app` table privileges and restricted-role attributes. It does not select customer records or passwords. Missing `alembic_version`, denied access or unavailable grants is evidence to investigate, not permission to bootstrap. This is a catalog receipt, not a complete schema-drift or runtime-permission acceptance proof.

Run only from an already authorized private connection to the verified target, using existing secure PostgreSQL connection configuration: `psql -X -qAt -v ON_ERROR_STOP=1 -f backend/infrastructure/read-schema.sql > schema-observation.json`. Do not put passwords/URLs in chat or shell history, and keep the resulting infrastructure metadata in the reviewed evidence location. An ordinary CloudShell terminal does not establish private RDS connectivity. The historical access operators created temporary private Lambdas and cleaned them up; no standing VPN/bastion is recorded. If no approved connection exists, prepare and authorize a narrowly scoped private probe instead of replaying historical bootstrap or exposing RDS publicly. Neither the current metadata-only workflow nor a ready role-ARN variable supplies a SQL connection.

Review [prior observations](../../journey.md#prior-developer-waiver-and-coordinator-receipts) separately from a fresh target readback.

For a standalone private SQL check, prefer an existing authorized VPC-connected operator terminal if one is identified. Otherwise prepare a dedicated temporary catalog probe in the verified database VPC/private subnets using an existing permitted database-access security group, with no public URL or ingress change. Bind the reviewed SQL and executable artifact to a digest; reject arbitrary SQL/event-supplied code; connect with verified RDS TLS; retrieve only the exact approved database secret inside the probe; execute only the read-only catalog transaction; return projected metadata and sanitized failure codes, never credentials/customer rows. Use a dedicated least-privilege role, one bounded invocation, explicit cleanup of function/role/log resources and a retained cleanup receipt. Verify current subnet/group/secret identities before generating the final resource/IAM change set. Historical names are discovery hints, not approved current bindings. The coordinator manages a temporary probe for a reviewed operation. Verify its creation and cleanup receipts. Hosting observation rights alone do not grant probe creation or database changes.

For retention, the user has deferred14 days until **account-plan upgrade and migration to client AWS**. Keep the observed developer setting at1 day; do not retry the old change sets or upgrade the developer account just to obtain14 days. The5 November operator-executed change was rejected by RDS because the requested retention exceeds the Free Tier account-plan maximum. Subsequent supplied RDS output showed available, retention1 and no pending modifications; the user subsequently confirmed UPDATE_ROLLBACK_COMPLETE. Recheck the current stack before any future foundation update; do not replay the rejected change sets. See Journey for the original execution evidence.

After the upgrade and client-account migration, first verify the destination account/region/resource identity, account-plan eligibility, backup-storage allowance/pricing, actual deployed foundation template/parameters and pending changes. Prepare a new destination-bound change set affecting only BackupRetentionPeriod to14; preserve encryption/private access and historical developer fingerprints. Review any Conditional recreation classification against the exact property/value transition and current AWS documentation; never permit definite replacement or unrelated changes. The earlier script wrongly rejected the retention-only Conditional classification, then omitted account-plan eligibility; both lessons must inform the next operator. Do not reuse the developer plan or its ARNs, use an ad-hoc ModifyDBInstance command that leaves CloudFormation drift, or apply unrelated pending modifications. After separately authorized execution, verify actual14-day retention and recoverable points, then perform a populated isolated restore drill. Retention accumulates prospectively and does not prove restore success, agreed RPO/RTO or immediate14-day historical coverage.

The Lambda metadata receipt now has separate `latest_configuration` and `serving_configuration` entries, each with environment key names and allowlisted boolean feature flags. The serving summary comes from the alias-qualified version, not `$LATEST`; differing versions are covered by an explicit redaction regression. The first live observation41981485762 ran the older main observer, so its `feature_flags` describe latest only; run the corrected observer after merge before claiming serving flags.

`app/release_upgrade.py::upgrade_existing` prepares the populated-upgrade primitive: an exact forward source/target, database/user identity check, transaction-scoped advisory lock, bounded SQL/lock waits, one transactional Alembic chain, and explicit already-at-target recovery. It refuses bootstrap, guessed resume, stale starting versions and downgrade. It is not exposed by the staff API. The separate `app/release_upgrade_service.py` factory accepts only one exact operation identity through a private temporary worker; it rechecks a one-hour expiry before credentials and immediately before migration, sanitizes errors and reports uncertain failure without retry. Its planner renders a private worker with a distinct migration boundary. `schema_probe_setup.prepare(..., purpose="upgrade")` prepares a separate upgrade operator and runtime ceiling; the probe installer refuses that template. The manual `aws-schema-upgrade.yml` workflow and executor are prepared, disabled by default and not live-accepted. No installed upgrade role is established yet; callers still need maintenance/write exclusion, verified source/artifact binding, migration-role grants and backup authority. Actual isolated PostgreSQL probes cover the original schema with a synthetic Owner and a later client/package/session graph, competing connections, late failure rollback and lost-receipt recovery. They do not prove runtime-role permissions, every possible populated dataset, RDS restore or outgoing-code compatibility.

`schema_upgrade_plan.py` binds the known populated starting revision and current head to the complete migration-file hashes, image digest, profile and expiring intent. Its image validator recomputes the review, requires every migration hash in the publication receipt and reads a fresh complete ECR scan through `release_image_validation.py`; foreign targets, changed/missing SQL, stale source and edited reviews are refused. This is preparation/read-only evidence validation, not permission to invoke a worker. The read-only probe retains its SQL-specific image guard and cannot select the upgrade handler.28 focused migration/service cases passed locally, including real rollback and lost-response recovery; these do not establish RDS grants, maintenance, backup restoration or deployment.

The release planner binds the observed saved template and its hash to the source, image and frontend manifest. It preserves retained versions and forces zero concurrency in the forward and rollback proposals. Save the pause in CloudFormation before migration or rollout so provider rollback also keeps traffic paused. The protected release checks the actual pause, immutable artifact upload, effective provider access, template delta and separate resumption review. [Release planner](../../../backend/infrastructure/release_plan.py) · [Protected operations](index.md#protected-release-operations)

[Prepare developer AWS release evidence](../../../.github/workflows/aws-release-prepare.yml) runs on PRs targeting main, main pushes and manual dispatch. Two independent jobs prepare the exact checkout: an API-mode same-origin frontend/PWA bundle with per-file hashes and a source migration inventory, and the production Docker `runtime` target for `linux/amd64` (including the Lambda adapter). Artifacts retain source SHA, run/attempt, logs and image inspection for14 days. No AWS credentials, ECR push, database connection or hosting change occurs. These jobs have20/35-minute limits and a separate cancellable concurrency group; they do not wait for `aws-test` approval or replace the three application gates/CodeQL. A PR receipt identifies GitHub's tested merge SHA; obtain new main evidence after merge.

Read `release-readiness.json` before planning rollout. It carries a preparation-only HOLD, the current source migration chain and its hashes. Historical bootstrap and private-runtime fingerprints identify older artifacts. The protected rollout consumes the exact frontend bytes and manifest from a successful selected main run, together with the published image and fresh catalog. The preparation runtime job retains build identity. The separate image workflow builds and scans the published ECR artifact.

After source acceptance, run the selected target's observation, private catalog and access checks. Verify a recoverable backup before a populated migration. Continue through the reviewed runtime/frontend release, resumption and health receipts. Real login, role workflows and physical-device results belong to the target's acceptance session. [Protected operations](index.md#protected-release-operations)

| Step | Required evidence |
| --- | --- |
| Bind target | Actual AWS account/region and existing Lambda, API, Cognito, database, bucket and frontend identities; stop on mismatch |
| Bind source/artifacts | Exact verified source, release workflow/run/attempt, image digest and separately built frontend artifact |
| Check compatibility | Current/outgoing application, migration heads, populated data, grants, feature flags and tested rollback candidate |
| Check scan and backup | Exact artifact findings and disposition; recoverable populated data and reviewed recovery plan |
| Review action | Concrete operator change plan, intended resources/effects and applicable approval; old bootstrap approvals are not reusable |
| Apply and verify | Only approved actions; record results, actual deployed identity, readiness and arranged role/UAT checks |

[Release image](../../../backend/infrastructure/release_image.py), [image acceptance](../../../backend/infrastructure/image_acceptance.py), [private runtime](../../../backend/infrastructure/private_runtime.py), [database migrations](../../../backend/infrastructure/database_migrations.py) and [hosting operator](../../../backend/infrastructure/hosting_operator.py) are source owners, not a sequential script list to execute blindly. Their retained contracts and fingerprints may bind earlier artifacts. Reconcile and review a new release binding; never rewrite history or bypass a source mismatch just to make publication pass.

Frontend and Lambda releases are separate. Preserve reviewed API origin/CORS/cookies and existing resource identities. Email correction and media are default-disabled capabilities: use [Runbook configuration](index.md#10-configuration) for compatible activation. Source-present cleanup commands do not establish scheduled cloud cleanup or accepted media processing.

The separate private catalog probe is now prepared in [schema_probe.py](../../../backend/app/schema_probe.py), with an offline [template planner](../../../backend/infrastructure/schema_probe_plan.py). The coordinator creates the worker for a single operation and verifies its removal. It has no staff API route. The planner takes reviewed account/region, source SHA, immutable image digest, SQL SHA256, database host/name, migration-secret ARN, two private subnet IDs, security group and an expiry within one hour; it emits a **HOLD** plan. It does not discover resources or execute AWS actions. The probe accepts only the exact compact invocation body `{"operation":"observe-schema"}` and runs the fixed catalog script through a read-only PostgreSQL session, checking database/user identity and returning sanitized failures. Its health route retrieves no credentials. The existing managed-secret loader retains pinned CA/TLS verification and the restricted migration identity. No customer rows, arbitrary SQL, bootstrap or migrations are accepted.

The release-preparation workflow accepts optional manual `probe_bindings` JSON containing only the exact metadata keys above. It produces `schema-probe-review/review.json`, `template.json` and `invoke.json` inside the existing preparation artifact. Source SHA must equal the dispatched checkout SHA and SQL SHA256 must match `backend/infrastructure/read-schema.sql`; the review records the exact compact template SHA256. No secret value belongs in this input. Image/source attestation and live network/secret discovery are still unverified by this offline package. An expired package must be regenerated and reviewed; never alter its expiry after approval.

For local preparation after obtaining reviewed metadata: `python3 backend/infrastructure/schema_probe_plan.py /path/to/bindings.json /path/to/new-review-directory --source-sha "$(git rev-parse HEAD)"`. This creates a new review directory and refuses to overwrite an existing one. It makes no AWS calls and grants no execution authority. Review the template, actual image/scan receipt and current resource identities before separately authorizing probe creation, one invocation and cleanup. The optional packaging step does not supply the missing live executor.

Before activation, verify current resource/network/secret identities, account-plan eligibility/cost, scanned image-to-source/SQL bindings and separately authorized create/invoke/delete permissions. Review any customer-managed KMS key requirement explicitly; do not broaden the hosting role. Inspect the created function's configuration, absence of Function URLs, public triggers and resource policies before invoking. The source SHA in the response is a configured label, not independent artifact attestation. Keep the sanitized catalog receipt in restricted operational evidence. Delete only the owned temporary probe stack and verify cleanup; logical expiry stops new observations but does not delete Lambda, IAM or logs. The local manual probe workflow/operator now prepares creation, collection and cleanup, but has not been activated or exercised against AWS; no current private-schema receipt exists yet. Existing one-day log retention is not immediate deletion.

The [manual probe workflow](../../../.github/workflows/aws-schema-probe.yml) defaults off unless `AWS_SCHEMA_PROBE_ENABLED=true`. The original developer target requires the `aws-test` environment and exact `AWS_SCHEMA_PROBE_ROLE_ARN=arn:aws:iam::418638389566:role/fitfinity-test-github-schema-probe`; existing hosting/image roles are not reused or broadened. GitHub variable-name inspection returned403 on15 November. A later environment read confirmed required reviewer LimYouSheng and the sole deployment-branch rule main. Variable presence remains unverified. On 15 November the operator supplied CREATE_COMPLETE and verified the original role trust, inline policy and both boundaries. The installed policy predates the VPC creator reads. Complete the reviewed in-place access update before using this role to create a private worker. Review account-plan eligibility/cost and the following grants before authorizing configuration. The create preflight refuses insufficient Lambda unreserved concurrency for the template's single reservation; it never raises the quota or silently removes that limit.

| Dedicated operator permission scope to review | Required operations / boundary |
| --- | --- |
| OIDC trust | GitHub issuer in account418638389566, audience `sts.amazonaws.com`, subject `repo:LimYouSheng/FitfinityReact:environment:aws-test`; protect that environment for approved main deployments. No new trust is installed by the source workflow. |
| Probe stack | CloudFormation CreateStack, DescribeStacks, DescribeStackResource, GetTemplate and DeleteStack for `fitfinity-test-schema-observe` only; no update of existing staff/foundation stacks. |
| Probe resources through CloudFormation | Lambda creation/configuration/tag/concurrency/read/delete for `fitfinity-test-schema-observe`; IAM create/read/inline-policy/delete/pass-role scoped to `fitfinity-test-schema-observe-runtime`, with CreateRole requiring the exact preinstalled runtime permissions boundary, with PassRole restricted to Lambda; log-group create/read/retention/delete for `/aws/lambda/fitfinity-test-schema-observe`. Review these transitive grants against the exact template; do not grant account-wide IAM administration. |
| Direct observations | STS identity; Lambda GetAccountSettings, GetFunction, GetFunctionConcurrency, GetPolicy, ListFunctionUrlConfigs, ListEventSourceMappings and InvokeFunction for the probe; ECR DescribeImageScanFindings for `fitfinity-test-api`; RDS DescribeDBInstances for `fitfinity-test-db`; regional EC2 DescribeVpcs, DescribeSubnets and DescribeSecurityGroups, plus GetSecurityGroupsForVpc on the reviewed database VPC ARN; DescribeSecret for the exact reviewed migration secret. The operator does not retrieve secret values. |
| Runtime role | Exact template policy only: current migration-secret read, probe log writes and Lambda-managed ENI permissions with the function-code denial. Customer-managed KMS needs a separate exact-key review; the current operator rejects it. Existing ECR Lambda access and actual private Secrets Manager/RDS routing remain prerequisites, not inferred from a same-VPC check. |

The offline planner renders the dedicated probe role, its operator boundary and the worker runtime boundary for the selected profile. The developer role is `fitfinity-test-github-schema-probe` and its worker boundary is `fitfinity-test-schema-observe-runtime-boundary`. The operator cannot alter either boundary, read secret values, change existing staff code or update existing CloudFormation stacks. Its runtime-role creation and PassRole are limited to `fitfinity-test-schema-observe-runtime`, with the exact runtime boundary and Lambda service condition. Both the runtime inline policy and boundary use the shared [IAM owner](../../../backend/infrastructure/schema_probe_iam.py); collection checks the actual runtime trust and boundary before invoking. The probe stack uses CAPABILITY_NAMED_IAM. Review setup separately; no IAM resource or GitHub activation is installed by running the planner. Setup depends on an existing GitHub OIDC provider and protected main-only `aws-test` environment. Regenerate any earlier local probe package because the named role/boundary changes its template digest. [IAM setup planner](../../../backend/infrastructure/schema_probe_setup.py)

Retain the developer installation and its original receipt. Use the existing-stack UPDATE procedure for its creator permissions. A fresh target can use the standalone CREATE installer after the role and policies are confirmed absent. The routine probe assumes its installed role through Actions. [Installed access update](../master-script/index.md#updating-installed-private-worker-access) · [Fresh-account setup](../master-script/index.md#first-setup-in-a-fresh-aws-account)

The standalone [network follow-up](../../../backend/infrastructure/schema_probe_network_check.py) reads only the previously observed egress instance health/forwarding metadata, database inbound rules, Lambda inactive reason and GitHub OIDC metadata after verifying account418638389566. It does not invoke Lambda, start the egress instance, fetch secret values or install roles. Its instance/group IDs are discovery bindings from the15 November supplied receipt, not permanent topology assumptions; re-observe if the environment changes.

After source acceptance and separately authorized configuration, use one durable32-hex operation ID throughout:

1. Publish/scan the exact accepted main image through the existing image workflow. Run release preparation manually with matching reviewed bindings and a fresh expiry; inspect its template/hash. Both producer runs must succeed on main at the same source. The workflow retrieves named artifacts from those exact run/attempts before authenticating to AWS.
2. Dispatch `aws-schema-probe.yml` with `create`, review run, image run, approved template SHA256 and operation ID. Creation only submits the owned stack. Preserve its returned stack ARN; no staff API, migration or frontend deployment occurs.
3. Once CloudFormation has completed creation, dispatch `collect` with the same inputs. It rechecks ownership/template, live digest/configuration/role/concurrency, fresh image scan and absence of public URLs/resource policies/event sources before one synchronous compact request. A failed/uncertain create is inspected, not automatically retried. No invocation retry is automatic.
4. Dispatch `cleanup` with the same reviewed operation, then `cleanup-check` with its retained stack ARN. A cleanup submission is not cleanup success; require DELETE_COMPLETE. Expiry does not block cleanup, and the workflow can validate an archived main ancestor's SQL for cleanup after main advances. An unexpected or foreign stack is never deleted. Retain the review package and operation/stack identity outside expiring Actions artifacts for operator recovery.

The receipt is metadata-only operational evidence with7-day Actions retention. Access follows repository Actions permissions; it is not a secret store or private customer-data archive. Never upload credential values or customer rows. The account's RDS schema, actual grants, populated upgrade, complete staff API/hosting rollout and physical UAT remain separate work. The probe workflow being green is not deployment acceptance.
 Actual migration/rollout and populated restore acceptance remain separate.

### 6.3 Rollback

Identify the failing artifact/configuration and the last verified compatible candidate. Compare current schema, new records, outstanding commands and external identity/media effects before selecting rollback. Stop incompatible new writes only through a reviewed change. Restore the approved application/configuration target, verify actual deployment/readiness and reconcile outstanding receipts.

Code rollback does not reverse credits, approvals, sent emails or committed database changes. After email corrections exist, rollback must use correction-aware code; disabling new corrections does not remove pending history. Do not downgrade a populated schema that would discard attribution, receipts or action evidence. If no safe backward path exists, prepare a reviewed forward fix or restore plan instead.

For an executable code rollback, review a new main revision that reverts the affected application or frontend code and preserves the deployed migration head, current grants and required data behavior. Build and scan its fresh image and frontend, authenticate its normal source verification and collect a current catalog. Use the ordinary paused release with the unchanged-schema producer set, then resume and verify health. A retained old template alone provides comparison evidence. If compatibility or schema validation fails, keep the existing release paused for a forward repair. [Release lifecycle regressions](../../../backend/infrastructure/verify-release-lifecycle.py)

## 7. Data protection and restore

The retained14-day backup/PITR target applies to the deferred client AWS work after account-plan upgrade and migration; it is not achieved in the developer account, whose observed retention remains1 day. Capacity assumptions remain planning requirements. Before handover, verify actual RDS retention/latest restorable time, encryption, access, snapshot ownership, media protection/retention and tested restore permissions. Define measured recovery-point/recovery-time objectives with the Owner; record costs and who receives failed-backup alerts.

1. Authorise the specific drill/incident recovery and identify the cutoff, affected database/media/identity state and target environment. Preserve current evidence.
2. Select a consistent recoverable point and restore **first to a separate isolated environment**, with external messages/provider writes and destructive cleanup disabled through reviewed configuration.
3. Verify schema/grants, people/purchases/session identities, credits/approvals, assessment revisions, command receipts, media references/bytes and original expiries. Reconcile Cognito revocations/email changes and external effects that occurred after the selected recovery point.
4. Prevent restored stale sessions or command history from reviving revoked access or replaying already-completed effects. A database restore is not permission to roll back provider identity or resend messages.
5. Measure actual recovery duration/loss, run arranged read/write/permission checks and record unresolved differences. Obtain approval before any cutover and retain a rollback route for that cutover.

Do not shorten original media expiry, resurrect expired data or delete retained audit evidence as an unreviewed cleanup shortcut. Restore drills, backup/alert activation and migration recovery remain pending until actual environment-specific receipts exist.

**Draft recovery targets and actual capability.** RPO means the maximum agreed data-loss window; RTO means elapsed time from incident declaration to safe restoration, including validation and reconciliation. The Owner has not agreed either. For planning review only, propose a compatible static/application release recovery within60 minutes during agreed coverage, relational data RPO15 minutes and RTO4 hours, and media recovery within8 hours with any allowable media-loss window explicitly decided before approval. These are proposed targets, not measured achievements or purchased-service guarantees. No silent loss or duplicate replay of credits, approved remuneration, receipts or identity changes is acceptable merely because a backup meets its nominal RPO. Reject/revise a target if current backup mechanisms or reconciliation cannot safely meet it.

The retained14-day RDS backup/PITR objective describes retention, not a15-minute loss guarantee. Inspect actual retention, earliest/latest restorable times, encryption/key access, restore grants and media protection in the intended account before committing to targets. The checked-in TEST foundation's one-day baseline and historical changes are not proof of present settings. Cognito state and private object bytes are outside a PostgreSQL backup. Recovery operator, backup operator, escalation destination, coverage, approved targets and provider support arrangements remain unassigned. Actual RPO/RTO are **not measured**.

**Expand the existing five-step procedure as follows before a drill.** For step1, record drill/incident ID, approving Owner, operator, original source/image digest, account/region/resource IDs, PostgreSQL version, Alembic heads, backup point and incident cutoff. Decide whether the fault is code-only or data corruption; a schema-compatible release rollback may avoid data restore. Preserve current read-only evidence and do not overwrite the only surviving copy. Wrong account, unknown artifact/schema or unavailable decryption keys blocks the drill.

For step2, use a separately named isolated database and private media target with reviewed network/credentials. Deny real Cognito/email/provider writes, scheduled processing, destructive cleanup and automatic command replay before restoring data. Verify those denials; a flag label is not isolation evidence. Use synthetic records for local rehearsal. Any customer-data copy or AWS snapshot/PITR action needs its own reviewed authority and restricted evidence storage. Restore using the supported PostgreSQL/RDS mechanism selected for that target; this document supplies no blanket production command. Record backup checksum/identity, tool/server versions, recovery-point timestamp, restore start/end and errors. Never restore over the current database as a first diagnostic attempt.

For step3, inspect schema and migration heads before applying any forward change. Validate foreign keys and unchanged stable people/purchase/session identities, immutable assessment revisions, purchased terms, exactly-once credit debits, approved pay snapshots, typed Undo dependencies and actor-private receipts. Verify original media bytes/checksums, links, expiry and outstanding leases; a database row alone does not prove an object can be restored. Reconcile Cognito subject/email/revocation changes since the restore point. Do not make raw SQL edits, rewrite applied migrations or manufacture missing audit evidence to pass validation.

For step4, retain one authoritative writer. Establish which commands/providers committed after the backup point and which outcomes remain unknown, and prevent restored old state from authorizing duplicate effects. In isolated synthetic fixtures, verify committed receipt replay has no second effect, interrupted transactions remain rolled back, revoked accounts cannot regain access, foreign records stay denied and expired media cannot be resurrected. Authentication-token key compatibility and any required session invalidation need a reviewed plan. A process-restart test against the same database is useful existing evidence, but **is not a backup restore**.

For step5, record actual data-loss interval, elapsed incident-to-safe-service time and all discrepancies against the proposed targets. The drill is blocked if grants/identity/media cannot be reconciled, writes cannot be fenced, data is exposed or validation fails. Keep the isolated target closed, preserve failures and decide recovery/rollback with the Owner rather than reopening writes. A later separately approved cutover must verify artifact/schema binding, readiness, roles, fresh reads, monitoring and operator acceptance; actual AWS/provider/device checks remain separate. No live cutover or restore is authorized by the draft.

**Evidence still to obtain.** Keep a restricted record with drill ID/date, named operator/approver, environment/resource identities, artifact/schema versions, backup mechanism and point, key/grant access checks, proof of isolation, restore timings, measured loss/downtime, integrity/permission/receipt/media results, post-backup identity/effect reconciliation, unresolved discrepancies, cutover/rollback decision and next drill date. For this draft every execution/result field is **not run/not measured**, and approval fields are **unassigned**. Existing [process-restart tests](../../../backend/tests/test_process_restart.py) prove their stated crash/transaction behavior only. No tested restore procedure, agreed target, active alert or recipient-delivery acceptance is claimed until actual receipts exist.

## 10. Configuration

Local prototype development uses `VITE_PORTAL_MODE=demo` and an empty `VITE_API_BASE_URL`. API builds explicitly select API mode and the reviewed API origin. Unsupported API operations do not fall back to demo storage. Public frontend configuration is separate from server secrets; never put credentials in a Vite bundle.

Real-API tests create temporary Docker PostgreSQL databases, private buckets in the pinned Docker S3-compatible service and synthetic accounts. They require no production database, AWS credentials or Lambda redeployment. The local signed-token provider substitutes Cognito; FastAPI, PostgreSQL and object IO are real. Local storage compatibility does not prove AWS S3 deployment acceptance. The verifier owns isolation checks and cleanup; browser storage uses loopback port4181 or the internal Compose hostname.

Pending Trainer email correction is disabled by default (`FITFINITY_STAFF_EMAIL_CORRECTIONS_ENABLED=false`). Enable it only after all serving application instances understand superseded requests and the forward migration is verified. Once corrections exist, rollback requires a correction-aware application; old pending-request readers are incompatible, and populated schema downgrade refuses evidence loss. Disabling creation does not prevent account holders from finishing existing verification.

Protected media is disabled by default. An authorized deployment must explicitly set `FITFINITY_MEDIA_ENABLED=true` and `FITFINITY_MEDIA_BUCKET` for an existing private bucket; source code does not create AWS resources. The runtime uses its workload identity and configured-region S3 endpoint. Reviewed bucket CORS must permit only the staff origin, GET/PUT/HEAD and the required content-type/checksum/conditional-write headers. Test endpoints and synthetic credentials exist only in test fixtures. `python -m app.library_cleanup` performs a bounded cleanup sweep after configuration; scheduling, grants and production activation remain release tasks in Progress. It retains durable work after failure and never deletes a library object while it is attached or its upload lease remains valid. `python -m app.session_media_cleanup` similarly performs a bounded session-media sweep, respecting package-deletion Undo holds, original fixed expiry and worker leases. Both commands require separate release activation; source integration does not schedule them. The selected routine session-recording cleanup cadence is monthly on the first day in Asia/Singapore; exact execution time is to be bound in the release plan. Seven-day playback expiry remains unchanged. The session CLI processes at most 100 items per invocation: deployment must provide bounded continuation until eligible monthly work is drained, failure retries and an observable overdue/failed-work signal. A one-minute retry eligibility timestamp does not execute a retry itself. Verify private bucket versioning/noncurrent-version retention and backup/replica coverage before claiming permanent erasure; deleting a key alone can create a delete marker. Library retention is separate and must not inherit the recording expiry. No cloud scheduler is activated by this policy update.

Prepared environments may reuse `FITFINITY_BROWSER_BACKEND_IMAGE`, `FITFINITY_BROWSER_RUNNER_IMAGE` and `PLAYWRIGHT_BROWSERS_PATH` with matching source/engine inputs. Keep public CA/proxy settings and TLS verification intact; cloud-specific trust setup stays outside tracked source. If Docker or trust is unavailable, record the blocker rather than substitute SQLite or a simulator.

For release/configuration readiness reviews, apply the [deployment readiness skill](../../../.agents/skills/fitfinity-deployment/SKILL.md); this deployment guide owns release commands and recovery. A go/hold assessment grants no new AWS/provider authority.

Deployment default interpretation: the image workflow requires `AWS_IMAGE_RELEASE_ENABLED == 'true'`, manual dispatch and its source/account gates. An absent/false activation flag can be an intentional closed state, not a failure to fix automatically. Inspect actual settings separately from defaults; test activation and its reversion require a concrete scoped plan and applicable authorization. This statement does not claim the current live variable value or activate any workflow.

For source-security triage, inspect the independent CodeQL workflow and Security → Code scanning results for the exact revision. Assign each finding an owning module, exposure assessment and fix or justified disposition; preserve evidence. CodeQL scan completion alone does not block vulnerable code by severity. Baseline review and separately configured code-scanning merge rules are required before claiming that enforcement; the [security control map](../../security/security-infrastructure.md) records the current boundary.

### Staff login lifetime on an existing deployment

The source defaults to a 24-hour absolute lifetime from authentication. For an existing target, record the installed Cognito stack ID, pool and confidential client IDs, current stack parameters, refresh validity and units, serving Lambda version and its effective `FITFINITY_AUTH_SESSION_HOURS`. Filter provider readbacks to public settings so the client secret stays private. An older stack may retain its eight-hour parameter when supplied with a new template default.

For the approved persistent-login policy, prepare a reviewed UPDATE change set against that installed stack with explicit `SessionHours=87600` (the supported ten-year maximum), paired with runtime `FITFINITY_AUTH_SESSION_HOURS=87600` and `FITFINITY_DAILY_MFA_ENABLED=true`. The 24-hour source default is not this target's selected policy; the daily MFA gate is separate from the absolute login lifetime. Preserve the installed pool/client, invitation content, MFA policy, five-minute access and ID tokens, refresh rotation and other parameters. Review the installed template against the proposed one and check that the existing client updates in place. Keep the account-specific first-create, recovery and secret-bootstrap procedures archived.

After separate approval, apply the provider update before routing logins to the revised backend with a matching effective runtime lifetime. Use the deployed target's private operator environment to run `python -m app.auth.admin check-config`. Verify that a fresh MFA login receives the expected absolute deadline and survives access-token refresh and return to the installed app. Verify explicit sign-out still ends access. An existing session ends at the earlier of its stored expiry and the configured lifetime measured from its original authentication. For rollback, restore the reviewed prior lifetime for new logins on both sides and assess already-issued longer sessions separately. The runtime checks this deadline on session use. [Cognito template](../../../backend/infrastructure/cognito.json) · [Configuration audit](../../../backend/app/auth/admin.py)

### GitHub configuration for a deployment target

A target is one commercial AWS account and region, one repository and one protected GitHub environment. Use the same release source for each target. The source developer profile binds only the existing installation. For a new client, save a private `target-profile.json` with the eight required identity fields and the paired immutable GitHub IDs shown below. All example values in this section are synthetic. [Profile resolver](../../../backend/infrastructure/deployment_profile.py)

```json
{
  "schema_version": 1,
  "account": "123456789012",
  "region": "eu-west-1",
  "github_repository": "client-example/training-portal",
  "github_owner_id": "900123",
  "github_repository_id": "8104567",
  "github_environment": "production",
  "resource_prefix": "customer-prod",
  "secret_prefix": "customer/production",
  "runtime_alias": "live"
}
```

In **Settings → Secrets and variables → Actions → Variables**, set `FITFINITY_DEPLOYMENT_TARGETS_JSON` to an object mapping each target key to its complete profile, e.g. `{"client": <the profile object>}`. Preserve other targets when updating this map. Set `DEPLOYMENT_TARGET=client` for credential-free preparation on pull requests and main pushes in the client repository. Manual workflows accept the same key in their `target` input. Most manual forms default to `developer`, so select the intended key explicitly. The resolver checks repository identity, all profile fields and duplicate keys before selecting the environment. An absent map permits the checked-in developer profile only in the matching repository. An empty map selects no targets.

Create the exact named environment in **Settings → Environments**. Configure its deployment branches for `main` and its intended reviewers. Register the GitHub OIDC identity provider `token.actions.githubusercontent.com` with audience `sts.amazonaws.com` in the destination account. On GitHub.com, repositories created, renamed or transferred after July 15, 2026 use immutable IDs by default. In a signed-in client-owned session, obtain the IDs with `gh api "repos/$TARGET_REPOSITORY" --jq '{github_owner_id:(.owner.id|tostring),github_repository_id:(.id|tostring)}'`. Compare the subject format in repository OIDC settings. Supplying both decimal strings makes every generated role trust exactly `repo:OWNER@OWNER_ID/REPOSITORY@REPO_ID:environment:ENVIRONMENT`. Actions also checks those IDs against its server-supplied repository identity. Colons in the environment name become `%3A`. Older targets that still emit the name-only subject omit both fields. Retain the verified developer profile and check actual emitted trust before any activation. [GitHub OIDC subject formats](https://docs.github.com/en/actions/reference/security/oidc#immutable-subject-claims)

| Action on the selected target | Repository variable used in the job condition | Variable in the protected environment | IAM role name under the target account |
| --- | --- | --- | --- |
| Build and scan the image | `AWS_IMAGE_RELEASE_ENABLED` | `AWS_IMAGE_ROLE_ARN` | `<resource_prefix>-github-image` |
| Collect the private catalog | `AWS_SCHEMA_PROBE_ENABLED` | `AWS_SCHEMA_PROBE_ROLE_ARN` | `<resource_prefix>-github-schema-probe` |
| Upgrade a populated schema | `AWS_SCHEMA_UPGRADE_ENABLED` | `AWS_SCHEMA_UPGRADE_ROLE_ARN` | `<resource_prefix>-github-schema-upgrade` |
| Pause and snapshot | `AWS_MAINTENANCE_ENABLED` | `AWS_MAINTENANCE_ROLE_ARN` | `<resource_prefix>-github-maintenance` |
| Roll out and resume | `AWS_ROLLOUT_ENABLED` | `AWS_HOSTING_ROLE_ARN` | `<resource_prefix>-github-hosting` |
| Observe the existing release | Manual main dispatch | `AWS_HOSTING_ROLE_ARN` | Same hosting role with a read-only session policy |

Each role variable contains its full ARN, `arn:aws:iam::<account>:role/<role-name>`. Put the enablement flags at repository scope because GitHub evaluates each job condition before loading its protected environment. The flags apply across that repository's targets. Leave them unset or `false` until the corresponding operation is authorized, then set the relevant value to the literal `true`. Per-target role checks and environment protection still apply. GitHub supplies the short-lived OIDC credentials and workflow token. [GitHub variables context](https://docs.github.com/en/actions/reference/workflows-and-actions/contexts#vars-context)

The [coordinator](../../../.github/workflows/aws-release.yml) additionally reads `AWS_JOURNAL_ROLE_ARN` from the protected environment and `AWS_ORCHESTRATION_ENABLED` at repository scope. For automatic releases verify `FITFINITY_AUTO_DEPLOY_TARGET`. Manual dispatch defaults to `developer`. Select the client target explicitly. Follow the [client launch rehearsal](../master-script/index.md#client-launch-rehearsal) before enabling automated releases.

### Live inbox and device alerts

Use the [delivery setup and verification procedure](manual.md#delivery-setup-and-verification) for the external owner installation. A green app release alone leaves provider and device acceptance open.

Routine releases reuse the existing foundation. The [live inbox stack](../../../backend/infrastructure/message_socket_stack.py) is a separate one-time deployment for each target. Both transports are optional. Keep them disabled until the serving code understands the new settings and migration 0069 and its runtime grants are verified. The previous strict auth secret schema rejects additional fields.

1. Render the reviewed main revision offline with `python3 backend/infrastructure/message_socket_stack.py > "$REVIEW_DIR/messages.json"`. Inspect a CloudFormation change set in the hosting account and region with IAM capability. Supply `PortalOrigin` as the exact HTTPS staff origin without path or trailing slash and `RuntimeRoleName` as the existing API Lambda role name. Use CREATE only for a new stack. Inspect UPDATE for subsequent changes.
2. Review the WebSocket API and live stage, on-demand table and stream, short-lived records, seven-day logs, Lambda handler, route permissions, event source and scoped publisher policy. The handler runs outside the application VPC and has no application secrets or database access. The private API needs outbound HTTPS to the regional DynamoDB service. Confirm actual access in the selected account.
3. After separate approval, provision and read back `MessageSocketApiId` and `PublisherTableArn`. The stack attaches a write-only policy to the runtime role. Its existing permissions boundary must also allow `dynamodb:PutItem` on that exact table with `dynamodb:LeadingKeys` restricted to `ticket#*` and `wake#*`. Update the boundary through its owning stack. Keep connection management on the handler role. Disable request tracing and never log socket protocol headers or credentials.
4. Preserve all existing auth secret fields. Add the public API ID as `message_socket_api_id` only after all readers accept the new schema. Roll out fresh application processes through the normal coordinated path and verify the serving alias. Tickets are valid for 30 seconds, single-use and scoped to one login. API Gateway can disconnect an idle or long-lived connection. Reconnection obtains a new ticket and rechecks the inbox.
5. Web Push is independent. Generate a distinct P-256 VAPID key in the target's private environment. Store only the unpadded base64url encoding of the 32-byte private scalar as `web_push_key` and the monitored `mailto:` contact as `web_push_contact` in the auth secret. Review provider HTTPS access. Explicitly approve the [event and role switches](../../code-owners/notifications.md#device-alerts) in `push_policy` before enabling its global switch. The runtime has no policy write grant. A device must opt in.
6. With designated accounts, test an Admin saving while a current package Trainer is reading the same client, then another page and an open draft. Check unrelated staff, reconnect, permission removal, phone lock, opt-out and sign-out. Check for zero idle inbox requests. Verify the blue banner and optional device notification independently. Inspect stream errors and reconnect volume without logging identifiers.
7. To disable, turn off the push policy, remove the optional socket ID from the managed configuration and refresh the serving processes. Confirm ordinary inbox access. Remove incompatible optional secret fields before reverting to a strict older reader. Already accepted device notifications can still arrive until expiry. Keep the existing schema and stack for investigation.

### Client, package and Trainer alerts

1. Deploy the API that supports the [35 event types](../../code-owners/notifications.md#device-alerts). Messages work independently. The 11 additional events and the Admin grant for `client_created` need separate push activation. Check the [attendance switches](#attendance-alerts) separately.
2. After approval for the target, connect to its private PostgreSQL database. Verify the database name, schema and switch before changing anything. Save the initial row privately for comparison and rollback. Stop if the target differs or the global switch is off.

```sql
BEGIN;
SET LOCAL lock_timeout = '3s';
SELECT current_database(), version_num FROM public.alembic_version;
SELECT enabled, events FROM public.push_policy WHERE singleton FOR UPDATE;
```

3. For schema `20261231_0073`, add only missing role flags. Existing settings win, including explicit opt-outs. The API still checks current access for each delivery.

```sql
WITH desired AS (
  SELECT * FROM jsonb_each('{
    "client_created":{"owner":true,"admin":true},
    "package_added":{"owner":true,"admin":true},
    "trainer_created":{"owner":true,"admin":true},
    "trainer_profile":{"trainer":true},
    "availability_initial":{"owner":true,"admin":true},
    "availability_changed":{"owner":true,"admin":true},
    "trainer_permissions":{"owner":true,"admin":true},
    "trainer_rates":{"owner":true,"admin":true},
    "trainer_deactivated":{"owner":true,"admin":true},
    "trainer_reactivated":{"owner":true,"admin":true},
    "replacement":{"trainer":true},
    "trainer_reset":{"owner":true}
  }'::jsonb)
)
UPDATE public.push_policy AS p
SET events = p.events || (
  SELECT jsonb_object_agg(key, value || coalesce(p.events->key, '{}'::jsonb))
  FROM desired
)
WHERE singleton AND enabled AND jsonb_typeof(p.events) = 'object'
  AND EXISTS (SELECT 1 FROM public.alembic_version WHERE version_num = '20261231_0073')
  AND NOT EXISTS (
    SELECT 1 FROM desired WHERE p.events ? key AND jsonb_typeof(p.events->key) <> 'object'
  )
RETURNING enabled, events;
```

4. Run `COMMIT;` only after confirming exactly one row returned, the intended additions match, and all previous flags are unchanged. Otherwise run `ROLLBACK;` and investigate. To reverse a committed change, lock the row again, compare against the saved result and remove only flags added by this operation. Preserve subsequent edits.
5. Have a Trainer add a client with a package. Check the actor’s read copy and the eligible Owner and Admin inboxes and opted-in devices. Test a rate change with and without the Admin grant. Verify unrelated Trainers receive neither alert and no private values appear on the lock screen. The [audience matrix](../../code-owners/notifications.md#approved-message-policy) lists the expected recipients.

### Attendance alerts

Deploy the [attendance and cover rules](../../code-owners/notifications.md#direct-booking-transfer) first. Inbox delivery is independent of Web Push. For the reviewed developer policy, enabling all three Trainer switches brings 35 events from 57 to 60 enabled role switches. Reassignment reuses `assigned` and `removed`. No new service, event key or signing key is needed for cover.

In the authorised target’s private PostgreSQL session, record the database identity and save the policy returned under lock. Check each event is absent or an object of boolean flags. Stop for unexpected keys or a disabled global policy. Run only for approved roles. The defaults below enable missing roles while retaining explicit settings, including false. Existing unrelated events stay unchanged.

```sql
BEGIN;
SELECT current_database(), enabled, events FROM push_policy WHERE singleton FOR UPDATE;

WITH desired AS (
  SELECT jsonb_object_agg(k, '{"owner":true,"admin":true,"trainer":true}'::jsonb
                         || COALESCE(events->k, '{}'::jsonb)) AS additions
  FROM push_policy CROSS JOIN unnest(ARRAY[
    'session_completed','session_no_show','session_corrected'
  ]) AS attendance(k)
  WHERE singleton AND enabled
)
UPDATE push_policy SET events = events || desired.additions
FROM desired
WHERE singleton AND enabled AND desired.additions IS NOT NULL
  AND events IS DISTINCT FROM events || desired.additions
RETURNING enabled, events;

SELECT count(DISTINCT event.key) AS events, count(*) FILTER (WHERE flag.value = 'true'::jsonb) AS enabled_roles
FROM push_policy p CROSS JOIN LATERAL jsonb_each(p.events) AS event
CROSS JOIN LATERAL jsonb_each(event.value) AS flag
WHERE singleton AND enabled;
```

Compare every grant with the saved policy, including the original 20 events. Commit only if the expected changes are the sole differences. Zero rows updated means verify the policy is already correct, then roll back. Roll back any discrepancy. For reversal compare the current and saved policies under lock and remove only newly introduced switches that still match this operation. Preserve subsequent edits.

Have A hand a booking to B and B hand it to C. Check A receives the onward transfer, B loses access and C can open the client. Check completion, Late / No-show and a correction on separate eligible sessions. Verify the Owner, permitted Admins and A receive each authorised inbox item and foreground banner. Verify opted-in device alerts with no personal details. Check the actor gets no self-push, B receives no further changes, and correction leaves the credit count unchanged.

### Protected release operations

For a routine release, use the selected target's verified main build, image, live observation and private catalog. Keep the original evidence and operation identity throughout each stage. The protected phases consume their corresponding enablement flags and installed role ARNs from the configuration table above.

For upgrade preparation, the credential-free release workflow accepts optional `upgrade_bindings`, using the exact account/region/source/image/database/secret/network/expiry fields plus `operation_id`, `from_revision` and `to_revision`. It retains `schema-upgrade-review/review.json`. The protected upgrade workflow selects that successful manual preparation run and matching image run. Modes are explicit: `create`, `inspect`, `invoke`, `cleanup`, `cleanup-check`. Supply the retained stack ARN and previous upgrade run for inspection/invocation; invocation also takes `catalog_run`, `maintenance_run` and the reviewed `snapshot_arn`. Supply a fresh private probe receipt from this source and target using the currently packaged `read-schema.sql`. Earlier SQL digests fail the artifact check. Select the successful same-source maintenance `snapshot-check` run in state `snapshot_ready`. The executor verifies its operation, source, profile, deterministic snapshot ARN, live ownership tags, current physical database and the two staff-function markers. The available encrypted manual PostgreSQL snapshot must have been created after the catalog observation and at or after the recorded drain deadline. The hosting template and staff function must both still record zero concurrency. After an upgrade, collect a fresh private catalog at the destination head for rollout.

Before a cloud mutation, the operator flushes an exclusive local receipt and atomically replaces it on each transition. Before invocation it additionally marks the owned worker with the operation ID. Lost responses, failures or a stale earlier receipt cannot trigger an automatic repeat; inspect the actual schema through the read-only probe. Metadata inspection explicitly reports that it has not observed the database outcome. Cleanup is a separate owned-resource action and remains possible after expiry; archived migration bytes are read from an approved ancestor without executing old Python. Receipt upload runs even after failure. These guards are locally tested with simulated AWS, not live acceptance. New staff table grants and runtime/provider permissions must still be reconciled before switching the application onto an upgraded schema.

Portable hosting bindings may include `features` with exactly three boolean keys: `media`, `invitations` and `email_changes`. Omitting the object leaves all three disabled. Media enablement binds the target storage bucket and grants object get/put/delete only under `library/` and `recordings/`; invitation enablement grants only DescribeUserPool, AdminGetUser and AdminCreateUser on the selected pool. The role and permissions boundary match. Before activation, verify the actual bucket, CORS origin and Cognito invitation link against the deployed staff origin. Rendering this configuration does not activate features or send invitations. Current runtime table permissions are owned by `backend/app/runtime-grants.json` and verified/applied by the private upgrade service, not by replaying the historical bootstrap.

The prepared `release_maintenance.py` state machine retains original intent before provider writes, verifies the function revision and physical database ID, and uses cloud markers to prevent replay. Prepare `maintenance_bindings` with the existing profile/source/operation/expiry, function revision, database resource ID and previous concurrency, plus `hosting_stack_arn` and `hosting_template_sha256` from the exact hosting observation. Review its generated digest and separate IAM template. After protected `pause` → `inspect`, run `record-pause-create` → `record-pause-inspect` to review the concurrency-only change set, then `record-pause-execute` → `record-pause-verify`. Each subsequent step uses the original review and the preceding receipt run. After execution, verification reads the current stack template and requires `UPDATE_COMPLETE`, the retained execution intent and change-set ARN, exact stack/service-role/runtime ownership and the complete reviewed candidate template. Executed change sets may no longer exist; do not fetch them for post-execution verification. If execution was submitted but verification failed, recover with `record-pause-verify` and that original receipt, never rerun the backup batch. On an uncertain response, use inspection of the original operation; never rerun creation/execution blindly. The receipt retains metadata and nested operation identity, not raw templates. Only after the saved hosting template has concurrency0 and the observed Lambda timeout has drained can `snapshot` → `snapshot-check` proceed. A failed pause that rolls back to the old concurrency is inspectable, but is not verified or eligible for migration. Read-only recovery remains available after review expiry; new writes require an unexpired review. Snapshot creation does not change automated backup retention. The disabled manual `aws-maintenance.yml` workflow uses `AWS_MAINTENANCE_ROLE_ARN`, `AWS_MAINTENANCE_ENABLED`, the selected protected environment and shared environment concurrency group. Its role now includes exact hosting-stack/change-set access for this pause, without image-update, database-credential or migration authority. Review/install that role separately before activation. Upgrade IAM additionally needs read-only access to the hosting template to confirm the saved pause. Post-rollout resumption and finalization use the separate reviewed steps below; no activation or live execution is claimed.

Before a snapshot request, RDS must report the reviewed private, encrypted PostgreSQL instance as `available`. After submission, `snapshot-check` reads the original snapshot ARN and records `database_status` and `snapshot_status`. The backup milestone continues its bounded polling while the instance is `backing-up` or its snapshot is still being created. An available snapshot becomes ready once the database also reports `available`. For a timeout or unexpected state, use `snapshot-check` with the original operation receipt. A database validation failure names the RDS field that differed. [Snapshot checks](../../../backend/infrastructure/release_maintenance.py)

The manual main-only `aws-rollout.yml` inputs are `target`, `mode`, `verification_run`, `review_json`, `review_sha256`, `producer_runs_json` and optional `prior_run`. Use the successful exact-current-main `ci.yml` push/manual run ID for `verification_run`. Each dispatch authenticates that run's complete workflow verification inventory (including all five API-browser shards), its exact attempt and the current-source CodeQL run before obtaining AWS credentials. The resulting `rollout-verification.json` accompanies the operation receipt. Reuse completed verification for each step on the same main SHA. This preserves existing source gates and the one-hour write-review expiry. [Verification consumer](../../../backend/infrastructure/release_verification.py)

For `producer_runs_json`, use string run IDs under `frontend`, `image` and `catalog`. For a populated upgrade add the confirmed `upgrade` producer and the post-upgrade catalog. Omit `upgrade` for an observed unchanged schema. In the private review directory save the exact producer files `release-readiness.json` and `fitfinity-image-candidate.json`, and the current, already paused hosting `TemplateBody` as `paused-hosting.json`. Create `rollout-fields.json` with `operation_id` (32 lowercase hex characters), `expires_at` (Unix seconds within one hour), observed `stack_arn`, and the original `maintenance_marker`. For feature changes, add `feature_values` containing the reviewed hosting bindings including the three explicit booleans. With an external boundary also include `external_boundary` with the owning `stack_arn` and `logical_id`, and save its original TemplateBody as `boundary-owner.json`. Keep these files outside Git and the workflow inputs.

Compute the template and review hashes locally using the same planner as Actions. Inspect the candidate template and the public configuration in the resulting `rollout-review.json`. Supply only that review JSON and its printed digest to the workflow. The protected executor independently authenticates producer runs, source and target. [Template planner](../../../backend/infrastructure/release_plan.py)

```bash
PYTHONPATH=backend/infrastructure python3 - "$REVIEW_DIR" <<'PY'
import json
import sys
from pathlib import Path
from deployment_profile import fingerprint, load
from release_observation import digest
from release_plan import prepare

directory = Path(sys.argv[1])
def read(name):
    return json.loads((directory / name).read_text())

profile = load(directory / "target-profile.json")
frontend, image = read("release-readiness.json"), read("fitfinity-image-candidate.json")
fields, hosting = read("rollout-fields.json"), read("paused-hosting.json")
source = frontend["source_sha"]
if image["revision"] != source or not image["candidate_ready"]:
    raise SystemExit("Select matching successful release producers")
if frontend["profile_sha256"] != fingerprint(profile) or image["profile_sha256"] != fingerprint(profile):
    raise SystemExit("Select producers for the reviewed target")
owner = read("boundary-owner.json") if "external_boundary" in fields else None
plan = prepare(hosting, observed_template_sha256=digest(hosting), source_sha=source,
               image_digest=image["image_digest"], frontend_sha256=frontend["frontend_build"]["manifest_sha256"],
               profile=profile, feature_values=fields.get("feature_values"),
               boundary_template=owner, boundary_template_sha256=digest(owner) if owner else None)
if owner:
    fields["external_boundary"]["template_sha256"] = digest(plan["feature_review"]["boundary_candidate_template"])
review = dict(fields, source_sha=source, profile_sha256=fingerprint(profile),
              original_template_sha256=digest(hosting), candidate_template_sha256=digest(plan["candidate_template"]))
for name, value in (("candidate-template.json", plan["candidate_template"]), ("rollout-review.json", review)):
    with (directory / name).open("x") as output:
        json.dump(value, output, indent=2)
print(digest(review))
PY
```

The paused steps are `upload`, `upload-inspect`, `create`, `inspect`, `execute` and `verify`. Upload the immutable frontend once and inspect its original receipt. Create the change set without a prior receipt, then inspect, execute and verify using the preceding original rollout receipt. The fetch phase authenticates exact producer runs before AWS credentials. Each write requires a current-source review. Read-only recovery can inspect an ancestor release with original operation and evidence hashes. Keep the verified template paused until the separately reviewed resumption succeeds.

Before execution, the rollout receipt binds the change-set ARN, stack and service role, source SHA, image digest, frontend manifest and hashes of the original and candidate templates. After submission, rollout and resumption inspect the stack directly. Both the grouped milestone and standalone `verify` or `resume-verify` wait for `UPDATE_COMPLETE` with the reviewed candidate installed. An earlier completed state showing the original template stays pending. Use the retained execution receipt if the change set has already been removed.

On rollback or failure, inspect the receipt’s `stack_status` and `failed_resources`. These entries contain logical IDs and failed resource statuses from the newest stack-event page for the submitted operation. `earlier_stack_events_available` indicates additional history. If the installed rollout role lacks `cloudformation:DescribeStackEvents` on the reviewed stack, the receipt keeps the stack outcome and marks the event read unavailable. Inspect the stack with an authorized read-only operator.

Review both the operator policy and the CloudFormation service-role policy. The latter covers the underlying Lambda, IAM and distribution handlers for the reviewed change. The public feature configuration and effective boundary/role must agree before reopening traffic. A boundary held in another stack remains under that stack's existing authority. The routine operator reads its exact owner stack and verifies the currently installed policy version and sole runtime-role consumer. [CloudFormation permissions](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/control-access-with-iam.html) · [Release access planner](../../../backend/infrastructure/release_access.py)

`release_access.py` prepares replacement operator/service policies and matching permission ceilings from the reviewed profile and complete owned stack/resource metadata. It does not install them. The executor preserves the exact profile-derived CloudFormation service role and rejects drift in both stack and change set. Maintenance pause reuses the attached role implicitly; ordinary release explicitly passes it. AWS documents that [stack operators can use an attached service role without PassRole](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/using-iam-servicerole.html), so source change-set checks remain essential: IAM does not constrain the numeric Lambda concurrency value. Review both existing IAM owners and actual handler requirements before activation.

The prepared operator policy permits listing only the frontend bucket because [HeadObject returns403 instead of404 for a missing object without ListBucket](https://docs.aws.amazon.com/AmazonS3/latest/API/API_HeadObject.html). Object reads/writes remain restricted to its releases prefix; writes require AES256 encryption and an [If-None-Match condition](https://docs.aws.amazon.com/AmazonS3/latest/userguide/conditional-writes-enforce.html). These are source-prepared permissions, not evidence of installed policies or successful provider execution.

Prepare the review package locally from the target profile, a single saved stack object (not the DescribeStacks envelope), and the complete ListStackResources response:

```bash
python3 backend/infrastructure/release_access.py \
  --profile target-profile.json \
  --stack hosting-stack.json \
  --resources hosting-resources.json \
  --output release-access-review.json
```

This command makes no provider calls, refuses an existing output file and records hashes of the review and supplied observations. Saved JSON is not proof of freshness or authenticity: obtain and verify current observations before installation. The historical hosting IAM template owns `CloudFormationRole` and `HostingRole`; preserve those existing identities and reconcile their owner template rather than recreating them. The package is a proposal, not an installation change set or proof of effective permissions. Keep private source observations outside the repository.

To include an existing IAM owner-template proposal, add `--owner-template hosting-iam-owner.json --owner-sha256 <reviewed-canonical-template-digest>` to the command above. The digest uses `release_observation.digest` (canonical JSON), not a raw file-byte hash. The plan preserves HostingRole, CloudFormationRole, inline policy names and unrelated resources, adding two dedicated release permission ceilings. It rejects unknown attachments, boundary ownership and trust. Existing numeric-ID GitHub OIDC subjects are retained without conversion to name-only trust; verify the retained IDs and actual emitted subject against current GitHub configuration before installation. Both standard and retained numeric formats are tested. This does not configure GitHub OIDC claims, authenticate saved observations, create a change set or update IAM. Keep the candidate template private and review its exact delta and current provider-handler requirements before any execution.

The prepared hosting service policy scopes function configuration/code changes and PassRole to the selected runtime. Feature changes grant `iam:PutRolePolicy` only on that runtime role. A hosting-owned boundary additionally permits managed policy version operations on the exact boundary. For an external owner, add `--boundary-stack` and `--boundary-resources` to the access command above with that owner's saved single stack object and complete resource inventory. This keeps boundary updates with its owner and emits a separate `external_owner_handler_policy` for the exact managed policy. Retain current effective policy evidence and verify actual handler behavior in the destination before deployment. [Release access planner](../../../backend/infrastructure/release_access.py)

For a changed external boundary, run the separate owner operation during the recorded maintenance pause, before the hosting rollout change set. Use the already authorized owner session in a clean checkout of the reviewed source. It needs `iam:GetRole` on its own exact role to verify the IAM path as well as the original stack's authority and target policy reads. Prepare `owner-review.json` with the same `profile_sha256`, `source_sha`, `maintenance_marker` and `feature_values`, a distinct `operation_id` and expiry, `hosting_stack_arn` and `hosting_template_sha256` for the saved paused hosting template, and the rollout's `external_boundary` including its destination template digest. Set `owner_original_sha256` to the canonical digest of the saved original owner template. Set `operator_role_arn` to the existing independent owner's role and `service_role_arn` to the owner's actual attached CloudFormation role or JSON `null` if it has none. Use the same private files and journal directory through `create`, `inspect`, `execute` and `verify`. After a lost response, inspect the original operation. When the desired policy is already installed, supply the verified owner identity and digest directly to rollout. [Boundary owner command](../../../backend/infrastructure/release_boundary_owner.py)

```bash
python3 backend/infrastructure/release_boundary_owner.py "$OWNER_STEP" \
  --profile "$REVIEW_DIR/target-profile.json" --review "$REVIEW_DIR/owner-review.json" \
  --review-sha256 "$OWNER_REVIEW_SHA256" --hosting-template "$REVIEW_DIR/paused-hosting.json" \
  --owner-template "$REVIEW_DIR/boundary-owner.json" --journal "$REVIEW_DIR/owner-journal"
```

`release_rollout.resumption_plan` prepares a separate, expiring concurrency-only review from the exact template-verified paused rollout receipt and its collected artifact evidence. It rejects incomplete receipts, substituted source/evidence, reused operation IDs and invalid concurrency. A prepared plan is not permission or evidence that traffic reopened.

The same disabled `aws-rollout.yml` entry point now accepts `resume-create` → `resume-inspect` → `resume-execute` → `resume-verify` → `resume-health` → `resume-finalize` → `resume-finalize-inspect`. Keep the original paused-rollout metadata and add `resumption` with a distinct32-character lowercase hexadecimal `operation_id`, integer `expires_at` within the next hour for writes, positive integer `concurrency`, and string `verified_run` identifying the completed paused `verify` receipt. Recalculate the canonical review digest. Creation takes no prior resumption receipt; subsequent steps take the preceding resumption receipt's run. Use the same artifact producers. The fetch phase authenticates the completed paused receipt before AWS credentials; every step binds its review/evidence hashes. New creation/execution rechecks image scans, uploaded frontend bytes and catalog freshness. Expired reviews permit inspection/verification, never renewed writes.

`resume-health` checks the completed saved template, deployed CloudFront distribution and release prefix, Lambda alias/version/image and reviewed positive concurrency. It compares public frontend index bytes with the authenticated artifact and requires exact `/health/live` and `/health/ready` responses. Readiness includes database connectivity and migration heads; this does not establish login, provider delivery or physical acceptance. HTTPS requests reject redirects, arbitrary hosts and oversized responses. Failed health leaves maintenance ownership intact; retain the receipt and investigate the original operation.

`resume-finalize` repeats the release health checks, records durable intent and removes only the operation's maintenance/snapshot tags. Use `resume-finalize-inspect` with that original receipt after submission or a lost response. It checks current tag state and retains the original health observation and timestamp. Confirm the `maintenance_finalized` state before closing the operation. An uncertain outcome keeps the original journal for inspection. [Finalization](../../../backend/infrastructure/release_finalize.py)

### Private probe and upgrade CLI failures

The shared `schema_probe_operator.aws` adapter retains only an allowlisted AWS error code, a generic local CLI classification and numeric exit status. `LocalProcessTimeout` reports unavailable exit status and an uncertain outcome. Unknown tokens and raw provider messages remain suppressed. Use the retained receipt to distinguish request validation, authorization, resource readiness and timeout failures; a code alone does not establish whether application code ran. No automatic retry is performed. Inspect owned stack/function state before retrying, and preserve the original receipt.

Cleanup uses the original operation ID, template hash, successful review run and retained stack ARN. Expired reviews remain eligible for cleanup; never renew them by editing timestamps. Require a separate cleanup-check receipt with cleanup_verified/DELETE_COMPLETE before claiming resource deletion. A diagnostic-only source change still follows normal source/image binding gates before a fresh probe; it does not permit replaying an obsolete invocation.

Private probe/upgrade invocation uses explicit AWS CLI `--function-name`, `--invocation-type`, `--log-type` and `--payload` options with `raw-in-base64-out`; other operations retain `--cli-input-json`. CLI `ParamValidation` is classified as `CliParameterValidation`. Exit252 indicates a CLI syntax/parameter failure; inspect the sanitized code and reproduce with synthetic input before changing IAM. A local parse success does not establish live invocation acceptance.

### Deployment IAM installation and readback

Inventory image, hosting, maintenance, schema-probe and schema-upgrade roles before pausing traffic. Existing UI login or successful AWS authentication does not establish the current schema or all operator permissions. `portable_services.maintenance_access(profile)` owns maintenance role/boundary templates; `schema_probe_setup.prepare(secret_arn, vpc_id=..., profile=..., purpose="upgrade")` and `write_bundle(..., purpose="upgrade")` own the separate upgrade role and two boundaries. Render from the selected immutable-ID profile and exact migration-secret/VPC metadata. Do not copy developer identities into client templates.

For unused names, prepare a CREATE-only named-IAM change set; compare the uploaded original template and require exactly the expected additions (maintenance2, upgrade3). Existing names require inspection/adoption or an explicitly reviewed UPDATE, never replacement or repeat CREATE. Record account/region, canonical template hash, stack/change-set ARN and CREATE_COMPLETE. Then read actual role trust, permissions boundary, inline-policy names/content, attached policies and each boundary's default policy version against the reviewed template. IAM installation is distinct from effective execution acceptance.

Only after installation configure repository variables AWS_MAINTENANCE_ENABLED/AWS_SCHEMA_UPGRADE_ENABLED and the protected environment's AWS_MAINTENANCE_ROLE_ARN/AWS_SCHEMA_UPGRADE_ROLE_ARN. Variable configuration triggers no operation. Reprepare expired maintenance/migration metadata after setup; retain original receipts for uncertain operations. Complete a current-role inventory before downtime, then use the existing protected workflows. The eventual unified bootstrap/milestone orchestration is planned, not currently delivered. Journey owns dated developer setup evidence; local review folders and expiring GitHub artifacts are supplementary evidence, not the sole operational record.

### Maintenance runtime binding and legacy recovery

A new pause retains `runtime_sha256` before provider writes. Subsequent maintenance steps compare execution configuration against that retained baseline; provider revision, last-modified and lifecycle status metadata are excluded because they can change during maintenance. Initial pause still requires the exact reviewed revision. Original receipt identity, runtime ownership, database identity and expiry checks remain required. Never edit a receipt to supply a missing baseline or change its review digest.

A legacy pause receipt without this fingerprint still fails ordinary inspection if its original revision changed. For an unadvanced pause only, prepare a **new** maintenance review with the current source, a distinct operation ID, current revision, original positive concurrency, database/hosting identity and unexpired deadline. Include `prior_identity` copied exactly from the authenticated original pause receipt (profile/source/operation/review hashes). Select that original successful pause run as `prior_run`; do not select a later generic failed receipt. `adopt-pause` verifies zero concurrency, the old marker, no snapshot marker, unchanged reviewed positive-concurrency hosting template, stable stack and absence of the old operation's deterministic change set/snapshot before journaling and transferring only the maintenance marker. It does not resume, change the image or create a backup. If the old operation advanced, recover that original operation instead. After any uncertain transfer inspect the new intent; never edit receipts or replay the transfer.

### Protected deployment milestones

Rollout change-set validation accepts a reported Dynamic ResourceAttribute dependency only when the entire property is unchanged and its nested GetAtt or Sub expression actually references the reported attribute of a reviewed modified resource. Sub escapes and variable-map overrides are respected. Replacement and recreation remain forbidden. A rejected inspection leaves the prepared change set unexecuted; retain its receipt and inspect before recovery, rather than rerunning the deployment batch.

Use existing canonical workflows and protected environments. Their artifact identities, enablement flags and user approvals remain unchanged. Each batch writes `milestone_phase` alongside the original canonical receipt. A failure stops immediately; use the corresponding existing individual recovery mode and retained receipt, never rerun the whole batch or silently retry a mutation. Each batch has a25-minute bounded execution budget inside its30-minute job; provider pending states are polled read-only, rollback/failed states stop. Expired review metadata is never extended automatically.

| Workflow / mode | Reviewed actions under one approval | Completion / boundary |
| --- | --- | --- |
| Release Maintenance / `backup` | Fresh pause, or explicit adoption when `prior_identity` is supplied; inspect/drain; create, inspect, execute and verify the concurrency-only CloudFormation pause; create and inspect one owned encrypted snapshot. | `snapshot_ready`; application remains paused. Obtain the original pre-upgrade catalog before requesting this backup. |
| Roll Out And Resume Application / `deploy` | Conditional immutable frontend upload and inspection; create, inspect, execute and verify the reviewed hosting update. | `template_verified`; application remains paused. Supply reviewed metadata and authenticated producer runs; leave `prior_run` empty. |
| Roll Out And Resume Application / `resume` | Separate resumption review/verified rollout; create, inspect, execute, verify, public health, finalize and finalization inspection. | `maintenance_finalized`; exact public frontend and API readiness verified. Requires explicit reviewed positive concurrency and a fresh approval; leave `prior_run` empty. |

These are three milestone entry points, not a fully automated end-to-end release coordinator. Source CI is reused through the existing exact-main verification gate; batch modes do not run application CI again. Private worker creation/invocation/collection/cleanup, image publication, artifact preparation and any separately owned IAM update retain their existing workflows and evidence requirements. Do not merge IAM owner authority into a routine release role to eliminate an approval.

**Renewing a verified recorded pause.** When an operation has reached `paused` with `pause_record.state=template_verified` but its review expired, first retain the successful read-only verification receipt. Prepare a new current-source review with a distinct operation ID, fresh expiry/current function revision, original positive resume concurrency, exact current database/hosting identity and the current zero-concurrency template hash. Include `prior_identity` from the original maintenance receipt and `prior_pause_record_sha256`, computed by `release_observation.digest` over its nested `pause_record` (distinct from the compact approval hash emitted by `maintenance_operator`). Supply that successful verification run as `prior_run`. The protected `backup` milestone checks the retained record, unchanged runtime, zero concurrency, original marker, stable exact template and absence of any original snapshot request/resource before transferring the maintenance marker. It preserves the old record as `adopted_recorded_pause`, drains again and creates one new owned snapshot; it does not repeat the completed CloudFormation update. Pending/failed/unverified pause records and operations with snapshot intent are ineligible. A lost adoption response requires inspection of its new receipt, not another transfer. This is explicit new approval, not an extension or edit of the old review.

**Long approval waits and catalog freshness.** Preserve original reviews and producer runs. Upgrade `catalog_run` accepts an existing run ID, or a JSON object with string run IDs `{"current":"123","baseline":"122"}`. Both must be authenticated current-source catalog producers; their entire catalog contents except observation time must match. The owned snapshot must still follow both the original baseline and the maintenance drain; the corroborating catalog must be fresh at invocation. For rollout/resumption, keep the original `producer_runs_json` entries and optionally add `"fresh_catalog":"123"`. That producer must reconfirm the same catalog and full grant contract; it does not replace the original evidence or extend review expiry. A different schema/privilege/role observation is a hold, not an automatic renewal.

**One-time live prerequisites before the next release.** Verify actual hosting operator/service-role policies and ceilings against `release_access.py`; its replacement policy deliberately retains selected-database `rds:DescribeDBInstances` for release observation. Verify any separately owned runtime boundary and reviewed media/CORS/feature bindings before rollout. The boundary-owner review can retain the existing `operator_role_arn` path, or explicitly identify a direct IAM user using `operator_user_arn`, immutable `operator_user_id` and `service_role_arn`. Direct STS Account/Arn/UserId must match exactly; root, assumed sessions and wildcard user identities cannot enter that path. No IAM installation is implied by preparing a plan. Existing expired probe/upgrade workers require their original ownership-bound cleanup and cleanup verification before current-source recreation. Review expiry does not delete workers or reopen traffic.

AWS run summaries identify the **requested operation** for that invocation (for example COLLECT, UPGRADE (INVOKE), BACKUP, CLEANUP-CHECK or RESUME), separately from the generic workflow guide. Manual run titles include the purpose; coordinated child titles retain `Release operation <id>` for exact reconciliation. A purpose label describes the request, not success or approval. Fixed-purpose workflows identify image publication, observation, preparation or coordination. The main application CI display name is unchanged.

### Continue an already-backed-up release after an orchestration change

`schema_upgrade_artifacts.py` accepts an explicit original backup source in the existing `maintenance_run` input: `{"run":"ORIGINAL_SNAPSHOT_READY_RUN","source_sha":"ORIGINAL_40_CHARACTER_SHA"}`. Supply `catalog_run` as `{"current":"FRESH_CURRENT_SOURCE_CATALOG_RUN","baseline":"ORIGINAL_PRE_BACKUP_CATALOG_RUN"}`. Ordinary numeric maintenance run IDs keep the existing same-source requirement. The JSON form does not renew an old review or make an old image current: use a fresh current-source upgrade review, accepted image and normal environment approval.

The workflow authenticates the maintenance producer and embedded source, authenticates the baseline catalog against that original source and the fresh catalog against the current source, and preserves the original maintenance receipt unchanged. `backup_transition.py` requires ancestor provenance and matching tracked application/migration inputs, including file modes and deletions. Only documentation, workflow definitions, Python infrastructure operators and the named infrastructure/quality/CI verification owners are excluded; unknown paths, application code, migrations, Docker/dependency inputs and packaged `read-schema.sql` remain protected. This compatibility check is separate from application CI reuse and does not waive current verification or image scanning.

Before invoking the worker, the operator independently recomputes the transition; compares entire old/current catalogs except observation time; verifies the original snapshot's tags, database identity, availability, encryption and creation after original observation/drain; checks the original runtime fingerprint, maintenance/snapshot markers, zero concurrency and recorded CloudFormation pause. It records original/current sources, input fingerprint and original receipt/catalog hashes in the invocation receipt. Snapshot tags and runtime maintenance ownership are not rewritten; rollout/resumption/finalization retain the original marker. No new backup is silently created.

**Explicit forward-migration handover (requires this change to pass CI and merge before use).** When application/migration inputs changed, the ordinary continuation above must reject them. Do not substitute source IDs or retry backup. From a checkout containing both exact commits, generate review metadata using authenticated original `snapshot_ready` maintenance and pre-backup catalog documents:

```bash
python3 backend/infrastructure/backup_handover.py \
  --maintenance ORIGINAL_MAINTENANCE_RECEIPT.json \
  --baseline ORIGINAL_CATALOG.json \
  --source EXACT_CURRENT_40_CHARACTER_SHA > handover.json
```

Review both sources, their input fingerprints, original receipt/catalog hashes and from/to migration revisions. The original catalog must be at the original source's migration head; the new source must descend from it and strictly extend the unchanged migration chain. The packaged catalog SQL must be unchanged. Add the complete generated object as `handover` in the existing `maintenance_run` JSON alongside `run` and `source_sha`; keep the original/current `catalog_run` pair above. This is explicit metadata for the normal protected invocation approval, not a new workflow, renewed historical approval or an instruction to execute immediately. The artifact collector authenticates the original producer and recomputes the proposal; readiness recomputes it again before invocation. A supplied object cannot bypass live pause/runtime/database/snapshot checks. The completed upgrade carries this proof into rollout, which preserves the original maintenance marker. Later rollout-source changes still require identical application/migration inputs relative to the completed upgrade source.

This does not certify backup restoration or rule out out-of-band row edits from matching schema metadata. Any suspected database write, uncertain earlier upgrade, changed runtime, incompatible source or mismatched catalog requires investigation and a separately reviewed recovery/backup decision. Keep the original backup protected. If approval expires, prepare fresh evidence; never edit retained receipts to extend validity.

### Application CI reuse

**When changing deployment workflow code:** push the changes through the normal PR process. Do not manually skip jobs or disable checks. The `verify / scope` job decides whether the application suite can reuse a qualifying successful full main run. Its job summary names the reused run or says full verification is required. A new commit still receives fresh checks; eligible reuse avoids repeating the expensive application suites.

| Change | Expected application-suite treatment |
| --- | --- |
| AWS workflows (`.github/workflows/aws-*.yml`), infrastructure operators and their offline verifier, or documentation | Eligible for reuse only when the seven-day baseline and identical application-input checks pass. |
| Application code, migrations, dependencies, runtime image/build inputs, application tests or general CI workflow configuration | Full application verification; a workflow-only change is not automatically eligible. |
| Reuse/verification policy owners (`ci_scope.py`, `release_verification.py`) or `read-schema.sql` | Full application verification even though these files live under infrastructure. |
| Missing, expired or invalid baseline evidence; unknown changed paths | Full application verification. |

Infrastructure verification, quality checks, backend checks and current-source CodeQL remain fresh. After merge, use the successful **current-main** CI run ID for image/deployment evidence; do not supply an older baseline directly as if it tested the new source. This CI policy does not extend AWS review expiry, schema observation freshness, snapshot validity or scan exceptions, and does not remove environment approvals.

Application CI may be reused for **seven days from the original run creation time**, never extended by reruns. `backend/infrastructure/ci_scope.py` selects a successful full main run from the most recent30 runs. It requires ancestor provenance and identical Git tree entries (path, mode and blob) for all application inputs. Unknown files, frontend/backend code, migrations, dependencies, runtime Dockerfile, test/build configuration and CI policy owners require fresh application execution. Infrastructure operators, AWS workflow definitions, offline infrastructure verifier owners and docs may differ; they retain fresh infrastructure/quality/backend checks and current-source CodeQL. A newer failed main run with equivalent application inputs prevents fallback to an older success. Missing/expired/incomplete evidence falls back to full CI. Reuse never chains through scoped runs.

The three required aggregate job names remain unchanged and succeed only after either complete execution or explicit scope evidence with expected skipped jobs and fresh checks. Image/rollout still receive the current-source successful main run ID; `release_verification.py` independently authenticates its reused full application baseline and current-source CodeQL before credentials. The current verification run also expires after seven days. Run CI - Staff Verification manually on main when evidence expires; no source change is needed. Image scans, release reviews, catalog freshness, protected approvals and snapshot ownership retain their separate lifetimes.

This policy change itself requires full CI because policy owners and workflow wiring changed. Future eligible control-plane fixes avoid full application reruns. A green scope result is not deployed acceptance.

### Upgrade stack handoff

For inspect/invoke/cleanup, pass `prior_run` from the owned worker operation. After checking its identity, the execution owner resolves an omitted `stack_id` from that authenticated receipt. An explicit conflicting ARN fails; no discovery by guessed name or adoption of an unrelated worker is permitted. Cleanup-check without a prior receipt still requires an explicit retained ARN. An uncertain invocation must never be replayed.

### Developer deployment configuration

Collect current IAM/configuration evidence with the standalone read-only script (AWS CLI authentication is supplied by CloudShell):

```bash
python3 deployment_config_audit.py --profile target-profile.json --output deployment-config-report.json
```

The repository owner is `backend/infrastructure/deployment_config_audit.py`. Use the existing reviewed target-profile JSON; do not paste credentials. The report contains role trust, inline/managed policies, boundary and stack ownership, hosting inventory, runtime environment **names** and boolean feature flags. It never requests secret values and performs no AWS changes. Failed reads stay unverified. Review actual owners with `release_access.py` before preparing IAM updates; source templates and offline tests do not establish installation. Temporary probe/upgrade workers remain owned by their original operation receipts; retain them for inspection or perform their explicit cleanup/cleanup-check steps, never assume expiry deletes them.

For the developer rehearsal, repository activation variables are `AWS_IMAGE_RELEASE_ENABLED`, `AWS_SCHEMA_PROBE_ENABLED`, `AWS_SCHEMA_UPGRADE_ENABLED`, `AWS_MAINTENANCE_ENABLED` and `AWS_ROLLOUT_ENABLED`; enabled values are the exact string `true`. Keep rollout disabled until hosting permissions are verified. Store the corresponding role ARN variables in the protected `aws-test` environment, as listed in section10. These are non-secret settings; OIDC requires no long-lived AWS access keys. Setting variables alone dispatches no operation.

### Continue rollout after a completed upgrade

When a successful upgrade retained an earlier pause/backup marker, preserve that exact marker. In rollout `producer_runs_json`, use the numeric `upgrade` run plus explicit `upgrade_source` (its full commit SHA). Frontend, image and catalog remain bound to the current release source. The authenticated upgrade must be successful and prove the original maintenance identity and any backup transition. The upgrade source must be an ancestor with identical protected application, migration and schema inputs. Missing or changed proof stops upload, rollout and resume before provider effects.

This does not repeat migration, create a replacement snapshot, retag maintenance or extend approvals. Fresh current-source catalog, scan acceptance and reviewed template hashes remain mandatory. After the source fix is merged and main checks pass, prepare fresh release evidence, use the existing rollout `deploy` milestone while paused, then separately approve `resume`. Live/provider acceptance remains pending.

During discovery, collect both AWS configuration/state (runtime, hosting, image, IAM/access, network and required feature settings) and private database schema/runtime grants. Bind both to the reviewed target and selected release, refresh expired observations, persist producer/operation identities and pass authenticated results downstream without manual copying of IDs. Stop on missing authority or conflicting evidence; do not infer successful deployment from metadata. Existing workflows and approvals remain. This is required future orchestration behavior, not an installed capability.

CloudFormation change-set review distinguishes direct template changes from unchanged attribute dependencies. An unchanged Fn::GetAtt may appear as Dynamic/ResourceAttribute when its referenced resource changes. Accept only the exact retained reference to another reviewed Modify, with RequiresRecreation Never and Replacement False; require all direct changed properties as before. A successful DescribeChangeSet alone does not mean execution passed validation. Preserve the receipt and inspect before retrying.

After UPDATE_ROLLBACK_FAILED, inspect the latest resource error before continuing. For Lambda VPC validation the CloudFormation service role and its boundary need region-bound ec2:DescribeSecurityGroups, ec2:DescribeSubnets and ec2:DescribeVpcs; these Describe APIs use Resource "*". Correct the separate IAM owner stack, then continue the original rollback without skipping resources. Poll describe-stacks: there is no stack-update-rollback-complete CLI waiter. UPDATE_ROLLBACK_COMPLETE permits fresh observation and a newly reviewed release, but never counts as successful deployment. Recheck the restored template, image/alias, feature state, maintenance marker and concurrency; rebind changed IAM fingerprints before further writes.

Lambda UpdateAlias authorization must include the unqualified function ARN in the CloudFormation service policy and boundary, even when the request targets the configured alias. The release policy retains the configured alias ARN as well. Keep the function exact; do not broaden to wildcard functions. After alias-related rollback failure, correct the separate IAM owner, continue rollback without skipping ApiAlias, then verify the restored alias/version, template and paused concurrency. A retained version created before rollback may remain; its existence is not deployment success or authorization to delete it.

CloudFormation also resolves unchanged WebACL attributes during updates. The release service policy and matching boundary require `wafv2:GetWebACL` and `wafv2:ListTagsForResource` on the exact regional ARN observed in the hosting stack `RegionalWebAclArn` output. Do not grant firewall mutation actions. After a completed rollback, preserve retained versions and verify current state before preparing a fresh operation.

### Deployment diagnostic receipts

Shared rollout, maintenance and schema-upgrade failures retain `error` and `failed_stage` alongside original operation intent; milestone receipts also retain their existing phase. AWS diagnostics expose the fixed service/operation and an allowlisted error code. Local timeout means the request may already have reached AWS; inspect the original operation before any retry. Empty successful CLI responses remain valid; invalid JSON is a separate response-contract failure. Health diagnostics identify `index.html`, `health/live` or `health/ready`, safe HTTP status or invalid JSON/connection failure, without logging bodies, headers or credentials. Unexpected exceptions stay sanitized. These diagnostics do not turn a failed health check into success or authorize replay, rollback or deletion. Historical generic receipts cannot recover an exception that was not recorded. S3 journal failures also retain the operation and allowlisted code in the coordinator receipt. Only an explicit NoSuchKey/GetObject response permits first-record initialization (including the AWS CLI numeric `reached max retries` annotation when retries are disabled); AccessDenied, NoSuchBucket, precondition/conflicting-write failures and unknown errors remain holds. An IAM simulation or empty prefix alone does not identify the actual runner failure. Inspect the retained code and original journal before continuation; do not broaden permissions or replay writes from a generic error.

### Coordinated release and explicit recovery

#### Reuse a standalone published image after a scan hold

Use `image_run` only when `AWS - Build Scan And Publish Image` produced the approved image. Verify the first-attempt producer against `evidence_run` in the [developer policy](../../../backend/infrastructure/developer-scan-waiver.json). If the producer was `AWS - Coordinate Release`, follow [coordinator recovery](#explicit-recovery-of-an-image-scan-hold) below. For a standalone image, start an approved fresh manual coordinator with the original image run ID as `image_run` and leave both recovery inputs blank. Preserve the original publication and leave the automatic coordinator unapproved.

Preflight authenticates the same-repository main/manual producer, source/verify success and image failure, complete bounded artifact inventory/checksum, and its external exact-source CI receipt. Both current-main verification and original application verification are required, with ancestor-identical application/test/build/dependency inputs. The existing original-source preparation verifies the entire backend manifest and matching locked dependencies; current operators and waiver remain separate. No archived code executes during artifact authentication.

At the image stage, the image role reads repository ownership, the exact manifest/config digest and fresh COMPLETE scan under the current waiver before any new release claim or stage intent is written. A rejection holds without rebuilding, starting a scan or claiming the release. A successful import records separate accepted and original candidate documents plus authenticated provenance, then follows ordinary observation/preparation/backup/migration/rollout/resume/cleanup against the original application source. The original failed candidate is never rewritten. Later stages neither rebuild nor repeat the initial scan; downstream scan freshness/expiry guards still apply. Existing uncertain-write and target-ownership holds are unchanged; later recovery can identify the imported application through the recorded coordinator context.

#### Explicit recovery of an image-scan hold

Use a fresh manual coordinator run with `recovery_run` set to the original failed coordinator; leave `continuation_run` blank. Current-main CI/CodeQL and original seven-day application verification must pass. The original first-attempt canonical coordinator must be finished failed/cancelled and its source an ancestor with identical application/test/build/dependency inputs. Do not approve an automatically queued ordinary release in place of recovery.

The complete archive digest must authenticate an image-only held result and its failed published candidate. The original target claim must still own a release with no completed stages and exactly the pending `image / dispatch_intent` and reviewed inputs. Recovery prepares a separate checkout of the exact original Git source, verifies the complete backend file manifest and copies only matching locked dependencies from the current operator checkout. The current recovery operators and scan policy remain separate from original application source.

Using the existing image role, recovery reads repository ownership/configuration, the exact retained ECR manifest/config digest and a current COMPLETE scan. It neither builds/pushes an image nor starts a scan. Normal severity policy or the exact approved developer waiver still checks target, digest, runtime, every finding and expiry. A stale/missing scan requires a separately authorized scan action; it cannot silently trigger publication.

After those checks, one conditional completion preserves the original operation ID and records the original failed candidate, pending inputs, authenticated artifact/producer, current recovery context and new acceptance receipt together. No failed flags or original receipts are overwritten. The same-run handoff then executes the existing observation, preparation, backup/migration when required, rollout, resume and cleanup stages against the original application source. Unlike upload recovery, no frontend exists at the image-stage hold: frontend preparation occurs normally from that original verified source. It does not reuse a nonexistent upload artifact.

Repeated image execution, another recovery owner, a changed target claim, mismatched source/manifest/findings, expired approval and uncertain conditional writes stop. This path does not automatically retry a second interrupted recovery; inspect its retained stage intent and evidence. Existing upload/catalog recovery below remains separately bound. Live deployment and login activation require the protected run to complete and are not established by offline recovery tests.

#### Boundary hold after migration and before upload

Use the [manual boundary and recovery procedure](manual.md#check-the-api-permissions-boundary) for the separate IAM owner, canonical hash, GitHub variable and protected dispatch. The [operator](../../../backend/infrastructure/prepared_recovery.py) authenticates the completed upgrade, unchanged application inputs, original archive and missing rollout journal before accepting this specific hold. It uses the ordinary rollout with a fresh catalog. An interruption after an upload intent follows the separate path below.

#### Explicit recovery of an interrupted inline frontend upload

The coordinator's optional manual `recovery_run` input selects one **completed, failed or cancelled first-attempt coordinator run**, not a standalone rollout run. Leave it blank for normal deployment. Recovery requires a fresh manual run and the existing protected-environment approval; automatic triggers and reruns cannot enter this path. Current-main CI/CodeQL and the original release's seven-day verification are reauthenticated. The original source must be an ancestor with identical application/test/build/dependency inputs. This preserves the original image and frontend; it does not rebuild or publish them.

Recovery is limited to a durable `rollout / dispatch_intent` after the first11 stages, with a hash-chain-authenticated upload/upload-inspect receipt and no hosting change-set or execution intent. The original target claim must still match. The archive digest, selected frontend manifest and every per-object checksum are checked; archived source is never executed. The release record retains all completed stages, original pending operation, review, upload receipt, producer and journal anchor. A conditional record update assigns exactly one recovery run before provider effects.

The approved recovery performs these operations in order:

1. Recheck the original hosting template, maintenance markers and zero runtime concurrency.
2. Retain the exact predecessor target and read-only preflight phase. Check current creation prerequisites and the original image’s fresh complete scan **before deleting any observer**. These checks are repeated by the normal create path; scan refresh is a separate action, never an implicit image rebuild. Delete only the owned catalog-probe stack and verify deletion. Its deployed function enforces its old expiry, so changing a local review cannot make it usable again. Create a fresh reviewed read-only probe under a new operation ID and invoke the fixed catalog observation. Require the complete catalog, except observation time, to match the original post-upgrade observation. Preserve both worker identities in recovery evidence.
3. Persist fresh rollout approval for the unchanged source/template/operation, retaining the expired original review. Recover immutable frontend bytes using a separate ten-minute receipt-bound upload review. Matching objects are read and verified; a missing submitted object receives at most one conditional exact-byte attempt under that review. A missing previously verified object or changed content holds recovery. Journal intent precedes every write; another absent attempt cannot replay under the same review.
4. Recheck fresh catalog, live image scan and uploaded objects through the existing rollout guards. Complete the paused rollout, then the existing resumption, health and maintenance-finalization sequence. Clean up the retained upgrade worker where applicable and the newly created probe, verifying both deletions.

Backup, migration and image publication are not repeated. Original review timestamps and completed stage evidence are not rewritten. Recovery receipts bind the current operator-code run; the release ledger retains the original application source. Ordinary second initialization and uncertain writes still hold for inspection.

A fresh manual run may name the latest failed recovery in `continuation_run`, while `recovery_run` still names the original deployment. Both runs must be finished failed/cancelled first-attempt canonical main coordinators with ancestor sources. The durable claim must match that predecessor and preserve the original upload/pending/review. The complete predecessor probe journal must end at one of these narrowly accepted boundaries:

- Exact bound `collect / invoke_requested` with a created observer and verified predecessor deletion.
- `replacement_preflight` bound to the planned operation and SHA256 of the retained target, with no creation or deletion acknowledgement in that attempt. This phase performs only reads; it may preserve a target already deleted by an earlier attempt.
- Exact `cleanup-check / cleanup_verified / DELETE_COMPLETE`, jointly bound to the durable deletion receipt and the predecessor’s original review, operation and stack ARN, with no creation acknowledgement. This accepts the legacy cleanup receipt lacking a stack ARN only when the durable proof supplies the exact matching predecessor.

An uncertain cleanup/create request, submitted create without acknowledged recovery state, observed catalog, rollout renewal or changed ownership is rejected. The conditional claim archives the entire previous recovery, target and journal anchor before effects; it never clears history. Lost acknowledgements hold rather than replay.

This explicit continuation deploys the **original immutable image and frontend**, not current-main application changes. Unlike initial recovery, current test/dependency changes need not be identical to that historical artifact: current operator-code verification and original application verification remain separate gates, and archive/manifest/image/SQL/source checks still bind the original bytes. It is not CI reuse for changed application inputs, and current dependency updates must not be reported as deployed. Only archived frontend bytes are extracted; archived code is never executed.

The continuation rechecks pause ownership and replaces only the observer named in the failed recovery, using its retained template, operation and stack ARN for cleanup. That observer's deployed one-hour expiry cannot be renewed by editing a local review. For an already-deleted target it rechecks the exact retained ARN, ownership tags and template through cleanup-check and requires DELETE_COMPLETE before creation; it never repeats deletion. A preflight failure in another continuation preserves that deleted-target identity. Fresh catalog collection and the remaining rollout/resumption/cleanup follow the same checks above. This is not an automatic retry or general recovery for uncertain deletion/creation, rollout or resume. The original read-only standalone recovery modes retain their separate restrictions.

After verifying current main and the original failure, a separately authorized operator may select **Run workflow**, target and the original coordinator run ID in `recovery_run`. Review the above worker replacement and rollout/resumption effects before approving that job. Do not approve an automatically queued ordinary release in place of this explicit recovery. Offline tests are not live AWS acceptance.

#### Entry points and prerequisites

`AWS - Coordinate Release` (`aws-release.yml`) is a separate entry point; existing manual workflows remain available. It starts manually or after successful current-main application CI. CodeQL completion is not a second trigger. The eligibility job watches an existing trusted same-source CodeQL run for up to 180 seconds if still pending, then authenticates the complete evidence again. A missing, failed or still-pending scan holds deployment; after resolving it, use the manual coordinator entry without rerunning application CI. Eligibility authenticates both complete gates and any permitted seven-day identical-application baseline; a single successful trigger does not establish all prerequisites. The coordinator uses the exact selected verification run for image publication and never invokes the application CI suite itself. The current coordinator runs stages inside one protected job. [Manual stage forms](manual.md#manual-stage-forms) remain separate entry points. Backup review hashes follow the maintenance operator’s canonical serialization.

The [release workflow](../../../.github/workflows/aws-release.yml) checks eligibility on main. The protected `coordinate` job runs only for `source_verified`. Its normal sequence covers image preparation, observation, backup, any required migration, rollout, verification, resumption and cleanup. See [protected coordination](#protected-coordination-and-recovery) for the recovery boundaries.

Source and target identify a release record in the private S3 journal. Conditional ETags prevent competing writers; immutable history precedes pointer updates. Verify original stage inputs and receipts before advancing. For earlier releases that dispatched separate child workflows, authenticate the original source, workflow, correlation ID, attempt and artifact digests before considering recovery. A cancelled stage, missing evidence or uncertain write requires reconciliation. Never replay an unconfirmed dispatch.

Setup remains separate and must be reviewed before enabling:

- Render/install `journal_setup.coordinator_template(profile)`: retained private journal bucket, coordinator role/boundary with journal access plus target-scoped GetTemplate for the hosting and hosting-access stacks and DescribeStacks for the two worker stacks. No application or IAM mutation permission is granted to the coordinator.
- Apply `journal_setup.augment_operator` through each existing owner for receipt-writing child operators. Configure repository `FITFINITY_JOURNAL_BUCKET` to the exact generated bucket and environment `AWS_JOURNAL_ROLE_ARN` to the generated coordinator role.
- Set repository `FITFINITY_RELEASE_CONFIG_JSON` to an object containing `target`, `profile_sha256`, and `probe`. The target must resolve to the same profile. `probe` contains reviewed `db_host`, `db_name`, `migration_secret_arn`, `subnet_ids` (two), and `security_group_id`. These are identifiers, never database credentials. Source, image digest, SQL hash and expiring operation identity are generated from authenticated evidence. Optional `email` holds sender/identity/dispatch-secret/configuration-set metadata; `email_boundary` binds the actual external owner and installed template hash. Use the complete generated JSON from [email setup](../email.md#github-json-update), preserving target/profile/probe. Coordinator reviews freeze these values; manual upload/create/deploy verifies the same intent before AWS authentication, while recovery preserves its original review. Cognito is unchanged by the coordinator; authentication activation requires the separate provider update described below.
- Existing image, probe, maintenance, upgrade and rollout enablement flags/roles must be configured. `AWS_ORCHESTRATION_ENABLED=true` opts in; `FITFINITY_AUTO_DEPLOY_TARGET` selects the target for automatic main triggers. Keep the flag off until setup and the draft are reviewed.

Workflow concurrency serializes releases by target. The protected job also locks the selected environment and has a 180-minute timeout. Both groups disable cancellation of in-progress work. Never approve an obsolete queued revision. Check the target journal and original run before deciding whether an interrupted attempt can continue.

### Recovery audit across all release milestones

The reusable `.github/workflows/infrastructure.yml` installs locked Node dependencies with `npm ci --ignore-scripts` before running the infrastructure wrapper. The YAML contract guard imports the locked parser; setting up Node alone is insufficient on a clean AWS workflow runner.

The coordinator attaches a read-only `recovery` diagnosis to held/waiting results. It reads the target's owning journal even when main has advanced, checks complete bounded GitHub run inventory and correlates the original source/workflow/operation/attempt. The report explicitly sets `mutation_authorized=false`, `resource_state_checked=false` and `receipt_authenticated=false`: classification is not AWS inspection or recovery acceptance. An unavailable inspection preserves the original failure and holds.

At every milestone: before a dispatch intent exists, prepare only against current verification and unexpired evidence; after intent exists, never infer rejection from an absent run. A running child is observed, not duplicated. A successful child must have its original receipt authenticated before journal advancement. A failed/cancelled child requires the stage-specific checks below. If a journal acknowledgement is lost, reread the conditional pointer; immutable history alone is not completion. A newer source cannot take ownership of an unfinished release.

| Milestone | Evidence and safe inspection after interruption | Continuation boundary |
| --- | --- | --- |
| Image | Exact original run/artifact, ECR digest, scan and acceptance receipt | No automatic rebuild/push; publication success is not deployment success. |
| Observation | Runtime/database observation, physical identities and freshness | A new read can be prepared; stale observations cannot authorize later writes. |
| Prepare | Original preparation artifacts, source/profile and all review expiries | Regeneration must be explicitly bound; never extend a retained expiry. |
| Probe creation | Original create intent, exact stack ARN, ownership tags and template hash | Inspect creation state; do not create a replacement because the runner timed out. |
| Catalog | Original invocation and read-only catalog receipt, revisions and grant evidence | A missing response is not a valid catalog; require fresh authenticated evidence. |
| Backup | Retained `milestone_phase`: pause → `inspect`; pause change set → `record-pause-inspect`/`record-pause-verify`; snapshot → `snapshot-check` | Inspect runtime revision/concurrency, maintenance marker, drain, installed paused template, physical DB and snapshot ownership. Never restart the whole backup batch. |
| Upgrade preparation | Original review, compatible source/schema, verified backup, paused runtime and expiry | Fresh approval does not erase an uncertain migration. |
| Upgrade worker creation | Exact original stack and creation receipt; existing `inspect` mode | Read readiness; do not recreate or replace an uncertain worker. |
| Upgrade worker inspection | Exact stack/function/image/network/secret bindings | Ready worker does not establish migration success. |
| Upgrade invocation | Original invocation receipt plus database revision/catalog and execution status | **Manual reconciliation gap:** `inspect` checks the worker, not a committed DB outcome. Never automatically invoke again or downgrade from a generic failure. |
| Post-upgrade catalog | Fresh original catalog receipt and required grants | Do not proceed from worker readiness or stale pre-upgrade schema evidence. |
| Rollout | `upload-inspect`, change-set `inspect`, or installed-template `verify`, selected from original phase | Keep original artifact, change-set and service-role binding. Rollback/failed stack needs explicit recovery; never rerun `deploy` as a repair. |
| Resume | `resume-inspect`/`resume-verify`, `resume-health`, `resume-finalize-inspect` according to original phase | Template success is not health. Failed health does not permit blind pause/redeploy; uncertain finalization must be inspected before any new mutation. |
| Upgrade cleanup | Original `cleanup_requested`, exact owned stack ARN, `cleanup-check` | Do not repeat DeleteStack after lost response; protect database/snapshots/journal. |
| Upgrade deletion check | Read original stack deletion status | Only verified deletion satisfies cleanup; generic not-found/AccessDenied is not proof. |
| Probe cleanup | Original ownership/template and `cleanup_requested`, `cleanup-check` | Delete only the ephemeral owned worker; no media, journal or image cleanup. |
| Probe deletion check | Read original stack deletion status | Target completion waits for confirmed cleanup or authenticated schema-proven not-required stages. |

**Automation limit:** the new diagnosis selects an investigation, not a repair dispatch. Existing manual operators can consume certain failed receipts under their own guards. The coordinator still requires a successful, authenticated original child for ordinary stage completion; it does not automatically adopt recovery runs, refresh expired reviews or resume a batch from a failed subphase. The guarded retirement paths below are separate terminal outcomes, not fabricated completion. General recovery-run adoption remains planned.

### Retirement after manual backup recovery

The recovered-backup path closes an old coordinator attempt after authenticated manual backup recovery and a later completed deployment. It does not label the old release deployed or adopt individual recovery runs as completed stages. The old first-five-stage boundary and backup dispatch intent must remain intact, including the originally supplied review digest. Other failure boundaries remain unsupported.

Use a clean checkout of tested, merged current main and the existing CloudShell AWS CLI/boto3 environment. Supply the exact installed target profile, including both immutable GitHub IDs when configured; the checked-in developer example alone does not reproduce the deployed profile fingerprint. No additional IAM grants are installed. All AWS deployment workflows must be finished, including waiting approvals, and the target must have no surviving probe/upgrade worker. The operator reads the original backup and later resumption from complete retained S3 journal chains tied to successful canonical GitHub runs. It verifies source ancestry/order, original database/snapshot identity and ownership, current serving alias/image, installed resumed template/capacity, absent maintenance markers, and exact original probe tags/template/DELETE_COMPLETE. Missing journals, unavailable metadata or denied reads hold; screenshots and green badges are not executable authorization.

For the documented3c29ac5 incident, the authenticated recovery producers are snapshot-check46063183030 and resume46290080500. Run from the repository root after source acceptance:

```bash
review_dir=$(mktemp -d)
PYTHONPATH=backend/infrastructure python3 - "$review_dir/profile.json" <<'PYPROFILE'
import json, sys
from deployment_profile import load, fingerprint
profile = load("backend/infrastructure/targets/developer.json")
profile.update(github_owner_id="141623519", github_repository_id="1353173586")
assert fingerprint(profile) == "245756c67e91b18701966520374db8884b44a5de5ca7b643780122cea2fc5491"
with open(sys.argv[1], "x") as output:
    json.dump(profile, output)
PYPROFILE
python3 backend/infrastructure/retirement_operator.py \
  --profile "$review_dir/profile.json" \
  --snapshot-run 46063183030 --resume-run 46290080500 \
  --mode prepare --review "$review_dir/retirement.json"
```

Review the generated plan and printed SHA256, then apply within ten minutes with the same run IDs:

```bash
python3 backend/infrastructure/retirement_operator.py \
  --profile "$review_dir/profile.json" \
  --snapshot-run 46063183030 --resume-run 46290080500 \
  --mode apply --review "$review_dir/retirement.json" \
  --sha256 '<SHA256 printed by prepare>'
```

The dispatch approval digest and the snapshot receipt review digest use their respective producer serialization contracts; they must not be compared as interchangeable hashes. Apply repeats fresh reads and verifies both pointer versions before recording the sealed retirement. The only writes are immutable old-release history and its compare-and-swap current record; the target claim is not deleted or transferred by this command. A lost pointer acknowledgement is resolved by repeating the exact reviewed apply: an identical sealed record returns already_retired without another write. Do not regenerate a review to disguise changed state. After success, dispatch AWS - Coordinate Release on the exact reviewed main; it alone conditionally transfers the claim and starts fresh release stages. Do not merge another head between retirement and that retry. Normal fully completed automated releases need no such manual retirement.

### Guarded pre-backup retirement

Retirement means closing an abandoned deployment attempt while preserving its history; it does not retire the app. The coordinator recognizes a verified retirement, but does not initiate this decision automatically.

`retirement_operator.py` is a manual CloudShell operator for the specific missing-required-backup-input failure. It does not delete resources, pause/resume the app, mutate the database, remove the target claim or start a deployment. Its only writes are the original release's immutable history event and conditional current-record update. Existing public GitHub metadata is read without introducing a token; private/unavailable/rate-limited API reads hold. Use the repository Node version and locked dependencies plus CloudShell's AWS CLI and boto3. No new IAM grants are introduced.

Execution order after source acceptance:

1. Merge the tested source. The reusable infrastructure workflow now installs locked Node dependencies; the real probe CLI adapter permits the existing ownership `GetTemplate` read. These fixes must be on main before retrying the previously skipped cleanup.
2. Run existing `aws-schema-probe.yml` mode `cleanup` with the original preparation run, operation ID, exact template hash and stack ARN. Then run `cleanup-check` against that same ARN. Both preserve their original operational receipts. Do not rerun `cleanup` after an uncertain submission. A generic missing-stack or access-denied response is not deletion proof.
3. From a clean checkout of the merged main, run `npm ci --ignore-scripts`, then prepare a retirement review. `--profile` uses the existing deployment profile, never copied account/resource constants. The operator requires this checkout to be current GitHub main and a descendant of the original source.

```bash
review_dir=$(mktemp -d "$HOME/fitfinity-retirement-XXXXXX")
python3 backend/infrastructure/retirement_operator.py \
  --profile backend/infrastructure/targets/developer.json \
  --mode prepare --review "$review_dir/retirement.json"
```

Preparation validates the target claim, release identity, original first-five-stage evidence and pending backup intent. The probe operation ID comes from authenticated creation dispatch inputs and must match the creation receipt; prepared probe bindings contain no attempt ID. Creation mode and template digest must match the original review. The archived workflow must declare the missing `review_sha256` input mandatory without a default; the locked YAML parser verifies this. Complete bounded inventories must show no original-source maintenance run, no maintenance run on any source since the intent, and no still-active original-source run. The original review must have expired. Fresh AWS reads must prove the original runtime revision/capacity, no maintenance/snapshot markers, unchanged completed hosting template, original available private encrypted PostgreSQL identity, and `DELETE_COMPLETE` for the exact owned probe with its original tags and template. Missing/deleted metadata that AWS no longer retains holds retirement rather than assuming cleanup.

4. Review the saved JSON and printed SHA256. Within ten minutes, apply that exact plan:

```bash
python3 backend/infrastructure/retirement_operator.py \
  --profile backend/infrastructure/targets/developer.json \
  --mode apply --review "$review_dir/retirement.json" \
  --sha256 '<SHA256 printed by prepare>'
```

Apply repeats the provider observations, rechecks both pointer versions and expiry after inspection, then writes immutable history before a compare-and-swap update. A concurrent writer or changed live state stops it. The old pending intent and all completed evidence remain unchanged; a sealed retirement binds their original digest and the exact successor SHA. A lost pointer acknowledgement is reconciled by reading the sealed record, returning `already_retired` without another write. If only a history event was stored and the pointer remains unchanged, inspect it and prepare a fresh reviewed plan; never force a pointer update.

5. Start Coordinate Release for the exact successor on main. Normal source verification still applies. The coordinator transfers the target claim conditionally only to that successor and starts with fresh reviews; the retired source cannot dispatch or mark its old backup successful. Avoid merging another source between review and successor start. A different source requires explicit reconciliation, not automatic reauthorization. Ordinary completed releases retain the existing next-release behavior.

### Deployment and recovery paths

These diagrams use basic left-to-right Mermaid syntax. If a client displays raw code, view this section on GitHub. The text procedures above remain authoritative.

```mermaid
graph LR
    A[Verified main CI] --> B[Publish accepted image]
    B --> C[Observe and prepare]
    C --> D[Create probe and inspect DB]
    D --> E[Pause and verify backup]
    E --> F{Migration needed}
    F -->|Yes| G[Create worker and upgrade]
    F -->|No| H[Verify schema and grants]
    G --> H
    H --> I[Deploy while paused]
    I --> J[Resume and verify health]
    J --> K[Delete workers and verify cleanup]
    K --> L[Record release complete]
```

```mermaid
graph LR
    A[Stopped milestone] --> B[Diagnose journal and original run]
    B --> C{Observed outcome}
    C -->|Running| D[Wait without redispatch]
    C -->|Succeeded| E[Authenticate original receipt]
    E --> F[Continue next stage]
    C -->|Uncertain| G[Operator inspects receipt and AWS]
    C -->|Invalid pre-backup dispatch| H[Verify unchanged app and original ownership]
    H --> I[Cleanup original probe]
    I --> J[Verify exact deletion]
    J --> K[Prepare and review retirement]
    K --> L[Recheck and seal old release]
    L --> M[Exact successor claims target]
    M --> N[Fresh coordinated release]
    G --> O[Manual guarded subphase recovery]
    O --> P[Automatic recovery receipt adoption remains planned]
```

The coordinator takes a backup even when migration is unnecessary. Use the [recovery audit](#recovery-audit-across-all-release-milestones) to identify safe readbacks. Automatic continuation applies only to explicitly supported states.

## Protected coordination and recovery

Use one protected coordinator after eligibility. Preserve scoped roles, source verification, target checks, migration gates and durable operation receipts. Never approve protected jobs automatically. Inspect authenticated evidence for each stage, attempt, source, target and immutable digest. Keep standalone recovery checks for foreign, failed and incomplete runs.

Observe schema, pause and drain, confirm backup, upgrade when required, deploy, verify installed state, restore capacity, check health, finalize maintenance and confirm temporary worker removal. Save intent before a mutation and its result before advancing. Resume from retained intent and observed state. Final verification checks the installed template, serving alias, version, image and frontend manifest even if an executed change set is no longer available. Distinguish an approval hold, a failed deployment and a failed verification.

Exercise both current-schema and migration-required paths, stale workers, consumed change sets, interrupted execution, verification-only recovery, foreign evidence and failed cleanup. A successful release covers only the path it used. Check live session settings, sender and delivery configuration separately. Historical settings from November do not establish today's configuration.

### Coordinator archive contents

The build uses temporary storage outside the release evidence directory. Preparation keeps the verified `dist-api-test` site. Rollout moves that directory into the retained rollout evidence. Never upload the checkout, test snapshots or dependency link as recovery inputs.

Require the exact producer, artifact ID, unexpired status, byte count and GitHub SHA-256 digest before reading the site. The normal archive limit is 256 MiB. Older coordinators archived the same workspace twice. Only those archives can use up to 512 MiB in transit. Their prepared and rollout inventories must match by relative path, uncompressed size and CRC. After subtracting the redundant prepared entries’ compressed payload, the archive must still fit 256 MiB. This layout check grants no deployment authority. The existing path checks, 20 MiB per file, 256 MiB total extracted site limit, manifest and live release checks still apply.

### Coordinator continuation after applied resumption

For a stop before execution, follow [available resumption recovery](manual.md#restore-an-available-capacity-change). The same change set, live stack and original release evidence must still match. A new protected manual job can authorize the first execution of that exact capacity change after the previous window elapsed. Its one-hour authority is bound to the job and original review. It verifies the paused template and both maintenance tags, renews the private observer when needed, compares a new catalog observation to the completed upgrade or unchanged schema, and rechecks artifact and installation identities. It cannot renew an image scan or waiver. A recorded execution intent permits verification only.

Expired observer replacement uses three existing probe-role stages in the same approved job. The first commits deletion, the second independently verifies it and the third enforces a five-minute minimum before recreating the worker and reading the catalog. Time already spent on the intervening stages counts. A fresh run can carry forward a verified deletion only with the matching private journal and release record. The [manual procedure](manual.md#restore-an-available-capacity-change) describes the inputs and checkpoints for recovery after rollout.

Public index/live/ready reads share one 60-second window. Each GET receives at most 15 seconds and no more than the remaining window, with a bounded two-second interval after transient timeouts, reset/refused connections or HTTP408/429/500/502/503/504. Attempt paths, safe outcomes and elapsed times are retained in logs; exhausted-window evidence is retained in the held result. Wrong frontend bytes, configuration/image/alias identity, redirects, permanent HTTP errors and invalid health bodies fail without retrying deployment.

If the release stops after resumption was submitted or during cleanup, start a **fresh manual AWS - Coordinate Release run**, setting `recovery_run` to that failed coordinator run. Use its normal protected environment approval; do not use GitHub's rerun-all-jobs operation. Current-main verification and unchanged application-input guards still apply. For subsequent interrupted recovery, reference the most recent failed recovery run. The coordinator authenticates the original archive/journal and retained claim before selecting the resume/cleanup continuation owner. It skips completed stages, verifies the already-installed release, and does not repeat image construction, upload, backup, schema upgrade or rollout execution.

The new run records fresh, bounded finalization authority tied to its exact canonical context and the unchanged original review. Original review/operation hashes remain intact. A recorded tag-removal intent is inspected instead of being resubmitted; absent tags permit completion, while tags still present hold for explicit investigation. Pending cleanup is reconciled from the exact worker's observed deletion state, with no repeat deletion call. A source-owned deletion not yet submitted uses the existing cleanup owner. Schema-current releases skip upgrade cleanup. Completed stage evidence and original pending identities are preserved, and a completed release returns without provider effects on another invocation.

This is continuation of the same release, not approval to replace a foreign release or to reinterpret an uncertain write as success. Changed identity, invalid evidence, incompatible application inputs and unprovable provider outcomes remain held. Live end-to-end acceptance must still be recorded; offline tests simulate AWS. The separate CloudShell completion interface below remains available for the retained historical release.

### Completion after inline resumption

`completion_operator.py` is a narrow CloudShell recovery entry for a finished inline coordinator whose first12 stages record a verified rollout and either a completed upgrade or four catalog-proven `not_required` upgrade stages, with `resume` pending and an authenticated final `resume-health` receipt. If health timed out before being recorded, fresh installed-release verification uses the original preparation manifest bound to the rollout frontend digest; it does not fabricate or amend the failed receipt. Every temporary worker actually created must already be deleted. A schema-current release has only its observation worker: all four upgrade skips must match the original catalog revision and evidence hash, with no operation ID. Mixed or unbound skips are rejected, and the global inventory still rejects any unexpected active upgrade worker. It is not the backup-retirement operator and does not dispatch a deployment, rerun a migration, delete workers or change the serving version.

Prepare requires the exact installed profile (including immutable GitHub owner/repository IDs), a reviewed run/sequence/SHA-256 checkpoint from the retained operation journal, the original source-owned target claim and no active AWS workflows. A matching hash authenticates the checkpoint. The reader then verifies the context, sequence, source and previous-event hash of every continuation until the first absent event; denied reads are not absence. The inline handoff is only updated after an entire stage succeeds, so it is not the final journal position when the following stage fails. The real Journal constructor emits the exact initialization receipt `{state: not_started, deployment_decision: HOLD}` without an inner operation identity. This entry is accepted only within the authenticated context/sequence/hash chain; other entries require the application source identity. Normally this equals the producer source; an image-recovery producer may use a later operator source only when the retained image-stage proof binds its exact run, attempt and context to the original application. The returned last receipt must still satisfy the exact resume-health boundary; a later incompatible intent is never ignored. Access denial is not treated as absence. Current template, alias/image, distribution/frontend bytes, readiness, worker identities and maintenance ownership are rechecked. The expired deployment review is preserved; prepare creates a separate ten-minute cleanup approval.

Run from a reviewed checkout with CloudShell AWS CLI and boto3, using an installed-profile file prepared as above. These are generic arguments, not approval to substitute an arbitrary digest:

```bash
python3 backend/infrastructure/completion_operator.py \
  --profile "$reconcile_dir/profile.json" --mode prepare \
  --run-id "$release_run" --sequence "$journal_sequence" \
  --journal-sha256 "$journal_sha256" --review "$reconcile_dir/completion.json" \
  | tee "$reconcile_dir/completion-prepared.json"
review_sha=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["sha256"])' \
  "$reconcile_dir/completion-prepared.json")
python3 backend/infrastructure/completion_operator.py \
  --profile "$reconcile_dir/profile.json" --mode apply \
  --review "$reconcile_dir/completion.json" --sha256 "$review_sha"
```

Apply rereads claim/record versions and live evidence, persists an immutable intent under `releases/completions/<profile>/<source>/<review-digest>/intent.json`, then removes only matching FitfinityMaintenance/FitfinitySnapshot tags. It rechecks installed health and tag absence before a conditional record update. Original completed stages remain unchanged; each remaining stage explicitly records observed manual recovery and retains the original pending dispatch. For a schema-current release, both upgrade-cleanup stages remain `not_required` with no operation ID; the record never invents an upgrade worker or a deletion. This is not fabricated cleanup-submission or successful workflow evidence. The target claim is preserved; normal subsequent source acquisition can observe a completed original release.

Retain the review and stdout on any stop. A lost removal acknowledgement may be inspected with the same unexpired review: absent tags allow journal reconciliation; tags still present with an existing intent hold and never repeat removal. Lost current-record acknowledgements are read back. Expired reviews hold; do not edit their times, change receipt hashes or blindly prepare a new approval after an uncertain removal. Renewing that uncertain state is not implemented by this narrow path. An already recorded matching completion is reported without repeating provider mutations. Read-only health does not establish physical-device functionality or email delivery.

### Staff authenticator recovery

1. Before maintenance, compare the active Lambda alias, the staff pool and the app client. Preserve matching refresh and session lifetimes. Review the [Cognito invitation](../../../backend/infrastructure/cognito.json) separately on the existing identity stack. Check the in-place change set preserves the pool, client, MFA policy, portal URL and refresh lifetime. Coordinate the invitation change with the new portal before sending new invitations.
2. Apply outstanding migrations through 0069 with the matching runtime grants. Include the reviewed `authentication` settings in the coordinated release configuration, even if the lifetime is unchanged. Check daily MFA, invitations and transactional email. Omitted authentication settings preserve the installed recovery state. An image-only update cannot activate recovery on an older installation.
3. The [feature planner](../../../backend/infrastructure/release_features.py) compares the original role with its installed settings. On explicit authentication activation with all prerequisites, it adds only `cognito-idp:AdminUserGlobalSignOut` and `cognito-idp:AdminDeleteSoftwareToken` on the configured staff pool to both the role policy and its boundary. It sets `FITFINITY_AUTHENTICATOR_RECOVERY_ENABLED` on the candidate. Never toggle that variable manually. If the boundary has a separate owner, follow the existing [boundary procedure](#6-deployments-and-rollback) during the maintenance pause and verify the installed template digest before applying the hosting change.
4. Check the effective policies and alias after rollout. Test one new staff invitation, replacement, session revocation and security mail using designated developer accounts. Existing registrations cannot be exported. Follow [operator-assisted recovery](../../runbook.md#52-operator-assisted-lost-authenticator-recovery) for the Owner. Keep the original hosting and boundary receipts for rollback. Reverting hosting alone cannot restore deleted factors or a separately owned boundary.

### Persistent staff-session configuration

The portable identity template accepts Cognito refresh lifetimes up to 87,600 hours (10 years). New installations default to 24 hours. A reviewed portable-hosting binding can specify `"authentication": {"session_hours": 87600, "daily_mfa_enabled": true}`. It emits FITFINITY_AUTH_SESSION_HOURS and FITFINITY_DAILY_MFA_ENABLED together and rejects a long lifetime without the daily gate. New installations default to daily verification off. Existing issued sessions retain their original expiry; legacy registrations require controlled replacement for code-only daily unlock. Apply migrations 0067 and 0068 and review the invitation template, pool-scoped recovery IAM and mail delivery before enabling staff resets. Rehearse Owner recovery separately.

The coordinator now accepts the same explicit `authentication` object in `FITFINITY_RELEASE_CONFIG_JSON`. It validates the pair before pause, freezes it in the rollout review, and rejects a changed/removed intent in manual upload/create/deploy. Omitting it preserves installed authentication settings; recovery retains the original review. This also works without a new email override, preserving installed email and feature permissions. For an external runtime boundary, retain its observed owner/hash in the existing `email_boundary` binding even when only authentication changes. Never enable the longer lifetime through an unpaired environment edit.

Before activation, verify migration 0058 and runtime grants, exact tested backend/frontend artifacts, and the exact existing Cognito pool/client. Prepare an in-place refresh-validity update in hours without replacing the pool/client or changing password/MFA/rotation settings. Match runtime lifetime exactly; the existing `app.auth.admin.check_configuration` read-only audit rejects a provider/runtime mismatch. Confirm daily enforcement and recovery on the designated target before enabling persistent sessions. Retain original configuration/receipts. Rolling back to code without the daily gate requires revoking long-lived sessions first; a source rollback alone is unsafe. No CloudShell execution or AWS change is authorized by this document.

### Probe invocation permission diagnosis

Use `AWS - Inspect Private Database Schema` with target `developer` (or the reviewed target) and mode `diagnose` for a non-executing invocation-permission check. Review/image/template/operation inputs are unnecessary only for this mode; lifecycle modes still validate their original evidence. The existing main-only gate, offline infrastructure verification, dedicated probe role, environment approval and deployment concurrency apply.

The diagnostic validates STS caller account/role and the exact configured function ARN, reads function state, and sends one `InvocationType=DryRun` with no payload. Status204 means current permission accepted; it does not establish runtime execution, database access, image retrieval during execution or the cause of an earlier denial. It neither collects SQL nor writes the remote deployment journal. The workflow artifact contains `schema-probe-receipt.json`, with outcome `dry_run_allowed` or `diagnostic_failed`. Recognized provider denial phrases are mapped to fixed categories; unrecognized denial remains `unclassified_access_denial`. Never interpret a successful diagnostic as permission to replay a held deployment.

Lambda Invoke failures now retain a separate `invocation_failure` object in the probe diagnostic/lifecycle receipt and inline coordinator failure result. It contains timestamp, function, verified caller ARN for probe collection, CLI exit status, allowlisted code and the redacted service explanation even when no known denial category matches. The adapter requests native JSON error output for Invoke only, with an anchored single-line legacy fallback. Only the service Message field or legacy service-error line is retained; later stderr lines are excluded. Secret-valued environment entries and common credential forms are redacted; command lines, stdout, payloads and debug logs are excluded. Messages above16KiB are explicitly marked truncated. Request ID is retained if present in the CLI service message; otherwise it is null with `request_id_source=not_returned_by_cli`. The CLI does not reliably expose response-header request IDs; no ID or provider explanation is fabricated. Unknown/CLI-local errors retain the safe summary without copying arbitrary stderr. A timeout still means uncertain outcome, not permission to retry.

The existing standalone `diagnose` remains a payload-free DryRun; it does not execute the observer. There is no newly authorized coordinator retry or observer recreation. The incident's coordinator-created observer cannot be passed to the existing manual collect workflow by substituting its run ID: that workflow requires successful manual preparation/image producers. An expired observer also requires a separately reviewed fresh-observer operation. Fixing error retention does not renew either boundary.

### Image handoff and frontend-only changes

Normal Coordinate Release can build, publish and scan a new image after current-main verification and protected approval. Clean policy acceptance proceeds; findings requiring an exception hold for review. The existing developer waiver is exact-digest/finding/runtime/profile bound and is not a blanket waiver until its expiry date.

The explicit `image_run` handoff currently accepts a first-attempt failed standalone image run with a retained published scan-hold candidate; it requires `same_application` compatibility with current source. That comparison includes frontend/test/build inputs, not only backend image inputs. Therefore the old c624a98 image producer is rejected for PR207 even though its backend runtime files did not change. This is a current guard limitation, not proof that the backend image is technically incompatible. No guard change is made here.

For a separately built image held at scan acceptance: review the actual digest/findings, obtain any required exact exception, merge the policy and pass current-source checks, then dispatch Coordinate Release with that original `image_run` to avoid rebuilding. A successful standalone image run does not satisfy this failed-run-only import path; inspect the supported next action rather than inventing an acceptance handoff. A normal coordinator remains a valid option, but its new scan may hold. Do not claim unconditional readiness from an unexpired old waiver or a green PR alone.

## Managed Trainer email verification

For withdrawal support, verify [migration 0059](../../../backend/migrations/versions/20261212_0059_email_withdrawal.py) and the matching runtime grants before activating the API and UI together. Test with a synthetic account. Cancel a pending request, reopen the profile, and confirm the original login still works and the old code cannot complete the change. Reconcile an interrupted verification before attempting cancellation.

To enable profile verification by managers, include `"trainer_verification": true` inside the reviewed `email` object alongside the sender, SES identity, dispatch secret reference and configuration set. Omitting the member from an explicit email object selects holder-only Cognito verification. Omitting the entire email override preserves installed bindings during feature preparation. Existing SES configuration alone grants no new directory write.

Review the generated API role and its permissions boundary together. The only additional statement permits `cognito-idp:AdminGetUser` and `cognito-idp:AdminUpdateUserAttributes` on the bound staff pool. Cognito scopes that grant to the pool. The API must check the actor, target, verified old address, immutable subject and code, and limit the write to email and its verified flag. Update an externally owned boundary through its reviewed owner first and bind the installed template digest. Keep the invitation policy unchanged. The activation sets `FITFINITY_TRAINER_EMAIL_VERIFICATION_ENABLED=true`. No new worker, queue or migration is required.

Before cutover, reconcile uncertain attempts and complete or replace outstanding codes from the previous provider. Check SES sending status and sandbox destination eligibility in the target region. Test with designated staff inboxes. Confirm the portal capability, one delivery, verified readback, target session retirement and continued manager access. Reverting settings restores the prior grants and flow. It does not reverse a verified address or retract mail. Never log codes or include them in evidence.
