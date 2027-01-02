import { checkApiBuild } from './api-build-receipt.mjs'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { API_BROWSER_PROJECTS, API_BROWSER_SHARDS, apiBrowserWorkers, mergeApiProjectReports } from './verify-api-shards.mjs'

// Every invocation owns its Compose project and ephemeral DB. Never use a deployment URL.
const root = resolve(import.meta.dirname, '..')
checkApiBuild(root)
const project = `fitfinity-browser-${randomUUID().slice(0, 8)}`
const compose = ['compose', '-p', project, '-f', 'backend/compose.yaml', '-f', 'backend/compose.browser.yaml', '--profile', 'test', '--profile', 'browser']
const env = { ...process.env, FITFINITY_BROWSER_UID: String(process.getuid()), FITFINITY_BROWSER_GID: String(process.getgid()) }
// Container browsers resolve the Compose service directly; host browsers use loopback only.
env.FITFINITY_BROWSER_MEDIA_ENDPOINT = process.env.FITFINITY_BROWSER_RUNNER_IMAGE ? 'http://test-media:9000' : 'http://127.0.0.1:4181'
const run = (command, args, options = {}) => execFileSync(command, args, { cwd: root, env, stdio: 'inherit', ...options })
let failure
try {
  run('docker', [...compose, 'up', '-d', '--wait', ...(process.env.FITFINITY_BROWSER_BACKEND_IMAGE ? ['--no-build'] : ['--build']), 'browser-api'])
  const requested = process.argv.slice(2), shard = requested.find(arg => arg.startsWith('--shard='))
  const shardIndex = API_BROWSER_SHARDS.find(index => shard === `--shard=${index}/${API_BROWSER_SHARDS.length}`)
  if (shard && (!shardIndex || requested.some(arg => arg.startsWith('--project')))) {
    const options = API_BROWSER_SHARDS.map(i => `${i}/${API_BROWSER_SHARDS.length}`).join(', ')
    throw new Error(`API shards require one of ${options} across all devices.`)
  }
  const runBrowser = args => {
    if (process.env.FITFINITY_BROWSER_RUNNER_IMAGE) {
      const container = execFileSync('docker', [...compose, 'ps', '-q', 'browser-api'], { cwd: root, encoding: 'utf8' }).trim()
      const browsers = process.env.PLAYWRIGHT_BROWSERS_PATH
      if (!browsers) throw new Error('Container runner requires the prepared PLAYWRIGHT_BROWSERS_PATH.')
      // Preserve the prepared image's external proxy/trust setup. Only the owned local
      // storage hostname joins its existing bypass list, just like loopback API traffic.
      const imageEnv = JSON.parse(execFileSync('docker', ['image', 'inspect', process.env.FITFINITY_BROWSER_RUNNER_IMAGE, '--format', '{{json .Config.Env}}'], { encoding: 'utf8' }))
      const localBypass = [...imageEnv.filter(value => /^no_proxy=/i.test(value)).map(value => value.slice(value.indexOf('=') + 1)), 'test-media'].join(',')
      run('docker', ['run', '--rm', '--init', '--shm-size=1g', '--user', `${process.getuid()}:${process.getgid()}`,
        '--network', `container:${container}`, '--workdir', root, '-v', `${root}:${root}`,
        '-v', `${browsers}:${browsers}:ro`, '-e', `PLAYWRIGHT_BROWSERS_PATH=${browsers}`, '-e', 'CI=true', '-e', 'npm_config_cache=/tmp/fitfinity-npm-cache',
        '-e', `NO_PROXY=${localBypass}`, '-e', `no_proxy=${localBypass}`,
        ...(env.PLAYWRIGHT_JSON_OUTPUT_FILE ? ['-e', `PLAYWRIGHT_JSON_OUTPUT_FILE=${env.PLAYWRIGHT_JSON_OUTPUT_FILE}`] : []),
        process.env.FITFINITY_BROWSER_RUNNER_IMAGE, 'npx', ...args])
    } else run('npx', args)
  }
  const master = requested[0] === '--master'
  if (master) {
    if (requested.length !== 1 || process.env.FITFINITY_BROWSER_RUNNER_IMAGE) throw new Error('Master requires all three local browser projects')
    env.FITFINITY_MASTER_CONTAINER = execFileSync('docker', [...compose, 'ps', '-q', 'browser-api'], { cwd: root, encoding: 'utf8' }).trim()
  }
  const args = master
    ? ['playwright', 'test', '--config=playwright.master.config.js', '--reporter=list,json']
    : ['playwright', 'test', '--config=playwright.api.config.js', '--reporter=list', ...requested]
  if (!shard) runBrowser(args)
  else {
    // Split each device, rather than assigning a whole slow WebKit profile to one job.
    // The API/database remain running throughout; no journey is split or restarted.
    const output = env.PLAYWRIGHT_JSON_OUTPUT_FILE
    mkdirSync(resolve(root, 'test-results-api'), { recursive: true })
    const folder = mkdtempSync(resolve(root, 'test-results-api/profiles-'))
    const reports = []
    for (const project of API_BROWSER_PROJECTS) {
      env.PLAYWRIGHT_JSON_OUTPUT_FILE = resolve(folder, `${project}.json`)
      try { runBrowser([...args, `--project=${project}`, `--workers=${apiBrowserWorkers(shardIndex, project)}`, `--output=test-results-api/${project}`, '--reporter=list,json']) }
      catch (error) { failure ??= error }
      reports.push(JSON.parse(readFileSync(env.PLAYWRIGHT_JSON_OUTPUT_FILE, 'utf8')))
    }
    const report = mergeApiProjectReports(reports)
    if (output) writeFileSync(output, JSON.stringify(report))
  }
} catch (error) {
  failure ??= error
  try { run('docker', [...compose, 'logs', '--no-color', 'browser-api']) } catch { /* Retain original failure. */ }
} finally {
  try { run('docker', [...compose, 'down', '--volumes', '--remove-orphans']) }
  catch (error) { failure ??= error }
}
if (failure) { console.error(failure.message); process.exitCode = 1 }
