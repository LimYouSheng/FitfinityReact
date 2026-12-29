# CloudShell master setup

*Documentation review · 30 December 2026, 00:16 SGT*

[Deployment index](../index.md) · [Saved entry point](prepare-review.sh) · [Reconciliation and remaining work](#reconciliation-and-remaining-work)

Run the saved entry point from the repository root, or set `FITFINITY_REPO` to that checkout. It renders private review artifacts. The `email` phase performs read-only AWS discovery and prepares change-set request files; other phases are offline. See [email preparation](../email.md#prepare-the-existing-account-in-cloudshell). No phase executes a change set. The complete fresh-account installer remains a draft; journal/media setup and recovery-aware orchestration must still be joined and rehearsed. Historical successful account-specific scripts remain preserved in the local catalog; they are evidence, not client defaults.

## Client launch rehearsal

**Open launch task.** Consolidate first installation into a short, ordered sequence of resumable scripts. The current exporter prepares review files. A complete unattended bootstrap has not been demonstrated. Use one client profile throughout and keep the following acceptance criteria together.

1. Validate ownership, account, region, repository IDs and naming. Prepare [GitHub environments and OIDC](../workflows/index.md#github-configuration-for-a-deployment-target), target variables, reviewers and subject-bound role trust. Use temporary credentials. Keep AWS keys, database passwords, MFA secrets and application signing keys out of GitHub variables and artifacts.
2. Provision and reconcile the network, egress, database, identity, secrets, buckets, media, journal, ECR, edge and workflow access. Confirm outbound access and recurring costs. The developer NAT instance is specific to that account. Select and verify the client's egress explicitly.
3. Initialize the empty database, apply schema and grants, provision hosting and the optional [live inbox](../workflows/index.md#live-inbox-and-device-alerts), bind role ARNs in GitHub and bootstrap the Owner once. Persist nonsecret resource identifiers and completed steps so a restart verifies each existing resource before continuing.
4. Exercise the coordinated deployment, public health, Owner sign-in and MFA, staff access, delivery and rollback. Repeat on the same target to prove adoption preserves the Owner, data and resource identities. Test interruption and resume. Keep the four developer-only workflows out of the client path.

## First setup in a fresh AWS account

Set `REVIEW_DIR` to an existing private directory outside the checkout and save the inputs there. Start from the intended source revision. The exporter has two phases because AWS and the publisher assign identifiers that initial configuration cannot supply. Each new ZIP contains CloudFormation JSON files and a `receipt.json` with the target fingerprint, the two input file hashes and each template's byte hash. Exporting has no cloud side effects. [Onboarding command](../../../backend/infrastructure/portable_onboarding.py)

1. **Prepare the foundation.** Review a nonoverlapping private /16, two regional availability zones, available PostgreSQL 17 minor and instance class, storage limits, Multi-AZ, backup entitlement and egress. `nat-per-az` creates two chargeable NAT gateways. `none` provisions no external route. A private path to Secrets Manager, Cognito and other enabled services must exist for the workload. The image workflow also requires ECR basic scanning. Keep `session_hours` at 24 to match the staff runtime and Cognito refresh lifetime. Save the selected values as `foundation-inputs.json`. The example below is for offline rendering. The eventual deployed staff origin must match the media CORS rule and Cognito invitation link before enabling those features.

```json
{
  "foundation": {
    "vpc_cidr": "10.95.0.0/16",
    "engine_version": "17.11",
    "database_class": "db.t4g.micro",
    "storage_gib": 20,
    "max_storage_gib": 30,
    "multi_az": false,
    "backup_days": 7,
    "egress": "none"
  },
  "session_hours": 24,
  "staff_portal_url": "",
  "browser_origin": "https://staff.example.invalid"
}
```

```bash
python3 backend/infrastructure/portable_onboarding.py foundation \
  --profile "$REVIEW_DIR/target-profile.json" --inputs "$REVIEW_DIR/foundation-inputs.json" \
  --output "$REVIEW_DIR/foundation-review.zip"
python3 -m zipfile -e "$REVIEW_DIR/foundation-review.zip" "$REVIEW_DIR/foundation-review"
```

2. **Create the reviewed first-install stacks under client ownership.** In the destination account, use CloudFormation CREATE change sets for the unused names and inspect the resource additions, permissions and account/region guards. The application-region templates are `foundation.json`, `identity.json`, `storage.json`, `image-access.json` and `maintenance-access.json`. Use `<resource_prefix>-foundation` for the foundation. `edge.json` belongs in `us-east-1` for CloudFront WAF. Record the creating stacks and output identifiers. An existing database, pool, bucket or IAM identity enters the adoption procedure below.
3. **Initialize private credentials and the empty database once.** An authorized account administrator initializes the following fields through the client's private AWS access. Keep values inside Secrets Manager or the authorized in-account process. Record only full secret ARNs including AWS-assigned suffixes, names and version-stage metadata outside it. [Managed secret schemas](../../../backend/app/managed_secrets.py)

| Secret name | Initial value and owner | Consumer |
| --- | --- | --- |
| Generated by RDS | `ManageMasterUserPassword` is enabled. Read the RDS-generated `AdminSecretArn` output for the private DBA bootstrap. | Initial database administrator |
| `<secret_prefix>/database/app` | Exactly `username` set to `fitfinity_app` and a fresh independent `password` of 32–128 printable characters that matches the new PostgreSQL login | Staff runtime |
| `<secret_prefix>/database/migration` | Exactly `username` set to `fitfinity_migrator` and its own fresh matching password with the same length constraint. The private workers currently check for the default Secrets Manager key. | Catalog and migration workers |
| `<secret_prefix>/auth` | Exactly `cognito_pool_id`, `cognito_client_id`, `cognito_client_secret` from this confidential client, and `auth_encryption_keys` containing a fresh URL-safe base64 encoding of 32 random bytes as its first array element | Staff runtime |

Use `AWSCURRENT` for the initialized values. For each database secret, use the Secrets Manager console's **Other type of secret** and its two key/value fields. Generate independent random passwords in the client's approved credential manager. For the auth object, use JSON mode so `auth_encryption_keys` is an array. Obtain the confidential client secret directly from the target Cognito app client. Generate the first encryption key inside the authorized client session with 32 bytes of cryptographic randomness and URL-safe base64 encoding. Keep the session private and retain the resulting key across releases. Only the names and ARNs go into review inputs.

Open `psql -X -v ON_ERROR_STOP=1` on a private operator host with an existing `PGSERVICE` entry bound to the target RDS endpoint, database `fitfinity`, administrator `fitfinity_admin`, port 5432 and `sslmode=verify-full` with the reviewed RDS CA. Inspect `\conninfo`, current database and role. Establish that there are no existing application tables or logins to adopt. For a new database only, use the following transaction. The two `\password` prompts take the respective newly generated values without placing them in SQL, shell arguments or history.

```sql
BEGIN;
SET LOCAL password_encryption = 'scram-sha-256';
CREATE ROLE fitfinity_app LOGIN NOINHERIT NOSUPERUSER NOCREATEDB
  NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 10;
CREATE ROLE fitfinity_migrator LOGIN NOINHERIT NOSUPERUSER NOCREATEDB
  NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 3;
REVOKE ALL ON DATABASE fitfinity FROM PUBLIC;
GRANT CONNECT ON DATABASE fitfinity TO fitfinity_app, fitfinity_migrator;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO fitfinity_app, fitfinity_migrator;
GRANT CREATE ON SCHEMA public TO fitfinity_migrator;
CREATE EXTENSION btree_gist WITH SCHEMA public;
\password fitfinity_app
\password fitfinity_migrator
COMMIT;
```

In the reviewed backend's `backend/` directory on that private host, set the migration process's metadata-only environment as shown below. The private process identity reads only its target migration secret. Supply the reviewed RDS endpoint, full migration ARN, actual account, region and source migration head. Use the appropriate explicit `staging` or `production` runtime environment. First connect as `fitfinity_migrator` through its verified private `psql` session and run `ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC`. Complete the following operations before runtime access. The first command runs Alembic as the migrator. The second verifies the migrated head and database identity, applies any missing current-table privileges and checks the result within one transaction. A process interruption after migration can be resolved by observing that head and reconciling the grants independently. [Migration entry point](../../../backend/migrations/env.py) · [Runtime grant contract](../../../backend/app/runtime-grants.json) · [Grant reconciliation](../../../backend/app/runtime_grants.py)

```bash
export FITFINITY_CONFIG_SOURCE=aws-secrets-manager FITFINITY_ENVIRONMENT=production
export FITFINITY_AWS_ACCOUNT_ID="$TARGET_ACCOUNT" FITFINITY_AWS_REGION="$TARGET_REGION"
export FITFINITY_DATABASE_SECRET_ARN="$MIGRATION_SECRET_ARN" FITFINITY_DB_HOST="$DB_ENDPOINT"
export FITFINITY_DB_NAME=fitfinity FITFINITY_ALLOWED_HOSTS='["127.0.0.1"]'
export REVIEWED_SCHEMA_HEAD
alembic -c alembic.ini upgrade "$REVIEWED_SCHEMA_HEAD"
python3 - <<'PY'
import os

from sqlalchemy import text
from app.config import load_settings
from app.database import Database
from app.runtime_grants import reconcile

database = Database(load_settings(purpose="migration"))
try:
    with database.engine.begin() as connection:
        head = os.environ["REVIEWED_SCHEMA_HEAD"]
        identity = connection.execute(text("SELECT current_database(), current_user")).one()
        revisions = connection.scalars(text("SELECT version_num FROM public.alembic_version")).all()
        if tuple(identity) != ("fitfinity", "fitfinity_migrator") or revisions != [head]:
            raise SystemExit("Check the database, migration role and reviewed schema head")
        reconcile(connection, expected_migrator="fitfinity_migrator", target_revision=head, apply=True)
finally:
    database.close()
PY
```

The protected upgrade workflow starts at a known populated revision. Initial database and secret initialization are once-per-account administrator operations.

4. **Collect the hosting bindings.** Read stack outputs and resource metadata in the selected account. Foundation supplies `DatabaseEndpoint`, `DatabaseIdentifier`, `Vpc`, `AppSubnetA`, `AppSubnetB`, `ApplicationSecurityGroup`, `MigrationSecurityGroup` and `AdminSecretArn`. Cognito supplies `PoolId` and `ClientId`. Storage supplies `MediaBucket`, `ImageRepository` and `ImageRepositoryUri`. The edge stack supplies `WebAclArn`. Copy server-assigned identifiers from those owners. Code derives the runtime function, alias, database, repository and role names from the profile. Verify subnet VPC/account membership, routes, private database access and group permissions. Observe full secret ARNs via Secrets Manager metadata. The following metadata reads return the target's real outputs and full migration ARN. Use the reviewed CLI profile and application region.

```bash
aws cloudformation describe-stacks --profile "$AWS_PROFILE" --region "$TARGET_REGION" \
  --stack-name "$FOUNDATION_STACK" --query 'Stacks[0].Outputs' --output table
aws secretsmanager describe-secret --profile "$AWS_PROFILE" --region "$TARGET_REGION" \
  --secret-id "$SECRET_PREFIX/database/migration" --query ARN --output text
```
5. **Bind the first artifacts and render hosting.** Use `aws-release-prepare.yml` and `aws-image.yml` for the selected target and exact accepted main SHA. Record the frontend's `frontend_build.manifest_sha256` and the published scanned image digest. Compose `hosting-inputs.json` with the following keys. Replace the illustrated values with the discovered target metadata. `environment` accepts `staging` or `production`, and `stage` names the API stage. Keep optional features disabled until the target's grants and public origin are verified.

```json
{
  "hosting": {
    "database_secret": "arn:aws:secretsmanager:eu-west-1:123456789012:secret:customer/production/database/app-aB1cD2",
    "auth_secret": "arn:aws:secretsmanager:eu-west-1:123456789012:secret:customer/production/auth-aB3cD4",
    "db_host": "customer-prod-db.abc123.eu-west-1.rds.amazonaws.com",
    "pool": "eu-west-1_Example123",
    "client": "exampleclient123",
    "subnets": ["subnet-11111111111111111", "subnet-22222222222222222"],
    "security_groups": ["sg-33333333333333333"],
    "image": "123456789012.dkr.ecr.eu-west-1.amazonaws.com/customer-prod-api@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    "environment": "production",
    "stage": "staff",
    "features": {"media": false, "invitations": false, "email_changes": false}
  },
  "frontend_prefix": "releases/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb/cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
  "edge_arn": "arn:aws:wafv2:us-east-1:123456789012:global/webacl/customer-prod-login-cloudfront/11111111-2222-3333-4444-555555555555"
}
```

```bash
python3 backend/infrastructure/portable_onboarding.py hosting \
  --profile "$REVIEW_DIR/target-profile.json" --inputs "$REVIEW_DIR/hosting-inputs.json" \
  --output "$REVIEW_DIR/hosting-review.zip"
python3 -m zipfile -e "$REVIEW_DIR/hosting-review.zip" "$REVIEW_DIR/hosting-review"
```

6. **Establish the hosting and access owners.** The authorized client administrator reviews and creates the initial `<resource_prefix>-login` stack from `hosting.json` with the dedicated `<resource_prefix>-hosting-cloudformation` service role and the profile's hosting OIDC role. First-install authority and an appropriately scoped initial service role must already be available in the account. The routine release policy is prepared from the resulting stack's physical resources. Its update path requires that existing stack and attached role. Retain the stack ID, complete resource inventory, original template and access-owner template privately. Verify the distribution's `FrontendDomain` and set the Cognito `StaffPortalUrl` and storage CORS origin through their owning stacks before switching on invitations or media. The source hosting template serves the CloudFront domain. Use the saved release prefix for the exact frontend artifact, then complete the protected release, health and verification steps below before handover.
7. **Install missing scoped access once.** For a new target with no probe or upgrade roles, prepare their two independent bundles using the verified full migration secret ARN and the VPC ID from the database subnet group. Review each generated `template.json`. On authorized execution the corresponding `fitfinity-install-probe-iam.py` or `fitfinity-install-upgrade-iam.py` checks the AWS caller, OIDC provider and a three-addition CREATE change set, then verifies the resulting role and both boundaries. Set the protected environment role ARNs from actual installed identities. Review hosting/release access from the observed stack as described below. The existing developer probe installation already has its successful verification receipt.

```bash
python3 backend/infrastructure/schema_probe_setup.py --purpose probe \
  --profile "$REVIEW_DIR/target-profile.json" --migration-secret-arn "$MIGRATION_SECRET_ARN" \
  --vpc-id "$DATABASE_VPC_ID" --output "$REVIEW_DIR/new-probe-access"
python3 backend/infrastructure/schema_probe_setup.py --purpose upgrade \
  --profile "$REVIEW_DIR/target-profile.json" --migration-secret-arn "$MIGRATION_SECRET_ARN" \
  --vpc-id "$DATABASE_VPC_ID" --output "$REVIEW_DIR/new-upgrade-access"
```

### First Owner invitation

Use this sequence only for an approved fresh installation with no Owner. Keep an existing Owner linked to their account. For a lost authenticator, use [Owner recovery](../../runbook.md#52-operator-assisted-lost-authenticator-recovery).

1. **Check the portal and mail first.** After the coordinated release, verify the portal is reachable. Apply the [shared staff template](../../../backend/infrastructure/cognito.json) through the identity stack with the exact HTTPS `StaffPortalUrl`. In Cognito, check the target pool’s invitation subject **Your OneFitfinity staff account** and the rendered email against the release template. Check the portal URL, temporary password and username placeholders, seven-day password validity, Microsoft Authenticator steps and the Trainer and Admin install links. The first Owner can sign in through the Staff Portal in Step 1. Stop if the default AWS message or an older version is present. The app’s transactional email dispatcher does not send this invitation.
2. **Hold the invitation.** Confirm the target account, region, pool and Owner’s email through the client’s authorized process. Verify control of the address before marking it verified. In that pool create the new Owner identity once with `AdminCreateUser`, the email as username, email delivery and `MessageAction=SUPPRESS`. Let Cognito generate the temporary password. Record the returned subject privately. If the account already exists, reconcile its status and link before proceeding.
3. **Link the Owner.** In the private operator runtime, run `python -m app.auth.admin check-config` with the target’s authentication and database configuration. Then run `python -m app.auth.admin bootstrap-owner --subject "$OWNER_SUBJECT" --owner-name "$OWNER_NAME"`. [Authentication administration](../../../backend/app/auth/admin.py) links the verified identity to the first Owner. It sends no email.
4. **Send once.** Verify the committed, active Owner link matches the pool, subject and verified email. Check that the login is enabled and still in `FORCE_CHANGE_PASSWORD`. With the approved operator identity call Cognito `AdminCreateUser` for that same sign-in email with `MessageAction=RESEND` and `DesiredDeliveryMediums=["EMAIL"]`. This releases the first email after suppression and starts a new temporary password window. Never repeat this step on a confirmed account. If the result is uncertain, reconcile delivery before another attempt because a resend replaces the temporary password.
5. **Verify receipt with the Owner.** Expect one full [staff invitation](../../code-owners/notifications.md#staff-email). Check the Owner can change the password, set up a single authenticator entry, sign in and open the Owner dashboard. Record the result in the [developer worksheet](../../uat/developer.md#account-changes) without capturing credentials or setup keys.

## Adopting an existing installation

Start the existing developer release at the observed resources using a reviewed copy of the checked-in developer profile, reconciled with current GitHub OIDC metadata. Retain its database, Cognito pool and Owner, media/frontend buckets, edge ACL, deployed alias, secrets and their existing versions. Match the actual caller, account, region, stack ID and current template against the selected profile. If an existing client's names or ownership diverge, resolve that adoption with its owner before consuming the resources. The first-install templates describe new resources.

Run the protected `aws-release-observe.yml` on main. Use its stack/template digest, current Lambda revision, serving alias/version/image, prior concurrency, RDS identifier and physical resource ID. Obtain the catalog from the private probe. Resolve any remaining subnets, groups, exact secret ARNs, Cognito IDs and IAM owner stack/resource IDs from their actual owners. Do not repeat the completed developer probe IAM installer or run the empty-database/Owner bootstrap on this installation. Reconcile missing permissions against the original IAM owners. Reuse the observed resource identities for maintenance, schema change, rollout and recovery.

The developer-only `aws-verify.yml` audit, `aws-image-accept.yml`, `aws-private-runtime.yml`, `aws-test-hosting.yml`, and the historical `test-*` database/auth/foundation/egress bootstrap and recovery contracts bind original developer resources or artifacts. Their retained receipts remain historical evidence. The portable image entry point is `aws-image.yml`, followed by the target-aware observation, maintenance, schema and rollout workflows. Routine deployment proceeds through reviewed Actions dispatches. A normal main push produces verification and preparation evidence.

Observation reports distinguish `true`, `false`, `unset` (variable absent) and `invalid` (present but not a recognized report boolean); invalid values are never echoed. These labels describe configuration, not provider acceptance. Current application settings default media and pending-email corrections off. The email-correction flag controls superseding a pending address-change request, not all email-change endpoints. Enable media only with the reviewed private bucket and runtime role/boundary access; apply intended feature configuration with the reviewed release. A successful observation deliberately remains HOLD until the other release evidence is established.

AWS credential steps compare the Action's supported `aws-account-id` output to the reviewed target before subsequent operations. Missing or wrong accounts stop the job. The pinned Action does not support `allowed-account-ids`; do not reintroduce that ignored input. Operators retain their own account/role checks. No credential Action version or runtime requirement changes in this repair.

### Updating installed private-worker access

Before generating an update, read `gh api "repos/$TARGET_REPOSITORY/actions/oidc/customization/sub"` and compare the subject prefix with installed role trust. For immutable subjects, verify the numeric organization and repository IDs. Bind `github_owner_id` and `github_repository_id` in the private target profile and the matching `FITFINITY_DEPLOYMENT_TARGETS_JSON` entry. Retain prior installation receipts and obtain fresh evidence for the revised fingerprint. Never disable immutable subjects or add wildcard trust.

For an installed probe or upgrade role, use its original IAM stack and the existing authorized IAM-owner session. Retain the exact stack ARN, its Original template body as JSON, and the observed RDS subnet group's VPC ID. Cross-check the account, region, database and VPC against the selected target. The developer probe's verified original template has SHA256 `e8a2e59127edea9506ba27be52761106fe032ed3cf2de2257da6650b906a2ca8`. The original installation receipt remains evidence for that version.

For the developer probe, prepare the reviewed update locally using the existing IAM stack's ARN. For an existing upgrade stack, select `--purpose upgrade` with that stack's own ARN, template and output directory.

```bash
python3 backend/infrastructure/schema_probe_setup.py --purpose probe \
  --profile "$REVIEW_DIR/target-profile.json" --migration-secret-arn "$MIGRATION_SECRET_ARN" \
  --vpc-id "$DATABASE_VPC_ID" --installed-stack-arn "$PROBE_ACCESS_STACK_ARN" \
  --installed-template "$REVIEW_DIR/probe-access-original.json" \
  --output "$REVIEW_DIR/probe-access-update"
```

Review `review.json` and the proposed `template.json`. Both the operator inline policy and its boundary must grant regional `ec2:DescribeVpcs` and `ec2:GetSecurityGroupsForVpc` on that single VPC ARN. The existing subnet and security-group reads are scoped to the same region. Where the selected profile supplies immutable IDs, the reviewed update may also replace the exact name-only subject with the exact ID-bearing subject for the same repository and environment; audience, provider and all other trust conditions must remain identical. The upgrade operator additionally needs `lambda:ListTags` on the exact staff function to observe its pause and snapshot markers. The worker runtime boundary owns Lambda's runtime networking permissions. [Lambda VPC permissions](https://docs.aws.amazon.com/lambda/latest/dg/configuration-vpc.html) · [EC2 permission scopes](https://docs.aws.amazon.com/service-authorization/latest/reference/list_ec2.html) · [Lambda tag visibility](https://docs.aws.amazon.com/lambda/latest/dg/configuration-tags.html)

After separate IAM-owner authorization, execute the generated `fitfinity-update-probe-iam.py` or `fitfinity-update-upgrade-iam.py` once. It matches the original stack ARN and template hash, the physical role and policies, and their effective IAM documents. Its CloudFormation UPDATE permits only in-place modifications to `OperatorRole` and `OperatorBoundary`. It compares the AWS change-set template to the reviewed candidate, checks the change set completed on the original stack, and reads the trust, inline policy and both policy versions back from IAM. Retain the journal with its operation and change-set IDs. If interrupted, inspect that change set, stack events and IAM readback before any further write. The developer's updated grants still need live verification. [IAM setup operator](../../../backend/infrastructure/schema_probe_setup_operator.py)

## Reconciliation and remaining work

Use [prepare-review.sh](prepare-review.sh) as the single entry point. Run `bash docs/deployment/master-script/prepare-review.sh` without arguments to see the accepted inputs. The script renders review files. It cannot authorize or execute a deployment.

| Phase | What the script prepares | What the operator must verify |
| --- | --- | --- |
| `foundation` and `hosting` | Portable template ZIP and receipt | Match target, profile, input hashes and physical resources. Never substitute saved developer account identifiers. |
| `hosting-access` | Hosting access proposal | Reconcile VPC and security group reads, Lambda alias permissions, WAF tags and boundaries with installed policies. |
| `probe` and `upgrade` | Private worker access and adoption files | Reconcile stack identity, original template, migration secret, network and previous receipts before creating anything. |
| `email` | Read-only discovery and change-set inputs | Confirm the real SES identity, sender authorization, runtime bindings, schedule state and durable delivery receipts. |

Fresh-account automation still needs media bucket controls, journal encryption and versioning, role grants, backup and schema continuity, retirement of temporary workers and recovery after uncertain operations. Incomplete multipart cleanup does not remove completed videos. Rehearse offline with synthetic inputs, then obtain separate authorization for a target rehearsal.

The [source comparison](source-reconciliation.json) and [earlier setup evidence](../../journey.md#master-setup-evidence-from-november-2026) describe historical inputs. Inspect the selected checkout and target before relying on them.
