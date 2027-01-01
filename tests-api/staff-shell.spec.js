import { account, apiRequest, expect, read, signIn, signOut, test } from './fixtures.js'
import { nav } from './navigation-journeys.js'
import { mockPhysicalOrientation } from '../tests/physical-orientation.js'
import {
  checkCollapsedGroups, checkDrawerBoundary, checkKeyboard, checkLogoClick, checkOwnerGroups,
  checkScrollLock, checkTrainerGroups,
} from '../tests/sidebar-interactions.js'
import {
  checkContentAndUnknownPage, checkOwnerProfileHistory, checkTrainerProfileScope,
} from '../tests/staff-navigation.js'

// Split the existing navigation accounts so each stays below the real sign-in
// limit even if every scenario lands on the same worker.
async function openShell(page, role, scope) {
  const email = role === 'owner' ? account(scope) : test.info().project.name + '-' + scope + '@example.test'
  await signIn(page, role, email)
  const { user } = await read(page, '/me')
  expect(user).toMatchObject({ role, email })
  const shell = page.locator('.portal-shell')
  await expect(shell).toHaveAttribute('data-user-id', user.id)
  await expect(shell).toHaveAttribute('aria-busy', 'false')
  await expect(page.locator('.role-switcher')).toHaveCount(0)
  return user
}

async function startLayout(page, width) {
  await mockPhysicalOrientation(page)
  if (width) await page.setViewportSize({ width, height: 1024 })
  await openShell(page, 'owner', 'navcreate')
}

test.describe.configure({ mode: 'parallel' })

test('drawer locks a client profile, restores scroll and releases on resize', async ({ page, browserName }, info) => {
  await mockPhysicalOrientation(page)
  await page.setViewportSize({ width: 390, height: 480 })
  await openShell(page, 'owner', 'navhistory')
  const { clients } = await read(page, '/api/directory')
  const client = clients.find(row => row.name === info.project.name + ' navwork')
  expect(client).toBeDefined()
  // Open the deep link as a new document so no previous section starts expanded.
  await page.goto('about:blank')
  await page.goto('/#/clients/' + client.id)
  await expect(page.locator('.portal-shell')).toHaveAttribute('aria-busy', 'false')
  await expect(page.getByRole('heading', { name: client.name, exact: true })).toBeVisible()
  await checkScrollLock(page, browserName)
})

test('sidebar categories start closed and expand one at a time', async ({ page }) => {
  await startLayout(page)
  await checkCollapsedGroups(page)
})

test('sidebar links remain usable across the drawer breakpoint', async ({ page }) => {
  await startLayout(page, 781)
  await checkDrawerBoundary(page)
})

test('sidebar tracks Messages and resets its groups on Trainer sign-in', async ({ page }) => {
  await startLayout(page, 1024)
  await checkOwnerGroups(page)
  await signOut(page)
  await openShell(page, 'trainer', 'navhistory')
  await checkTrainerGroups(page)
})

test.describe('sidebar keyboard', () => {
  test.use({ isMobile: false, hasTouch: false })
  test('keyboard expands categories and skips collapsed links in both directions', async ({ page, browserName }) => {
    await startLayout(page, 1024)
    await checkKeyboard(page, browserName)
  })
})

test.describe('sidebar image delivery', () => {
  test.use({ serviceWorkers: 'block' })
  test('a delayed logo cannot shift the sidebar during a click', async ({ page }) => {
    await openShell(page, 'owner', 'navhistory')
    // Reopen the authenticated shell with the image held. The initial sign-in
    // can finish loading before we intercept the request for this document.
    await checkLogoClick(page, () => page.reload({ waitUntil: 'domcontentloaded' }))
  })
})

test('Owner profile uses stored details and returns to Clients exactly once', async ({ page }) => {
  const user = await openShell(page, 'owner', 'navhistory')
  const original = await read(page, '/api/owner-profile')
  expect(original).toMatchObject({ id: user.id, name: 'navhistory owner' })
  await nav(page, 'Clients')
  await checkOwnerProfileHistory(page, original.name)
  expect(await read(page, '/api/owner-profile')).toEqual(original)
})

test('content and unknown routes preserve Owner profile restrictions after a Trainer signs in', async ({ page }, info) => {
  await openShell(page, 'owner', 'navhistory')
  await nav(page, 'Content Management')
  await checkContentAndUnknownPage(page)
  await signOut(page)
  const trainer = await openShell(page, 'trainer', 'navhistory')
  const name = info.project.name + ' navhistory'
  expect(trainer.name).toBe(name)
  const ownerProfile = await apiRequest(page, 'GET', '/api/owner-profile')
  expect(ownerProfile.status()).toBe(403)
  await checkTrainerProfileScope(page, name, name + ' Trainer', 'This workflow is not available yet.')
})
