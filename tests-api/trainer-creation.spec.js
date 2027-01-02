import { randomUUID } from 'node:crypto'
import {
  checkDuplicateTrainerEmail, confirmTrainer, correctTrainerEmail, editTrainerReview,
  fillTrainerQualification, setTrainerRatesAndPermissions,
} from '../tests/trainer-confirmation.js'
import { begin, heading, ready, reviewTrainer } from '../tests/trainer-onboarding.js'
import { account, expect, profileAction, read, signIn, test as staff } from './fixtures.js'
import { enterInvitedAccount } from './invited-account.js'

const isCreation = request => request.method() === 'POST' && new URL(request.url()).pathname === '/api/staff/trainers'
const test = staff.extend({
  creation: async ({ page }, use) => {
    const errors = [], attempts = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('request', request => {
      if (isCreation(request)) attempts.push(request.postDataJSON().email.toLowerCase())
    })
    await signIn(page, 'owner', account('trainercreate'))
    const { viewerId, trainers } = await read(page, '/api/directory')
    const email = randomUUID() + '@example.test'
    await use({ email, viewerId, trainers, attempts })
    expect(errors).toEqual([])
  },
})

async function unchanged(page, creation, expectedAttempts = []) {
  const current = await read(page, '/api/directory')
  expect(current.viewerId).toBe(creation.viewerId)
  expect(current.trainers).toEqual(creation.trainers)
  expect(creation.attempts).toEqual(expectedAttempts)
}

async function saveTrainer(page, creation, name, previousAttempts = []) {
  const response = page.waitForResponse(r => isCreation(r.request()))
  await confirmTrainer(page, name)
  const saved = await response
  expect(saved.status()).toBe(200)
  const result = await saved.json()
  expect(result.invitation).toBe('sent')
  const key = saved.request().headers()['idempotency-key']
  expect(key).toBeTruthy()
  const row = page.locator('[data-created-row]')
  await expect(row).toContainText(name)
  await row.click()
  await expect(page.getByRole('heading', { name, level: 1, exact: true })).toBeVisible()
  await expect(page.getByRole('dialog', { name: 'Leave without saving?', exact: true })).toHaveCount(0)
  const [receipt, directory] = await Promise.all([
    read(page, '/api/staff/trainer-creations/' + key), read(page, '/api/directory'),
  ])
  expect(receipt).toEqual(result)
  expect(creation.attempts).toEqual([...previousAttempts, creation.email])
  expect(directory.viewerId).toBe(creation.viewerId)
  expect(directory.trainers.filter(t => t.email !== creation.email)).toEqual(creation.trainers)
  const matches = directory.trainers.filter(t => t.email === creation.email)
  expect(matches).toHaveLength(1)
  expect(matches[0]).toMatchObject({
    id: result.id, name, status: 'active', awaiting_first_sign_in: true,
    availability: [{ weekday: 6, starts_at: '10:00:00', ends_at: '12:00:00' }],
  })
  return matches[0]
}

// The four schedule flags store approval requirements. The three independent
// capabilities store grants. Unchecking only Manage Schedules leaves all seven true.
const schedulesOff = {
  approve_availability: true, approve_session_time: true, approve_session_trainer: true, approve_weekly_schedule: true,
  can_add_client: true, can_manage_packages: true, can_exchange_health_forms: true,
}

test('Owner cancels Trainer confirmation and saves exactly one invitation on the next confirmation', async ({ page, creation }) => {
  const name = 'Cancel Trainer'
  await begin(page, name, creation.email)
  await ready(page)
  await reviewTrainer(page)
  await page.getByRole('button', { name: 'Create Trainer', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Create Cancel Trainer?', exact: true })
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(heading(page, 'Review & Confirm')).toBeVisible()
  await unchanged(page, creation)
  await saveTrainer(page, creation, name)
})

test('Owner saves Trainer details and only the invited Trainer receives an unread welcome', async ({ page, creation }) => {
  const name = 'New Trainer'
  const inbox = () => read(page, '/api/messages')
  const unread = messages => messages.filter(row => !row.read).map(row => row.id)
  const before = unread(await inbox())
  await begin(page, name, creation.email)
  await setTrainerRatesAndPermissions(page)
  const trainer = await saveTrainer(page, creation, name)
  expect(trainer).toMatchObject({
    phone_country_code: '+60', phone_number: '123456789', birthday: '1990-01-02',
    peak_rate_cents: 8550, off_peak_rate_cents: 6000, ...schedulesOff,
  })
  await profileAction(page, 'Availability')
  await expect(heading(page, 'Approved Availability')).toBeVisible()
  await expect(page.locator('.week-row').filter({ hasText: 'Sunday' }).locator('.hours')).toHaveText('10:00 – 12:00')
  await page.reload()
  await expect(page.getByRole('heading', { name, level: 1, exact: true })).toBeVisible()
  const ownerInbox = await inbox()
  expect(unread(ownerInbox)).toEqual(before)
  const forTrainer = messages => messages.filter(row => row.trainerId === trainer.id)
  const ownerCopy = forTrainer(ownerInbox)
  expect(ownerCopy).toMatchObject([{
    kind: 'trainer_created', title: 'New trainer created: New Trainer', actorId: creation.viewerId,
    recipientUserId: creation.viewerId, read: true, readAt: expect.any(String),
  }])
  await enterInvitedAccount(page, creation.email, name)
  const { user } = await read(page, '/me')
  expect(user).toMatchObject({ role: 'trainer', trainerId: trainer.id, name, email: creation.email })
  const welcome = forTrainer(await inbox())
  expect(welcome).toMatchObject([{
    kind: 'trainer_created', title: 'Welcome to OneFitfinity', actorId: creation.viewerId,
    recipientUserId: user.id, read: false, readAt: null,
  }])
  expect(welcome[0].id).not.toBe(ownerCopy[0].id)
  const mine = await read(page, '/api/directory')
  expect(mine.viewerId).toBe(user.id)
  expect(mine.trainers).toMatchObject([{ id: trainer.id, status: 'active', awaiting_first_sign_in: false }])
})

test('Duplicate Trainer email is rejected without a write and the corrected draft saves once', async ({ page, creation }) => {
  const name = 'M3 Duplicate Trainer', existing = 'trainer@example.test'
  expect(creation.trainers.filter(t => t.email === existing)).toMatchObject([{ name: 'Browser Trainer' }])
  await begin(page, name, existing.toUpperCase())
  await ready(page)
  const response = page.waitForResponse(r => isCreation(r.request()))
  await confirmTrainer(page, name, false)
  const rejected = await response
  expect(rejected.status()).toBe(409)
  expect(await rejected.json()).toMatchObject({ error: { code: 'STAFF_EMAIL_EXISTS' } })
  await checkDuplicateTrainerEmail(page)
  await unchanged(page, creation, [existing])
  await correctTrainerEmail(page, creation.email)
  await saveTrainer(page, creation, name, [existing])
})

test('Trainer review edits persist the final rates and permissions only after confirmation', async ({ page, creation }) => {
  const name = 'Reviewed Trainer'
  await begin(page, name, creation.email)
  await fillTrainerQualification(page)
  await editTrainerReview(page)
  await unchanged(page, creation)
  const trainer = await saveTrainer(page, creation, name)
  expect(trainer).toMatchObject({
    qualifications: 'ACE qualification', peak_rate_cents: 9550, off_peak_rate_cents: 5500, ...schedulesOff,
  })
})
