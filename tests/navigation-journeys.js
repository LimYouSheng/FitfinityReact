import { expect } from '@playwright/test'
import { swipe } from './swipe-fixture.js'
import { expandSidebarSection } from './sidebar.js'

// Both suites exercise these same controls after their own sign-in and setup.
export const back = page => page.getByRole('button', { name: 'Back', exact: true })
export const at = (page, route) => expect.poll(() => page.evaluate(() => location.hash)).toBe(`#/${route}`)

export async function nav(page, label) {
  await expandSidebarSection(page, label, { keepOpen: true })
  await page.getByRole('navigation', { name: 'Portal navigation' }).getByRole('button', { name: label, exact: true }).click()
  await expect(page.locator('.sidebar')).not.toHaveClass(/mobile-open/)
}

export async function checkRouteHistory(page, item) {
  await expect(back(page)).toHaveCount(0)
  await nav(page, item.label)
  await at(page, item.key)
  await expect(back(page)).toBeVisible()
  const depth = await page.evaluate(() => history.state.fitfinityDepth)
  await nav(page, item.label)
  expect(await page.evaluate(() => history.state.fitfinityDepth)).toBe(depth)
  await back(page).click()
  await at(page, 'dashboard')
  await page.goForward()
  await at(page, item.key)
  await expect(page.locator('.sidebar .nav-link.active')).toHaveAttribute('aria-label', item.label)
  await swipe(page)
  await at(page, 'dashboard')
  await expect(back(page)).toHaveCount(0)
  await nav(page, 'Messages')
  await page.getByRole('button', { name: 'Home', exact: true }).click()
  await at(page, 'dashboard')
  await expect(back(page)).toBeVisible()
  await swipe(page)
  await at(page, 'messages')
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
}

export async function checkContentDraft(page) {
  await nav(page, 'Content Management')
  await page.getByRole('button', { name: 'Add Content', exact: true }).click()
  await page.getByLabel('Content title').fill('Keep my draft')
  await swipe(page)
  const dialog = page.getByRole('dialog', { name: 'Leave without saving?' })
  await dialog.getByRole('button', { name: 'Stay', exact: true }).click()
  await at(page, 'content/new')
  await expect(page.getByLabel('Content title')).toHaveValue('Keep my draft')
  await swipe(page)
  await dialog.getByRole('button', { name: 'Leave', exact: true }).click()
  await at(page, 'content')
  await back(page).click(); await at(page, 'dashboard')
}

export const creationRoutes = [
  ['content', 'Content Management', 'Add Content'], ['packages', 'Packages', 'Add Package'], ['exercises', 'Exercise Library', 'Add Exercise'],
]

export async function checkCreationCancel(page, route, label, add) {
  await nav(page, label)
  if (route === 'packages' || route === 'exercises') {
    const heading = await page.getByRole('heading', { name: label, exact: true }).boundingBox()
    const button = await page.getByRole('button', { name: add, exact: true }).boundingBox()
    expect(button.x).toBeGreaterThanOrEqual(heading.x + heading.width)
    expect(button.y + button.height).toBeLessThanOrEqual(heading.y)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
  }
  await page.getByRole('button', { name: add, exact: true }).click()
  await at(page, `${route}/new`)
  await page.getByRole('button', { name: route === 'exercises' ? 'Back' : 'Cancel', exact: true }).click()
  await at(page, route)
  await expect(page.getByRole('dialog', { name: 'Leave without saving?' })).toHaveCount(0)
  expect(await page.evaluate(() => history.state.fitfinityDepth)).toBe(1)
  await swipe(page); await at(page, 'dashboard')
}

export async function checkPasswordBack(page, profile) {
  await nav(page, 'Profile')
  await page.getByRole('button', { name: 'Open profile menu', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Change Password', exact: true }).click()
  await at(page, 'change-password')
  await swipe(page); await at(page, profile)
  await back(page).click(); await at(page, 'dashboard')
}
