import { directoryData, directoryId } from '../src/test/directory.js'
import { assessmentRevision } from '../src/test/assessmentApi.js'
import { expect, passwordSignIn, test, verifyAuthenticator } from './auth-api-fixture.js'

async function openAssessments(page, staffApi, { admin = false, existing = false, inactive = false } = {}) {
  staffApi.state.step = 'SOFTWARE_TOKEN_MFA'
  staffApi.state.directory = directoryData()
  staffApi.state.directory.clientAssessmentWorkflows = true
  staffApi.state.directory.canExchangeHealthForms = true
  if (admin) {
    staffApi.state.user = { ...staffApi.state.user, role: 'admin', name: 'API Admin' }
    delete staffApi.state.directory.trainers[0].peak_rate_cents
    delete staffApi.state.directory.trainers[0].off_peak_rate_cents
  }
  const client = staffApi.state.directory.clients[0]
  if (inactive) client.status = 'inactive'
  if (existing) {
    const saved = assessmentRevision()
    const draft = { ...saved, id: directoryId(22), revision: 1, previous_revision: null, event: 'draft', status: 'draft' }
    staffApi.state.assessmentStore = { people: new Map([[client.people[0].id, [saved]]]), histories: new Map([[saved.assessment_id, [saved, draft]]]), receipts: new Map(), sequence: 300 }
  }
  await page.goto(staffApi.origin)
  await passwordSignIn(page)
  await verifyAuthenticator(page)
  await page.goto(`${staffApi.origin}/#/clients/${client.id}`)
  const menu = page.locator('details.profile-menu')
  await menu.waitFor()
  if (await menu.locator('summary').isVisible() && await menu.getAttribute('open') === null) await menu.locator('summary').click()
  await menu.getByRole('button', { name: 'Health & Assessments', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Health & Assessments', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: `Static Balance — ${existing ? 'Filled' : 'Not filled'}`, exact: true })).toBeVisible()
}
const balance = page => page.getByRole('dialog', { name: 'Static Balance', exact: true })
const writes = staffApi => staffApi.state.mutations.filter(m => /\/people\/[^/]+\/assessments$|\/assessments\/[^/]+\/revisions$/.test(m.path))

test('API assessment drafts resume after reload and an interrupted completion is reconciled once', async ({ page, staffApi }) => {
  await openAssessments(page, staffApi)
  await page.getByRole('button', { name: 'Static Balance — Not filled', exact: true }).click()
  await balance(page).getByRole('button', { name: 'Save as Draft', exact: true }).click()
  await expect(balance(page)).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Static Balance — Draft', exact: true })).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: 'Static Balance — Draft', exact: true }).click()
  await balance(page).getByRole('button', { name: 'Resume Draft', exact: true }).click()
  await balance(page).getByRole('spinbutton', { name: 'Eyes open — trial 1 (seconds)', exact: true }).fill('0')
  staffApi.state.assessmentUnknown = true
  await balance(page).getByRole('button', { name: 'Complete', exact: true }).click()
  await page.getByRole('dialog', { name: 'Complete form?' }).getByRole('button', { name: 'Confirm', exact: true }).click()
  await expect(balance(page)).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Static Balance — Filled', exact: true })).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: 'Static Balance — Filled', exact: true }).click()
  await expect(balance(page).getByLabel('Eyes open — trial 1 (seconds)', { exact: true })).toHaveText('0')
  await expect(balance(page).getByRole('button', { name: 'Complete', exact: true })).toHaveCount(0)
  expect(writes(staffApi)).toHaveLength(2)
  expect(writes(staffApi)[0].body).not.toHaveProperty('assessor')
  expect(writes(staffApi)[1].body).not.toHaveProperty('date')
})

test('API Admin edits the current assessment and retains its original answers and revisions', async ({ page, staffApi }) => {
  await openAssessments(page, staffApi, { admin: true, existing: true })
  await page.getByRole('button', { name: 'Static Balance — Filled', exact: true }).click()
  await expect(balance(page).getByText('Completed', { exact: true })).toBeVisible()
  await expect(balance(page).getByRole('button', { name: /Reassessment|History/ })).toHaveCount(0)
  await balance(page).getByRole('button', { name: 'Edit', exact: true }).click()
  await expect(balance(page).getByRole('button', { name: 'Save as Draft' })).toHaveCount(0)
  const answer = balance(page).getByRole('spinbutton', { name: 'Eyes open — trial 1 (seconds)', exact: true })
  await expect(answer).toHaveValue('0')
  await answer.fill('5')
  await balance(page).getByRole('button', { name: 'Complete', exact: true }).click()
  await page.getByRole('dialog', { name: 'Complete form?' }).getByRole('button', { name: 'Confirm', exact: true }).click()
  await expect(balance(page)).toHaveCount(0)
  await page.getByRole('button', { name: 'Static Balance — Filled', exact: true }).click()
  await expect(balance(page).getByLabel('Eyes open — trial 1 (seconds)', { exact: true })).toHaveText('5')
  await expect(balance(page).getByRole('button', { name: 'Complete', exact: true })).toHaveCount(0)
  expect(writes(staffApi)).toHaveLength(1)
  expect(writes(staffApi)[0].body).toMatchObject({ event: 'correction', expectedVersion: 2 })
  expect(staffApi.state.assessmentStore.people.get(directoryId(3))).toHaveLength(1)
  const revisions = staffApi.state.assessmentStore.histories.get(directoryId(20))
  expect(revisions.map(row => row.event)).toEqual(['correction', 'completed', 'draft'])
  expect(revisions[1].answers.eyes_open_1).toBe(0)
  expect(revisions[0].answers.eyes_open_1).toBe(5)
})

test('API assessment save stays committed when its follow-up record read fails', async ({ page, staffApi }) => {
  await openAssessments(page, staffApi)
  await page.getByRole('button', { name: 'Static Balance — Not filled', exact: true }).click()
  await balance(page).getByRole('spinbutton', { name: 'Eyes open — trial 1 (seconds)', exact: true }).fill('8')
  staffApi.state.assessmentRefreshFailure = true
  const failedRead = page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/assessment-records') && response.request().method() === 'GET' && response.status() === 503)
  await balance(page).getByRole('button', { name: 'Complete', exact: true }).click()
  await page.getByRole('dialog', { name: 'Complete form?' }).getByRole('button', { name: 'Confirm', exact: true }).click()
  await expect(balance(page)).toHaveCount(0)
  await (await failedRead).finished()
  await expect(page.locator('.assessment-card')).toHaveCount(11)
  await expect(page.getByRole('button', { name: 'Static Balance — Loading', exact: true })).toBeDisabled()
  await expect(page.locator('.assessment-card .resource-loading-bar')).toHaveCount(11)
  await expect(page.getByText('Waiting for content…', { exact: true })).toHaveCount(0)
  staffApi.state.assessmentReadFailure = false
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('fitfinity:navigation', { detail: { path: location.hash } })))
  await expect(page.getByRole('button', { name: 'Static Balance — Filled', exact: true })).toBeVisible()
  expect(writes(staffApi)).toHaveLength(1)
})

test('API inactive assessment history is read-only for the Owner and out of scope for Trainers', async ({ page, staffApi }) => {
  await openAssessments(page, staffApi, { existing: true, inactive: true })
  await expect(page.getByRole('button', { name: 'Lifestyle & Health History — Not filled', exact: true })).toBeDisabled()
  await page.getByRole('button', { name: 'Static Balance — Filled', exact: true }).click()
  await expect(balance(page).getByRole('button', { name: 'Start Reassessment', exact: true })).toHaveCount(0)
  await expect(balance(page).getByRole('button', { name: /View Assessment History|Edit/ })).toHaveCount(0)
  await balance(page).getByRole('button', { name: 'Close', exact: true }).click()
  const reads = staffApi.state.assessmentReads
  staffApi.state.user = { ...staffApi.state.user, role: 'trainer', trainerId: directoryId(1) }
  staffApi.state.directory.packages = []
  await page.reload()
  await expect(page.getByRole('heading', { name: 'API Client', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Health & Assessments', exact: true })).toHaveCount(0)
  expect(staffApi.state.assessmentReads).toBe(reads)
  expect(writes(staffApi)).toHaveLength(0)
})
