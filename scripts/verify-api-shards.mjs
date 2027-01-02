import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

export const API_BROWSER_SHARDS = [1, 2, 3, 4, 5]
export const API_BROWSER_CASES = 741
export const API_BROWSER_PROJECTS = ['desktop-chromium', 'phone', 'tablet']

// Avoid concurrent tablet rendering for the long purchase, session and Trainer form journeys.
export function apiBrowserWorkers(shard, project) {
  return project === 'tablet' && (shard === API_BROWSER_SHARDS[0] || shard === API_BROWSER_SHARDS.at(-1)) ? 1 : 2
}

const fail = message => { throw new Error(`API browser shards: ${message}`) }

/** Retain every device result when a shard runs each device partition in sequence. */
export function mergeApiProjectReports(reports) {
  if (reports.length !== API_BROWSER_PROJECTS.length) fail('all device reports required')
  const first = reports[0], shard = first.config?.shard
  if (shard?.total !== API_BROWSER_SHARDS.length || !API_BROWSER_SHARDS.includes(shard.current)) fail('invalid device shard')
  const workersByProject = {}
  for (const report of reports) {
    if (report.config?.shard?.current !== shard.current || report.config?.shard?.total !== API_BROWSER_SHARDS.length) fail('device shard differs')
    if (!Number.isFinite(report.stats?.duration) || report.stats.duration < 0) fail('missing device duration')
    const actual = cases(report), names = new Set([...actual.values()].map(test => test.projectId))
    const [name] = names
    if (!actual.size || names.size !== 1 || !API_BROWSER_PROJECTS.includes(name) || Object.hasOwn(workersByProject, name)) fail('invalid or duplicate device report')
    if (report.config.workers !== apiBrowserWorkers(shard.current, name) ||
        report.config.projects.some(project => project.retries !== 0 || project.repeatEach !== 1)) fail('device execution settings changed')
    workersByProject[name] = report.config.workers
    if (['expected', 'unexpected', 'flaky', 'skipped'].some(key => !Number.isInteger(report.stats?.[key]) || report.stats[key] < 0)) fail('missing device statistics')
    if (['expected', 'unexpected', 'flaky', 'skipped'].reduce((sum, key) => sum + report.stats[key], 0) !== actual.size) fail('incomplete device statistics')
  }
  const stats = { ...first.stats }
  for (const key of ['expected', 'unexpected', 'flaky', 'skipped', 'duration']) stats[key] = reports.reduce((sum, report) => sum + report.stats[key], 0)
  const config = { ...first.config, workers: Math.max(...Object.values(workersByProject)), workersByProject }
  return { ...first, config, suites: reports.flatMap(report => report.suites), stats }
}

/** Compare stable case identities, not just totals, across independently executed shards. */
export function cases(report, requiredProjects = []) {
  if (!Array.isArray(report.errors) || report.errors.length) fail('missing or nonempty runner errors')
  const found = new Map(), devices = new Map()
  function visit(suites, parents = []) {
    if (!Array.isArray(suites)) fail('missing suite inventory')
    for (const suite of suites) {
      const titles = [...parents, suite.title]
      for (const spec of suite.specs ?? []) for (const test of spec.tests ?? []) {
        if (!spec.id || !spec.file || !spec.title || !test.projectId || test.expectedStatus !== 'passed') fail('invalid or disabled case')
        const scenario = [spec.file, spec.line, spec.column, titles, spec.title]
        // Playwright IDs vary by device. Compare the underlying journey only
        // for complete discovery, never for an individual shard or profile.
        if (requiredProjects.length) {
          const identity = JSON.stringify(scenario)
          const seen = devices.get(identity) ?? new Set()
          if (!requiredProjects.includes(test.projectId) || seen.has(test.projectId)) fail(`unexpected or duplicate device for ${identity}`)
          seen.add(test.projectId)
          devices.set(identity, seen)
        }
        const key = JSON.stringify([test.projectId, ...scenario, spec.id])
        if (found.has(key)) fail('duplicate case identity')
        found.set(key, test)
      }
      visit(suite.suites ?? [], titles)
    }
  }
  visit(report.suites)
  for (const [identity, seen] of devices) {
    const missing = requiredProjects.filter(name => !seen.has(name))
    if (missing.length) fail(`missing device coverage for ${identity}: ${missing.join(', ')}`)
  }
  return found
}

/** Fail closed on incomplete jobs, missing shards, retries, skips and substituted cases. */
export function verifyApiShards(inventory, reports, jobResult) {
  if (jobResult !== 'success') fail('all shard jobs must succeed')
  const expected = cases(inventory, API_BROWSER_PROJECTS)
  if (inventory.config?.shard != null || expected.size !== API_BROWSER_CASES) fail(`full inventory must contain exactly ${API_BROWSER_CASES} cases`)
  if (reports.length !== API_BROWSER_SHARDS.length) fail(`exactly ${API_BROWSER_SHARDS.length} shard reports required`)
  const seen = new Set(), shards = new Set()
  for (const report of reports) {
    const shard = report.config?.shard
    if (shard?.total !== API_BROWSER_SHARDS.length || !API_BROWSER_SHARDS.includes(shard.current) || shards.has(shard.current)) fail('invalid or duplicate shard')
    shards.add(shard.current)
    const workers = report.config.workersByProject
    if (!workers || Object.keys(workers).length !== API_BROWSER_PROJECTS.length ||
        API_BROWSER_PROJECTS.some(name => workers[name] !== apiBrowserWorkers(shard.current, name))) fail('device worker counts changed')
    if (report.config.workers !== 2 || report.config.projects.some(project => project.retries !== 0 || project.repeatEach !== 1)) fail('worker/retry settings changed')
    const actual = cases(report)
    if (!actual.size || report.stats?.expected !== actual.size || ['unexpected', 'flaky', 'skipped'].some(key => report.stats?.[key] !== 0)) fail('incomplete or failed shard statistics')
    for (const [key, test] of actual) {
      if (!expected.has(key) || seen.has(key)) fail('unexpected or repeated case')
      if (test.status !== 'expected' || test.results?.length !== 1 || test.results[0].status !== 'passed' || test.results[0].retry !== 0 || test.results[0].errors?.length !== 0) fail('case did not pass once without errors')
      seen.add(key)
    }
  }
  if (seen.size !== expected.size) fail('missing cases from complete inventory')
  return seen.size
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const [inventory, ...reports] = process.argv.slice(2).map(file => JSON.parse(readFileSync(file, 'utf8')))
    const count = verifyApiShards(inventory, reports, process.env.API_BROWSER_SHARD_RESULT)
    console.log(`${count}/${count} real API browser cases passed once across ${API_BROWSER_SHARDS.length} isolated shards.`)
  } catch (error) { console.error(error.message); process.exitCode = 1 }
}
