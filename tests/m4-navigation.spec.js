import { expandFilters } from './expand-filters.js'
import { swipe } from './swipe-fixture.js'
import {
  at, back, nav, checkRouteHistory, checkContentDraft, creationRoutes, checkCreationCancel, checkPasswordBack,
} from './navigation-journeys.js'
import { test, expect, selectDemoIdentity } from './fixtures.js'
import { seed } from '../src/data/seed.js'
import { OWNER_NAV, TRAINER_NAV } from '../src/app/constants.js'
import { withNavigationHistory } from '../src/test/fixtures/navigation.js'

const KEY = 'fitfinity-m2-demo-db-v4'
async function start(page, route = 'dashboard', historyFixture = false) {
  if (historyFixture) await page.addInitScript(({ key, db }) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(db))
  }, { key: KEY, db: withNavigationHistory(structuredClone(seed)) })
  await page.goto(`/#/${route}`)
  await expect(page.locator('.portal-shell')).toHaveAttribute('aria-busy', 'false')
}
async function tab(page, name) {
  const menu = page.locator('details.profile-menu')
  if (await menu.locator('summary').isVisible() && !(await menu.getAttribute('open'))) await menu.locator('summary').click()
  await menu.getByRole('button', { name, exact: true }).click()
}

for (const [role, id, items] of [['owner', 'u-owner', OWNER_NAV], ['trainer', 'u-marcus', TRAINER_NAV]]) {
  for (const item of items.filter(item => item.key !== 'dashboard')) {
    test(`M4 ${role} ${item.key} supports chevron, swipe and native Forward`, async ({ page }) => {
      await start(page)
      if (id !== 'u-owner') await selectDemoIdentity(page, id)
      await checkRouteHistory(page, item)
    })
  }

  test(`M4 ${role} previous-cycle trainer and session history survive reload and both Back controls`, async ({ page }) => {
    await start(page, 'dashboard', true)
    if (id !== 'u-owner') await selectDemoIdentity(page, id)
    await nav(page, 'Remuneration')
    await page.getByRole('button', { name: 'View pay cycle 2020-09', exact: true }).click()
    await page.getByRole('button', { name: 'Show remuneration amounts', exact: true }).click()
    const ready = page.getByRole('button', { name: /^Ready [0-9]+ \/ [0-9]+$/ })
    if (role === 'owner') {
      await ready.click()
      await page.getByRole('button', { name: 'View remuneration for Marcus Tan', exact: true }).click()
    } else await expect(page.getByRole('table', { name: 'Trainer remuneration' })).toHaveCount(0)
    const breakdownRoute = role === 'owner' ? 'remuneration/2020-09/t1' : 'remuneration/2020-09'
    const parentRoute = role === 'owner' ? 'remuneration/2020-09' : 'remuneration'
    await expect(page.getByRole('button', { name: 'Back to Pay Cycle', exact: true })).toHaveCount(0)
    const completed = page.getByRole('button', { name: 'Completed 22 / 22', exact: true })
    await completed.click()
    await expect(page.locator('.remuneration-session')).toHaveCount(22)
    await expect(page.getByLabel('List pages')).toHaveCount(0)
    const first = await page.locator('.remuneration-session').first().getAttribute('data-session-id')
    await page.locator('.remuneration-session').first().getByRole('button').click()
    await at(page, `sessions/${first}`)
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Session Overview' })).toBeVisible()
    await page.goBack(); await at(page, breakdownRoute)
    await expect(completed).toHaveAttribute('aria-expanded', 'true')
    await expect(page.locator('.remuneration-session').first()).toHaveAttribute('data-session-id', first)
    await expect(page.getByRole('button', { name: 'Hide remuneration amounts', exact: true })).toBeVisible()
    await back(page).click(); await at(page, parentRoute)
    if (role === 'owner') await expect(page.locator('.remuneration-cycle-caption')).toContainText('16/08/2020')
    else await expect(page.getByLabel('Pay cycles', { exact: true })).toBeVisible()
    if (role === 'owner') await expect(ready).toHaveAttribute('aria-expanded', 'true')
    await page.goForward(); await at(page, breakdownRoute)
    await expect(completed).toHaveAttribute('aria-expanded', 'true')
    await swipe(page); await at(page, parentRoute)
  })
}

