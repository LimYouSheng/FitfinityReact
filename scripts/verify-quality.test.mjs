import { prepareApiFixture } from './preflight.test.mjs'
import './verify-ci-groups.test.mjs'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { request } from '@playwright/test'
import { apiRequest, browserWorkerId, fetchRoute } from '../tests-api/fixtures.js'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { parse } from 'yaml'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { verifyMaster, checkpoints } from './verify-master.mjs'
import { API_BROWSER_CASES, API_BROWSER_PROJECTS, API_BROWSER_SHARDS, apiBrowserWorkers, mergeApiProjectReports, cases as discoveredCases, verifyApiShards } from './verify-api-shards.mjs'
import { BROWSER_CASES, verifyTestResults } from './verify-test-results.mjs'
import { test } from 'node:test'
import { ESLint } from 'eslint'
import { readQualitySetup, verifyQualitySetup } from './verify-quality.mjs'

import { readDependencies, validateDependencies, renderInventory, pythonLock } from './dependency-maintenance.mjs'

const lint = new ESLint()
test('staff CI only verifies, regardless of PR origin, state or branch freshness', () => {
  const { ci, verify } = readQualitySetup()
  assert.deepEqual(ci.on, { push: { branches: ['main'] }, pull_request: { branches: ['main'] }, workflow_dispatch: null })
  assert.deepEqual(ci.jobs, { verify: { uses: './.github/workflows/verify.yml' } })
  for (const workflow of [ci, verify]) assert.deepEqual(workflow.permissions, { contents: 'read', actions: 'read' })
  assert.equal(fs.existsSync('.github/workflows/pages.yml'), false)
})
test('no workflow can publish the staff demo to Pages', () => {
  for (const file of fs.readdirSync('.github/workflows').filter(name => /[.]ya?ml$/.test(name))) {
    const workflow = parse(fs.readFileSync(path.join('.github/workflows', file), 'utf8'))
    for (const owner of [workflow, ...Object.values(workflow.jobs)]) {
      assert.notEqual(owner.permissions?.pages, 'write', file)
      assert.notEqual(owner.environment?.name ?? owner.environment, 'github-pages', file)
      for (const step of owner.steps ?? []) assert.doesNotMatch(step.uses ?? '', /actions\/(configure-pages|deploy-pages|upload-pages-artifact)@/i, file)
    }
  }
})
test('browser device and restarted-worker identities cannot share a test database', () => {
  const identities = new Set()
  for (const name of API_BROWSER_PROJECTS) for (let workerIndex = 0; workerIndex < 64; workerIndex++) {
    const info = { project: { name }, workerIndex }, identity = browserWorkerId(info)
    assert.match(identity, /^\d{1,3}$/)
    assert.ok(Number(identity) <= 255 && !identities.has(identity))
    assert.equal(browserWorkerId(structuredClone(info)), identity, 'fresh authentication retains its worker database')
    identities.add(identity)
  }
  for (const workerIndex of [-1, 64, 0.5, undefined]) assert.throws(() => browserWorkerId({ project: { name: 'phone' }, workerIndex }), /Invalid isolated/)
  assert.throws(() => browserWorkerId({ project: { name: 'foreign' }, workerIndex: 0 }), /Invalid isolated/)
})
const cases = [
  ['undefined runtime variables', 'export const answer = missingValue + 1', 'no-undef', 'src/quality-fixture.js'],
  ['unimported browser-test confirmation helpers', "export async function save(page) { await confirm(page, 'Create Client') }", 'no-undef', 'tests-api/quality-fixture.js'],
  ['undefined JSX components', 'export default function Page() { return <Missing /> }', 'no-undef', 'src/quality-fixture.jsx'],
  ['unused variables despite a same-named nested binding', 'const value = 1; export function read(value) { return value }', 'no-unused-vars', 'src/quality-fixture.js'],
  ['conditional Hooks', "import { useState } from 'react'; export function Page({ active }) { if (active) useState(0); return null }", 'react-hooks/rules-of-hooks', 'src/quality-fixture.jsx'],
  ['stale effect inputs', "import { useEffect } from 'react'; export function Page({ value }) { useEffect(() => { document.title = value }, []); return null }", 'react-hooks/exhaustive-deps', 'src/quality-fixture.jsx'],
  ['stale memo inputs', "import { useMemo } from 'react'; export function useValue(value) { return useMemo(() => value.id, []) }", 'react-hooks/exhaustive-deps', 'src/quality-fixture.js'],
  ['undefined service-worker variables', 'self.addEventListener("fetch", () => missingWorkerValue())', 'no-undef', 'public/quality-fixture.js'],
]
for (const [name, source, rule, filePath] of cases) test(`semantic gate rejects ${name}`, async () => {
  const [result] = await lint.lintText(source, { filePath })
  assert.ok(result.messages.some(message => message.ruleId === rule && message.severity === 2), name)
})
test('inline comments cannot disable semantic checks', async () => {
  const [result] = await lint.lintText('/* eslint-disable no-undef */\nexport const result = missingValue', { filePath: 'src/quality-fixture.js' })
  assert.ok(result.messages.some(message => message.ruleId === 'no-undef' && message.severity === 2))
})
test('React component references, complete dependencies and Playwright fixture callbacks pass', async () => {
  for (const [filePath, source] of [
    ['src/quality-fixture.jsx', "import { useMemo } from 'react'; import Panel from './components/Panel.jsx'; export default function Page({ value }) { const title = useMemo(() => value.name, [value]); return <Panel>{title}</Panel> }"],
    ['tests-api/quality-fixture.js', "import { confirm } from './fixtures.js'; export async function save(page) { await confirm(page, 'Create Client') }"],
    ['tests/quality-fixture.js', 'export const fixture = { async context(options, use) { await use(options) } }'],
  ]) {
    const [result] = await lint.lintText(source, { filePath })
    assert.equal(result.messages.length, 0, JSON.stringify(result.messages))
  }
})
test('the actual workflows and direct tooling dependencies satisfy the complete gate contract', () => {
  verifyQualitySetup(readQualitySetup())
  const release = parse(fs.readFileSync('.github/workflows/aws-release.yml', 'utf8'))
  assert.deepEqual(release.on.workflow_run.workflows, ['CI - Staff Verification'])
  assert.deepEqual(release.on.workflow_run.branches, ['main'])
  assert.match(release.jobs.eligibility.if, /AWS_ORCHESTRATION_ENABLED/)
  assert.equal(release.jobs.coordinate.needs, 'eligibility')
  assert.equal(release.jobs.coordinate.if, "needs.eligibility.outputs.state == 'source_verified'")
  assert.equal(release.jobs.coordinate.environment, '${{ needs.eligibility.outputs.environment }}')
  assert.equal(release.permissions.contents, 'read')
  assert.equal(release.jobs.coordinate.permissions.actions, 'read')
  assert.notEqual(release.concurrency.group, 'fitfinity-${{ needs.eligibility.outputs.environment }}')
  const coordinateSteps = release.jobs.coordinate.steps
  const stageSteps = coordinateSteps.filter(step => step.uses === './.github/actions/release-stage')
  assert.deepEqual(stageSteps.map(step => step.with.stage), ['image', 'observation', 'prepare', 'probe_create', 'catalog', 'backup', 'upgrade_prepare', 'upgrade_create', 'upgrade_inspect', 'upgrade', 'post_upgrade_catalog', 'rollout', 'resume', 'cleanup_upgrade', 'cleanup_upgrade_check', 'cleanup_probe', 'cleanup_probe_check'])
  assert.ok(coordinateSteps.findIndex(step => step.name === 'Check Coordinator Configuration') < coordinateSteps.indexOf(stageSteps[0]))
  const stageAction = parse(fs.readFileSync('.github/actions/release-stage/action.yml', 'utf8'))
  assert.equal(stageAction.runs.using, 'composite')
  assert.equal(stageAction.runs.steps.filter(step => step.uses?.startsWith('aws-actions/configure-aws-credentials@')).length, 2)
  assert.ok(stageAction.runs.steps.every(step => !step.environment && !step.run?.includes('workflow run')))
  assert.equal(Object.values(release.jobs).filter(job => job.environment).length, 1)
  assert.equal(release.jobs.coordinate.concurrency.group, 'fitfinity-${{ needs.eligibility.outputs.environment }}')
  assert.ok(coordinateSteps.some(step => step.name === 'Retain Coordination Result' && step.if === 'always()'))
  const codeql = parse(fs.readFileSync('.github/workflows/codeql.yml', 'utf8'))
  assert.deepEqual(codeql.on.push.branches, ['main'])
  assert.deepEqual(codeql.on.pull_request.branches, ['main'])
  assert.equal(codeql.on.schedule[0].cron, '0 1 * * 1')
  assert.deepEqual(codeql.jobs.analyze.strategy.matrix.language, ['javascript-typescript', 'python'])
  assert.equal(codeql.jobs.analyze.needs, undefined)
  assert.deepEqual(codeql.jobs.analyze.permissions, { contents: 'read', 'security-events': 'write' })
  assert.equal(codeql.jobs.analyze.steps.find(step => step.name === 'Initialize CodeQL').with['build-mode'], 'none')
  assert.ok(codeql.jobs.analyze.steps.some(step => step.uses?.startsWith('github/codeql-action/analyze@')))
})
test('child dispatch workflows retain correlation and provider input limits', () => {
  const source = fs.readFileSync('backend/infrastructure/release_dispatch.py', 'utf8')
  const mapping = source.match(/WORKFLOWS = \{([\s\S]*?)\n\}/)?.[1]
  assert.ok(mapping, 'dispatch workflow mapping must be present')
  const filenames = [...new Set([...mapping.matchAll(/"(aws-[^"]+\.yml)"/g)].map(match => match[1]))]
  assert.ok(filenames.length > 0, 'must check actual child workflows')
  for (const filename of filenames) {
    const workflow = parse(fs.readFileSync(`.github/workflows/${filename}`, 'utf8'), { uniqueKeys: true })
    const inputs = workflow.on.workflow_dispatch.inputs
    assert.ok(Object.hasOwn(inputs, 'orchestration_id'), filename)
    assert.ok(Object.keys(inputs).length <= 25, filename)
    assert.ok(workflow['run-name'].includes("format('Release operation {0}', inputs.orchestration_id)"), filename)
  }
})
test('infrastructure output is visible and preserves pipeline failures', () => {
  const workflow = readQualitySetup().verify
  const step = workflow.jobs.infrastructure.steps.find(step => step.name === 'Offline infrastructure')
  assert.ok(step.run.includes('set -euo pipefail'))
  assert.ok(step.run.includes('node scripts/verify-infrastructure.mjs 2>&1 | tee "$RUNNER_TEMP/infrastructure.log"'))
})
const mutations = [
  ['missing scope metadata gate', setup => { delete setup.verify.jobs.scope }],
  ['shallow scope ancestry', setup => { setup.verify.jobs.scope.steps[0].with['fetch-depth'] = 1 }],
  ['forged scope output', setup => { setup.verify.jobs.scope.outputs.run_application = 'false' }],
  ['unconditional application skip', setup => { setup.verify.jobs.unit.if = 'false' }],
  ['optional infrastructure checks', setup => { setup.verify.jobs.infrastructure.if = "needs.scope.outputs.run_application == 'true'" }],
  ['missing reuse aggregate', setup => { setup.verify.jobs.frontend.steps = setup.verify.jobs.frontend.steps.filter(step => !step.env?.CI_REUSE_AGGREGATE) }],
  ['forged reuse dependency states', setup => { setup.verify.jobs.backend.steps.find(step => step.env?.CI_REUSE_AGGREGATE).env.CI_NEEDS = '{}' }],
  ['runner expression before job scheduling', setup => { setup.verify.jobs['backend-group'].env.INVALID = '${{ runner.temp }}' }],
  ['unbound browser build', setup => { setup.verify.jobs['browser-profile'].steps = setup.verify.jobs['browser-profile'].steps.filter(step => step.name !== 'Verify build identity') }],
  ['lost failed group evidence', setup => { setup.verify.jobs['backend-group'].steps.find(step => step.uses?.startsWith('actions/upload-artifact@')).if = 'success()' }],
  ['consumer-attempt build lookup', setup => { const step = setup.verify.jobs['browser-profile'].steps.find(step => step.uses?.startsWith('actions/download-artifact@')); delete step.with['artifact-ids']; step.with.name = 'fitfinity-browser-build-${{ github.run_id }}-${{ github.run_attempt }}' }],
  ['consumer-attempt aggregate lookup', setup => { setup.verify.jobs['api-browser'].steps.find(step => step.uses?.startsWith('actions/download-artifact@')).with.pattern = 'fitfinity-api-browser-${{ github.run_id }}-${{ github.run_attempt }}-*' }],
  ['failed result replaces current receipt', setup => { setup.verify.jobs['backend-group'].steps.find(step => step.with?.name?.startsWith('fitfinity-current-')).if = 'always()' }],
  ['attempt history overwritten', setup => { setup.verify.jobs['browser-profile'].steps.find(step => step.with?.name?.startsWith('fitfinity-browser-profile-')).with.overwrite = true }],
  ['unit job back on macOS', setup => { setup.verify.jobs.unit['runs-on'] = 'macos-15' }],
  ['floating browser build runner', setup => { setup.verify.jobs['browser-build']['runs-on'] = 'ubuntu-latest' }],
  ['browser profiles moved off macOS', setup => { setup.verify.jobs['browser-profile']['runs-on'] = 'ubuntu-24.04' }],
  ['missing browser profile', setup => { setup.verify.jobs['browser-profile'].strategy.matrix.profile.pop() }],
  ['sequential independent checks', setup => { setup.verify.jobs.unit.needs = 'quality' }],
  ['missing backend domain group', setup => { setup.verify.jobs['backend-group'].strategy.matrix.group.pop() }],
  ['forged frontend dependency evidence', setup => { setup.verify.jobs.frontend.steps.find(step => step.env?.CI_NEEDS).env.CI_NEEDS = '{}' }],
  ['lost frontend aggregate dependency', setup => { setup.verify.jobs.frontend.needs.pop() }],

  ['missing dependency consistency gate', setup => { const step = setup.verify.jobs.quality.steps.find(item => item.run?.includes('npm run verify:dependencies')); step.run = step.run.replace('npm run verify:dependencies', '') }],
  ['floating API browser runner', setup => { setup.verify.jobs['api-browser-shard']['runs-on'] = 'ubuntu-latest' }],
  ['missing reviewed Ubuntu source selection', setup => { setup.verify.jobs['api-browser-shard'].steps = setup.verify.jobs['api-browser-shard'].steps.filter(step => !step.run?.includes('prepare-browser-apt.py')) }],
  ['missing API browser engines', setup => { setup.verify.jobs['api-browser-shard'].steps = setup.verify.jobs['api-browser-shard'].steps.filter(step => !step.run?.includes('playwright install')) }],

  ['missing blocking audit', setup => { setup.verify.jobs.quality.steps = setup.verify.jobs.quality.steps.filter(step => !step.run?.includes('npm audit')) }],
  ['optional audit', setup => { setup.verify.jobs.quality.steps.find(step => step.run?.includes('npm audit'))['continue-on-error'] = true }],
  ['lost audit evidence', setup => { setup.verify.jobs.quality.steps.find(step => step.uses?.startsWith('actions/upload-artifact@')).if = 'success()' }],
  ['grouped sensitive tooling', setup => { delete setup.dependabot.updates[0].groups['npm-minor-patch']['exclude-patterns'] }],
  ['grouped major security upgrade', setup => { setup.dependabot.updates[0].groups['npm-security']['update-types'].push('major') }],
  ['missing master', setup => { delete setup.verify.jobs['master-regression'] }],
  ['detached master', setup => { setup.verify.jobs['api-browser'].needs = ['scope', 'api-browser-shard'] }],
  ['forged master result', setup => { setup.verify.jobs['api-browser'].steps.find(step => step.env?.MASTER_RESULT).env.MASTER_RESULT = 'success' }],
  ['optional master', setup => { setup.verify.jobs['master-regression'].steps.find(step => step.run?.includes('npm run test:master'))['continue-on-error'] = true }],
  ['missing shard', setup => { delete setup.verify.jobs['api-browser-shard'] }],
  ['previous four-shard matrix', setup => { setup.verify.jobs['api-browser-shard'].strategy.matrix.shard = [1, 2, 3, 4] }],
  ['previous shard denominator', setup => {
    const step = setup.verify.jobs['api-browser-shard'].steps.find(step => step.run?.includes('npm run test:api-browser'))
    step.run = step.run.replace('matrix.shard }}/5', 'matrix.shard }}/4')
  }],
  ['partial shard matrix', setup => { setup.verify.jobs['api-browser-shard'].strategy.matrix.shard = [1] }],
  ['optional aggregate', setup => { setup.verify.jobs['api-browser'].if = 'success()' }],
  ['lost aggregate dependencies', setup => { delete setup.verify.jobs['api-browser'].needs }],
  ['forged aggregate job result', setup => { setup.verify.jobs['api-browser'].steps.find(step => step.env?.API_BROWSER_SHARD_RESULT).env.API_BROWSER_SHARD_RESULT = 'success' }],
  ['image acceptance before full CI', setup => { delete setup.acceptance.jobs.accept.needs }],
  ['image acceptance outside main', setup => { delete setup.acceptance.jobs.accept.if }],
  ['image acceptance write credentials', setup => { delete setup.acceptance.jobs.accept.steps.find(step => step.uses?.startsWith('aws-actions/')).with['inline-session-policy'] }],
  ['suppressed image acceptance failure', setup => { setup.acceptance.jobs.accept.steps.find(step => step.run?.includes('image-accept --actions'))['continue-on-error'] = true }],
  ['missing real API browser verification', setup => { delete setup.verify.jobs['api-browser'] }],
  ['optional real API browser verification', setup => { setup.verify.jobs['api-browser-shard'].steps.find(step => step.run?.includes('npm run test:api-browser'))['continue-on-error'] = true }],
  ['missing PR verification', setup => { delete setup.ci.on.pull_request }],
  ['path-filtered PR checks', setup => { setup.ci.on.pull_request.paths = ['backend/**'] }],
  ['optional shared verification', setup => { setup.ci.jobs.verify.if = 'false' }],
  ['missing semantic gate', setup => { setup.verify.jobs.quality.steps = setup.verify.jobs.quality.steps.filter(step => !step.run?.includes('verify:lint')) }],
  ['suppressed unit failure', setup => { setup.verify.jobs.unit.steps.find(step => step.name === 'Unit gate')['continue-on-error'] = true }],
  ['lost pipeline failure status', setup => { const step = setup.verify.jobs.unit.steps.find(step => step.name === 'Unit gate'); step.run = step.run.replace('set -euo pipefail', 'set -eu') }],
  ['schema probe diagnostic runs worker', setup => { delete setup.schemaProbe.jobs.probe.steps.find(step => step.run?.includes('schema_probe_operator.py')).if }],
  ['schema probe diagnostic suppressed', setup => { setup.schemaProbe.jobs.probe.steps.find(step => step.run?.includes('schema_probe_diagnostic.py'))['continue-on-error'] = true }],
  ['schema probe automatic event', setup => { setup.schemaProbe.on.push = {} }],
  ['schema probe activation bypass', setup => { setup.schemaProbe.jobs.probe.if = 'true' }],
  ['schema probe missing approval environment', setup => { delete setup.schemaProbe.jobs.probe.environment }],
  ['schema probe wrong account', setup => { setup.schemaProbe.jobs.probe.steps.find(step => step.uses?.startsWith('aws-actions/configure-aws-credentials@')).with['allowed-account-ids'] = '000000000000' }],
  ['schema probe hosting role reuse', setup => { setup.schemaProbe.jobs.probe.steps.find(step => step.uses?.startsWith('aws-actions/configure-aws-credentials@')).with['role-to-assume'] = '${{ vars.AWS_HOSTING_ROLE_ARN }}' }],
  ['schema probe suppressed operator', setup => { setup.schemaProbe.jobs.probe.steps.find(step => step.run?.includes('schema_probe_operator.py'))['continue-on-error'] = true }],
  ['schema probe unsafe cancellation', setup => { setup.schemaProbe.jobs.probe.concurrency['cancel-in-progress'] = true }],
  ['schema probe target credential escalation', setup => { setup.schemaProbe.jobs.target.permissions['id-token'] = 'write' }],
  ['schema probe target environment drift', setup => { setup.schemaProbe.jobs.target.outputs.environment = 'unprotected' }],
  ['schema probe missing selected profile', setup => { delete setup.schemaProbe.jobs.probe.steps.find(step => step.run?.includes('schema_probe_operator.py')).env.DEPLOYMENT_PROFILE }],
  ['schema probe missing failure receipt', setup => { setup.schemaProbe.jobs.probe.steps.find(step => step.uses?.startsWith('actions/upload-artifact@')).if = 'success()' }],
  ['probe review loses source binding', setup => { setup.preparation.jobs['frontend-and-schema'].steps.find(step => step.name === 'Prepare optional private schema probe review').run = 'python3 backend/infrastructure/schema_probe_plan.py' }],
  ['release preparation OIDC credentials', setup => { setup.preparation.permissions['id-token'] = 'write' }],
  ['release preparation approval queue', setup => { setup.preparation.jobs['runtime-build'].environment = 'aws-test' }],
  ['release preparation serialized builds', setup => { setup.preparation.jobs['runtime-build'].needs = 'frontend-and-schema' }],
  ['release preparation suppressed build', setup => { setup.preparation.jobs['runtime-build'].steps.find(step => step.run?.includes('docker build'))['continue-on-error'] = true }],
  ['release preparation skips runtime smoke test', setup => { setup.preparation.jobs['runtime-build'].steps.find(step => step.run === 'bash backend/scripts/check-release-runtime.sh').if = 'false' }],
  ['release preparation loses failure artifact', setup => { setup.preparation.jobs['runtime-build'].steps.find(step => step.uses?.startsWith('actions/upload-artifact')).if = 'success()' }],
  ['release preparation publication', setup => { setup.preparation.jobs['runtime-build'].steps.push({ run: 'docker push example' }) }],
  ['release observation on pull requests', setup => { setup.observation.on.pull_request = {} }],
  ['release observation outside protected environment', setup => { delete setup.observation.jobs.observe.environment }],
  ['release observation on unreviewed branch', setup => { delete setup.observation.jobs.observe.if }],
  ['release observation mutating policy', setup => {
    const step = setup.observation.jobs.observe.steps.find(step => step.uses?.startsWith('aws-actions/'))
    const policy = { Version: '2012-10-17', Statement: [{ Effect: 'Allow', Action: '', Resource: '*' }] }
    policy.Statement[0].Action = 'lambda:UpdateFunctionCode'
    step.with['inline-session-policy'] = JSON.stringify(policy)
  }],
  ['release observation secret retrieval', setup => {
    const step = setup.observation.jobs.observe.steps.find(step => step.uses?.startsWith('aws-actions/'))
    const policy = { Version: '2012-10-17', Statement: [{ Effect: 'Allow', Action: '', Resource: '*' }] }
    policy.Statement[0].Action = 'secretsmanager:GetSecretValue'
    step.with['inline-session-policy'] = JSON.stringify(policy)
  }],
  ['missing backend and infrastructure verification', setup => { delete setup.verify.jobs.backend }],
  ['unrestricted PR deployment', setup => { setup.ci.jobs.deploy = { needs: 'verify' } }],
  ['fork Pages publication', setup => { setup.ci.jobs.deploy = { if: "github.event_name == 'pull_request'" } }],
  ['main-only Pages publication', setup => { setup.ci.jobs.deploy = { if: "github.ref == 'refs/heads/main'" } }],
  ['privileged verification caller', setup => { setup.ci.permissions.pages = 'write' }],
  ['verification can mint deployment tokens', setup => { setup.ci.permissions['id-token'] = 'write' }],
  ['verification inherits secrets', setup => { setup.ci.jobs.verify.secrets = 'inherit' }],
  ['direct privileged trigger', setup => { setup.ci.on.pull_request_target = {} }],
  ['manual verification removed', setup => { delete setup.ci.on.workflow_dispatch }],
  ['release follows retired demo', setup => { setup.release.on.workflow_run.workflows = ['CI - Verify And Publish Staff Demo'] }],
  ['release follows a second workflow', setup => { setup.release.on.workflow_run.workflows.push('extra') }],
  ['verification runs cancelled', setup => { setup.ci.concurrency['cancel-in-progress'] = true }],
  ['missing demo preview', setup => { setup.verify.jobs['browser-build'].steps.find(step => step.id === 'browser_artifact').with.path = 'dist-api-test/' }],
  ['optional browser artifacts', setup => { setup.verify.jobs['browser-build'].steps.find(step => step.id === 'browser_artifact').with['if-no-files-found'] = 'warn' }],
  ...['configure-pages', 'upload-pages-artifact', 'deploy-pages'].map(action => [
    'verification calls ' + action, setup => { setup.verify.jobs.quality.steps.push({ uses: 'actions/' + action + '@main' }) },
  ]),
  ['credentials in PR checks', setup => { setup.verify.jobs.frontend.permissions = { 'id-token': 'write' } }],
  ['transitive-only parser dependency', setup => { delete setup.packageJson.devDependencies.rolldown }],
  ['unlocked lint dependency', setup => { setup.lock.packages['node_modules/eslint'].version = '0.0.0' }],
  ['floating frontend tooling declaration', setup => { setup.packageJson.devDependencies.jsdom = 'latest' }],
  ['missing dependency update coverage', setup => { setup.dependabot.updates.pop() }],
  ['unbounded dependency update PRs', setup => { setup.dependabot.updates[0]['open-pull-requests-limit'] = 20 }],
  ['dependency updates target unverified branch', setup => { setup.dependabot.updates[0]['target-branch'] = 'other' }],
  ['grouped npm major updates', setup => { setup.dependabot.updates[0].groups['npm-minor-patch']['update-types'].push('major') }],
  ['ungrouped security proposals', setup => { delete setup.dependabot.updates[0].groups['npm-security'] }],
  ['ungrouped Actions proposals', setup => { delete setup.dependabot.updates[1].groups }],
  ['unsupported Python minor proposal', setup => { delete setup.dependabot.updates[2].ignore }],
  ['image publication before tests', setup => { delete setup.image.jobs.image.needs }],
  ['image publication before activation', setup => { setup.image.jobs.image.if = "github.event_name != 'pull_request' && github.ref == 'refs/heads/main'" }],
  ['automatic image entry bypasses manual initiation', setup => { setup.image.on.push = { branches: ['main'] } }],
  ['normal verification waits for release', setup => { setup.ci.jobs.image = { uses: './.github/workflows/aws-image.yml' } }],
  ['release verification bypass', setup => { delete setup.image.jobs.verify.needs }],
  ['release source selection bypass', setup => { setup.image.jobs.source.steps[0].run = 'true' }],
  ['release input is not required', setup => { setup.image.on.workflow_dispatch.inputs.source_sha.required = false }],
  ['release verification failure ignored', setup => { setup.image.jobs.verify['continue-on-error'] = true }],
  ['image job without environment protection', setup => { delete setup.image.jobs.image.environment }],
  ['image role replaced with verification role', setup => { setup.image.jobs.image.steps.find(step => step.uses?.startsWith('aws-actions/')).with['role-to-assume'] = '${{ vars.AWS_VERIFY_ROLE_ARN }}' }],
  ['image account guard removed', setup => { setup.image.jobs.image.steps.splice(setup.image.jobs.image.steps.findIndex(step => step.name === 'Verify authenticated AWS account'), 1) }],
  ['suppressed image scan failure', setup => { setup.image.jobs.image.steps.find(step => step.run?.includes('image-candidate'))['continue-on-error'] = true }],
  ['image target repository resolver removed', setup => { setup.image.jobs.source.steps = setup.image.jobs.source.steps.filter(step => step.id !== 'target') }],
  ['image profile removed', setup => { delete setup.image.jobs.image.steps.find(step => step.run?.includes('deploy.py image-candidate')).env.DEPLOYMENT_PROFILE }],
  ['image job cancels active AWS operations', setup => { setup.image.jobs.image.concurrency['cancel-in-progress'] = true }],
]
for (const [name, mutate] of mutations) test(`quality setup rejects ${name}`, () => {
  const setup = readQualitySetup()
  mutate(setup)
  assert.throws(() => verifyQualitySetup(setup), /Quality setup:/)
})

test('manual release source gate executes only for the exact entered SHA', () => {
  const script = readQualitySetup().image.jobs.source.steps[0].run
  const sha = 'a'.repeat(40)
  for (const expected of [sha, 'b'.repeat(40), '', 'main', `${sha}\n`, '$(exit 0)']) {
    const result = spawnSync('bash', ['-c', script], { encoding: 'utf8', env: { PATH: process.env.PATH, EXPECTED_SHA: expected, GITHUB_SHA: sha } })
    assert.ifError(result.error)
    assert.equal(result.status === 0, expected === sha)
  }
})

test('lint consumers and the lock contain no minimatch version affected by reviewed minimatch advisories', () => {
  // Check actual resolution as well as the lock: a scoped override once left a nested copy behind.
  const require = createRequire(import.meta.url)
  const patched = version => {
    const [major, minor, patch] = version.split('.').map(Number)
    assert(major > 11 || (major === 11 && (minor > 0 || patch >= 10)), `Affected minimatch ${version}`)
  }
  const lock = JSON.parse(fs.readFileSync('package-lock.json', 'utf8'))
  const entries = Object.entries(lock.packages).filter(([name]) => name.endsWith('node_modules/minimatch'))
  assert(entries.length > 0)
  for (const [, entry] of entries) patched(entry.version)
  for (const owner of ['eslint', '@eslint/config-array']) {
    const consumer = createRequire(require.resolve(owner))
    patched(consumer('minimatch/package.json').version)
    const { Minimatch, minimatch } = consumer('minimatch')
    const pattern = `security-${owner.replaceAll('/', '-')}`
    const options = JSON.parse('{"__proto__":{"nocase":true}}')
    assert.equal(minimatch(pattern.toUpperCase(), pattern, options), false)
    assert.equal(minimatch(pattern.toUpperCase(), pattern), false)
    assert.equal(minimatch(pattern.toUpperCase(), pattern, {}), false)
    const matcher = new Minimatch('src/**/*.{js,jsx}', { dot: true })
    assert(matcher.match('src/features/clients/ClientDetails.jsx'))
    assert(matcher.match('src/.internal/helper.js'))
    assert.equal(matcher.match('tests/client.spec.js'), false)
    assert.equal(matcher.match('src/styles.css'), false)
  }
})

function receipt(kind, contents, valid) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'fitfinity-receipt-'))
  try {
    const file = path.join(folder, 'test.log')
    fs.writeFileSync(file, contents)
    if (valid) verifyTestResults(kind, file)
    else assert.throws(() => verifyTestResults(kind, file))
  } finally { fs.rmSync(folder, { recursive: true, force: true }) }
}
test('complete unit and browser receipts pass exact inventory validation', () => {
  receipt('unit', 'Test Files 228 passed (228)\nTests 3185 passed (3185)', true)
  receipt('unit', 'Test Files 228 passed (228)\nTests 3184 passed (3184)', false)
  receipt('unit', 'Test Files 203 passed (203)\nTests 2098 passed (2098)', false)
  receipt('unit', 'Test Files 201 passed (201)\nTests 2063 passed (2063)', false)
  receipt('unit', 'Test Files 166 passed (166)\nTests 1619 passed (1619)', false)
  receipt('browser', '1128 passed (1m)', true)
  receipt('browser', '1206 passed (1m)', false)
  receipt('browser', '1188 passed (1m)', false)
  receipt('browser', '1182 passed (1m)', false)
  receipt('browser', '1164 passed (1m)', false)
  receipt('api-browser', '756 passed (1m)', true)
  receipt('api-browser', '741 passed (1m)', false)
  receipt('api-browser', '729 passed (1m)', false)
  receipt('api-browser', '711 passed (1m)', false)
  receipt('api-browser', '705 passed (1m)', false)
  receipt('api-browser', '702 passed (1m)', false)
  receipt('api-browser', '690 passed (1m)', false)
  receipt('api-browser', '669 passed (1m)', false)
  receipt('api-browser', '651 passed (1m)', false)
  receipt('api-browser', '627 passed (1m)', false)
  receipt('api-browser', '618 passed (1m)', false)
  receipt('api-browser', '600 passed (1m)', false)
  receipt('api-browser', '504 passed (1m)', false)
  receipt('api-browser', '756 passed (1m)\n1 skipped', false)
  receipt('api-browser', '756 passed (1m)\n(retry #1)', false)
})
test('unit receipt rejects old totals, missing files, truncation and skipped tests', () => {
  for (const text of [
    'Test Files 159 passed (159)\nTests 1544 passed (1544)',
    'Test Files 159 passed (159)\nTests 1556 passed (1556)',
    'Test Files 159 passed (159)\nTests 1565 passed (1565)',
    'Test Files 159 passed (159)\nTests 1569 passed (1569)',
    'Test Files 166 passed (166)\nTests 1578 passed (1578)',
    'Test Files 161 passed (161)\nTests 1619 passed (1619)',
    'Test Files 193 passed (193)\nTests 1874 passed (1874)',
    'Test Files 193 passed (193)\nTests 1870 passed (1870)',
    'Test Files 195 passed (195)\nTests 1908 passed (1908)',
    'Test Files 195 passed (195)\nTests 1901 passed (1901)',
    'Test Files 195 passed (195)\nTests 1930 passed (1930)',
    'Test Files 195 passed (195)\nTests 1927 passed (1927)',
    'Test Files 195 passed (195)\nTests 1926 passed (1926)',
    'Test Files 200 passed (200)\nTests 2001 passed (2001)',
    'Test Files 200 passed (200)\nTests 2019 passed (2019)',
    'Test Files 200 passed (200)\nTests 2022 passed (2022)',
    'Test Files 200 passed (200)\nTests 2036 passed (2036)',
    'Test Files 200 passed (200)\nTests 2063 passed (2063)',
    'Test Files 192 passed (192)\nTests 2063 passed (2063)',
    'Test Files 201 passed (201)\nTests 2063 passed (2063)\n1 skipped',
    'Test Files 202 passed (202)\nTests 2072 passed (2072)',
    'Test Files 203 passed (203)\nTests 2121 passed (2121)',
    'Test Files 203 passed (203)\nTests 2123 passed (2123)',
    'Test Files 203 passed (203)\nTests 2147 passed (2147)',
    'Test Files 204 passed (204)\nTests 2142 passed (2142)',
    'Test Files 204 passed (204)\nTests 2143 passed (2143)',
    'Test Files 204 passed (204)\nTests 2145 passed (2145)',
    'Test Files 204 passed (204)\nTests 2146 passed (2146)',
    'Test Files 204 passed (204)\nTests 2147 passed (2147)',
    'Test Files 215 passed (215)\nTests 2363 passed (2363)',
    'Test Files 215 passed (215)\nTests 2663 passed (2663)',
    'Test Files 216 passed (216)\nTests 2708 passed (2708)',
    'Test Files 216 passed (216)\nTests 2705 passed (2705)',
    'Test Files 216 passed (216)\nTests 2709 passed (2709)',
    'Test Files 216 passed (216)\nTests 2727 passed (2727)',
    'Test Files 215 passed (215)\nTests 2728 passed (2728)',
    'Test Files 216 passed (216)\nTests 2728 passed (2728)',
    'Test Files 219 passed (219)\nTests 2770 passed (2770)',
    'Test Files 218 passed (218)\nTests 2771 passed (2771)',
    'Test Files 219 passed (219)\nTests 2771 passed (2771)',
    'Test Files 223 passed (223)\nTests 2843 passed (2843)',
    'Test Files 222 passed (222)\nTests 2844 passed (2844)',
    'Test Files 223 passed (223)\nTests 2844 passed (2844)',
    'Test Files 224 passed (224)\nTests 2948 passed (2948)',
    'Test Files 223 passed (223)\nTests 2949 passed (2949)',
    'Test Files 224 passed (224)\nTests 2949 passed (2949)',
    'Test Files 224 passed (224)\nTests 3005 passed (3005)',
    'Test Files 223 passed (223)\nTests 3006 passed (3006)',
    'Test Files 224 passed (224)\nTests 3006 passed (3006)',
    'Test Files 224 passed (224)\nTests 3035 passed (3035)',
    'Test Files 223 passed (223)\nTests 3036 passed (3036)',
    'Test Files 224 passed (224)\nTests 3036 passed (3036)',
    'Test Files 226 passed (226)\nTests 3102 passed (3102)',
    'Test Files 225 passed (225)\nTests 3103 passed (3103)',
    'Test Files 226 passed (226)\nTests 3103 passed (3103)',
    'Test Files 226 passed (226)\nTests 3115 passed (3115)',
    'Test Files 225 passed (225)\nTests 3116 passed (3116)',
    'Test Files 226 passed (226)\nTests 3116 passed (3116)',
    'Test Files 228 passed (228)\nTests 3154 passed (3154)',
    'Test Files 228 passed (228)\nTests 3180 passed (3180)',
    'Test Files 228 passed (228)\nTests 3181 passed (3181)',
    'Test Files 228 passed (228)\nTests 3183 passed (3183)',
    'Test Files 227 passed (227)\nTests 3185 passed (3185)',
    'Test Files 228 passed (228)\nTests 3185 passed (3185)\n1 skipped',
    'Test Files 227 passed (227)\nTests 3170 passed (3170)',
    'Test Files 227 passed (227)\nTests 3155 passed (3155)',
    'Test Files 228 passed (228)\nTests 3155 passed (3155)',
    'Test Files 227 passed (227)\nTests 3159 passed (3159)',
    'Test Files 227 passed (227)\nTests 3157 passed (3157)',
    'Test Files 228 passed (228)\nTests 3156 passed (3156)',
    'Test Files 227 passed (227)\nTests 3160 passed (3160)',
    'Test Files 227 passed (227)\nTests 3181 passed (3181)',
    'Test Files 229 passed (229)\nTests 3163 passed (3163)',
    'Test Files 228 passed (228)\nTests 3163 passed (3163)',
    'Test Files 229 passed (229)\nTests 3162 passed (3162)',
    'Test Files 216 passed (216)\nTests 2704 passed (2704)',
    'Test Files 216 passed (216)\nTests 2703 passed (2703)',
    'Test Files 215 passed (215)\nTests 2709 passed (2709)',
    'Test Files 205 passed (205)\nTests 2663 passed (2663)',
    'Test Files 205 passed (205)\nTests 2156 passed (2156)',
    'Test Files 205 passed (205)\nTests 2173 passed (2173)',
    'Test Files 205 passed (205)\nTests 2185 passed (2185)',
    'Test Files 205 passed (205)\nTests 2192 passed (2192)',
    'Test Files 228 passed (228)\nTests 3181 passed (3181)\n1 skipped',
    'Test Files 204 passed (204)\nTests 2147 passed (2147)\n1 skipped',
    'Test Files 202 passed (202)\nTests 2123 passed (2123)',
    'Test Files 203 passed (203)\nTests 2123 passed (2123)\n1 skipped',
    'Test Files 167 passed (167)\nTests 1621 passed (1621)',
    'Test Files 167 passed (167)\nTests 1625 passed (1625)',
    'Test Files 167 passed (167)\nTests 1626 passed (1626)',
    'Test Files 167 passed (167)\nTests 1627 passed (1627)',
    'Test Files 167 passed (167)\nTests 1628 passed (1628)\n1 skipped',
    'Test Files 167 passed (167)\nTests 1623 passed (1623)', 'Test Files 159 passed (159)\nTests 1543 passed (1543)', 'Test Files 155 passed (155)\nTests 1519 passed (1519)', 'Test Files 155 passed (155)\nTests 1518 passed (1518)', 'Test Files 155 passed (155)\nTests 1517 passed (1517)', 'Test Files 155 passed (155)\nTests 1515 passed (1515)', 'Test Files 155 passed (155)\nTests 1513 passed (1513)', 'Test Files 155 passed (155)\nTests 1511 passed (1511)', 'Test Files 155 passed (155)\nTests 1504 passed (1504)', 'Test Files 155 passed (155)\nTests 1503 passed (1503)', 'Test Files 155 passed (155)\nTests 1504 passed (1504)\n1 skipped', 'Test Files 154 passed (154)\nTests 1499 passed (1499)', 'Test Files 155 passed (155)\nTests 1503 passed (1503)\n1 skipped', 'Test Files 153 passed (153)\nTests 1495 passed (1495)', 'Test Files 154 passed (154)\nTests 1499 passed (1499)\n1 skipped', 'Test Files 153 passed (153)\nTests 1494 passed (1494)', 'Test Files 153 passed (153)\nTests 1492 passed (1492)', 'Test Files 153 passed (153)\nTests 1490 passed (1490)', 'Test Files 153 passed (153)\nTests 1488 passed (1488)', 'Test Files 153 passed (153)\nTests 1486 passed (1486)', 'Test Files 151 passed (151)\nTests 1478 passed (1478)', 'Test Files 151 passed (151)\nTests 1476 passed (1476)', 'Test Files 150 passed (150)\nTests 1472 passed (1472)', 'Test Files 149 passed (149)\nTests 1436 passed (1436)', 'Test Files 149 passed (149)\nTests 1423 passed (1423)', 'Test Files 146 passed (146)\nTests 1392 passed (1392)', 'Test Files 145 passed (145)\nTests 1387 passed (1387)', 'Test Files 141 passed (141)\nTests 1247 passed (1247)', 'Test Files 86 passed (86)\nTests 940 passed (940)', 'Test Files 86 passed (86)\nTests 913 passed (913)', 'Test Files 86 passed (86)\nTests 899 passed (899)', 'Test Files 86 passed (86)\nTests 895 passed (895)', 'Test Files 86 passed (86)\nTests 887 passed (872)', 'Test Files 86 passed (86)\nTests 855 passed (855)', 'Test Files 84 passed (84)\nTests 781 passed (781)', 'Test Files 86 passed (86)\nTests 854 passed (854)', 'Test Files 86 passed (86)\nTests 780 passed (780)', 'Test Files 86 passed (86)\nTests 769 passed (769)', 'Test Files 86 passed (86)\nTests 767 passed (767)', 'Test Files 86 passed (86)\nTests 758 passed (758)', 'Test Files 86 passed (86)\nTests 750 passed (750)', 'Test Files 86 passed (86)\nTests 734 passed (734)', 'Test Files 86 passed (86)\nTests 717 passed (717)', 'Test Files 86 passed (86)\nTests 691 passed (691)', 'Test Files 80 passed (80)\nTests 595 passed (595)', 'Test Files 80 passed (80)\nTests 948 passed (948)', 'Tests 948 passed (948)', 'Test Files 153 passed (153)\nTests 1495 passed (1495)\n1 skipped']) receipt('unit', text, false)
})
test('browser receipt rejects partial totals, retries, skipped tests and errors', () => {
  for (const suffix of ['1 skipped', '(retry #1)', 'Error: incomplete']) receipt('browser', '1128 passed\n' + suffix, false)
  for (const text of ['498 passed', '495 passed', '492 passed', '489 passed', '456 passed', '447 passed', '444 passed', '441 passed', '423 passed', '420 passed', '408 passed', '411 passed', '414 passed', '417 passed', '495 passed\n1 skipped', '495 passed\n(retry #1)', '495 passed\nError: incomplete', '396 passed', '393 passed', '402 passed\n1 skipped', '402 passed\n(retry #1)', '402 passed\nError: incomplete', '387 passed', '384 passed', '381 passed', '378 passed', '12 passed', '62 passed', '282 passed', '294 passed', '300 passed', '303 passed', '351 passed', '366 passed', '369 passed', '372 passed', '375 passed', '387 passed\n1 skipped', '387 passed\n(retry #1)', '387 passed\nError: incomplete']) receipt('api-browser', text, false)
  for (const text of ['1200 passed', '1194 passed', '1179 passed', '1173 passed', '1167 passed', '1155 passed', '1152 passed', '1153 passed', '849 passed', '837 passed', '819 passed', '810 passed', '804 passed', '792 passed', '791 passed', '765 passed', '791 passed', '723 passed', '717 passed', '714 passed', '711 passed', '708 passed', '696 passed', '707 passed', '1200 passed\n(retry #1)', '1200 passed\n1 skipped', '1200 passed\nError: incomplete']) receipt('browser', text, false)
})


