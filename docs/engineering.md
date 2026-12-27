# Engineering reference

*Documentation review · 28 December 2026, 00:30 SGT*

[AGENTS](../AGENTS.md) owns the short operating instructions. Use this directory to locate detailed guidance. Keep the conventional root filenames and lowercase documentation paths. Superseded root guides and the removed README stay retired.

| File | Unique purpose |
| --- | --- |
| [Owner](uat/owner.md), [Admin](uat/admin.md), [Trainer](uat/trainer.md) worksheets | Role-specific developer AWS acceptance worksheets with blank results/remarks; not executed test receipts |
| [Code owners](code-owners/index.md) | Hierarchical feature/module navigation, responsibility diagrams and the linked function-level technical-behavior/recovery map |
| [Notifications](code-owners/notifications.md) | Banners, Messages, email recipients, operation coverage and proposed push controls |
| [Development](development.md) | Local VS Code, Cloud Containers and ZIP workflows; setup, verification commands and PR/CI guidance |
| [Runbook](runbook.md) | Routine operational checks, monitoring, incidents and dependency maintenance |
| [Deployment](deployment/index.md) | CloudShell master setup, GitHub workflow explanations, deployment/recovery/configuration and infrastructure inventory |
| [Data lifecycle](data-lifecycle.md) | Source-based storage, expiry/deletion inventory and pending policy-to-implementation mapping; not disposal authorization |
| [Security infrastructure](security/security-infrastructure.md) | Security trust boundaries, control/evidence map and future layers; not a second rules or backlog owner |
| [False positives](security/false-positives.md) | Source-specific security finding assessments, adversarial evidence and reassessment limits; not blanket scanner exceptions |
| [Versions](versions.md) | Repository dependency/version inventory and manual patch lookup; not deployed acceptance |
| [CI diagnosis skill](../.agents/skills/fitfinity-ci-diagnosis/SKILL.md) | Exact-run diagnosis, bounded experiments, lifecycle/resource evidence and queue assessment |
| [Deployment readiness skill](../.agents/skills/fitfinity-deployment/SKILL.md) | Source/artifact/account/configuration readiness and go/hold recommendation |
| [Dependency review skill](../.agents/skills/fitfinity-dependencies/SKILL.md) | Dependency research, suitability, compatibility classification and merge/defer/reject assessment |
| [Code-writing skill](../.agents/skills/fitfinity-code-writing/SKILL.md) | Root-cause repair, authoritative values and whole-candidate implementation review |
| [Testing skill](../.agents/skills/fitfinity-testing/SKILL.md) | Every-PR test impact, meaningful regression evidence, fixtures/inventories and diagnosis |
| [Documentation skill](../.agents/skills/fitfinity-documentation/SKILL.md) | Every-PR documentation impact review, state reconciliation, validation and delivery receipts |
| [AGENTS](../AGENTS.md) | Engineering workflow, verification and action boundaries |
| [Campaign operating guide](../NORTH_STAR.md) | Reusable campaign contract, bounded Ralph loop, budgets, evidence and handover procedure |
| [Progress](../PROGRESS.md) | Latest task/acceptance checkpoint, exact handover, blockers, next actions and remaining-work backlog; completed execution history belongs in Journey |
| [Architecture decisions](architecture/adr.md) | Stack rationale, tradeoffs, scaling triggers and contingency options |
| [Architecture diagram](architecture/diagram.md) | Component topology and connections |
| [Database schema](architecture/database-schema.md) | Source-derived PostgreSQL tables, keys, relationships and database/application constraint ownership |
| [Business rules](business-rules.md) | Current BR requirements, product decisions and cross-cutting acceptance criteria |
| [UI and interaction guide](ui-ux/index.md) | Counts screens for each shared behaviour and links the matching Oracle states, callers and acceptance checks. |
| [Confirmation coverage](code-owners/confirmation-coverage.md) | Maps the 22 decision screens to their confirmations, interrupted actions and shared controls. |
| [Business rule inventory](business-rule-inventory.md) | Index of rules and prior observations with evidence limits and acceptance checks. Requirements stay in Business rules. |
| [API contracts](api-contract/index.md) | Service inventory, shared rules and schemas for [staff](api-contract/identity-and-staff.md), [clients](api-contract/clients-and-packages.md), [sessions](api-contract/sessions-and-media.md) and [reporting](api-contract/reporting-and-operations.md) |
| [Journey](journey.md) | Dated decisions, implementation, failures, repairs and acceptance history |

Use this structure as a guide for other projects, but re-establish their runtime, test commands, data boundaries, browser permissions and merge/deployment authority. Fitfinity's permissions and technology choices do not transfer automatically. Keep reusable engineering practice here and project business rules in Business Rules; do not create parallel rulebooks.