test('M4 client history swipe survives a service refresh and restores the list filter', async ({ page }) => {
  await start(page, 'dashboard', true)
  await nav(page, 'Clients')
  await expandFilters(page)
  await page.getByLabel('Search client', { exact: true }).fill('Amanda')
  await page.getByRole('button', { name: 'View Amanda Lim', exact: true }).click()
  await tab(page, 'Session History')
  await page.getByRole('button', { name: 'Next', exact: true }).click()
  await page.getByLabel('Session History', { exact: true }).getByRole('button', { name: 'View', exact: true }).first().click()
  await expect(page.getByRole('heading', { name: 'Session Overview' })).toBeVisible()
  await swipe(page, '.portal-main', async () => {
    await page.evaluate(key => {
      const db = JSON.parse(localStorage.getItem(key)); db.clients.find(item => item.id === 'c1').name = 'Amanda Refreshed'
      localStorage.setItem(key, JSON.stringify(db)); window.dispatchEvent(new Event('focus'))
    }, KEY)
    await expect(page.locator('.portal-main')).toContainText('Amanda Refreshed')
  })
  await at(page, 'clients/c1')
  await expect(page.getByLabel('List pages')).toContainText('Page 2 of 3')
  await swipe(page); await at(page, 'clients')
  await expect(page.getByLabel('Search client', { exact: true })).toHaveValue('Amanda')
})

test('M4 trainer nested client navigation restores the trainer tab and search after a swipe', async ({ page }) => {
  await start(page)
  await nav(page, 'Trainers')
  await page.getByRole('button', { name: 'View Marcus Tan', exact: true }).click()
  await tab(page, 'Assigned Clients')
  await expandFilters(page)
  await page.getByLabel('Search assigned clients').fill('Amanda')
  await page.getByLabel('Assigned client list').getByRole('button', { name: 'View Amanda Lim', exact: true }).click()
  await at(page, 'clients/c1')
  await swipe(page); await at(page, 'trainers/t1')
  await expect(page.getByLabel('Search assigned clients')).toHaveValue('Amanda')
  await swipe(page); await at(page, 'trainers')
})

test('M4 dashboard renewal popup swipe closes only the popup then returns to the saved calendar', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-09-03T04:00:00Z'))
  await start(page)
  await expandFilters(page, 'Calendar filters')
  await page.getByRole('button', { name: 'Monthly', exact: true }).click()
  await page.getByRole('button', { name: 'Next calendar period', exact: true }).click()
  const period = await page.locator('.calendar-range option:checked').textContent()
  await page.getByRole('button', { name: 'View All Renewals', exact: true }).click()
  await at(page, 'messages/renewals')
  await page.locator('.message-title-button').first().click()
  await expect(page.locator('.message-detail-modal')).toBeVisible()
  await swipe(page, '.message-detail-modal')
  await expect(page.locator('.message-detail-modal')).toHaveCount(0)
  await at(page, 'messages/renewals')
  await swipe(page); await at(page, 'dashboard')
  await expandFilters(page, 'Calendar filters')
  await expect(page.locator('.calendar-range option:checked')).toHaveText(period)
  await expect(page.getByRole('button', { name: 'Monthly', exact: true })).toHaveAttribute('aria-pressed', 'true')
})

test('M4 unsaved content swipe keeps the draft on Cancel and traverses only once after confirmation', async ({ page }) => {
  await start(page)
  await checkContentDraft(page)
})

for (const [route, label, add] of creationRoutes) {
  test(`M4 ${route} creation Cancel restores its list without a history loop`, async ({ page }) => {
    await start(page)
    await checkCreationCancel(page, route, label, add)
  })
}

test('M4 password screen returns to the profile through a swipe', async ({ page }) => {
  await start(page)
  await checkPasswordBack(page, 'owner-profile')
})

test('M4 calendar popup swipe closes the day and session Back restores the calendar', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-09-02T04:00:00Z'))
  await start(page)
  const day = page.getByRole('button', { name: 'Show sessions for 2026-09-02', exact: true })
  await day.click()
  await expect(page.getByRole('dialog', { name: 'Calendar sessions' })).toBeVisible()
  await swipe(page, '.calendar-day-dialog'); await at(page, 'dashboard')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await day.click()
  await page.getByRole('dialog', { name: 'Calendar sessions' }).locator('.calendar-event').first().click()
  await expect(page.getByRole('heading', { name: 'Session Overview' })).toBeVisible()
  await swipe(page); await at(page, 'dashboard')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(day).toBeVisible()
})
