import { apiRequest, focusClientProfile, test, expect, signIn, read, post, account, freshContext } from './fixtures.js'

async function open(page, info, purpose, role = 'trainer') {
  await page.addInitScript(() => {
    window.reportFiles = []
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: ({ files }) => files?.length === 1 })
    Object.defineProperty(navigator, 'share', { configurable: true, value: async ({ files }) => {
      if (files.length !== 1) throw new Error('Expected one progress file')
      const [file] = files
      window.reportFiles.push({ name: file.name, type: file.type, header: await file.slice(0, 5).text(), size: file.size })
    } })
  })
  await signIn(page, role, role === 'trainer' ? `${info.project.name}-${purpose}@example.test` : account(purpose, role))
  const client = (await read(page, '/api/directory')).clients.find(c => c.name === `${info.project.name} ${purpose}`)
  expect(client).toBeTruthy()
  const all = (await read(page, '/api/session-calendar')).sessions
  if (role === 'trainer') expect(all).toHaveLength(2)
  else expect(all.some(s => s.clientId !== client.id)).toBe(true)
  const session = all.find(s => s.clientId === client.id && s.sessionNumber === 1)
  await page.goto(`/#/clients/${client.id}/progress/${session.purchaseId}`)
  await expect(page.getByRole('button', { name: 'Share Progress Report PDF', exact: true })).toBeEnabled()
  return { client, session }
}
async function share(page) {
  const button = page.getByRole('button', { name: 'Share Progress Report PDF', exact: true })
  await expect(page.getByRole('button', { name: /Download Progress|Email Report/ })).toHaveCount(0)
  await button.click()
  await expect(page.getByRole('status').filter({ hasText: 'Tap Share again to send or save your PDF.' })).toBeVisible()
  expect(await page.evaluate(() => window.reportFiles)).toEqual([])
  await button.click()
  await expect.poll(() => page.evaluate(() => window.reportFiles.length)).toBe(1)
  const [file] = await page.evaluate(() => window.reportFiles)
  expect(file.name).toMatch(/progress-report\.pdf$/)
  expect(file.type).toBe('application/pdf')
  expect(file.header).toBe('%PDF-')
  expect(file.size).toBeGreaterThan(500)
}
for (const [purpose, role] of [['report', 'trainer'], ['reportadmin', 'admin']]) {
  test(`${role} actual PDF share persists one scoped audit visible to fresh-login operations`, async ({ page, browser }, info) => {
    const { client, session } = await open(page, info, purpose, role)
    const recorded = page.waitForResponse(r => r.url().endsWith(`/api/clients/${client.id}/report-actions`) && r.request().method() === 'POST')
    await share(page)
    expect((await recorded).status()).toBe(200)
    await page.reload()
    if (role === 'trainer') {
      await expect(page.getByRole('button', { name: 'View Export/WhatsApp History', exact: true })).toHaveCount(0)
      expect((await apiRequest(page, 'GET', `/api/clients/${client.id}/report-history`)).status()).toBe(403)
    }
    const context = await freshContext(browser, page), staff = await context.newPage()
    await signIn(staff, 'owner', account(purpose))
    const rows = await read(staff, `/api/clients/${client.id}/report-history?purchase_id=${session.purchaseId}`)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ clientId: client.id, packageId: session.purchaseId, kind: 'pdf_share_opened' })
    expect(rows[0].by.name).toBeTruthy()
    await staff.goto(`/#/clients/${client.id}/progress/${session.purchaseId}`)
    await expect(staff.getByRole('button', { name: 'Share Progress Report PDF', exact: true })).toBeEnabled()
    await expect(staff.getByRole('button', { name: /Download Progress|Email Report|View Export/ })).toHaveCount(0)
    await context.close()
  })
}

test('report actions reject foreign clients, forged actors, mismatched packages and conflicting keys', async ({ page, browser }, info) => {
  const { client, session } = await open(page, info, 'reportforeign')
  const context = await freshContext(browser, page), staff = await context.newPage()
  await signIn(staff, 'owner', account('reportforeign'))
  const foreign = (await read(staff, '/api/session-calendar')).sessions.find(s => s.clientId !== client.id)
  expect(foreign).toBeTruthy()
  const body = { purchaseId: session.purchaseId, kind: 'pdf_share_opened' }
  expect((await post(page, `/api/clients/${foreign.clientId}/report-actions`, { ...body, purchaseId: foreign.purchaseId })).status()).toBe(404)
  expect((await post(page, `/api/clients/${client.id}/report-actions`, { ...body, purchaseId: foreign.purchaseId })).status()).toBe(404)
  expect((await post(page, `/api/clients/${client.id}/report-actions`, { ...body, actorId: foreign.trainerId })).status()).toBe(422)
  const key = crypto.randomUUID()
  const first = await post(page, `/api/clients/${client.id}/report-actions`, body, key)
  expect(first.ok()).toBe(true)
  expect(await (await post(page, `/api/clients/${client.id}/report-actions`, body, key)).json()).toEqual(await first.json())
  expect((await post(page, `/api/clients/${client.id}/report-actions`, { ...body, kind: 'pdf_export' }, key)).status()).toBe(409)
  expect(await read(staff, `/api/clients/${client.id}/report-history`)).toHaveLength(1)
  expect((await apiRequest(staff, 'GET', `/api/report-actions/${key}`)).status()).toBe(404)
  await context.close()
})