const runtimeWorkflow = () => parse(fs.readFileSync('.github/workflows/aws-private-runtime.yml', 'utf8'))
const runtimeSteps = () => runtimeWorkflow().jobs.runtime.steps
const runtimeStep = id => runtimeSteps().find(step => step.id === id)

test('runtime workflow keeps protected manual execution and account validation ordering', () => {
  const workflow = runtimeWorkflow(), job = workflow.jobs.runtime, steps = job.steps
  assert.deepEqual(Object.keys(workflow.on), ['workflow_dispatch'])
  assert.equal(job.needs, 'verify')
  assert.equal(job.environment, 'aws-test')
  assert.equal(job.if, "github.repository == 'LimYouSheng/FitfinityReact' && github.ref == 'refs/heads/main'")
  assert.equal(workflow.jobs.verify.uses, './.github/workflows/verify.yml')
  assert.ok(!job['continue-on-error'])
  assert.ok(steps.every(step => !step['continue-on-error']))
  const credentials = steps.find(step => step.id === 'credentials'), account = steps.find(step => step.id === 'account'), operation = steps.find(step => step.id === 'operation')
  assert.equal(credentials.uses, 'aws-actions/configure-aws-credentials@e3dd6a429d7300a6a4c196c26e071d42e0343502')
  assert.ok(!Object.hasOwn(credentials.with, 'allowed-account-ids'))
  assert.equal(credentials.with['role-to-assume'], '${{ vars.AWS_RUNTIME_ROLE_ARN }}')
  assert.equal(credentials.with['aws-region'], 'ap-southeast-1')
  assert.equal(account.env.RUNTIME_ACCOUNT, '${{ steps.credentials.outputs.aws-account-id }}')
  assert.equal(steps.indexOf(account), steps.indexOf(credentials) + 1)
  assert.equal(steps.indexOf(operation), steps.indexOf(account) + 1)
  assert.equal(operation.if, "success() && (inputs.mode == 'plan' || steps.account.outcome == 'success')")
})

