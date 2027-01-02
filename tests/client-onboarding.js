import { expect } from '@playwright/test'
import { checkCreationDraft } from './dialog-dismissal.js'
import { expectRequiredFieldHighlights, fillClientRequiredFields } from './required-fields.js'
import { next } from './onboarding-step.js'

export const stepHeading = (page, name) => page.getByRole('heading', { level: 2, name, exact: true })
export const continueTo = async (page, name) => {
  if (name === 'Package Details' && await stepHeading(page, 'General Information').isVisible()) {
    await page.getByRole('checkbox', { name: 'Add package now' }).check()
  }
  await next(page, name)
}

export async function noHorizontalOverflow(page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
}

export async function checkClientFields(page, availableFrom) {
  await expect(stepHeading(page, 'General Information')).toBeVisible()
  await expect(page.locator('.client-onboarding .panel')).toHaveCount(1)
  await expect(page.getByLabel('Available from', { exact: true })).toHaveCount(0)
  await expect(page.getByLabel('Matched trainer', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Create Client', exact: true })).toBeVisible()
  await expect(page.getByRole('checkbox', { name: 'Add package now' })).not.toBeChecked()
  await expect(page.getByLabel('Creation progress', { exact: true })).toHaveText('Step 1 of 1')
  await expect(page.getByLabel('Client name', { exact: true })).toHaveAttribute('aria-required', 'true')
  await expect(page.getByLabel('Client birthday', { exact: true })).toHaveAttribute('aria-required', 'true')
  await expectRequiredFieldHighlights(page, 10)
  await expect(page.getByLabel('Client health or limitation notes', { exact: true })).toHaveCount(0)
  for (const label of ['Remarks']) {
    await expect(page.getByLabel(label, { exact: true })).not.toHaveAttribute('required')
    await expect(page.getByLabel(label, { exact: true })).toHaveCSS('border-top-color', 'rgb(59, 66, 81)')
  }

  await continueTo(page, 'Package Details')
  await expect(stepHeading(page, 'General Information')).toBeVisible()
  await expect(page.getByLabel('Creation progress', { exact: true })).toHaveText('Step 1 of 5')
  await expect(page.getByLabel('Client name', { exact: true })).toHaveAttribute('aria-invalid', 'true')
  await expectRequiredFieldHighlights(page, 10)
  await page.getByLabel('Client name', { exact: true }).fill('Sequential Client')
  await expect(page.getByLabel('Client name', { exact: true })).toHaveCSS('border-top-color', 'rgb(59, 66, 81)')
  await page.getByLabel('Client name', { exact: true }).fill(' ')
  await expect(page.getByLabel('Client name', { exact: true })).toHaveCSS('border-top-color', 'rgb(59, 66, 81)')
  await page.getByLabel('Client name', { exact: true }).fill('Sequential Client')
  await fillClientRequiredFields(page)
  await expectRequiredFieldHighlights(page, 10)
  await continueTo(page, 'Package Details')
  await expect(page.getByLabel('Client name', { exact: true })).toHaveCount(0)
  await expect(page.getByLabel('Available from', { exact: true })).toHaveAttribute('aria-required', 'true')
  await continueTo(page, 'Client Availability')
  await expect(stepHeading(page, 'Package Details')).toBeVisible()
  await expect(page.getByLabel('Available from', { exact: true })).toHaveAttribute('aria-invalid', 'true')
  await page.getByLabel('Available from', { exact: true }).fill(availableFrom)
  await continueTo(page, 'Client Availability')
  await expect(stepHeading(page, 'Package Details')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Find Matching Trainers', exact: true })).toHaveCount(0)
  await continueTo(page, 'Trainer Matching')
  await expect(stepHeading(page, 'Client Availability')).toBeVisible()
  await expect(page.getByRole('alert')).toContainText('Add at least one availability block.')
  await noHorizontalOverflow(page)
}

export async function checkClientLeave(page, hasTouch) {
  await page.getByLabel('Client name', { exact: true }).fill('Keep My Draft')
  await checkCreationDraft(page, hasTouch, page.getByLabel('Client name', { exact: true }), 'Keep My Draft')
  await fillClientRequiredFields(page)
  await page.getByRole('button', { name: 'Close dialog', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Leave without saving?', exact: true })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Stay', exact: true }).click()
  await expect(page.getByLabel('Client name', { exact: true })).toHaveValue('Keep My Draft')
  await page.getByRole('button', { name: 'Close dialog', exact: true }).click()
  await dialog.getByRole('button', { name: 'Leave', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Clients', level: 1, exact: true })).toBeVisible()
}

export async function checkClientShortcut(page, name) {
  const action = page.getByRole('button', { name: 'Add Client', exact: true })
  await expect(action).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Calendar', exact: true })).toBeVisible()
  expect((await action.boundingBox()).height).toBe(36)
  await noHorizontalOverflow(page)
  await action.click()
  await expect(page).toHaveURL(/#\/clients\/new$/)
  await expect(page.getByRole('heading', { name: 'Add Client', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Close dialog', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Welcome back, ' + name, exact: true })).toBeVisible()
}

export async function checkRestrictedTrainer(page, name) {
  await expect(page.getByRole('heading', { name: 'Welcome back, ' + name, exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add Client', exact: true })).toHaveCount(0)
  await page.evaluate(() => { location.hash = '#/trainers/new' })
  await expect(page).toHaveURL(/#\/trainers\/new$/)
  await expect(page.getByRole('heading', { name: 'Add Trainer', exact: true })).toHaveCount(0)
  await expect(page.getByRole('form', { name: 'Trainer creation', exact: true })).toHaveCount(0)
}
