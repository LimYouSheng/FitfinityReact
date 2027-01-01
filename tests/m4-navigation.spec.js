import {
  checkRouteHistory, checkContentDraft, creationRoutes, checkCreationCancel, checkPasswordBack,
} from './navigation-journeys.js'
import { checkPayHistory, checkClientHistory, checkAssignedClient, checkRenewalReturn, checkCalendarReturn } from './navigation-history.js'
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
    await checkPayHistory(page, role, { name: 'Marcus Tan', id: 't1' })
  })
}

test('M4 client history swipe survives a service refresh and restores the list filter', async ({ page }) => {
  await start(page, 'dashboard', true)
  await checkClientHistory(page, { id: 'c1', name: 'Amanda Lim', query: 'Amanda', refreshed: 'Amanda Refreshed' }, async () => {
    await page.evaluate(key => {
      const db = JSON.parse(localStorage.getItem(key)); db.clients.find(item => item.id === 'c1').name = 'Amanda Refreshed'
      localStorage.setItem(key, JSON.stringify(db)); window.dispatchEvent(new Event('focus'))
    }, KEY)
  })
})

test('M4 trainer nested client navigation restores the trainer tab and search after a swipe', async ({ page }) => {
  await start(page)
  await checkAssignedClient(page, { id: 't1', name: 'Marcus Tan' }, { id: 'c1', name: 'Amanda Lim', query: 'Amanda' })
})

test('M4 dashboard renewal popup swipe closes only the popup then returns to the saved calendar', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-09-03T04:00:00Z'))
  await start(page)
  await checkRenewalReturn(page)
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
  await checkCalendarReturn(page, '2026-09-02')
})
