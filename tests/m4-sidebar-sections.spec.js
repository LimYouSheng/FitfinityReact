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
  await expect(page.locator('.profile-identity-card')).toBeVisible()
  await page.evaluate(() => scrollTo(0, 120))
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0)
  const savedY = await page.evaluate(() => scrollY)
  const drawer = page.getByRole('button', { name: 'Open navigation' })
  const sidebar = page.locator('#portal-sidebar')
  // Click the visible sticky control without Playwright scrollIntoView moving
  // the document to satisfy its scroll-padding before the input is dispatched.
  await expect(drawer).toBeInViewport()
  const drawerBox = await drawer.boundingBox()
  await page.mouse.click(drawerBox.x + drawerBox.width / 2, drawerBox.y + drawerBox.height / 2)
  await expect(page.locator('body')).toHaveCSS('position', 'fixed')
  await expect(page.locator('body')).toHaveCSS('top', `-${savedY}px`)
  await expect(page.locator('html')).toHaveCSS('overflow-y', 'hidden')
  const backgroundTop = await page.locator('.profile-identity-card').evaluate(element => element.getBoundingClientRect().top)
  if (browserName === 'chromium') {
    const input = await page.context().newCDPSession(page)
    try {
      await input.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 })
      await input.send('Input.synthesizeScrollGesture', { x: 365, y: 330, yDistance: -180, gestureSourceType: 'touch' })
    } finally {
      await input.send('Emulation.setTouchEmulationEnabled', { enabled: false })
      await input.detach()
    }
  } else {
    // WebKit mobile has no native swipe API; verify the fixed document and its
    // independent sidebar scroll container here. Device gestures remain manual acceptance.
    await page.evaluate(() => scrollTo(0, 400))
  }
  expect(await page.locator('.profile-identity-card').evaluate(element => element.getBoundingClientRect().top)).toBe(backgroundTop)
  await sidebar.getByRole('button', { name: 'Operations section' }).click()
  await expect.poll(() => sidebar.evaluate(element => element.scrollHeight - element.clientHeight)).toBeGreaterThan(0)
  await sidebar.evaluate(element => { element.scrollTop = element.scrollHeight })
  await expect.poll(() => sidebar.evaluate(element => element.scrollTop)).toBeGreaterThan(0)
  await page.getByRole('button', { name: 'Close navigation' }).click({ position: { x: 365, y: 200 } })
  await expect(page.locator('body')).not.toHaveCSS('position', 'fixed')
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(savedY)
  await drawer.click()
  await expect(page.locator('body')).toHaveCSS('position', 'fixed')
  await page.setViewportSize({ width: 781, height: 1024 })
  await expect(drawer).toBeHidden()
  await expect(page.getByRole('button', { name: 'Open navigation', includeHidden: true })).toHaveAttribute('aria-expanded', 'false')
  await expect(page.locator('body')).not.toHaveCSS('position', 'fixed')
  await expect(sidebar).toHaveCSS('pointer-events', 'auto')
})

test('M4 sidebar sections start collapsed and allow only one expanded category on every layout', async ({ page }) => {
  await start(page)
  const nav = page.getByRole('navigation', { name: 'Portal navigation' })
  const drawer = page.getByRole('button', { name: 'Open navigation' })
  if (await drawer.isVisible()) await drawer.click()
  const operations = nav.getByRole('button', { name: 'Operations section' })
  const system = nav.getByRole('button', { name: 'System section' })
  await expect(operations).toHaveAttribute('aria-expanded', 'false')
  await expect(system).toHaveAttribute('aria-expanded', 'false')
  await operations.click()
  await expect(operations).toHaveAttribute('aria-expanded', 'true')
  await operations.click()
  await expect(operations).toHaveAttribute('aria-expanded', 'false')
  await expect(nav.getByRole('button', { name: 'Clients', exact: true })).toBeHidden()
  await system.click()
  await expect(system).toHaveAttribute('aria-expanded', 'true')
  await system.click()
  await expect(system).toHaveAttribute('aria-expanded', 'false')
  await operations.click()
  await expect(nav.getByRole('button', { name: 'Clients', exact: true })).toBeVisible()
  await expect(system).toHaveAttribute('aria-expanded', 'false')
  await system.click()
  await expect(system).toHaveAttribute('aria-expanded', 'true')
  await expect(operations).toHaveAttribute('aria-expanded', 'false')
  await expect(nav.getByRole('button', { name: 'Clients', exact: true })).toBeHidden()
  await expect(nav.locator('.nav-group-toggle[aria-expanded="true"]')).toHaveCount(1)
  await expect(page.getByRole('heading', { name: 'Calendar' })).toBeVisible()
})

