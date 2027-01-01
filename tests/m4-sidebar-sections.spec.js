import {
  checkCollapsedGroups, checkDrawerBoundary, checkKeyboard, checkLogoClick, checkOwnerGroups,
  checkScrollLock, checkTrainerGroups,
} from './sidebar-interactions.js'
import { test, expect, selectDemoIdentity, mockPhysicalOrientation } from './fixtures.js'

async function start(page, width) {
  await mockPhysicalOrientation(page)
  if (width) await page.setViewportSize({ width, height: 1024 })
  await page.goto('/#/dashboard')
  await expect(page.locator('.portal-shell')).toHaveAttribute('aria-busy', 'false')
}

test('M4 hamburger locks background scrolling, restores its position and releases on desktop resize', async ({ page, browserName }) => {
  await mockPhysicalOrientation(page)
  await page.setViewportSize({ width: 390, height: 480 })
  await page.goto('/#/clients/c1')
  await checkScrollLock(page, browserName)
})

test('M4 sidebar sections start collapsed and allow only one expanded category on every layout', async ({ page }) => {
  await start(page)
  await checkCollapsedGroups(page)
})

test('M4 crossing the hamburger boundary keeps links accessible and restores collapsed sidebar sections', async ({ page }) => {
  await start(page, 781)
  await checkDrawerBoundary(page)
})

test('M4 destination navigation reveals its section and account changes start with the correct collapsed menu', async ({ page }) => {
  await start(page, 1024)
  await checkOwnerGroups(page)
  await selectDemoIdentity(page, 'u-marcus')
  await checkTrainerGroups(page)
})

// A desktop context exercises hardware-keyboard traversal on both engines.
// The device contexts above retain their actual touch navigation behaviour.
test.describe('M4 sidebar hardware keyboard', () => {
  test.use({ isMobile: false, hasTouch: false })
  test('M4 collapsed links leave Tab order and section buttons respond to Enter and Space', async ({ page, browserName }) => {
    await start(page, 1024)
    await checkKeyboard(page, browserName)
  })
})

test.describe('delayed network logo', () => {
  // This scenario must hold the network image; a service-worker cache hit bypasses page.route.
  // Existing sidebar and PWA scenarios keep their normal service-worker behavior.
  test.use({ serviceWorkers: 'block' })

  test('M4 a loading logo cannot move a sidebar target during a click', async ({ page }) => {
    await checkLogoClick(page, () => page.goto('/#/dashboard', { waitUntil: 'domcontentloaded' }))
  })
})
