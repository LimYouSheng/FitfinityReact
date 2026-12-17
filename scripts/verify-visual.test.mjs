import assert from 'node:assert/strict'
import { test } from 'node:test'
import config from '../playwright.visual.config.js'
import { sourcePages, themeScreens } from '../tests/visual/oracle/inventory.js'
import { verifyOracleFiles, verifyVisualConfig, verifyVisualReport } from './verify-visual.mjs'

function complete(perDevice = 138) {
  return { stats: { expected: perDevice * 3, unexpected: 0, flaky: 0, skipped: 0 }, errors: [], suites: [{ title: 'visual', specs: Array.from({ length: perDevice * 3 }, (_, index) => ({ id: String(index), file: 'visual.spec.js', line: index + 1, column: 1, title: 'case ' + index, tests: [{ projectId: ['desktop', 'ipad', 'phone'][Math.floor(index / perDevice)], status: 'expected', expectedStatus: 'passed', results: [{ status: 'passed', retry: 0, errors: [] }] }] })) }] }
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

test('Oracle requires all 258 screen pages on every device and rejects substitutions in both themes', async () => {
  const { oracleTitles, screens } = await import('./verify-visual.mjs')
  for (const theme of ['dark', 'light']) {
    const titles = oracleTitles(theme)
    const receipt = complete(144)
    assert.equal(titles.length, 144)
    receipt.suites[0].specs.forEach((spec, index) => { spec.title = titles[index % titles.length] })
    receipt.stats.expected = titles.length * 3
    verifyVisualReport(receipt, structuredClone(receipt), theme)
    receipt.suites[0].specs[0].title = titles[1]
    assert.throws(() => verifyVisualReport(receipt, structuredClone(receipt), theme))
    assert.throws(() => oracleTitles(theme, [screens[1], ...screens.slice(1)]))
    assert.throws(() => oracleTitles(theme, screens.slice(1)))
  }
  assert.throws(() => oracleTitles('unreviewed'))
})

test('both themes cover the same workflows without overwriting either reference', () => {
  const dark = themeScreens('dark')
  const light = themeScreens('light')
  assert.deepEqual(dark.map(row => row.state), light.map(row => row.state))
  assert.equal(new Set([...dark, ...light].map(row => row.filename)).size, 288)
  assert.equal(dark.filter(row => row.sourceTheme === 'light').length, 4)
  assert.equal(light.filter(row => row.sourceTheme === 'dark').length, 26)
  assert.equal(light.find(row => row.state === 27).filename, '27-HLT-002-light.png')
  assert.equal(dark.find(row => row.state === 186).filename, '186-L-068-dark.png')
  assert.throws(() => themeScreens('dark', [dark[0], dark[0]]), /Duplicate Oracle state/)
})

test('conflicting pages, workflow assignments and obsolete references fail before comparison', () => {
  const refs = { state: 9, title: 'New login email', dark: { page: 9, code: 'ACT-003' } }
  assert.throws(() => sourcePages([refs, refs]), /repeated workflow/)
  assert.throws(() => sourcePages([{ ...refs, light: { page: 100, code: 'L-001', state: 3 } }]), /conflicting/)
  const [first, second] = themeScreens('dark')
  assert.throws(() => themeScreens('dark', [first, { ...second, code: first.code }]), /Conflicting Oracle code/)
  assert.throws(() => themeScreens('dark', [first, { ...second, page: first.page }]), /Conflicting Oracle page/)
  const paths = ['dark', 'light'].flatMap(theme => themeScreens(theme).map(row => row.filename))
  verifyOracleFiles(paths)
  assert.throws(() => verifyOracleFiles(paths.slice(1)))
  assert.throws(() => verifyOracleFiles([...paths, 'obsolete.png']))
  assert.throws(() => verifyOracleFiles([paths[1], ...paths.slice(1)]))
})
