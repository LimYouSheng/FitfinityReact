# Security infrastructure

*Documentation review · 1 January 2027, 11:50 SGT*

The owner-journey candidate retains the configured server session lifetime, revocation, role and CSRF checks. A cryptographically valid expired access token is distinguished from an invalid token so the browser can refresh a still-valid session. A busy refresh permits a later attempt; uncertain refresh failures retain the existing block. The single-job release uses the existing dedicated OIDC roles, not a merged broad role, and still requires protected-environment approval and exact-source CI/CodeQL. No new IAM, Cognito, clinical storage or email activation is included.

Fitfinity uses **Amazon Cognito** for staff sign-in and authenticator-based MFA, while the **Python FastAPI** backend checks each person's role and record permissions before accessing **PostgreSQL** or saving changes. **SQLAlchemy transactions** and stored command receipts protect against conflicting edits and duplicate updates; private media uses **Amazon S3** through limited, short-lived access links. The selected AWS design uses **CloudFront**, **API Gateway**, **AWS WAF** and **Lambda** to serve and filter traffic, **Amazon RDS for PostgreSQL** for database hosting, and **Secrets Manager with IAM roles** for server credentials. **GitHub Actions**, **Dependabot**, **npm audit**, **Vitest**, **pytest** and **Playwright** support change review and verification. The document distinguishes implemented code from AWS settings requiring current deployment proof; **OpenTelemetry and Grafana** monitoring and additional scanning/recovery layers remain future work.

```mermaid
flowchart TB
  subgraph Input["Untrusted inputs"]
    Browser["Staff browser<br/>Forms, IDs, drafts and cached data"]
    Upload["Media bytes<br/>Untrusted until validated"]
  end
  subgraph Hosting["AWS hosting design"]
    Edge["CloudFront and HTTPS<br/>Prepared edge WAF and security headers"]
    Gateway["API Gateway<br/>Prepared regional WAF and throttling"]
    Static["Private frontend bucket<br/>Prepared origin access control"]
    Runtime["Lambda Web Adapter / FastAPI<br/>Strict hosts, origins and bounded JSON"]
  end
  subgraph Authority["Application controls"]
    Auth["Opaque HttpOnly session cookies<br/>CSRF, expiry and revocation"]
    Roles["Current staff / role / record checks<br/>Rechecked at write transaction"]
    Writes["Reviewed versions and original command keys<br/>Atomic records, history and receipts"]
    MediaGuard["Private upload intents and checksums<br/>Scope, leases, expiry and cleanup"]
    Logs["Allowlisted request diagnostics<br/>No health data, tokens or request bodies"]
  end
  subgraph State["Identity and storage"]
    Cognito["Cognito integration<br/>Required TOTP MFA and verified email"]
    Vault["Secrets Manager configuration<br/>Scoped workload identity"]
    DB[("Private PostgreSQL / RDS design<br/>Verified TLS; auth-token encryption in code")]
    Objects[("Private S3 media design<br/>Explicit activation and IAM acceptance")]
  end
  subgraph Delivery["Source and operations"]
    Git["GitHub PRs and CodeQL<br/>Pinned dependencies / Actions; npm audit"]
    Tests["Frontend, backend and real-API CI<br/>Isolated PostgreSQL and synthetic identity"]
    Release["Manual exact-main image workflow<br/>Protected environment; scoped OIDC role"]
    Operator["Authorized operator<br/>MFA recovery, release and incident procedures"]
  end
  subgraph Future["Planned or unverified"]
    Detect["OTel / Grafana, SLOs and security alerts"]
    Scan["Secret scanning<br/>SBOM / attestations"]
    Harden["CSP / Permissions-Policy<br/>Abuse tuning and independent testing"]
    Restore["Populated restore / migration drills<br/>Measured RPO / RTO and access reviews"]
  end
  Browser --> Edge
  Edge --> Static
  Edge --> Gateway --> Runtime
  Runtime --> Auth --> Roles --> Writes --> DB
  Auth --> Cognito
  Auth --> DB
  Vault --> Runtime
  Runtime --> MediaGuard --> DB
  MediaGuard -->|"Short-lived signed object access"| Browser
  Browser --> Upload -->|"Direct signed transfer"| Objects
  MediaGuard -->|"Verify bytes and references"| Objects
  Runtime --> Logs
  Git --> Tests --> Release
  Release -->|"Image publication; deployment is separate"| Operator
  Operator -->|"Separately authorized recovery"| Cognito
  Logs -.-> Detect
  Git -.-> Scan
  Edge -.-> Harden
  DB -.-> Restore
  Objects -.-> Restore
```

## Scope and status

**Implemented** means code exists; **prepared** means infrastructure configuration or an operator workflow exists; **planned** means further work. Solid arrows show responsibilities and trust boundaries, not proof that the current source is deployed. Dashed arrows identify additional layers. Historical AWS receipts do not establish the present account posture or authorize new actions.

This document owns the security overview and control/evidence map. [Business rules](../business-rules.md) owns requirements, [API contracts](../api-contract/index.md) owns request schemas, [ADR](../architecture/adr.md) owns architecture rationale, [Runbook](../runbook.md) owns operational procedures, [Progress](../../PROGRESS.md) owns current tasks and the H1–H7 backlog, and [Journey](../journey.md) retains milestones and history. This is not a penetration-test report or compliance certification.

## Tools and services by status

Exact package, image and Action pins belong to [Versions](../versions.md). This table identifies the actual owners and their security purpose; a named service is not proof of current account configuration or deployed acceptance.

