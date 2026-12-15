import assert from 'node:assert/strict'
import test from 'node:test'
import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
import { parse } from 'yaml'
import { missingReviewContract } from './retirement_contract.mjs'
import { validateInputs } from './workflow_inputs.mjs'

test('maintenance rejects the original missing hash and accepts the complete input contract', () => {
  const inputs = { target: 'developer', mode: 'backup', review_run: '123' }
  assert.throws(() => validateInputs('aws-maintenance.yml', inputs), /review_sha256/)
  validateInputs('aws-maintenance.yml', { ...inputs, review_sha256: 'a'.repeat(64) })
  assert.throws(() => validateInputs('aws-maintenance.yml', { ...inputs, review_sha256: 'a'.repeat(64), mode: 'invalid' }), /Invalid choice/)
  assert.throws(() => validateInputs('aws-maintenance.yml', { ...inputs, surprise: 'value' }), /Unknown input/)
})

test('all coordinator child workflow contracts are enforced', () => {
  const common = { target: 'developer', review_run: '123', template_sha256: 'a'.repeat(64) }
  const cases = [
    ['aws-release.yml', { target: 'developer', image_run: '123' }],
    ['aws-image.yml', { target: 'developer', source_sha: 'b'.repeat(40), verification_run: '123' }],
    ['aws-release-observe.yml', { target: 'developer' }],
    ['aws-release-prepare.yml', { target: 'developer', probe_bindings: '{}' }],
    ['aws-schema-probe.yml', { ...common, mode: 'collect', operation_id: 'c'.repeat(32) }],
    ['aws-schema-upgrade.yml', { ...common, mode: 'invoke' }],
    ['aws-rollout.yml', { target: 'developer', mode: 'deploy', review_json: '{}', review_sha256: 'a'.repeat(64), producer_runs_json: '{}', verification_run: '123' }],
  ]
  for (const [workflow, inputs] of cases) {
    validateInputs(workflow, inputs)
    assert.throws(() => validateInputs(workflow, { ...inputs, unexpected: 'value' }))
  }
})


test('standalone infrastructure installs locked parser dependencies before invoking its guard', () => {
  const workflow = parse(fs.readFileSync(new URL('../../.github/workflows/infrastructure.yml', import.meta.url), 'utf8'))
  const steps = workflow.jobs.verify.steps
  const setup = steps.findIndex(step => step.uses?.startsWith('actions/setup-node@'))
  const install = steps.findIndex(step => step.run?.trim() === 'npm ci --ignore-scripts')
  const verify = steps.findIndex(step => step.run?.includes('npm run verify:infrastructure'))
  assert.ok(setup >= 0 && install > setup && verify > install, 'A clean AWS workflow must install dependencies before infrastructure verification')
  assert.equal(steps[install].if, undefined, 'Installation cannot be conditional')
  assert.equal(steps[install]['continue-on-error'], undefined, 'Installation failure must stop verification')
})


test('retirement requires a genuinely mandatory archived input without a default', () => {
  const source = 'on:\n  workflow_dispatch:\n    inputs:\n      review_sha256:\n        required: true\n'
  assert.match(missingReviewContract(source), /^[a-f0-9]{64}$/)
  assert.throws(() => missingReviewContract(source.replace('true', 'false')))
  assert.throws(() => missingReviewContract(source + '        default: old-value\n'))
  assert.throws(() => missingReviewContract('on: push'))
})


test('visual renderer is scoped before installation and scope failure cannot hide screenshots', () => {
  const workflow = parse(fs.readFileSync(new URL('../../.github/workflows/ui-visual.yml', import.meta.url), 'utf8'))
  const { scope, compare, screenshots } = workflow.jobs
  assert.equal(compare.needs, 'scope')
  assert.deepEqual(compare.strategy.matrix.suite, ['dark', 'light', 'regression'])
  assert.equal(compare.strategy['fail-fast'], false)
  assert.equal(compare['continue-on-error'], undefined)
  assert.ok(compare.steps.some(step => step.env?.SUITE === '${{ matrix.suite }}' &&
    step.run.includes('node scripts/verify-visual.mjs "$SUITE"')))
  assert.deepEqual(screenshots.needs, ['scope', 'compare'])
  assert.equal(screenshots.if, 'always()')
  assert.equal(screenshots.steps[0].env.RESULT, '${{ needs.compare.result }}')
  assert.match(screenshots.steps[0].run, /test "\$RESULT" = success/)
  assert.equal(scope.outputs.required, '${{ steps.scope.outputs.required }}')
  const classify = scope.steps.find(step => step.id === 'scope')
  assert.match(classify.run, /python3 backend\/infrastructure\/visual_scope\.py/)
  assert.equal(classify['continue-on-error'], undefined)
  assert.equal(scope.steps[0].with['fetch-depth'], 0)
  assert.match(compare.if, /needs\.scope\.result != 'success'/)
  assert.match(compare.if, /needs\.scope\.outputs\.required == 'true'/)
  assert.equal(scope.steps.some(step => step.run?.includes('npm ci')), false)
})


test('release and reuse inventories match every actual verification matrix job', () => {
  const workflow = parse(fs.readFileSync(new URL('../../.github/workflows/verify.yml', import.meta.url), 'utf8'))
  const expected = [], application = []
  for (const [name, job] of Object.entries(workflow.jobs)) {
    if (name === 'scope') continue
    const matrix = job.strategy?.matrix
    let names = [name]
    if (matrix) {
      assert.equal(Object.keys(matrix).length, 1, 'Review new matrix dimensions explicitly')
      const values = Object.values(matrix)[0]
      assert.ok(Array.isArray(values), 'Review dynamic matrices explicitly')
      names = values.map(value => `${name} (${value})`)
    }
    expected.push(...names.map(value => `verify / ${value}`))
    if (job.if === "needs.scope.outputs.run_application == 'true'") application.push(...names)
  }
  const inventory = JSON.parse(execFileSync('python3', ['-c',
    'import sys,json; sys.path.insert(0,"backend/infrastructure"); from ci_scope import APP_JOBS; from release_verification import VERIFY_JOBS; print(json.dumps({"application":sorted(APP_JOBS),"verification":sorted(VERIFY_JOBS)}))',
  ], { encoding: 'utf8' }))
  assert.deepEqual(inventory.application, application.sort(), 'CI reuse must authenticate every executed application job')
  assert.deepEqual(inventory.verification, expected.sort(), 'Release acceptance must authenticate the complete workflow')
})
