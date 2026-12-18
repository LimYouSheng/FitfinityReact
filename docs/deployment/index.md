# Deployment

*Documentation review · 18 December 2026, 22:07 SGT*

This folder owns AWS installation, deployment configuration, workflow procedures, recovery and infrastructure evidence. The [operations Runbook](../runbook.md) owns routine checks, monitoring, incidents and dependency maintenance. [Journey](../journey.md) preserves the complete dated history.

| Area | Purpose |
| --- | --- |
| [CloudShell master setup](master-script/index.md) | First-account setup, adoption, saved review-preparation script and reconciliation of successful operator scripts. |
| [Manual deployment steps](workflows/manual.md) | GitHub forms, source of every input, protected reviews, scan results and recovery choices. |
| [IAM boundary and interrupted rollout](workflows/manual.md#check-the-api-permissions-boundary) | Inspect permissions, install the reviewed policy, update GitHub and recover before the first upload. |
| [GitHub workflows](workflows/index.md) | CI/source selection, image and schema stages, manual/coordinated release, receipts, recovery and rollback. |
| [Transactional email](email.md) | SES sender, runtime grants, Cognito sender, dispatcher and acceptance sequence. |
| [Infrastructure inventory](infrastructure.md) | Resource purposes, observed setup evidence, remaining live checks, DNS and retention policy. |

Source generation is not installation. A historic successful receipt is not a fresh inspection or permission to execute against a different account. Keep account-specific inputs and secrets private. User approval/merge and AWS execution boundaries remain unchanged.

## Keep manual steps reproducible

Every manual step belongs in this folder. For each new or changed step, document who performs it, required access, exact console path or command, every input and its source, format, default, when to leave it empty and how to check it. Include the approval scope, write effects, success evidence, stop conditions, safe recovery and next action. Link the procedure from the [manual guide](workflows/manual.md) and label examples so nobody reuses old values. Keep secrets out of examples. Recheck the guide against the workflow form and the actual receipt whenever either changes.

After each setup or deployment change, update the affected resource row with its owner, purpose, source revision and observed outcome. Record successful CloudShell procedures and remaining integration gaps in the [master setup guide](master-script/index.md#reconciliation-and-remaining-work); update workflow explanations when sequencing, permissions or recovery contracts change. Keep dated execution evidence in Journey and the next action in Progress. Failed or uncertain operations remain unresolved until a readback or receipt establishes their outcome. This is a required documentation step, not a claim that an automatic AWS inventory sync is installed.