## Choose the reading path for the task

Start every task with this file, [North Star](../NORTH_STAR.md) and the current [Progress](../PROGRESS.md) checkpoint. Then use the relevant route below; current source and actual environment evidence override assumptions from historical receipts. Read the owning BR in full, not just its Code Owners topic label.

| Use case | Read next, in order | Work owner / required result |
| --- | --- | --- |
| Feature development or behavior change | [Business rules](business-rules.md#current-business-rules) → [API contracts](api-contract/index.md) → [Code Owners](code-owners/index.md) → relevant source → [Development commands](development.md#verification-commands) | Change the existing feature/domain owner; trace persistence, authority and recovery. Update applicable BR mapping and role UAT; retain meaningful acceptance evidence. |
| Bug investigation / incorrect data | Relevant BR → [Code Owners](code-owners/index.md#11-business-rule-to-owner-index) → [Runbook incidents](runbook.md#5-incident-response-and-recovery) → failing source/tests | Reproduce and distinguish app, fixture, environment and provider failure. Preserve original evidence and verify the focused repair before full gates. |
| Slow or unresponsive UI/API | [Runbook monitoring](runbook.md#4-monitoring-and-observability) → relevant code owner → [Progress H2/H5](../PROGRESS.md#m10-work-packages--planned) | Measure device/network/first-repeat/server behavior; record perceived delays. Do not invent budgets or claim planned Grafana is active. |
| Dependency/security maintenance | [Dependency review skill](../.agents/skills/fitfinity-dependencies/SKILL.md) → [Security](security/security-infrastructure.md) → [Versions](versions.md) → [Runbook policy](runbook.md#dependency-maintenance) → [Runbook update procedure](runbook.md#3-dependency-maintenance-and-dependabot) | Patch exact owning manifests/locks/images/Action pins, refresh inventory and verify complete CI; distinguish repository alerts from deployed remediation. |
| CI failure or PR/source merge | [CI diagnosis skill](../.agents/skills/fitfinity-ci-diagnosis/SKILL.md) → [Development gates](development.md#verification-commands) → affected workflow/test owner → this file's Verify and publish rules | Diagnose the exact run/head; preserve inventories and budgets. Merge only after all required exact-head gates and GitHub requirements. |
| AWS image publication / deployment / rollback | [Deployment readiness skill](../.agents/skills/fitfinity-deployment/SKILL.md) → [Deployment releases](deployment/workflows/index.md#6-deployments-and-rollback) → [Deployment configuration](deployment/workflows/index.md#10-configuration) → [Contracts deployment rules](business-rules.md#deployment-migration-and-acceptance) → relevant infrastructure owner | Bind actual account/resources/source/artifacts, compatibility and concrete action plan. Source-merge authority does not authorise AWS/provider mutations. |
| Database migration, backup or restore | [Database schema](architecture/database-schema.md) → [Data lifecycle](data-lifecycle.md) → [Contracts schema/recovery rules](business-rules.md#deployment-migration-and-acceptance) → [Deployment restore](deployment/workflows/index.md#7-data-protection-and-restore) → migration/infrastructure source | Preserve applied migrations, populated evidence and external-effect consistency. Separate local preparation from authorised environment execution. |
| Login, email or lost-authenticator incident | [Contracts identity rules](business-rules.md#authority-and-privacy) → [Runbook account recovery](runbook.md#52-operator-assisted-lost-authenticator-recovery) → auth/email owner | Protect exact identity and original uncertain outcome; real recovery needs separate operator authority, never new app-admin powers. |
| User acceptance / physical device checks | Relevant [Owner](uat/owner.md), [Admin](uat/admin.md) or [Trainer](uat/trainer.md) worksheet → relevant BR for ambiguity | Use designated developer AWS records for live UAT; keep blank masters and completed evidence separate. Record failures, blocked cases and lag; no acceptance from drafting. |
| Architecture or documentation changes | [Architecture decisions](architecture/adr.md) → [diagrams](architecture/diagram.md) → ownership table above | Edit the unique owner, maintain lowercase links, stable BR IDs and full history; validate diagrams and references. Do not duplicate procedures or acceptance ledgers. |

Record **current task / exact stopping point / handover / next action** in Progress, **dated evidence / decisions** in Journey, **business requirements** in Business Rules, **code navigation** in Code Owners, **routine operating steps** in Runbook and **deployment/setup steps** in docs/deployment/, **versions** in the inventory and **tester-facing actions** in the role worksheets. Development owns setup, development workflows and command reference; Deployment owns AWS configuration; Runbook owns routine operations. Link to the owning document instead of copying its instructions.
