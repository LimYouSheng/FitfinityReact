import { expandFilters } from './expand-filters.js'
import { expandSidebarSection, recoverPortalOnReturn } from './fixtures.js'
import { expect, passwordSignIn, test, verifyAuthenticator } from './auth-api-fixture.js'

test('completed MFA loads independently of a pending anonymous account read', async ({ page, staffApi }) => {
  staffApi.state.step = 'SOFTWARE_TOKEN_MFA'
  await page.goto(staffApi.origin)
  await expect(page.getByRole('heading', { name: 'Sign in', exact: true })).toBeVisible()
  const held = staffApi.holdNextAnonymousSession()
  try {
    // Capture an already-running anonymous read before authentication pauses
    // automatic refresh; it must not block MFA or replace the verified account.
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect.poll(() => held.request).toEqual({ path: '/me', signedIn: false })
    await expectFullWidthSubmit(page, 'Sign In')
    await passwordSignIn(page)
    await expect(page.getByLabel('Authenticator code')).toBeVisible()
    const spacing = await page.locator('.auth-card').evaluate(card => {
      const title = card.querySelector('h1').getBoundingClientRect()
      const label = card.querySelector('label').getBoundingClientRect()
      const field = card.querySelector('input').getBoundingClientRect()
      const button = card.querySelector('.auth-submit').getBoundingClientRect()
      return { before: label.top - title.bottom, after: button.top - field.bottom }
    })
    expect(spacing).toEqual({ before: 24, after: 18 })
    await expectFullWidthSubmit(page, 'Verify')
    await verifyAuthenticator(page)
    expect(held.sent).toBe(false)
    const stale = page.waitForResponse(response => response.url().endsWith('/me') && response.status() === 401)
    held.release()
    await stale
    await expect.poll(() => held.sent).toBe(true)
    await expect(page.getByRole('heading', { name: /^Welcome back/ })).toBeVisible()
    expect(staffApi.state.mutations.filter(row => row.path === '/auth/challenge')).toHaveLength(1)
    await page.reload()
    await expect(page.getByRole('heading', { name: /^Welcome back/ })).toBeVisible()
    expect(staffApi.state.refreshes).toBe(0)
  } finally { held.release() }
})

