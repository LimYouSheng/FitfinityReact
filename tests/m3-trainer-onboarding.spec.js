import { confirmCreation } from './creation-feedback.js'
import {
  begin, block, checkPendingAvailability, checkTrainerAvailability, checkTrainerBack,
  checkTrainerEmail, checkTrainerFields, checkTrainerLeave, heading, next, noOverflow, openAddTrainer, ready,
  returnToTrainerReview, reviewLongQualifications, reviewRestrictedSchedule, reviewTrainer, stayOnTrainerReview, trainerSummary,
} from './trainer-onboarding.js'
import { fillClientRequiredFields, expect, test, selectDemoIdentity } from './fixtures.js'

const KEY = 'fitfinity-m2-demo-db-v4'

async function confirm(page, name, trace = true) {
  await reviewTrainer(page)
  await page.getByRole('button', { name: 'Create Trainer', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: `Create ${name}?`, exact: true })
  await expect(dialog).toBeVisible()
  if (trace) return confirmCreation(page)
  await dialog.getByRole('button', { name: 'Confirm', exact: true }).click()
}

async function saved(page, email = 'm3-trainer@example.com') {
  return page.evaluate(({ key, email }) => {
    const state = JSON.parse(localStorage.getItem(key))
    const trainer = state.trainers.find(item => item.email === email)
    return { trainer, count: state.trainers.filter(item => item.email === email).length,
      user: state.users.find(item => item.trainerId === trainer.id),
      messages: state.messages.filter(item => item.trainerId === trainer.id) }
  }, { key: KEY, email })
}

async function tab(page, name) {
  const menu = page.locator('.profile-menu')
  await expect(menu).toBeVisible()
  if (await menu.locator('summary').isVisible()) await menu.locator('summary').click()
  await menu.getByRole('button', { name, exact: true }).click()
}

test('M3 Add Trainer shows one validated section, required fields and default rates', async ({ page }) => {
  await openAddTrainer(page)
  const before = await page.evaluate(key => localStorage.getItem(key), KEY)
  await checkTrainerFields(page)
  expect(await page.evaluate(key => localStorage.getItem(key), KEY)).toBe(before)
  await noOverflow(page)
})

test('M3 owner creates a trainer with rates, phone, availability, controls, identity and routed messages', async ({ page }) => {
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await begin(page)
  await page.getByLabel('Trainer phone country code', { exact: true }).selectOption('+60')
  await page.getByLabel('Trainer phone number', { exact: true }).fill('123456789')
  await next(page, 'Training & Rates')
  await page.getByLabel('Peak session rate', { exact: true }).fill('85.50')
  await page.getByLabel('Off-peak session rate', { exact: true }).fill('60')
  await next(page, 'Trainer Availability')
  await block(page)
  await next(page, 'Permissions')
  for (const name of ['Manage Schedules', 'Manage Health Forms', 'Add and Edit Clients', 'Manage Client Packages']) {
    await expect(page.getByRole('checkbox', { name, exact: true })).toBeChecked()
  }
  await page.getByRole('checkbox', { name: 'Manage Schedules', exact: true }).uncheck()
  await confirm(page, 'M3 New Trainer')
  await page.locator('[data-created-row]').click()
  await expect(page.getByRole('heading', { name: 'M3 New Trainer', level: 1, exact: true })).toBeVisible()
  await expect(page.getByRole('dialog', { name: 'Leave without saving?', exact: true })).toHaveCount(0)
  const result = await saved(page)
  expect(result.count).toBe(1)
  expect(result.trainer).toMatchObject({ phone: '+60 123456789', birthday: '1990-01-02', rates: { peak: 85.5, offPeak: 60 }, status: 'active' })
  expect(result.trainer.availability.Sunday).toEqual([['10:00', '12:00']])
  expect(result.trainer.approvalNeeded).toEqual({
    availability: true, sessionTime: true, trainerReassignment: true, fixedWeeklySchedule: true,
    addClient: true, managePackages: true, healthFormExchange: true,
  })
  expect(result.user).toMatchObject({ role: 'trainer', status: 'active', trainerId: result.trainer.id })
  expect(result.messages).toHaveLength(2)
  const confirmation = result.messages.find(item => item.recipientRole === 'owner')
  expect(confirmation.readBy).toEqual({ 'u-owner': { readAt: confirmation.createdAt } })
  expect(result.messages.find(item => item.recipientTrainerId === result.trainer.id).readBy).toEqual({})
  for (const message of result.messages) {
    expect(message).not.toHaveProperty('read')
    expect(message).not.toHaveProperty('readAt')
  }
  await tab(page, 'Availability')
  await expect(heading(page, 'Approved Availability')).toBeVisible()
  await expect(page.locator('.week-row').filter({ hasText: 'Sunday' }).locator('.hours')).toHaveText('10:00 – 12:00')
  await page.reload()
  await expect(page.getByRole('heading', { name: 'M3 New Trainer', level: 1, exact: true })).toBeVisible()
  expect(errors).toEqual([])
})

