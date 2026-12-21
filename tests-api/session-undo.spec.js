import { waitForDialogLayout } from '../tests/dialog-layout.js'
import { finishPreparation } from './mediaPreparation.js'
import { apiRequest, fetchRoute, test, expect, signIn, read, post, account, freshContext } from './fixtures.js'

async function changeBooking(page, info, purpose) {
  await signIn(page, 'trainer', `${info.project.name}-${purpose}@example.test`, '/#/sessions')
  const directory = await read(page, '/api/directory')
  const client = directory.clients.find(row => row.name === `${info.project.name} ${purpose}`)
  expect(client).toBeTruthy()
  const sessions = (await read(page, '/api/session-calendar')).sessions
  expect(sessions).toHaveLength(2)
  const session = sessions.find(row => row.clientId === client.id && row.sessionNumber === 1)
  const inbox = await read(page, '/api/messages')
  await page.goto(`/#/sessions/${session.id}`)
  const panel = page.locator('.client-summary-panel')
  await panel.getByRole('button', { name: 'Edit', exact: true }).click()
  await panel.getByLabel('Client-facing summary', { exact: true }).fill('Summary survives a booking change.')
  await panel.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByRole('dialog', { name: 'Save client-facing summary?', exact: true }).getByRole('button', { name: 'Save Summary', exact: true }).click()
  await expect(page.getByText('Client-facing summary saved.', { exact: true })).toBeVisible()
  expect(await read(page, '/api/messages')).toEqual(inbox)
  const before = await read(page, `/api/sessions/${session.id}/details`)
  expect(before.clientSummary).toBe('Summary survives a booking change.')
  const upcoming = sessions.find(row => row.sessionNumber === 2)
  await page.goto(`/#/sessions/${upcoming.id}`)
  const overview = page.locator('.session-overview-panel')
  await overview.getByRole('button', { name: 'Edit', exact: true }).click()
  await overview.getByLabel('Requested start time').fill('12:00')
  await overview.getByLabel('Requested end time').fill('13:00')
  await overview.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByRole('dialog', { name: 'Change session time?', exact: true }).getByRole('button', { name: 'Save Changes', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect((await read(page, `/api/sessions/${upcoming.id}/details`)).session.startsAt).toBe('12:00')
  const notice = (await read(page, '/api/messages')).find(row => row.clientId === client.id && row.sessionId === upcoming.id)
  expect(notice.title).toBe('Session details saved: ' + client.name)
  expect(notice.undo).toBeFalsy()
  await page.goto('/#/messages')
  await expect(noticeCard(page, notice).getByRole('button', { name: `Open ${notice.title}`, exact: true })).toBeVisible()
  return { session, client, before, notice, upcoming }
}

function noticeCard(page, notice) {
  return page.getByRole('article').filter({ has: page.locator(`time[datetime="${notice.createdAt}"]`) }).filter({ has: page.getByRole('button', { name: `Open ${notice.title}`, exact: true }) })
}

async function confirmUndo(page, notice) {
  const detail = page.getByRole('dialog', { name: notice.title, exact: true })
  if (!await detail.isVisible()) await noticeCard(page, notice).getByRole('button', { name: `Open ${notice.title}`, exact: true }).click()
  await detail.getByRole('button', { name: `Undo ${notice.title}`, exact: true }).click()
  await page.getByRole('dialog', { name: 'Undo session change?', exact: true }).getByRole('button', { name: 'Undo Change', exact: true }).click()
}

async function checkUndoReceipt(page, notice, key) {
  const detail = page.getByRole('dialog', { name: notice.title, exact: true })
  const receipt = page.waitForRequest(request => request.method() === 'GET' && request.url().endsWith(`/api/package-undos/${key}`))
  await detail.getByRole('button', { name: 'Check Undo', exact: true }).click()
  await receipt
}

function retained(after, before) {
  expect(after.clientSummary).toBe(before.clientSummary)
  for (const key of ['acknowledgementHistory', 'purchase', 'exerciseResults', 'trainerComments', 'whatsappOpenedAt', 'whatsappOpenCount']) expect(after[key]).toEqual(before[key])
  expect(after.session.status).toBe(before.session.status)
}

test('Trainer booking persists without Undo after quiet summary edit and fresh login', async ({ page, browser }, info) => {
  const { session, before, notice, upcoming } = await changeBooking(page, info, 'summaryundo')
  await noticeCard(page, notice).getByRole('button', { name: 'Open ' + notice.title, exact: true }).click()
  const detail = page.getByRole('dialog', { name: notice.title, exact: true })
  await expect(detail).toBeVisible()
  await expect(detail.getByRole('button', { name: /^Undo / })).toHaveCount(0)
  expect((await apiRequest(page, 'GET', `/api/session-changes/${notice.id}/undo-review`)).status()).toBe(404)
  expect((await post(page, `/api/session-changes/${notice.id}/undo`, { expected: 'a'.repeat(64) })).status()).toBe(405)
  const context = await freshContext(browser, page)
  try {
    const fresh = await context.newPage()
    await signIn(fresh, 'trainer', `${info.project.name}-summaryundo@example.test`, '/#/sessions')
    expect((await read(fresh, `/api/sessions/${upcoming.id}/details`)).session.startsAt).toBe('12:00')
    retained(await read(fresh, `/api/sessions/${session.id}/details`), before)
    expect((await read(fresh, '/api/messages')).find(row => row.id === notice.id).undo).toBeFalsy()
  } finally { await context.close() }
})

async function combinedDeletion(page, info, purpose) {
  const client = (await read(page, '/api/directory')).clients.find(row => row.name === `${info.project.name} ${purpose}`)
  const bookings = async () => (await read(page, '/api/session-calendar')).sessions.filter(row => row.clientId === client.id)
  const initial = await bookings()
  expect(initial).toHaveLength(2)
  const session = initial.find(row => row.sessionNumber === 1)
  const before = await read(page, `/api/sessions/${session.id}/details`)
  const ids = new Set((await read(page, '/api/messages')).map(row => row.id))
  await page.goto(`/#/clients/${client.id}`)
  const menu = page.locator('details.profile-menu')
  await expect(menu).toBeVisible()
  if (await menu.locator('summary').isVisible() && await menu.getAttribute('open') === null) await menu.locator('summary').click()
  await menu.getByRole('button', { name: 'Package', exact: true }).click()
  await page.getByRole('button', { name: 'Deactivate Package', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('checkbox').check()
  await dialog.getByRole('button', { name: 'Deactivate Package', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  expect((await bookings()).map(row => row.id)).toEqual([session.id])
  const fresh = (await read(page, '/api/messages')).filter(row => !ids.has(row.id) && row.clientId === client.id)
  expect(fresh).toHaveLength(1)
  const notice = fresh[0]
  expect(notice.undo).toMatchObject({ kind: 'package_deletion', count: 1, notice: 'The package will also be reactivated.' })
  await page.goto('/#/messages')
  return { session, before, notice, client, initial, bookings }
}

test('lost committed Undo reconciles the private original receipt without a second write', async ({ page, browser }, info) => {
  await signIn(page, 'owner', account('summaryundoloss'), '/#/clients')
  const { session, before, notice, initial, bookings, client } = await combinedDeletion(page, info, 'summaryundoloss')
  let writes = 0, key
  await page.route('**/api/package-actions/*/undo', async route => {
    writes++; key = route.request().headers()['idempotency-key']
    const response = await fetchRoute(route)
    expect(response.status()).toBe(200)
    await route.abort('failed')
  })
  await confirmUndo(page, notice)
  await expect(page.getByRole('alert')).toBeVisible()
  const detail = page.getByRole('dialog', { name: notice.title, exact: true })
  await expect(detail.getByRole('button', { name: 'Check Undo' })).toBeEnabled()
  await detail.getByRole('button', { name: 'Close message' }).click()
  await noticeCard(page, notice).getByRole('button', { name: `Open ${notice.title}`, exact: true }).click()
  await checkUndoReceipt(page, notice, key)
  await expect(noticeCard(page, notice).getByText('Undone', { exact: true })).toBeVisible()
  expect(writes).toBe(1)
  retained(await read(page, `/api/sessions/${session.id}/details`), before)
  expect((await read(page, `/api/package-undos/${key}`)).status).toBe('undone')
  expect((await bookings()).map(row => row.id).sort()).toEqual(initial.map(row => row.id).sort())
  expect((await read(page, '/api/directory')).clients.find(row => row.id === client.id).purchases[0].status).toBe('active')
  const context = await freshContext(browser, page)
  try {
    const owner = await context.newPage()
    await signIn(owner, 'admin', account('summaryundoloss', 'admin'), '/#/sessions')
    expect((await apiRequest(owner, 'GET', `/api/package-undos/${key}`)).status()).toBe(404)
  } finally { await context.close() }
})

test('stale or unauthorized package Undo cannot restore any part of a deleted batch', async ({ page, browser }, info) => {
  await signIn(page, 'owner', account('summaryundostale'), '/#/clients')
  const { notice, bookings, client, initial } = await combinedDeletion(page, info, 'summaryundostale')
  const path = `/api/package-actions/${notice.undo.id}/undo`
  const viewed = await read(page, path + '-review')
  const context = await freshContext(browser, page)
  try {
    const trainer = await context.newPage()
    await signIn(trainer, 'trainer', `${info.project.name}-summaryundoforeign@example.test`, '/#/sessions')
    expect((await apiRequest(trainer, 'GET', path + '-review')).status()).toBe(403)
    expect((await post(trainer, path, { expected: viewed.expected })).status()).toBe(403)
    const competing = await post(page, path, { expected: viewed.expected })
    expect(competing.status()).toBe(200)
    expect((await post(page, path, { expected: viewed.expected })).status()).toBe(409)
    expect((await bookings()).map(row => row.id).sort()).toEqual(initial.map(row => row.id).sort())
    expect((await read(page, '/api/directory')).clients.find(row => row.id === client.id).purchases[0].status).toBe('active')
  } finally { await context.close() }
})

async function openCohort(page, info, purpose, role = 'trainer') {
  await signIn(page, role, role === 'trainer' ? `${info.project.name}-${purpose}@example.test` : account(purpose), '/#/sessions')
  const client = (await read(page, '/api/directory')).clients.find(row => row.name === `${info.project.name} ${purpose}`)
  const sessions = (await read(page, '/api/session-calendar')).sessions.filter(row => row.clientId === client.id).sort((a, b) => a.sessionNumber - b.sessionNumber)
  expect(sessions).toHaveLength(2)
  await page.goto(`/#/sessions/${sessions[0].id}`)
  return { client, sessions }
}
test('plan UI preserves saved plan without offering Undo after reload', async ({ page }, info) => {
  const { client, sessions } = await openCohort(page, info, 'planundo')
  await page.getByRole('button', { name: 'Start Plan', exact: true }).click()
  await page.getByRole('combobox', { name: 'Exercise 1 name', exact: true }).click()
  await page.getByRole('button', { name: 'Custom Exercise', exact: true }).click()
  await page.getByLabel('Exercise 1 custom name', { exact: true }).fill('Undo custom squat')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByRole('dialog', { name: 'Save exercise plan?', exact: true }).getByRole('button', { name: 'Save Plan', exact: true }).click()
  await expect(page.getByText('Exercise plan saved.', { exact: true })).toBeVisible()
  expect((await read(page, `/api/sessions/${sessions[0].id}/details`)).exercisePlan).toHaveLength(1)
  await page.reload()
  await expect(page.getByText('Undo custom squat', { exact: true }).first()).toBeVisible()
  const notices = (await read(page, '/api/messages')).filter(row => row.clientId === client.id && row.sessionId === sessions[0].id)
  expect(notices.filter(row => row.undo)).toEqual([])
  expect((await read(page, `/api/sessions/${sessions[0].id}/details`)).exercisePlan[0].name).toBe('Undo custom squat')
})

for (const [purpose, role] of [['postponeundo', 'owner'], ['postponeundoproposal', 'trainer']]) {
  test(`${role} postponement keeps a booking alert without Undo after reload`, async ({ page }, info) => {
    const { client, sessions } = await openCohort(page, info, purpose, role)
    await page.getByRole('button', { name: 'Postpone', exact: true }).click()
    await page.getByRole('dialog', { name: 'Postpone this session?', exact: true }).getByRole('button', { name: 'Confirm', exact: true }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    const changed = (await read(page, '/api/session-calendar')).sessions.find(row => row.id === sessions[0].id)
    expect(changed.scheduleState).toBe('open')
    await page.reload()
    const notices = (await read(page, '/api/messages')).filter(row => row.clientId === client.id)
    expect(notices.length).toBeGreaterThan(0)
    expect(notices.filter(row => row.undo)).toEqual([])
    const saved = (await read(page, '/api/session-calendar')).sessions.filter(row => row.clientId === client.id)
    expect(saved.find(row => row.id === changed.id)).toEqual(changed)
    const other = saved.find(row => row.id === sessions[1].id)
    for (const key of ['date', 'startsAt', 'endsAt', 'trainerId', 'scheduleState']) expect(other[key]).toEqual(sessions[1][key])
    if (role === 'trainer') {
      const requests = (await read(page, '/api/messages')).filter(row => row.clientId === client.id && row.request)
      expect(requests).toHaveLength(0)
    }
  })
}

test('recording save and removal preserve playback and create no inbox messages or Undo', async ({ page }, info) => {
  const { client, sessions } = await openCohort(page, info, 'videoundo')
  const details = await read(page, `/api/sessions/${sessions[0].id}/details`)
  const item = details.exercisePlan[0], path = `/api/sessions/${sessions[0].id}/exercises/${item.id}/video`
  await page.getByRole('button', { name: 'Manage video for Recorded squat', exact: true }).click()
  await page.getByLabel('Attach video for Recorded squat', { exact: true }).setInputFiles('tests/fixtures/silent-one-second.webm')
  await finishPreparation(page)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const original = (await read(page, `${path}/review`)).media
  expect(original.id).toBeTruthy()
  expect((await read(page, '/api/messages')).filter(row => row.clientId === client.id)).toHaveLength(0)
  await page.reload()
  let releasePreview, previewFetched
  const heldPreview = new Promise(resolve => { releasePreview = resolve })
  const fetchedPreview = new Promise(resolve => { previewFetched = resolve })
  await page.route(`**${path}`, async route => {
    const response = await fetchRoute(route)
    previewFetched()
    await heldPreview
    await route.fulfill({ response })
  })
  await page.getByRole('button', { name: 'Manage video for Recorded squat', exact: true }).click()
  await fetchedPreview
  const remove = page.getByRole('button', { name: 'Remove saved video', exact: true })
  const body = page.getByRole('dialog').locator('.modal-body')
  const loader = body.getByRole('status').filter({ hasText: 'Loading saved video…' })
  await expect(loader).toHaveCount(1)
  await expect(loader).toBeVisible()
  await expect(body.locator('.resource-spinner')).toHaveCount(1)
  await expect(body.locator('.page-load-content, .section-loading-overlay, [inert]')).toHaveCount(0)
  await expect(body.locator('.exercise-video-caption, .exercise-video-meta')).toHaveCount(0)
  await expect(remove).toBeEnabled()
  await waitForDialogLayout(body)
  const previewBox = await body.locator('.exercise-video-preview').boundingBox(), loaderBox = await loader.boundingBox()
  expect(loaderBox.x).toBeGreaterThanOrEqual(previewBox.x)
  expect(loaderBox.y).toBeGreaterThanOrEqual(previewBox.y)
  expect(loaderBox.x + loaderBox.width).toBeLessThanOrEqual(previewBox.x + previewBox.width)
  expect(loaderBox.y + loaderBox.height).toBeLessThanOrEqual(previewBox.y + previewBox.height)
  releasePreview()
  await expect(page.locator('video')).toHaveAttribute('src', /^blob:/)
  await expect(body.locator('.section-loading-overlay')).toHaveCount(0)
  await expect(remove).toBeEnabled()
  await page.unroute(`**${path}`)
  await remove.click()
  await page.getByRole('dialog').getByRole('button', { name: 'Remove Video', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(await read(page, path)).toBeNull()
  await page.reload()
  expect((await read(page, `${path}/review`)).media).toBeNull()
  expect((await read(page, '/api/messages')).filter(row => row.clientId === client.id)).toHaveLength(0)
})

test('Admin Undo recovers a lost direct save without reversing twice', async ({ page, browser }, info) => {
  const scope = 'summaryundoapproval'
  await page.goto('/')
  // Contexts are independent. Keep sign-in and all writes in policy order.
  const [ownerContext, adminContext] = await Promise.all([freshContext(browser, page), freshContext(browser, page)])
  try {
    const [owner, admin] = await Promise.all([ownerContext.newPage(), adminContext.newPage()])
    await signIn(owner, 'owner', account(scope), '/#/messages/approvals')
    const actor = (await read(owner, '/api/staff/admins')).find(row => row.details.email === account(scope, 'admin'))
    expect(actor).toBeTruthy()
    expect((await post(owner, `/api/staff/admins/${actor.id}`, {
      expectedVersion: actor.version, operation: 'approvals', approvalNeeded: { ...actor.approvalNeeded, clientPackages: false },
    })).status()).toBe(200)
    await signIn(admin, 'admin', account(scope, 'admin'), '/#/messages')
    const { session, before, notice } = await combinedDeletion(admin, info, scope)
    let writes = 0, key
    const path = '**/api/package-actions/*/undo'
    await admin.route(path, async route => {
      writes++; key = route.request().headers()['idempotency-key']
      const response = await fetchRoute(route)
      expect(response.status()).toBe(200)
      await route.abort('failed')
    })
    await confirmUndo(admin, notice)
    await expect(admin.getByRole('alert')).toBeVisible()
    await checkUndoReceipt(admin, notice, key)
    await admin.unroute(path)
    expect(writes).toBe(1)
    expect((await read(admin, '/api/admin-requests')).filter(row => row.operation === 'undo.clientPackages')).toHaveLength(0)
    await admin.reload()
    const [receipt, details, messages, foreignReceipt] = await Promise.all([
      read(admin, `/api/package-undos/${key}`),
      read(admin, `/api/sessions/${session.id}/details`),
      read(admin, '/api/messages'),
      apiRequest(owner, 'GET', `/api/package-undos/${key}`),
    ])
    expect(receipt.status).toBe('undone')
    retained(details, before)
    expect(messages.find(row => row.id === notice.id).undo.status).toBe('undone')
    expect(foreignReceipt.status()).toBe(404)
  } finally { await Promise.all([adminContext.close(), ownerContext.close()]) }
})