for (const [account, expected] of [['', false], ['000000000000', false], ['418638389566', true]]) {
  test(`runtime account output check ${expected ? 'accepts' : 'rejects'} ${account || 'missing account'}`, () => {
    const step = runtimeStep('account')
    assert.ok(step, 'account check must exist')
    const result = spawnSync('/bin/bash', ['-e', '-u', '-o', 'pipefail', '-c', step.run], {
      env: { PATH: '', RUNTIME_ACCOUNT: account }, encoding: 'utf8',
    })
    assert.ifError(result.error)
    assert.equal(result.status === 0, expected)
    assert.equal(result.stdout, '')
  })
}

test('plan skips credential acquisition and account check; execution requires successful authentication', () => {
  const credentials = runtimeStep('credentials'), account = runtimeStep('account'), operation = runtimeStep('operation')
  assert.equal(credentials.if, "inputs.mode != 'plan'")
  assert.equal(account.if, "inputs.mode != 'plan'")
  assert.equal(operation.if, "success() && (inputs.mode == 'plan' || steps.account.outcome == 'success')")
  assert.ok(!operation.run.includes('aws '))
  assert.ok(operation.run.includes('--mode "$RUNTIME_MODE"'))
  assert.equal(operation.env.RUNTIME_MODE, '${{ inputs.mode }}')
  // The actual operator's offline-plan test separately refuses every subprocess call.
})