| Tool / service | Security responsibility | Current status and limit |
| --- | --- | --- |
| React + Vite | Staff UI, explicit API/demo composition and retirement of private UI on identity changes | Implemented frontend; browser controls do not grant server authority. |
| Python FastAPI + Pydantic + Uvicorn | HTTP application, request/schema validation and controlled server entry | Implemented; current-source Lambda deployment remains separately evidenced. |
| Amazon Cognito User Pools | Staff authentication, TOTP MFA, password and verified-email flows | Integration implemented; actual pool/client settings and current live-provider acceptance require verification. |
| PyJWT + Python `cryptography` AES-GCM | Verify Cognito RSA-signed access tokens; encrypt retained provider authentication material with scoped context | Implemented libraries; not encryption of every business field. |
| PostgreSQL + SQLAlchemy + psycopg | Relational constraints, reviewed-version transactions and durable command receipts | Implemented, tested against isolated Docker PostgreSQL; not browser-only persistence. |
| Alembic | Versioned forward database migrations and compatibility evidence | Implemented; populated deployed migration/restore acceptance remains separate. |
| Amazon RDS for PostgreSQL | Managed database hosting, private networking, encryption and backup settings | Prepared/historical AWS foundation; actual settings and recovery guarantees need current evidence. |
| Amazon CloudFront + Amazon API Gateway + AWS WAF | HTTPS/static delivery, API routing, prepared security headers, regional/edge filtering and throttling | Infrastructure design/operator checks exist; present deployment behavior must be measured and inspected. |
| AWS Lambda + Lambda Web Adapter | Run the ordinary FastAPI HTTP container in the selected AWS runtime | Runtime image path implemented; image publication does not update the Lambda function. |
| Amazon S3 | Private frontend origin and separate protected-media storage responsibilities | Hosting design and media adapter implemented; bucket policies, origin access, CORS and media activation need environment acceptance. |
| AWS Secrets Manager + IAM + GitHub OIDC | Retrieve scoped server secrets; use short-lived, purpose-specific release credentials | Managed configuration and workflow roles prepared; actual grants, trust policies and rotation/recovery require review. |
| AWS CloudFormation + boto3 / AWS CLI operators | Prepare and validate target-bound infrastructure operations | Source tooling exists; historical templates are not permission to execute or recreate resources. |
| GitHub Actions + Dependabot + npm audit | Required CI, grouped update proposals and blocking npm high/critical advisory checks | The [dependency check](../../scripts/dependency-maintenance.mjs) requires consistent full commit pins in workflows and local composite actions. [Versions](../versions.md#github-actions) records the sources. Python custom locks, Compose images and deployed remediation remain separate maintenance scopes. |
| Vitest + pytest + Playwright + Docker Compose + RustFS | Unit, backend and browser permission/persistence/recovery evidence using isolated PostgreSQL and S3-compatible storage | Implemented suites; local signed-token provider substitutes Cognito. RustFS is a test service, not the production media host. |
| Amazon ECR image scanning and repository image-acceptance operators | Inspect the candidate image digest and retain release findings | Manual publication/acceptance path exists; no new scan or finding closure is claimed by this document. |
| Allowlisted Python JSON logging; prepared Amazon CloudWatch metrics | Request IDs/timings/error types and infrastructure signals with bounded sensitive-data exposure | Application logging implemented; prepared WAF metrics do not establish active alerts or complete monitoring. |
| OpenTelemetry + Grafana | Proposed correlated traces, metrics, dashboards, SLOs and alerts | Planned, not implemented/activated; collector, storage backend, hosting and retention choices still require design and cost review. |
| [CodeQL workflow](../../.github/workflows/codeql.yml) | JavaScript/TypeScript and Python static security analysis; independent parallel jobs on PRs, main pushes and Monday 09:00 Singapore | Merged and scanning; main baseline contains nine findings, with targeted assessments in [False positives](false-positives.md). A successful scan is not a zero-finding certificate or a severity merge gate. |
| GitHub secret scanning / push protection | Detection/prevention of committed secrets | Account availability/activation unverified. |
| AWS CloudTrail, Config, GuardDuty and Security Hub | Candidate audit, configuration/compliance signals and threat/finding aggregation | Evaluate current coverage and need; not verified enabled or authorized for provisioning. |
| SBOM and artifact-attestation tooling; media malware scanner | Proposed supply-chain provenance and content inspection | Tools not selected or implemented. Choose and test them in scoped H3/H4/M7 work; do not imply checksums perform malware scanning. |

## 1. Assets and trust boundaries

| Asset | Main threats | Protection and remaining limits |
| --- | --- | --- |
| Staff identity and sessions | Stolen credentials, bypassed MFA, stale authority, account substitution | Cognito MFA integration, opaque sessions, encrypted provider tokens, revocation and current staff checks; live-provider and operator access acceptance remain separate. |
| Client health, assessments and contact details | Cross-record reads, excessive Trainer access, diagnostics leakage | Role/assignment checks, scoped projections and redacted diagnostics. Current assignment determines Trainer form visibility. Manage Health Forms controls edits, completion, file import, export and originals. General notes follow a separate start-date rule. |
| Schedules, credits and remuneration | Concurrent overwrite, duplicate effects, forged approval, unsafe Undo | Transactional current authority, reviewed versions, actor-private receipts and immutable evidence; restore must preserve those relationships. |
| Library/session media | Public exposure, substituted bytes, stale access, premature deletion | Private intents, signed transfers, checksum checks, reference/lease protection and fixed expiry; production IAM/CORS/activation need actual evidence. |
| Secrets and release artifacts | Wrong-account writes, leaked credentials, malicious dependencies | Server-only configuration, exact resource/source checks, scoped OIDC and verification; repository/cloud access settings need independent review. |
| Availability and recovery | Resource exhaustion, database failure, provider outage, silent errors | Bounded requests/connections and prepared edge controls; sustained-load budgets, alerting and populated recovery drills remain incomplete. |

Browser roles, hidden buttons, record IDs, stored drafts, timestamps and successful previous requests are untrusted. A capability flag describes available functionality, not permission. A valid identity token still requires current application authorization. See [BR-001–011](../business-rules.md#service-boundary).

## 2. DNS, HTTPS, edge and network boundary

**Prepared hosting controls.** [Hosting design](../../backend/infrastructure/hosting_design.py) specifies CloudFront with a private static S3 origin, HTTPS API forwarding, edge and regional WAF ACLs, and API Gateway throttling. Its WAF rules include an IP rate rule and AWS managed known-bad-input rules. Sampled request capture is disabled to avoid recording credentials; metrics are enabled in the design. These settings are bounded defenses, not proof of protection against every attack or distributed abuse.

The prepared response-header policy includes `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer` and HSTS. Static and API cache behavior differ; protected API traffic must not become a public cached response. Comprehensive CSP and Permissions-Policy are not established by this inspection. Verify actual headers, alternate origins, DNS/TLS ownership, certificate renewal and WAF/throttling behavior on the intended deployment before claiming them active.

**Private database design.** [Foundation template](../../backend/infrastructure/test-foundation.json) specifies private, encrypted RDS, deletion protection and forced TLS. [Runtime design](../../backend/infrastructure/private_runtime_design.py) and [hosting checks](../../backend/infrastructure/hosting_operator.py) bind network/resource identities. Application [settings](../../backend/app/config.py) require `sslmode=verify-full` and explicit non-wildcard hosts for staging/production. Private subnets and encryption do not replace database grants or record authorization. NAT/egress paths and security groups require review against the actual account, not assumptions from a diagram.

The existing TEST foundation template specifies a one-day backup retention baseline; other retention changes and historical receipts must be reconciled before describing deployed backup policy. It is not a production RPO/RTO guarantee. Do not replay old bootstrap or replacement commands to make infrastructure match this overview.

## 3. Identity, MFA and session security

[Cognito integration](../../backend/app/auth/cognito.py), [authentication service](../../backend/app/auth/service.py) and [JWT verification](../../backend/app/auth/jwt.py) own sign-in and challenges. JWT checks constrain algorithm, issuer, client, token purpose, required claims and timing; JWKS retrieval is bounded and rejects redirects. Staff identity must map to the current active application account. Browser-supplied bearer authorization is rejected by the staff HTTP boundary; the browser uses the server session flow.

[Auth routes](../../backend/app/auth/routes.py) issue opaque cookies with HttpOnly, Path=/ and SameSite=Lax; Secure is required outside local/test settings. Secure deployments use `__Host-` cookie names. The database stores hashed handles; sensitive retained provider tokens/flow material use [AES-GCM authenticated encryption](../../backend/app/auth/security.py) with purpose/row context and configured keys. This is not field encryption of every health or business record.

Session-bound CSRF and exact Origin checks protect mutations. Expiry, account epochs and revocation guard old sessions and concurrent authentication flows. The service bounds challenge attempts and authentication demand; these controls do not establish comprehensive edge rate limiting. HttpOnly reduces cookie-value theft but does not stop an injected same-origin script acting through a signed-in browser. XSS, CSRF and stolen credentials require different defenses.

Password policy and verified staff email transitions remain in [Business Rules](../business-rules.md#authority-and-privacy) and the auth/API owners. The Owner can reset active Admins and Trainers. An Admin with **Reset Trainer Authenticators** can reset active Trainers only. Require an independent identity check, the caller’s own fresh code and an audited request. An operator handles the Owner separately. The Owner contact-profile API cannot change login email. Owner self-service email requests use the existing identity-bound verification flow: retain the old address until verified provider readback, then revoke sessions. This local candidate does not establish live Cognito delivery acceptance. The [runbook procedure](../runbook.md#52-operator-assisted-lost-authenticator-recovery) and synthetic recovery drill do not establish a live reset or authorize one.

## 4. Request validation and record authorization

[Request middleware](../../backend/app/auth/middleware.py) rejects ambiguous sensitive headers and requires JSON and an exact configured origin on POST. It limits request bodies before parsing to 16 KiB on `/auth/` routes and `/me`, and 128 KiB on ordinary `/api/` routes. Oversized bodies receive HTTP 413. Pydantic schemas and domain checks constrain the accepted fields and values. Authentication and authorization apply independently of the browser’s CORS policy.

Only the [assessment PDF review and import routes](../api-contract/clients-and-packages.md#assessment-pdfs) allow a JSON body of up to 4 MiB plus 8 KiB. The [batch](../../backend/app/api/assessment_pdf_schemas.py) contains 1–11 files. [Review and import](../../backend/app/api/assessment_pdf_exchange.py) limit all base64 content together to 4 MiB and each decoded PDF to 2 MiB. They run a separate [parser](../../backend/app/assessment_pdf_worker.py) with a 256 MiB address-space limit, three seconds of CPU time and a five-second subprocess timeout.

[Authorization](../../backend/app/authorization.py), [staff API](../../backend/app/api/staff.py) and domain owners scope reads and recheck current permissions at the write boundary. A Trainer needs Add and Edit Clients to edit a client’s contact details. The five fields on the Trainer’s own profile follow [BR-037](../business-rules.md#br-037) independently of client and schedule permissions. In-scope forms remain readable without either edit permission under [BR-004](../business-rules.md#br-004). [Package management](../business-rules.md#br-038) has an independent package grant. Guessed IDs cannot extend either scope. Historical session visibility does not grant current mutation or full-profile access. The server checks delegated Admin rates, Trainer permissions and remuneration independently under BR-005. Only the Owner may configure these grants. Changes expire existing Admin sessions. A disabled staff action produces no proposal. Historical proposals and receipts retain their private audience. Manage Sessions and Schedules controls Admin progress and session sharing, including recordings. The server rechecks the exact content and current permission before preparing a share. Users must still explicitly send the files. Current enforcement scope and source-versus-deployed acceptance are in [Progress](../../PROGRESS.md). See [the BR-to-owner index](../code-owners/index.md#11-business-rule-to-owner-index) for each rule's implementation.

Frontend login-generation, review-lifetime and confirmation guards retire stale private UI and callbacks. They preserve user intent through ordinary refreshes while server versions reject stale saves. These UI guards complement server checks; they cannot authorize a write. The [ADR lifecycle table](../architecture/adr.md#adr-001) explains the boundaries.

## 5. Transaction integrity, idempotency and recovery

Security includes preventing duplicate credit debits, unauthorized schedule changes and corrupted audit evidence. [Database transactions](../../backend/app/database.py), [API domain owners](../../backend/app/api) and [models](../../backend/app/models) keep required records, reviewed versions, history and original-command receipts in the same transaction. Actor-scoped keys do not expose another actor's receipt or authorize a changed command.

A lost response is an unknown outcome. Read the original receipt before any explicitly confirmed retry; retain the same immutable intent/key. A committed save followed by refresh failure must not become a second write. Permitted Undo is a reviewed compensating transaction constrained by current authority, dependencies and original evidence; it is not arbitrary rollback or erasure of history. See [BR-009–011](../business-rules.md#persistence-conflicts-and-recovery) and [Undo rules](../business-rules.md#permitted-undo).

Cognito and S3 effects do not share a PostgreSQL transaction. Email-change reservations, upload intents, leases and recovery state bridge those boundaries without pretending they are atomic. Operator mistakes, restored old data or provider compromise still require reconciliation. Deploying old code does not reverse financial or database effects.

## 6. Private media and outbound integrations

[Media storage](../../backend/app/media_storage.py) serves private library assets and recordings through scoped, short-lived signed operations. Publishing metadata requires verification of stored size/type/checksum and current permission/version. Reads recheck attachment scope; cleanup respects active leases, references, fixed recording expiry and permitted package-deletion Undo holds. The library approval flow additionally keeps pending uploads out of the published catalogue, restricts review leases to the Owner/originating Admin, and checks proposal visibility again after download. Closing a proposal denies new review reads; existing signed URLs remain bounded by their original short lease. Pending review holds bytes from abandoned-upload cleanup without extending upload access. A signed URL is temporary delegated access, not proof of identity; avoid exporting it into logs or public content.

The session export dialog verifies asset identity, session version, size, type, hash and expiry before offering selected recordings for native sharing. A successful browser handoff cannot establish which recipient received a copy. The device and receiving application control files after handoff. The existing Admin session sharing permission covers the PDF and selected recordings. Approval binds the recording selection and session version. Prior caption-only approvals cannot authorize files. Playback access is independent of the export controls.

Media is default-disabled until an authorized release supplies an existing private bucket, runtime IAM and reviewed CORS. Local RustFS tests prove real object IO and application controls, not AWS S3 permissions or a deployed lifecycle policy. Transcoding, captions, malware/content scanning and scheduled worker acceptance remain future work. MIME/checksum validation is not malware detection.

Provider clients use reviewed configuration rather than accepting arbitrary caller-selected credentials or endpoints. [Managed secrets](../../backend/app/managed_secrets.py) checks complete same-account, configured-region secret references; [settings](../../backend/app/config.py) restrict identity/origin configuration. Future Glofox entitlement/public-site integrations and real messaging must receive their own authorization, validation and threat review. PDF/share or WhatsApp-open audit is not proof of message delivery.

## 7. Secrets, encryption, retention and restore

AWS-managed configuration loads validated Secrets Manager values at startup, with runtime and migration purposes distinguished. It is not an automatic rotation worker; key/secret changes require compatible configuration and reviewed restart/redeployment. Keep secrets out of Vite bundles, source, chat, diagnostic artifacts and UAT worksheets. Workload IAM must authorize only the reviewed resources; syntactically valid ARNs alone do not grant access.

Encryption has separate layers: verified TLS in transit, prepared RDS/S3 encryption at rest, and code-level authenticated encryption for retained authentication material. None prevents an authorized but overprivileged process from reading data. Key access, runtime/migration grants, operator access and recovery copies need independent control. A backup without usable keys or corresponding media/identity evidence may not restore a working system.

[Forward migrations](../../backend/migrations) preserve applied history and refuse destructive evidence loss where required. Retention, lawful deletion, backup access, recovery-point consistency and measured RPO/RTO remain operational work. Restore in isolation, fence obsolete writers and reconcile media/identity/provider effects before reopening. The [restore runbook](../deployment/workflows/index.md#7-data-protection-and-restore) owns the procedure; no alternate host or database is claimed as a ready hot standby.

## 8. Availability and denial-of-service limits

The [staff REST stage](../../backend/infrastructure/hosting_design.py) has one shared `ANY /{proxy+}` method. Its target is five requests per second with a burst capacity of ten across all staff. Static files and WebSocket frames use separate paths. Establishing a socket ticket and refreshing app data use the shared REST budget. [API Gateway throttling](https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-request-throttling.html) can return HTTP 429 before the API function runs.

Before client launch, model five and ten trainers signing in, reloading sessions, switching back to a warm app and saving at the same time. Use an isolated test deployment with synthetic data and separate approval for load generation. Count calls by second, distinguish gateway 429s from Lambda throttles and deployment pauses, and check latency, database connections and write integrity. Minute totals alone cannot establish burst capacity. Review both the hosting template and its operator checks when changing the rate or burst.

Request-size and schema bounds, authentication attempt limits, finite database pools, statement/lock timeouts and bounded cleanup batches constrain specific work. Prepared WAF/IP rules and API Gateway throttling add another layer when actually deployed. They do not establish tenant fairness, adequate capacity or immunity to credential attacks and costly valid requests.

[Database configuration](../../backend/app/database.py) disables overflow connections and keeps transaction ownership explicit. Lambda concurrency can still multiply demand across instances. Measure cold/warm p50/p95/p99, connection waits, saturation, errors, upload/cleanup backlog and browser responsiveness before choosing limits or capacity changes. Existing fault/restart tests cover defined cases; mutation, full latency campaigns and broader overload/resilience gates remain planned in [H1–H3](../../PROGRESS.md#m10-work-packages--planned).

## 9. Source, dependencies and release supply chain

[Dependabot](../../.github/dependabot.yml) configures bounded weekly npm, Actions and Dockerfile proposals, with separate eligible security grouping. [CI](../../.github/workflows/verify.yml) audits locked npm dependencies including development tooling and blocks high/critical findings. Python hashed locks, pinned Actions and reviewed container references constrain inputs; custom Python locks and Compose images still need manual maintenance. Clean npm output is not a complete OS/container/Python vulnerability assessment or proof against unknown compromise.

The [manual image workflow](../../.github/workflows/aws-image.yml) checks the exact selected main revision, consumes successful verification for that exact main source and uses the protected `aws-test` environment and purpose-specific OIDC role for image publication/scanning. It does not deploy Lambda. Staff [CI](../../.github/workflows/ci.yml) has read-only repository access and no Pages deployment job. New release evidence must originate from the current main verification workflow. Deployment must bind source/artifact, account, resource identity, grants and migration compatibility; source-merge authority does not authorize AWS actions.

The temporary developer-only scan exception is owned by [the runbook](../deployment/workflows/index.md#temporary-developer-image-exception). It retains the original findings, records explicit risk acceptance and rechecks target/runtime/finding bindings and expiry at downstream gates. This is not a false-positive dismissal or a production exception.

Repository branch protection, required reviews, organization MFA, secret scanning/push protection, code-scanning merge protection, artifact attestations and cloud security services are separate settings. Their activation is not established by this source review. The reported 0-open/26-closed alert state is dated user evidence, not a fresh security audit. Use [Versions](../versions.md), [dependency procedure](../runbook.md#3-dependency-maintenance-and-dependabot) and Progress for maintenance scope and status; do not dismiss findings to obtain green checks.

## 10. Diagnostics, operator access and incident response

[Observability](../../backend/app/observability.py) emits allowlisted request ID, method, route, status, duration and error type. It avoids request bodies, credentials, raw URLs and SQL errors; database parameters are hidden. These logs are not tamper-proof business ledgers, distributed traces or accepted SLO/alert coverage.

OpenTelemetry/Grafana, cross-layer correlation, dashboards and actionable security/availability alerts remain planned. Redaction, sampling, cardinality, retention, receiver access and cost controls must be tested before export. Export failures must not block protected writes or recovery. A quiet dashboard cannot establish health, especially before ingestion is accepted.

GitHub, AWS, database administration and future telemetry accounts need named owners, least privilege, MFA, recovery arrangements and offboarding separate from app roles. Emergency access must retain target binding and audit evidence. The [incident runbook](../runbook.md#5-incident-response-and-recovery) owns containment and recovery: preserve evidence, identify affected revision/account, use authorized revocation, reconcile durable effects and restore a verified state. Do not log secrets or delete evidence while investigating.

## 11. Additional layers to adopt

These are proposed or incomplete acceptance items, not newly enabled capabilities. [Progress H1–H7](../../PROGRESS.md#m10-work-packages--planned) remains the only implementation backlog. Each layer needs source/configuration, meaningful tests and environment acceptance before it can be marked active.

| Priority / backlog | Additional layer and purpose | Dependencies / acceptance evidence | Rollout boundary |
| --- | --- | --- | --- |
| Before launch · H3/H6 | Administrative access review, MFA/recovery and offboarding | Actual IAM/GitHub identities, least-privilege runtime/migration/operator grants, denied-action checks and audited recovery rehearsal | Review current account settings; no automatic grant or new app-admin power. |
| Before launch · H3/H6 | Verify edge/TLS/WAF and production isolation | Actual headers/hosts/certificates, private origins, WAF and throttling tests, wrong-account/secret/resource rejection, developer/production data separation | Existing prepared settings need deployment proof; tune with legitimate sign-in/media traffic and false-positive review. |
| Before launch · H6 | Backup/restore and migration recovery | Agreed retention and RPO/RTO; encrypted populated restores, compatible keys/media/identity, single-writer fencing and recovery timing | Start isolated; changes to AWS backup, replication or production restore require separate authority and cost review. |
| Before launch · H5/H6 | Operational/security detection | Redacted correlation, availability/auth-abuse/error/backlog dashboards, actual ingestion and alert routing with named responders | Default-disabled preparation; separately authorize Grafana/export costs, credentials and activation. |
| Next · H3 | CSP and Permissions-Policy; strengthen browser hardening | Script/connect/media inventory, report-only CSP review, camera/signature/PDF/PWA tests, enforcement and rollback evidence | Do not block approved recording/sharing or assume HSTS/CSP from local development headers. |
| Next · H3 | SAST, secret scanning/push protection and cloud posture review | Supported account/plan, safe seeded detection fixtures, actionable triage; evaluate CloudTrail/Config/GuardDuty/Security Hub coverage where justified | None is claimed enabled; assess data collection, permissions and cost before activation. |
| Next · H4 | Python/container coverage, SBOM and artifact provenance | Compatible lock regeneration, OS/browser findings triage, verified image digest, dependency inventory and rejected provenance mismatch | Preserve full CI and manual release authority; no automatic dependency merge or unreviewed image replacement. |
| Next · H1/H2/H3 | Mutation, abuse/load and dependency-failure campaigns | Critical rule baseline, surviving-mutant review, representative concurrency/cold-warm data and unchanged durability/authority invariants | Isolated synthetic targets first; production load and paid services require authorization. |
| Next · H3/H6 | Media content scanning and safe processing | Threat model, quarantine/publication policy, clean/malicious fixture handling, failure/recovery and cleanup lease tests | Future M7 integration; do not label existing checksum validation a malware scanner. |
| Later · H3/H6 | Independent threat review and penetration testing | Scoped authentication, authorization, media, recovery and deployment findings; remediation/retest against a known revision | Agreed test environment and operator scope; no uncontrolled customer/provider actions. |
| Later · H6 | Stronger recovery/continuity and key rotation drills | Measured availability/recovery need, cost model, compatible token keys and database/object restore, no split-brain writes | No hot standby or automatic promotion implied; choose architecture only after evidence. |

## 12. Verification and maintenance map

| Control family | Repository evidence owners | Separate acceptance still needed |
| --- | --- | --- |
| Identity, cookies, CSRF and revocation | [Auth security](../../backend/tests/test_auth_security.py), [session tests](../../backend/tests/test_auth_sessions.py), [browser authentication](../../tests-api/authentication.spec.js), [MFA drill](../../backend/tests/test_mfa_recovery_drill.py) | Real Cognito, exact deployed origin/cookies and authorized operator recovery. |
| Record permissions and financial integrity | [Backend tests](../../backend/tests), [operation evidence matrix](../api-contract/index.md#domain-operation-inventory), [real-API scenarios](../../tests-api) | Current deployed revision, populated data and physical role UAT. |
| Media scope, immutable bytes and cleanup | [Storage tests](../../backend/tests/test_media_storage.py), [library tests](../../backend/tests/test_exercise_library_api.py), [recording tests](../../backend/tests/test_session_media_api.py) | Actual S3 IAM/CORS, bucket policy, scheduling and processing/retention acceptance. |
| Restart, transactions and migrations | [Process-restart drill](../../backend/tests/test_process_restart.py), [migrations](../../backend/migrations), [infrastructure verifiers](../../backend/infrastructure) | Populated deployed recovery, grants, backups and measured RPO/RTO. |
| Hosting and release guardrails | [Hosting verifier](../../backend/infrastructure/verify-hosting.py), [private-runtime verifier](../../backend/infrastructure/verify-private-runtime.py), [workflows](../../.github/workflows) | Actual account settings, deployed image/digest, TLS/WAF and operator access. |
| Browser/device workflows | [Developer UAT](../uat/developer.md) and [role checklists](../uat/README.md) | Executed developer AWS/physical-device results; blank worksheets are not passed tests. |

Update this overview when a trust boundary, identity scheme, permission model, secret/storage policy or release path changes. Change the owning BR/API/runbook rather than duplicating mutable requirements here. Keep observed findings and exact remediation status in Progress, dated decisions in Journey, and verify deployed controls independently from source CI.

Full frontend verification checks dependency consistency with read-only access. The gate covers Python manifest/two-lock agreement, installed Node compatibility, shared workflow/runtime pins, minimatch override resolution and generated inventory freshness. These checks detect drift; they are not a Python/OS vulnerability scanner or evidence of deployed remediation. Existing npm audit and full application gates remain required.

CodeQL uses GitHub-maintained Action v4 pinned to an immutable commit, `build-mode: none` for both interpreted-language analyzers, and job-scoped `security-events: write` plus `contents: read`. It does not install application packages or call AWS. The public repository is eligible for CodeQL; no paid security plan is enabled. Review alerts in GitHub Security → Code scanning, distinguish false positives from accepted risks, and do not dismiss findings merely to obtain green checks. Initial upload and high/critical finding triage must precede any claim of security acceptance. Required severity-based code-scanning protection is a separate repository setting; it is not enabled by a green workflow. Default-setup inspection returned 403 with the available integration; if GitHub reports a default/advanced configuration conflict, inspect that setting before changing it.

Finding assessments and their targeted evidence are owned by [False positives](false-positives.md). An assessment is specific to its reviewed source and trust boundary; it does not suppress queries or establish deployed acceptance.

The browser CI setup helper validates every Ubuntu URI against exact reviewed archive/security endpoints before changing the source file. Mixed unreviewed repositories, URI continuations and deceptive URL forms are rejected; signed suites and keys are preserved. This is a source-level CI setup control, not an AWS infrastructure change.

Release preparation in `aws-release-prepare.yml` has repository read access only, no OIDC token or protected AWS environment, and no publication/deployment step. Its parallel build evidence does not establish vulnerability scan acceptance or deployed security; the existing protected image-publication boundary remains separate. The source inventory emits deployment HOLD until current configuration, populated migration/backup and rollout evidence are reviewed; see [Runbook 6.2](../deployment/workflows/index.md#62-deployment-preparation-and-acceptance).

Backup readiness retains an explicit environment gap: developer RDS was observed available, encrypted/private with one-day retention. A5 November operator attempt to raise retention to 14 days was rejected by the Free Tier account-plan limit; the user subsequently confirmed UPDATE_ROLLBACK_COMPLETE; re-observe current state before any later change. The user deferred 14 days until account-plan upgrade and migration to client AWS. Destination eligibility, storage cost, actual retention/recoverable points and a populated restore drill must be verified before claiming the target achieved; see [Runbook 6.2](../deployment/workflows/index.md#62-deployment-preparation-and-acceptance). No account upgrade, migration or retry is authorized by this documentation.

Current-release observation (`aws-release-observe.yml`) is a separate manual main-only operation behind `aws-test`. Its existing hosting role is narrowed by an inline read-only session policy; it cannot retrieve Secrets Manager values, invoke functions or write infrastructure. The collector retains only projected metadata and hashes, with offline redaction/identity/mutation-denial probes. The first read-only run 41981485762 succeeded on 5 November 2026; it observed metadata only and did not establish database schema, health or restore acceptance. The populated-upgrade primitive and template planner are not exposed through API routes and do not authorize a live deployment; see [Runbook 6.2](../deployment/workflows/index.md#62-deployment-preparation-and-acceptance).

The observation receipt separates latest and alias-qualified serving feature flags; secret values remain excluded from both. `backend/infrastructure/read-schema.sql` is a catalog-only, read-only transaction ending with ROLLBACK for an independently authorized private connection. It neither creates network access nor reads customer rows, and is not executed by the metadata-only AWS workflow. Isolated PostgreSQL validation is not a deployed-schema receipt.

The prepared private schema observer (`backend/app/schema_probe.py`) is a separate Lambda entry point, not a staff-API endpoint. Its offline planner grants only the exact migration secret plus scoped logs and Lambda VPC networking, denies function-code ENI operations, and creates no public invocation trigger. Fixed SQL digest, database/user identity, TLS, read-only sessions and logical expiry constrain execution; errors do not expose database/provider messages. Deployment and operator invocation permissions, image provenance, current network bindings, any customer-key decrypt grant and owned resource cleanup remain unverified. The developer retention update rolled back completely according to the user; the 14-day client-account target remains deferred. See Runbook 6.2 for activation boundaries.

The draft private schema-observation workflow uses a separate `fitfinity-test-github-schema-probe` operator role and the protected `aws-test` environment, with `AWS_SCHEMA_PROBE_ENABLED` off by default. It retrieves exact successful main preparation/image artifacts, validates source/SQL/template and current scan/configuration, and refuses public triggers or foreign cleanup. The probe runtime alone retrieves the exact migration secret and runs the fixed read-only catalog query. Local lifecycle tests simulate AWS; role provisioning, environment protection, live network access and actual execution are unverified. The [runbook](../deployment/workflows/index.md#62-deployment-preparation-and-acceptance) owns activation and cleanup; no staff deployment or new security control is claimed active.


Deployment identity consolidation is in progress. The validated profile and its SHA256 bind the first portable probe IAM/template consumers; foreign-account/region/secret metadata and client installers run under developer caller identity are rejected in offline tests. Client OIDC trust binds its exact repository/environment, including encoded colon characters. Existing permission ceilings and wrong-target checks remain; new private-worker VPC permissions require a reviewed update to installed developer IAM. Profiles contain metadata, not credentials, and do not authorize cloud writes. Image/probe/observation workflows and regional runtime clients now consume validated target configuration. Portable foundation/identity/storage/hosting rendering has offline evidence; combined source acceptance and live two-target acceptance remain pending in Progress. No blanket multi-account readiness is claimed.

The private upgrade worker is separate from the staff API and read-only schema probe. Its prepared template has no public URL or trigger, uses a distinct runtime boundary and accepts only the fixed reviewed operation. Expiry is checked before secret retrieval and before database migration; invalid/uncertain outcomes expose no database errors. Shared image evidence validation requires matching target/source/digest and fresh complete scan evidence; upgrade image validation additionally binds every migration file and the upgrade/runtime-grant implementation. These are source controls with isolated tests. A separate upgrade IAM template now scopes invocation/pass-role/stack access to the upgrade worker; its operator cannot retrieve secret values, modify the staff runtime or install a public URL. The default probe installer rejects upgrade templates; an explicit upgrade-purpose bundle installs a separate access stack. The manual upgrade workflow is disabled by default, uses protected main dispatch and retrieves source-bound evidence before OIDC credentials. Its executor verifies disabled staff concurrency and the saved hosting-template pause, fresh private catalog and available encrypted snapshot identity, persists intent before writes and marks the worker to prevent blind replay. PostgreSQL table locks refuse in-flight transactions before DDL. Runtime grants are now explicitly reconciled inside the upgrade transaction, with excessive/future-table grants refused. Upgrade IAM installation, maintenance IAM installation/activation, traffic resumption and live acceptance remain pending; the verified probe role is not upgraded or reused implicitly.

The prepared maintenance workflow uses its own profile-derived role and matching permission boundary for exact staff concurrency/tag operations and target release snapshots. Its direct policy grants no credential retrieval, migration invocation, image publication, Lambda code updates or snapshot deletion. CloudFormation stack access can nevertheless use the attached service role; the concurrency-only source validator, protected workflow and service-role review are therefore required boundaries, not an IAM-only guarantee against code deployment. Code enforces pausing to zero; IAM scopes the concurrency API to the exact function but cannot itself restrict the numeric concurrency value. Original-operation cloud markers and durable receipts prevent stale receipt replay. Before snapshots or migration, the saved CloudFormation template must also have concurrency 0, preventing a failed rollout’s automatic rollback from restoring active traffic. Maintenance Actions now use the shared exact change-set executor for that concurrency-only pause; the role has scoped hosting-stack/change-set access but no Lambda code/configuration-update authority. A separate runtime role is required for future full rollout. The upgrade role gains only hosting-stack DescribeStacks/GetTemplate reads. Snapshot creation still waits for the observed runtime timeout; expired read-only recovery preserves uncertainty, and raw templates are not retained in operational receipts. Provider activation is still unperformed.

Release artifact controls are source-prepared in `release_evidence.py` and `release_frontend.py`: source/profile/manifest bindings, current schema and exact catalog table privileges, stack-owned S3 destination, expected account owner, create-only writes and checksums. A durable per-object intent prevents blind replay after lost responses, and read-only inspection never writes. The prepared `release_artifacts.py` collector verifies successful manual-main producer identity and exact source before download, refuses redirected evidence and rechecks the checkout. `release_rollout.py` now checks live scan, uploaded objects and catalog freshness before creating or executing rollout changes, and binds recovery to the original evidence digest. The manual paused-rollout workflow now fetches evidence before credentials and retains uncertain receipts; exact release IAM and activation remain pending; they do not establish deployed controls or new alert disposition.

Rollout access preparation separates exact-stack `DescribeChangeSet` reads from conditioned `ExecuteChangeSet` writes in both operator policy and permissions boundary. Reading a change set does not authorize its execution. CloudFormation may report an unchanged attribute reference when the referenced resource changes; the validator accepts that dependency only when both reviewed templates retain the exact reference, AWS reports the matching dynamic cause, and the cause is another reviewed modification with no replacement. Actual property changes remain subject to the existing allowlist and complete evidence checks.

The rollout provider permits only its listed S3, scan, identity, runtime-read and change-set APIs. It rejects endpoint overrides, disables automatic retries and suppresses private provider error text. Only an actual HeadObject not-found response becomes an absent object; access denial never authorizes upload. Recovery receipts store artifact/version pointers and hashes, not raw runtime environment templates. This is source-tested behavior; the new workflow has not been activated or run against AWS.

Read-only rollout recovery may use an ancestor release after main advances. The current protected checkout verifies the original source and receipt-producer lineage before downloading retained intent; it does not run archived code. The provider adapter additionally rejects PutObject, CreateChangeSet, ExecuteChangeSet and UntagResource in recovery mode. Those standalone modes do not authorize new writes. The separate explicit inline-upload recovery route runs current verified main code but may finish an ancestor release only when application inputs are identical and original verification remains within seven days. It requires fresh manual protected approval, authenticates original artifacts and journal history, conditionally claims one recovery run, preserves completed migration evidence, reconciles/replaces only the owned expired observer, and retains both old and fresh reviews. Conditional exact-byte retries do not permit overwrites or unbounded replay. Existing dedicated stage roles and current scan/catalog/health gates remain enforced. [Recovery effects and limits](../deployment/workflows/index.md#explicit-recovery-of-an-interrupted-inline-frontend-upload). These checks have offline evidence, not live recovery acceptance.

Routine-release policy preparation binds stack-owned Lambda, ECR, S3 and CloudFront resources and the exact retained CloudFormation role. Operator PassRole is limited to that role and CloudFormation. Feature-aware service authority permits PutRolePolicy only on the exact runtime role, and managed-policy version changes only for a hosting-owned runtime boundary; an externally owned boundary requires its separate owner operation. Secret retrieval and bootstrap deletion remain excluded. Its PassRole grant is limited to the existing runtime role and Lambda, with code/configuration updates limited to the exact function. Attached service roles are usable by permitted stack operators without PassRole, and IAM cannot constrain concurrency values; source guards enforce reviewed deltas. Policies remain uninstalled and require actual resource-handler validation before activation; Runbook owns that procedure.

The IAM owner planner preserves existing standard or numeric-ID GitHub OIDC subjects for the exact configured repository/environment; it never converts retained numeric trust to name-only trust. Fresh GitHub ID/claim and AWS role-drift checks remain required before applying its proposed template. Unknown attachments or foreign boundary owners stop preparation.


Resumption now has a separate expiring operation bound to the authenticated completed paused-release receipt. Health checks verify the reviewed distribution, release prefix, alias/image and capacity plus bounded public frontend/API responses. Finalization requires fresh exact-release health and durable intent before removing only the current operation's maintenance/snapshot tags. Proposed IAM restricts UntagResource to the exact function and those two tag keys; source checks additionally verify marker ownership. No snapshot deletion is granted. These are offline-tested source controls; live role installation, deployment and recovery acceptance remain pending.


The rollout entry point checks a previously completed canonical main verification run for the exact source before AWS authentication. `release_verification.py` requires every application aggregate and shard, the latest exact-source main CodeQL analysis and any emitted CodeQL result check. GitHub's PR-only result check may be absent on main; this is recorded explicitly, while both analysis jobs must pass. This reuses verified source evidence without relaxing operational review/catalog expiry or final-head PR checks.

Configured immutable GitHub owner/repository IDs are paired, included in the profile fingerprint and matched against Actions-provided IDs. New-target trust uses those IDs when configured; retained developer trust is not silently rewritten. An explicitly reviewed installed-worker update can migrate its exact name-only subject to the configured immutable IDs for the same repository/environment, while preserving the audience, provider and other trust conditions. Actual GitHub metadata and IAM readback remain required. `portable_onboarding.py` only exports hashed review templates without credentials or provider calls. Neither template generation nor the current offline release regressions establish installed IAM, live migration, backup or deployment acceptance.


Private catalog evidence must match both source fields, target fingerprint and the packaged SQL digest before extraction. Release readiness requires the runtime role's LOGIN, database CONNECT and public-schema USAGE as well as exact table grants; observer permissions cannot substitute for runtime access. The changed SQL invalidates older catalog receipts and requires a fresh private probe. Raw worker replies remain bound to invocation status and worker identity; malformed upgrade replies preserve uncertain intent rather than permitting replay.

Private probe/upgrade failures retain static allowlisted provider codes, CLI exit status and recognized denial categories through `schema_probe_operator.aws`; raw stderr/stdout and unknown provider tokens are not exposed. Timeouts remain uncertain outcomes and never trigger automatic retries. Operational recovery belongs to the [runbook](../deployment/workflows/index.md#private-probe-and-upgrade-cli-failures).

Completed-upgrade continuation preserves the original pause/backup marker only through authenticated successful upgrade evidence and ancestor/equal protected-input checks. Explicit previous-source selection applies solely to the upgrade producer; current frontend, image, catalog, scan and approval requirements remain. Upload, rollout and resumption enforce the proof before provider effects. This is a source repair awaiting GitHub and live acceptance, not permission to replay migration or renew reviews.


The release service policy and its matching boundary include only three EC2 VPC validation reads: DescribeSecurityGroups, DescribeSubnets and DescribeVpcs, restricted by aws:RequestedRegion from the target profile. Resource "*" does not grant EC2 mutations; existing function/alias, PassRole and CloudFront write scoping is retained. Completed rollback is a valid baseline for a new reviewed operation, not evidence that the failed deployment succeeded.


UpdateAlias is granted on the exact unqualified application function ARN and configured alias ARN in both service policy and boundary. AWS checked the function ARN during the observed CloudFormation update. This is function-scoped authority, not an IAM guarantee limiting updates to one alias; reviewed template validation and protected workflow select the permitted alias. No wildcard function grant is added.

The routine release service policy and boundary grant `wafv2:GetWebACL` and `wafv2:ListTagsForResource` only on the regional firewall ARN observed from the owned hosting stack output. Account, region, stack-derived name and UUID format are validated. No WAF create/update/delete authority is added.


Deployment diagnostics use typed source-authored checks and static AWS error-code allowlists. Raw stderr, command arguments, HTTP bodies/headers and arbitrary exception messages are not promoted into diagnostic receipts. Unknown failure payloads remain suppressed. These changes retain source/target/approval and uncertain-write replay guards; they do not grant new AWS permissions.


The opt-in coordinator uses a separate protected OIDC role with private journal access and read-only template/worker-state permissions. GitHub Actions write permission dispatches existing protected workflows; it does not grant AWS IAM mutation. Target/profile/source, artifact digest, original run attempt, journal ETag and operation correlation are verified. Failed or uncertain mutations are held for original-operation recovery. Customer secrets are not accepted in release configuration. Existing approvals and per-child resource boundaries remain in force. Journal installation and four child-role grants were operator-verified; complete coordinated deployment and recovery rehearsal remain pending.

## Deployment journal and storage separation

The [deployment inventory](../deployment/infrastructure.md) tracks frontend, private media, operation-owned worker storage and the versioned journal separately. Journal storage retains claims/receipts and uses TLS-only access plus conditional writes; the coordinator and child operators have different object scopes in both role policy and permission boundaries. Operator setup verification is recorded, while fresh drift inspection and temporary-worker cleanup remain unverified. Media lifecycle only aborts incomplete multipart uploads after seven days; it does not expire completed business attachments or establish erasure of versioned copies. SES remains planned, not an active delivery control.

### Transactional email candidate

The runtime uses an exact SES identity with a FromAddress condition and a dedicated dispatch secret. Role and boundary permissions are identical in their respective existing owners. Scheduler requests contain no recipient/content and require a short-lived purpose-bound HMAC. Business writes and immutable mail content commit atomically; expired or uncertain provider attempts do not automatically resend. Plain-text reports omit private health/comments/media. This is local source, not live provider acceptance; see [setup](../deployment/email.md).


Recording trace collection/export has been retired at the user’s request. Video saves retain protected-media authorization, bounded decoding, byte/digest validation and original-intent recovery. Playback checks use synthetic media; local automated success is not physical-device acceptance. See [operator checks](../runbook.md#recording-save-and-playback-checks).

The provider setup secret is also a server-side TOTP verifier credential. Encrypt it with TokenVault using account and credential context. Database and vault-key access together could disclose the factor, so isolate and protect both. Never log or export setup payloads. Reuse one time-step counter across full login, daily unlock and Owner recovery.

The runtime requires pool-scoped global sign-out and software-token deletion for staff resets. Application authorization restricts targets to linked active Admins and Trainers. An uncertain provider write leaves access suspended. Provider acceptance and IAM deployment require separate review.


The protected schema-probe `diagnose` mode validates the caller and exact function, then issues one payload-free Lambda DryRun. It does not execute the worker, write the remote release journal or broaden IAM. Unknown denial text remains suppressed and unclassified; a successful permission check does not establish runtime or historical failure causation.


The minimatch security override is 11.0.10 for GHSA-cf2h-pxjq-68xw, GHSA-c859-jr93-m5j4 and GHSA-3924-r96c-gp9w, covering ESLint and config-array resolution. The dependency guard rejects earlier versions and mismatched lock resolutions. Retain the override until upstream consumers resolve a reviewed safe release without it; removing it solely to satisfy upstream ranges is not remediation. This addresses lint-host dependency exposure, not deployed application acceptance.


<a id="bounded-read-cache-authority-december-local-candidate"></a>

### Bounded read-cache authority

Private read reuse is in-memory and scoped to account/role/login generation. Responses are schema/scope validated before storage; generation, authority and cache-entry ownership reject obsolete completions. Synchronous display requires the last validated authority; starting a replacement request cannot reauthorize an invalidated value. Portal GETs require the session-binding token as well as the cookie, including approval pages. Ordinary navigation may reuse recently verified identity only within context freshness and before hard-session/daily-MFA deadlines; explicit checks and writes retain server verification. Actual resource denial evicts affected values and membership evidence, and locked/offline/hidden states park speculative reads. No service-worker caching of private API bodies, new cloud resources or extra authorization powers are introduced. Remaining source/CI/device acceptance is tracked in Progress.


### Read-cache and capacity interpretation

Private read caching is implemented and remains memory-only; page recreation removes the working set without necessarily ending the server session. Freshness windows do not replace server-side session/daily-MFA or mutation authorization. The local opt-in diagnostic record contains operational metadata only, as specified in [Data lifecycle](../data-lifecycle.md#local-return-diagnostics). Template concurrency 2 is not fresh live capacity evidence; release resumption preserves observed capacity. No provisioned concurrency, quota change, warm-ping schedule or broader waiver is installed by this reconciliation.
