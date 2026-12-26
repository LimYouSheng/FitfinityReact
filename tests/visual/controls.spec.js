import { test, expect } from '@playwright/test'
import { assertLayout } from './assert-layout.js'

for (const state of ['login', 'verify', 'password', 'enroll', 'unlock']) test(`authentication ${state}`, async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-09-02T10:00:00Z'))
  await page.goto('/tests/visual/auth.fixture.html?state=' + state)
  await expect(page.locator('.auth-card')).toBeVisible()
  if (['verify', 'unlock'].includes(state)) {
    await expect(page.getByRole('heading', { name: 'Multi-factor authentication' })).toBeVisible()
    const code = page.getByLabel('Authenticator code', { exact: true })
    await expect(code).toHaveCSS('text-align', 'center')
    await expect(code).toHaveAttribute('placeholder', '6-digit code')
    await expect(code).toHaveAccessibleDescription('Enter the 6-digit code from your authenticator app.')
    await expect(page.getByText('Can’t get a code? Contact the Owner or support.')).toBeVisible()
    const corner = page.getByRole('button', { name: state === 'verify' ? 'Back to sign in' : 'Sign out', exact: true })
    await expect(corner).toHaveCSS('border-top-width', '0px')
    await expect(corner).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    const card = await page.locator('.auth-card').boundingBox(), target = await corner.boundingBox()
    expect([target.x - card.x, target.y - card.y, target.width, target.height]).toEqual([9, 9, 44, 44])
    expect((await code.boundingBox()).width).toBe((await page.getByRole('button', { name: 'Verify', exact: true }).boundingBox()).width)
  }
  if (state === 'unlock') {
    await expect(page.getByRole('heading', { name: 'Welcome Back, Alex Lee' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible()
  }
  if (state === 'password' || state === 'enroll') {
    await page.getByLabel('Email', { exact: true }).fill('review@example.test')
    await page.getByLabel('Password', { exact: true }).fill('review-password')
    await page.getByRole('button', { name: 'Sign In', exact: true }).click()
    await expect(page.getByRole('heading', { name: state === 'password' ? 'Choose a new password' : 'Set up your authenticator' })).toBeVisible()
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
    expect(button.width).toBe(state === 'verify' ? 44 : 32)
    expect(button.height).toBe(state === 'verify' ? 44 : 32)
  }
  await assertLayout(page)
  await expect(page).toHaveScreenshot('auth-' + state + '.png', { fullPage: true })
  if (['enroll', 'unlock'].includes(state)) {
    const screen = page.locator(state === 'enroll' ? '.account-entry' : '.daily-mfa-screen')
    const bounds = await screen.boundingBox()
    if (state === 'unlock') {
      expect(bounds.x).toBe(0)
      expect(bounds.width).toBe(page.viewportSize().width)
    } else {
      expect(bounds.x + bounds.width / 2).toBeCloseTo(page.viewportSize().width / 2)
      await expect(screen.getByLabel('Authenticator setup key')).toBeVisible()
      await expect(screen.getByText('Copy setup key', { exact: true })).toHaveCount(0)
    }
    await page.getByLabel('Authenticator code', { exact: true }).fill('000000')
    await page.getByRole('button', { name: 'Verify', exact: true }).click()
    const alert = page.getByRole('alert')
    await expect(alert).toHaveText('Incorrect verification code. Try again.')
    expect(await alert.evaluate(node => {
      const range = document.createRange(); range.selectNodeContents(node)
      return [...range.getClientRects()].every(rect => node.contains(document.elementFromPoint((rect.left + rect.right) / 2, (rect.top + rect.bottom) / 2)))
    }), 'Every line of the authenticator error must paint above the full-screen lock').toBe(true)
    await expect(page).toHaveScreenshot('auth-' + state + '-error.png', { fullPage: true })
    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
    await expect(page).toHaveScreenshot('auth-' + state + '-error-dark.png', { fullPage: true })
    await page.getByRole('button', { name: 'Dismiss notification' }).click()
    await expect(alert).toHaveCount(0)
    await expect(screen).toBeVisible()
    await expect(page.getByLabel('Authenticator code', { exact: true })).toHaveValue('000000')
    const verify = page.getByRole('button', { name: 'Verify', exact: true })
    const geometry = await verify.boundingBox()
    await page.getByLabel('Authenticator code', { exact: true }).fill('123456')
    await verify.click()
    if (state === 'enroll') {
      await expect(page.locator('.account-loading')).toBeVisible()
      await expect(page.getByLabel('Authenticator setup key')).toHaveCount(0)
      await page.evaluate(() => window.completeVerification())
      await expect(page.getByRole('heading', { name: 'Loading your account' })).toBeVisible()
      return
    }
    const pending = page.getByRole('button', { name: 'Verifying', exact: true })
    await expect(pending).toBeDisabled()
    const spinner = pending.locator('.saving-spinner')
    await expect(spinner).toBeVisible()
    await expect(spinner).toHaveCSS('width', '12px')
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await expect(spinner).toHaveCSS('animation-name', 'saving-spin')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await expect(spinner).toHaveCSS('animation-name', 'none')
    expect(await pending.boundingBox()).toEqual(geometry)
    if (state === 'unlock') await expect(page).toHaveScreenshot('auth-verifying.png')
    await page.evaluate(() => window.completeVerification())
    await expect(screen.locator('.loading-caption')).toHaveText('Lifting the weights...')
    await expect(page.locator('.auth-card')).toHaveCount(0)
    const mark = screen.locator('.loading-mark-colour')
    await expect(mark).toHaveCSS('animation-name', 'none')
    await expect(mark).toHaveCSS('clip-path', 'none')
    if (state === 'unlock') await expect(page).toHaveScreenshot('auth-preparing.png')
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await expect(mark).toHaveCSS('animation-name', 'loading-colour-reveal')
  }
  if (['verify', 'password'].includes(state)) {
    await page.getByRole('button', { name: 'Back to sign in', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Sign In', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Back to sign in', exact: true })).toHaveCount(0)
  }
})

for (const state of ['buttons', 'fields', 'owner-email-view', 'trainer-email-view', 'email-verified', 'connection', 'resource-loading', 'read-failure', 'write-failure', 'empty', 'confirm-normal', 'confirm-danger', 'confirm-busy', 'banner-info', 'banner-success', 'banner-warning', 'banner-error', 'time-change', 'trainer-change', 'reassign-package']) test(`control ${state}`, async ({ page }) => {
  const checkPress = state === 'banner-success'
  if (checkPress) {
    await page.clock.install({ time: new Date('2026-09-02T09:59:00Z') })
    await page.clock.pauseAt(new Date('2026-09-02T10:00:00Z'))
  } else await page.clock.setFixedTime(new Date('2026-09-02T10:00:00Z'))
  await page.goto('/tests/visual/controls.fixture.html?state=' + state)
  await expect(page.getByRole('heading', { name: 'Component state review', exact: true })).toBeVisible()
  if (state === 'time-change' || state === 'trainer-change') {
    const panel = page.locator('.session-overview-panel')
    await expect(panel.getByRole('button', { name: /Change Trainer|Change Date & Time/ })).toHaveCount(0)
    await expect(panel.getByLabel('Requested session date')).toBeVisible()
    for (const input of await panel.locator('input[type="time"]').all()) {
      expect((await input.boundingBox()).width).toBeGreaterThanOrEqual(125)
    }
    if (state === 'time-change') {
      await panel.getByLabel('Requested start time').fill('09:30')
      await expect(panel.getByLabel('Requested replacement trainer')).toBeDisabled()
    } else {
      await panel.getByLabel('Requested replacement trainer').click()
      await page.getByRole('listbox').getByRole('option', { name: 'Rachel Ong' }).click()
      await expect(panel.getByLabel('Requested session date')).toBeDisabled()
    }
  }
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
    await expect(page.getByRole('textbox', { name: 'Search sessions' })).toBeHidden()
    await page.getByRole('button', { name: 'List filters' }).click()
    await expect(page.getByRole('textbox', { name: 'Search sessions' })).toBeVisible()
    await expect(page.getByLabel('Filter sessions by period')).toBeVisible()
    await expect(page.locator('.resource-loading')).toHaveCount(5)
    await expect(page.locator('.resource-loading-bar')).toHaveCount(5)
    await expect(page.getByText('No matching sessions.')).toHaveCount(0)
    await expect(page.locator('.loading-indicator')).toHaveCount(0)
  }
  if (state.startsWith('banner-') || ['write-failure'].includes(state)) {
    const banner = page.locator('.notification-banner')
    await expect(banner).toBeVisible()
    await expect(banner.locator('p')).toHaveCSS('font-weight', '400')
    await expect(banner.locator('p')).toHaveCSS('font-size', '14px')
    await expect(banner).toHaveCSS('animation-name', 'none')
    await expect(banner.getByRole('button', { name: 'Dismiss notification' })).toHaveCSS('width', '32px')
    await expect(banner.getByRole('button', { name: 'Dismiss notification' })).toHaveCSS('height', '32px')
    const bounds = await banner.boundingBox()
    expect(bounds.x).toBe(0)
    expect(bounds.width).toBe(page.viewportSize().width)
  }
  await assertLayout(page)
  if (state === 'reassign-package') {
    const review = page.getByRole('button', { name: 'Review Reassignment', exact: true })
    await expect(review).toHaveText('Review')
    await expect(page.getByRole('button', { name: 'Cancel' })).toBeVisible()
  }
  await expect(page).toHaveScreenshot('control-' + state + '.png', { fullPage: true })
  if (state === 'confirm-busy') {
    const footer = page.locator('.modal-action-group button')
    const geometry = () => footer.evaluateAll(nodes => nodes.map(node => {
      const { x, y, width, height } = node.getBoundingClientRect()
      return [x, y, width, height]
    }))
    const busy = await geometry()
    await expect(footer.last()).toBeDisabled()
    await expect(footer.last().locator('.saving-spinner')).toBeVisible()
    await page.goto('/tests/visual/controls.fixture.html?state=confirm-normal')
    await expect(footer.last()).toBeEnabled()
    expect(await geometry()).toEqual(busy)
  }
  if (checkPress) {
    await page.clock.fastForward(3000)
    const banner = page.locator('.notification-banner')
    if (test.info().project.use.hasTouch) await banner.locator('p').tap()
    else {
      await banner.locator('p').hover()
      await page.mouse.down()
      await page.clock.fastForward(8000)
      await expect(banner).toHaveAttribute('data-timed', 'false')
      await page.mouse.up()
    }
    await expect(banner).toHaveAttribute('data-timed', 'true')
    await page.clock.fastForward(3001)
    await expect(banner).toHaveCount(0)
  }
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
  if (state === 'buttons') {
    const toolbar = page.getByRole('group', { name: 'Assessment PDFs' })
    const buttons = toolbar.getByRole('button')
    const geometry = () => buttons.evaluateAll(nodes => nodes.map(node => {
      const { x, y, width, height } = node.getBoundingClientRect()
      return [x, y, width, height]
    }))
    const before = await geometry()
    expect(before).toHaveLength(2)
    expect(before.map(([, y, width, height]) => [y, width, height])).toEqual(
      [32, 32].map(width => [before[0][1], width, 32]))
    const exporting = toolbar.getByRole('button', { name: 'Share All 11 Forms' })
    await exporting.click()
    await expect(exporting.locator('.saving-spinner')).toBeVisible()
    await expect(toolbar.locator('.saving-spinner')).toHaveCount(1)
    expect(await geometry()).toEqual(before)
    await expect(page).toHaveScreenshot('control-assessment-exporting.png', { fullPage: true })
  }
  if (state === 'connection') {
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    const cloud = page.locator('.connection-indicator')
    const caption = cloud.getByText('You’re offline.', { exact: true })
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
    await expect(page.getByText('You’re offline.', { exact: true })).toBeVisible()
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
    await expect(page.getByRole('button', { name: 'Send code', exact: true })).toBeVisible()
    const field = page.getByPlaceholder('Enter new email address')
    await field.fill('alex.lee@example.test')
    const [fieldBox, arrow, cancel] = await Promise.all([
      field.boundingBox(),
      page.getByRole('button', { name: 'Send code' }).boundingBox(),
      page.getByRole('button', { name: 'Cancel', exact: true }).boundingBox(),
    ])
    expect(arrow.height).toBe(44)
    expect(arrow.width).toBe(44)
    expect(arrow.y).toBe(fieldBox.y)
    expect(arrow.height).toBe(fieldBox.height)
    expect(fieldBox.x + fieldBox.width).toBeLessThan(arrow.x)
    expect(cancel.y + cancel.height).toBeLessThan(arrow.y)
    expect(cancel.x + cancel.width).toBe(arrow.x + arrow.width)
    await assertLayout(page)
    await expect(page).toHaveScreenshot('control-' + state + '-editing.png', { fullPage: true })
    await page.getByRole('button', { name: 'Send code' }).click()
    const confirm = page.getByRole('dialog', { name: 'Change login email?' })
    await expect(confirm).toBeVisible()
    await assertLayout(page)
    await expect(page).toHaveScreenshot('control-' + state + '-confirm.png')
    await confirm.getByRole('button', { name: 'Confirm' }).click()
    const input = page.getByLabel('Email verification code')
    await input.fill('123456')
    const sizes = await page.locator('.email-code-actions button').evaluateAll(buttons => buttons.map(b => [b.offsetWidth, b.offsetHeight, b.scrollWidth <= b.clientWidth]))
    expect(sizes).toHaveLength(2)
    expect(sizes[0]).toEqual(sizes[1])
    expect(sizes[0].slice(1)).toEqual([32, true])
    await expect(page.getByRole('button', { name: /check status|check email|send verification code/i })).toHaveCount(0)
    await assertLayout(page)
    await expect(page).toHaveScreenshot(state === 'trainer-email-view' ? 'verification-code.png' : 'owner-verification-code.png')
    if (state === 'trainer-email-view') {
      await page.getByRole('button', { name: 'Verify Email' }).click()
      await expect(page.getByRole('button', { name: 'Change Login Email' })).toBeVisible()
      await expect(page.getByText('alex.lee@example.test', { exact: true })).toBeVisible()
      await expect(page.getByRole('img', { name: 'Email verified' })).toHaveCount(0)
      await expect(page).toHaveScreenshot('trainer-email-complete.png')
      await page.goto('/tests/visual/controls.fixture.html?state=verification-message')
      await page.getByRole('button', { name: 'Open Email change requested' }).click()
      const dialog = page.getByRole('dialog', { name: 'Email change requested' })
      await expect(dialog).toBeVisible()
      await expect(dialog.getByRole('textbox')).toHaveCount(0)
      await expect(dialog.getByRole('button', { name: /verify|send|check email/i })).toHaveCount(0)
      await assertLayout(page)
      await expect(page).toHaveScreenshot('verification-message.png')
    }
  }
})
