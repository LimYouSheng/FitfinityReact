import { randomUUID } from 'node:crypto'
import { confirmCreation } from '../tests/creation-feedback.js'
import { fillClientRequiredFields } from '../tests/required-fields.js'
import { confirmTrainer } from '../tests/trainer-confirmation.js'
import { checkPersonalEdits, matchSunday, offerSunday } from '../tests/trainer-matching.js'
import { begin, heading, next } from '../tests/trainer-onboarding.js'
import { account, expect, read, signIn, test } from './fixtures.js'
import { enterInvitedAccount } from './invited-account.js'
import { at, nav } from './navigation-journeys.js'

// Several seeded Trainers also match. The new name sorts first at equal
// coverage. Never select a Trainer manually in this journey.
const trainerName = 'A Matched Trainer'
const clientName = 'Assigned To New Trainer'
const field = (page, name) => page.getByLabel(name, { exact: true })
const postResponse = (page, path) => page.waitForResponse(response =>
  response.request().method() === 'POST' && new URL(response.url()).pathname === path)

function sundays(businessDate) {
  const day = new Date(businessDate + 'T00:00:00Z')
  day.setUTCDate(day.getUTCDate() + 7 + (7 - day.getUTCDay()) % 7)
  const first = day.toISOString().slice(0, 10)
  day.setUTCDate(day.getUTCDate() + 7)
  return [first, day.toISOString().slice(0, 10)]
}

async function createTrainer(page, email) {
  await begin(page, trainerName, email)
  await offerSunday(page)
  const response = postResponse(page, '/api/staff/trainers')
  await confirmTrainer(page, trainerName)
  const saved = await response
  expect(saved.status()).toBe(200)
  const trainer = await saved.json()
  expect(trainer.invitation).toBe('sent')
  await page.locator('[data-created-row]').click()
  await expect(page.getByRole('heading', { name: trainerName, level: 1, exact: true })).toBeVisible()
  return trainer.id
}

async function createClient(page, trainerId, templateId, start, email) {
  await page.goto('/#/clients/new')
  await field(page, 'Client name').fill(clientName)
  await fillClientRequiredFields(page, 'Client', email)
  await expect(field(page, 'Client emergency contact name')).toHaveValue('Emergency Contact')
  await page.getByRole('checkbox', { name: 'Add package now' }).check()
  await next(page, 'Package Details')
  await field(page, 'PT Package').selectOption(templateId)
  await field(page, 'Available from').fill(start)
  await field(page, 'Weekly frequency').selectOption('1')
  const preview = postResponse(page, '/api/client-onboarding/matches')
  await matchSunday(page, trainerId)
  const response = await preview
  expect(response.status()).toBe(200)
  const { matches } = await response.json()
  expect(matches.length).toBeGreaterThan(1)
  expect(matches[0]).toMatchObject({
    trainerId, trainerName, matches: 1, total: 1, schedule: [{ day: 'Sunday', from: '14:00', to: '15:00' }],
  })
  await expect(field(page, 'Start time')).toHaveValue('14:00')
  await expect(field(page, 'End time')).toHaveValue('15:00')
  await next(page, 'Review & Confirm')
  await expect(heading(page, 'Review & Confirm')).toBeVisible()
  await page.getByRole('button', { name: 'Create Client', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Create Assigned To New Trainer?', exact: true })).toBeVisible()
  const created = postResponse(page, '/api/clients')
  await confirmCreation(page)
  const saved = await created
  expect(saved.status()).toBe(200)
  const client = await saved.json()
  expect(client.purchaseId).toBeTruthy()
  await page.locator('[data-created-row]').click()
  await expect(page.getByRole('heading', { name: clientName, level: 1, exact: true })).toBeVisible()
  await at(page, 'clients/' + client.id)
  expect(await read(page, '/api/client-creations/' + saved.request().headers()['idempotency-key'])).toEqual(client)
  return client
}

test('New Trainer automatically matches a client before first sign-in and sees the assigned package after enrolment', async ({ page }) => {
  // One multi-account journey, with the same budget as connected-session.
  test.setTimeout(60000)
  const errors = [], writes = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('request', request => {
    const path = new URL(request.url()).pathname
    if (request.method() === 'POST' && ['/api/staff/trainers', '/api/clients'].includes(path)) writes.push(path)
  })
  await signIn(page, 'owner', account('trainercreate'))
  const token = randomUUID(), trainerEmail = 'trainer-' + token + '@example.test'
  const clientEmail = 'client-' + token + '@example.test'
  const trainerId = await createTrainer(page, trainerEmail)
  const directory = await read(page, '/api/directory')
  expect(directory.trainers.filter(t => t.email === trainerEmail)).toMatchObject([{
    id: trainerId, status: 'active', awaiting_first_sign_in: true,
  }])
  const template = directory.packages.find(p => p.name === 'Two sessions')
  const dates = sundays(directory.businessDate)
  const client = await createClient(page, trainerId, template.id, dates[0], clientEmail)

  await enterInvitedAccount(page, trainerEmail, trainerName)
  const { user } = await read(page, '/me')
  expect(user).toMatchObject({ role: 'trainer', email: trainerEmail, trainerId })
  await expect(page.locator('.portal-shell')).toHaveAttribute('data-user-id', user.id)
  await expect(page.locator('.portal-shell')).toHaveAttribute('aria-busy', 'false')
  await nav(page, 'Profile')
  await at(page, 'my-profile')
  await expect(page.getByRole('heading', { name: trainerName, level: 1, exact: true })).toBeVisible()
  await checkPersonalEdits(page)
  await nav(page, 'Clients')
  await at(page, 'clients')
  await expect(page.getByRole('heading', { name: 'Clients', level: 1, exact: true })).toBeVisible()
  await expect(page.getByText(clientName, { exact: true })).toBeVisible()

  const mine = await read(page, '/api/directory')
  expect(mine.viewerId).toBe(user.id)
  expect(mine.trainers).toMatchObject([{ id: trainerId, awaiting_first_sign_in: false }])
  expect(mine.clients).toMatchObject([{
    id: client.id, name: clientName, trainer_id: trainerId, people: [{ email: clientEmail }],
    purchases: [{ id: client.purchaseId, template_id: template.id, trainer_id: trainerId, total_sessions: 2, start_date: dates[0] }],
  }])
  const calendar = await read(page, '/api/session-calendar')
  const sessions = calendar.sessions.filter(s => s.clientId === client.id).sort((a, b) => a.sessionNumber - b.sessionNumber)
  expect(sessions).toMatchObject(dates.map((date, i) => ({
    trainerId, purchaseId: client.purchaseId, readAccess: 'assigned', scheduleState: 'booked',
    date, sessionNumber: i + 1, status: 'scheduled', startsAt: '14:00', endsAt: '15:00',
  })))
  expect(writes).toEqual(['/api/staff/trainers', '/api/clients'])
  expect(errors).toEqual([])
})
