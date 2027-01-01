import { expect } from '@playwright/test'
import { expectRequiredFieldHighlights } from './required-fields.js'
import { checkCreationDraft } from './dialog-dismissal.js'
import { waitForDialogLayout } from './dialog-layout.js'
import { removeAvailability, checkTimeRow } from './availability-controls.js'

export const heading = (page, name) => page.getByRole('heading', { level: 2, name, exact: true })
export const next = async (page, name) => {
  await page.getByRole('button', { name: `Continue to ${name}`, exact: true }).click()
  const actions = page.locator('.onboarding-step-actions')
  const backButton = actions.getByRole('button', { name: /^Back to / })
  if (await backButton.count()) {
    await waitForDialogLayout(backButton)
    const back = await backButton.boundingBox()
    const next = await actions.locator('button[type="submit"]').boundingBox()
    expect(back.x + back.width).toBeLessThanOrEqual(next.x)
    expect(Math.abs(back.y + back.height - next.y - next.height)).toBeLessThanOrEqual(2)
  }
}
const back = (page, name) => page.getByRole('button', { name: `Back to ${name}`, exact: true }).click()

export async function begin(page, name = 'M3 New Trainer', email = 'm3-trainer@example.com') {
  await page.goto('/#/trainers/new')
  await page.getByLabel('Trainer name', { exact: true }).fill(name)
  await page.getByLabel('Trainer email', { exact: true }).fill(email)
  await page.getByLabel('Trainer phone number', { exact: true }).fill('91234567')
  await page.getByLabel('Trainer birthday', { exact: true }).fill('1990-01-02')
  await page.getByLabel('Trainer gender', { exact: true }).selectOption('Female')
  await page.getByLabel('Trainer type', { exact: true }).fill('Personal')
}

export async function block(page, day = 'Sunday', from = '10:00', to = '12:00') {
  await page.getByRole('button', { name: day, exact: true }).click()
  await page.getByLabel('Availability from', { exact: true }).fill(from)
  await page.getByLabel('Availability to', { exact: true }).fill(to)
  await page.getByRole('button', { name: 'Add Time', exact: true }).click()
}

export async function ready(page) {
  await next(page, 'Training & Rates')
  await next(page, 'Trainer Availability')
  await block(page)
  await next(page, 'Permissions')
}

export async function reviewTrainer(page) {
  if (!(await heading(page, 'Review & Confirm').isVisible())) await next(page, 'Review & Confirm')
  await expect(heading(page, 'Review & Confirm')).toBeVisible()
}

export async function noOverflow(page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
}

export const trainerSummary = (page, title) => page.getByRole('region', { name: title, exact: true })
export const returnToTrainerReview = page => page.getByRole('button', { name: 'Return to Review & Confirm', exact: true }).click()

export async function openAddTrainer(page) {
  await page.goto('/#/trainers')
  await page.getByRole('button', { name: 'Add Trainer', exact: true }).click()
}

