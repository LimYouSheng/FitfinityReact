import { account, expect, preparedDashboard, read, signIn, test } from './fixtures.js'
import {
  at, checkContentDraft, checkCreationCancel, checkPasswordBack, checkRouteHistory, creationRoutes, nav,
} from '../tests/navigation-journeys.js'

// Keep the expected destinations independent of the application's menu constants.
// A missing item must fail its journey instead of disappearing from discovery.
const people = { sessions: 'Sessions', clients: 'Clients' }
const management = { packages: 'Packages', exercises: 'Exercise Library', content: 'Content Management' }
const staff = { ...people, trainers: 'Trainers', ...management }
const personal = { remuneration: 'Remuneration', messages: 'Messages' }
const profiles = { owner: 'owner-profile', admin: 'account', trainer: 'my-profile' }
const destinations = {
  owner: { ...staff, ...personal, 'owner-profile': 'Profile', admins: 'Admin' },
  admin: { ...staff, ...personal, account: 'Profile' },
  trainer: { ...people, ...personal, 'my-profile': 'Profile' },
}

// Use separate seeded identities for the navigation, management and creation
// groups so each scenario can sign in normally within the API's rate limits.
async function start(page, role, scope = 'navwork') {
  const email = role === 'trainer' ? `${test.info().project.name}-navwork@example.test` : account(scope, role)
  await signIn(page, role, email, '/#/dashboard')
  await preparedDashboard(page, role)
  const { user } = await read(page, '/me')
  expect(user.role).toBe(role)
  await expect(page.locator('.portal-shell')).toHaveAttribute('data-user-id', user.id)
  await expect(page.locator('.role-switcher, .sidebar-footer')).toHaveCount(0)
  const labels = Object.values(destinations[role])
  const limited = role === 'admin' && scope === 'navmanage'
  const expected = ['Dashboard', ...labels.filter(label => !limited || label !== 'Remuneration')]
  const links = page.locator('.sidebar nav .nav-link')
  await expect(links).toHaveCount(expected.length)
  expect(await links.evaluateAll(nodes => nodes.map(node => node.getAttribute('aria-label')).sort())).toEqual(expected.sort())
}

test.describe.configure({ mode: 'parallel' })
for (const [role, links] of Object.entries(destinations)) {
  for (const [key, label] of Object.entries(links)) {
    test(`${role} ${key} supports chevron, swipe and native Forward`, async ({ page }) => {
      await start(page, role, Object.hasOwn(management, key) || key === 'admins' ? 'navmanage' : 'navwork')
      await checkRouteHistory(page, { key, label })
    })
  }
  test(`${role} swipes from Change Password back to the right profile`, async ({ page }) => {
    await start(page, role)
    await checkPasswordBack(page, profiles[role])
  })
}

test('Admin without pay access can still reach Profile and Messages', async ({ page }) => {
  await start(page, 'admin', 'navmanage')
  await nav(page, 'Profile')
  await at(page, 'account')
  await expect(page.getByRole('region', { name: 'Admin login email' })).toBeVisible()
  await nav(page, 'Messages')
  await at(page, 'messages')
  await expect(page.getByRole('heading', { name: 'Messages', exact: true })).toBeVisible()
})

test('unsaved content swipe preserves the draft on Stay and exits once on Leave', async ({ page }) => {
  await start(page, 'owner', 'navcreate')
  await checkContentDraft(page)
})

for (const [route, label, add] of creationRoutes) {
  test(`${route} creation Cancel restores its list without a history loop`, async ({ page }) => {
    await start(page, 'owner', 'navcreate')
    await checkCreationCancel(page, route, label, add)
  })
}
