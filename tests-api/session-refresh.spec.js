import { apiRequest, test, expect, signIn, read, post, account, freshContext } from './fixtures.js'

async function open(page, info, purpose, role = 'owner') {
  // Install the clock before the cache captures its time source.
  await page.clock.setFixedTime(new Date())
  await signIn(page, role, role === 'trainer' ? `${info.project.name}-${purpose}@example.test` : account(purpose))
  const directory = await read(page, '/api/directory')
  const client = directory.clients.find(row => row.name === `${info.project.name} ${purpose}`)
  const sessions = (await read(page, '/api/session-calendar')).sessions.filter(row => row.clientId === client.id).sort((a, b) => a.sessionNumber - b.sessionNumber)
  expect(sessions).toHaveLength(2)
  await page.goto(`/#/sessions/${sessions[0].id}`)
  await expect(page.getByRole('heading', { name: 'Session Overview', exact: true })).toBeVisible()
  // A prepared session may render without a GET; wait for its actual identity.
  await expect(page.locator('.session-overview-panel')).toContainText(client.name)
  return { id: sessions[0].id, client, directory }
}
/** Exercise the approved five-minute detail freshness boundary without sleeping. */
async function staleFocus(page) {
  await page.clock.setFixedTime(new Date(await page.evaluate(() => Date.now()) + 301000))
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
}
function sessionView(raw, id) {
  const url = new URL(raw)
  return url.pathname === '/api/portal/view' && url.searchParams.get('view') === 'session' && url.searchParams.get('subject') === id
}
async function planDraft(page) {
  await page.getByRole('button', { name: 'Start Plan', exact: true }).click()
  await page.getByRole('combobox', { name: 'Exercise 1 name', exact: true }).click()
  await page.getByRole('button', { name: 'Custom Exercise', exact: true }).click()
  await page.getByLabel('Exercise 1 custom name', { exact: true }).fill('Retained independent plan')
  for (const [field, value] of [['weight', '17 kg'], ['reps', '8'], ['rounds', '3'], ['rest', '60s']]) await page.getByLabel(`Exercise 1 ${field}`, { exact: true }).fill(value)
}

for (const kind of ['plan', 'outcome', 'summary']) test(`${kind} draft survives an interrupted background read and persists after retry and fresh login`, async ({ page, browser }, info) => {
  const purpose = `${kind}refresh`, { id, client, directory } = await open(page, info, purpose)
  const foreign = directory.clients.find(row => row.id !== client.id)
  expect(foreign).toBeTruthy()
  let panel, field
  if (kind === 'plan') {
    await planDraft(page)
    panel = page.locator('.exercise-plan-panel')
    field = page.getByLabel('Exercise 1 weight', { exact: true })
  } else {
    panel = page.locator(kind === 'outcome' ? '.session-outcome-panel' : '.client-summary-panel')
    await panel.getByRole('button', { name: 'Edit', exact: true }).click()
    field = page.getByRole('textbox', { name: kind === 'outcome' ? 'Personal notes' : 'Client-facing summary', exact: true })
    await field.fill(`Retained ${kind} draft`)
  }
  let interrupted = false
  await page.route(url => sessionView(url, id), async route => {
    if (interrupted) return route.continue()
    interrupted = true
    await route.abort('failed')
  })
  const failedRead = page.waitForEvent('requestfailed', request => sessionView(request.url(), id))
  await staleFocus(page)
  await failedRead
  expect(interrupted).toBe(true)
  await expect(page.getByRole('status', { name: 'No connection', exact: true })).toBeVisible()
  await expect(field).toHaveValue(kind === 'plan' ? '17 kg' : `Retained ${kind} draft`)
  // A successful /me alone does not prove the interrupted detail was recovered.
  const [retried] = await Promise.all([
    page.waitForResponse(response => sessionView(response.url(), id), { timeout: 5000 }),
    page.evaluate(() => window.dispatchEvent(new CustomEvent('fitfinity:navigation', { detail: { path: location.hash } })))
      .then(() => expect(page.getByRole('status', { name: 'No connection', exact: true })).toHaveCount(0)),
  ])
  expect(retried.status()).toBe(200)
  await expect(field).toHaveValue(kind === 'plan' ? '17 kg' : `Retained ${kind} draft`)
  await (kind === 'plan' ? page : panel).getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true }).click()
  await expect(field).toHaveCount(0)
  await page.reload()
  await expect(page.getByText(kind === 'plan' ? 'Retained independent plan' : `Retained ${kind} draft`, { exact: true }).first()).toBeVisible()
  const context = await freshContext(browser, page)
  try {
    const next = await context.newPage()
    await signIn(next, 'owner', account(purpose))
    const saved = await read(next, `/api/sessions/${id}/details`)
    if (kind === 'plan') expect(saved.exercisePlan).toMatchObject([{ name: 'Retained independent plan', weight: '17 kg' }])
    else expect(saved[kind === 'outcome' ? 'trainerComments' : 'clientSummary']).toBe(`Retained ${kind} draft`)
    expect((await read(next, '/api/directory')).clients.find(row => row.id === foreign.id)).toEqual(foreign)
  } finally { await context.close() }
})

