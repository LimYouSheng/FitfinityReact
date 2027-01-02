import { expect } from '@playwright/test'
import { removeAvailability } from './availability-controls.js'
import { continueTo, noHorizontalOverflow, stepHeading } from './client-onboarding.js'
import { fillClientRequiredFields } from './required-fields.js'

export const backTo = async (page, name) => {
  await page.getByRole('button', { name: `Back to ${name}`, exact: true }).click()
}

async function setTerms(page, plan) {
  if (plan.packageId) await page.getByLabel('PT Package', { exact: true }).selectOption(plan.packageId)
  await page.getByLabel('Available from', { exact: true }).fill(plan.start)
}

export async function beginClient(page, plan, name, frequency = '1', remarks = '') {
  await page.goto('/#/clients/new')
  await page.getByLabel('Client name', { exact: true }).fill(name)
  await fillClientRequiredFields(page, 'Client', plan.email)
  await page.getByLabel('Remarks', { exact: true }).fill(remarks)
  await continueTo(page, 'Package Details')
  await setTerms(page, plan)
  await page.getByLabel('Weekly frequency', { exact: true }).selectOption(frequency)
}

export async function addPreference(page, days = ['Monday'], { from = '18:00', to = '19:00' } = {}) {
  for (const day of days) await page.getByRole('button', { name: day, exact: true }).click()
  await page.getByLabel('Availability from', { exact: true }).fill(from)
  await page.getByLabel('Availability to', { exact: true }).fill(to)
  await page.getByRole('button', { name: 'Add Time', exact: true }).click()
}

export async function expectMatched(page) {
  const matches = page.getByLabel('Matched trainer', { exact: true })
  await expect(matches).toBeVisible()
  await expect(matches).toBeEnabled()
  await expect(matches).not.toHaveValue('')
}

export async function finishMatching(page, days = ['Monday'], plan) {
  await continueTo(page, 'Client Availability')
  await addPreference(page, days, plan)
  await continueTo(page, 'Trainer Matching')
  await expect(page.getByRole('button', { name: 'Find Matching Trainers', exact: true })).toHaveCount(0)
  await expect(page.getByLabel('Matched trainer', { exact: true })).toBeVisible()
}

export async function reviewClient(page) {
  if (!(await stepHeading(page, 'Review & Confirm').isVisible())) await continueTo(page, 'Review & Confirm')
  await expect(stepHeading(page, 'Review & Confirm')).toBeVisible()
}

export const clientSummary = (page, title) => page.getByRole('region', { name: title, exact: true })

export async function checkReset(page, plan) {
  await beginClient(page, plan, 'Reset Test Client', '2', 'Keep this shared remark')
  await expect(page.getByLabel('Trainer preference', { exact: true })).toHaveCount(0)
  await finishMatching(page, ['Monday', 'Wednesday'], plan)
  await expectMatched(page)
  await backTo(page, 'Client Availability')
  await removeAvailability(page)
  await expect(page.getByText('No availability blocks added yet.', { exact: true })).toBeVisible()
  await expect(page.getByLabel('Availability from', { exact: true })).toHaveValue(plan.from)
  await expect(page.getByLabel('Availability to', { exact: true })).toHaveValue(plan.to)
  await backTo(page, 'Package Details')
  await expect(page.getByLabel('Available from', { exact: true })).toHaveValue(plan.start.split('-').reverse().join('/'))
  await expect(page.getByLabel('Weekly frequency', { exact: true })).toHaveValue('2')
  await expect(page.getByLabel('Trainer preference', { exact: true })).toHaveCount(0)
  await expect(page.getByLabel('Remarks', { exact: true })).toHaveCount(0)
  await backTo(page, 'General Information')
  await expect(page.getByLabel('Remarks', { exact: true })).toHaveValue('Keep this shared remark')
  await expect(page.getByLabel('Client name', { exact: true })).toHaveValue('Reset Test Client')
  await continueTo(page, 'Package Details')
  await continueTo(page, 'Client Availability')
  await addPreference(page, ['Monday', 'Wednesday'], plan)
  await continueTo(page, 'Trainer Matching')
  await expect(page.getByRole('button', { name: 'Find Matching Trainers', exact: true })).toHaveCount(0)
  await expectMatched(page)
  await noHorizontalOverflow(page)
}

