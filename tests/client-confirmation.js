import { expect } from '@playwright/test'
import { addPreference, backTo, beginClient, clientSummary, expectMatched, finishMatching, reviewClient } from './client-matching.js'
import { continueTo, stepHeading } from './client-onboarding.js'
import { confirmCreation } from './creation-feedback.js'

export async function createClient(page, name) {
  await reviewClient(page)
  await page.getByRole('button', { name: 'Create Client', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: `Create ${name}?`, exact: true })
  await expect(dialog).toBeVisible()
  await confirmCreation(page)
  await page.locator('[data-created-row]').click()
  await expect(page.getByRole('heading', { name, level: 1, exact: true })).toBeVisible()
}

export async function reviewWeeklyTime(page, plan, name, trainerName) {
  await beginClient(page, plan, name)
  await continueTo(page, 'Client Availability')
  await page.getByRole('button', { name: 'Monday', exact: true }).click()
  await page.getByRole('button', { name: 'Tuesday', exact: true }).click()
  await page.getByLabel('Availability from').fill('18:00')
  await page.getByLabel('Availability to').fill('20:00')
  await page.getByRole('button', { name: 'Add Time' }).click()
  await continueTo(page, 'Trainer Matching')
  await page.getByLabel('Matched trainer', { exact: true }).selectOption({ label: trainerName })
  const starts = page.getByLabel('Start time', { exact: true })
  await expect(starts).toHaveValue('18:00')
  await page.getByRole('radio', { name: /Tuesday/ }).check()
  await page.getByRole('radio', { name: /Monday/ }).check()
  await starts.fill('19:01')
  await expect(starts).toHaveAttribute('aria-invalid', 'true')
  await starts.fill('18:15')
  await expect(page.getByLabel('End time', { exact: true })).toHaveValue('19:15')
  await reviewClient(page)
  await backTo(page, 'Trainer Matching')
  await expect(starts).toHaveValue('18:15')
}

export async function cancelClient(page, plan, snapshot) {
  await beginClient(page, plan, 'Confirmation Client')
  await finishMatching(page, ['Monday'], plan)
  await expectMatched(page)
  const trainerId = await page.getByLabel('Matched trainer', { exact: true }).inputValue()
  await reviewClient(page)
  const before = await snapshot()
  await page.getByRole('button', { name: 'Create Client', exact: true }).click()
  await page.getByRole('dialog', { name: 'Create Confirmation Client?', exact: true }).getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(stepHeading(page, 'Review & Confirm')).toBeVisible()
  expect(await snapshot()).toEqual(before)
  return trainerId
}

const returnToClientReview = page => page.getByRole('button', { name: 'Return to Review & Confirm', exact: true }).click()

export async function correctName(page, plan, snapshot) {
  await beginClient(page, plan, 'Before Quick Edit', '1', 'Keep account remark')
  await finishMatching(page, ['Monday'], plan)
  await expectMatched(page)
  const trainerId = await page.getByLabel('Matched trainer', { exact: true }).inputValue()
  await reviewClient(page)
  const before = await snapshot()
  await page.getByRole('button', { name: 'Edit General Information', exact: true }).click()
  await expect(page.getByLabel('Client name', { exact: true })).toHaveValue('Before Quick Edit')
  await page.getByLabel('Client name', { exact: true }).fill('')
  await returnToClientReview(page)
  await expect(stepHeading(page, 'General Information')).toBeVisible()
  await expect(page.getByLabel('Client name', { exact: true })).toHaveAttribute('aria-invalid', 'true')
  await page.getByLabel('Client name', { exact: true }).fill('After Quick Edit')
  await returnToClientReview(page)
  await expect(stepHeading(page, 'Review & Confirm')).toBeVisible()
  await expect(clientSummary(page, 'General Information')).toContainText('After Quick Edit')
  await expect(clientSummary(page, 'General Information')).toContainText('Keep account remark')
  expect(await snapshot()).toEqual(before)
  return trainerId
}

export async function correctSchedule(page, plan) {
  await beginClient(page, plan, 'Review Schedule Client')
  await finishMatching(page, ['Monday'], plan)
  await expectMatched(page)
  await reviewClient(page)
  await page.getByRole('button', { name: 'Edit Package Details', exact: true }).click()
  await page.getByLabel('PT Package', { exact: true }).selectOption(plan.expandedPackageId)
  await page.getByLabel('Weekly frequency', { exact: true }).selectOption('2')
  await returnToClientReview(page)
  await expect(stepHeading(page, 'Client Availability')).toBeVisible()
  await expect(page.getByRole('alert')).toContainText('two possible days')
  // Sunday satisfies the day count but no trainer can cover both days.
  await addPreference(page, ['Sunday'], plan)
  await returnToClientReview(page)
  await expect(stepHeading(page, 'Trainer Matching')).toBeVisible()
  await expect(page.getByText(/No active trainer is free for every session/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Return to Review & Confirm' })).toBeDisabled()
  await backTo(page, 'Client Availability')
  const blocks = page.getByLabel('Client availability blocks', { exact: true })
  await expect(blocks).toContainText('Monday')
  await blocks.getByRole('button', { name: `Remove Sunday ${plan.from}–${plan.to}`, exact: true }).click()
  await addPreference(page, ['Wednesday'], plan)
  await returnToClientReview(page)
  await expect(stepHeading(page, 'Trainer Matching')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Find Matching Trainers', exact: true })).toHaveCount(0)
  await expect(page.locator('.matching-day')).toHaveCount(2)
  await expect(page.getByLabel('Matched trainer', { exact: true })).toHaveAttribute('aria-invalid', 'false')
  await expect(page.getByText('Choose a matched trainer.', { exact: true })).toHaveCount(0)
  await returnToClientReview(page)
  await expect(stepHeading(page, 'Review & Confirm')).toBeVisible()
  await expect(clientSummary(page, 'Package Details')).toContainText('Twice per week')
  await expect(clientSummary(page, 'Trainer Matching')).toContainText('Wednesday')
  await expect(clientSummary(page, 'Client Availability')).not.toContainText('Sunday')
}
