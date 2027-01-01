# Manual deployment steps

*Documentation review · 1 January 2027, 11:50 SGT*

[Deployment](../index.md) · [Workflow reference](index.md) · [First installation](../master-script/index.md)

Use this guide with the selected repository open in GitHub. A **standalone scan** publishes an image to Amazon ECR and checks it. A **coordinated release** can change the database and the running app. Choose the authorized action before opening a form. A normal coordinated release includes its own scan. Standalone review is optional.

## Before opening a form

1. Confirm the repository, intended target, AWS account and region, action and approval window. For a fresh account, finish the [installation checks](../master-script/index.md#first-setup-in-a-fresh-aws-account) first. An app release assumes the foundation exists.
2. Open **Settings → Secrets and variables → Actions → Variables**. Find the target key in `FITFINITY_DEPLOYMENT_TARGETS_JSON`. Match its repository, account, region, resource prefix and `github_environment` against the [target configuration](index.md#github-configuration-for-a-deployment-target). Only the original developer installation can use the checked-in fallback. In AWS, compare the account menu and region selector. Keep the complete configuration private.
3. Check the repository flag for the operation in the [role table](index.md#github-configuration-for-a-deployment-target). For an image, check `AWS_IMAGE_RELEASE_ENABLED=true`. Under **Settings → Environments → selected environment**, check branch protection, reviewers and the role variable. For an image, compare `AWS_IMAGE_ROLE_ARN` with **AWS IAM → Roles → selected image role → ARN**. Stop on missing access, wrong account or mismatch. The workflow obtains temporary credentials. Never paste keys, tokens or secret values into a form.
4. Open **Actions → AWS - Coordinate Release** and inspect any waiting, queued or running run for the target. Check the [journal and previous operation](index.md#protected-coordination-and-recovery) for unfinished work. An automatic coordinator can appear after successful main CI. Use that run for a matching approved rollout. Avoid starting a second writer.
5. For a standalone scan sharing the environment, a waiting coordinator can occupy the slot. First check **Summary → coordinate**. Only the authorized operator retiring an unused run should choose **Cancel workflow**, after verifying it is still waiting for review, no runner or protected steps started, and no operation is in flight. Confirm **Cancelled** before continuing. For started or uncertain work, preserve the run and follow [recovery](index.md#recovery-audit-across-all-release-milestones). Never cancel active work to move up the queue.

## Find the source and CI run

| Value | Where to get it | How to check it |
| --- | --- | --- |
| Branch and `source_sha` | **Code → branch selector → main → latest commit → Copy full SHA**. The commit page URL ends in the same hash. | Use all 40 lowercase hex characters. A squash merge gives the PR branch and main different hashes. |
| `verification_run` | **Actions → CI - Staff Verification → Branch main**. Open the successful push or manual run for that exact commit. Copy the digits immediately after `/actions/runs/` from the URL. | Open the run's commit link and match the full SHA. Check completion and the required verification jobs. Exclude PR runs, the displayed workflow number, `/job/…`, attempt suffixes, CodeQL and preparation IDs. |
| Attempt | On **Summary**, use the attempt selector if the run was retried. The API below also returns the attempt. | Keep it with the receipt. A retry retains its run ID. Enter only the run ID in `verification_run`. |
| Other checks | In **Actions**, inspect the same commit's CodeQL, release preparation and applicable visual checks. | Check the actual jobs and [CI reuse decision](index.md#application-ci-reuse). A successful demo alone cannot establish eligibility. |

For a read-only cross-check, use a signed-in GitHub CLI in the intended repository. The output lists run ID, attempt, event, status, conclusion, SHA and URL. If no matching completed success appears, check the main run before continuing. Repeat the lookup just before dispatch. If main moved, reselect the evidence and confirm the new scope.

```bash
repo=$(gh repo view --json nameWithOwner --jq .nameWithOwner)
sha=$(gh api "repos/$repo/commits/main" --jq .sha)
printf 'Repository %s\nMain SHA %s\n' "$repo" "$sha"
gh api "repos/$repo/actions/workflows/ci.yml/runs?branch=main&head_sha=$sha" \
  --jq '.workflow_runs[] | select(.event == "push" or .event == "workflow_dispatch") |
    [.id, .run_attempt, .event, .status, .conclusion, .head_sha, .html_url] | @tsv'
```

**Worked example from [PR 239](https://github.com/LimYouSheng/FitfinityReact/pull/239).** The [CI URL](https://github.com/LimYouSheng/FitfinityReact/actions/runs/50271486763) yields `50271486763` even on attempt 3. The [image URL](https://github.com/LimYouSheng/FitfinityReact/actions/runs/50285628193) yields a different number, `50285628193`. Look up fresh values for every release.

## Run a standalone image scan

Open **Actions → AWS - Build Scan And Publish Image → Run workflow**. Match the [form definition](../../../.github/workflows/aws-image.yml) before submitting.

| Form field | What to enter | Worked example only |
| --- | --- | --- |
| Use workflow from | Select the verified branch. | `main` |
| Optional correlation ID (`orchestration_id`) | Leave empty for a human dispatch. Only automation supplies this identifier. | Empty |
| Deployment target (`target`) | Use the target key from the configuration check. The protected environment is resolved automatically. | `developer` resolves to `aws-test` |
| Successful verification run (`verification_run`) | Paste the decimal CI run ID found above. | `50271486763` |
| Exact main commit (`source_sha`) | Paste the full main hash from the same lookup. | `36bc1adb7712b64a46ed5d0f6a608242242ebad6` |

1. Click **Run workflow** once. Return to the workflow list, open the new **BUILD-SCAN-PUBLISH** run, match the actor, branch, commit and time, and save its URL. If the page hangs, look for the existing run before taking any other action.
2. Inspect **source** and **verify**. A skipped source job calls for a branch and enablement check. A failed verification calls for inspecting the selected run, source and CodeQL evidence. No image result exists at this point.
3. When **image** says **Waiting**, follow the [review steps](#review-a-protected-job). A queued job may instead be waiting for the shared slot or a runner. Check the job message first.
4. After review, the workflow checks CI again, verifies the role and account, builds, publishes and scans. Wait for **image** to finish and [read the receipt](#read-the-image-receipt). Lambda remains on its serving version.

## Review a protected job

The designated reviewer opens **Actions → exact run → Summary → Review deployments**, checks the workflow, job, current SHA, target, environment and authorized effect, selects only that environment and clicks **Approve and deploy**. For the developer image job this is `aws-test`. The same button on **coordinate** permits the full release. If the button is missing, check the job state and the environment's required reviewers and self-review policy. Send the reviewer the exact run link. Keep the protection rules in place.

After approval, refresh the run. Check for a started job and its final result. An approval, eligibility result or green verification job alone cannot confirm an AWS write. If the source changed during review, reconcile the approved scope and current main before proceeding.

## Read the image receipt

Open **Summary → Artifacts** for the exact attempt. Download `fitfinity-image-verification-<run>-<attempt>` and `fitfinity-image-candidate-<run>-<attempt>` to a private review directory. If the latter is absent, check the failed step and upload logs before concluding whether anything was published.

For a read-only checksum check, use the image run ID in place of `RUN_ID` below. Compare the listed attempt, expiry and digest to the archive from **Artifacts**. Run `sha256sum` on the downloaded ZIP before extraction and match all 64 hex digits after `sha256:`. Keep the two extractions separate and compare both verification documents. Stop on a mismatch.

```bash
gh api "repos/$repo/actions/runs/RUN_ID/artifacts" \
  --jq '.artifacts[] | [.name, .expired, .digest] | @tsv'
```

Use the fingerprint from the selected target, including both immutable GitHub IDs when configured. The checked-in fallback can have a different hash. If repository variables are inaccessible, have the target administrator compare the fingerprint against the configured profile. The [target setup](index.md#github-configuration-for-a-deployment-target) gives the read-only ID lookup.

1. Compare `image-verification.json` with the selected CI run and commit. Require `state=source_verified`, matching `verification_run`, `verification_attempt`, `source_sha` and a successful `codeql_run` at `codeql_attempt`. If `codeql_result` is `not_emitted_for_main`, check the linked workflow's jobs. That field describes the separate commit check. In `fitfinity-image-candidate.json` verify `revision`, account, region, profile fingerprint, `image_published`, `image_uri` and full `image_digest`. In **Amazon ECR → Private registry → Repositories → repository from the URI → Images**, open the matching digest and view its scan findings. The tag, config digest and artifact checksum each identify different things.
2. Check every page in `scan_pages` against that digest, registry and repository. Require `COMPLETE`, a completion time within the last 24 hours and counts matching all findings. A failed policy check may leave `severity_counts` unset. In that case read `imageScanFindings.findingSeverityCounts` and the findings across all pages. Preserve the original JSON and log.
3. Read `candidate_ready`, `scan_policy_passed` and `scan_acceptance.kind` alongside the [scan policy](../../../backend/infrastructure/release_image.py). Choose the applicable outcome below.

| Outcome | Next action |
| --- | --- |
| Successful, ready, strict | Strict policy requires zero critical, high and undefined findings. Lower severities can remain. No exception is needed. A separately authorized normal coordinator builds and checks its own image. Leave `image_run` empty. |
| Successful under `developer_exception` | Match expiry, exact digest, profile, runtime, policy hash and complete findings with the [reviewed policy](index.md#temporary-developer-image-exception). Recheck these before use. |
| Published, held solely by scan policy | Preserve the original failed attempt. List every CVE, package, installed version, severity, fix availability and exposure. Critical findings block acceptance. Prefer remediation. For an eligible developer exception obtain separate approval for the exact scope and expiry, merge the policy and verify current main before [handoff](#choose-the-coordinator-inputs). |
| Incomplete scan, build or identity failure, missing evidence or uncertain publication | Check `cloud_write_attempts`, the candidate log and ECR by run tag and digest. Reconcile what exists before any retry. A build failure or unknown scan cannot be waived as a known finding. |

### Reproduce the counts and review an exception

Use a trusted checkout of the reviewed release source. Set `REVIEW_DIR` to the private directory containing the extracted candidate JSON. Save **only the selected target's profile object** from the configuration check as `target-profile.json` there. Keep the `sha` from the source lookup for this producer. When reviewing a retained older image, use its original verified application SHA and separately check compatibility with current main. This read-only command verifies the retained scan evidence and prints the values for review. It cannot refresh an expired scan or approve anything.

```bash
PYTHONPATH=backend/infrastructure python3 - "$REVIEW_DIR" "$sha" <<'PY'
import json
import sys
from datetime import UTC, datetime
from pathlib import Path
from deployment_profile import fingerprint, load
from release_image import scan_evidence, strict_scan_passed
from scan_waiver import finding_identity, runtime_fingerprint

folder = Path(sys.argv[1])
profile = load(folder / "target-profile.json")
candidate = json.loads((folder / "fitfinity-image-candidate.json").read_text())
if candidate["revision"] != sys.argv[2] or not candidate["image_published"]:
    raise SystemExit("Check source and publication")
if fingerprint(profile) != candidate["profile_sha256"]:
    raise SystemExit("Check target profile and repository IDs")
digest = candidate["image_digest"]
counts, rows = scan_evidence(candidate["scan_pages"], digest, datetime.now(UTC), profile=profile)
print("Image", digest)
print("Profile", fingerprint(profile))
print("Runtime", runtime_fingerprint(candidate["source_files"]))
print("Severity counts", counts, "Strict policy", strict_scan_passed(counts))
for row in rows:
    print(finding_identity(row))
PY
```

For a qualifying failed developer scan, take `evidence_run` from the original image URL, `evidence_digest` from **Image**, `profile_sha256` from **Profile**, `runtime_sha256` from **Runtime** and the entire `findings` list from the printed rows. Check each advisory and the distribution's fixed package version. Record the proposed mitigation and deadline. Obtain an explicit decision for this target, digest, complete finding set and time window. Only the approver's decision supplies the approver, reference and timezone-aware approval and expiry times. Follow the [exception procedure](index.md#temporary-developer-image-exception) in a reviewed policy change. A changed digest or finding list requires fresh evaluation. Never copy the last exception's dates or replace the failed artifact.

For a coordinated image hold, open the failed **AWS - Coordinate Release** run and download its coordination artifact. Check its archive SHA256 against GitHub before extracting. Require a held image result in `release-result.json` and use `image/fitfinity-image-candidate.json` from that same archive. Set `REVIEW_DIR` to the extracted `image` directory for the command above. The number after `/actions/runs/` is both the review evidence run and the eventual `recovery_run`. Preserve the complete original `source_files` map as the source fixture. Compare the findings fixture independently with the current ECR scan. Verify the policy, fixtures and acceptance tests together. After merge and main checks, select [image recovery](index.md#explicit-recovery-of-an-image-scan-hold) with the original target and failed run number. Leave `image_run` and `continuation_run` empty. A new publication would require its own review.

## Check the API permissions boundary

The API role grants access. Its IAM permissions boundary limits the actions that role can use. The separately managed policy is named `ApiBoundary` in the original developer hosting-access stack. The configuration key `email_boundary` selects this same owner for both authentication and email. A message referring to the email boundary can therefore indicate missing Cognito permissions.

### Before a release

1. In **GitHub → Settings → Secrets and variables → Actions → Variables**, locate `FITFINITY_RELEASE_CONFIG_JSON`. Match its target and profile fingerprint to the intended account. Under `email_boundary`, identify `stack_arn`, `logical_id` and `template_sha256`. These point to the external policy owner. An internal boundary remains in the hosting stack. Do not add an external owner in that case.
2. In the selected AWS account and region, open **CloudFormation → Stacks**. Find the hosting and external owner stacks by their exact IDs. Check status, latest updates, execution roles, resource ownership and the absence of an active change. Download the original templates privately. In **IAM → Policies**, compare the active default policy document to the owner's managed policy and inspect which role uses it. Verify the current Lambda alias and reserved concurrency. Keep environment values private.
3. Use the [feature planner](../../../backend/infrastructure/release_features.py) with the reviewed [feature inputs](../../../backend/infrastructure/email_deployment.py). Confirm the proposed runtime and boundary documents. For the single-authenticator rollout the policy adds only `cognito-idp:AdminUserGlobalSignOut` and `cognito-idp:AdminDeleteSoftwareToken` on the existing staff pool ARN. Check the resource against the installed application pool. Retain existing SES, storage, secrets and logging access. Stop on changed trust, wildcard permissions or unrelated differences.
4. If the exact external policy already matches, skip the owner write. Otherwise obtain separate IAM change authority. For an existing recorded pause use the [boundary owner command and review fields](index.md#protected-release-operations). For a separately reviewed CloudFormation change use the procedure below. Keep developer and client permissions separate. The coordinator checks both templates before the normal release claim and checks them again when planning rollout.

### Install and verify an external policy change

1. Use the authorized session in the stack's account. For a paused operation compare the journal's claim, completed stages and original snapshot receipt to the Lambda tags `FitfinityMaintenance` and `FitfinitySnapshot`. Both must contain the backup operation ID, original source SHA and target fingerprint joined by colons. Verify zero concurrency, unchanged alias and no pending write before maintenance recovery.
2. Open **CloudFormation → Stacks → owner stack → Stack actions → Create change set for current stack**. Use **UPDATE** on the existing stack. Supply the reviewed original owner template with only the planned policy document replaced. Preserve current parameters, stack settings, tags and execution role. Use one unique change set name tied to the operation. Acknowledge named IAM capabilities only within the authorized scope. With the API, use a stable request token and save the returned stack and change set IDs.
3. Once the change set is available, inspect its original template against the full reviewed candidate. Require one **Modify** on the selected managed policy, scope **Properties**, attribute **PolicyDocument**, replacement **False**. Reject any addition, removal, other resource, change in execution role or replacement. Recheck the original state and select **Execute change set** once. If the response is lost, inspect the saved ID and stack events before doing anything else.
4. Wait for **UPDATE_COMPLETE**. Read the installed original template again and compare it to the proposed template. Verify the active IAM policy version matches that document. The current API role can still carry the previous permissions until application rollout. Never apply an inline role edit to work around the boundary.
5. Compute the canonical fingerprint from the installed original template. In a trusted checkout, with AWS CLI authenticated in the intended region, set `OWNER_STACK_ARN` from the reviewed `email_boundary.stack_arn`. Set `REVIEW_DIR` to a new private directory outside Git. This command reads metadata only.

```bash
umask 077
aws cloudformation get-template --stack-name "$OWNER_STACK_ARN" --template-stage Original \
  --output json > "$REVIEW_DIR/installed-owner-response.json" &&
PYTHONPATH=backend/infrastructure python3 - "$REVIEW_DIR/installed-owner-response.json" <<'PY'
import json
import sys
from pathlib import Path
from release_observation import digest

body = json.loads(Path(sys.argv[1]).read_text())["TemplateBody"]
print(digest(json.loads(body) if isinstance(body, str) else body))
PY
```

6. A repository administrator opens **Settings → Secrets and variables → Actions → Variables → FITFINITY_RELEASE_CONFIG_JSON → Edit**. Verify the original owner ARN, logical ID and old fingerprint. Replace only the nested `email_boundary.template_sha256` with the verified 64 lowercase hex characters. Keep `profile_sha256`, the rest of the JSON and all environment variables unchanged. Select **Update variable** and reopen the value to verify it. On HTTP 403 send the administrator only the field path, target and verified fingerprint. Never paste the full configuration into logs, chat or a PR.

### Resume a boundary hold before upload

Use this route only for the original coordinator failure with `Install the prepared email boundary before rollout` or the equivalent API boundary message. A new preflight failure before a release claim has no completed migration to recover. For that case correct configuration, verify the journal is free, and start an authorized normal release.

1. Open the failed run's coordination artifact. Verify its archive digest. Read `release-result.json` and `step-handoff.json`. Require the original first-attempt run, next stage `rollout`, a retained `prepare/release-frontend/dist-api-test/` build and no upload or rollout receipt. Confirm the [journal](index.md#protected-coordination-and-recovery) contains the first 11 completed stages through the verified post-upgrade catalog and no pending intent. If a rollout intent exists, stop and use the [interrupted upload criteria](index.md#explicit-recovery-of-an-interrupted-inline-frontend-upload).
2. Verify the original source remains an ancestor of current main with matching application inputs, both sources have valid CI evidence, the original image has a fresh complete scan, the backup is ready and the original pause remains in effect. Complete the [owner verification and variable update](#install-and-verify-an-external-policy-change). Never clear the journal, rerun the failed job or unpause the old version against a changed schema.
3. After the recovery code is merged and current main checks pass, use **Actions → AWS - Coordinate Release → Run workflow** on `main`. Set `target` to the original key and `recovery_run` to the digits from the original failed coordinator URL. Leave `image_run` and `continuation_run` empty. For the [PR 239 incident](https://github.com/LimYouSheng/FitfinityReact/actions/runs/50289407183) only, use `developer` and `50289407183`. Retire an unused waiting automatic run only after checking the [shared slot](#before-opening-a-form). Complete [protected review](#review-a-protected-job) on the new manual run.
4. The [recovery operator](../../../backend/infrastructure/prepared_recovery.py) authenticates the original build and claims the recovery conditionally. It checks the recorded pause, replaces only the owned expired observer and requires a matching fresh catalog. It preserves completed image, snapshot and migration evidence. The named workflow stages still appear in GitHub. The first hosting upload follows a new durable intent and the original artifact checks. An uncertain write or existing recovery claim requires inspection.
5. Verify **rollout**, **resume**, public health and removal of both temporary workers using the [handover checks](#verify-the-result-and-hand-over). Compare the serving alias, exact coordinator image, effective API role and boundary, recovery flag, actual restored concurrency and completed release record against the receipts. Keep invitation delivery and device acceptance separate.

## Choose the coordinator inputs

After release authorization, use the existing eligible automatic run for an ordinary rollout if available. Otherwise open **Actions → AWS - Coordinate Release → Run workflow** on `main`. Select the same `target`. The [coordinator form](../../../.github/workflows/aws-release.yml) resolves CI itself. Copy any IDs from the corresponding run URLs using the method above.

| Situation | `image_run` | `recovery_run` | `continuation_run` |
| --- | --- | --- | --- |
| Fresh release, including after a successful standalone scan | Empty | Empty | Empty |
| [Eligible standalone scan hold](index.md#reuse-a-standalone-published-image-after-a-scan-hold) with reviewed image and policy | Original failed standalone run, attempt 1, matching policy `evidence_run` | Empty | Empty |
| [Verified boundary hold before upload](#resume-a-boundary-hold-before-upload) | Empty | Original failed coordinator | Empty |
| [Coordinator image hold](index.md#explicit-recovery-of-an-image-scan-hold) or supported [interrupted upload](index.md#explicit-recovery-of-an-interrupted-inline-frontend-upload) | Empty | Original failed coordinator | Empty |
| [Supported follow-up to a failed recovery](index.md#explicit-recovery-of-an-interrupted-inline-frontend-upload) | Empty | Original coordinator | Failed recovery tied to that original run, only for the supported stopping point |

Check **eligibility** for `source_verified` and the correct target. Review any change in application inputs, recorded ownership, expiry or findings before proceeding. Use [protected review](#review-a-protected-job) for **coordinate**. For an unsupported interruption, reconcile the journal and resources with the [stage checklist](index.md#recovery-audit-across-all-release-milestones). Do not start fresh over an unresolved operation.

## Manual stage forms

Use this section for separately authorized manual operations. Normal coordination runs these stages internally. A coordinator run ID cannot replace a manual producer run ID. For every manual form below choose `main`, explicitly select `target` and leave `orchestration_id` empty. Open **Actions → workflow name → Run workflow**. Submit one step, complete any protected review, then read **Summary → Artifacts** before selecting the next mode.

### Find the review values

| Input or value | Authoritative source and check |
| --- | --- |
| `target`, `account`, `region`, `profile_sha256` | Match the selected profile with the [read-only observation](../../../.github/workflows/aws-release-observe.yml) artifact `release-observation.json`. Compare its fingerprint with the preparation evidence. |
| `source_sha`, `image_digest`, `image_run` for a manual worker | Use the matching successful standalone candidate's `revision`, full `sha256:…` digest and image workflow URL. Worker forms require a successful producer where an image is required. The coordinator's failed-run import is a separate contract. |
| `operation_id`, `expires_at` | For a new operation generate a 32-character lowercase hex ID once with `python3 -c 'import secrets; print(secrets.token_hex(16))'`. For a new review, `python3 -c 'import time; print(int(time.time()) + 3000)'` gives Unix seconds 50 minutes ahead, within the one-hour limit. Preserve both with the review. On recovery use the original identity and the documented renewal procedure. |
| `function_revision`, `previous_concurrency`, `database_resource_id` | Read `runtime.revision_id`, `runtime.reserved_concurrency` and `database.DbiResourceId` in the observation. Require the original positive serving concurrency for pause. Preserve the original receipt after pause. |
| `hosting_stack_arn`, `hosting_template_sha256` | Use the observation's `stack.id` and `stack.template_sha256`. Check the same stack in **CloudFormation → Stacks → Stack info**. |
| `db_host`, `db_name`, `migration_secret_arn`, `subnet_ids`, `security_group_id` | Check the target's reviewed `FITFINITY_RELEASE_CONFIG_JSON.probe` against **RDS → Databases → Connectivity & security / Configuration**, foundation outputs, and **Secrets Manager → secret details → ARN**. Use the endpoint without port, database name, migration secret ARN, two private subnets and worker security group in that VPC. Never retrieve a password for these fields. |
| `sql_sha256`, `from_revision`, `to_revision` | At the exact release checkout run `sha256sum backend/infrastructure/read-schema.sql` and take the first field. For upgrades use the fresh private catalog's installed revision and the checked-out migration chain's head. A current schema skips the upgrade worker. |
| `review_run`, `template_sha256`, maintenance `review_sha256` | Open the successful **manual** preparation run. Use its URL ID. Download the preparation artifact. Read the respective worker's `template_sha256` in `schema-probe-review/review.json` or `schema-upgrade-review/review.json`. For maintenance copy `maintenance-review/review.sha256` after examining its `review.json`. A ZIP checksum cannot substitute for these hashes. |
| `prior_run`, `stack_id` | Use the URL ID of the producer with the required previous state. Copy the worker's full retained stack ARN from its receipt and match it against CloudFormation. Use the exact ARN even if a later stack has the same name. |

### Which form to use

- **[AWS - Observe Current Release](../../../.github/workflows/aws-release-observe.yml)** reads the current runtime, hosting stack and RDS metadata. With the common fields above, download the observation and check target, serving image, alias, database and concurrency. It leaves the deployment decision on hold.
- **[AWS - Prepare Release Evidence](../../../.github/workflows/aws-release-prepare.yml)** accepts three optional JSON inputs. Leave unused inputs empty. For `maintenance_bindings`, use the profile fingerprint, source, operation, expiry, runtime revision, database resource ID, previous concurrency and reviewed hosting pair from the table. For `probe_bindings` use account, region, source, image digest, database and network fields, expiry and SQL hash. For `upgrade_bindings` use the same common database and image fields with operation ID and both revisions in place of the SQL hash. Check the [probe](../../../backend/infrastructure/schema_probe_plan.py), [upgrade](../../../backend/infrastructure/schema_upgrade_plan.py) and [maintenance](../../../backend/infrastructure/release_maintenance.py) reviews before use. A prepared package alone authorizes no writes.
- **[AWS - Inspect Private Database Schema](../../../.github/workflows/aws-schema-probe.yml)** uses `mode`, `review_run`, `template_sha256` and the same `operation_id`. Use `image_run` for `create` and `collect`. Check `schema-probe-receipt.json` for stack identity and the collected catalog. For `cleanup` and `cleanup-check` omit the image and retain the stack ARN in `stack_id` for deletion verification. The separate [diagnose mode](index.md#probe-invocation-permission-diagnosis) needs only the common target and mode.
- **[AWS - Release Maintenance](../../../.github/workflows/aws-maintenance.yml)** takes `mode`, `review_run`, `review_sha256` and, for follow-up, `prior_run`. Use the [protected milestones](index.md#protected-deployment-milestones) to select pause, recorded pause, backup or inspection. Read `maintenance-receipt.json`. For manual snapshot verification use the snapshot producer and `snapshot-check`. Require `snapshot_ready` and the correct encrypted snapshot before invoking a populated upgrade.
- **[AWS - Upgrade Private Database Schema](../../../.github/workflows/aws-schema-upgrade.yml)** takes `mode`, `review_run`, `template_sha256`, the matching `image_run` for `create` and `invoke`, and the original `prior_run` and `stack_id` as applicable. Inspect the created worker before invocation. For `invoke`, take `catalog_run` from the current probe collection, `maintenance_run` from the successful snapshot check and `snapshot_arn` from its receipt. Match the ARN in **RDS → Snapshots**. Follow [backup continuation](index.md#continue-an-already-backed-up-release-after-an-orchestration-change) for an older backup. Check `schema-upgrade-receipt.json`, fresh catalog and grants, then verify cleanup.
- **[AWS - Roll Out And Resume Application](../../../.github/workflows/aws-rollout.yml)** uses `verification_run` from the source lookup. Generate `review_json` and `review_sha256` together using the [rollout planner and mode sequence](index.md#protected-release-operations). For `producer_runs_json` use string IDs from the frontend preparation, image and current catalog runs under `frontend`, `image`, `catalog`. Add `upgrade` only for a confirmed upgrade and use the post-upgrade catalog. Select `mode` from the last receipt and provide its `prior_run` where required. Confirm resumption and health before finalizing.

### Legacy developer forms

Use only for an identified historical operation. Keep these four workflows out of fresh account setup and routine release.

| Form | Where the values come from |
| --- | --- |
| [Verify Developer Infrastructure](../../../.github/workflows/aws-verify.yml) | No dispatch inputs. Verify the original developer account and environment before review. |
| [Evaluate Existing Test Image](../../../.github/workflows/aws-image-accept.yml) | `digest` comes from the legacy candidate. `build_run` and `build_attempt` come from its original main Pages producer. This historical receipt applies only to legacy candidate evaluation. Get `artifact_id` from that run's artifact download link. Only use a reviewed main policy's `approval_id` for an approved exception. Leave it blank for strict review. |
| [Prove Private Test Runtime](../../../.github/workflows/aws-private-runtime.yml) | Select the authorized `mode` from the original plan or receipt. Retain `operation_id` and the previous runtime URL ID as `resume_run` for continuation. |
| [Manage Test Hosting](../../../.github/workflows/aws-test-hosting.yml) | Use the original hosting `operation_id` and appropriate `mode`. Get `release_run` from the successful release-mode URL for that main SHA, `review_token` from the prepared change set and `resume_run` from the previous hosting receipt's run. Keep `source_transition` false outside its single historical recovery. |

## Restore an available capacity change

If **Check Coordinator Configuration** fails before the first release stage, check whether the job transferred the claim. If every stage was skipped before any provider call, keep the original producer as the recovery input. Compare its artifact size, expiry and digest with the [archive requirements](index.md#coordinator-archive-contents). Never repack or replace a retained archive. A failure to upload evidence after an early stop can simply mean the job never created the evidence directory.

1. Inspect the failed run's authenticated release archive, private journal and CloudFormation change set. Confirm a verified paused rollout, pending resume and latest phase `resume-inspect` with `CREATE_COMPLETE`, `AVAILABLE`, stable stack and no execution or finalization intent. Compare original stack and change set IDs, zero capacity, prior positive capacity, alias, review expiry, unchanged template except concurrency and current scan and catalog freshness. Stop for conflicting evidence or an expired scan or waiver. If the original execution review or catalog has expired, use a new protected manual recovery. Leave the old run unapproved.
2. Identify the latest failed manual coordinator that owns the release. Compare its run ID, attempt and commit with the retained recovery context and journal. For a failed capacity recovery, use that latest owner in `recovery_run`, even when an earlier job installed the application. For the developer hold after [50422899168](https://github.com/LimYouSheng/FitfinityReact/actions/runs/50422899168), use `50422899168` while it still owns the claim. Leave `continuation_run` and other run IDs empty. The two-ID procedure applies to interrupted frontend uploads.
3. After main verification, ensure the shared slot is free and retire superseded, unstarted approval requests. Choose **AWS - Coordinate Release → Run workflow**, branch **main**, the intended target and the inputs above. Verify the SHA and inputs before choosing **Review deployments → aws-test → Approve and deploy** for developer. Never rerun an earlier job.
4. Check the single protected job. At `image` the coordinator moves the claim to the approved run. On subsequent stages the new run must match the handoff and the stored owner. The input must match both the saved producer and the immediately preceding recovery context when one exists. If a job fails just after that transfer, read the durable record to identify the new owner before choosing a recovery ID. It binds a one-hour approval to the original review and checks the paused template and maintenance tags. When the observer expires before the review ends, expect these stages.

   | Stage | Required evidence |
   | --- | --- |
   | `probe_create` | Successful creation preflight and scan verification, then `cleanup_verified` with `DELETE_COMPLETE` for the exact previous stack. A previously verified deletion is inspected without issuing another delete. |
   | `catalog` | A separate read verifies the old stack ARN, ownership tags and template against the deletion record. |
   | `post_upgrade_catalog` | After at least five minutes from verified deletion, the job checks the claim, deleted stack, authorization and creation prerequisites again. It records creation intent, creates one replacement and compares the private catalog and grants with the baseline. The migration stays complete. |

5. If interrupted between verified deletion and creation, confirm the latest authenticated observer journal ends at `cleanup_verified` and the retained deletion matches the exact stack. Check that no creation intent exists. Use the latest failed owner in a new reviewed run. Stop on an uncertain write, changed ownership or missing evidence. The interval reduces rapid role reuse and cannot establish IAM readiness by itself.
6. Verify reinspection of the existing capacity change, scan, frontend, distribution, alias, image and IAM. The coordinator records intent before first execution. An already submitted change permits verification only. Confirm restored capacity, public health, maintenance finalization, upgrade and replacement observer cleanup and the final release record. Never edit the original expiry, identity or operation ID.

## Delivery setup and verification

Use a trusted private checkout of the green revision with the backend's locked Python environment, authenticated operator and matched target region. Keep output outside Git. Never copy secrets into GitHub variables, logs or chat. Obtain the full target profile from the matching entry of `FITFINITY_DEPLOYMENT_TARGETS_JSON` and save only that entry privately as `$PROFILE`. Use separate approvals for provider changes, IAM and new resources.

1. Set `REVIEW_DIR` to a new private parent directory. Put the approved test addresses one per line in a private file `$RECIPIENTS`. From the repository root run the read-only review.

```bash
umask 077
export PYTHONPATH="$PWD/backend"
python3 backend/infrastructure/delivery_setup.py --profile "$PROFILE" --output "$REVIEW_DIR/before" --recipients "$RECIPIENTS"
```

2. **Cognito** — The delivery setup command writes two alternative review files. Use `branded-email.json` for the invitation and verification code emails together, or `invitation.json` for invitation copy alone. Compare one candidate against the installed original. Preserve SMS and unrelated settings. Stop for separate review on a link-based or legacy configuration. After approval, use CloudFormation → existing Cognito stack → Create change set → Replace current template. Preserve parameters. Accept only an in-place StaffPool change to the reviewed email fields. Verify the code reaches the authorized test mailbox and still works for password recovery. Keep codes out of logs. Verify the resulting live invitation, portal links, temporary credential placeholders and single authenticator entry per account. Check the four numbered steps, free choice of Account name, exact Secret key instructions and **Enable notifications → Allow**. Confirm the iPhone and iPad instructions start from the Home Screen app. Never recreate a user to test wording.

   Check the portal’s public `/assets/images/fitfinity-logo.jpg` and `/icons/icon-192.png` before applying the [email design](../../code-owners/notifications.md#approved-email-templates). Open each without signing in and check the response is the expected image. For a pool with literal portal links, neither review file should contain unresolved substitutions. A parameterised pool keeps its existing portal condition. Check the Trainer and Admin links and installation instructions appear before the Authenticator shortcut. The first Owner uses the Staff Portal link in Step 1. Confirm that the email and temporary password appear once, together in a highlighted box inside Step 1, below the seven-day deadline. Check long values wrap on a phone. There should be no separate sign-in section above Step 1, device rows or portal button. Step 4 should contain only the profile icon, Enable notifications and Allow. Check the footer address with images blocked. A staff release updates SES mail rendering separately from the two Cognito templates.
3. **Live SES email** — Read `report.json` for sender, production access, recipient counts, API flag and dispatcher schedule. Verify the exact private queue, actual rule target and eligible reminders using [mail preflight](../email.md#developer-walkthrough-mail-preflight). Resolve unverified recipients before sandbox testing. Verify real provider acceptance and inbox receipt separately.
4. **DynamoDB, WebSockets and Lambda** — Review `messages.json` and `parameters.json`. Use the serving origin and role recorded there. Create a change set for `<resource_prefix>-messages` with IAM capability, using CREATE only if absent. Inspect the on-demand table, expiry, stream, handler, logs, live routes, trigger and scoped publisher before execution. Verify regional egress. On subsequent reviews run the command again with `--with-stack` and a new output directory. Check that the active stage and enabled stream target match. The API ID and table ARN must match the physical stack outputs.
5. **IAM and GitHub** — For the separate owner, inspect the generated `boundary.json`. Follow [external policy installation](#install-and-verify-an-external-policy-change). Only the exact table's PutItem grant for ticket and wake keys may be added. Run the review again after installation. Require `boundary_change_required=false`. In `FITFINITY_RELEASE_CONFIG_JSON`, keep the existing target, email and authentication settings. Set top-level `message_socket_api_id` from the report and `email_boundary.template_sha256` from the verified installed template. The coordinator verifies the declared policy, inventory and live boundary before the pause. Never grant general DynamoDB access.
6. **Web Push** — Confirm migration 0069, runtime grants, compatible active readers and approved scope. Get `API` from the verified report, `CONTACT` as an approved monitored mailto URI and `VERSION` as the current AWSCURRENT version ID in Secrets Manager for the serving auth secret. Generate and retain one operation ID. The private settings command writes a staged version and conditionally promotes it. Existing signing material stays in place.

```bash
OPERATION=$(python3 backend/infrastructure/delivery_activation.py operation-id)
python3 backend/infrastructure/delivery_activation.py apply-private-settings --profile "$PROFILE" --api "$API" --contact "$CONTACT" --version "$VERSION" --operation "$OPERATION"
python3 backend/infrastructure/delivery_activation.py policy-sql "$APPROVED_EVENTS" > "$REVIEW_DIR/push.sql"
```

7. If interrupted, inspect version IDs and staging labels before any further request. Do not replay promotion, rotate a key or remove a version on uncertainty. Use `APPROVED_EVENTS` for a private JSON file containing only reviewed enabled event and role pairs, for example `{"permissions":{"admin":true}}` for that single test. Review the SQL and target identity. Use a private database operator session with psql and `-f` only after approval. The first activation refuses any existing policy configuration.
8. Run the coordinated refresh after checks. Verify the live alias, blue banner, authorized refresh, preserved draft, unrelated user exclusion and reconnection. Test opt-in and one closed-app permission alert, then opt-out and sign-out. Keep each result open until verified. See [activation and reversal](index.md#live-inbox-and-device-alerts). For an interrupted reset or invite preserve the original ID and verify delivery before acting.

## Verify the result and hand over

For the developer target, open the [six outstanding post-deployment checks](../../../PROGRESS.md#outstanding-after-the-next-developer-deployment) after step 1. Track each result separately. A successful coordinator run leaves these checks open.

1. Open **Summary → Artifacts → fitfinity-release-coordination-<run>-<attempt>**. Compare the retained stages with the private release journal. Check initial catalog, backup, required migration and grants, rollout, alias, resumed capacity, public frontend, live and ready probes, and both worker cleanup checks where applicable. Investigate every unexplained skip or outstanding resource before declaring success.
2. Follow the separate [Cognito and authenticator checks](index.md#staff-authenticator-recovery), [email checks](../email.md#developer-walkthrough-mail-preflight) and [live inbox and push checks](index.md#live-inbox-and-device-alerts) for the features in scope. Respect their setup order and separate approvals. Use the [first Owner instructions](../master-script/index.md#first-owner-invitation) only for authorized first setup. Verify installed devices with the [developer walkthrough](../../uat/developer.md#owner-and-trainer-walkthrough).
3. Retain the target, source, CI run and attempt, producer URLs, digest, acceptance decision, approval expiry, operation IDs, observed result and remaining checks privately. Put sanitized dated receipts in [Journey](../../journey.md). Preserve the original evidence on interruption and resume only the supported unfinished step.