export async function checkTrainerFields(page) {
  await expect(page.locator('.trainer-onboarding .panel')).toHaveCount(1)
  await expect(page.getByLabel('Peak session rate', { exact: true })).toHaveCount(0)
  await expect(page.getByLabel('Trainer phone country code', { exact: true })).toHaveValue('+65')
  await expect(page.getByLabel('Trainer name', { exact: true })).toHaveAttribute('aria-required', 'true')
  await expect(page.getByLabel('Trainer birthday', { exact: true })).toHaveAttribute('aria-required', 'true')
  await expectRequiredFieldHighlights(page, 7)
  await expect(page.getByLabel('Trainer public profile', { exact: true })).not.toHaveAttribute('required')
  await expect(page.getByLabel('Trainer public profile', { exact: true })).toHaveCSS('border-top-color', 'rgb(59, 66, 81)')
  const add = page.getByRole('button', { name: 'Add qualification' })
  await expect(page.getByLabel('Qualification 1', { exact: true })).toHaveCount(0)
  for (const n of [1, 2, 3]) {
    await add.click()
    const input = page.getByLabel(`Qualification ${n}`, { exact: true })
    await expect(input).not.toHaveAttribute('required')
    await input.fill(`Credential ${n}`)
  }
  await waitForDialogLayout(add)
  const [first, second, third] = await page.locator('.qualification-input input').evaluateAll(inputs => inputs.map(i => i.getBoundingClientRect().toJSON()))
  expect(first.y).toBe(second.y)
  expect(first.x).toBe(third.x)
  expect(second.x).toBeGreaterThan(first.x)
  expect(third.y).toBeGreaterThan(first.y)
  for (const n of [3, 2, 1]) await page.getByRole('button', { name: `Remove qualification ${n}` }).click()
  await next(page, 'Training & Rates')
  await expect(heading(page, 'General Information')).toBeVisible()
  await expect(page.getByLabel('Trainer name', { exact: true })).toHaveAttribute('aria-invalid', 'true')
  await expectRequiredFieldHighlights(page, 7)
  await page.getByLabel('Trainer name', { exact: true }).fill('Validation Trainer')
  await expect(page.getByLabel('Trainer name', { exact: true })).toHaveCSS('border-top-color', 'rgb(59, 66, 81)')
  await page.getByLabel('Trainer name', { exact: true }).fill('')
  await expect(page.getByLabel('Trainer name', { exact: true })).toHaveCSS('border-top-color', 'rgb(59, 66, 81)')
  await page.getByLabel('Trainer name', { exact: true }).fill('Validation Trainer')
  await page.getByLabel('Trainer email', { exact: true }).fill('invalid')
  await page.getByLabel('Trainer gender', { exact: true }).selectOption('Female')
  await page.getByLabel('Trainer type', { exact: true }).fill('Personal')
  await next(page, 'Training & Rates')
  await expect(page.getByLabel('Trainer email', { exact: true })).toHaveAttribute('aria-invalid', 'true')
  await page.getByLabel('Trainer email', { exact: true }).fill('validation@example.com')
  await next(page, 'Training & Rates')
  await expect(heading(page, 'General Information')).toBeVisible()
  await expect(page.getByLabel('Trainer phone number', { exact: true })).toHaveAttribute('aria-invalid', 'true')
  await expect(page.getByLabel('Trainer birthday', { exact: true })).toHaveAttribute('aria-invalid', 'true')
  await page.getByLabel('Trainer phone number', { exact: true }).fill('91234567')
  await page.getByLabel('Trainer birthday', { exact: true }).fill('1990-01-02')
  await expectRequiredFieldHighlights(page, 7)
  await next(page, 'Training & Rates')
  await expect(page.getByLabel('Trainer name', { exact: true })).toHaveCount(0)
  await expect(page.getByLabel('Peak session rate', { exact: true })).toHaveValue('80')
  await expect(page.getByLabel('Off-peak session rate', { exact: true })).toHaveValue('55')
  await expectRequiredFieldHighlights(page, 2)
  await page.getByLabel('Peak session rate', { exact: true }).fill('-1')
  await next(page, 'Trainer Availability')
  await expect(heading(page, 'Training & Rates')).toBeVisible()
  await expect(page.getByLabel('Peak session rate', { exact: true })).toHaveAttribute('aria-invalid', 'true')
}

export async function checkTrainerBack(page) {
  await begin(page)
  await next(page, 'Training & Rates')
  await expect(heading(page, 'Training & Rates')).toBeVisible()
  await page.getByLabel('Peak session rate', { exact: true }).fill('90')
  await next(page, 'Trainer Availability')
  await block(page)
  await next(page, 'Permissions')
  await page.getByRole('checkbox', { name: 'Manage Schedules', exact: true }).uncheck()
  await back(page, 'Trainer Availability')
  await removeAvailability(page)
  await expect(page.getByText('No availability blocks added yet.', { exact: true })).toBeVisible()
  await expect(page.getByLabel('Availability from', { exact: true })).toHaveValue('10:00')
  await expect(page.getByLabel('Availability to', { exact: true })).toHaveValue('12:00')
  await next(page, 'Permissions')
  await expect(heading(page, 'Permissions')).toBeVisible()
  await back(page, 'Trainer Availability')
  await expect(heading(page, 'Trainer Availability')).toBeVisible()
  await block(page, 'Monday', '18:00', '19:00')
  await back(page, 'Training & Rates')
  await expect(page.getByLabel('Peak session rate', { exact: true })).toHaveValue('90')
  await back(page, 'General Information')
  await expect(page.getByLabel('Trainer name', { exact: true })).toHaveValue('M3 New Trainer')
  await next(page, 'Training & Rates')
  await next(page, 'Trainer Availability')
  await next(page, 'Permissions')
  await expect(page.getByRole('checkbox', { name: 'Manage Schedules', exact: true })).not.toBeChecked()
}