test('M3 trainer reset and Back preserve other sections, rates and controls without saving', async ({ page }) => {
  await checkTrainerBack(page)
})

test('M3 trainer availability blocks overlaps and pending days and retains compact controls', async ({ page }) => {
  await checkTrainerAvailability(page)
})

test('M3 trainer confirmation can be cancelled and retried without duplicate records', async ({ page }) => {
  await begin(page)
  await ready(page)
  await reviewTrainer(page)
  const before = await page.evaluate(key => localStorage.getItem(key), KEY)
  await page.getByRole('button', { name: 'Create Trainer', exact: true }).click()
  await page.getByRole('dialog', { name: 'Create M3 New Trainer?', exact: true }).getByRole('button', { name: 'Cancel', exact: true }).click()
  expect(await page.evaluate(key => localStorage.getItem(key), KEY)).toBe(before)
  await confirm(page, 'M3 New Trainer')
  await page.locator('[data-created-row]').click()
  await expect(page.getByRole('heading', { name: 'M3 New Trainer', level: 1, exact: true })).toBeVisible()
  expect((await saved(page)).count).toBe(1)
})

test('M3 duplicate trainer email leaves the draft recoverable and writes nothing until corrected', async ({ page }) => {
  await begin(page, 'M3 Duplicate Trainer', 'MARCUS@FITFINITY.SG')
  const original = await saved(page, 'marcus@fitfinity.sg')
  expect(original.count).toBe(1)
  expect(original.trainer.name).toBe('Marcus Tan')
  await ready(page)
  const before = await page.evaluate(key => localStorage.getItem(key), KEY)
  await confirm(page, 'M3 Duplicate Trainer', false)
  await expect(page.locator('.notification-error').getByRole('alert')).toContainText('already belongs')
  await expect(page.locator('.onboarding-error[role="alert"]')).toHaveCount(0)
  expect(await page.evaluate(key => localStorage.getItem(key), KEY)).toBe(before)
  await page.getByRole('button', { name: 'Edit General Information', exact: true }).click()
  await expect(page.getByLabel('Trainer name', { exact: true })).toHaveValue('M3 Duplicate Trainer')
  await page.getByLabel('Trainer email', { exact: true }).fill('corrected@example.com')
  await page.getByRole('button', { name: 'Return to Review & Confirm', exact: true }).click()
  await confirm(page, 'M3 Duplicate Trainer')
  await page.locator('[data-created-row]').click()
  await expect(page.getByRole('heading', { name: 'M3 Duplicate Trainer', level: 1, exact: true })).toBeVisible()
  expect((await saved(page, 'corrected@example.com')).count).toBe(1)
  expect(await saved(page, 'marcus@fitfinity.sg')).toEqual(original)
})

test('M3 trainer Cancel uses the existing unsaved-edit guard and returns to Trainers', async ({ page, hasTouch }) => {
  await checkTrainerLeave(page, hasTouch)
})

test('M3 a newly created trainer is immediately available in automatic client matching and demo identity', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-08-31T04:00:00Z'))
  await begin(page)
  await next(page, 'Training & Rates')
  await next(page, 'Trainer Availability')
  await block(page, 'Sunday', '14:00', '15:00')
  await next(page, 'Permissions')
  await confirm(page, 'M3 New Trainer')
  await page.locator('[data-created-row]').click()
  await expect(page.getByRole('heading', { name: 'M3 New Trainer', level: 1, exact: true })).toBeVisible()
  const trainer = await saved(page)
  await page.goto('/#/clients/new')
  await page.getByLabel('Client name', { exact: true }).fill('Assigned To New Trainer')
  await fillClientRequiredFields(page)
  await page.getByRole('checkbox', { name: 'Add package now' }).check()
  await next(page, 'Package Details')
  await page.getByLabel('Available from', { exact: true }).fill('2026-09-07')
  await next(page, 'Client Availability')
  await block(page, 'Sunday', '14:00', '15:00')
  await next(page, 'Trainer Matching')
  await expect(page.getByRole('button', { name: 'Find Matching Trainers', exact: true })).toHaveCount(0)
  await expect(page.getByLabel('Matched trainer', { exact: true })).toHaveValue(trainer.trainer.id)
  await next(page, 'Review & Confirm')
  await expect(heading(page, 'Review & Confirm')).toBeVisible()
  await page.getByRole('button', { name: 'Create Client', exact: true }).click()
  await page.getByRole('dialog', { name: 'Create Assigned To New Trainer?', exact: true }).getByRole('button', { name: 'Confirm', exact: true }).click()
  await page.locator('[data-created-row]').click()
  await expect(page.getByRole('heading', { name: 'Assigned To New Trainer', level: 1, exact: true })).toBeVisible()
  await selectDemoIdentity(page, trainer.user.id)
  await expect(page.getByRole('heading', { name: 'Welcome back, M3 New Trainer', exact: true })).toBeVisible()
  await page.evaluate(() => { location.hash = '#/my-profile' })
  await expect(page.getByRole('heading', { name: 'M3 New Trainer', level: 1, exact: true })).toBeVisible()
  const general = page.locator('.panel').filter({ has: page.getByRole('heading', { name: 'General Information', exact: true }) })
  // Only personal details can be edited. Manager controls stay unavailable.
  await expect(page.getByRole('button', { name: 'Edit', exact: true })).toHaveCount(1)
  await expect(general.getByText('Public profile', { exact: true })).toHaveCount(0)
  await general.getByRole('button', { name: 'Edit', exact: true }).click()
  await expect(general.getByLabel('Trainer name', { exact: true })).toBeDisabled()
  await expect(general.getByLabel('Trainer email', { exact: true })).toBeDisabled()
  await expect(general.getByLabel('Trainer public profile', { exact: true })).toHaveCount(0)
  await expect(general.getByLabel('Trainer phone number', { exact: true })).toBeEnabled()
  await expect(general.getByRole('button', { name: 'Save', exact: true })).toBeDisabled()
  await general.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(page.locator('.content')).not.toHaveClass(/edit-active/)
  await expect(page.locator('.profile-menu button').filter({ hasText: 'Assigned Clients' })).toHaveCount(0)
  await page.evaluate(() => { location.hash = '#/clients' })
  await expect(page.getByRole('heading', { name: 'Clients', level: 1, exact: true })).toBeVisible()
  await expect(page.getByText('Assigned To New Trainer', { exact: true })).toBeVisible()
})

