import { test, expect, signIn, read, post, account, fetchRoute } from './fixtures.js'

async function open(page, info, purpose, role = 'owner') {
  await signIn(page, role, role === 'trainer' ? `${info.project.name}-${purpose}@example.test` : account(purpose), '/#/sessions')
  const directory = await read(page, '/api/directory')
  const client = directory.clients.find(c => c.name === `${info.project.name} ${purpose}`)
  const calendar = await read(page, '/api/session-calendar')
  const sessions = calendar.sessions.filter(s => s.clientId === client.id).sort((a, b) => a.sessionNumber - b.sessionNumber)
  expect(sessions).toHaveLength(2)
  if (role === 'trainer') expect(calendar.sessions.every(s => s.clientId === client.id && s.readAccess === 'assigned')).toBe(true)
  await page.goto(`/#/sessions/${sessions[0].id}`)
  const action = page.getByRole('button', { name: 'Postpone', exact: true })
  await expect(page.locator('.session-overview-panel')).toBeVisible()
  if (purpose === 'postponesupervised') await expect(action).toHaveCount(0)
  else await expect(action).toBeEnabled()
  return { client, sessions }
}
async function preview(page) {
  await page.getByRole('button', { name: 'Postpone', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Postpone this session?', exact: true })
  await expect(dialog.getByRole('table')).toContainText(/Open session\s*Date\/time not set/)
  return dialog
}
async function confirm(page, dialog) {
  await expect(dialog.getByRole('table')).toContainText(/Open session\s*Date\/time not set/)
  await dialog.getByRole('button', { name: 'Confirm', exact: true }).click()
  await expect(dialog).toHaveCount(0)
}
async function assertOpen(page, client, sessions) {
  await page.reload()
  await expect(page.locator('.session-overview-panel')).toContainText('Date/time not set')
  const current = (await read(page, '/api/session-calendar')).sessions.filter(s => s.clientId === client.id)
  expect(current).toHaveLength(2)
  expect(current.find(s => s.id === sessions[0].id)).toMatchObject({ scheduleState: 'open', date: null, startsAt: null, endsAt: null, sessionNumber: null })
  expect(current.find(s => s.id === sessions[1].id)).toMatchObject({ date: sessions[1].date, startsAt: sessions[1].startsAt, endsAt: sessions[1].endsAt, trainerId: sessions[1].trainerId, sessionNumber: 1 })
  const saved = (await read(page, '/api/directory')).clients.find(c => c.id === client.id)
  expect(saved.purchases.map(p => [p.id, p.total_sessions, p.used, p.start_date, p.end_date])).toEqual(client.purchases.map(p => [p.id, p.total_sessions, p.used, p.start_date, p.end_date]))
}

test('Owner postponement UI preserves IDs, other bookings, purchased validity and credits after reload', async ({ page }, info) => {
  const { client, sessions } = await open(page, info, 'postpone')
  const stale = await preview(page)
  await expect(stale.getByRole('table')).toContainText(`${sessions[0].startsAt}–${sessions[0].endsAt}`)
  const review = await read(page, `/api/sessions/${sessions[0].id}/booking-review`)
  const changed = await post(page, `/api/sessions/${sessions[0].id}/booking`, { expected: review.expected, date: review.session.date, startsAt: review.session.startsAt, endsAt: '11:30', trainerId: review.session.trainerId })
  expect(changed.status()).toBe(200)
  const rejected = page.waitForResponse(response => response.request().method() === 'POST' && response.url().endsWith(`/api/sessions/${sessions[0].id}/postponement`))
  await stale.getByRole('button', { name: 'Confirm', exact: true }).click()
  expect((await rejected).status()).toBe(409)
  await expect(stale).toHaveCount(0)
  await expect(page.locator('.session-overview-panel')).toContainText('11:30')
  await expect(page.getByRole('alert')).toHaveText('The session changed and your edits weren’t saved — review the latest details before trying again.')
  expect((await read(page, `/api/sessions/${sessions[0].id}/booking-review`)).session).toMatchObject({ scheduleState: 'booked', endsAt: '11:30' })
  const fresh = await preview(page)
  await expect(fresh.getByRole('table')).toContainText('11:30')
  await confirm(page, fresh)
  await expect(page.getByText('Session postponed.', { exact: true })).toBeVisible()
  await assertOpen(page, client, sessions)
})

test('an autonomous assigned Trainer can release only its own current booking', async ({ page }, info) => {
  const { client, sessions } = await open(page, info, 'postponeauto', 'trainer')
  const dialog = await preview(page)
  await expect(dialog.getByText('Owner approval is required.', { exact: false })).toHaveCount(0)
  await confirm(page, dialog)
  await assertOpen(page, client, sessions)
})

test('a blocked Trainer can read bookings without postponing them', async ({ page }, info) => {
  const { sessions } = await open(page, info, 'postponesupervised', 'trainer')
  await page.reload()
  await expect(page.locator('.session-overview-panel')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Postpone', exact: true })).toHaveCount(0)
  expect((await read(page, '/api/session-calendar')).sessions.sort((a, b) => a.sessionNumber - b.sessionNumber)).toEqual(sessions)
  expect((await read(page, '/api/messages')).some(row => row.request?.kind === 'session_postpone')).toBe(false)
})

test('reopening an interrupted postponement reconciles its original key without another write', async ({ page }, info) => {
  const writes = [], receipts = []
  await page.route('**/api/sessions/*/postponement', async route => {
    expect(route.request().method()).toBe('POST')
    writes.push(route.request().headers()['idempotency-key'])
    const response = await fetchRoute(route)
    expect(response.status()).toBe(200)
    await route.abort('failed')
  })
  // Losing the committed reply alone would let the first automatic check succeed.
  await page.route('**/api/session-postponements/*', async route => {
    const request = route.request()
    expect(request.method()).toBe('GET')
    receipts.push(new URL(request.url()).pathname)
    if (receipts.length <= 3) await route.abort('failed')
    else await route.continue()
  })
  const { client, sessions } = await open(page, info, 'postponeloss')
  const dialog = await preview(page)
  await dialog.getByRole('button', { name: 'Confirm', exact: true }).click()
  await expect(page.getByRole('alert')).toHaveText('We couldn’t confirm the change.')
  expect(writes).toHaveLength(1)
  expect(writes[0]).toBeTruthy()
  const receipt = `/api/session-postponements/${writes[0]}`
  expect(receipts).toEqual([receipt, receipt, receipt])
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  const reopened = await preview(page)
  await expect(reopened.getByRole('table')).toContainText(`${sessions[0].startsAt}–${sessions[0].endsAt}`)
  expect(receipts).toHaveLength(3)
  await confirm(page, reopened)
  await expect(page.getByText('Session postponed.', { exact: true })).toBeVisible()
  expect(receipts).toEqual([receipt, receipt, receipt, receipt])
  expect(writes).toHaveLength(1)
  await assertOpen(page, client, sessions)
})
