---
name: fitfinity-testing
description: Assess every Fitfinity PR and implementation change for regression detection, real execution and dependent guards.
---

# Testing

Map the complete diff against its base to affected behaviours, negative cases and owners. For each, record add, update, retain with evidence or retire with justification. Preserve inherited failures and stacked dependencies separately. Use the [impact matrix](reference.md) for the affected layers.

## Prove the test can detect the defect

Reproduce the old failure or use a narrow isolated mutation. Require failure at the intended assertion and success after correction. Explain when that demonstration is impractical. Derive expectations independently of production code. Verify the effect, scope and absence of unintended effects.

- Start from normal navigation for each affected role. Check configured services, controls, permissions and persistence. Keep complete stateful journeys together.
- For UI work, compare approved screenshots alongside geometry, hit targets and interactions on desktop, tablet and phone. Inspect before changing baselines. Exercise loading, populated, error and disabled states.
- For cache work, observe the first rendered frame and count requests on cold, warm, repeat and paginated visits. Hold responses to expose stale updates. Check writes, invalidation and identity changes.
- For integrated operations use real APIs and isolated Docker PostgreSQL. For writes verify save, reload or fresh sign-in, unrelated and forbidden records, stale requests, interrupted responses and exactly one durable effect.
- For releases exercise normal, already-current, interrupted and recovery paths. Verify wrong-source rejection, lost responses and cleanup after successful activation.

## Required dependent guard review

Check discovery, fixture identities, counts, shard membership, generated inventories, release verifiers and adverse fixtures together. Use the [guard checklist](reference.md#required-dependent-guard-review). Confirm the browser bundle matches current inputs. Rebuild when stale.

Run focused checks, then [preflight](../../../docs/development.md#engineering-preflight) on the whole branch. Review loading and loaded screens and open dialogs for shared UI changes. Run all applicable gates. Use [CI diagnosis](../fitfinity-ci-diagnosis/SKILL.md) for failures. Never count discovery as execution. Read terminal summaries before reporting a pass.

In the PR give the changed behaviour, test paths, pre-fix evidence, final SHA, commands, environment, counts, skips, failures and remaining limitations. Separate simulator, isolated API, macOS WebKit, installed device and live provider results.
