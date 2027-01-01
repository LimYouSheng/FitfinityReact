# System, test environment and verification diagrams

*Documentation review · 1 January 2027, 11:50 SGT*

[Deployment resource inventory](../deployment/infrastructure.md) distinguishes operator-verified bucket setup from pending live drift/resource counts.

[Database schema](database-schema.md) maps PostgreSQL tables, keys and domain relationships.

[Architecture decisions](adr.md) · [Current rules](../business-rules.md#current-business-rules) · [Implementation status and backlog](../../PROGRESS.md)

Solid connections describe existing source responsibilities or the selected hosting topology; they do not certify deployment. Dashed connections and **Planned** labels identify future work. Planned hardening belongs to [M10](../../PROGRESS.md#m10-work-packages--planned); launch-critical checks remain required before launch. No diagram authorizes provisioning, paid ingestion or production testing.

## Application, delivery and planned operations

```mermaid
flowchart TB
  Staff["Staff browser: React portal"]
  Demo["Downloadable demo build and browser storage"]
  subgraph AWS["AWS infrastructure"]
    Assets["CloudFront: static frontend"]
    Gateway["API Gateway"]
    App["Lambda Web Adapter and FastAPI"]
    Identity["Cognito: staff identity"]
    DB[("Private PostgreSQL / RDS")]
    Media[("Private media S3: installed; feature acceptance separate")]
    Frontend[("Frontend S3: immutable release files")]
    Journal[("Versioned private S3: deployment journal")]
  end
  subgraph Delivery["Source delivery"]
    Repo["GitHub: reviewed source and lockfiles"]
    Target["GitHub variables: validated account, region, repository and environment"]
    Templates["Portable templates: private foundation, identity, storage and hosting; offline tested"]
    CodeQL["CodeQL: JS/TS + Python parallel scans; exact-head gates"]
    Repo --> CodeQL
    CI["Frontend, backend and API-browser CI"]
    Merge["Exact tested head and protected source merge"]
    Image["Manual image run: entered main SHA, full CI, AWS approval and scan"]
    Release["Separate reviewed artifact, migration and rollout acceptance"]
    Supply["Dependabot source: npm, Actions, Dockerfile; planned: remaining coverage, SBOM and provenance"]
    Security["Planned: secret scanning and rate-limit hardening"]
  end
  subgraph Operations["M10: planned observability and operations"]
    OTel["OpenTelemetry: correlated traces, metrics and structured logs"]
    Privacy["Redaction, sampling, retention and cost controls"]
    Grafana["Grafana: dashboards, SLOs and actionable alerts"]
    Ops["Health and synthetic monitoring; incidents, rollback and restore drills"]
    Capacity["Capacity, resource use and cost monitoring"]
  end
  Frontend --> Assets
  Release -->|"Bound intents and receipts"| Journal
  Assets --> Staff
  Demo -->|"Explicit demo mode"| Staff
  Staff -->|"Explicit API mode"| Gateway
  Gateway --> App
  App --> Identity
  App -->|"Transactions and receipts"| DB
  Staff -->|"Private signed upload/read"| Media
  App -->|"Verify bytes and durable cleanup"| Media
  Repo --> CI --> Merge
  CI -->|"Full runs retain builds"| Demo
  Merge -->|"Fresh verification"| MainCI["Staff CI on main"]
  Target -->|"Target-bound OIDC and receipt hashes"| Image
  Target --> Templates
  Templates -.->|"Provisioning and adoption acceptance pending"| Release
  MainCI -->|"Separate manual initiation"| Image --> Release
  Release -.->|"Separately authorized deployment"| AWS
  Supply -.->|"Reviewed update PRs"| Repo
  Security -.-> CI
  App -.-> OTel
  DB -.->|"Sanitized database diagnostics"| OTel
  OTel -.-> Privacy -.-> Grafana
  Grafana -.-> Ops
  Grafana -.-> Capacity
```

API errors never switch to demo. Dependency updates pass the same final-head gates; Dependabot does not authorize automatic merging. Telemetry export must avoid sensitive data and isolate exporter failures from application behavior. New instrumentation, dashboards and operations automation remain planned; existing infrastructure alone does not establish operational acceptance.

The prepared private schema observer is a separate temporary Lambda entry point using the selected private RDS boundary; it is not connected to API Gateway or the staff app. Its offline HOLD template and tests do not establish deployment. Current network/image/secret bindings and separately authorized creation, invocation and cleanup remain prerequisites; see [Runbook6.2](../deployment/workflows/index.md#62-deployment-preparation-and-acceptance).

The separate private upgrade worker follows the same private RDS boundary, with its own operator/runtime roles and a protected Actions workflow. It requires current image/catalog/backup evidence and disabled staff invocation, and retains uncertain outcomes before cleanup. Developer operator receipts include installed probe/upgrade workers; the later manual release reached schema0053 and successful resume46109484195. Final receipt inspection and worker cleanup remain unverified. See the [infrastructure inventory](../deployment/infrastructure.md) for evidence scope; these outcomes do not establish fresh-account or complete coordinator acceptance.

## Isolated real-API testing and planned measurement

```mermaid
flowchart LR
  Tests["Existing: Playwright with real frontend"]
  subgraph Docker["Disposable Docker test environment"]
    API["Real FastAPI application"]
    Tokens["Local signed-token provider"]
    PG[("Isolated PostgreSQL worker databases")]
    Objects[("Media tests: real Docker S3-compatible storage and private worker buckets")]
    Seed["Alembic migrations and synthetic records"]
  end
  Owner["Verifier: target checks and owned-resource cleanup"]
  Restart["HTTP worker crash/restart and durable receipt checks"]
  Load["Planned: bounded latency, load and fault campaigns"]
  Telemetry["Planned: local telemetry validation and redaction checks"]
  Tests -->|"UI writes, reloads and original-command recovery"| API
  Tokens -->|"Substitutes Cognito only"| API
  API -->|"Real SQL and transactions"| PG
  Tests -->|"Conditional upload and verified playback"| Objects
  API -->|"Verify bytes; recover deletion work"| Objects
  Seed --> PG
  Restart --> API
  Restart -->|"Same owned database"| PG
  Owner --> Docker
  Load -.->|"Dedicated synthetic test cohorts"| API
  API -.-> Telemetry
```

No production PostgreSQL or real provider target participates. Future load/fault campaigns use controlled isolated environments and do not compete with acceptance suites on the same resources. Local startup measurements cannot establish Lambda cold-start performance; that requires separately authorized environment-specific evidence. Grafana ingestion is not required for local telemetry tests.

## Full verification suite

```mermaid
flowchart TB
  Change["Source change and test-impact review"]
  subgraph Existing["Existing automated suites"]
    Static["Lint, source health and verifier regressions"]
    Audit["npm audit including development: block high/critical; retain report"]
    Unit["Frontend units: components, services and business rules"]
    Simulator["Simulator browser: three concurrent macOS profiles; one worker each"]
    Database["Backend and PostgreSQL: three isolated domain groups"]
    Browser["Real-API browser: four isolated shards, identity, persistence and recovery"]
    Master["Stateful walkthrough: nine checkpoints on desktop, phone and tablet"]
    ObjectTests["Media tests: signed IO, exact bytes, CORS and interrupted cleanup on real local storage"]
    Recovery["HTTP crash/restart; operator MFA recovery drill with synthetic provider"]
    Infra["Offline infrastructure: templates, guards and artifact contracts"]
    Forms["Assessment paper-form parity"]
    Build["Build and PWA verification"]
  end
  subgraph Future["M10: planned suites and maintenance gates"]
    Mutation["Mutation: critical JS and Python rules; surviving-mutant review"]
    Performance["Performance: p50/p95/p99, throughput, errors, resources and browser vitals"]
    Resilience["Expanded resilience: rate limits, dependency faults and broader recovery campaigns"]
    SupplyTests["Remaining Python/container audit coverage, SBOM and provenance assessment"]
    SecurityTests["Secret scanning and additional static security controls"]
    Observability["OpenTelemetry and Grafana: redaction, correlation, sampling, export failure and cost controls"]
    Drills["Operations drills: synthetic monitoring, incident alerts, rollback, backup and migration recovery"]
  end
  Gates["Required final-head frontend, backend and API-browser CI"]
  Evidence["Evidence review: scope, source, environment, results and limits"]
  Live["Separate acceptance: real Cognito, deployed restart, devices and live environment"]
  CodeQLTests["CodeQL: JS/TS + Python scans; exact-head gates"]
  Change --> CodeQLTests --> Evidence
  Change --> Visual["Visual checks: dark, light and regression in parallel when in scope"] --> Evidence
  Change --> Existing
  Build -->|"Same source artifact"| Simulator
  Existing -->|"All groups; exact case coverage"| Gates --> Evidence
  Change -.-> Future
  Future -.->|"Baseline and justified gates before adoption"| Evidence
  Evidence -.->|"Applicable authorization and prerequisites"| Live
```

Existing suites already cover selected permission, conflict and response-loss cases; the planned resilience suite expands those boundaries rather than implying they are absent. Functional test timing is not a latency benchmark. Mutation scores, performance budgets, SLOs and new security gates require measured baselines and review. **Planned suites are not current CI checks or completed acceptance.** Physical-device/provider evidence is not replaced by simulated browsers or local signed tokens.

Independent verification jobs start together; only shared-build consumers and final evidence aggregates wait. Offline infrastructure and backend source checks run separately from database groups. Resource snapshots support future measured recycling decisions; no two-case restart policy is enabled. See [Development](../development.md#verification-commands) for group boundaries and budgets.

## Transactional email

```mermaid
flowchart LR
  Staff["Staff business action"] --> API["FastAPI transaction"]
  API --> DB["PostgreSQL business data + mail intent"]
  Schedule["EventBridge schedule when enabled"] --> Worker["Signed dispatcher Lambda"]
  Worker --> API
  API --> SES["SES · configured sender"]
  SES --> Recipient["Individual recipient"]
  Cognito["Cognito invitation"] --> SES
```

Intent commit, SES acceptance and inbox delivery are distinct states. Provider uncertainty holds the original attempt. [Email configuration](../deployment/email.md) owns activation and recovery.