export async function checkTrainerAvailability(page) {
  await begin(page)
  await next(page, 'Training & Rates')
  await next(page, 'Trainer Availability')
  await block(page)
  await block(page, 'Sunday', '11:00', '13:00')
  await expect(page.getByRole('alert')).toContainText('overlaps')
  await expect(page.getByLabel('Trainer availability blocks', { exact: true }).locator('.onboarding-preference-row')).toHaveCount(1)
  await page.getByLabel('Availability from', { exact: true }).fill('12:00')
  await page.getByRole('button', { name: 'Add Time', exact: true }).click()
  await expect(page.getByLabel('Trainer availability blocks', { exact: true }).locator('.onboarding-preference-row')).toHaveCount(2)
  await page.getByRole('button', { name: 'Monday', exact: true }).click()
  await next(page, 'Permissions')
  await expect(page.getByRole('alert')).toContainText('Select Add Time')
  await checkTimeRow(page)
  await noOverflow(page)
}

export async function checkTrainerLeave(page, hasTouch) {
  await openAddTrainer(page)
  await page.getByLabel('Trainer name', { exact: true }).fill('Keep Trainer Draft')
  await checkCreationDraft(page, hasTouch, page.getByLabel('Trainer name', { exact: true }), 'Keep Trainer Draft')
  await page.getByRole('button', { name: 'Close dialog', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Leave without saving?', exact: true })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Stay', exact: true }).click()
  await expect(page.getByLabel('Trainer name', { exact: true })).toHaveValue('Keep Trainer Draft')
  await page.getByRole('button', { name: 'Close dialog', exact: true }).click()
  await dialog.getByRole('button', { name: 'Leave', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Trainers', level: 1, exact: true })).toBeVisible()
}

export async function checkTrainerEmail(page) {
  await begin(page)
  await ready(page)
  await reviewTrainer(page)
  await page.getByRole('button', { name: 'Edit General Information', exact: true }).click()
  await page.getByLabel('Trainer email', { exact: true }).fill('')
  await returnToTrainerReview(page)
  await expect(heading(page, 'General Information')).toBeVisible()
  await expect(page.getByLabel('Trainer email', { exact: true })).toHaveAttribute('aria-invalid', 'true')
  await page.getByLabel('Trainer email', { exact: true }).fill('review-changed@example.com')
  await returnToTrainerReview(page)
  await expect(heading(page, 'Review & Confirm')).toBeVisible()
  await expect(trainerSummary(page, 'General Information')).toContainText('review-changed@example.com')
  await expect(trainerSummary(page, 'Trainer Availability')).toContainText('Sunday · 10:00–12:00')
}

export async function reviewRestrictedSchedule(page) {
  await begin(page)
  await ready(page)
  await page.getByRole('checkbox', { name: 'Manage Schedules', exact: true }).uncheck()
  await reviewTrainer(page)
}

export async function checkPendingAvailability(page) {
  await page.getByRole('button', { name: 'Edit Trainer Availability', exact: true }).click()
  await page.getByRole('button', { name: 'Monday', exact: true }).click()
  await returnToTrainerReview(page)
  await expect(heading(page, 'Trainer Availability')).toBeVisible()
  await expect(page.getByRole('alert')).toContainText('Select Add Time')
  await page.getByRole('button', { name: 'Add Time', exact: true }).click()
  await returnToTrainerReview(page)
  await expect(heading(page, 'Review & Confirm')).toBeVisible()
  await expect(trainerSummary(page, 'Trainer Availability')).toContainText('Monday')
  await expect(trainerSummary(page, 'Trainer Availability')).toContainText('Sunday')
  await expect(trainerSummary(page, 'Permissions')).toContainText('Manage Health FormsAllowed')
  await expect(trainerSummary(page, 'Permissions')).toContainText('Manage SchedulesNot allowed')
}

export async function reviewLongQualifications(page) {
  await begin(page)
  const longText = ('QualificationLineWithNoSpaces'.repeat(6) + '\n') + 'More details. '.repeat(35)
  for (const [index, text] of longText.split('\n').entries()) {
    await page.getByRole('button', { name: 'Add qualification' }).click()
    await page.getByLabel(`Qualification ${index + 1}`, { exact: true }).fill(text)
  }
  await ready(page)
  await reviewTrainer(page)
  await expect(trainerSummary(page, 'General Information')).toContainText(longText.trim())
  await noOverflow(page)
  await waitForDialogLayout(page.locator('.onboarding-review-edit').first())
  for (const button of await page.locator('.onboarding-review-edit').all()) {
    const box = await button.boundingBox()
    expect(box.height).toBe(32)
    expect(box.width).toBeLessThan(60)
  }
  return longText
}

export async function stayOnTrainerReview(page, longText) {
  await page.getByRole('button', { name: 'Close dialog', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Leave without saving?', exact: true })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Stay', exact: true }).click()
  await expect(heading(page, 'Review & Confirm')).toBeVisible()
  await expect(trainerSummary(page, 'General Information')).toContainText(longText.trim())
}
