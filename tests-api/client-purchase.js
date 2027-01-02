import { randomUUID } from 'node:crypto'
import { createClient } from '../tests/client-confirmation.js'
import { account, expect, read, signIn, test as staff } from './fixtures.js'

const isCreation = r => r.method() === 'POST' && new URL(r.url()).pathname === '/api/clients'

export function plusDays(date, days) {
  const value = new Date(date + 'T00:00:00Z')
  value.setUTCDate(value.getUTCDate() + days)
  return value.toISOString().slice(0, 10)
}

export const test = staff.extend({
  purchase: async ({ page }, use) => {
    const errors = [], writes = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('request', request => { if (isCreation(request)) writes.push(request.postDataJSON()) })
    await signIn(page, 'owner', account('clientsave'))
    const directory = await read(page, '/api/directory')
    const offer = count => directory.packages.find(p => p.name === 'Weekly ' + count).id
    const today = directory.businessDate
    const monday = plusDays(today, 7 + (8 - new Date(today + 'T00:00:00Z').getUTCDay()) % 7)
    const plan = {
      start: monday, packageId: offer(12), expandedPackageId: offer(24),
      email: randomUUID() + '@example.test', from: '12:00', to: '13:00',
    }
    await use({ directory, plan, writes })
    expect(writes).toHaveLength(1)
    expect(errors).toEqual([])
  },
})

export async function unsaved(page, purchase) {
  expect(purchase.writes).toEqual([])
  const clients = (await read(page, '/api/directory')).clients
  expect(clients).toEqual(purchase.directory.clients)
  return clients
}

// The independent calendar and directory reads must match every selected day
// and time, even when the first and last visits alone would appear correct.
export async function savePurchase(page, purchase, name, trainerId, weekdays = [0]) {
  const { plan, writes } = purchase
  expect(writes).toEqual([])
  const pending = page.waitForResponse(r => isCreation(r.request()))
  await createClient(page, name)
  const response = await pending
  expect(response.status()).toBe(200)
  const key = response.request().headers()['idempotency-key']
  expect(key).toBeTruthy()
  const saved = await response.json()
  await expect(page).toHaveURL(new RegExp('#/clients/' + saved.id + '$'))
  expect(await read(page, '/api/client-creations/' + key)).toEqual(saved)
  const total = weekdays.length * 12
  const template = weekdays.length === 1 ? plan.packageId : plan.expandedPackageId
  expect(writes).toMatchObject([{ trainerId, packageId: template, startDate: plan.start, sessionsPerWeek: weekdays.length }])
  const directory = await read(page, '/api/directory')
  const clients = directory.clients.filter(c => c.name === name)
  expect(clients).toMatchObject([{
    id: saved.id, trainer_id: trainerId, people: expect.arrayContaining([expect.objectContaining({ email: plan.email })]),
    purchases: [{
      id: saved.purchaseId, template_id: template, trainer_id: trainerId, start_date: plan.start,
      end_date: plusDays(plan.start, 89), sessions_per_week: weekdays.length, used: 0, total_sessions: total, validity_days: 90,
    }],
  }])
  expect(clients[0].purchases[0].schedule.map(s => s.weekday).sort()).toEqual(weekdays)
  const calendar = await read(page, '/api/session-calendar')
  const sessions = calendar.sessions.filter(s => s.clientId === saved.id).sort((a, b) => a.sessionNumber - b.sessionNumber)
  expect(sessions).toMatchObject(Array.from({ length: total }, (_, i) => ({
    purchaseId: saved.purchaseId, trainerId, sessionNumber: i + 1, status: 'scheduled', scheduleState: 'booked',
    date: plusDays(plan.start, Math.floor(i / weekdays.length) * 7 + weekdays[i % weekdays.length]),
    startsAt: plan.from, endsAt: plan.to,
  })))
  return clients[0]
}
