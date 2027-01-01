import {
  checkPendingAvailability, checkTrainerAvailability, checkTrainerBack, checkTrainerEmail, checkTrainerFields,
  checkTrainerLeave, noOverflow, openAddTrainer, reviewLongQualifications, reviewRestrictedSchedule, stayOnTrainerReview,
} from '../tests/trainer-onboarding.js'
import { account, expect, read, signIn, test as staff } from './fixtures.js'

// These journeys stop before confirmation. Check both attempted writes and
// stored records, even when the last step leaves the form open.
const test = staff.extend({
  page: async ({ page }, use) => {
    await signIn(page, 'owner', account('create'))
    const before = await read(page, '/api/directory')
    const errors = []
    let attempts = 0
    page.on('pageerror', error => errors.push(error.message))
    page.on('request', request => {
      if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/staff/trainers') attempts++
    })
    await use(page)
    const after = await read(page, '/api/directory')
    expect(after.viewerId).toBe(before.viewerId)
    expect(after.trainers).toEqual(before.trainers)
    expect(attempts).toBe(0)
    expect(errors).toEqual([])
  },
})

test('Owner checks Trainer required fields, qualification rows and default rates before submission', async ({ page }) => {
  await openAddTrainer(page)
  await checkTrainerFields(page)
  await noOverflow(page)
})

test('Trainer availability removal and Back preserve rates, identity and permissions', async ({ page }) => {
  await checkTrainerBack(page)
})

test('Trainer availability rejects overlap and pending days while keeping full time controls', async ({ page }) => {
  await checkTrainerAvailability(page)
})

test('Trainer creation protects touches and returns to Trainers only after Leave', async ({ page, hasTouch }) => {
  await checkTrainerLeave(page, hasTouch)
})

test('Trainer review requires a valid email before returning from General Information', async ({ page }) => {
  await checkTrainerEmail(page)
})

test('Trainer review keeps permissions and both days after resolving pending availability', async ({ page }) => {
  await reviewRestrictedSchedule(page)
  await checkPendingAvailability(page)
})

test('Trainer review wraps long qualifications and keeps the full text after Stay', async ({ page }) => {
  const longText = await reviewLongQualifications(page)
  await stayOnTrainerReview(page, longText)
})