test('authentication failure retains only allowlisted workflow diagnostics, never recovery state', () => {
  const diagnostic = runtimeStep('diagnostic'), steps = runtimeSteps()
  assert.equal(diagnostic.if, 'always()')
  assert.deepEqual(diagnostic.env, {
    AUTH_OUTCOME: '${{ steps.credentials.outcome }}',
    ACCOUNT_OUTCOME: '${{ steps.account.outcome }}',
    OPERATION_OUTCOME: '${{ steps.operation.outcome }}',
    RUNTIME_MODE: '${{ inputs.mode }}',
  })
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'fitfinity-workflow-diagnostic-'))
  try {
    const result = spawnSync('bash', ['-e', '-u', '-o', 'pipefail', '-c', diagnostic.run], {
      env: { ...process.env, RUNNER_TEMP: folder, AUTH_OUTCOME: 'failure', ACCOUNT_OUTCOME: 'skipped', OPERATION_OUTCOME: 'skipped', RUNTIME_MODE: 'collect', AWS_SECRET_ACCESS_KEY: 'must-not-appear', ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'must-not-appear' }, encoding: 'utf8',
    })
    assert.equal(result.status, 0, result.stderr)
    assert.deepEqual(fs.readdirSync(folder), ['private-runtime-workflow-diagnostic.json'])
    const data = JSON.parse(fs.readFileSync(path.join(folder, 'private-runtime-workflow-diagnostic.json'), 'utf8'))
    assert.deepEqual(data, { kind: 'workflow-diagnostic', mode: 'collect', authentication: 'failure', account_check: 'skipped', operation: 'skipped' })
    assert.equal(result.stdout, '')
    const upload = steps.find(step => step.name === 'Preserve workflow diagnostics')
    assert.equal(upload.if, 'always()')
    assert.equal(upload.with['if-no-files-found'], 'error')
    assert.equal(upload.with.path, '${{ runner.temp }}/private-runtime-workflow-diagnostic.json')
    assert.ok(upload.with.name.startsWith('fitfinity-runtime-diagnostic-'))
    const state = steps.find(step => step.name === 'Preserve operation state and partial evidence')
    assert.equal(state.if, "always() && steps.operation.outcome != 'skipped' && steps.operation.outcome != ''")
    assert.equal(state.with['if-no-files-found'], 'error')
    assert.ok(!state.with.path.includes('diagnostic'))
  } finally { fs.rmSync(folder, { recursive: true, force: true }) }
})

const hostingWorkflow = () => parse(fs.readFileSync('.github/workflows/aws-test-hosting.yml', 'utf8'))
test('hosting workflow preserves separate protected manual authority and complete gates', () => {
  const workflow = hostingWorkflow(), job = workflow.jobs.hosting
  assert.deepEqual(Object.keys(workflow.on), ['workflow_dispatch'])
  assert.equal(workflow.jobs.verify.uses, './.github/workflows/verify.yml')
  assert.equal(job.needs, 'verify')
  assert.equal(job.environment, 'aws-test')
  assert.match(job.if, /github.ref == 'refs\/heads\/main'/)
  assert.equal(workflow.concurrency.group, 'fitfinity-aws-test')
  assert.equal(workflow.concurrency['cancel-in-progress'], false)
  const credentials = job.steps.find(step => step.id === 'credentials')
  assert.equal(credentials.with['role-to-assume'], '${{ vars.AWS_HOSTING_ROLE_ARN }}')
  assert.equal(credentials.uses, 'aws-actions/configure-aws-credentials@e3dd6a429d7300a6a4c196c26e071d42e0343502')
  const operation = job.steps.find(step => step.id === 'operation')
  assert.match(operation.if, /steps.account.outcome == 'success'/)
  assert.match(operation.run, /--release-run "\$RELEASE_RUN"/)
  assert.match(operation.run, /--review-token "\$REVIEW_TOKEN"/)
  assert.match(operation.run, /--resume-run "\$RESUME_RUN"/)
  assert.doesNotMatch(operation.run, /npm|hosting_frontend/)
})
test('hosting release builds API artifact without AWS authority and retains immutable bytes', () => {
  const workflow = hostingWorkflow(), release = workflow.jobs.release
  assert.equal(release.needs, 'verify')
  assert.match(release.if, /inputs.mode == 'release'/)
  assert.equal(release.permissions['id-token'], undefined)
  assert(release.steps.some(step => step.run?.includes('hosting_frontend.py')))
  const upload = release.steps.find(step => step.with?.name === 'fitfinity-hosting-release-${{ github.run_id }}-${{ github.run_attempt }}')
  assert.equal(upload.with['if-no-files-found'], 'error')
  assert.equal(upload.with.path, '${{ runner.temp }}/hosting-release/artifact/*')
  const state = workflow.jobs.hosting.steps.find(step => step.name === 'Preserve operation state and partial evidence')
  assert.match(state.if, /^always\(\)/)
  assert.equal(state.with['if-no-files-found'], 'error')
})