test('real-mode temporary password, MFA enrollment, account reload and cookie logout', async ({ page, context, staffApi }) => {
  const suffix = test.info().project.name === 'tablet' ? '-ipad.webmanifest' : '.webmanifest'
  await page.goto(staffApi.origin + '/?install=trainer')
  await expect(page).toHaveTitle('OneFitfinity Trainer')
  await expect(page.locator('link[rel=manifest]')).toHaveAttribute('href', '/manifest-trainer' + suffix)
  await expect(page.locator('meta[name=apple-mobile-web-app-title]')).toHaveAttribute('content', 'OneFitfinity Trainer')
  await passwordSignIn(page)
  await expect(page.getByRole('heading', { name: 'Choose a new password' })).toBeVisible()
  await page.getByLabel('New password', { exact: true }).fill('long-lowercase-passphrase')
  await page.getByLabel('Confirm new password').fill('long-lowercase-passphrase')
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await expect(page.getByLabel('Authenticator setup key')).toHaveText('ABCDEFGHIJKLMNOP234567')
  await page.getByLabel('Authenticator code').fill('000000')
  await page.getByRole('button', { name: 'Verify', exact: true }).click()
  await expect(page.getByRole('alert')).toHaveText('Incorrect verification code. Try again.')
  await verifyAuthenticator(page)
  await page.getByRole('button', { name: 'Open profile menu' }).click()
  await page.getByRole('menuitem', { name: 'My Profile', exact: true }).click()
  await expect(page.getByText('owner@example.test', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Home', exact: true }).click()
  await expect(page.getByRole('heading', { name: /^Welcome back/ })).toBeVisible()
  await expect(page).toHaveTitle('OneFitfinity Owner')
  await expect(page.locator('link[rel=manifest]')).toHaveAttribute('href', '/manifest-owner' + suffix)
  await expect(page.getByText('Reset Demo', { exact: true })).toHaveCount(0)
  await expect(page.getByLabel('Authenticator setup key')).toHaveCount(0)
  expect(await page.evaluate(() => document.cookie)).not.toContain('staff-session')
  await page.reload()
  await expect(page.getByRole('heading', { name: /^Welcome back/ })).toBeVisible()
  const logout = page.waitForResponse(response => response.url().endsWith('/auth/sign-out') && response.status() === 200)
  await page.getByRole('button', { name: 'Open profile menu' }).click()
  await page.getByRole('menuitem', { name: 'Sign Out', exact: true }).click()
  await page.getByRole('dialog', { name: 'Sign out?' }).getByRole('button', { name: 'Sign Out' }).click()
  expect((await logout).headers()['set-cookie']).toBeUndefined()
  expect((await context.cookies(staffApi.origin)).some(cookie => cookie.name === 'staff-session' && cookie.httpOnly)).toBe(true)
  await expect(page.getByRole('heading', { name: 'Sign in', exact: true })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Sign in', exact: true })).toBeVisible()
  await expect(page).toHaveTitle('OneFitfinity Trainer')
  expect(staffApi.state.mutations.at(-1)).toMatchObject({ path: '/auth/sign-out', keys: ['allSessions'], csrf: 'a'.repeat(64) })
})

test('verified-email recovery and authenticated password change return to sign-in', async ({ page, staffApi }) => {
  staffApi.state.step = 'SOFTWARE_TOKEN_MFA'
  await page.goto(staffApi.origin)
  await page.getByLabel('Email', { exact: true }).fill('owner@example.test')
  await page.getByRole('button', { name: 'Forgot password?' }).click()
  await page.getByRole('button', { name: 'Send recovery code' }).click()
  await expect(page.locator('.notification-info').getByRole('status')).toHaveText('If eligible, check your email.')
  await expect(page.locator('.auth-card [role="status"]')).toHaveCount(0)
  await page.getByLabel('Recovery code').fill('123456')
  await page.getByLabel('New password', { exact: true }).fill('recovered-passphrase')
  await page.getByLabel('Confirm new password').fill('recovered-passphrase')
  await page.getByRole('button', { name: 'Reset Password', exact: true }).click()
  await expect(page.locator('.notification-success').getByRole('status')).toHaveText('Password reset. Sign in with your new password.')
  await expect(page.locator('.auth-card [role="status"]')).toHaveCount(0)
  await page.getByRole('button', { name: 'Dismiss notification' }).click()
  await expect(page.locator('.notification-banner')).toHaveCount(0)
  await passwordSignIn(page)
  await expect(page.getByLabel('Authenticator code')).toBeVisible()
  await page.reload()
  await expect(page.getByLabel('Authenticator code')).toHaveValue('')
  await verifyAuthenticator(page)
  expect(staffApi.state.mutations.filter(row => row.path === '/auth/sign-in')).toHaveLength(1)
  expect(staffApi.state.mutations.filter(row => row.path === '/auth/challenge')).toHaveLength(1)
  await page.getByRole('button', { name: 'Open profile menu' }).click()
  await page.getByRole('menuitem', { name: 'Change Password', exact: true }).click()
  const password = page.getByLabel('New password', { exact: true })
  const info = page.getByRole('button', { name: 'Password requirements', exact: true })
  await expect(info).toBeVisible()
  const fieldBox = await password.boundingBox()
  const infoBox = await info.boundingBox()
  expect(infoBox.x).toBeGreaterThan(fieldBox.x + fieldBox.width / 2)
  expect(infoBox.x + infoBox.width).toBeLessThanOrEqual(fieldBox.x + fieldBox.width)
  expect(infoBox.y).toBeGreaterThanOrEqual(fieldBox.y)
  expect(infoBox.y + infoBox.height).toBeLessThanOrEqual(fieldBox.y + fieldBox.height)
  await expect(info.locator('svg circle')).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'Password Rules', exact: true })).toHaveCount(0)
  const writesBeforeHelp = staffApi.state.mutations.length
  await info.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('status')).toHaveText('The new password must contain 15–128 characters without whitespace, differ from your current password and match the confirmation.')
  expect(staffApi.state.mutations).toHaveLength(writesBeforeHelp)
  await expect(password).toHaveValue('')
  await page.getByLabel('Current password').fill('recovered-passphrase')
  await page.getByLabel('New password', { exact: true }).fill('replacement-passphrase')
  await page.getByLabel('Confirm new password').fill('replacement-passphrase')
  await page.getByRole('button', { name: 'Save Password' }).click()
  const confirmation = page.getByRole('dialog')
  await expect(confirmation).toContainText('signs out all sessions')
  await confirmation.getByRole('button', { name: 'Confirm', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Sign in', exact: true })).toBeVisible()
  await expect(page.locator('.notification-success').getByRole('status')).toHaveText('Password changed. Please sign in again.')
  expect(staffApi.state.mutations.at(-1)).toMatchObject({ path: '/auth/change-password', keys: ['currentPassword', 'newPassword'], csrf: 'a'.repeat(64) })
})

test('expired-access reload recovers CSRF; private responses stay out of storage and failures show no demo', async ({ page, staffApi }) => {
  staffApi.state.step = 'SOFTWARE_TOKEN_MFA'
  await page.goto(staffApi.origin)
  // Establish active shell caching before auth traffic and reload. Otherwise a
  // fast login/reload can interrupt first installation, leaving this cache-safety
  // scenario waiting for a worker it never established as a precondition.
  await page.evaluate(async () => { await navigator.serviceWorker.ready })
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller?.state)).toBe('activated')
  await passwordSignIn(page)
  await verifyAuthenticator(page)
  staffApi.state.accessExpired = true
  await page.reload()
  await expect(page.getByRole('heading', { name: /^Welcome back/ })).toBeVisible()
  expect(staffApi.state.refreshes).toBe(1)
  await page.evaluate(async () => { await navigator.serviceWorker.ready })
  const persisted = await page.evaluate(async () => ({
    local: JSON.stringify(localStorage), session: JSON.stringify(sessionStorage),
    caches: (await Promise.all((await caches.keys()).map(async name => (await (await caches.open(name)).keys()).map(request => new URL(request.url).pathname)))).flat(),
  }))
  for (const secret of ['initial-password', 'ABCDEFGHIJKLMNOP234567', 'a'.repeat(64), 'owner@example.test']) {
    expect(persisted.local).not.toContain(secret); expect(persisted.session).not.toContain(secret)
  }
  expect(persisted.local).not.toContain('fitfinity-demo')
  expect(persisted.caches).toContain('/')
  expect(persisted.caches.some(path => path.startsWith('/auth/') || path === '/me' || path.startsWith('/api/'))).toBe(false)
  staffApi.state.unavailable = true
  await page.reload()
  const outage = page.getByRole('status').filter({ has: page.getByRole('heading', { name: 'Temporarily unavailable', exact: true }) })
  await expect(outage).toBeVisible()
  await expect(outage).toContainText('OneFitfinity may be undergoing maintenance. We’ll reconnect automatically.')
  await expect(page.getByText('Waiting for content…', { exact: true })).toHaveCount(0)
  await expect(page.getByText('Amanda Lim', { exact: true })).toHaveCount(0)
  await expect(page.getByText('Demo password:', { exact: false })).toHaveCount(0)
  staffApi.state.unavailable = false
  await recoverPortalOnReturn(page)
  await expect(page.getByRole('heading', { name: /^Welcome back/ })).toBeVisible()
})

