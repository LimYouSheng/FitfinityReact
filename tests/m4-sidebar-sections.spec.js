import {
  checkCollapsedGroups, checkDrawerBoundary, checkKeyboard, checkLogoClick, checkOwnerGroups,
  checkScrollLock, checkTrainerGroups,
} from './sidebar-interactions.js'
import { openNavigation, switchToTrainer, test } from './navigation-api-fixture.js'
import { mockPhysicalOrientation } from './physical-orientation.js'

async function start(page, staffApi, width) {
  await mockPhysicalOrientation(page)
  if (width) await page.setViewportSize({ width, height: 1024 })
  await openNavigation(page, staffApi)
}

test('M4 hamburger locks background scrolling, restores its position and releases on desktop resize', async ({ page, browserName, staffApi }) => {
  await mockPhysicalOrientation(page)
  await page.setViewportSize({ width: 390, height: 480 })
  await openNavigation(page, staffApi)
  // A new document starts with the sidebar closed, even on a deep link.
  await page.goto('about:blank')
  await page.goto(staffApi.origin + '/#/clients/' + staffApi.state.directory.clients[0].id)
  await checkScrollLock(page, browserName)
})

test('M4 sidebar sections start collapsed and allow only one expanded category on every layout', async ({ page, staffApi }) => {
  await start(page, staffApi)
  await checkCollapsedGroups(page)
})

test('M4 crossing the hamburger boundary keeps links accessible and restores collapsed sidebar sections', async ({ page, staffApi }) => {
  await start(page, staffApi, 781)
  await checkDrawerBoundary(page)
})

test('M4 destination navigation reveals its section and account changes start with the correct collapsed menu', async ({ page, staffApi }) => {
  await start(page, staffApi, 1024)
  await checkOwnerGroups(page)
  await switchToTrainer(page, staffApi)
  await checkTrainerGroups(page)
})

// A desktop context exercises hardware-keyboard traversal on both engines.
// The device contexts above retain their actual touch navigation behaviour.
test.describe('M4 sidebar hardware keyboard', () => {
  test.use({ isMobile: false, hasTouch: false })
  test('M4 collapsed links leave Tab order and section buttons respond to Enter and Space', async ({ page, browserName, staffApi }) => {
    await start(page, staffApi, 1024)
    await checkKeyboard(page, browserName)
  })
})

test.describe('delayed network logo', () => {
  // This scenario must hold the network image; a service-worker cache hit bypasses page.route.
  // Existing sidebar and PWA scenarios keep their normal service-worker behavior.
  test.use({ serviceWorkers: 'block' })

  test('M4 a loading logo cannot move a sidebar target during a click', async ({ page, staffApi }) => {
    await openNavigation(page, staffApi)
    await checkLogoClick(page, () => page.reload({ waitUntil: 'domcontentloaded' }))
  })
})