test('M4 crossing the hamburger boundary keeps links accessible and restores collapsed sidebar sections', async ({ page }) => {
  await start(page, 781)
  const nav = page.getByRole('navigation', { name: 'Portal navigation' })
  await expect(page.getByRole('button', { name: 'Open navigation' })).toBeHidden()
  await expect(nav.getByRole('button', { name: 'Management section' })).toHaveAttribute('aria-expanded', 'false')
  await expect(nav.getByRole('button', { name: 'Exercise Library', exact: true })).toBeHidden()
  await page.setViewportSize({ width: 780, height: 1024 })
  const drawer = page.getByRole('button', { name: 'Open navigation' })
  const sidebar = page.locator('#portal-sidebar')
  await expect(sidebar).toHaveCSS('pointer-events', 'none')
  await drawer.click()
  await expect(drawer).toHaveAttribute('aria-expanded', 'true')
  await expect(sidebar).toBeVisible()
  await expect(sidebar).toHaveCSS('pointer-events', 'auto')
  await expect(sidebar).toBeInViewport()
  await expect(nav.getByRole('button', { name: 'Management section' })).toHaveAttribute('aria-expanded', 'false')
  await nav.getByRole('button', { name: 'Management section' }).click()
  await expect(nav.getByRole('button', { name: 'Exercise Library', exact: true })).toBeVisible()
  await nav.getByRole('button', { name: 'Management section' }).click()
  await page.getByRole('button', { name: 'Close navigation', exact: true }).click({ position: { x: 760, y: 200 } })
  await expect(drawer).toHaveAttribute('aria-expanded', 'false')
  await expect(sidebar).toHaveCSS('pointer-events', 'none')
  await page.setViewportSize({ width: 781, height: 1024 })
  await expect(sidebar).toBeVisible()
  await expect(sidebar).toHaveCSS('pointer-events', 'auto')
  await expect(nav.getByRole('button', { name: 'Management section' })).toHaveAttribute('aria-expanded', 'false')
  await expect(nav.getByRole('button', { name: 'Exercise Library', exact: true })).toBeHidden()
  await nav.getByRole('button', { name: 'Management section' }).click()
  await nav.getByRole('button', { name: 'Exercise Library', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Exercise Library', exact: true })).toBeVisible()
})

test('M4 destination navigation reveals its section and account changes start with the correct collapsed menu', async ({ page }) => {
  await start(page, 1024)
  const nav = page.getByRole('navigation', { name: 'Portal navigation' })
  await expect(nav.locator('.nav-group-toggle[aria-expanded="true"]')).toHaveCount(0)
  await nav.getByRole('button', { name: 'Operations section' }).click()
  await page.locator('.topbar').getByRole('button', { name: 'Messages', exact: true }).click()
  await expect(nav.getByRole('button', { name: 'System section' })).toHaveAttribute('aria-expanded', 'true')
  await expect(nav.getByRole('button', { name: 'Messages', exact: true })).toHaveClass(/active/)
  await expect(nav.getByRole('button', { name: 'Operations section' })).toHaveAttribute('aria-expanded', 'false')
  await expect(nav.locator('.nav-group-toggle[aria-expanded="true"]')).toHaveCount(1)
  await expect(nav.getByRole('button', { name: 'Management section' })).toHaveAttribute('aria-expanded', 'false')
  await nav.getByRole('button', { name: 'System section' }).click()
  await selectDemoIdentity(page, 'u-marcus')
  await expect(nav.getByRole('button', { name: 'Trainer section' })).toHaveAttribute('aria-expanded', 'false')
  await expect(nav.getByRole('button', { name: 'System section' })).toHaveAttribute('aria-expanded', 'false')
  await expect(nav.getByRole('button', { name: 'Management section' })).toHaveCount(0)
  await nav.getByRole('button', { name: 'Trainer section' }).click()
  await nav.getByRole('button', { name: 'Clients', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Clients' })).toBeVisible()
})

// A desktop context exercises hardware-keyboard traversal on both engines.
// The device contexts above retain their actual touch navigation behaviour.
test.describe('M4 sidebar hardware keyboard', () => {
  test.use({ isMobile: false, hasTouch: false })
  test('M4 collapsed links leave Tab order and section buttons respond to Enter and Space', async ({ page, browserName }) => {
    await start(page, 1024)
    const nav = page.getByRole('navigation', { name: 'Portal navigation' })
    const operations = nav.getByRole('button', { name: 'Operations section' })
    await operations.focus()
    await page.keyboard.press('Enter')
    await expect(operations).toHaveAttribute('aria-expanded', 'true')
    await page.keyboard.press('Space')
    await expect(operations).toHaveAttribute('aria-expanded', 'false')
    // macOS WebKit uses Option-Tab for traversal of all controls.
    // https://github.com/microsoft/playwright/issues/5609
    const tab = browserName === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab'
    await page.keyboard.press(tab)
    await expect(nav.getByRole('button', { name: 'Remuneration section' })).toBeFocused()
    await expect(nav.getByRole('button', { name: 'Clients', exact: true })).toBeHidden()
    await page.keyboard.press(`Shift+${tab}`)
    await expect(operations).toBeFocused()
  })
})

test.describe('delayed network logo', () => {
  // This scenario must hold the network image; a service-worker cache hit bypasses page.route.
  // Existing sidebar and PWA scenarios keep their normal service-worker behavior.
  test.use({ serviceWorkers: 'block' })

  test('M4 a loading logo cannot move a sidebar target during a click', async ({ page }) => {
    let releaseLogo
    const logoReady = new Promise(resolve => { releaseLogo = resolve })
    await page.route('**/assets/images/fitfinity-logo.jpg', async route => {
      const response = await route.fetch()
      await logoReady
      await route.fulfill({ response })
    })
    try {
      await page.goto('/#/dashboard', { waitUntil: 'domcontentloaded' })
      await expect(page.locator('.portal-shell')).toHaveAttribute('aria-busy', 'false')
      const drawer = page.getByRole('button', { name: 'Open navigation' })
      if (await drawer.isVisible()) await drawer.click()
      // Measure the settled drawer, not its intentional opening transition.
      await page.locator('#portal-sidebar').evaluate(async sidebar => {
        await Promise.all(sidebar.getAnimations().map(animation => animation.finished))
      })
      const logo = page.locator('.brand .brand-logo')
      await expect(logo).toBeVisible()
      const logoBox = await logo.boundingBox()
      const operations = page.getByRole('button', { name: 'Operations section' })
      await expect(operations).toHaveAttribute('aria-expanded', 'false')
      await operations.scrollIntoViewIfNeeded()
      const before = await operations.boundingBox()
      await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2)
      await page.mouse.down()
      const delivered = page.waitForResponse(response => response.url().endsWith('/assets/images/fitfinity-logo.jpg'))
      releaseLogo()
      await (await delivered).finished()
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
      expect(await logo.boundingBox()).toEqual(logoBox)
      expect(await operations.boundingBox()).toEqual(before)
      await page.mouse.up()
      await expect(operations).toHaveAttribute('aria-expanded', 'true')
      await page.getByRole('button', { name: 'Clients', exact: true }).click()
      await expect(page).toHaveURL(/#\/clients$/)
    } finally {
      releaseLogo()
    }
  })
})
