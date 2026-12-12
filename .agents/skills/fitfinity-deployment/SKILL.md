---
name: fitfinity-deployment
description: Assess Fitfinity release readiness, verify an authorized rollout and recover interrupted stages safely.
---

# Deployment

Use the [workflow owner](../../../docs/deployment/workflows/index.md) and [readiness checklist](reference.md). Start with a read-only assessment. Record exact authorization for the intended operation, environment, account, region, source, artifact and expiry. Reuse valid consent. Identify any separate protected GitHub review by run and link.

1. Check merged SHA, fresh main, CodeQL and actual eligibility decision. Examine the job and evidence behind each status. Confirm the current workflow, expected jobs, selected target and existing operations.
2. Bind the application and operator sources, producer run, image digest, manifest, scan findings and any active exception. Check compatibility before choosing retained-image reuse or a new build. Keep holds distinct from build failures. An exception covers only its reviewed scope.
3. Compare intended, stored and effective configuration, permissions, flags and active alias. Verify prerequisites and ownership without printing secrets. Keep provider delivery and physical acceptance separate.
4. Before dispatch, check active coordinators, retained journal, operation IDs, backup, workers and rollout state. Choose one authorized path. Never replace a resource or repeat an uncertain write to obtain a green workflow.
5. If interrupted, reconcile the actual result first. Distinguish a completed upgrade from a verified current schema with legitimate skips. Preserve original receipts. Resume only unfinished work via the supported recovery path. Recheck installation and bounded public health after a timeout.
6. Verify frontend, live and ready responses, restored capacity, cleanup and final evidence. Report source, image, target, operation and outcome, outstanding exposure, blockers and next action. A green eligibility job alone cannot establish deployment.

Consult the [detailed reference](reference.md) for migration, rollback, storage, configuration and operator evidence requirements. Never infer AWS or provider authority from source approval.
