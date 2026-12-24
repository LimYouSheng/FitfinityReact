import { expandFilters } from './expand-filters.js'
import { directoryData, directoryId } from '../src/test/directory.js'
import { calendarData, sessionDetailData } from '../src/test/sessionReads.js'
import { expect, passwordSignIn, test } from './auth-api-fixture.js'
async function open(page, staffApi, role = 'owner', cover = false, completed = false) {
  const state = staffApi.state
  state.step = 'SOFTWARE_TOKEN_MFA'; state.user = { ...state.user, role, ...(role === 'trainer' ? { trainerId: directoryId(1) } : {}) }
  state.directory = { ...directoryData(), viewerId: state.user.id, sessionReads: true, personalMessages: true }; state.messageRecords = []
  const calendar = calendarData(); calendar.viewerId = state.user.id
  calendar.sessions[0].readAccess = role === 'trainer' ? 'assigned' : 'operations'
  calendar.sessions[0].date = state.directory.businessDate
  if (role === 'admin') for (const t of state.directory.trainers) { delete t.peak_rate_cents; delete t.off_peak_rate_cents }
  if (role === 'trainer') state.directory.packages = []
  if (cover) {
    const value = structuredClone(state.directory)
    const client = value.clients[0]
    const other = directoryId(38)
    client.trainer_id = client.purchases[0].trainer_id = client.purchases[0].purchased_trainer_id = calendar.purchases[0].trainerId = other
    client.name = calendar.clients[0].name = 'Covered Couple'
    client.kind = calendar.clients[0].kind = 'couple'
    client.people[0].name = 'Covered First'
    client.people.push({ ...client.people[0], id: directoryId(39), position: 2, name: 'Covered Second' })
    state.directory.clients = []
    if (!completed) state.coverProfile = value
  }
  const detail = { ...sessionDetailData(), session: calendar.sessions[0], client: calendar.clients[0], trainer: calendar.trainers[0], purchase: calendar.purchases[0] }
  if (completed) {
    detail.session.status = 'completed'; detail.purchase.used = 1
    detail.acknowledgementHistory = [{ id: directoryId(45), sequence: 1, method: 'late_no_show', signerName: null, signature: null, note: 'Recorded acknowledgement', recordedAt: `${state.directory.businessDate}T02:00:00Z`, recordedBy: { id: state.user.id, name: state.user.name } }]
  }
  const undated = { ...calendar.sessions[0], id: directoryId(31), scheduleState: 'open', sessionNumber: null, date: null, startsAt: null, endsAt: null, status: 'scheduled' }
  calendar.sessions.push(undated)
  state.sessionCalendar = calendar; state.sessionDetails = { [detail.session.id]: detail, [undated.id]: { ...detail, session: undated, acknowledgementHistory: [] } }
  await page.goto(staffApi.origin); await passwordSignIn(page)
  await page.getByLabel('Authenticator code').fill('123456')
  await page.getByRole('button', { name: 'Verify', exact: true }).click()
  const dashboard = page.getByRole('group', { name: `${role === 'owner' ? 'Owner' : role === 'admin' ? 'Admin' : 'Trainer'} Dashboard`, exact: true })
  await expect(dashboard.getByRole('heading', { name: `Welcome back, ${state.user.name}`, exact: true })).toBeVisible()
}
for (const role of ['owner', 'admin']) test(`API ${role} dashboard opens real calendar evidence with read-only details`, async ({ page, staffApi }) => {
  await open(page, staffApi, role)
  await page.goto(`${staffApi.origin}/#/dashboard/day/${staffApi.state.directory.businessDate}`)
  const dialog = page.getByRole('dialog', { name: 'Calendar sessions' })
  await expect(dialog).toBeVisible(); await expect(dialog.locator('.calendar-event')).toHaveCount(1)
  await dialog.getByRole('button', { name: /10:00–11:00, API Client/ }).click()
  await expect(page.getByText('Stored instruction', { exact: true })).toBeVisible()
  await expect(page.getByText('Stored outcome', { exact: true })).toBeVisible()
  const sizes = await page.locator('.session-overview-panel').evaluate(panel => ({
    heading: getComputedStyle(panel.querySelector('h2')).fontSize,
    labels: [...panel.querySelectorAll('.session-fact-label')].map(node => getComputedStyle(node).fontSize),
    values: [...panel.querySelectorAll('.session-overview-value strong,.session-overview-item>strong,.session-package-summary')].map(node => getComputedStyle(node).fontSize),
  }))
  expect(sizes.heading).toBe('20px')
  expect(sizes.labels).toEqual(['13px', '13px', '13px', '13px'])
  expect(sizes.values).toHaveLength(4)
  expect(sizes.values).toEqual(Array(4).fill(page.viewportSize().width < 700 ? '14px' : '15px'))
  await expect(page.locator('.client-summary-copy')).toHaveCSS('font-size', '16px')
  await expect(page.locator('.signoff-person strong').first()).toHaveCSS('font-size', '16px')

  await expect(page.getByRole('button', { name: 'Postpone', exact: true })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Export Summary', exact: true })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Client Sign', exact: true })).toHaveCount(0)
})
test('API session list search and period survive detail Back and reload', async ({ page, staffApi }) => {
  await open(page, staffApi)
  await page.goto(`${staffApi.origin}/#/sessions`)
  await expandFilters(page)
  await page.getByLabel('Filter sessions by period', { exact: true }).selectOption('all')
  await expandFilters(page)
  await page.getByLabel('Search sessions', { exact: true }).fill('API Client')
  await expect(page.locator('.session-list-row')).toHaveCount(2)
  await page.getByRole('button', { name: /View session for API Client on/ }).click()
  await expect(page.getByText('Stored client summary', { exact: true })).toBeVisible()
  await page.goBack(); await expect(page.getByLabel('Search sessions', { exact: true })).toHaveValue('API Client')
  await page.reload(); await expect(page.getByLabel('Filter sessions by period', { exact: true })).toHaveValue('all')
  await expect(page.locator('.session-list-row')).toHaveCount(2)
})
test('API active cover opens the full read-only client profile without adding to the roster', async ({ page, staffApi }) => {
  await open(page, staffApi, 'trainer', true)
  await page.goto(`${staffApi.origin}/#/sessions/${directoryId(30)}`)
  const clientRow = page.getByRole('button', { name: 'View Client', exact: true })
  await expect(clientRow).toBeEnabled()
  const fact = page.locator('.session-overview-item').filter({ has: clientRow })
  await expect(fact.locator('.session-fact-label')).toHaveText('Client')
  await fact.getByRole('button', { name: 'About session cover' }).click()
  await expect(page.getByRole('tooltip')).toContainText('package Trainer')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('tooltip')).toHaveCount(0)
  const label = await fact.locator('.session-fact-label').boundingBox()
  await page.mouse.click(label.x + 8, label.y + label.height / 2)
  await expect(page.getByRole('heading', { name: 'Covered Couple' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'General Information' })).toBeVisible()
  await expect(page.getByText('client@fixture.test', { exact: true }).first()).toBeVisible()
  await expect(page.getByRole('button', { name: 'Edit', exact: true })).toHaveCount(0)
  await expect(page.getByRole('dialog', { name: 'Session Client' })).toHaveCount(0)
  await page.goto(`${staffApi.origin}/#/clients`)
  await expect(page.locator('main')).not.toContainText('Covered Couple')
})
test('API completed cover retains acknowledgement history but ends temporary client access', async ({ page, staffApi }) => {
  await open(page, staffApi, 'trainer', true, true)
  await page.goto(`${staffApi.origin}/#/sessions/${directoryId(30)}`)
  await expect(page.getByText('Completed', { exact: true })).toBeVisible()
  await expect(page.getByText('No-show', { exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Acknowledgement' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Correct', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /View .*signature/i })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'View Client', exact: true })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Client Sign', exact: true })).toHaveCount(0)
})
test('API Open session remains visible without a fabricated date or sequence', async ({ page, staffApi }) => {
  await open(page, staffApi)
  await page.goto(`${staffApi.origin}/#/sessions`)
  const phone = page.viewportSize().width <= 550
  await expect(page.getByText(phone ? 'Date & time not set' : 'Date/time not set', { exact: true })).toBeVisible()
  if (phone) await expect(page.locator('.open-session-row .session-time')).toHaveText('Open session')
  await page.getByRole('button', { name: /with date\/time not set/ }).click()
  await expect(page.locator('main')).toContainText('Open session')
  await expect(page.getByRole('button', { name: 'Postpone', exact: true })).toBeDisabled()
})
test('API session background refresh displays the newer persisted evidence', async ({ page, staffApi }) => {
  await open(page, staffApi)
  const signedInRequests = structuredClone(staffApi.state.mutations)
  await page.goto(`${staffApi.origin}/#/sessions/${directoryId(30)}`)
  await expect(page.getByText('Stored client summary', { exact: true })).toBeVisible()
  staffApi.state.sessionDetails[directoryId(30)].clientSummary = 'New persisted summary'
  staffApi.state.sessionCalendar.sessions[0].version++
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.getByText('New persisted summary', { exact: true })).toBeVisible()
  expect(staffApi.state.mutations).toEqual(signedInRequests)
})
test('API failed detail read retries the authorized record without a demo fallback', async ({ page, staffApi }) => {
  await open(page, staffApi); staffApi.state.sessionReadUnavailable = true
  await page.goto(`${staffApi.origin}/#/sessions/${directoryId(30)}`)
  const waiting = page.getByLabel('Waiting for content…', { exact: true })
  await expect(waiting).toHaveAttribute('aria-busy', 'true')
  await expect(waiting.getByRole('heading', { name: 'Session Overview', exact: true })).toBeVisible()
  await expect(waiting.getByRole('heading', { name: 'Exercise Plan', exact: true })).toBeVisible()
  await expect(page.getByText('Stored client summary', { exact: true })).toHaveCount(0)
  staffApi.state.sessionReadUnavailable = false
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('fitfinity:navigation', { detail: { path: location.hash } })))
  await expect(page.getByText('Stored client summary', { exact: true })).toBeVisible()
})
