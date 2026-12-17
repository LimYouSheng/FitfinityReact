import { mkdirSync, readFileSync, rmSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { API_BROWSER_PROJECTS, cases } from './verify-api-shards.mjs'

const title = 'Owner and Trainer complete one stateful client journey'

// Require each business checkpoint in order, including the nested role-switch journey.
export const checkpoints = [
  'Owner edits profile and reloads',
  'Back, stay and cancel without writing the profile',
  'Invite, purchase, switch roles, plan, record, sign twice and complete',
  'Create an exercise through the library',
  'Create a new package',
  'Export eleven forms and import an edited draft',
  'Reschedule through the session editor with a rapid repeat press',
  'Check both dates and reject a stale booking',
  'Trainer creates a separate client without overlapping slots',
  'Trainer checks the unfiltered exercise library, selects a result and saves the plan',
  'Preserve the exercise draft offline and after cancelling Save',
  'Keep the Trainer draft when the Owner saves first',
  'Race two confirmations and reconcile both screens to one saved summary',
  'Verify one write per repeated action',
  'Count the exact session once in remuneration',
  'Download session PDF and share it with the exact saved video',
]

function stepTitles(steps = []) {
  return steps.flatMap(step => {
    if (step.error) throw new Error('Failed master checkpoint')
    return [step.title, ...stepTitles(step.steps)]
  })
}

/** Discovery alone cannot prove an uninterrupted run on every configured device. */
export function verifyMaster(report) {
  const entries = cases(report)
  const stats = report.stats
  const missing = new Set(API_BROWSER_PROJECTS)
  if (report.config?.shard || report.config?.workers !== 1 || entries.size !== missing.size ||
    stats?.expected !== missing.size || ['unexpected', 'skipped', 'flaky'].some(key => stats[key] !== 0)) {
    throw new Error('Expected one complete master walkthrough per browser')
  }
  for (const [key, test] of entries) {
    const [project, file, , , , description] = JSON.parse(key)
    const result = test.results?.[0]
    if (!missing.delete(project) || file !== 'master.walkthrough.js' || description !== title ||
      test.status !== 'expected' || test.results?.length !== 1 || result?.status !== 'passed' ||
      result.retry !== 0 || result.errors?.length !== 0 ||
      JSON.stringify(stepTitles(result.steps)) !== JSON.stringify(checkpoints)) throw new Error('Invalid master result for ' + project)
  }
  return entries.size
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const directory = resolve('test-results-api/master-evidence')
  const output = resolve(directory, 'results.json')
  mkdirSync(directory, { recursive: true })
  rmSync(output, { force: true })
  execFileSync(process.execPath, ['scripts/verify-api-browser.mjs', '--master'], {
    stdio: 'inherit', env: { ...process.env, PLAYWRIGHT_JSON_OUTPUT_FILE: output },
  })
  const count = verifyMaster(JSON.parse(readFileSync(output, 'utf8')))
  console.log('Verified master journeys:', count)
}
