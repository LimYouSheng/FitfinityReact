import { test, expect } from '@playwright/test'
import { assertLayout } from './assert-layout.js'

for (const state of ['login', 'verify', 'password', 'enroll', 'unlock']) test(`authentication ${state}`, async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-09-02T10:00:00Z'))
  await page.goto('/tests/visual/auth.fixture.html?state=' + state)
  await expect(page.locator('.auth-card')).toBeVisible()
  if (state === 'password') {
    await page.getByLabel('Email', { exact: true }).fill('review@example.test')
    await page.getByLabel('Password', { exact: true }).fill('review-password')
    await page.getByRole('button', { name: 'Sign In', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Choose a new password' })).toBeVisible()
  }
  if (['verify', 'password'].includes(state)) {
    await expect(page.locator('.auth-card h1')).toHaveCSS('outline-style', 'none')
    const back = page.getByRole('button', { name: 'Back to sign in', exact: true })
    await expect(back).toBeVisible()
    const style = await back.evaluate(node => { const s = getComputedStyle(node); return { border: s.borderTopWidth, background: s.backgroundColor } })
    expect(style).toEqual({ border: '0px', background: 'rgba(0, 0, 0, 0)' })
    const card = await page.locator('.auth-card').boundingBox(), button = await back.boundingBox()
    expect(button.x - card.x).toBeLessThan(20)
    expect(button.y - card.y).toBeLessThan(20)
    expect(button.width).toBe(32)
    expect(button.height).toBe(32)
  }
  await assertLayout(page)
  await expect(page).toHaveScreenshot('auth-' + state + '.png', { fullPage: true })
  if (['verify', 'password'].includes(state)) {
    await page.getByRole('button', { name: 'Back to sign in', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Sign In', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Back to sign in', exact: true })).toHaveCount(0)
  }
})

