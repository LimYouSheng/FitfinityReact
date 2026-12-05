import assert from 'node:assert/strict'
import { test } from 'node:test'
import config from '../playwright.visual.config.js'
import { verifyVisualConfig, verifyVisualReport } from './verify-visual.mjs'

function complete() {
  return { stats: { expected: 414, unexpected: 0, flaky: 0, skipped: 0 }, errors: [], suites: [{ title: 'visual', specs: Array.from({ length: 414 }, (_, index) => ({ id: String(index), file: 'visual.spec.js', line: index + 1, column: 1, title: 'case ' + index, tests: [{ projectId: ['desktop', 'ipad', 'phone'][Math.floor(index / 138)], status: 'expected', expectedStatus: 'passed', results: [{ status: 'passed', retry: 0, errors: [] }] }] })) }] }
}
test('visual receipt requires complete successful execution without skipped, failed or retried comparisons', () => {
  verifyVisualReport(complete(), complete())
  for (const mutate of [
    r => { r.suites[0].specs[0].id = 'foreign' },
    r => { r.suites[0].specs[0].tests[0].projectId = 'foreign' },
    r => { r.suites[0].specs[1] = structuredClone(r.suites[0].specs[0]) },
    r => { r.stats.skipped = 1 }, r => { r.stats.flaky = 1 }, r => { r.stats.expected = 242 },
    r => { r.errors.push({ message: 'setup failed' }) }, r => { r.suites[0].specs.pop() },
    r => { r.suites[0].specs[0].tests[0].expectedStatus = 'failed' },
    r => { r.suites[0].specs[0].tests[0].results[0].retry = 1 },
    r => { r.suites[0].specs[0].tests[0].results[0].status = 'failed' },
    r => { r.suites[0].specs[0].tests[0].results[0].errors.push({ message: 'pixel mismatch' }) },
  ]) { const receipt = complete(); mutate(receipt); assert.throws(() => verifyVisualReport(receipt, complete())) }
})

test('visual configuration preserves the approved colour bound and rejects bypasses', () => {
  verifyVisualConfig(config)
  for (const mutate of [
    c => { c.updateSnapshots = 'all' },
    c => { c.retries = 1 },
    c => { c.forbidOnly = false },
    c => { c.expect.toHaveScreenshot.threshold = 0.02 },
    c => { c.expect.toHaveScreenshot.maxDiffPixels = 1 },
    c => { c.expect.toHaveScreenshot.maxDiffPixelRatio = 0.01 },
    c => { c.expect.toHaveScreenshot.mask = [] },
    c => { c.expect.toHaveScreenshot.stylePath = 'hidden.css' },
  ]) {
    const candidate = { ...config, expect: { toHaveScreenshot: { ...config.expect.toHaveScreenshot } } }
    mutate(candidate)
    assert.throws(() => verifyVisualConfig(candidate))
  }
})
