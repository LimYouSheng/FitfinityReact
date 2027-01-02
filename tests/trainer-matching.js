import { expect } from '@playwright/test'
import { block, next } from './trainer-onboarding.js'

export async function offerSunday(page) {
  await next(page, 'Training & Rates')
  await next(page, 'Trainer Availability')
  await block(page, 'Sunday', '14:00', '15:00')
  await next(page, 'Permissions')
}

export async function matchSunday(page, trainerId) {
  await next(page, 'Client Availability')
  await block(page, 'Sunday', '14:00', '15:00')
  await next(page, 'Trainer Matching')
  await expect(page.getByRole('button', { name: 'Find Matching Trainers', exact: true })).toHaveCount(0)
  await expect(page.getByLabel('Matched trainer', { exact: true })).toHaveValue(trainerId)
}

export async function checkPersonalEdits(page) {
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
}
