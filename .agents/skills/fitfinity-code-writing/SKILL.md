---
name: fitfinity-code-writing
description: Implement and review Fitfinity changes from the actual user entry point through storage and recovery.
---

# Code writing

1. Recover the approved behaviour and identify the current owner. Separate later user changes from your own assumptions. Capture the failure with the affected role, route, device, data and timing.
2. Trace normal navigation, rendered controls, configured adapters, service, API, database, providers and returned state. Test lazy wrappers and feature flags. A direct URL or service call can bypass the defect.
3. Repair the common cause and remove superseded paths when callers and persisted compatibility permit. Derive values from the authoritative source. Keep server-side identity, permission, ownership and business checks at commit. Protect transactions, version checks, durable intent and recovery. Preserve identifiers after an uncertain response.
4. Check first load, warm navigation, revisits, late responses, interrupted writes, account switches and permission loss as relevant. Keep newer drafts intact. Verify cache updates after confirmed writes. Reject prior-identity data.
5. Use concise PEP 257 docstrings and JSDoc for non-obvious contracts. Preserve rationale, licenses, directives and migration integrity. Avoid unrelated cleanup.
6. Follow [testing](../fitfinity-testing/SKILL.md) to prove regression detection. Review the whole PR, including dependent fixtures, generated inputs and retained legacy data. Describe the observable result, evidence and remaining risk.

Use the [implementation reference](reference.md) for authoritative values, compatibility, boundary checks and review criteria.
