import { checkProtectedDialog } from './dialog-dismissal.js'
import { attachPointerEvents, checkAvailable, confirmAndReopen, scrollAndChoose } from './trainer-replacements.js'
import { expect, test, waitForPortal, mockPhysicalOrientation } from './fixtures.js'

const KEY = 'fitfinity-m2-demo-db-v4'

test.afterEach(async ({ page }, testInfo) => {
  if (testInfo.title === 'trainer reassignment dropdown waits for release and permits scrolling from the field') {
    await attachPointerEvents(page, testInfo)
  }
})

test('trainer reassignment dropdown waits for release and permits scrolling from the field', async ({ page, browserName, hasTouch }) => {
  await mockPhysicalOrientation(page)
  await page.setViewportSize({ width: 390, height: 480 })
  await page.goto('/')
  await waitForPortal(page)
  await page.evaluate(key => {
    const db = JSON.parse(localStorage.getItem(key))
    for (const trainer of db.trainers) trainer.status = ['t1', 't3'].includes(trainer.id) ? 'active' : 'inactive'
    db.trainers.find(trainer => trainer.id === 't3').availability = {}
    const client = db.clients.find(item => item.id === 'c1')
    client.status = 'active'; client.package.status = 'active'
    db.sessions = Array.from({ length: 10 }, (_, index) => ({ id: `scroll-reassignment-${index}`, clientId: client.id,
      packageId: client.package.id, trainerId: 't1', date: `2027-06-${String(index + 7).padStart(2, '0')}`,
      from: '18:00', to: '19:00', status: 'planned', sessionNumber: index + 1, packageTotal: 12, exercisePlan: [] }))
    localStorage.setItem(key, JSON.stringify(db))
  }, KEY)
  await page.goto('/#/trainers/t1')
  await page.reload()
  await waitForPortal(page)
  const summary = page.locator('.profile-menu > summary')
  if (await summary.isVisible()) await summary.click()
  await page.getByRole('button', { name: 'Deactivate Trainer', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Deactivate Marcus Tan?', exact: true })
  await scrollAndChoose({ page, browserName, hasTouch, dialog, clientName: 'Amanda Lim', replacementId: 't3' })
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('body')).not.toHaveCSS('position', 'fixed')
  const saved = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), KEY)
  expect(saved.trainers.find(trainer => trainer.id === 't1').status).toBe('active')
  expect(saved.sessions.every(session => session.trainerId === 't1')).toBe(true)
})

test('trainer deactivation offers free replacements only and saves the chosen assignment', async ({ page, hasTouch }) => {
  await page.goto('/')
  await waitForPortal(page)
  await page.evaluate(key => {
    const db = JSON.parse(localStorage.getItem(key))
    for (const trainer of db.trainers) trainer.status = ['t1', 't2', 't3'].includes(trainer.id) ? 'active' : 'inactive'
    db.trainers.find(trainer => trainer.id === 't3').availability = {}
    for (const client of db.clients.filter(item => ['c1', 'c2'].includes(item.id))) {
      client.status = 'active'; client.package.status = 'active'
    }
    db.sessions = ['c1', 'c2'].map((id, index) => ({ id: `replacement-fixture-${index}`, clientId: id,
      packageId: db.clients.find(client => client.id === id).package.id, trainerId: index === 0 ? 't1' : 't2',
      date: '2027-06-07', from: index === 0 ? '18:00' : '18:30', to: index === 0 ? '19:00' : '19:30',
      status: 'planned', sessionNumber: 1, packageTotal: 12, exercisePlan: [] }))
    localStorage.setItem(key, JSON.stringify(db))
  }, KEY)
  await page.goto('/#/trainers/t1')
  await page.reload()
  await waitForPortal(page)
  const summary = page.locator('.profile-menu > summary')
  if (await summary.isVisible()) await summary.click()
  await page.getByRole('button', { name: 'Deactivate Trainer', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Deactivate Marcus Tan?', exact: true })
  const select = dialog.getByRole('combobox', { name: 'Reassign Amanda Lim' })
  await checkAvailable(select, { current: 't1', busy: 't2', inactive: 't4', free: 't3' })
  await expect(dialog.getByRole('button', { name: 'Deactivate Trainer', exact: true })).toBeDisabled()
  await select.selectOption('t3')
  await checkProtectedDialog(page, hasTouch, dialog)
  await expect(select).toHaveValue('t3')
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)).sessions[0].trainerId, KEY)).toBe('t1')
  await confirmAndReopen(page, dialog, { id: 't1', name: 'Marcus Tan' })
  const saved = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), KEY)
  expect(saved.trainers.find(trainer => trainer.id === 't1').status).toBe('inactive')
  expect(saved.sessions.map(session => session.trainerId)).toEqual(['t3', 't2'])
  expect(saved.users.find(user => user.trainerId === 't1').status).toBe('inactive')
  expect(saved.sessions[0].packageId).toBe(saved.clients.find(client => client.id === 'c1').package.id)
})
