---
name: fitfinity-ci-diagnosis
description: Investigate failed, queued or inefficient GitHub Actions runs and decide whether a targeted retry is justified.
---

# CI diagnosis

Identify repository, event, SHA, workflow, run ID, attempt, job and runner. Check the current branch head and active work before acting. Use the [run summary](../../../docs/development.md#engineering-preflight) for triage. Inspect logs and artifacts for every independent failure. Retain original evidence with secrets removed.

| Observation | Action |
| --- | --- |
| Queued or waiting | Check concurrency, runner demand and protected reviews. Avoid duplicate dispatch. |
| Product, fixture, inventory or policy failure | Reproduce, inspect dependent guards, consolidate fixes and verify locally before a new head. |
| Timeout | Check the last completed assertion, teardown, report upload, resource pressure and shard distribution. Preserve complete journeys when rebalancing. |
| External transient with evidence | After checking authority and impact, allow one targeted retry of affected jobs and required dependents. |
| Repeated symptom or unclear cause | Stop automatic retries. Compare attempts and isolate the cause. A later pass alone leaves the cause unknown. |
| Possible provider write | Follow [deployment](../fitfinity-deployment/SKILL.md) and reconcile before acting. |

Separate cancellations, intentional skips and downstream aggregate failures from original defects. Choose a full rerun only when justified by coverage or explicit direction. Preserve required inventories, deadlines and isolation.

Report what failed, what was verified, the narrowest next action, retry reason, current result and unresolved risks. Use the [diagnostic reference](reference.md) for resource, lifecycle, queue and experiment procedures.
