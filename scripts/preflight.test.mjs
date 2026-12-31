import assert from 'node:assert/strict'
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'
import { apiInputs, checkApiBuild, recordApiBuild } from './api-build-receipt.mjs'
import { checkCurrentJobs, checkReleaseJobs, checkUnitInventory, visualRequired } from './preflight.mjs'
import { summarizeRun } from './run-report.mjs'

// Run the actual wrapper in isolation so quality CI never needs a prebuilt portal.
export function prepareApiFixture(root) {
  for (const dir of ['src', 'public', 'scripts', 'dist-api-test']) mkdirSync(join(root, dir))
  for (const file of ['index.html', 'vite.config.js', 'package.json', 'package-lock.json',
    'backend/app/opening-hours.json', 'scripts/build-api-test.mjs', 'scripts/api-build-receipt.mjs', 'scripts/verify-api-browser.mjs', 'scripts/verify-api-shards.mjs']) {
    cpSync(file, join(root, file))
  }
  writeFileSync(join(root, 'dist-api-test/index.html'), '<main>fixture</main>')
  recordApiBuild(root, apiInputs(root))
}

test('browser wrapper rejects missing, changed and mixed builds before invoking Docker', t => {
  const root = mkdtempSync(join(tmpdir(), 'portal-build-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  prepareApiFixture(root)
  checkApiBuild(root)
  const source = apiInputs(root)
  const hours = 'backend/app/opening-hours.json'
  writeFileSync(join(root, hours), '{"weekly": {}}')
  assert.throws(() => checkApiBuild(root), /Stale API build/)
  cpSync(hours, join(root, hours))
  checkApiBuild(root)
  writeFileSync(join(root, 'src/new.js'), 'updated')
  assert.throws(() => recordApiBuild(root, source), /changed during compilation/)
  const stale = spawnSync(process.execPath, [join(root, 'scripts/verify-api-browser.mjs')], {
    encoding: 'utf8', env: { ...process.env, PATH: root },
  })
  assert.equal(stale.status, 1)
  assert.match(stale.stderr, /Stale API build/)
  rmSync(join(root, 'src/new.js'))
  checkApiBuild(root)
  writeFileSync(join(root, 'dist-api-test/index.html'), 'other bundle')
  assert.throws(() => checkApiBuild(root), /Stale API build/)
  rmSync(join(root, 'work/api-build-receipt.json'))
  assert.throws(() => checkApiBuild(root), /Missing API build receipt/)
})

test('live workflow and release inventories agree and stale or duplicate partitions fail', () => {
  checkCurrentJobs()
  const jobs = { shard: { if: "needs.scope.outputs.run_application == 'true'", strategy: { matrix: { shard: [1, 2] } } } }
  checkReleaseJobs(jobs, ['shard (1)', 'shard (2)'])
  assert.throws(() => checkReleaseJobs(jobs, ['shard (1)']), /APP_JOBS/)
  jobs.shard.strategy.matrix.shard = [1, 1]
  assert.throws(() => checkReleaseJobs(jobs, ['shard (1)', 'shard (2)']), /APP_JOBS/)
})

test('unit discovery rejects missing test and file drift before publication', () => {
  const rows = Array.from({ length: 3170 }, (_, i) => ({ name: 'case ' + i, file: 'unit' + i % 227 }))
  checkUnitInventory(rows)
  assert.throws(() => checkUnitInventory(rows.slice(1)), /Unit totals/)
  rows[0].file = 'extra'
  assert.throws(() => checkUnitInventory(rows), /Unit totals/)
})

test('green eligibility alone, missing cleanup or foreign jobs never establish a completed release', () => {
  const run = { id: 7, run_attempt: 2, head_sha: 'source', conclusion: 'success', path: '.github/workflows/aws-release.yml' }
  const job = { id: 8, run_id: 7, run_attempt: 2, head_sha: 'source', conclusion: 'success', name: 'eligibility' }
  const inventory = { jobs: [job], total_count: 1 }
  const report = () => summarizeRun(run, inventory)
  assert.equal(report().release.completed, false)
  const steps = ['image', 'rollout', 'resume', 'cleanup_upgrade_check', 'cleanup_probe_check']
    .map(stage => ({ name: 'Release — ' + stage, conclusion: 'success' }))
  steps.push({ name: 'Retain Coordination Result', conclusion: 'success' })
  inventory.jobs.push({ ...job, id: 9, name: 'coordinate', steps })
  assert.throws(report, /mismatched/)
  inventory.total_count++
  assert.equal(report().release.completed, true)
  steps[4].conclusion = 'skipped'
  assert.equal(report().release.completed, false)
  job.run_attempt = 1
  assert.throws(report, /mismatched/)
})

test('preflight covers shared menus, indirect screens and baselines while preserving infrastructure skips', () => {
  const infra = ['backend/infrastructure/release_completion.py', 'docs/journey.md']
  assert.equal(visualRequired(infra), false)
  for (const path of ['src/app/constants.js', 'src/features/setup/PackagesPage.jsx',
    'tests/visual/snapshots/ipad/content-create.png', 'backend/infrastructure/visual_scope.py', 'unknown']) {
    assert.equal(visualRequired([...infra, path]), true)
  }
})