for (const recovery of ['inline', 'refresh']) test(`lost audit response uses ${recovery} recovery without a second PDF share or audit write`, async ({ page, browser }, info) => {
  await page.addInitScript(recovery => {
    const fetch = window.fetch.bind(window)
    window.reportWrites = 0
    window.receiptChecks = 0
    window.fetch = async (url, options) => {
      const response = await fetch(url, options)
      if (options?.method === 'POST' && /\/api\/clients\/[^/]+\/report-actions$/.test(String(url))) {
        window.reportWrites++
        if (window.reportWrites === 1 && response.ok) { await response.clone().text(); throw new TypeError('Lost committed report audit') }
      }
      if (/\/api\/report-actions\/[^/]+$/.test(String(url))) {
        window.receiptChecks++
        if (recovery === 'refresh' && window.receiptChecks <= 3) throw new TypeError('Receipt unavailable')
      }
      return response
    }
  }, recovery)
  let downloads = 0
  page.on('download', () => { downloads++ })
  const { client } = await open(page, info, recovery === 'refresh' ? 'reportrefresh' : 'reportloss')
  await share(page)
  const action = page.getByRole('button', { name: 'Share Progress Report PDF', exact: true })
  if (recovery === 'refresh') {
    await expect(page.getByRole('alert')).toContainText('history could not be saved')
    expect(await page.evaluate(() => window.receiptChecks)).toBe(3)
    const [progress] = await Promise.all([
      page.waitForResponse(response => new URL(response.url()).pathname === `/api/clients/${client.id}/progress`),
      focusClientProfile(page, client.id),
    ])
    expect(progress.status()).toBe(200)
    await progress.finished()
    await expect(page.locator('.recovery-panel')).toHaveCount(0)
    // Focus alone must settle the matching private receipt. The next deliberate
    // tap prepares a fresh PDF and must never repeat the previous handoff.
    await expect(page.getByRole('alert').filter({ hasText: 'history could not be saved' })).toHaveCount(0)
    expect(await page.evaluate(() => window.receiptChecks)).toBe(4)
    await expect(action).toBeEnabled()
    await action.click()
    await expect(page.getByRole('status').filter({ hasText: 'Tap Share again to send or save your PDF.' })).toBeVisible()
  }
  await expect.poll(() => page.evaluate(() => window.receiptChecks)).toBe(recovery === 'refresh' ? 4 : 1)
  await expect(action).toBeEnabled()
  await expect(page.getByRole('alert').filter({ hasText: 'history could not be saved' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Retry History Save', exact: true })).toHaveCount(0)
  expect(downloads).toBe(0)
  expect(await page.evaluate(() => window.reportFiles)).toHaveLength(1)
  expect(await page.evaluate(() => window.reportWrites)).toBe(1)
  const context = await freshContext(browser, page), staff = await context.newPage()
  await signIn(staff, 'owner', account(recovery === 'refresh' ? 'reportrefresh' : 'reportloss'))
  expect(await read(staff, `/api/clients/${client.id}/report-history`)).toHaveLength(1)
  await context.close()
})

test('progress remains PDF-only after reload and old email requests cannot reach a handler', async ({ page }, info) => {
  const { client, session } = await open(page, info, 'report')
  const selection = { kind: 'progress', targetId: client.id, purchaseId: session.purchaseId, includeSummary: true, videoIds: [] }
  const path = '/api/report-email'
  await expect(page.getByRole('button', { name: /Email Report|Email Progress/i })).toHaveCount(0)
  // The browser harness mounts StaticFiles at /, so unmatched POSTs reach its 405.
  // The API alone returns 404 for all three paths (test_progress_pdf_only.py).
  expect((await post(page, path + '/review', selection)).status()).toBe(405)
  expect((await post(page, path, { ...selection, expected: '0'.repeat(64) })).status()).toBe(405)
  expect((await apiRequest(page, 'GET', path + '/' + session.purchaseId)).status()).toBe(404)
  await page.reload()
  await expect(page.getByRole('button', { name: 'Share Progress Report PDF', exact: true })).toBeEnabled()
  await expect(page.getByRole('button', { name: /Email Report|Email Progress/i })).toHaveCount(0)
  expect(page.url()).toContain(`/clients/${client.id}/progress/${session.purchaseId}`)
})
