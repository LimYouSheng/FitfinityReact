import { checkProtectedDialog } from '../tests/dialog-dismissal.js'
import { mockPhysicalOrientation } from '../tests/physical-orientation.js'
import { attachPointerEvents, cancelAndLeave, checkAvailable, confirmAndReopen, openReplacementReview, scrollAndChoose } from '../tests/trainer-replacements.js'
import { account, apiRequest, expect, freshContext, read, signIn, test } from './fixtures.js'

const scrollTitle = 'Owner can scroll through ten Trainer replacements and leave without moving a booking'

test.afterEach(async ({ page }, info) => {
  if (info.title === scrollTitle) await attachPointerEvents(page, info)
})

async function openReview(page, purpose, count) {
  const name = test.info().project.name + ' ' + purpose
  const directory = await read(page, '/api/directory')
  const trainer = directory.trainers.find(t => t.name === name + ' Trainer')
  const client = directory.clients.find(c => c.name === name)
  const free = directory.trainers.find(t => t.name === 'Reserve Active')
  expect(trainer.status).toBe('active')
  expect(client.trainer_id).toBe(trainer.id)
  expect(free).toMatchObject({ status: 'active', availability: [] })
  const before = (await read(page, '/api/session-calendar')).sessions
  const rows = before.filter(row => row.clientId === client.id)
  expect(rows).toHaveLength(count)
  expect(rows.every(row => row.trainerId === trainer.id && row.scheduleState === 'booked')).toBe(true)
  const path = '/api/trainers/' + trainer.id + '/deactivation'
  const saves = []
  page.on('request', request => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === path) saves.push(request.postDataJSON())
  })
  const { dialog, controls } = await openReplacementReview(page, trainer, name, count)
  return { directory, trainer, client, free, before, rows, saves, dialog, controls }
}

test(scrollTitle, async ({ page, browserName, hasTouch }) => {
  await mockPhysicalOrientation(page)
  await signIn(page, 'owner', account('staffexit'))
  await page.setViewportSize({ width: 390, height: 480 })
  const { trainer, client, free, rows, saves, dialog, controls } = await openReview(page, 'staffscroll', 10)
  await scrollAndChoose({ page, browserName, hasTouch, dialog, clientName: client.name, replacementId: free.id })
  await cancelAndLeave(page, dialog, controls, free.id)
  expect(saves).toEqual([])
  const after = await read(page, '/api/directory')
  expect(after.trainers.find(t => t.id === trainer.id)).toEqual(trainer)
  const current = (await read(page, '/api/session-calendar')).sessions.filter(row => row.clientId === client.id)
  expect(current).toHaveLength(10)
  for (const row of rows) expect(current.find(r => r.id === row.id)).toEqual(row)
})

test('Owner assigns only free replacements and deactivation closes the linked Trainer session', async ({ page, browser, hasTouch }) => {
  await signIn(page, 'owner', account('staffexit'))
  const observer = await freshContext(browser, page)
  try {
    const coach = await observer.newPage()
    await signIn(coach, 'trainer', test.info().project.name + '-staffexit@example.test')
    await page.bringToFront()
    const { directory, trainer, client, free, before, rows, saves, dialog, controls } = await openReview(page, 'staffexit', 2)
    expect((await read(coach, '/me')).user.trainerId).toBe(trainer.id)
    const busy = directory.trainers.find(t => t.name === 'Other Trainer')
    const inactive = directory.trainers.find(t => t.name === 'Reserve Inactive')
    expect(busy.status).toBe('active')
    expect(inactive.status).toBe('inactive')
    const conflicts = before.filter(row => row.trainerId === busy.id && rows.some(r => r.date === row.date))
    expect(conflicts).toHaveLength(2)
    const confirm = dialog.getByRole('button', { name: 'Deactivate Trainer', exact: true })
    for (const [index, row] of rows.entries()) {
      expect(row).toMatchObject({ startsAt: '10:30', endsAt: '11:30', purchaseId: client.purchases[0].id })
      expect(conflicts.find(other => other.date === row.date)).toMatchObject({ startsAt: '10:00', endsAt: '11:00' })
      const select = controls.nth(index)
      await expect(select).toBeEnabled()
      await checkAvailable(select, { current: trainer.id, busy: busy.id, inactive: inactive.id, free: free.id })
      await expect(confirm).toBeDisabled()
      await select.selectOption(free.id)
      await expect(select).toBeEnabled()
      await expect(select).toHaveValue(free.id)
    }
    await expect(confirm).toBeEnabled()
    await checkProtectedDialog(page, hasTouch, dialog)
    await expect(controls).toHaveCount(2)
    for (const select of await controls.all()) await expect(select).toHaveValue(free.id)
    expect(saves).toEqual([])
    const pending = (await read(page, '/api/session-calendar')).sessions
    for (const row of rows) expect(pending.find(r => r.id === row.id)).toEqual(row)
    await confirmAndReopen(page, dialog, trainer)
    expect(saves).toMatchObject([{ replacements: Object.fromEntries(rows.map(row => [row.id, free.id])) }])
    const after = await read(page, '/api/directory')
    expect(after.trainers.find(t => t.id === trainer.id).status).toBe('inactive')
    // Cover changes the computed indicator, not the purchase or package Trainer.
    expect(client.purchases).toMatchObject([{ trainer_id: trainer.id, has_unfinished_cover: false }])
    expect(after.clients.find(c => c.id === client.id).purchases).toEqual([
      { ...client.purchases[0], has_unfinished_cover: true },
    ])
    const calendar = (await read(page, '/api/session-calendar')).sessions
    for (const { id, date, startsAt, endsAt, purchaseId, sessionNumber } of rows) {
      expect(calendar.find(row => row.id === id)).toMatchObject({
        date, startsAt, endsAt, purchaseId, sessionNumber, clientId: client.id, trainerId: free.id,
      })
    }
    for (const row of conflicts) expect(calendar.find(r => r.id === row.id)).toEqual(row)
    expect((await apiRequest(coach, 'GET', '/me')).status()).toBe(401)
    expect((await apiRequest(coach, 'GET', '/api/directory')).status()).toBe(401)
  } finally {
    await observer.close()
  }
})