test('tablet API failure capture retains the trace, DOM and screenshot without changing device profiles', async () => {
  const { default: api } = await import('../playwright.api.config.js')
  const { default: master } = await import('../playwright.master.config.js')
  const { default: frontend } = await import('../playwright.config.js')
  assert.deepEqual(api.projects.map(project => project.name), API_BROWSER_PROJECTS)
  assert.equal(api.use.trace, 'retain-on-failure')
  for (const project of api.projects) {
    const original = frontend.projects.find(item => item.name === project.name)
    if (project.name !== 'tablet') assert.deepEqual(project, original)
    else {
      assert.deepEqual(project.use, {
        ...original.use,
        trace: { mode: 'retain-on-failure', screenshots: false, snapshots: true, sources: true },
        screenshot: 'only-on-failure',
      })
      assert.deepEqual(master.projects.find(item => item.name === 'tablet'), original)
      assert.equal(master.use.trace, 'retain-on-failure')
    }
  }
})

// Independent of both the app's menus and the test's route table. A matching
// total and identical device lists can still hide a lost journey on all three.
function checkStaffNavigation(suites) {
  const expected = [
    ...Object.entries({
      owner: ['sessions', 'clients', 'trainers', 'packages', 'exercises', 'content', 'remuneration', 'messages', 'owner-profile', 'admins'],
      admin: ['sessions', 'clients', 'trainers', 'packages', 'exercises', 'content', 'remuneration', 'messages', 'account'],
      trainer: ['sessions', 'clients', 'remuneration', 'messages', 'my-profile'],
    }).flatMap(([role, routes]) => [
      ...routes.map(route => role + ' ' + route + ' supports chevron, swipe and native Forward'),
      role + ' swipes from Change Password back to the right profile',
    ]),
    'Admin without pay access can still reach Profile and Messages',
    'unsaved content swipe preserves the draft on Stay and exits once on Leave',
    ...['content', 'packages', 'exercises'].map(route => route + ' creation Cancel restores its list without a history loop'),
    ...['owner', 'trainer'].map(role => role + ' pay history restores the completed group, session and amounts across reload, Back and Forward'),
    'client history restores page two and the search after a real session refresh during swipe',
    'swiping out of a nested client restores Assigned Clients and the trainer search',
    'renewal swipe closes the message first and restores the chosen calendar month',
    'calendar swipe closes the day first and session Back restores that booked day',
    'Owner changes client profile sections and cancels an unsaved edit',
    'Owner changes Trainer profile sections and sees the assigned client',
    'Trainer uses personal profile sections and finds the assigned client in Clients',
  ].sort()
  checkDeviceTitles(suites, 'navigation.spec.js', expected)
  checkDeviceTitles(suites, 'staff-shell.spec.js', [
    'drawer locks a client profile, restores scroll and releases on resize',
    'sidebar categories start closed and expand one at a time',
    'sidebar links remain usable across the drawer breakpoint',
    'sidebar tracks Messages and resets its groups on Trainer sign-in',
    'keyboard expands categories and skips collapsed links in both directions',
    'a delayed logo cannot shift the sidebar during a click',
    'Owner profile uses stored details and returns to Clients exactly once',
    'content and unknown routes preserve Owner profile restrictions after a Trainer signs in',
  ].sort())
}

function checkAdminAccounts(suites) {
  checkDeviceTitles(suites, 'admin-accounts.spec.js', [
    'invited Admin creates a Trainer at default rates without pay or Admin access',
    'Admin creation validates fields and preserves edits through Back and Stay until Leave',
    'Trainer cannot open either Admin creation address or read the Admin directory',
    'invited Admin reloads My Profile and goes Back to the same Trainer',
    'Admin creation without randomUUID stores one active account across reload',
    'Admin creation locates the new namesake on page two in row six',
  ].sort())
}

function checkClientForms(suites) {
  checkDeviceTitles(suites, 'onboarding-saves.spec.js', [
    'Owner saves twelve Monday visits at the edited time with a read confirmation and an unread Trainer assignment',
    'Cancelling the confirmation keeps review intact and the next confirmation saves one client',
    'Correcting a blank name on review retains the original Trainer and remarks on save',
    'Replacing an unavailable Sunday with Wednesday on review saves all 24 visits on the corrected days',
    'A later overlap excludes one Trainer and saving the other immediately closes the last matching slot',
  ].sort())
  checkDeviceTitles(suites, 'onboarding-matching.spec.js', [
    'Owner removes and restores availability without losing the package, date, client or remarks',
    'Changing to 24 sessions requires a second day and removes the Monday-only Trainer',
    'No Sunday match blocks review until the Owner replaces that time with Monday',
    'Client review shows the entered details, chosen Trainer and four Edit actions before any save',
  ].sort())
  checkDeviceTitles(suites, 'onboarding-drafts.spec.js', [
    'Owner checks client required fields, package date and missing availability before matching',
    'Client fields, birthday calendar and time controls fit through rotation and installed tablet portrait',
    'Client creation scrolls both ways in a short viewport without changing styles',
    'Client creation keeps entered details on Stay and returns to Clients on Leave',
    'Owner opens Add Client from the dashboard and closes back to the same greeting',
    'Trainer without client creation has no dashboard shortcut or Add Trainer route',
  ].sort())
}

function checkTrainerOnboarding(suites) {
  checkDeviceTitles(suites, 'trainer-replacements.spec.js', [
    'Owner can scroll through ten Trainer replacements and leave without moving a booking',
    'Owner assigns only free replacements and deactivation closes the linked Trainer session',
  ].sort())
  checkDeviceTitles(suites, 'connected-trainer.spec.js', [
    'New Trainer automatically matches a client before first sign-in and sees the assigned package after enrolment',
  ])
  checkDeviceTitles(suites, 'trainer-drafts.spec.js', [
    'Owner checks Trainer required fields, qualification rows and default rates before submission',
    'Trainer availability removal and Back preserve rates, identity and permissions',
    'Trainer availability rejects overlap and pending days while keeping full time controls',
    'Trainer creation protects touches and returns to Trainers only after Leave',
    'Trainer review requires a valid email before returning from General Information',
    'Trainer review keeps permissions and both days after resolving pending availability',
    'Trainer review wraps long qualifications and keeps the full text after Stay',
  ].sort())
  checkDeviceTitles(suites, 'trainer-creation.spec.js', [
    'Owner cancels Trainer confirmation and saves exactly one invitation on the next confirmation',
    'Owner saves Trainer details and only the invited Trainer receives an unread welcome',
    'Duplicate Trainer email is rejected without a write and the corrected draft saves once',
    'Trainer review edits persist the final rates and permissions only after confirmation',
  ].sort())
}

function checkFrontendNavigation(suites) {
  checkDeviceTitles(suites, 'm3-client-onboarding.spec.js', [
    'M3 Add Client shows only the current section, labels required fields and validates Continue',
    'M3 Add Client reset clears only availability and matching, then rematching works again',
    'M3 owner creates a once-weekly 12-session / 90-day client through the service boundary',
    'M3 Add Client keeps Client name clear of Client type and uses compact action buttons',
    'M3 current section scrolls without CSS overrides on desktop and mobile WebKit',
    'M3 Couple requires both names and creates one account with two people and 24 sessions',
    'M3 editing earlier scheduling choices clears stale matches and revalidates the cadence',
    'M3 final confirmation can be cancelled without creating records and then retried',
    'M3 cancel uses the existing unsaved-edit guard without losing the draft when staying',
    'M3 automatic matching shows the dropdown and a recoverable no-results state without another button',
    'booking-aware onboarding excludes occupied package dates and reserves a new client slot immediately',
    'M3 owner dashboard Add Client quick action opens the canonical form and returns to the dashboard',
    'M3 trainer has no owner dashboard quick action or trainer-creation route',
    'M3 client summary displays all entered information and section-specific Edit links before saving',
    'M3 client summary quick edit validates the selected section and returns directly with all other values retained',
    'M3 client summary scheduling edit revalidates availability and matching instead of saving stale choices',
    'M3 Couple summary shows both people and the saved profile isolates their completed forms',
  ].sort())
  checkDeviceTitles(suites, 'trainer-deactivation.spec.js', [
    'trainer reassignment dropdown waits for release and permits scrolling from the field',
    'trainer deactivation offers free replacements only and saves the chosen assignment',
  ].sort())
  checkDeviceTitles(suites, 'm3-trainer-onboarding.spec.js', [
    'M3 Add Trainer shows one validated section, required fields and default rates',
    'M3 owner creates a trainer with rates, phone, availability, controls, identity and routed messages',
    'M3 trainer reset and Back preserve other sections, rates and controls without saving',
    'M3 trainer availability blocks overlaps and pending days and retains compact controls',
    'M3 trainer confirmation can be cancelled and retried without duplicate records',
    'M3 duplicate trainer email leaves the draft recoverable and writes nothing until corrected',
    'M3 trainer Cancel uses the existing unsaved-edit guard and returns to Trainers',
    'M3 a newly created Trainer matches automatically and sees the assigned client after sign-in',
    'M3 trainer summary shows all sections and saves the reviewed rate and approval quick edits once',
    'M3 trainer summary General Information edit cannot return with an invalid required email',
    'M3 trainer summary availability quick edit checks pending blocks and preserves the other draft sections',
    'M3 long form summary wraps without overflow and Cancel retains the whole draft when staying',
  ].sort())
  checkDeviceTitles(suites, 'admin-access.spec.js', [
    'Owner creates Admin through System and the Admin cannot open rates or remuneration',
    'Admin popup validates required fields and preserves the draft on browser Back until Close',
    'Trainer cannot reach Admin creation by a direct URL',
    'A created Admin can open My Profile, reload it and go Back to the previous page',
    'HTTP-preview capabilities allow Admin creation without randomUUID or a stuck submit button',
    'Live-mode Owner creation uses the authenticated API and preserves the same account after reload',
    'An interrupted invitation resolves from its receipt without another account or invitation',
    'An interrupted invitation keeps the form fixed and retries the same request without another account',
    'Live Admin opens trainer and package directories with rates absent and creation unavailable',
    'A delayed old-session expiry preserves a newer Owner login and its new Admin draft',
    'An Admin draft cannot cross a replacement session discovered at submit',
    'Admin creation waits on Confirm and returns without a receipt dialog',
    'Admin creation opens page two and outlines row six even with a duplicate name',
  ].sort())
  checkDeviceTitles(suites, 'm3-profile-navigation.spec.js', [
    'M3 client profile menu names the active section and respects cancelled edits',
    'M3 owner trainer menu reflects each selection and retains Assigned Clients',
    'M3 trainer uses Clients and the profile menu reflects the remaining sections',
  ].sort())
  checkDeviceTitles(suites, 'm4-sidebar-sections.spec.js', [
    'M4 hamburger locks background scrolling, restores its position and releases on desktop resize',
    'M4 sidebar sections start collapsed and allow only one expanded category on every layout',
    'M4 crossing the hamburger boundary keeps links accessible and restores collapsed sidebar sections',
    'M4 destination navigation reveals its section and account changes start with the correct collapsed menu',
    'M4 collapsed links leave Tab order and section buttons respond to Enter and Space',
    'M4 a loading logo cannot move a sidebar target during a click',
  ].sort())
  checkDeviceTitles(suites, 'm4-staff-acceptance.spec.js', [
    'M4 owner profile uses stored account details and preserves native Back',
    'M4 content is available, unknown routes are explicit and owner profile is scoped',
  ].sort())
}

function checkDeviceTitles(suites, file, expected) {
  // Keyboard and delayed-image scenarios have their own context settings.
  function collect(suite) {
    return [...(suite.specs ?? []), ...(suite.suites ?? []).flatMap(collect)]
  }
  const specs = suites.filter(suite => suite.file === file).flatMap(collect)
  for (const project of API_BROWSER_PROJECTS) {
    const titles = specs.filter(spec => spec.tests.some(test => test.projectId === project)).map(spec => spec.title)
    assert.deepEqual(titles.sort(), expected, project + ' staff scenarios in ' + file)
  }
}