test('M3 trainer summary shows all sections and saves the reviewed rate and approval quick edits once', async ({ page }) => {
  await begin(page)
  await page.getByLabel('Trainer phone number', { exact: true }).fill('9123 4567')
  await page.getByRole('button', { name: 'Add qualification' }).click()
  await page.getByLabel('Qualification 1', { exact: true }).fill('ACE qualification')
  await ready(page)
  const before = await page.evaluate(key => localStorage.getItem(key), KEY)
  await expect(page.getByRole('button', { name: 'Create Trainer', exact: true })).toHaveCount(0)
  await reviewTrainer(page)
  await expect(page.getByLabel('Creation progress', { exact: true })).toHaveText('Step 5 of 5')
  await expect(trainerSummary(page, 'General Information')).toContainText('+65 9123 4567')
  await expect(trainerSummary(page, 'General Information')).toContainText('ACE qualification')
  await expect(trainerSummary(page, 'Training & Rates')).toContainText('S$80.00 / session')
  await expect(trainerSummary(page, 'Trainer Availability')).toContainText('Sunday · 10:00–12:00')
  for (const title of ['General Information', 'Training & Rates', 'Trainer Availability', 'Permissions']) {
    await expect(page.getByRole('button', { name: `Edit ${title}`, exact: true })).toBeVisible()
  }
  await page.getByRole('button', { name: 'Edit Training & Rates', exact: true }).click()
  await page.getByLabel('Peak session rate', { exact: true }).fill('95.50')
  await returnToTrainerReview(page)
  await expect(heading(page, 'Review & Confirm')).toBeVisible()
  await expect(trainerSummary(page, 'Training & Rates')).toContainText('S$95.50 / session')
  await page.getByRole('button', { name: 'Edit Permissions', exact: true }).click()
  await page.getByRole('checkbox', { name: 'Manage Schedules', exact: true }).uncheck()
  await returnToTrainerReview(page)
  await expect(trainerSummary(page, 'Permissions')).toContainText('Manage Health FormsAllowed')
  await expect(trainerSummary(page, 'Permissions')).toContainText('Manage SchedulesNot allowed')
  expect(await page.evaluate(key => localStorage.getItem(key), KEY)).toBe(before)
  await confirm(page, 'M3 New Trainer')
  await page.locator('[data-created-row]').click()
  await expect(page.getByRole('heading', { name: 'M3 New Trainer', level: 1, exact: true })).toBeVisible()
  const result = await saved(page)
  expect(result.count).toBe(1)
  expect(result.trainer.rates.peak).toBe(95.5)
  expect(result.trainer.approvalNeeded).toEqual({
    availability: true, sessionTime: true, trainerReassignment: true, fixedWeeklySchedule: true,
    addClient: true, managePackages: true, healthFormExchange: true,
  })
})

test('M3 trainer summary General Information edit cannot return with an invalid required email', async ({ page }) => {
  await checkTrainerEmail(page)
})

test('M3 trainer summary availability quick edit checks pending blocks and preserves the other draft sections', async ({ page }) => {
  await reviewRestrictedSchedule(page)
  const before = await page.evaluate(key => localStorage.getItem(key), KEY)
  await checkPendingAvailability(page)
  expect(await page.evaluate(key => localStorage.getItem(key), KEY)).toBe(before)
})

test('M3 long form summary wraps without overflow and Cancel retains the whole draft when staying', async ({ page }) => {
  const longText = await reviewLongQualifications(page)
  const before = await page.evaluate(key => localStorage.getItem(key), KEY)
  await stayOnTrainerReview(page, longText)
  expect(await page.evaluate(key => localStorage.getItem(key), KEY)).toBe(before)
})
