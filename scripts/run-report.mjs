import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

// Report observable outcomes only. GitHub's job result cannot identify a transient root cause.
export function summarizeRun(run, inventory) {
  const { jobs, total_count: count } = inventory
  if (!jobs.length || jobs.length !== count || new Set(jobs.map(job => job.id)).size !== count ||
      jobs.some(job => job.run_id !== run.id || job.run_attempt !== run.run_attempt || job.head_sha !== run.head_sha)) {
    throw new Error('Missing, duplicate or mismatched job evidence')
  }
  const report = {
    run: run.id, attempt: run.run_attempt, source: run.head_sha, workflow: run.path,
    result: run.conclusion ?? run.status, jobs: {}, inspect: [],
  }
  for (const job of jobs) {
    const state = job.conclusion ?? job.status
    report.jobs[state] = (report.jobs[state] ?? 0) + 1
    if (state === 'success') continue
    const steps = job.steps ?? []
    const step = steps.find(item => item.conclusion === 'failure' || item.status === 'in_progress')
    report.inspect.push({ job: job.name, state, step: step?.name, url: job.html_url })
  }
  if (run.path === '.github/workflows/aws-release.yml') {
    const job = jobs.find(item => item.name === 'coordinate')
    const stages = ['image', 'rollout', 'resume', 'cleanup_upgrade_check', 'cleanup_probe_check']
    const successful = name => job?.steps?.some(step => step.name === name && step.conclusion === 'success')
    report.release = Object.fromEntries(stages.map(name => [name, successful('Release — ' + name)]))
    report.release.evidenceUploaded = Boolean(successful('Retain Coordination Result'))
    report.release.completed = run.conclusion === 'success' && job?.conclusion === 'success' &&
      jobs.some(item => item.name === 'eligibility' && item.conclusion === 'success') &&
      Object.values(report.release).every(Boolean)
    report.next = report.release.completed ? 'Check source, image, health and final receipts.' :
      'Check the last operation and retained journal before any retry.'
  } else if (report.result !== 'success') {
    report.next = run.run_attempt > 1 ? 'Compare attempts before any further retry.' :
      'Inspect failed steps, cancellations and downstream dependencies before retrying.'
  }
  return report
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const id = process.argv[2]
  if (!/^[1-9][0-9]*$/.test(id)) throw new Error('Supply a numeric GitHub Actions run ID.')
  const read = suffix => JSON.parse(execFileSync('gh', ['api', `repos/{owner}/{repo}/actions/runs/${id}${suffix}`],
    { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 }))
  const run = read('')
  console.log(JSON.stringify(summarizeRun(run, read(`/attempts/${run.run_attempt}/jobs?per_page=100`)), null, 2))
}
