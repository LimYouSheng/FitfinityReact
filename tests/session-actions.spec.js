import { expandFilters } from './expand-filters.js'
import { test, expect, waitForPortal, selectDemoIdentity, drawClientSignature, saveClientAndReviewCompletion, openSessionCompletion } from './fixtures.js'
import { signatureFixture } from '../src/test/fixtures/signature.js'
import { createDemoSeed } from '../src/data/seed.js'

const KEY = 'fitfinity-m2-demo-db-v4'
const instant = new Date('2026-10-03T01:00:00Z')
const read = page => page.evaluate(key => JSON.parse(localStorage.getItem(key)), KEY)
const activate = (locator, isMobile, options) => isMobile ? locator.tap(options) : locator.click(options)
async function start(page, { twice = false, supervised = false, past = false, inactive = false, conflict = false } = {}) {
  const data = createDemoSeed('2026-10-03')
  const client = data.clients.find(item => item.id === 'c1')
  client.name = 'Postpone Client'; client.status = inactive ? 'inactive' : 'active'; client.trainerId = 't1'
  client.fixedWeeklySchedule = [{ id: 'mon', day: 'Monday', from: '10:00', to: '11:00' }, ...(twice ? [{ id: 'thu', day: 'Thursday', from: '10:00', to: '11:00' }] : [])]
  Object.assign(client.package, { used: 0, status: 'active', startDate: '2026-09-01', endDate: '2026-12-31', fixedWeeklySchedule: structuredClone(client.fixedWeeklySchedule) })
  const original = data.sessions.find(item => item.clientId === 'c1')
  data.sessions = (twice ? ['2026-10-05', '2026-10-08', '2026-10-12', '2026-10-15'] : ['2026-10-05', '2026-10-12', '2026-10-19']).map((date, index) => ({ ...original,
    id: `undo-s${index + 1}`, clientId: client.id, trainerId: 't1', packageId: client.package.id, date: past && !index ? '2026-10-03' : date,
    from: past && !index ? '08:00' : '10:00', to: past && !index ? '09:00' : '11:00', weeklySlotId: twice && index % 2 ? 'thu' : 'mon',
    sessionNumber: index + 1, status: 'planned', acknowledgement: null, acknowledgementHistory: [], clientSummary: '',
    exercisePlan: [], exerciseResults: undefined }))
  if (conflict) {
    Object.assign(data.sessions[0], { date: '2026-10-06', from: '12:00', to: '13:00' })
    const other = data.clients.find(item => item.id === 'c2')
    other.status = 'active'; other.package.status = 'active'
    data.sessions.push({ ...data.sessions[0], id: 'occupied-tail', clientId: other.id, packageId: other.package.id, date: '2026-10-26', from: '10:00', to: '11:00' })
  }
  for (const trainer of data.trainers) { trainer.status = 'active'; Object.assign(trainer.approvalNeeded, { sessionTime: supervised, availability: supervised, trainerReassignment: supervised, fixedWeeklySchedule: supervised }) }
  data.messages = []; data.packageCreditTransactions = []; data.remunerationApprovals = []
  await page.clock.setFixedTime(instant)
  await page.addInitScript(({ key, data }) => { if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(data)) }, { key: KEY, data })
  await page.goto('/#/sessions/undo-s1'); await waitForPortal(page)
  await expect(page.getByRole('heading', { name: 'Session Overview', exact: true })).toBeVisible()
}
async function postpone(page, isMobile) {
  await activate(page.getByRole('button', { name: 'Postpone', exact: true }), isMobile)
  const dialog = page.getByRole('dialog', { name: 'Postpone this session?', exact: true })
  await expect(dialog).toBeVisible()
  await activate(dialog.getByRole('button', { name: 'Confirm', exact: true }), isMobile)
  await expect(dialog).toHaveCount(0); await waitForPortal(page)
}
async function messages(page) {
  await page.goto('/#/messages'); await waitForPortal(page)
  await expect(page).toHaveURL(/#\/messages$/)
  await expect(page.getByRole('heading', { name: 'Messages', exact: true })).toBeVisible()
}
async function openUndo(page, isMobile, row) {
  await activate(row.getByRole('button', { name: /^Open / }), isMobile)
  const detail = page.locator('.message-detail-modal')
  await expect(detail).toBeVisible()
  await activate(detail.getByRole('button', { name: /^Undo / }), isMobile)
}
async function deleteBatch(page, isMobile) {
  await page.goto('/#/clients/c1')
  await waitForPortal(page)
  const menu = page.locator('.profile-menu'), summary = menu.locator('summary')
  if (await summary.isVisible()) await activate(summary, isMobile)
  await activate(menu.getByRole('button', { name: 'Package', exact: true }), isMobile)
  await activate(page.getByRole('button', { name: 'Deactivate Package', exact: true }), isMobile)
  const dialog = page.getByRole('dialog', { name: 'Deactivate Package?', exact: true })
  await dialog.getByRole('checkbox').check()
  await activate(dialog.getByRole('button', { name: 'Deactivate Package', exact: true }), isMobile)
  await expect(dialog).toHaveCount(0)
  await waitForPortal(page)
  expect((await read(page)).sessions).toHaveLength(0)
  await messages(page)
  const row = page.locator('.message-title-row').filter({
    has: page.getByRole('button', { name: 'Open Package deactivated · Postpone Client', exact: true }),
  })
  await expect(row).toHaveCount(1)
  await expect(row.getByText('Package deactivated', { exact: true })).toBeVisible()
  await expect(row.getByText('You deactivated Postpone Client’s package and deleted 3 upcoming sessions.', { exact: true })).toBeVisible()
  return row
}
const postponedRow = page => page.locator('.message-title-row').filter({ has: page.getByRole('button', { name: 'Open Session postponed · Postpone Client', exact: true }) })

for (const twice of [false, true]) test(`session actions: ${twice ? 'twice' : 'once'} weekly preview, single move and persistent alert without Undo`, async ({ page, isMobile }) => {
  await start(page, { twice }); const before = await read(page)
  await activate(page.getByRole('button', { name: 'Postpone', exact: true }), isMobile)
  const preview = page.getByRole('dialog', { name: 'Postpone this session?', exact: true })
  await expect(preview.locator('tbody tr')).toHaveCount(1)
  await expect(preview).toContainText('This session will become open. Set a new date and time in Upcoming Sessions.')
  await expect(preview.getByRole('columnheader')).toHaveText(['Old session', 'New session'])
  await expect(preview.getByRole('cell')).toHaveText([/05\/10\/2026\s*10:00–11:00/, /Open session\s*Date\/time not set/])
  await activate(preview.getByRole('button', { name: 'Cancel', exact: true }), isMobile)
  expect((await read(page)).sessions).toEqual(before.sessions)
  await postpone(page, isMobile)
  const postponed = await read(page)
  expect(postponed.clients.find(item => item.id === 'c1').package).toEqual(before.clients.find(item => item.id === 'c1').package)
  expect(postponed.packageCreditTransactions).toEqual(before.packageCreditTransactions)
  expect(postponed.sessions.map(item => item.date)).toEqual(twice ? [null, '2026-10-08', '2026-10-12', '2026-10-15'] : [null, '2026-10-12', '2026-10-19'])
  expect((await read(page)).sessions.slice(1).map(({ sessionNumber, ...rest }) => rest)).toEqual(before.sessions.slice(1).map(({ sessionNumber, ...rest }) => rest))
  await messages(page)
  const row = postponedRow(page); await expect(row.getByRole('button', { name: /^Undo / })).toHaveCount(0)
  await activate(row.getByRole('button', { name: /^Open / }), isMobile)
  await expect(page.locator('.message-detail-modal')).toBeVisible()
  await expect(page.locator('.message-detail-modal').getByRole('button', { name: /^Undo / })).toHaveCount(0)
  await page.reload(); await waitForPortal(page)
  const after = await read(page)
  expect(after.sessions).toEqual(postponed.sessions)
  expect(after.clients.find(item => item.id === 'c1').package.used).toBe(0)
  expect(after.packageCreditTransactions).toEqual(before.packageCreditTransactions)
  await expect(row).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
})

test('session actions: Undo expires while confirmation is open', async ({ page, isMobile }) => {
  await start(page)
  const row = await deleteBatch(page, isMobile)
  await openUndo(page, isMobile, row)
  const before = await read(page), expiry = before.sessionMutations.at(-1).expiresAt
  await page.clock.setFixedTime(new Date(expiry))
  await activate(page.getByRole('dialog', { name: 'Undo session change?', exact: true }).getByRole('button', { name: 'Undo Change', exact: true }), isMobile)
  await expect(page.getByRole('alert')).toContainText('Undo expired')
  expect((await read(page)).sessions).toEqual(before.sessions)
  await page.reload(); await waitForPortal(page)
  await expect(row.getByRole('button', { name: /^Undo / })).toHaveCount(0)
  await expect(row).toContainText('Undo expired')
})

test('session actions: blocked Trainer sees details without Edit or Postpone', async ({ page }) => {
  await start(page, { supervised: true })
  const before = await read(page)
  await selectDemoIdentity(page, 'u-marcus')
  await page.goto('/#/sessions/undo-s1')
  await waitForPortal(page)
  const overview = page.locator('.session-overview-panel')
  await expect(overview).toBeVisible()
  await expect(overview.getByRole('button', { name: /^(Postpone|Edit)$/ })).toHaveCount(0)
  const after = await read(page)
  expect(after.sessions).toEqual(before.sessions)
  expect(after.messages.filter(row => row.request?.type === 'session_postpone')).toHaveLength(0)
})

for (const method of ['signature', 'late_no_show']) test(`session actions: ${method} acknowledgement is final in Messages`, async ({ page, isMobile }) => {
  await start(page, { past: true })
  if (method === 'signature') {
    await activate(page.getByRole('button', { name: 'Client Sign', exact: true }), isMobile)
    await drawClientSignature(page)
    await saveClientAndReviewCompletion(page)
  } else {
    await openSessionCompletion(page)
    await activate(page.getByRole('checkbox', { name: 'Record late / no-show instead', exact: true }), isMobile)
  }
  const confirmation = page.getByRole('dialog', { name: 'Trainer signature', exact: true })
  await expect(confirmation).toContainText('one package credit')
  await activate(confirmation.getByRole('button', { name: 'Complete Session', exact: true }), isMobile)
  await expect.poll(async () => (await read(page)).sessions[0].status).toBe('completed')
  const completed = await read(page)
  expect(completed.clients.find(item => item.id === 'c1').package.used).toBe(1)
  await messages(page)
  const title = method === 'signature' ? 'Session completed · Postpone Client' : 'Late / No-show · Postpone Client'
  await expect(page.getByRole('button', { name: /^Undo / })).toHaveCount(0)
  await activate(page.getByRole('button', { name: `Open ${title}`, exact: true }), isMobile)
  await expect(page.getByRole('dialog', { name: title, exact: true }).getByRole('button', { name: /^Undo / })).toHaveCount(0)
  await activate(page.getByRole('button', { name: 'Close message', exact: true }), isMobile)
  await page.reload(); await waitForPortal(page)
  await expect(page.getByRole('button', { name: /^Undo / })).toHaveCount(0)
  const after = await read(page)
  expect(after.sessions).toEqual(completed.sessions)
  expect(after.clients.find(item => item.id === 'c1').package.used).toBe(1)
  expect(after.packageCreditTransactions.map(item => item.type)).toEqual(['session_debit'])
  await selectDemoIdentity(page, 'u-marcus'); await messages(page)
  await expect(page.getByRole('button', { name: `Open ${title}`, exact: true })).toHaveCount(1)
  await expect(page.getByRole('button', { name: /^Undo / })).toHaveCount(0)
  await page.goto('/#/sessions/undo-s1'); await waitForPortal(page)
  if (method === 'late_no_show') {
    await activate(page.getByRole('button', { name: 'Correct', exact: true }), isMobile)
    await drawClientSignature(page)
    await activate(page.getByRole('dialog').getByRole('button', { name: 'Save Signature', exact: true }), isMobile)
    await expect(confirmation).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'View Client Signature', exact: true })).toBeVisible()
    const corrected = await read(page)
    expect(corrected.sessions[0].signoffHistory.filter(row => row.kind === 'trainer')).toEqual(completed.sessions[0].signoffHistory)
    expect(corrected.sessions[0].acknowledgementHistory).toHaveLength(2)
    expect(corrected.sessions[0].acknowledgementHistory[0]).toEqual(completed.sessions[0].acknowledgement)
    expect(corrected.packageCreditTransactions).toEqual(completed.packageCreditTransactions)
    await messages(page)
    await expect(page.getByRole('button', { name: `Open ${title}`, exact: true })).toHaveCount(1)
    await expect(page.getByRole('button', { name: 'Open Attendance corrected · Postpone Client', exact: true })).toHaveCount(1)
    await expect(page.getByRole('button', { name: /^Undo / })).toHaveCount(0)
    await page.reload(); await waitForPortal(page)
    await expect(page.getByRole('button', { name: /^Undo / })).toHaveCount(0)
  } else {
    await expect(page.getByRole('button', { name: 'View Client Signature', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Complete Session', exact: true })).toHaveCount(0)
  }
})

test('session actions: legacy acknowledgement Messages offer no Undo and preserve their evidence', async ({ page, isMobile }) => {
  await start(page, { past: true })
  await page.evaluate(({ key, signature }) => {
    const data = JSON.parse(localStorage.getItem(key)), session = data.sessions[0], before = structuredClone(session)
    const at = new Date().toISOString(), client = data.clients.find(item => item.id === 'c1')
    session.acknowledgement = { method: 'signature', signerName: client.name, signature, note: '', recordedAt: at, recordedBy: { id: 'u-marcus', name: 'Marcus Tan', role: 'trainer' } }
    session.acknowledgementHistory = [structuredClone(session.acknowledgement)]; session.status = 'completed'
    client.package.used = 1
    const debit = { id: 'legacy-debit', type: 'session_debit', sessionId: session.id, clientId: client.id, packageId: client.package.id, amount: -1, createdAt: at }
    data.packageCreditTransactions = [debit]
    data.messages = [{ id: 'legacy-message', title: 'Legacy acknowledgement', kind: 'saved_edit', body: 'Acknowledgement recorded.', createdAt: at,
      recipientRole: 'owner', recipientTrainerId: 't1', sessionId: session.id, clientId: client.id, readBy: {}, mutationId: 'legacy-operation' }]
    data.sessionMutations = [{ id: 'legacy-operation', operation: 'session.acknowledge', status: 'available',
      actor: { id: 'u-marcus', name: 'Marcus Tan', role: 'trainer', trainerId: 't1' }, committedAt: at, expiresAt: new Date(Date.now() + 86400000).toISOString(),
      sessions: [{ id: session.id, position: 0, before, after: structuredClone(session) }], patches: [], debits: [debit], creditUsage: { 'legacy-debit': 1 },
      requests: [], proposals: [], dependencies: [], messageIds: ['legacy-message'] }]
    localStorage.setItem(key, JSON.stringify(data))
  }, { key: KEY, signature: signatureFixture })
  await page.reload(); await waitForPortal(page); await messages(page)
  const before = await read(page)
  for (const user of ['u-owner', 'u-marcus']) {
    await selectDemoIdentity(page, user); await messages(page)
    await expect(page.getByRole('button', { name: /^Undo / })).toHaveCount(0)
    await activate(page.getByRole('button', { name: 'Open Legacy acknowledgement', exact: true }), isMobile)
    const dialog = page.getByRole('dialog', { name: 'Legacy acknowledgement', exact: true })
    await expect(dialog.getByRole('button', { name: /^Undo / })).toHaveCount(0)
    await activate(page.getByRole('button', { name: 'Close message', exact: true }), isMobile)
  }
  const after = await read(page)
  expect(after.sessions).toEqual(before.sessions)
  expect(after.sessionMutations).toEqual(before.sessionMutations)
  expect(after.packageCreditTransactions).toEqual(before.packageCreditTransactions)
  expect(after.clients.find(item => item.id === 'c1').package.used).toBe(1)
})

test('session actions: quiet summary edit persists through booking message Back navigation', async ({ page, isMobile }) => {
  await start(page)
  const original = (await read(page)).messages
  const panel = page.locator('.client-summary-panel')
  await activate(panel.getByRole('button', { name: 'Edit', exact: true }), isMobile)
  await panel.locator('textarea').fill('A newly edited client summary.')
  await activate(panel.getByRole('button', { name: 'Save', exact: true }), isMobile)
  await activate(page.getByRole('dialog', { name: 'Save client-facing summary?', exact: true }).getByRole('button', { name: 'Save Summary', exact: true }), isMobile)
  await expect(panel.locator('.client-summary-copy')).toHaveText('A newly edited client summary.')
  expect((await read(page)).messages).toEqual(original)
  await postpone(page, isMobile)
  await messages(page)
  const row = postponedRow(page)
  await expect(row).toHaveCount(1)
  await activate(row.getByRole('button', { name: /^Open / }), isMobile)
  await expect(page.getByRole('button', { name: 'Close message', exact: true })).toBeVisible()
  await page.goBack()
  await expect(page.getByRole('button', { name: 'Close message', exact: true })).toHaveCount(0)
  await expect(page).toHaveURL(/#\/messages$/)
  expect((await read(page)).sessions[0].clientSummary).toBe('A newly edited client summary.')
})

test('message rows: opening preserves data and Undo actions stay inside the detail', async ({ page, isMobile }) => {
  await start(page)
  const row = await deleteBatch(page, isMobile), title = 'Package deactivated · Postpone Client'
  await expect(row.getByRole('button', { name: /^Undo / })).toHaveCount(0)
  const bounds = await row.evaluate(element => ({ width: element.clientWidth, content: element.scrollWidth }))
  expect(bounds.content).toBeLessThanOrEqual(bounds.width)
  const saved = await read(page)
  const dialog = page.getByRole('dialog', { name: title, exact: true })
  for (const target of ['time', 'title']) {
    const control = target === 'time' ? row.locator('time') : row.getByRole('button', { name: /^Open / })
    await activate(control, isMobile)
    await expect(dialog).toBeVisible()
    await expect(page.getByRole('dialog', { name: 'Undo session change?', exact: true })).toHaveCount(0)
    expect((await read(page)).sessions).toEqual(saved.sessions)
    await activate(dialog.getByRole('button', { name: 'Close message', exact: true }), isMobile)
    await expect(dialog).toHaveCount(0)
  }
  await openUndo(page, isMobile, row)
  const confirm = page.getByRole('dialog', { name: 'Undo session change?', exact: true })
  await expect(confirm).toBeVisible(); await expect(dialog).toBeVisible()
  await activate(confirm.getByRole('button', { name: 'Cancel', exact: true }), isMobile)
  await expect(confirm).toHaveCount(0)
  await activate(dialog.getByRole('button', { name: 'Close message' }), isMobile)
  await expect(dialog).toHaveCount(0)
  // Seed each state from the committed read receipt. Restoring the unread copy
  // would trigger another close-time write over the next case's expiry.
  await expect(row).toHaveClass(/\bread\b/)
  const afterClose = await read(page)
  expect(afterClose.sessions).toEqual(saved.sessions)
  expect(afterClose.sessionMutations).toEqual(saved.sessionMutations)
  for (const state of ['blocked', 'expired', 'undone']) {
    await page.evaluate(({ key, saved, state }) => {
      const data = structuredClone(saved), entry = data.sessionMutations.find(item => item.operation === 'client.deactivatePackage')
      if (state === 'expired') entry.expiresAt = '2026-10-03T00:59:59Z'
      if (state === 'undone') { entry.status = 'undone'; entry.undoneAt = '2026-10-03T01:00:00Z' }
      if (state === 'blocked') data.sessions.push(entry.sessions[0].before)
      localStorage.setItem(key, JSON.stringify(data))
    }, { key: KEY, saved: afterClose, state })
    await page.reload(); await waitForPortal(page)
    const text = state === 'expired' ? row.getByText('Undo expired', { exact: true }) : state === 'undone' ? row.getByText('Undone', { exact: true }) : row.getByRole('button', { name: /^Open / })
    await expect(text).toBeVisible()
    const before = await read(page)
    await activate(text, isMobile)
    await expect(dialog).toBeVisible()
    if (state === 'blocked') await expect(dialog.getByRole('button', { name: /^Undo / })).toHaveCount(0)
    expect((await read(page)).sessions).toEqual(before.sessions)
    expect((await read(page)).sessionMutations).toEqual(before.sessionMutations)
    await activate(dialog.getByRole('button', { name: 'Close message', exact: true }), isMobile)
    await expect(dialog).toHaveCount(0)
  }
})

test('package finality: legacy package Messages retain history without Undo for owner and trainer', async ({ page, isMobile }) => {
  await start(page)
  await page.evaluate(key => {
    const data = JSON.parse(localStorage.getItem(key))
    data.messages = []; data.sessionMutations = []
    for (const operation of ['client.renewPackage', 'client.deactivatePackage', 'client.reactivatePackage']) for (const status of ['available', 'undone']) {
      const id = `${operation}-${status}`
      data.messages.push({ id: `${id}-message`, mutationId: id, title: `Legacy ${id}`, body: 'Preserved package history.', clientId: 'c1',
        recipientRole: 'owner', recipientTrainerId: 't1', createdAt: '2026-10-03T01:00:00Z', kind: 'client_update', readBy: {} })
      data.sessionMutations.push({ id, operation, status, actor: { id: 'u-owner', role: 'owner', name: 'Owner' },
        committedAt: '2026-10-03T01:00:00Z', expiresAt: '2026-10-04T01:00:00Z', sessions: [], patches: [], dependencies: [], proposals: [], requests: [], messageIds: [`${id}-message`] })
    }
    localStorage.setItem(key, JSON.stringify(data))
  }, KEY)
  await page.reload(); await waitForPortal(page)
  const stored = await read(page)
  for (const actor of ['u-owner', 'u-marcus']) {
    if (actor === 'u-marcus') { await selectDemoIdentity(page, actor); await waitForPortal(page) }
    await messages(page)
    for (const message of stored.messages) {
      const row = page.locator('.message-title-row').filter({ has: page.getByRole('button', { name: `Open ${message.title}`, exact: true }) })
      await expect(row).toBeVisible()
      await expect(row.locator('.message-undo-action')).toHaveCount(0)
      await activate(row.getByRole('button', { name: `Open ${message.title}`, exact: true }), isMobile)
      const dialog = page.getByRole('dialog', { name: message.title, exact: true })
      await expect(dialog).toContainText('Preserved package history.')
      await expect(dialog.locator('.message-undo-action')).toHaveCount(0)
      await activate(dialog.getByRole('button', { name: 'Close message', exact: true }), isMobile)
      await expect(dialog).toHaveCount(0)
    }
    const current = await read(page)
    expect(current.sessionMutations).toEqual(stored.sessionMutations)
    expect(current.sessions).toEqual(stored.sessions)
    expect(current.clients).toEqual(stored.clients)
  }
})

test('session actions: a new booking blocks Undo without partial restoration', async ({ page, isMobile }) => {
  await start(page)
  const row = await deleteBatch(page, isMobile)
  await page.evaluate(key => {
    const data = JSON.parse(localStorage.getItem(key))
    const other = data.clients.find(item => item.id === 'c2')
    data.sessions.push({ ...data.sessionMutations.at(-1).sessions[0].before, id: 'conflicting-booking', scheduleState: 'scheduled', from: '10:00', to: '11:00', clientId: other.id, packageId: other.package.id, date: '2026-10-05' })
    localStorage.setItem(key, JSON.stringify(data))
  }, KEY)
  // A hash route change keeps mockDb's current snapshot. Reload injected storage first.
  await page.reload(); await waitForPortal(page)
  await messages(page); const before = await read(page)
  expect(before.sessions.some(item => item.id === 'conflicting-booking')).toBe(true)
  await openUndo(page, isMobile, row)
  await activate(page.getByRole('dialog', { name: 'Undo session change?', exact: true }).getByRole('button', { name: 'Undo Change', exact: true }), isMobile)
  await expect(page.getByRole('alert')).toContainText('conflicts')
  expect((await read(page)).sessions).toEqual(before.sessions)
  expect((await read(page)).sessionMutations.at(-1).status).toBe('available')
})

test('session actions: started and inactive sessions cannot be postponed', async ({ page }) => {
  await start(page, { past: true })
  await expect(page.getByRole('button', { name: 'Postpone', exact: true })).toBeDisabled()
  await page.evaluate(key => { const data = JSON.parse(localStorage.getItem(key)); data.clients.find(item => item.id === 'c1').status = 'inactive'; localStorage.setItem(key, JSON.stringify(data)) }, KEY)
  await page.goto('/#/sessions/undo-s2')
  // Load the injected inactive client into the app, not only browser storage.
  await page.reload(); await waitForPortal(page)
  await expect(page.getByText('Client inactive', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Postpone', exact: true })).toBeDisabled()
  expect((await read(page)).sessionMutations ?? []).toHaveLength(0)
})


test('session actions: postpone opens a session without a replacement slot even when the former suggestion conflicts', async ({ page, isMobile }) => {
  await start(page, { conflict: true }); const before = await read(page)
  await postpone(page, isMobile)
  const after = await read(page)
  expect(after.sessions[0]).toMatchObject({ scheduleState: 'open', date: null, from: null, to: null, sessionNumber: null })
  expect(after.sessions.slice(1).map(({ sessionNumber, ...rest }) => rest)).toEqual(before.sessions.slice(1).map(({ sessionNumber, ...rest }) => rest))
  expect(after.packageCreditTransactions).toEqual(before.packageCreditTransactions)
  await page.reload(); await waitForPortal(page); await messages(page)
  const row = postponedRow(page)
  await activate(row.getByRole('button', { name: /^Open / }), isMobile)
  await expect(page.locator('.message-detail-modal')).toBeVisible()
  await expect(page.locator('.message-detail-modal').getByRole('button', { name: /^Undo / })).toHaveCount(0)
  expect((await read(page)).sessions).toEqual(after.sessions)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
})

for (const actor of ['u-owner', 'u-marcus']) for (const entry of ['upcoming', 'all']) test(`open sessions: ${actor} schedules from ${entry} with multiple open records and refresh`, async ({ page, isMobile }) => {
  await start(page)
  if (actor === 'u-marcus') await selectDemoIdentity(page, actor)
  await page.goto('/#/sessions/undo-s1'); await waitForPortal(page); await postpone(page, isMobile)
  await page.goto('/#/sessions/undo-s2'); await waitForPortal(page); await postpone(page, isMobile)
  const open = await read(page)
  if (entry === 'all') {
    await page.goto('/#/sessions'); await waitForPortal(page)
    await expandFilters(page)
    await page.getByLabel('Filter sessions by period').selectOption('all')
  } else {
    await page.goto('/#/clients/c1'); await waitForPortal(page)
    if (await page.locator('.profile-menu summary').isVisible()) await activate(page.locator('.profile-menu summary'), isMobile)
    await activate(page.getByRole('button', { name: 'Upcoming Sessions', exact: true }), isMobile)
  }
  await page.reload(); await waitForPortal(page)
  const rows = page.locator('.open-session-row')
  await expect(rows).toHaveCount(2)
  const compactList = entry === 'all' && page.viewportSize().width <= 550
  await expect(rows.first()).toContainText(compactList ? 'Date & time not set' : 'Date/time not set')
  await expect(rows.first()).toContainText('Open session')
  await expect(rows.first()).not.toContainText('Session 1 /')
  await activate(rows.first().getByRole('button', { name: /View/ }), isMobile)
  await expect(page).toHaveURL(/sessions\/undo-s1$/)
  await activate(page.locator('.session-overview-panel').getByRole('button', { name: 'Edit', exact: true }), isMobile)
  const owner = actor === 'u-owner'
  const dateLabel = owner ? 'Session date' : 'Requested session date'
  await activate(page.getByLabel(dateLabel, { exact: true }), isMobile)
  await activate(page.getByRole('dialog', { name: `${dateLabel} calendar`, exact: true }).getByRole('button', { name: '13/10/2026', exact: true }), isMobile)
  await page.getByLabel(owner ? 'Session start time' : 'Requested start time', { exact: true }).fill('13:00')
  await page.getByLabel(owner ? 'Session end time' : 'Requested end time', { exact: true }).fill('14:00')
  await activate(page.getByRole('button', { name: 'Save', exact: true }), isMobile)
  await activate(page.getByRole('dialog', { name: owner ? 'Save session details?' : 'Change session time?', exact: true }).getByRole('button', { name: 'Save Changes', exact: true }), isMobile)
  await expect.poll(async () => (await read(page)).sessions[0].scheduleState).toBe('scheduled')
  const after = await read(page)
  expect(after.sessions[0]).toMatchObject({ id: 'undo-s1', date: '2026-10-13', sessionNumber: 1 })
  expect(after.sessions[1]).toMatchObject({ scheduleState: 'open', sessionNumber: null })
  expect(after.clients).toEqual(open.clients)
  expect(after.packageCreditTransactions).toEqual(open.packageCreditTransactions)
  await page.goto('/#/sessions'); await waitForPortal(page); await page.reload(); await waitForPortal(page)
  await expect(page.locator('.open-session-row')).toHaveCount(1)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
})

test('the booking banner protects a later draft and opens only its own receipt', async ({ page, isMobile }) => {
  await start(page)
  await postpone(page, isMobile)
  const shortcut = page.getByRole('button', { name: 'View message', exact: true })
  const notice = (await read(page)).messages.find(item => item.title === 'Session postponed · Postpone Client')
  expect(Object.keys(notice.readBy)).toEqual(['u-owner'])
  const panel = page.locator('.session-overview-panel')
  await activate(panel.getByRole('button', { name: 'Edit', exact: true }), isMobile)
  await panel.getByLabel('Session date', { exact: true }).fill('06/10/2026')
  await activate(shortcut, isMobile)
  await activate(page.getByRole('button', { name: 'Stay', exact: true }), isMobile)
  await expect(panel.getByLabel('Session date', { exact: true })).toHaveValue('06/10/2026')
  await activate(panel.getByRole('button', { name: 'Cancel', exact: true }), isMobile)
  await activate(shortcut, isMobile)
  await expect(page.getByRole('dialog', { name: notice.title, exact: true })).toBeVisible()
  expect(await page.evaluate(() => history.state.messageId)).toBe(notice.id)
  expect((await read(page)).messages.find(item => item.id === notice.id).readBy).toEqual(notice.readBy)
  await page.goBack()
  await expect(panel).toBeVisible()
  await expect.poll(async () => Object.keys((await read(page)).messages.find(item => item.id === notice.id).readBy)).toEqual(['u-owner'])
})
