import { test, expect, signIn, read, post, account, freshContext } from './fixtures.js'

for (const kind of ['progress', 'session']) test(`${kind} report sharing is hidden and rejected when session access is off`, async ({ page, browser }, info) => {
  const purpose = `reportshare${kind}`
  await signIn(page, 'owner', account(purpose), '/#/messages/approvals')
  const admin = (await read(page, '/api/staff/admins')).find(item => item.details.email === account(purpose, 'admin'))
  const current = await read(page, `/api/staff/admins/${admin.id}`)
  expect((await post(page, `/api/staff/admins/${admin.id}`, { expectedVersion: current.version, operation: 'approvals',
    approvalNeeded: { ...current.approvalNeeded, [kind === 'progress' ? 'progressReportSharing' : 'sessionPdfSharing']: true } })).status()).toBe(200)
  const client = (await read(page, '/api/directory')).clients.find(item => item.name === `${info.project.name} ${purpose}`)
  const sessions = (await read(page, '/api/session-calendar')).sessions
  const booking = sessions.find(item => item.clientId === client.id && item.sessionNumber === 1)
  expect(sessions.some(item => item.clientId !== client.id)).toBe(true)
  const context = await freshContext(browser, page)
  try {
    const staff = await context.newPage()
    await staff.addInitScript(() => {
      window.reportShareCalls = 0
      Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true })
      Object.defineProperty(navigator, 'share', { configurable: true, value: async ({ files }) => {
        if (files.length !== 1 || files[0].type !== 'application/pdf') throw new Error('Expected a PDF')
        window.reportShareCalls++
      } })
    })
    const destination = kind === 'progress' ? `/#/clients/${client.id}/progress/${booking.purchaseId}` : `/#/sessions/${booking.id}`
    await signIn(staff, 'admin', account(purpose, 'admin'), destination)
    await expect(staff.locator('main')).toContainText(client.name)
    await expect(staff.getByRole('button', { name: /^(Export Summary|Share Progress Report PDF|Share PDF|Download PDF|Email Report)$/ })).toHaveCount(0)
    const selection = kind === 'progress'
      ? { kind, targetId: client.id, purchaseId: booking.purchaseId }
      : { kind, targetId: booking.id, purchaseId: booking.purchaseId, includeSummary: true, videoIds: [] }
    expect((await post(staff, '/api/report-sharing/review', selection)).status()).toBe(403)
    expect(await staff.evaluate(() => window.reportShareCalls)).toBe(0)
    expect(await read(staff, '/api/admin-requests')).toHaveLength(0)
  } finally { await context.close() }
})
