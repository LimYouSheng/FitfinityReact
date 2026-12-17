import { waitForDialogLayout } from '../tests/dialog-layout.js'
import { finishPreparation } from './mediaPreparation.js'
import { apiRequest, fetchRoute, test, expect, signIn, read, post, account, freshContext, openApprovalMessage } from './fixtures.js'

async function saveSummary(page, info, purpose) {
  await signIn(page, 'trainer', `${info.project.name}-${purpose}@example.test`, '/#/sessions')
  const directory = await read(page, '/api/directory')
  const client = directory.clients.find(row => row.name === `${info.project.name} ${purpose}`)
  expect(client).toBeTruthy()
  const sessions = (await read(page, '/api/session-calendar')).sessions
  expect(sessions).toHaveLength(2)
  const session = sessions.find(row => row.clientId === client.id && row.sessionNumber === 1)
  const before = await read(page, `/api/sessions/${session.id}/details`)
  await page.goto(`/#/sessions/${session.id}`)
  const panel = page.locator('.client-summary-panel')
  await panel.getByRole('button', { name: 'Edit', exact: true }).click()
  await panel.getByLabel('Client-facing summary', { exact: true }).fill('Summary to reverse after review.')
  await panel.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByRole('dialog', { name: 'Save client-facing summary?', exact: true }).getByRole('button', { name: 'Save Summary', exact: true }).click()
  await expect(page.getByText('Client-facing summary saved.', { exact: true })).toBeVisible()
  const notice = (await read(page, '/api/messages')).find(row => row.clientId === client.id && row.undo?.kind === 'session_change')
  expect(notice).toBeTruthy()
  await page.goto('/#/messages')
  await expect(noticeCard(page, notice).getByRole('button', { name: `Open ${notice.title}`, exact: true })).toBeVisible()
  return { session, client, before, notice }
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
  const receipt = page.waitForRequest(request => request.method() === 'GET' && request.url().endsWith(`/api/session-undos/${key}`))
  await detail.getByRole('button', { name: 'Check Undo', exact: true }).click()
  await receipt
}

function retained(after, before) {
  expect(after.clientSummary).toBe(before.clientSummary)
  for (const key of ['acknowledgementHistory', 'purchase', 'exerciseResults', 'trainerComments', 'whatsappOpenedAt', 'whatsappOpenCount']) expect(after[key]).toEqual(before[key])
  expect(after.session.status).toBe(before.session.status)
}

test('Trainer UI Undo persists after fresh login while keeping completion and credit evidence', async ({ page, browser }, info) => {
  const { session, before, notice } = await saveSummary(page, info, 'summaryundo')
  await confirmUndo(page, notice)
  await expect(noticeCard(page, notice).getByText('Undone', { exact: true })).toBeVisible()
  await page.reload()
  await expect(noticeCard(page, notice).getByText('Undone', { exact: true })).toBeVisible()
  const context = await freshContext(browser, page)
  try {
    const fresh = await context.newPage()
    await signIn(fresh, 'trainer', `${info.project.name}-summaryundo@example.test`, '/#/sessions')
    retained(await read(fresh, `/api/sessions/${session.id}/details`), before)
    expect((await read(fresh, '/api/messages')).find(row => row.id === notice.id).undo.status).toBe('undone')
  } finally { await context.close() }
})

