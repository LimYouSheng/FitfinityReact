import { drawSignature as draw } from '../tests/drawSignature.js'
import { signatureFixture } from '../src/test/fixtures/signature.js'
import { apiRequest, test, expect, signIn, read, post, account, freshContext } from './fixtures.js'

async function open(page, browser, info, purpose, role = 'trainer') {
  await signIn(page, role, role === 'trainer' ? `${info.project.name}-${purpose}@example.test` : account(purpose, role), '/#/sessions')
  const directory = await read(page, '/api/directory')
  const client = directory.clients.find(c => c.name === `${info.project.name} ${purpose}`)
  expect(client).toBeTruthy()
  const all = (await read(page, '/api/session-calendar')).sessions
  if (role === 'trainer') expect(all).toHaveLength(2)
  else expect(all.some(s => s.clientId !== client.id)).toBe(true)
  const session = all.find(s => s.clientId === client.id && s.sessionNumber === 1)
  if (role !== 'trainer') {
    await page.goto(`/#/sessions/${session.id}`)
    await expect(page.getByRole('button', { name: 'Trainer Sign', exact: true })).toBeDisabled()
    await switchToTrainer(page, info, purpose)
  }
  await page.goto(`/#/sessions/${session.id}`)
  // Hold the first review so this journey also exercises the disabled state.
  if (purpose === 'ack') {
    const { promise, resolve } = Promise.withResolvers()
    const review = `**/sessions/${session.id}/acknowledgement-review`
    await page.route(review, async route => {
      await promise
      await route.continue()
    }, { times: 1 })
    try {
      await Promise.all([
        page.waitForRequest(review),
        page.getByRole('button', { name: 'Trainer Sign', exact: true }).click(),
      ])
      const pad = page.getByRole('img', { name: 'Draw trainer signature' })
      await expect(pad).toHaveAttribute('aria-disabled', 'true')
      await expect(pad.locator('path')).toHaveCount(0)
      await expect(page.getByRole('dialog').getByRole('button', { name: 'Complete Session', exact: true })).toBeDisabled()
    } finally { resolve() }
  } else await page.getByRole('button', { name: 'Trainer Sign', exact: true }).click()
  await draw(page, 'Draw trainer signature')
  await page.getByRole('checkbox', { name: 'Record late / no-show instead' }).click()
  await page.getByLabel('Acknowledgement note').fill('Client absent; retained completion evidence.')
  return { client, session }
}
async function submit(page) {
  await page.getByRole('dialog', { name: 'Trainer signature', exact: true }).getByRole('button', { name: 'Complete Session', exact: true }).click()
}
async function switchToTrainer(page, info, purpose) {
  await page.goto('/#/account')
  await page.getByRole('button', { name: 'Open profile menu', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Sign Out', exact: true }).click()
  await page.getByRole('dialog', { name: 'Sign out?' }).getByRole('button', { name: 'Sign Out' }).click()
  await expect(page.getByRole('heading', { name: 'Sign in', exact: true })).toBeVisible()
  await signIn(page, 'trainer', `${info.project.name}-${purpose}@example.test`, '/#/sessions')
}
for (const [purpose, role] of [['ack', 'trainer'], ['ackadmin', 'admin']]) {
  test(`${role} session access preserves trainer-only completion and no-show correction with one credit`, async ({ page, browser }, info) => {
    const { session } = await open(page, browser, info, purpose, role)
    await submit(page)
    await expect(page.getByText('No-show recorded.', { exact: true })).toBeVisible()
    await page.reload()
    const panel = page.locator('.session-outcome-panel')
    await panel.getByRole('button', { name: 'Edit', exact: true }).click()
    await panel.getByRole('textbox', { name: 'Personal notes', exact: true }).fill('Outcome corrected after no-show, before client signature.')
    await panel.getByRole('button', { name: 'Save', exact: true }).click()
    await page.getByRole('dialog', { name: 'Save personal notes?', exact: true }).getByRole('button', { name: 'Save Notes', exact: true }).click()
    await expect(page.getByText('Personal notes saved.', { exact: true })).toBeVisible()
    const edited = await read(page, `/api/sessions/${session.id}/details`)
    expect(edited.purchase.used).toBe(1)
    expect(edited.acknowledgementHistory.map(a => a.method)).toEqual(['late_no_show'])
    await page.reload()
    await expect(page.getByText('Outcome corrected after no-show, before client signature.', { exact: true })).toBeVisible()
    await expect(page.getByLabel('Session status summary')).toHaveText('CompletedNo-show')
    const trainerSignature = page.getByRole('button', { name: 'View Trainer Signature', exact: true })
    await trainerSignature.click()
    const preview = page.getByRole('dialog', { name: 'View Signature', exact: true })
    await expect(preview).toContainText('Reason')
    const path = await preview.getByRole('img', { name: 'Saved trainer signature' }).locator('path').first().getAttribute('d')
    await preview.getByRole('button', { name: 'Close dialog' }).click()
    await page.getByRole('button', { name: 'Correct', exact: true }).click()
    await draw(page)
    await page.getByRole('dialog').getByRole('button', { name: 'Save Signature', exact: true }).click()
    await expect(page.getByText('Client signature saved.', { exact: true })).toBeVisible()
    await expect(page.getByLabel('Session status summary')).toHaveText('Completed')
    await trainerSignature.click()
    await expect(preview).toContainText('Original reason')
    await expect(preview).toContainText('Corrected')
    await expect(preview.getByRole('img', { name: 'Saved trainer signature' }).locator('path').first()).toHaveAttribute('d', path)
    await preview.getByRole('button', { name: 'Close dialog' }).click()
    await expect(page.getByRole('button', { name: 'View Client Signature' })).toBeVisible()
    const context = await freshContext(browser, page), next = await context.newPage()
    await signIn(next, role, role === 'trainer' ? `${info.project.name}-${purpose}@example.test` : account(purpose, role), `/#/sessions/${session.id}`)
    const after = await read(next, `/api/sessions/${session.id}/details`)
    expect(after.session.status).toBe('completed')
    expect(after.purchase.used).toBe(1)
    expect(after.trainerComments).toBe('Outcome corrected after no-show, before client signature.')
    expect(after.exerciseResults).toEqual(edited.exerciseResults)
    expect(after.signoffHistory.map(row => row.kind)).toEqual(['trainer', 'client'])
    expect(after.signoffHistory[0]).toEqual(edited.signoffHistory[0])
    expect(after.acknowledgementHistory.map(a => a.method)).toEqual(['late_no_show', 'signature'])
    expect(after.acknowledgementHistory[1].signature[0].length).toBeGreaterThan(2)
    expect(after.whatsappOpenCount).toBe(0)
    await next.goto(`/#/sessions/${session.id}`)
    await expect(next.getByRole('button', { name: 'View Client Signature' })).toBeVisible()
    await context.close()
  })
}

test('stale completion cannot debit twice and foreign records stay denied', async ({ page, browser }, info) => {
  const { client, session } = await open(page, browser, info, 'ackstale')
  const context = await freshContext(browser, page), staff = await context.newPage()
  await signIn(staff, 'owner', account('ackstale'), `/#/sessions/${session.id}`)
  const viewed = await read(staff, `/api/sessions/${session.id}/acknowledgement-review`)
  const winnerContext = await freshContext(browser, page), winner = await winnerContext.newPage()
  await signIn(winner, 'trainer', `${info.project.name}-ackstale@example.test`, `/#/sessions/${session.id}`)
  expect((await post(winner, `/api/sessions/${session.id}/acknowledgement`, { expected: viewed.expected, method: 'late_no_show', trainerSignature: signatureFixture })).ok()).toBe(true)
  await winnerContext.close()
  const rejected = page.waitForResponse(response => response.request().method() === 'POST' && response.url().endsWith(`/api/sessions/${session.id}/acknowledgement`))
  await submit(page)
  expect((await rejected).status()).toBe(409)
  await expect(page.getByRole('alert').filter({ hasText: /changed|reload/i })).toBeVisible()
  await expect(page.getByLabel('Acknowledgement note')).toHaveValue('Client absent; retained completion evidence.')
  expect((await read(staff, `/api/sessions/${session.id}/details`)).purchase.used).toBe(1)
  const foreign = (await read(staff, '/api/session-calendar')).sessions.find(s => s.clientId !== client.id)
  expect(foreign).toBeTruthy()
  expect((await apiRequest(page, 'GET', `/api/sessions/${foreign.id}/acknowledgement-review`)).status()).toBe(404)
  expect((await post(page, `/api/sessions/${foreign.id}/acknowledgement`, { expected: viewed.expected, method: 'late_no_show' })).status()).toBe(404)
  await context.close()
})

test('lost committed acknowledgement freezes intent and recovers one private receipt', async ({ page, browser }, info) => {
  await page.addInitScript(() => {
    const fetch = window.fetch.bind(window)
    const held = new Promise(resolve => { window.releaseAcknowledgement = resolve })
    window.ackWrites = 0
    window.fetch = async (url, options) => {
      const response = await fetch(url, options)
      if (options?.method === 'POST' && /\/api\/sessions\/[^/]+\/acknowledgement$/.test(String(url))) {
        await held
        window.ackWrites++
        window.ackKey = options.headers['Idempotency-Key']
        if (window.ackWrites === 1 && response.ok) { await response.clone().text(); throw new TypeError('Lost committed acknowledgement') }
      }
      return response
    }
  })
  const { session } = await open(page, browser, info, 'ackloss')
  const dialog = page.getByRole('dialog', { name: 'Trainer signature', exact: true })
  await submit(page)
  try {
    await expect(dialog.getByRole('button', { name: 'Saving', exact: true })).toBeDisabled()
    await expect(dialog.getByLabel('Acknowledgement note')).toBeDisabled()
    await expect(dialog.getByRole('button', { name: 'Cancel', exact: true })).toBeDisabled()
  } finally {
    await page.evaluate(() => window.releaseAcknowledgement())
  }
  // Saving also disables the fields. Only the recovery action establishes
  // that the committed response was lost and the original intent is frozen.
  await expect(dialog.getByRole('button', { name: 'Check original acknowledgement', exact: true })).toBeEnabled()
  await expect(dialog.getByLabel('Acknowledgement note')).toBeDisabled()
  await expect(dialog.getByRole('button', { name: 'Cancel', exact: true })).toBeDisabled()
  const key = await page.evaluate(() => window.ackKey)
  expect(key).toBeTruthy()
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.getByRole('heading', { name: 'Session acknowledgement', exact: true, level: 2 })).toBeVisible()
  await expect(page.getByRole('dialog', { name: 'Trainer signature', exact: true })).toHaveCount(0)
  const recovered = page.waitForResponse(response => response.request().method() === 'GET' && response.url().endsWith(`/api/session-acknowledgements/${key}`))
  await page.getByRole('button', { name: 'Save original request', exact: true }).click()
  expect((await recovered).status()).toBe(200)
  await expect(page.getByText('Original session acknowledgement confirmed.', { exact: true })).toBeVisible()
  expect(await page.evaluate(() => window.ackWrites)).toBe(1)
  expect((await read(page, `/api/session-acknowledgements/${key}`)).used).toBe(1)
  const context = await freshContext(browser, page), staff = await context.newPage()
  await signIn(staff, 'owner', account('ackloss'), '/#/sessions')
  expect((await apiRequest(staff, 'GET', `/api/session-acknowledgements/${key}`)).status()).toBe(404)
  const after = await read(staff, `/api/sessions/${session.id}/details`)
  expect(after.purchase.used).toBe(1)
  expect(after.acknowledgementHistory).toHaveLength(1)
  await context.close()
})


test('another-tab logout retires the private signature confirmation without completing or debiting', async ({ page, browser }, info) => {
  await page.goto('/')
  const observerContext = await freshContext(browser, page), observer = { request: observerContext.request }
  try {
  // The independent Owner only audits records; it does not need a rendered dashboard.
  const authenticateObserver = async () => {
    const headers = { Origin: new URL(page.url()).origin }
    const login = await apiRequest(observer, 'POST', '/auth/sign-in', {
      headers, data: { email: account('acklogout'), password: 'browser-test-password-only' },
    })
    expect(login.status()).toBe(200)
    const challenge = await apiRequest(observer, 'POST', '/auth/challenge', { headers, data: { code: '123456' } })
    expect(challenge.status()).toBe(200)
    expect((await read(observer, '/me')).user.email).toBe(account('acklogout'))
  }
  await Promise.all([signIn(page, 'trainer', `${info.project.name}-acklogout@example.test`, '/#/sessions'), authenticateObserver()])
  const [directory, calendar] = await Promise.all([
    read(observer, '/api/directory'), read(observer, '/api/session-calendar'),
  ])
  const client = directory.clients.find(row => row.name === `${info.project.name} acklogout`)
  const sessions = calendar.sessions
  const session = sessions.find(row => row.clientId === client.id && row.sessionNumber === 1)
  const foreign = sessions.find(row => row.clientId !== client.id)
  expect(foreign).toBeTruthy()
  const [before, foreignBefore] = await Promise.all([
    read(page, `/api/sessions/${session.id}/details`),
    read(observer, `/api/sessions/${foreign.id}/details`),
  ])
  const writes = []
  page.on('request', request => { if (request.method() === 'POST' && request.url().endsWith('/acknowledgement')) writes.push(request.url()) })
  await page.goto(`/#/sessions/${session.id}`)
  await page.getByRole('button', { name: 'Client Sign', exact: true }).click()
  await draw(page)
  await page.getByRole('dialog').getByRole('button', { name: 'Save Signature', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.getByRole('button', { name: 'Trainer Sign', exact: true }).click()
  await draw(page, 'Draw trainer signature')
  await expect(page.getByRole('button', { name: 'Complete Session', exact: true })).toBeEnabled()
  const otherTab = await page.context().newPage()
  await otherTab.goto('/#/account')
  await otherTab.getByRole('button', { name: 'Open profile menu', exact: true }).click()
  await otherTab.getByRole('menuitem', { name: 'Sign Out', exact: true }).click()
  await otherTab.getByRole('dialog', { name: 'Sign out?' }).getByRole('button', { name: 'Sign Out' }).click()
  await expect(otherTab.getByRole('heading', { name: 'Sign in', exact: true })).toBeVisible()
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.getByRole('heading', { name: 'Sign in', exact: true })).toBeVisible()
  await expect(page.getByRole('dialog', { name: 'Trainer signature', exact: true })).toHaveCount(0)
  await expect(page.getByRole('img', { name: 'Draw trainer signature' })).toHaveCount(0)
  expect((await apiRequest(page, 'GET', `/api/sessions/${session.id}/details`)).status()).toBe(401)
  expect(writes).toEqual([])
  await otherTab.close()
  const context = await freshContext(browser, page)
  try {
    const next = await context.newPage()
    await signIn(next, 'trainer', `${info.project.name}-acklogout@example.test`, '/#/sessions')
    const [after, foreignAfter] = await Promise.all([
      read(next, `/api/sessions/${session.id}/details`),
      read(observer, `/api/sessions/${foreign.id}/details`),
    ])
    expect(after.session.status).toBe(before.session.status)
    expect(after.purchase.used).toBe(before.purchase.used)
    expect(after.acknowledgementHistory).toEqual(before.acknowledgementHistory)
    expect(foreignAfter).toEqual(foreignBefore)
    await next.goto(`/#/sessions/${session.id}`)
    await expect(next.getByRole('button', { name: 'View Client Signature', exact: true })).toBeVisible()
    expect(after.signoffHistory.map(row => row.kind)).toEqual(['client'])
    await next.getByRole('button', { name: 'Trainer Sign', exact: true }).click()
    await draw(next, 'Draw trainer signature')
    await submit(next)
    await expect(next.getByRole('button', { name: 'View Trainer Signature' })).toBeVisible()
    await expect(next.getByRole('button', { name: 'View Client Signature' })).toBeVisible()
    await next.reload()
    const saved = await read(next, `/api/sessions/${session.id}/details`)
    expect(saved.purchase.used).toBe(before.purchase.used + 1)
    expect(saved.acknowledgementHistory).toHaveLength(1)
  } finally { await context.close() }
  } finally { await observerContext.close() }
})
