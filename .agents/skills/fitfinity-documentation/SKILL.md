---
name: fitfinity-documentation
description: Reconcile Fitfinity source, documentation and delivery evidence for every PR and handover.
---

# Documentation

1. Compare the complete candidate with its actual base and current acceptance evidence. Review every owner in the [directory](../../../docs/engineering.md) using the [impact checklist](reference.md). Edit affected owners only.
2. Preserve one owner per decision. Maintain stable business rule identifiers, rule-to-code links, the operation matrix, technical behaviour, diagrams, development instructions, operations, security and blank role worksheets as applicable. Preserve historical evidence and superseded decisions with clear dates.
3. Refresh [Versions](../../../docs/versions.md) after changes to tracked dependencies, images, workflows or tool pins. Use the [dependency skill](../fitfinity-dependencies/SKILL.md) when applicable. Verify generation, local links, anchors, diagrams and whitespace. Check preservation before retiring guidance.
4. Replace the active [Progress](../../../PROGRESS.md) checkpoint with the current task, source, scope, evidence, unresolved work and ordered next action. Preserve the backlog. Put dated decisions, failures, fixes and receipts in [Journey](../../../docs/journey.md).
5. Keep the PR description current. Record owners changed, unaffected areas, validation, limitations and delivery state. Report subsequent CI, merge and deployment evidence directly. Reconcile those outcomes on the next substantive change or explicit documentation request to avoid a commit loop.

Use [testing](../fitfinity-testing/SKILL.md) even for documentation-only changes. Keep unexecuted worksheets, plans and pending approvals distinct from verified outcomes.
