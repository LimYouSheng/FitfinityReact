import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { readQualitySetup } from './verify-quality.mjs'
import { verifyUnitTotals } from './verify-test-results.mjs'

// Compare the real workflow matrix with the separate Python verifier used after merge.
export function checkReleaseJobs(jobs, expected) {
  const discovered = []
  for (const [name, job] of Object.entries(jobs)) {
    if (job.if !== "needs.scope.outputs.run_application == 'true'") continue
    const matrix = job.strategy?.matrix
    assert.ok(!job.name, `Review custom job name for ${name}`)
    if (!matrix) discovered.push(name)
    else {
      assert.equal(Object.keys(matrix).length, 1, `Review expanded matrix for ${name}`)
      for (const value of Object.values(matrix)[0]) discovered.push(`${name} (${value})`)
    }
  }
  assert.deepEqual(discovered.sort(), [...expected].sort(), 'Workflow matrix differs from ci_scope.APP_JOBS')
}

export function checkCurrentJobs() {
  const inventory = execFileSync('python3', ['-c',
    "import sys,json; sys.path.insert(0, 'backend/infrastructure'); from ci_scope import APP_JOBS; print(json.dumps(sorted(APP_JOBS)))"],
  { encoding: 'utf8' })
  checkReleaseJobs(readQualitySetup().verify.jobs, JSON.parse(inventory))
}

export function checkUnitInventory(rows) {
  assert.ok(rows.every(row => row.file && row.name), 'Incomplete Vitest discovery')
  verifyUnitTotals(new Set(rows.map(row => row.file)).size, rows.length)
}

// Use the same policy as hosted CI. Include the whole branch and any local changes.
export function visualRequired(paths) {
  const policy = [
    'import sys, json',
    "sys.path.insert(0, 'backend/infrastructure')",
    'from visual_scope import needs_screenshots',
    'print(json.dumps(needs_screenshots(json.load(sys.stdin))))',
  ].join('\n')
  return JSON.parse(execFileSync('python3', ['-c', policy], { encoding: 'utf8', input: JSON.stringify(paths) }))
}

function visualGate() {
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8' })
  let required = true
  try {
    const base = git('merge-base', 'origin/main', 'HEAD').trim()
    const tracked = git('diff', '--name-only', '--no-renames', '-z', base, '--')
    const untracked = git('ls-files', '--others', '--exclude-standard', '-z')
    required = visualRequired((tracked + untracked).split('\0').filter(Boolean))
  } catch {
    console.warn('Uncertain change scope. Checking all screenshots.')
  }
  if (required) execFileSync(process.execPath, ['scripts/verify-visual.mjs'], { stdio: 'inherit' })
  else console.log('Screenshot rendering skipped by the hosted control-plane policy.')
}

function preflight() {
  const folder = mkdtempSync(join(tmpdir(), 'fitfinity-preflight-'))
  const failures = []
  function check(name, action) {
    console.log(`Checking ${name}`)
    try { action() }
    catch (error) { failures.push(name); console.error(error.message) }
  }
  try {
    check('release job names', checkCurrentJobs)
    check('strict screenshots', visualGate)
    for (const gate of ['dependencies', 'lint', 'health', 'quality-checker']) {
      check(gate, () => execFileSync('npm', ['run', 'verify:' + gate], { stdio: 'inherit' }))
    }
    check('unit discovery', () => {
      const file = join(folder, 'units.json')
      execFileSync(process.execPath, ['node_modules/vitest/vitest.mjs', 'list', '--json=' + file], { stdio: 'inherit' })
      checkUnitInventory(JSON.parse(readFileSync(file, 'utf8')))
    })
    if (failures.length) throw new Error('Preflight failed for ' + failures.join(', '))
    console.log('Preflight passed. Unit discovery checks inventory only. Run affected tests separately.')
  } finally { rmSync(folder, { recursive: true, force: true }) }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) preflight()