for (const state of ['buttons', 'fields', 'owner-email-view', 'trainer-email-view', 'email-verified', 'connection', 'resource-loading', 'read-failure', 'write-failure', 'empty', 'confirm-normal', 'confirm-danger', 'confirm-busy', 'banner-info', 'banner-success', 'banner-warning', 'banner-error', 'time-change', 'trainer-change', 'reassign-package']) test(`control ${state}`, async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-09-02T10:00:00Z'))
  await page.goto('/tests/visual/controls.fixture.html?state=' + state)
  await expect(page.getByRole('heading', { name: 'Component state review', exact: true })).toBeVisible()
  if (state === 'buttons') {
    for (const action of await page.locator('[data-action-size="form"]').all()) {
      await expect(action).toHaveCSS('width', '80px')
      await expect(action).toHaveCSS('height', '32px')
      await expect(action).toHaveCSS('font-size', '13px')
    }
    for (const icon of await page.locator('.pencil-button,.icon-button').all()) {
      await expect(icon).toHaveCSS('width', '32px')
      await expect(icon).toHaveCSS('height', '32px')
    }
  }
  if (state === 'resource-loading') {
    await expect(page.getByRole('heading', { name: 'Sessions', exact: true })).toBeVisible()
    await expect(page.getByRole('textbox', { name: 'Search sessions' })).toBeVisible()
    await expect(page.getByLabel('Filter sessions by period')).toBeVisible()
    await expect(page.locator('.resource-loading')).toHaveCount(4)
    await expect(page.locator('.resource-loading-bar')).toHaveCount(4)
    await expect(page.getByText('No matching sessions.')).toHaveCount(0)
    await expect(page.locator('.loading-indicator')).toHaveCount(0)
  }
  if (state.startsWith('banner-') || ['write-failure'].includes(state)) {
    const banner = page.locator('.notification-banner')
    await expect(banner).toBeVisible()
    await expect(banner.getByRole('button', { name: 'Dismiss notification' })).toHaveCSS('width', '32px')
    await expect(banner.getByRole('button', { name: 'Dismiss notification' })).toHaveCSS('height', '32px')
    const bounds = await banner.boundingBox()
    expect(bounds.x).toBe(0)
    expect(bounds.width).toBe(page.viewportSize().width)
  }
  await assertLayout(page)
  await expect(page).toHaveScreenshot('control-' + state + '.png', { fullPage: true })
  if (state === 'banner-error') {
    // Daily MFA retains the prior workspace under a hidden ancestor. That rail
    // must not reserve banner space on the visible unlock screen.
    await page.evaluate(() => {
      const retained = document.createElement('div')
      retained.hidden = true
      const shell = document.createElement('div')
      shell.className = 'portal-shell sidebar-collapsed'
      retained.append(shell)
      document.body.append(retained)
    })
    const bounds = await page.locator('.notification-banner').boundingBox()
    expect(bounds.x).toBe(0)
    expect(bounds.width).toBe(page.viewportSize().width)
  }
  if (state === 'buttons') {
    await expect(page.locator('.saving-spinner')).toHaveCount(4)
    await expect(page.getByRole('button', { name: 'Saving', exact: true })).toHaveCount(4)
    const save = page.locator('.primary-button:not(:disabled)').first()
    await save.focus()
    await assertLayout(page)
    await expect(page).toHaveScreenshot('buttons-focus.png', { fullPage: true })
    await save.hover()
    await assertLayout(page)
    await expect(page).toHaveScreenshot('buttons-hover.png', { fullPage: true })
    await page.mouse.down()
    await assertLayout(page)
    await expect(page).toHaveScreenshot('buttons-pressed.png', { fullPage: true })
    await page.mouse.up()
  }
  if (state === 'connection') {
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    const cloud = page.locator('.connection-indicator')
    const caption = cloud.getByText('Looks like you might be offline...', { exact: true })
    await expect(caption).toBeVisible()
    await expect(caption).toHaveCSS('font-size', '12px')
    expect(await cloud.locator('svg').evaluate(node => getComputedStyle(node).color)).toBe(await caption.evaluate(node => getComputedStyle(node).color))
    const positions = async time => cloud.evaluate((element, at) => {
      for (const animation of element.getAnimations({ subtree: true })) { animation.pause(); animation.currentTime = at }
      return [...element.querySelectorAll('.connection-cloud')].map(path => {
        const rect = path.getBoundingClientRect(); return { x: rect.x, y: rect.y }
      })
    }, time)
    const joined = await positions(0), split = await positions(1200)
    expect(joined).toHaveLength(2)
    expect(split[0].x).toBeLessThan(joined[0].x)
    expect(split[1].x).toBeGreaterThan(joined[1].x)
    expect(split.map(point => point.y)).toEqual(joined.map(point => point.y))
    await assertLayout(page)
    await expect(page).toHaveScreenshot('cloud-split.png', { animations: 'allow', fullPage: true })
    expect(await positions(2400)).toEqual(joined)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto('/tests/visual/controls.fixture.html?state=connection&shell=1')
    await expect(page.getByText('Looks like you might be offline...', { exact: true })).toBeVisible()
    await assertLayout(page)
    const bounds = await page.locator('.topbar').evaluate(header => {
      const cloud = header.querySelector('.connection-indicator').getBoundingClientRect()
      const account = header.querySelector('.topbar-user').getBoundingClientRect()
      return { cloudRight: cloud.right, accountLeft: account.left }
    })
    expect(bounds.cloudRight).toBeLessThanOrEqual(bounds.accountLeft)
    await expect(page).toHaveScreenshot('cloud-header.png', { fullPage: true })
  }
  if (state.endsWith('email-view')) {
    await page.getByRole('button', { name: 'Change Login Email', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Request email verification', exact: true })).toBeVisible()
    await assertLayout(page)
    await expect(page).toHaveScreenshot('control-' + state + '-editing.png', { fullPage: true })
  }
})
