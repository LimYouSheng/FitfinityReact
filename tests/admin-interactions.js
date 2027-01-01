import { expect } from '@playwright/test'
import { checkCreationDraft } from './dialog-dismissal.js'
import { expandSidebarSection } from './sidebar.js'

export async function openSidebarItem(page, label) {
  await expandSidebarSection(page, label, { keepOpen: true })
  await page.getByRole('navigation', { name: 'Portal navigation' }).getByRole('button', { name: label, exact: true }).click()
}

export async function openAdminProfileMenu(page) {
  await expect(page.getByRole('navigation', { name: 'Portal navigation', includeHidden: true })
    .getByRole('button', { name: 'Admin', exact: true, includeHidden: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Open profile menu' }).click()
  await expect(page.getByRole('menuitem', { name: 'Create Admin' })).toHaveCount(0)
}

export async function openCreate(page) {
  await openSidebarItem(page, 'Admin')
  await expect(page.getByRole('heading', { name: 'Admin', exact: true })).toBeVisible()
  await page.locator('.record-create').getByRole('button', { name: 'Create Admin', exact: true }).click()
  await expect(page.getByRole('dialog', { name: /^Add Admin(?: · |$)/ })).toBeVisible()
}

export async function createAdmin(page) {
  const dialog = page.getByRole('dialog', { name: /^Add Admin · / })
  await dialog.getByRole('button', { name: 'Continue', exact: true }).click()
  await expect(dialog.getByRole('heading', { name: 'Review & Confirm' })).toBeVisible()
  await dialog.getByRole('button', { name: 'Create Admin', exact: true }).click()
  const confirm = page.getByRole('dialog', { name: /^Create .+\?$/ })
  await confirm.getByRole('button', { name: 'Confirm', exact: true }).click()
}

export async function fillAdminDetails(page, email, name) {
  await page.getByLabel('Staff name', { exact: true }).fill(name)
  await page.getByLabel('Staff email', { exact: true }).fill(email)
  await page.getByLabel('Staff phone number', { exact: true }).fill('91234567')
  await page.getByLabel('Staff birthday', { exact: true }).fill('1990-01-02')
  await page.getByLabel('Staff gender', { exact: true }).selectOption('Female')
}

export async function checkAdminFields(page) {
  await expect(page.getByLabel('Staff phone country code')).toHaveValue('+65')
  await expect(page.getByLabel('Trainer type', { exact: true })).toHaveCount(0)
  await expect(page.getByLabel('Peak session rate', { exact: true })).toHaveCount(0)
}

export async function checkUnavailable(page, path) {
  await page.goto(new URL('/#/' + path, page.url()).href)
  await expect(page).toHaveURL(url => url.hash === '#/' + path)
  await expect(page.getByRole('heading', { name: 'Page unavailable', exact: true })).toBeVisible()
  await expect(page.getByText('This workflow is not available yet.', { exact: true })).toBeVisible()
}

export async function checkRestrictedTrainerCreation(page, trainerEmail) {
  await page.goto(new URL('/#/trainers/new', page.url()).href)
  await expect(page.getByRole('heading', { name: 'Add Trainer' })).toBeVisible()
  await page.getByLabel('Trainer name', { exact: true }).fill('Admin Created Coach')
  await page.getByLabel('Trainer email', { exact: true }).fill(trainerEmail)
  await page.getByLabel('Trainer phone number', { exact: true }).fill('91234567')
  await page.getByLabel('Trainer birthday', { exact: true }).fill('1990-01-02')
  await page.getByLabel('Trainer gender', { exact: true }).selectOption('Female')
  await page.getByLabel('Trainer type', { exact: true }).fill('Personal')
  await expect(page.getByLabel('Creation progress')).toHaveText('Step 1 of 4')
  await expect(page.getByLabel('Peak session rate', { exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Continue to Trainer Availability' }).click()
  await page.getByRole('button', { name: 'Sunday', exact: true }).click()
  await page.getByRole('button', { name: 'Add Time', exact: true }).click()
  await page.getByRole('button', { name: 'Continue to Permissions' }).click()
  await page.getByRole('button', { name: 'Continue to Review & Confirm' }).click()
  await expect(page.getByRole('heading', { name: 'Review & Confirm', exact: true })).toBeVisible()
  await expect(page.getByText('Training & Rates', { exact: true })).toHaveCount(0)
  await expect(page.getByLabel('Peak session rate', { exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Create Trainer', exact: true }).click()
  await page.getByRole('dialog', { name: 'Create Admin Created Coach?' }).getByRole('button', { name: 'Confirm', exact: true }).click()
  await page.locator('[data-created-row]').getByRole('button', { name: 'View Admin Created Coach' }).click()
  await expect(page.getByRole('heading', { name: 'Admin Created Coach', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Training & Rates' })).toHaveCount(0)
}

export async function checkAdminDismissal(page, hasTouch) {
  await openCreate(page)
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await expect(page.getByLabel('Staff name', { exact: true })).toHaveAttribute('aria-invalid', 'true')
  await page.getByLabel('Staff name', { exact: true }).fill('Unsaved staff')
  await checkCreationDraft(page, hasTouch, page.getByLabel('Staff name', { exact: true }), 'Unsaved staff')
  await page.goBack()
  await expect(page).toHaveURL(/#\/admins\/new$/)
  const guard = page.getByRole('dialog', { name: 'Leave without saving?' })
  await expect(guard).toHaveCount(0)
  await expect(page.getByLabel('Staff name', { exact: true })).toHaveValue('Unsaved staff')
  const dialog = page.getByRole('dialog', { name: /^Add Admin(?: · |$)/ })
  await dialog.getByRole('button', { name: 'Close dialog', exact: true }).click()
  await guard.getByRole('button', { name: 'Stay', exact: true }).click()
  await expect(page.getByLabel('Staff name', { exact: true })).toHaveValue('Unsaved staff')
  await dialog.getByRole('button', { name: 'Close dialog', exact: true }).click()
  await guard.getByRole('button', { name: 'Leave', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Admin', exact: true })).toBeVisible()
}

export async function checkAdminHistory(page, email, trainerName) {
  await openAdminProfileMenu(page)
  await page.getByRole('menuitem', { name: 'My Profile', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Operations Staff', exact: true })).toBeVisible()
  await expect(page.getByText(email, { exact: true })).toBeVisible()
  await expect(page.getByText(/Changes and other workflows will be available/)).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Remuneration', exact: true })).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Operations Staff', exact: true })).toBeVisible()
  await expect(page.locator('.profile-info-grid .info-row strong').filter({ hasText: /^Admin$/ })).toBeVisible()
  await page.goBack()
  await expect(page.getByRole('heading', { name: trainerName, exact: true })).toBeVisible()
}

export async function withoutRandomUUID(page) {
  await page.addInitScript(() => {
    Object.defineProperty(globalThis.crypto, 'randomUUID', { configurable: true, value: undefined })
  })
}

export async function checkCreatedPosition(page, email, duplicateEmail) {
  await expect(page.locator('[data-created-row]')).toContainText(email)
  await expect(page.getByRole('navigation', { name: 'List pages' })).toContainText('Page 2 of')
  const rows = page.locator('[aria-label="Admin list"] .compact-list-row')
  await expect(rows.nth(5)).toHaveAttribute('data-created-row', 'true')
  await expect(rows.nth(6)).toContainText(duplicateEmail)
  await expect(page.getByRole('dialog')).toHaveCount(0)
}
