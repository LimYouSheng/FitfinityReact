import { expect } from '@playwright/test'
import { expandSidebarSection } from './sidebar.js'

export async function checkOwnerProfileHistory(page, ownerName) {
  await expect(page.getByRole('heading', { name: 'Clients', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Open profile menu' }).click()
  await page.getByRole('menuitem', { name: 'My Profile', exact: true }).click()
  await expect(page).toHaveURL(/#\/owner-profile$/)
  await expect(page.getByRole('heading', { name: ownerName, exact: true })).toBeVisible()
  await expect(page.getByLabel('Account status')).toHaveText('Active')
  const account = page.locator('.panel').filter({ has: page.getByRole('heading', { name: 'General Information' }) })
  await expect(account.locator('.info-row').filter({ has: page.getByText('Role', { exact: true }) }).locator('strong')).toHaveText('Owner')
  await expect(account.getByRole('button', { name: 'Edit', exact: true })).toBeEnabled()
  await account.getByRole('button', { name: 'Edit', exact: true }).click()
  await expect(account.getByLabel('Owner name', { exact: true })).toHaveValue(ownerName)
  await page.evaluate(() => {
    window.profileTraversal = []
    window.addEventListener('popstate', () => window.profileTraversal.push(location.hash))
  })
  await account.getByRole('button', { name: 'Cancel', exact: true }).click()
  await page.goBack()
  await expect(page.getByRole('heading', { name: 'Clients', exact: true })).toBeVisible()
  expect(await page.evaluate(() => window.profileTraversal)).toEqual(['#/clients'])
  await page.goForward()
  await expect(page.getByRole('heading', { name: 'General Information' })).toBeVisible()
  await expect(page.getByText('Next migration slice')).toHaveCount(0)
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)
  expect(overflow).toBe(false)
}

export async function checkContentAndUnknownPage(page) {
  await expect(page.getByRole('heading', { name: 'Content Management', exact: true })).toBeVisible()
  await expandSidebarSection(page, 'Content Management')
  await expect(page.locator('.sidebar').getByRole('button', { name: 'Content Management', exact: true })).toBeEnabled()
  await expect(page.getByRole('button', { name: 'Add Content', exact: true })).toBeVisible()
  await page.evaluate(() => { location.hash = '#/unknown-page' })
  await expect(page.getByRole('heading', { name: 'Page unavailable', exact: true })).toBeVisible()
}

export async function checkTrainerProfileScope(page, userName, trainerName, unavailableMessage) {
  await expect(page.getByRole('heading', { name: 'Welcome back, ' + userName, exact: true })).toBeVisible()
  await page.evaluate(() => { location.hash = '#/owner-profile' })
  await expect(page).toHaveURL(/#\/owner-profile$/)
  await expect(page.getByRole('heading', { name: 'Page unavailable', exact: true })).toBeVisible()
  await expect(page.getByText(unavailableMessage, { exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'General Information' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Open profile menu' }).click()
  await page.getByRole('menuitem', { name: 'My Profile', exact: true }).click()
  await expect(page).toHaveURL(/#\/my-profile$/)
  await expect(page.getByRole('heading', { name: trainerName, exact: true })).toBeVisible()
}