// Measure the form's content edges, so a rendered but compact submit fails.
async function expectFullWidthSubmit(page, name) {
  const button = page.getByRole('button', { name, exact: true })
  await expect(button).toBeVisible()
  const geometry = await button.evaluate(element => {
    const form = element.closest('form').getBoundingClientRect()
    const bounds = element.getBoundingClientRect()
    return { left: bounds.left - form.left, right: form.right - bounds.right }
  })
  expect(Math.abs(geometry.left)).toBeLessThan(1)
  expect(Math.abs(geometry.right)).toBeLessThan(1)
}

test('selecting an already-open healthy directory preserves its search without refreshing', async ({ page, staffApi }) => {
  staffApi.state.step = 'SOFTWARE_TOKEN_MFA'
  await page.goto(staffApi.origin)
  await passwordSignIn(page)
  await verifyAuthenticator(page)
  const initialDirectory = page.waitForResponse(response => response.url().endsWith('/api/directory') && response.ok())
  await expandSidebarSection(page, 'Clients', { keepOpen: true })
  await page.getByRole('navigation', { name: 'Portal navigation' }).getByRole('button', { name: 'Clients', exact: true }).click()
  await initialDirectory
  await expandFilters(page)
  const search = page.getByRole('textbox', { name: /search client/i })
  await expect(search).toBeVisible()
  await search.fill('Retained search')
  const requests = []
  const record = request => { if (new URL(request.url()).pathname === '/me' || new URL(request.url()).pathname.startsWith('/api/')) requests.push(request.url()) }
  page.on('request', record)
  const nav = page.getByRole('navigation', { name: 'Portal navigation' })
  const sidebarToggle = page.getByRole('button', { name: 'Open navigation', exact: true })
  if (await sidebarToggle.isVisible()) await sidebarToggle.click()
  await nav.getByRole('button', { name: 'Clients', exact: true }).click()
  await expect(search).toHaveValue('Retained search')
  await expect(page.locator('.account-loading')).toHaveCount(0)
  expect(requests).toEqual([])
  page.off('request', record)
})