for (const [config, expected] of [['playwright.config.js', BROWSER_CASES], ['playwright.api.config.js', API_BROWSER_CASES]]) test(`declared ${config} inventory matches actual Playwright discovery`, () => {
  // Collect real case identities without starting browsers, providers or databases.
  const result = spawnSync(process.execPath, ['node_modules/@playwright/test/cli.js', 'test', `--config=${config}`, '--list', '--reporter=json'], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 })
  assert.equal(result.status, 0, result.stderr)
  const discovery = JSON.parse(result.stdout)
  const inventory = discoveredCases(discovery, API_BROWSER_PROJECTS)
  assert.equal(inventory.size, expected)
  if (config === 'playwright.config.js') checkFrontendNavigation(discovery.suites)
  else {
    checkStaffNavigation(discovery.suites)
    checkAdminAccounts(discovery.suites)
    checkTrainerOnboarding(discovery.suites)
    checkClientForms(discovery.suites)
    const seen = new Set()
    for (const shard of API_BROWSER_SHARDS) for (const project of API_BROWSER_PROJECTS) {
      const workers = apiBrowserWorkers(shard, project)
      const selected = spawnSync(process.execPath, ['node_modules/@playwright/test/cli.js', 'test', `--config=${config}`, '--list', `--project=${project}`, `--workers=${workers}`, `--shard=${shard}/${API_BROWSER_SHARDS.length}`, '--reporter=json'], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 })
      assert.equal(selected.status, 0, selected.stderr)
      const report = JSON.parse(selected.stdout)
      assert.equal(report.config.workers, workers)
      const actual = discoveredCases(report)
      const profiles = new Set([...actual.values()].map(item => item.projectId))
      assert.deepEqual(profiles, new Set([project]))
      for (const key of actual.keys()) {
        assert.ok(inventory.has(key) && !seen.has(key), 'each original case belongs to exactly one shard')
        seen.add(key)
      }
    }
    assert.equal(seen.size, expected)
  }
})

function shardFixture(count = 756) {
  const specs = Array.from({ length: count }, (_, index) => {
    const scenario = Math.floor(index / 3)
    return {
      id: `case-${index}`, file: 'workflow.spec.js', line: scenario + 1, column: 1, title: `Case ${scenario}`,
      tests: [{ projectId: ['desktop-chromium', 'phone', 'tablet'][index % 3], expectedStatus: 'passed', status: 'expected',
        results: [{ status: 'passed', retry: 0, errors: [] }] }],
    }
  })
  const report = (items, current) => ({ errors: [], config: { shard: current ? { current, total: API_BROWSER_SHARDS.length } : null, workers: 2,
    workersByProject: { 'desktop-chromium': 2, phone: 2, tablet: [1, 2, 5].includes(current) ? 1 : 2 },
    projects: [{ retries: 0, repeatEach: 1 }] }, suites: [{ title: 'workflow.spec.js', specs: items }], stats: { expected: items.length, unexpected: 0, flaky: 0, skipped: 0, duration: 1 } })
  return { inventory: report(specs), reports: API_BROWSER_SHARDS.map((current, index) => report(structuredClone(specs.slice(Math.floor(index * count / API_BROWSER_SHARDS.length), Math.floor(current * count / API_BROWSER_SHARDS.length))), current)) }
}

test('master requires the exact stateful walkthrough once on every device', () => {
  const { inventory } = shardFixture(3)
  inventory.config.workers = 1
  for (const spec of inventory.suites[0].specs) {
    spec.tests[0].results[0].steps = checkpoints.map(title => ({ title }))
    spec.file = 'master.walkthrough.js'
    spec.title = 'Owner and Trainer complete one stateful client journey'
  }
  assert.equal(verifyMaster(inventory), 3)
  for (const corrupt of [
    rows => rows.pop(),
    rows => { rows[0].title = 'other' },
    rows => { rows[0].tests[0].results[0].steps.pop() },
    rows => { rows[0].tests[0].results[0].steps = checkpoints.filter(title => title !== 'Trainer checks the unfiltered exercise library, selects a result and saves the plan').map(title => ({ title })) },
    rows => { rows[0].tests[0].results[0].steps.reverse() },
    rows => { rows[0].tests[0].results[0].steps[2].error = { message: 'failed' } },
    rows => { rows[0].tests[0].projectId = 'phone' },
    rows => { rows[0].tests[0].results[0].retry = 1 },
    rows => { rows[0].tests[0].results[0].status = 'skipped' },
    rows => { rows[0].tests[0].results = [] },
  ]) {
    const changed = structuredClone(inventory)
    corrupt(changed.suites[0].specs)
    assert.throws(() => verifyMaster(changed))
  }
})

function deviceReports(report) {
  return API_BROWSER_PROJECTS.map(project => {
    const result = structuredClone(report)
    result.config.workers = report.config.workersByProject[project]
    delete result.config.workersByProject
    result.suites[0].specs = result.suites[0].specs.filter(spec => spec.tests[0].projectId === project)
    result.stats.expected = result.suites[0].specs.length
    return result
  })
}

function checkShardWrapper(number, outcome) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'fitfinity-shard-wrapper-'))
  try {
    const shard = shardFixture().reports[number - 1]
    const reports = deviceReports(shard)
    const fixtures = path.join(folder, 'fixtures.json'), calls = path.join(folder, 'calls.jsonl'), output = path.join(folder, 'combined.json')
    fs.writeFileSync(fixtures, JSON.stringify(Object.fromEntries(API_BROWSER_PROJECTS.map((name, index) => [name, reports[index]]))))
    const prelude = `#!${process.execPath}\nconst fs = require('node:fs'); const args = process.argv.slice(2); fs.appendFileSync(process.env.SHARD_CALLS, JSON.stringify([require('node:path').basename(process.argv[1]), args]) + '\\n');\n`
    fs.writeFileSync(path.join(folder, 'docker'), prelude, { mode: 0o755 })
    fs.writeFileSync(path.join(folder, 'npx'), prelude + `
const project = args.find(arg => arg.startsWith('--project=')).slice(10);
const report = JSON.parse(fs.readFileSync(process.env.SHARD_FIXTURES))[project];
if (project === 'phone' && process.env.SHARD_OUTCOME === 'missing') process.exit(1);
if (project === 'phone' && process.env.SHARD_OUTCOME === 'failed') {
  report.suites[0].specs[0].tests[0].results[0].status = 'failed'; report.stats.expected--; report.stats.unexpected++;
}
fs.writeFileSync(process.env.PLAYWRIGHT_JSON_OUTPUT_FILE, JSON.stringify(report));
if (project === 'phone' && process.env.SHARD_OUTCOME === 'failed') process.exit(1);
`, { mode: 0o755 })
    const portal = path.join(folder, 'portal')
    fs.mkdirSync(portal)
    prepareApiFixture(portal)
    const run = spawnSync(process.execPath, [path.join(portal, 'scripts/verify-api-browser.mjs'), `--shard=${number}/5`, '--reporter=list,json'], {
      encoding: 'utf8', env: { ...process.env, PATH: `${folder}${path.delimiter}${process.env.PATH}`, FITFINITY_BROWSER_RUNNER_IMAGE: '',
        FITFINITY_BROWSER_BACKEND_IMAGE: 'synthetic-test-only', SHARD_CALLS: calls, SHARD_FIXTURES: fixtures, SHARD_OUTCOME: outcome, PLAYWRIGHT_JSON_OUTPUT_FILE: output },
    })
    assert.equal(run.status, outcome === 'passed' ? 0 : 1, run.stderr)
    const commands = fs.readFileSync(calls, 'utf8').trim().split('\n').map(line => JSON.parse(line))
    const browsers = commands.filter(([name]) => name === 'npx').map(([, args]) => args)
    assert.deepEqual(browsers.map(args => args.find(arg => arg.startsWith('--project='))), (outcome === 'missing' ? API_BROWSER_PROJECTS.slice(0, 2) : API_BROWSER_PROJECTS).map(name => `--project=${name}`))
    assert.ok(browsers.every(args => args.includes(`--shard=${number}/5`)))
    assert.deepEqual(browsers.map(args => args.find(arg => arg.startsWith('--workers='))),
      outcome === 'missing' ? ['--workers=2', '--workers=2'] : ['--workers=2', '--workers=2', '--workers=1'])
    assert.equal(commands.filter(([name, args]) => name === 'docker' && args.includes('up')).length, 1)
    assert.ok(commands.at(-1)[1].includes('down'), 'owned backend cleanup must execute')
    if (outcome === 'missing') assert.equal(fs.existsSync(output), false)
    else {
      const combined = JSON.parse(fs.readFileSync(output, 'utf8'))
      assert.deepEqual(new Set(discoveredCases(combined).keys()), new Set(discoveredCases(shard).keys()))
      assert.equal(combined.stats.unexpected, outcome === 'failed' ? 1 : 0)
    }
  } finally { fs.rmSync(folder, { recursive: true, force: true }) }
}

for (const outcome of ['passed', 'failed', 'missing']) test(`API shard wrapper executes all devices and preserves ${outcome} evidence`, () => {
  checkShardWrapper(1, outcome)
})
test('client onboarding shard runs all devices with a single tablet worker', () => {
  checkShardWrapper(2, 'passed')
})
test('final API shard wrapper runs all three devices and collects the fifth report', () => {
  checkShardWrapper(5, 'passed')
})

test('each device partition requires its designated concurrency in discovery and receipts', () => {
  assert.deepEqual(API_BROWSER_SHARDS, [1, 2, 3, 4, 5])
  for (const report of shardFixture().reports) {
    const { current } = report.config.shard
    for (const project of API_BROWSER_PROJECTS) {
      const expected = report.config.workersByProject[project]
      assert.equal(apiBrowserWorkers(current, project), expected)
      const devices = deviceReports(report)
      devices.find(d => d.suites[0].specs[0].tests[0].projectId === project).config.workers = expected === 1 ? 2 : 1
      assert.throws(() => mergeApiProjectReports(devices), /device execution settings changed/)
    }
  }
})

test('per-device partitions retain every original case in the final shard aggregate', () => {
  const { inventory, reports } = shardFixture()
  const combined = reports.map(report => mergeApiProjectReports(deviceReports(report).reverse()))
  assert.equal(verifyApiShards(inventory, combined, 'success'), API_BROWSER_CASES)
})
test('device merging preserves a failed result for aggregate rejection', () => {
  const { inventory, reports } = shardFixture(), devices = deviceReports(reports[0])
  devices[0].suites[0].specs[0].tests[0].results[0].status = 'failed'
  devices[0].stats.expected--; devices[0].stats.unexpected++
  reports[0] = mergeApiProjectReports(devices)
  assert.equal(reports[0].stats.unexpected, 1)
  assert.throws(() => verifyApiShards(inventory, reports, 'success'), /failed shard statistics/)
})
for (const [name, mutate] of [
  ['missing device', reports => reports.pop()],
  ['duplicate device', reports => { reports[1] = structuredClone(reports[0]) }],
  ['wrong shard', reports => { reports[1].config.shard.current = 2 }],
  ['concurrent first tablet partition', reports => { reports[2].config.workers = 2 }],
  ['serial first phone partition', reports => { reports[1].config.workers = 1 }],
  ['changed workers', reports => { reports[1].config.workers = 4 }],
  ['missing cases', reports => { reports[1].suites[0].specs.pop() }],
  ['runner error', reports => { reports[1].errors.push({ message: 'worker failed' }) }],
]) test(`device report merger rejects ${name}`, () => {
  const firstShard = shardFixture().reports[0]
    const reports = deviceReports(firstShard); mutate(reports)
  assert.throws(() => mergeApiProjectReports(reports), /API browser shards:/)
})