export async function checkCadence(page, plan) {
  await beginClient(page, plan, 'Changed Match Client')
  await finishMatching(page, ['Monday'], plan)
  await expectMatched(page)
  await backTo(page, 'Client Availability')
  await backTo(page, 'Package Details')
  await page.getByLabel('PT Package', { exact: true }).selectOption(plan.expandedPackageId)
  await page.getByLabel('Weekly frequency', { exact: true }).selectOption('2')
  await expect(page.getByLabel('Trainer preference', { exact: true })).toHaveCount(0)
  await continueTo(page, 'Client Availability')
  await continueTo(page, 'Trainer Matching')
  await expect(stepHeading(page, 'Client Availability')).toBeVisible()
  await expect(page.getByRole('alert')).toContainText('two possible days')
  await addPreference(page, ['Wednesday'], plan)
  await continueTo(page, 'Trainer Matching')
  await expect(page.getByRole('button', { name: 'Find Matching Trainers', exact: true })).toHaveCount(0)
  await expectMatched(page)
  const matches = page.getByLabel('Matched trainer', { exact: true })
  await expect(matches.locator('option', { hasText: plan.mondayOnly })).toHaveCount(0)
  await expect(matches.locator('option', { hasText: plan.bothDays })).toHaveCount(1)
  await expect(page.locator('.matching-day')).toHaveCount(2)
}

export async function checkNoMatches(page, plan, snapshot) {
  await beginClient(page, plan, 'No Match Client')
  await continueTo(page, 'Client Availability')
  await addPreference(page, ['Sunday'], plan)
  await continueTo(page, 'Trainer Matching')
  await expect(page.getByLabel('Matched trainer', { exact: true })).toBeVisible()
  await expect(page.getByLabel('Matched trainer', { exact: true })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Find Matching Trainers', exact: true })).toHaveCount(0)
  await expect(page.getByRole('status')).toContainText('No active trainer is free for every session')
  const before = await snapshot()
  await expect(page.getByRole('button', { name: 'Continue to Review & Confirm', exact: true })).toBeDisabled()
  await expect(stepHeading(page, 'Trainer Matching')).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(1)
  await expect(page.getByRole('dialog', { name: /Add Client/ })).toBeVisible()
  expect(await snapshot()).toEqual(before)
  await backTo(page, 'Client Availability')
  await removeAvailability(page)
  await addPreference(page, ['Monday'], plan)
  await continueTo(page, 'Trainer Matching')
  await expect(page.getByLabel('Matched trainer', { exact: true })).toBeEnabled()
  await expect(page.getByLabel('Matched trainer', { exact: true })).not.toHaveValue('')
}

export async function checkClientReview(page, plan) {
  await page.getByLabel('Client name', { exact: true }).fill('Summary Client')
  await fillClientRequiredFields(page)
  await page.getByLabel('Client phone number', { exact: true }).fill('9123 4567')
  await page.getByLabel('Client email', { exact: true }).fill('summary@example.com')
  await page.getByLabel('Client birthday', { exact: true }).fill('1994-04-12')
  await page.getByLabel('Client gender', { exact: true }).selectOption('Female')
  await page.getByLabel('Client emergency contact name', { exact: true }).fill('Emergency Person')
  await page.getByLabel('Client emergency contact relationship', { exact: true }).selectOption('Sibling')
  await page.getByLabel('Client emergency contact country code', { exact: true }).selectOption('+60')
  await page.getByLabel('Client emergency contact phone number', { exact: true }).fill('123456789')
  await page.getByLabel('Remarks', { exact: true }).fill('Shared review remark')
  await continueTo(page, 'Package Details')
  await setTerms(page, plan)
  await finishMatching(page, ['Monday'], plan)
  await expectMatched(page)
  const trainerName = await page.getByLabel('Matched trainer', { exact: true }).locator('option:checked').innerText()
  await expect(page.getByRole('button', { name: 'Create Client', exact: true })).toHaveCount(0)
  await reviewClient(page)
  await expect(page.getByLabel('Creation progress', { exact: true })).toHaveText('Step 5 of 5')
  await expect(page.getByLabel('Form summary', { exact: true }).locator('input,select,textarea')).toHaveCount(0)
  for (const text of ['Summary Client', '+65 9123 4567', 'summary@example.com', '12/04/1994', 'Female', 'Emergency Person', 'Sibling', '+60 123456789']) {
    await expect(clientSummary(page, 'General Information')).toContainText(text)
  }
  await expect(clientSummary(page, 'Health & Assessments')).toHaveCount(0)
  await expect(clientSummary(page, 'General Information')).toContainText('Shared review remark')
  await expect(clientSummary(page, 'Client Availability')).toContainText(`Monday · ${plan.from}–${plan.to}`)
  await expect(clientSummary(page, 'Trainer Matching')).toContainText(trainerName)
  for (const title of ['General Information', 'Package Details', 'Client Availability', 'Trainer Matching']) {
    await expect(page.getByRole('button', { name: `Edit ${title}`, exact: true })).toBeVisible()
  }
  await noHorizontalOverflow(page)
}