test('competing booking refresh preserves reviewed draft and stale rejection, then Cancel displays current times', async ({ page }, info) => {
  const { id } = await open(page, info, 'bookingrefresh')
  const panel = page.locator('.session-overview-panel')
  await panel.getByRole('button', { name: 'Edit', exact: true }).click()
  await page.getByLabel('Session start time', { exact: true }).fill('14:00')
  await page.getByLabel('Session end time', { exact: true }).fill('15:00')
  const review = await read(page, `/api/sessions/${id}/booking-review`)
  expect((await post(page, `/api/sessions/${id}/booking`, { expected: review.expected, date: review.session.date, startsAt: '16:00', endsAt: '17:00', trainerId: review.session.trainerId })).status()).toBe(200)
  const refreshed = page.waitForResponse(response => sessionView(response.url(), id))
  await staleFocus(page)
  expect((await refreshed).status()).toBe(200)
  await expect(page.getByLabel('Session start time', { exact: true })).toHaveValue('14:00')
  const writes = []
  page.on('request', request => {
    if (request.method() === 'POST' && request.url().endsWith(`/api/sessions/${id}/booking`)) writes.push(request)
  })
  // The return check already saw the newer booking. A stale edit cannot reach Confirm.
  await panel.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('alert')).toHaveText('The session changed and your edits weren’t saved — cancel your edit to see the latest details.')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(writes).toHaveLength(0)
  await expect(page.getByLabel('Session start time', { exact: true })).toHaveValue('14:00')
  await expect(page.getByLabel('Session end time', { exact: true })).toHaveValue('15:00')
  await panel.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(panel).toContainText('16:00–17:00')
  await expect(page.getByLabel('Session end time', { exact: true })).toHaveCount(0)
  expect((await read(page, `/api/sessions/${id}/details`)).session).toMatchObject({ startsAt: '16:00', endsAt: '17:00' })
  expect(writes).toHaveLength(0)
})

test('assignment change retires a Trainer plan draft while retaining only historical read access', async ({ page, browser }, info) => {
  const { id } = await open(page, info, 'planrevoked', 'trainer')
  await planDraft(page)
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Save exercise plan?', exact: true })).toBeVisible()
  const writes = []
  page.on('request', request => { if (request.method() === 'POST' && request.url().endsWith(`/api/sessions/${id}/plan`)) writes.push(request.url()) })
  const context = await freshContext(browser, page)
  try {
    const owner = await context.newPage()
    await signIn(owner, 'owner', account('planrevoked'))
    const review = await read(owner, `/api/sessions/${id}/booking-review`)
    const replacement = review.trainers.find(row => row.name === `${info.project.name} planrevoked Replacement`)
    expect(replacement).toBeTruthy()
    await owner.goto(`/#/sessions/${id}`)
    const overview = owner.locator('.session-overview-panel')
    await overview.getByRole('button', { name: 'Edit', exact: true }).click()
    await owner.getByLabel('Session start time', { exact: true }).fill('16:00')
    await owner.getByLabel('Session end time', { exact: true }).fill('17:00')
    await owner.getByRole('combobox', { name: 'Session trainer', exact: true }).click()
    await owner.getByRole('listbox', { name: 'Session trainer', exact: true }).getByRole('option', { name: replacement.name, exact: true }).click()
    await overview.getByRole('button', { name: 'Save', exact: true }).click()
    const changed = owner.waitForResponse(response => response.request().method() === 'POST' && response.url().endsWith(`/api/sessions/${id}/booking`))
    await owner.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true }).click()
    expect((await changed).status()).toBe(200)
    await expect(overview).toContainText('16:00–17:00')
    await expect(overview).toContainText(replacement.name)
    expect((await read(owner, `/api/sessions/${id}/details`)).session.trainerId).toBe(replacement.id)
    await staleFocus(page)
    await expect(page.getByLabel('Exercise 1 weight', { exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Start Plan', exact: true })).toHaveCount(0)
    await expect(page.getByRole('heading', { name: 'Session Overview', exact: true })).toBeVisible()
    await expect(page.getByRole('dialog', { name: 'Save exercise plan?', exact: true })).toHaveCount(0)
    expect(writes).toEqual([])
    await expect(page.getByRole('button', { name: 'Postpone', exact: true })).toHaveCount(0)
    expect((await apiRequest(page, 'GET', `/api/sessions/${id}/postponement-review`)).status()).toBe(404)
    expect((await apiRequest(page, 'GET', `/api/sessions/${id}/plan-review`)).status()).toBe(404)
    expect((await read(owner, `/api/sessions/${id}/details`)).exercisePlan).toEqual([])
  } finally { await context.close() }
})