test('complete complementary shard identities pass regardless of report order', () => {
  const { inventory, reports } = shardFixture()
  assert.equal(verifyApiShards(inventory, reports.reverse(), 'success'), 756)
})
test('matching discovery and shard receipts for the old API inventory fail', () => {
  for (const oldTotal of [498, 504, 600, 618, 627, 651, 669, 690, 702, 705, 711, 729, 741]) {
    const { inventory, reports } = shardFixture(oldTotal)
    assert.throws(() => verifyApiShards(inventory, reports, 'success'), /full inventory must contain exactly 756 cases/)
  }
})
for (const [name, mutate] of [
  ['a lost tablet case replaced by a desktop case in both discovery and results', data => {
    for (const report of [data.inventory, data.reports[0]]) {
      report.suites[0].specs[2].tests[0].projectId = 'desktop-chromium'
    }
  }],
  ['a tablet-only substitution even with equal per-project counts', data => {
    for (const report of [data.inventory, data.reports[0]]) report.suites[0].specs[2].title = 'different scenario'
  }],
  ['missing shard', data => data.reports.pop()],
  ['previous four-shard declaration', data => { data.reports[0].config.shard.total = 4 }],
  ['old shard total', data => { data.reports[0].config.shard.total = 3 }],
  ['duplicate shard', data => { data.reports[1].config.shard.current = 1 }],
  ['missing case', data => { data.reports[1].suites[0].specs.pop(); data.reports[1].stats.expected-- }],
  ['duplicate substituted case with unchanged total', data => { data.reports[1].suites[0].specs[0] = structuredClone(data.reports[0].suites[0].specs[0]) }],
  ['foreign substituted identity', data => { data.reports[0].suites[0].specs[0].id = 'foreign' }],
  ['retry', data => { data.reports[0].suites[0].specs[0].tests[0].results[0].retry = 1 }],
  ['multiple attempts', data => { data.reports[0].suites[0].specs[0].tests[0].results.push({ status: 'passed', retry: 1, errors: [] }) }],
  ['skipped case', data => { data.reports[0].suites[0].specs[0].tests[0].results[0].status = 'skipped' }],
  ['expected failure', data => { data.reports[0].suites[0].specs[0].tests[0].expectedStatus = 'failed' }],
  ['failed case', data => { data.reports[0].suites[0].specs[0].tests[0].results[0].status = 'failed' }],
  ['runner error', data => { data.reports[0].errors.push({ message: 'teardown failure' }) }],
  ['incomplete summary', data => { data.reports[0].stats.expected-- }],
  ['missing device worker counts', data => { delete data.reports[0].config.workersByProject }],
  ['concurrent first tablet partition', data => { data.reports[0].config.workersByProject.tablet = 2 }],
  ['concurrent fifth tablet partition', data => { data.reports[4].config.workersByProject.tablet = 2 }],
  ['serial fourth tablet partition', data => { data.reports[3].config.workersByProject.tablet = 1 }],
  ['concurrent second tablet partition', data => { data.reports[1].config.workersByProject.tablet = 2 }],
  ['serial third tablet partition', data => { data.reports[2].config.workersByProject.tablet = 1 }],
  ['changed workers', data => { data.reports[0].config.workers = 4 }],
  ['changed retries', data => { data.reports[0].config.projects[0].retries = 1 }],
  ['partial discovery', data => { data.inventory.suites[0].specs.pop() }],
]) test(`aggregate rejects ${name}`, () => {
  const data = shardFixture(); mutate(data)
  assert.throws(() => verifyApiShards(data.inventory, data.reports, 'success'), /API browser shards:/)
})
for (const outcome of ['failure', 'cancelled', 'skipped', undefined]) test(`aggregate rejects ${outcome} shard job despite passing reports`, () => {
  const { inventory, reports } = shardFixture()
  assert.throws(() => verifyApiShards(inventory, reports, outcome), /all shard jobs must succeed/)
})


// Exercise the actual parser, parallel selection and file commit without public network in quality CI.
function prepareAptFixture(file, suites, outcomes) {
  const harness = [
    'from pathlib import Path',
    'import json, runpy, sys',
    "apt = runpy.run_path('scripts/prepare-browser-apt.py')",
    'def probe(origin, actual):',
    '    assert actual == json.loads(sys.argv[2])',
    "    return json.loads(sys.argv[3])[apt['ARCHIVES'].index(origin)]",
    "apt['prepare'](Path(sys.argv[1]), lambda suites: apt['select_archive'](suites, probe))",
  ].join('\n')
  return spawnSync('python3', ['-c', harness, file, JSON.stringify(suites), JSON.stringify(outcomes)], { encoding: 'utf8' })
}

for (const source of ['http://azure.archive.ubuntu.com/ubuntu/', 'https://azure.archive.ubuntu.com/ubuntu/', 'mirror+file:/etc/apt/apt-mirrors.txt', 'https://us.archive.ubuntu.com/ubuntu/', 'https://archive.ubuntu.com/ubuntu/', 'previous managed list']) test(`Ubuntu mirror selection preserves signed suites from ${source}`, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fitfinity-apt-'))
  try {
    const file = path.join(dir, 'ubuntu.sources')
    const uri = source === 'previous managed list' ? `mirror+file:${fs.realpathSync(dir)}/fitfinity-browser-archives.mirrors` : source
    const securitySource = uri.startsWith('mirror+file:') ? uri : 'http://security.ubuntu.com/ubuntu/'
    const input = `Types: deb\nURIs: ${uri}\nSuites: noble noble-updates noble-backports\nComponents: main universe restricted multiverse\nSigned-By: /usr/share/keyrings/ubuntu-archive-keyring.gpg\n\nTypes: deb\nURIs: ${securitySource}\nSuites: noble-security\nComponents: main\nSigned-By: /usr/share/keyrings/ubuntu-archive-keyring.gpg\n`
    fs.writeFileSync(file, input)
    const suites = ['noble', 'noble-backports', ...(securitySource === uri ? ['noble-security'] : []), 'noble-updates']
    const unavailable = prepareAptFixture(file, suites, ['timeout', 'bad signature', 'bad index'])
    assert.equal(unavailable.status, 1)
    assert.match(unavailable.stderr, /No reviewed Ubuntu archive passed/)
    assert.equal(fs.readFileSync(file, 'utf8'), input)
    const result = prepareAptFixture(file, suites, ['timeout', 'ready', 'ready'])
    assert.equal(result.status, 0, result.stderr)
    const expected = input.replaceAll(uri, 'https://mirrors.edge.kernel.org/ubuntu/')
    assert.equal(fs.readFileSync(file, 'utf8'), expected)
    const again = prepareAptFixture(file, suites, ['timeout', 'ready', 'ready'])
    assert.equal(again.status, 0, again.stderr)
    assert.equal(fs.readFileSync(file, 'utf8'), expected)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})
