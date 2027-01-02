import { randomUUID } from 'node:crypto'
import { cancelClient, correctName, correctSchedule, reviewWeeklyTime } from '../tests/client-confirmation.js'
import { beginClient, finishMatching } from '../tests/client-matching.js'
import { plusDays, savePurchase, test, unsaved } from './client-purchase.js'
import { expect, freshContext, post, read, signIn } from './fixtures.js'

test('Owner saves twelve Monday visits at the edited time with a read confirmation and an unread Trainer assignment', async ({ page, browser, purchase }, info) => {
  const name = 'Weekly Client'
  const { plan, directory } = purchase
  const trainer = directory.trainers.find(t => t.name === info.project.name + ' clientsave Trainer')
  await reviewWeeklyTime(page, plan, name, trainer.name)
  const client = await savePurchase(page, { ...purchase, plan: { ...plan, from: '18:15', to: '19:15' } }, name, trainer.id)
  await expect(page.locator('.info-row').filter({ has: page.getByText('Birthday', { exact: true }) }).locator('strong')).toHaveText('02/01/1990')
  await page.reload()
  await expect(page.getByRole('heading', { name, level: 1, exact: true })).toBeVisible()
  const inbox = async p => (await read(p, '/api/messages')).filter(m => m.clientId === client.id)
  expect(await inbox(page)).toMatchObject([{
    kind: 'client_created', read: true, readAt: expect.any(String),
    actorId: directory.viewerId, recipientUserId: directory.viewerId, trainerId: trainer.id,
  }])
  const context = await freshContext(browser, page)
  try {
    const other = await context.newPage()
    await signIn(other, 'trainer', trainer.email)
    const { user } = await read(other, '/me')
    expect(user.trainerId).toBe(trainer.id)
    expect(await inbox(other)).toMatchObject([{
      kind: 'client_assignment', read: false, readAt: null,
      actorId: directory.viewerId, recipientUserId: user.id, trainerId: trainer.id,
    }])
  } finally { await context.close() }
})

test('Cancelling the confirmation keeps review intact and the next confirmation saves one client', async ({ page, purchase }) => {
  const trainer = await cancelClient(page, purchase.plan, () => unsaved(page, purchase))
  await savePurchase(page, purchase, 'Confirmation Client', trainer)
})

test('Correcting a blank name on review retains the original Trainer and remarks on save', async ({ page, purchase }) => {
  const plan = { ...purchase.plan, from: '13:00', to: '14:00' }
  const trainer = await correctName(page, plan, () => unsaved(page, purchase))
  const client = await savePurchase(page, { ...purchase, plan }, 'After Quick Edit', trainer)
  expect(client.remarks).toBe('Keep account remark')
  expect((await read(page, '/api/directory')).clients.some(c => c.name === 'Before Quick Edit')).toBe(false)
})

// Keep these future Monday ranges separate from each other and the read-only
// matching cases. Every case must work independently in the same worker database.
function early(plan, weeks) {
  return { ...plan, start: plusDays(plan.start, weeks * 7), from: '06:00', to: '07:00' }
}

test('Replacing an unavailable Sunday with Wednesday on review saves all 24 visits on the corrected days', async ({ page, purchase }) => {
  const plan = early(purchase.plan, 14)
  await correctSchedule(page, plan)
  const trainer = purchase.directory.trainers.find(t => t.name === 'Weekly Twice')
  await savePurchase(page, { ...purchase, plan }, 'Review Schedule Client', trainer.id, [0, 2])
})

async function reserveLaterMonday(page, directory, trainer, start) {
  const offer = directory.packages.find(p => p.name === 'Two sessions')
  const time = { from: '06:30', to: '07:00' }
  const reply = await post(page, '/api/clients', {
    type: 'Individual', remarks: '', packageId: offer.id, packageVersion: offer.version,
    trainerId: trainer.id, trainerVersion: trainer.version, startDate: plusDays(start, 7), sessionsPerWeek: 1,
    clientPreferences: [{ days: ['Monday'], ...time }], fixedWeeklySchedule: [{ day: 'Monday', ...time }],
    people: [{
      name: 'Prior reservation', email: randomUUID() + '@example.test', birthday: '1990-01-02', gender: 'Female',
      phone: { countryCode: '+65', number: '91234567' }, healthNotes: '', assessments: [],
      emergencyContact: { countryCode: '+65', number: '98765432', name: 'Contact', relationship: 'Friend' },
    }],
  })
  expect(reply.status()).toBe(200)
  const previous = await reply.json()
  const calendar = await read(page, '/api/session-calendar')
  const visits = calendar.sessions.filter(s => s.purchaseId === previous.purchaseId)
  expect(visits.map(s => s.date).sort()).toEqual([plusDays(start, 7), plusDays(start, 14)])
}

test('A later overlap excludes one Trainer and saving the other immediately closes the last matching slot', async ({ page, purchase }) => {
  const plan = early(purchase.plan, 28)
  const first = purchase.directory.trainers.find(t => t.name === 'Weekly Monday')
  const other = purchase.directory.trainers.find(t => t.name === 'Weekly Twice')
  await reserveLaterMonday(page, purchase.directory, first, plan.start)
  await beginClient(page, plan, 'Reserved Slot Client')
  await finishMatching(page, ['Monday'], plan)
  const select = page.getByLabel('Matched trainer', { exact: true })
  await expect(select).toHaveValue(other.id)
  await expect(select.locator('option[value="' + first.id + '"]')).toHaveCount(0)
  await savePurchase(page, { ...purchase, plan }, 'Reserved Slot Client', other.id)
  await beginClient(page, { ...plan, email: randomUUID() + '@example.test' }, 'Conflicting Client')
  await finishMatching(page, ['Monday'], plan)
  await expect(page.locator('.onboarding-matching').getByRole('status')).toContainText('No active trainer is free for every session')
  await expect(select).toBeDisabled()
  expect((await read(page, '/api/directory')).clients.some(c => c.name === 'Conflicting Client')).toBe(false)
})
