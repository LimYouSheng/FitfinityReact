---
name: fitfinity-dependencies
description: Research and assess Fitfinity dependency changes, security updates and automated PRs before editing or merging.
---

# Dependencies

Read the [detailed assessment](reference.md) and [maintenance guide](../../../docs/runbook.md#3-dependency-maintenance-and-dependabot). Identify the direct or transitive owner, current and proposed versions, affected runtime, advisory, exposure and reason to change. Compare the smallest supported fix with alternatives.

Check authoritative release notes, advisories, maintenance status, provenance, licenses, breaking changes, peer requirements and integrity. Verify the dependency path and actual deployed exposure separately. Record source links and unknowns. Avoid unrelated upgrades and unnecessary dependencies.

## Required support-range comparison in every dependency PR

Document before and after upstream minimums and supported ranges, configured repository targets and exact tested versions separately. Include applicable Node, Python, operating systems, browser engines, database, service images and build tooling. Identify support lost, affected users, migration, rollback and residual risk. Do not infer upstream support from a successful build.

Map manifests, lockfiles, transitive changes, containers, Actions, tests and release artifacts. Use pinned tools, preserve hashes and TLS, and validate clean installation. After npm ci run npm run versions:refresh when inputs change, review the inventory diff and run npm run verify:dependencies. Follow [testing](../fitfinity-testing/SKILL.md) and [documentation](../fitfinity-documentation/SKILL.md).

Recommend merge, defer or reject with evidence, open issues and required follow-up. Keep scanner dismissal, exception approval and provider operations separately authorized.
