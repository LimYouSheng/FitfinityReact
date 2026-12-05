import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import config from '../playwright.visual.config.js'
import { cases } from './verify-api-shards.mjs'

export function verifyVisualReport(report, inventory) {
  const actual = cases(report), expected = cases(inventory)
  assert.deepEqual([...actual.keys()].sort(), [...expected.keys()].sort(), 'Executed identities differ from discovery')
  for (const project of ['desktop', 'ipad', 'phone']) assert.equal([...actual.values()].filter(test => test.projectId === project).length, 115)

  assert.equal(report.stats.expected, 345, 'All 115 scenarios must execute at three viewport sizes')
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
  assert.equal(count, 345)
}

export function verifyVisualConfig(candidate) {
  assert.equal(candidate.updateSnapshots, 'none')
  assert.equal(candidate.expect.toHaveScreenshot.maxDiffPixels, 0)
  assert.equal(candidate.expect.toHaveScreenshot.threshold, 0.01)
  for (const option of ['maxDiffPixelRatio', 'mask', 'stylePath']) assert.equal(candidate.expect.toHaveScreenshot[option], undefined, option)
  assert.equal(candidate.retries, 0)
  assert.equal(candidate.forbidOnly, true)
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  assert.equal(process.argv.length, 2, 'Verification accepts no update or filtering arguments')
  verifyVisualConfig(config)
  mkdirSync('work/visual-results', { recursive: true })
  const report = resolve('work/visual-results/report.json')
  const discovery = spawnSync('npx', ['playwright', 'test', '--config=playwright.visual.config.js', '--list', '--reporter=json'], { encoding: 'utf8' })
  assert.equal(discovery.status, 0, 'Visual discovery failed')
  const inventory = JSON.parse(discovery.stdout)
  const result = spawnSync('npx', ['playwright', 'test', '--config=playwright.visual.config.js', '--reporter=list,json'], {
    stdio: 'inherit', env: { ...process.env, PLAYWRIGHT_JSON_OUTPUT_FILE: report },
  })
  writeFileSync('work/visual-results/renderer.json', JSON.stringify({ node: process.version, platform: process.platform, exitStatus: result.status }))
  assert.equal(result.status, 0, 'Screenshot execution failed')
  verifyVisualReport(JSON.parse(readFileSync(report, 'utf8')), inventory)
  console.log('Strict screenshot verification: 345 cases passed without skips, retries or baseline updates.')
}