test('Ubuntu archive probes require every signed suite and its verified package index', () => {
  const result = spawnSync('python3', ['scripts/test-browser-apt.py'], { encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr)
})
test('unexpected Ubuntu source format is rejected without modifying repositories', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fitfinity-apt-'))
  try {
    const file = path.join(dir, 'ubuntu.sources')
    for (const input of [
      'URIs: https://unreviewed.example/ubuntu/\nSigned-By: /keyring.gpg\n',
      'URIs: mirror+file:/tmp/other.mirrors\nSigned-By: /keyring.gpg\n',
      'URIs: https://secret-user:secret-password@unreviewed.example/private-token?secret-query=1\n',
      ...['https://unreviewed.example/ubuntu/', 'https://archive.ubuntu.com.evil.example/ubuntu/', 'https://evil.example/archive.ubuntu.com/ubuntu/', 'https://archive.ubuntu.com@evil.example/ubuntu/', 'https://archive.ubuntu.com/ubuntu/?redirect=evil', 'https://archive.ubuntu.com:444/ubuntu/'].map(uri => `URIs: https://archive.ubuntu.com/ubuntu/\nSigned-By: /keyring.gpg\n\nURIs: ${uri}\nSigned-By: /keyring.gpg\n`),
      'URIs: https://archive.ubuntu.com/ubuntu/\n https://unreviewed.example/ubuntu/\n',
      'URIs: https://archive.ubuntu.com/ubuntu/\n\nURIs:https://unreviewed.example/ubuntu/\n',
      'URIs: https://archive.ubuntu.com/ubuntu/\n# comment\n https://unreviewed.example/ubuntu/\n',
    ]) {
      fs.writeFileSync(file, input)
      const result = spawnSync('python3', ['scripts/prepare-browser-apt.py', file], { encoding: 'utf8' })
      assert.notEqual(result.status, 0)
      assert.match(result.stderr, /Unexpected Ubuntu source layout/)
      assert.doesNotMatch(result.stderr, /secret-user|secret-password|private-token|secret-query/)
      assert.equal(fs.readFileSync(file, 'utf8'), input)
      assert.equal(fs.existsSync(path.join(dir, 'fitfinity-browser-archives.mirrors')), false)
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

// Real loopback HTTP and Playwright's actual pool: no browser or provider required.
test('intercepted API fixture requests leave no idle socket for later readback', async () => {
  const seen = []
  let nextSocket = 0
  const server = createServer((incoming, response) => {
    seen.push({ socket: incoming.socket.fixtureId, connection: incoming.headers.connection })
    response.end('{}')
  })
  server.on('connection', socket => { socket.fixtureId = ++nextSocket })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const context = await request.newContext({ baseURL: `http://127.0.0.1:${server.address().port}` })
  try {
    const route = {
      request: () => ({ headers: () => ({ connection: 'keep-alive' }) }),
      fetch: options => context.get('/review', options),
    }
    assert.equal((await fetchRoute(route)).status(), 200)
    assert.equal((await context.get('/readback', { headers: { connection: 'close' } })).status(), 200)
    assert.deepEqual(seen.map(item => item.connection), ['close', 'close'])
    assert.notEqual(seen[0].socket, seen[1].socket)
  } finally {
    await context.dispose()
    server.closeAllConnections()
    await new Promise(resolve => server.close(resolve))
  }
})


const releaseManifest = '.github/actions/release-stage/action.yml'
test('dependency inputs and generated inventory agree on the actual checkout', () => {
  const state = readDependencies()
  validateDependencies(state)
  assert.equal(renderInventory(state), state.document)
  assert.equal(state.inputs[releaseManifest], fs.readFileSync(releaseManifest, 'utf8'))
  const credentials = state.document.split('\n').find(line => line.startsWith('| `aws-actions/configure-aws-credentials`'))
  assert.equal(credentials.split(`](../${releaseManifest})`).length - 1, 1)
})

test('dependency inventory includes a quoted pin used only by a composite action', () => {
  const state = readDependencies()
  const pin = 'b'.repeat(40)
  const file = '.github/actions/local/example/action.yaml'
  state.actionManifests[file] = `runs:\n  using: composite\n  steps:\n    - uses: 'example/tool@${pin}' # v1\n`
  validateDependencies(state)
  const entry = renderInventory(state).split('\n').find(line => line.startsWith('| `example/tool`'))
  assert.ok(entry.includes(pin) && entry.includes('| v1 |') && entry.includes(`](../${file})`))
})

for (const [name, change, message] of [
  ['mutable runtime base', state => { state.docker = state.docker.replace(/@sha256:[a-f0-9]{64} AS runtime/, ' AS runtime') }, /Lambda runtime/],
  ['adapter mutable source', state => { state.docker = state.docker.replace(/tar\.gz\/[a-f0-9]{40}/, 'tar.gz/main') }, /adapter source/],
  ['adapter missing integrity', state => { state.docker = state.docker.replace(/--checksum=sha256:[a-f0-9]{64} /, '') }, /adapter source/],
  ['adapter unlocked dependencies', state => { state.docker = state.docker.replace('cargo build --locked', 'cargo build') }, /adapter source/],
  ['Python manifest-only update', state => { state.python.dependencies[0] = 'fastapi==99.0.0' }, /manifest\/runtime/],
  ['test lock replaces runtime package', state => { state.test.fastapi = '99.0.0' }, /runtime\/test/],
  ['test-only dependency drift', state => { state.test.pytest = '99.0.0' }, /manifest\/test/],
  ['missing runtime package in test lock', state => { delete state.test.fastapi }, /runtime\/test/],
  ['divergent Node workflow', state => { state.workflows['.github/workflows/verify.yml'] = state.workflows['.github/workflows/verify.yml'].replace('node-version-file: .nvmrc', "node-version: '22'") }, /Node selection/],
  ['divergent Action pin', state => { state.workflows['.github/workflows/verify.yml'] = state.workflows['.github/workflows/verify.yml'].replace(/actions\/setup-node@[a-f0-9]{40}/, `actions/setup-node@${'a'.repeat(40)}`) }, /conflicting Action/],
  ['mutable composite Action reference', state => { state.actionManifests[releaseManifest] = state.actionManifests[releaseManifest].replace(/@[a-f0-9]{40}/, '@main') }, /full SHA.*release-stage/],
  ['composite Action pin differing from workflows', state => { state.actionManifests[releaseManifest] = state.actionManifests[releaseManifest].replaceAll(/@[a-f0-9]{40}/g, `@${'a'.repeat(40)}`) }, /conflicting Action/],
  ['divergent PostgreSQL images', state => { state.compose.services[Object.keys(state.compose.services).find(name => state.compose.services[name].image?.startsWith('postgres:'))].image = 'postgres:99.0' }, /PostgreSQL/],
  ['unpatched override', state => { state.manifest.overrides.minimatch = '10.2.6' }, /minimatch/],
  ['stale installed browser metadata', state => { state.browserVersion = '0.0.0' }, /Playwright/],
]) test(`dependency gate rejects ${name}`, () => {
  const state = readDependencies()
  change(state)
  assert.throws(() => validateDependencies(state), message)
})

test('Node compatibility rejects an older patch and a dependency with a higher runtime floor', () => {
  const state = readDependencies()
  assert.throws(() => validateDependencies(state, '24.14.0'), /Node/)
  validateDependencies(state, '24.19.0')
  state.lock.packages['node_modules/jsdom'].engines.node = '>=24.20.0'
  assert.throws(() => validateDependencies(state, '24.19.0'), /jsdom/)
})

test('Python lock parsing rejects duplicate normalized distribution names', () => {
  assert.throws(() => pythonLock('typing_extensions==1.0\ntyping-extensions==2.0\n'), /duplicate/)
})

test('inventory refresh detects stale tables even if fingerprints have not changed', () => {
  const state = readDependencies()
  state.document = state.document.replace('| `react` |', '| `wrong-react` |')
  assert.notEqual(renderInventory(state), state.document)
})

test('inventory accepts a coordinated dependency upgrade and retains surrounding explanation', () => {
  const state = readDependencies()
  state.python.dependencies[0] = 'fastapi==99.0.0'
  state.runtime.fastapi = state.test.fastapi = '99.0.0'
  validateDependencies(state)
  const rendered = renderInventory(state)
  assert.match(rendered, /\| `fastapi` \| 99\.0\.0 \| 99\.0\.0 \| direct \|/)
  assert.ok(rendered.includes('This inventory is not a complete artifact SBOM.'))
  state.document = rendered
  assert.equal(renderInventory(state), rendered)
})

test('inventory refresh follows changed inputs and browser revisions instead of accepting stale evidence', () => {
  const state = readDependencies()
  state.inputs['backend/Dockerfile'] += '\n# reviewed image update\n'
  state.browsers.browsers.find(browser => browser.name === 'webkit').revision = '9999'
  const rendered = renderInventory(state)
  assert.notEqual(rendered, state.document)
  assert.match(rendered, /\| webkit \| [^|]+ \| 9999 \|/)
  state.document = rendered
  assert.equal(renderInventory(state), rendered)
})

test('a newer patched minimatch override is accepted only with matching lock resolution', () => {
  const state = readDependencies()
  state.manifest.overrides.minimatch = '11.0.11'
  assert.throws(() => validateDependencies(state), /minimatch override\/lock drift/)
  for (const [name, entry] of Object.entries(state.lock.packages)) if (name.endsWith('node_modules/minimatch')) entry.version = '11.0.11'
  validateDependencies(state)
  for (const affected of ['11.0.8', '11.0.9']) {
    state.manifest.overrides.minimatch = affected
    for (const [name, entry] of Object.entries(state.lock.packages)) if (name.endsWith('node_modules/minimatch')) entry.version = affected
    assert.throws(() => validateDependencies(state), /minimatch/)
  }
})

for (const name of ['image', 'preparation', 'observation', 'schemaProbe', 'schemaUpgrade', 'maintenance']) test(`deployment ${name} rejects missing repository target configuration`, () => {
  const setup = readQualitySetup()
  delete setup[name].env.FITFINITY_DEPLOYMENT_TARGETS_JSON
  assert.throws(() => verifyQualitySetup(setup), /deployment target configuration/)
})


test('upgrade workflow rejects bypassed activation and missing durable receipt retention', () => {
  const activation = readQualitySetup()
  delete activation.schemaUpgrade.jobs.upgrade.if
  assert.throws(() => verifyQualitySetup(activation), /schema upgrade must be manual/)
  const receipt = readQualitySetup()
  delete receipt.schemaUpgrade.jobs.upgrade.steps.find(step => step.uses?.startsWith('actions/upload-artifact@')).if
  assert.throws(() => verifyQualitySetup(receipt), /retain failed and uncertain receipts/)
})
test('upgrade workflow rejects probe-role substitution and credentials before evidence', () => {
  const snapshot = readQualitySetup()
  delete snapshot.schemaUpgrade.jobs.upgrade.steps.find(step => step.run?.includes('schema_upgrade_artifacts.py')).env.MAINTENANCE_RUN
  assert.throws(() => verifyQualitySetup(snapshot), /maintenance snapshot-check run/)
  const role = readQualitySetup()
  role.schemaUpgrade.jobs.target.outputs.role = '${{ steps.target.outputs.role }}'
  assert.throws(() => verifyQualitySetup(role), /separate target role/)
  const ordering = readQualitySetup()
  const steps = ordering.schemaUpgrade.jobs.upgrade.steps
  const index = steps.findIndex(step => step.uses?.startsWith('aws-actions/configure-aws-credentials@'))
  steps.unshift(...steps.splice(index, 1))
  assert.throws(() => verifyQualitySetup(ordering), /evidence must precede AWS/)
})


test('maintenance rejects removed activation and failed-receipt guards', () => {
  const activation = structuredClone(readQualitySetup())
  delete activation.maintenance.jobs.maintenance.if
  assert.throws(() => verifyQualitySetup(activation), /maintenance must be manual/)
  const receipt = structuredClone(readQualitySetup())
  delete receipt.maintenance.jobs.maintenance.steps.find(step => step.uses?.startsWith('actions/upload-artifact@')).if
  assert.throws(() => verifyQualitySetup(receipt), /maintenance must retain/)
})

test('maintenance rejects a foreign role and credentials before artifact validation', () => {
  const role = structuredClone(readQualitySetup())
  role.maintenance.jobs.target.outputs.role = '${{ steps.target.outputs.role }}'
  assert.throws(() => verifyQualitySetup(role), /separate target role/)
  const ordering = structuredClone(readQualitySetup())
  const steps = ordering.maintenance.jobs.maintenance.steps
  const credentials = steps.splice(steps.findIndex(step => step.uses?.startsWith('aws-actions/configure-aws-credentials@')), 1)[0]
  steps.unshift(credentials)
  assert.throws(() => verifyQualitySetup(ordering), /evidence must precede/)
})

test('maintenance requires recorded-pause recovery and cannot expose unreviewed resumption', () => {
  const missing = readQualitySetup()
  missing.maintenance.on.workflow_dispatch.inputs.mode.options = ['pause', 'inspect', 'snapshot', 'snapshot-check']
  assert.throws(() => verifyQualitySetup(missing), /exact reviewed pause/)
  const extra = readQualitySetup()
  extra.maintenance.on.workflow_dispatch.inputs.mode.options.push('resume')
  assert.throws(() => verifyQualitySetup(extra), /exact reviewed pause/)
})


test('rollout rejects missing protection, verification and recovery receipts', () => {
  for (const mutation of [
    setup => { delete setup.rollout.jobs.rollout.if },
    setup => { setup.rollout.jobs.rollout.steps = setup.rollout.jobs.rollout.steps.filter(step => !step.run?.includes('release_verification.py')) },
    setup => { setup.rollout.on.workflow_dispatch.inputs.verification_run.required = false },
    setup => { setup.rollout.jobs.rollout.steps.find(step => step.run?.includes('release_verification.py')).if = 'false' },
    setup => { setup.rollout.on.workflow_dispatch.inputs.mode.options.push('resume') },
    setup => { delete setup.rollout.jobs.rollout.steps.find(step => step.uses?.startsWith('actions/upload-artifact@')).if },
  ]) {
    const setup = readQualitySetup()
    mutation(setup)
    assert.throws(() => verifyQualitySetup(setup), /rollout/)
  }
})

test('rollout rejects optional evidence, foreign credentials and unsafe shell input', () => {
  for (const mutation of [
    setup => { setup.rollout.jobs.rollout.steps.find(step => step.run?.includes('rollout_operator.py fetch')).if = 'false' },
    setup => { setup.rollout.jobs.target.outputs.role = '${{ steps.target.outputs.role }}' },
    setup => { delete setup.rollout.jobs.rollout.permissions },
    setup => { setup.rollout.jobs.rollout.steps = setup.rollout.jobs.rollout.steps.filter(step => !step.run?.includes('test "$ROLLOUT_ROLE"')) },
    setup => { setup.rollout.jobs.rollout.steps.push({ run: 'echo ${{ inputs.review_json }}' }) },
  ]) {
    const setup = readQualitySetup()
    mutation(setup)
    assert.throws(() => verifyQualitySetup(setup), /rollout/)
  }
})


test('AWS account output gates execute and reject missing, wrong and suppressed evidence', () => {
  const guarded = []
  for (const file of fs.readdirSync('.github/workflows').filter(file => file.endsWith('.yml'))) {
    const workflow = parse(fs.readFileSync(`.github/workflows/${file}`, 'utf8'))
    for (const job of Object.values(workflow.jobs)) {
      const steps = job.steps ?? []
      const index = steps.findIndex(step => step.id === 'aws_credentials')
      if (index < 0) continue
      guarded.push(file)
      const guard = steps[index + 1]
      assert.equal(guard.name, 'Verify authenticated AWS account', file)
      assert.equal(guard.env.ACTUAL_ACCOUNT, '${{ steps.aws_credentials.outputs.aws-account-id }}')
      assert.equal(guard.if, undefined)
      assert.equal(guard['continue-on-error'], undefined)
      for (const [actual, expected, passes] of [['123456789012', '123456789012', true], ['', '123456789012', false], ['999999999999', '123456789012', false], ['', '', false]]) {
        const result = spawnSync('/bin/bash', ['-c', guard.run], { env: { PATH: '', ACTUAL_ACCOUNT: actual, EXPECTED_ACCOUNT: expected }, encoding: 'utf8' })
        assert.ifError(result.error)
        assert.equal(result.status === 0, passes, file)
      }
    }
  }
  assert.deepEqual(guarded.sort(), ['aws-image-accept.yml', 'aws-image.yml', 'aws-maintenance.yml', 'aws-release-observe.yml', 'aws-rollout.yml', 'aws-schema-probe.yml', 'aws-schema-upgrade.yml', 'aws-verify.yml'])
  for (const mutate of [guard => { guard.if = 'false' }, guard => { guard['continue-on-error'] = true }, guard => { guard.run += '\ntrue' }, guard => { guard.env.EXPECTED_ACCOUNT = '000000000000' }]) {
    const setup = readQualitySetup()
    mutate(setup.observation.jobs.observe.steps.find(step => step.name === 'Verify authenticated AWS account'))
    assert.throws(() => verifyQualitySetup(setup))
  }
})

test('image publication reuses complete CI before approval and rechecks before AWS credentials', () => {
  for (const mutate of [
    setup => { delete setup.image.on.workflow_dispatch.inputs.verification_run },
    setup => { setup.image.jobs.verify.uses = './.github/workflows/verify.yml' },
    setup => { setup.image.jobs.verify.steps.find(step => step.run?.includes('release_verification.py')).if = 'false' },
    setup => { setup.image.jobs.image.steps.find(step => step.run?.includes('release_verification.py')).env.VERIFICATION_RUN = '123' },
    setup => { const steps = setup.image.jobs.image.steps; const index = steps.findIndex(step => step.run?.includes('release_verification.py')); steps.push(steps.splice(index, 1)[0]) },
  ]) {
    const setup = readQualitySetup()
    mutate(setup)
    assert.throws(() => verifyQualitySetup(setup))
  }
})


test('release preparation must exercise the publication image identity guard', () => {
  const setup = readQualitySetup()
  const step = setup.preparation.jobs['runtime-build'].steps.find(item => item.run?.includes('image_build_identity.py'))
  step.run = step.run.replace('python3 backend/infrastructure/image_build_identity.py', 'echo omitted-identity-guard')
  assert.throws(() => verifyQualitySetup(setup))
})


test('direct status checks and readbacks close each actual Playwright HTTP connection', async () => {
  const seen = [], sockets = new Set()
  const server = createServer((incoming, response) => {
    sockets.add(incoming.socket)
    seen.push({ method: incoming.method, connection: incoming.headers.connection, cookie: incoming.headers.cookie, csrf: incoming.headers['x-csrf-token'] })
    response.statusCode = incoming.url === '/anonymous' ? 401 : 200
    response.end('{}')
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const origin = `http://127.0.0.1:${server.address().port}`
  const context = await request.newContext({ baseURL: origin, storageState: { cookies: [{ name: 'fixture-session', value: 'synthetic', domain: '127.0.0.1', path: '/', expires: -1, httpOnly: true, secure: false, sameSite: 'Lax' }], origins: [] } })
  try {
    const page = { request: context }
    assert.equal((await apiRequest(page, 'GET', '/anonymous')).status(), 401)
    assert.equal((await apiRequest(page, 'GET', '/readback')).status(), 200)
    assert.equal((await apiRequest(page, 'POST', '/write', { headers: { connection: 'keep-alive', 'X-CSRF-Token': 'fixture-csrf' }, data: { reviewed: true } })).status(), 200)
    assert.deepEqual(seen.map(row => row.connection), ['close', 'close', 'close'])
    assert.equal(sockets.size, 3, 'Earlier status checks must not leave a socket for later readback')
    assert.deepEqual(seen.map(row => row.method), ['GET', 'GET', 'POST'])
    assert.ok(seen.every(row => row.cookie === 'fixture-session=synthetic'))
    assert.equal(seen[2].csrf, 'fixture-csrf')
  } finally {
    await context.dispose()
    server.closeAllConnections()
    await new Promise(resolve => server.close(resolve))
  }
})

test('API scenarios route direct requests through the shared connection lifecycle', () => {
  for (const file of fs.readdirSync('tests-api').filter(name => name.endsWith('.js') && name !== 'fixtures.js')) {
    assert.doesNotMatch(fs.readFileSync(`tests-api/${file}`, 'utf8'), /\.request\.(?:get|post|put|patch|delete|fetch)\(/, file)
  }
})
