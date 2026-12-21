import assert from 'node:assert/strict'
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import config from '../playwright.visual.config.js'
import { cases } from './verify-api-shards.mjs'
import { screens, themeScreens } from '../tests/visual/oracle/inventory.js'

export { screens }
const devices = ['desktop', 'ipad', 'phone']

export function oracleTitles(theme, catalog = screens) {
  assert.ok(['dark', 'light'].includes(theme))
  const pages = catalog.map(screen => screen.page).sort((a, b) => a - b)
  assert.deepEqual(pages, Array.from({ length: 321 }, (_, i) => i + 2).filter(page => page !== 118))
  const selected = themeScreens(theme, catalog)
  assert.equal(selected.length, 175)
  assert.deepEqual(selected.map(row => row.state), [...new Set(screens.map(row => row.state))].sort((a, b) => a - b))
  assert.equal(new Set(selected.map(row => row.filename)).size, 175)
  return selected.map(({ page, code, title }) => `${theme} ${page} ${code} ${title}`)
}

export function verifyOracleFiles(files) {
  const expected = ['dark', 'light'].flatMap(theme => themeScreens(theme).map(row => row.filename))
  assert.equal(new Set(expected).size, 350, 'Overlapping Oracle reference paths')
  assert.deepEqual([...files].sort(), expected.sort(), 'Missing or obsolete Oracle references')
}

export function verifyVisualReport(report, inventory, suite = 'regression') {
  const titles = suite === 'regression' ? null : oracleTitles(suite)
  const perDevice = titles?.length ?? 138
  const total = perDevice * devices.length
  const actual = cases(report), expected = cases(inventory)
  assert.deepEqual([...actual.keys()].sort(), [...expected.keys()].sort(), 'Executed identities differ from discovery')
  for (const project of devices) {
    const keys = [...actual.keys()].map(key => JSON.parse(key)).filter(row => row[0] === project)
    assert.equal(keys.length, perDevice)
    if (titles) assert.deepEqual(keys.map(row => row[5]).sort(), [...titles].sort())
  }

  assert.equal(report.stats.expected, total, 'All scenarios must execute at three viewport sizes')
  for (const key of ['unexpected', 'flaky', 'skipped']) assert.equal(report.stats[key], 0, key)
  assert.deepEqual(report.errors, [])
  let count = 0
  const visit = suite => {
    for (const spec of suite.specs ?? []) for (const test of spec.tests) {
      assert.equal(test.status, 'expected')
      assert.equal(test.expectedStatus, 'passed')
      assert.equal(test.results.length, 1)
      assert.equal(test.results[0].status, 'passed')
      assert.equal(test.results[0].retry, 0)
      assert.deepEqual(test.results[0].errors, [])
      count++
    }
    for (const child of suite.suites ?? []) visit(child)
  }
  for (const suite of report.suites) visit(suite)
  assert.equal(count, total)
}

export function verifyVisualConfig(candidate) {
  assert.equal(candidate.updateSnapshots, 'none')
  assert.equal(candidate.expect.toHaveScreenshot.maxDiffPixels, 0)
  assert.equal(candidate.expect.toHaveScreenshot.threshold, 0.01)
  for (const option of ['maxDiffPixelRatio', 'mask', 'stylePath']) assert.equal(candidate.expect.toHaveScreenshot[option], undefined, option)
  assert.equal(candidate.retries, 0)
  assert.equal(candidate.forbidOnly, true)
}

async function compare(suite) {
  const regression = suite === 'regression'
  if (!regression) {
    for (const device of devices) verifyOracleFiles(readdirSync(resolve('tests/visual/snapshots', device, 'oracle')))
  }
  const folder = regression ? 'work/visual-results' : 'work/oracle-results/' + suite
  const env = { ...process.env, FITFINITY_ORACLE_THEME: suite }
  process.env.FITFINITY_ORACLE_THEME = suite
  verifyVisualConfig(regression ? config : (await import('../playwright.oracle.config.js?' + suite)).default)
  mkdirSync(folder, { recursive: true })
  const report = resolve(folder, 'report.json')
  const args = ['playwright', 'test', '--config=playwright.' + (regression ? 'visual' : 'oracle') + '.config.js']
  const discovery = spawnSync('npx', [...args, '--list', '--reporter=json'], { env, encoding: 'utf8' })
  assert.equal(discovery.status, 0, discovery.stderr)
  const inventory = JSON.parse(discovery.stdout)
  const result = spawnSync('npx', [...args, '--reporter=list,json'], {
    stdio: 'inherit', env: { ...env, PLAYWRIGHT_JSON_OUTPUT_FILE: report },
  })
  writeFileSync(resolve(folder, 'renderer.json'), JSON.stringify({ suite, node: process.version, platform: process.platform, exitStatus: result.status }))
  assert.equal(result.status, 0, 'Screenshot execution failed')
  const receipt = JSON.parse(readFileSync(report, 'utf8'))
  verifyVisualReport(receipt, inventory, suite)
  console.log(`Strict ${suite} verification: ${receipt.stats.expected} cases passed without skips, retries or baseline updates.`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const suites = ['regression', 'dark', 'light']
  const args = process.argv.slice(2)
  assert.ok(!args.length || (args.length === 1 && suites.includes(args[0])), 'Only complete visual suites are accepted')
  for (const suite of args.length ? args : suites) {
    try { await compare(suite) }
    catch (error) { console.error(error); process.exitCode = 1 }
  }
}