test('lost committed Undo reconciles the private original receipt without a second write', async ({ page, browser }, info) => {
  const { session, before, notice } = await saveSummary(page, info, 'summaryundoloss')
  let writes = 0, key
  await page.route('**/api/session-changes/*/undo', async route => {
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
  expect((await read(page, `/api/session-undos/${key}`)).actionId).toBe(notice.undo.id)
  const context = await freshContext(browser, page)
  try {
    const owner = await context.newPage()
    await signIn(owner, 'owner', account('summaryundoloss'), '/#/sessions')
    expect((await apiRequest(owner, 'GET', `/api/session-undos/${key}`)).status()).toBe(404)
  } finally { await context.close() }
})

test('later writes and foreign changes cannot be overwritten through stale Undo controls', async ({ page, browser }, info) => {
  const { session, client, notice } = await saveSummary(page, info, 'summaryundostale')
  const viewed = await read(page, `/api/session-changes/${notice.undo.id}/undo-review`)
  const context = await freshContext(browser, page)
  try {
    const owner = await context.newPage()
    await signIn(owner, 'owner', account('summaryundostale'), '/#/sessions')
    const review = await read(owner, `/api/sessions/${session.id}/summary-review`)
    // The action is still eligible when the Trainer clicks it. Commit the
    // competing edit before the server checks the original Undo request.
    const reviewPath = `**/api/session-changes/${notice.undo.id}/undo-review`
    const hold = Promise.withResolvers()
    await page.route(reviewPath, async route => {
      await hold.promise
      await route.continue()
    }, { times: 1 })
    try {
      await Promise.all([page.waitForRequest(reviewPath), confirmUndo(page, notice)])
      expect((await post(owner, `/api/sessions/${session.id}/summary`, { expected: review.expected, summary: 'Later Owner correction' })).status()).toBe(200)
    } finally { hold.resolve() }
    await expect(page.getByRole('alert').filter({ hasText: /changed|review/i })).toBeVisible()
    expect((await post(page, `/api/session-changes/${notice.undo.id}/undo`, { expected: viewed.expected })).status()).toBe(409)

    // A fresh inbox must preserve the message without advertising a stale Undo.
    const refreshed = (await read(page, '/api/messages')).find(row => row.id === notice.id)
    expect(refreshed).toBeTruthy()
    expect(refreshed.undo ?? null).toBeNull()
    await page.reload()
    // Reload restores the exact message from history, even when titles repeat.
    expect(await page.evaluate(() => history.state.messageId)).toBe(notice.id)
    const detail = page.getByRole('dialog', { name: notice.title, exact: true })
    await expect(detail).toBeVisible()
    await expect(detail.getByRole('button', { name: `Undo ${notice.title}`, exact: true })).toHaveCount(0)
    expect((await read(owner, `/api/sessions/${session.id}/details`)).clientSummary).toBe('Later Owner correction')
    const foreign = (await read(owner, '/api/directory')).clients.find(row => row.name === `${info.project.name} summaryundoforeign`)
    expect(foreign.id).not.toBe(client.id)
    const foreignSession = (await read(owner, '/api/session-calendar')).sessions.find(row => row.clientId === foreign.id && row.sessionNumber === 1)
    const foreignReview = await read(owner, `/api/sessions/${foreignSession.id}/summary-review`)
    expect((await post(owner, `/api/sessions/${foreignSession.id}/summary`, { expected: foreignReview.expected, summary: 'Foreign summary retained' })).status()).toBe(200)
    const foreignNotice = (await read(owner, '/api/messages')).find(row => row.clientId === foreign.id && row.undo?.kind === 'session_change')
    expect((await apiRequest(page, 'GET', `/api/session-changes/${foreignNotice.undo.id}/undo-review`)).status()).toBe(404)
    expect((await post(page, `/api/session-changes/${foreignNotice.undo.id}/undo`, { expected: viewed.expected })).status()).toBe(404)
    expect((await read(owner, `/api/sessions/${foreignSession.id}/details`)).clientSummary).toBe('Foreign summary retained')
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
async function undoLatest(page, client) {
  const notices = (await read(page, '/api/messages')).filter(row => row.clientId === client.id && row.undo?.kind === 'session_change')
  expect(notices.length).toBeGreaterThan(0)
  await page.goto('/#/messages')
  await confirmUndo(page, notices[0])
  await expect(page.getByRole('dialog', { name: notices[0].title, exact: true }).getByRole('status')).toHaveText('Undone')
  await page.reload()
  expect((await read(page, '/api/messages')).find(row => row.id === notices[0].id).undo.status).toBe('undone')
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
  test(`${role} postponement Undo preserves bookings and proposal history after reload`, async ({ page }, info) => {
    const { client, sessions } = await openCohort(page, info, purpose, role)
    await page.getByRole('button', { name: 'Postpone', exact: true }).click()
    await page.getByRole('dialog', { name: 'Postpone this session?', exact: true }).getByRole('button', { name: 'Confirm', exact: true }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    const changed = (await read(page, '/api/session-calendar')).sessions.find(row => row.id === sessions[0].id)
    expect(changed.scheduleState).toBe(role === 'owner' ? 'open' : 'booked')
    await undoLatest(page, client)
    const restored = (await read(page, '/api/session-calendar')).sessions.filter(row => row.clientId === client.id).sort((a, b) => a.sessionNumber - b.sessionNumber)
    for (const [index, row] of restored.entries()) {
      for (const key of ['id', 'date', 'startsAt', 'endsAt', 'trainerId', 'sessionNumber', 'scheduleState']) expect(row[key]).toEqual(sessions[index][key])
    }
    if (role === 'trainer') {
      const requests = (await read(page, '/api/messages')).filter(row => row.clientId === client.id && row.request)
      expect(requests.some(row => row.request.status === 'cancelled')).toBe(true)
    }
  })
}

test('recording removal Undo restores original media identity and expiry with playable bytes', async ({ page }, info) => {
  const { client, sessions } = await openCohort(page, info, 'videoundo')
  const details = await read(page, `/api/sessions/${sessions[0].id}/details`)
  const item = details.exercisePlan[0], path = `/api/sessions/${sessions[0].id}/exercises/${item.id}/video`
  await page.getByRole('button', { name: 'Manage video for Recorded squat', exact: true }).click()
  await page.getByLabel('Attach video for Recorded squat', { exact: true }).setInputFiles('tests/fixtures/silent-one-second.webm')
  await finishPreparation(page)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const original = (await read(page, `${path}/review`)).media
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
  await expect(body.locator('.resource-loading')).toHaveCount(1)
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
  const notices = (await read(page, '/api/messages')).filter(row => row.clientId === client.id && row.undo?.kind === 'session_change')
  expect(notices).toHaveLength(2)
  await page.goto('/#/messages')
  await confirmUndo(page, notices[0])
  await expect(page.getByRole('dialog', { name: notices[0].title, exact: true }).getByRole('status')).toHaveText('Undone')
  await page.reload()
  expect((await read(page, `${path}/review`)).media).toMatchObject({ id: original.id, expiresAt: original.expiresAt })
  await page.goto(`/#/sessions/${sessions[0].id}`)
  await page.getByRole('button', { name: 'Manage video for Recorded squat', exact: true }).click()
  await expect(page.locator('video')).toHaveAttribute('src', /^blob:/)
})

test('Admin Undo waits for Owner approval and recovers a lost proposal without reversing twice', async ({ page, browser }, info) => {
  const scope = 'summaryundoapproval'
  const { session, before, notice } = await saveSummary(page, info, scope)
  // Contexts are independent. Keep sign-in and all writes in policy order.
  const [ownerContext, adminContext] = await Promise.all([freshContext(browser, page), freshContext(browser, page)])
  try {
    const [owner, admin] = await Promise.all([ownerContext.newPage(), adminContext.newPage()])
    await signIn(owner, 'owner', account(scope), '/#/messages/approvals')
    const actor = (await read(owner, '/api/staff/admins')).find(row => row.details.email === account(scope, 'admin'))
    expect(actor).toBeTruthy()
    expect((await post(owner, `/api/staff/admins/${actor.id}`, {
      expectedVersion: actor.version, operation: 'approvals', approvalNeeded: { ...actor.approvalNeeded, sessionContent: true },
    })).status()).toBe(200)
    await signIn(admin, 'admin', account(scope, 'admin'), '/#/messages')
    let writes = 0, key
    const path = '**/api/session-changes/*/undo'
    await admin.route(path, async route => {
      writes++; key = route.request().headers()['idempotency-key']
      const response = await fetchRoute(route)
      expect(response.status()).toBe(202)
      await route.abort('failed')
    })
    await confirmUndo(admin, notice)
    await expect(admin.getByRole('alert')).toBeVisible()
    await checkUndoReceipt(admin, notice, key)
    await admin.unroute(path)
    await expect(admin.getByRole('dialog', { name: notice.title, exact: true }).getByRole('status')).toHaveText('Undo submitted for Owner approval. The original change remains.')
    expect(writes).toBe(1)
    expect((await read(admin, `/api/sessions/${session.id}/details`)).clientSummary).toBe('Summary to reverse after review.')
    expect((await read(admin, '/api/admin-requests')).filter(row => row.operation === 'undo.sessionContent')).toHaveLength(1)
    await openApprovalMessage(owner, 'summaryundoapproval admin')
    await expect(owner.getByRole('heading', { name: 'Undo session content change', exact: true })).toBeVisible()
    await owner.getByRole('button', { name: 'Approve', exact: true }).click()
    await owner.getByRole('dialog', { name: 'Approve?', exact: true }).getByRole('button', { name: 'Approve', exact: true }).click()
    await expect(owner.getByText('summaryundoapproval admin · approved', { exact: true })).toBeVisible()
    await admin.reload()
    const [receipt, details, messages, foreignReceipt] = await Promise.all([
      read(admin, `/api/session-undos/${key}`),
      read(admin, `/api/sessions/${session.id}/details`),
      read(admin, '/api/messages'),
      apiRequest(owner, 'GET', `/api/session-undos/${key}`),
    ])
    expect(receipt.actionId).toBe(notice.undo.id)
    retained(details, before)
    expect(messages.find(row => row.id === notice.id).undo.status).toBe('undone')
    expect(foreignReceipt.status()).toBe(404)
  } finally { await Promise.all([adminContext.close(), ownerContext.close()]) }
})
