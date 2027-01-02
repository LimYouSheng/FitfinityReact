import { expect } from '@playwright/test'
import { confirmCreation } from './creation-feedback.js'
import {
  block, heading, next, ready, returnToTrainerReview, reviewTrainer, trainerSummary,
} from './trainer-onboarding.js'

export async function confirmTrainer(page, name, trace = true) {
  await reviewTrainer(page)
  await page.getByRole('button', { name: 'Create Trainer', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: `Create ${name}?`, exact: true })
  await expect(dialog).toBeVisible()
  if (trace) return confirmCreation(page)
  await dialog.getByRole('button', { name: 'Confirm', exact: true }).click()
}

export async function setTrainerRatesAndPermissions(page) {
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
}

export async function fillTrainerQualification(page) {
  await page.getByLabel('Trainer phone number', { exact: true }).fill('9123 4567')
  await page.getByRole('button', { name: 'Add qualification' }).click()
  await page.getByLabel('Qualification 1', { exact: true }).fill('ACE qualification')
  await ready(page)
}

export async function editTrainerReview(page) {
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
}

export async function checkDuplicateTrainerEmail(page) {
  await expect(page.locator('.notification-error').getByRole('alert')).toContainText('already belongs')
  await expect(page.locator('.onboarding-error[role="alert"]')).toHaveCount(0)
}

export async function correctTrainerEmail(page, email) {
  await page.getByRole('button', { name: 'Edit General Information', exact: true }).click()
  await expect(page.getByLabel('Trainer name', { exact: true })).toHaveValue('M3 Duplicate Trainer')
  await page.getByLabel('Trainer email', { exact: true }).fill(email)
  await page.getByRole('button', { name: 'Return to Review & Confirm', exact: true }).click()
}
