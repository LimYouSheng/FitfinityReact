import { expandFilters } from '../tests/expand-filters.js'
import { apiRequest, test, expect, preparedDashboard, signIn, read, account, freshContext, fetchRoute } from './fixtures.js'

async function password(page, email, value = 'browser-test-password-only') {
  await page.goto('/')
  await page.getByLabel('Email', { exact: true }).fill(email)
  await page.getByLabel('Password', { exact: true }).fill(value)
  await page.getByRole('button', { name: 'Sign In', exact: true }).click()
}
async function mfa(page) {
  await expect(page.getByRole('heading', { name: 'Multi-factor authentication', exact: true })).toBeFocused()
  await page.getByLabel('Authenticator code').fill('123456')
  await page.getByRole('button', { name: 'Verify', exact: true }).click()
  await preparedDashboard(page)
}

test('temporary password and MFA enrollment persist a real session; logout prevents private back navigation', async ({ page }) => {
  await password(page, account('authenroll'))
  await expect(page.getByRole('heading', { name: 'Choose a new password', exact: true })).toBeFocused()
  await page.getByLabel('New password', { exact: true }).fill('enrolled-passphrase-only')
  await page.getByLabel('Confirm new password').fill('enrolled-passphrase-only')
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await expect(page.getByLabel('Authenticator setup key')).toHaveText('ABCDEFGHIJKLMNOP234567')
  await page.reload()
  await expect(page.getByLabel('Authenticator code')).toHaveValue('')
  await expect(page.getByLabel('Authenticator setup key')).toHaveCount(0)
  await page.getByLabel('Authenticator code').fill('000000')
  await page.getByRole('button', { name: 'Verify', exact: true }).click()
  await expect(page.getByRole('alert')).toHaveText('Incorrect verification code. Try again.')
  expect((await apiRequest(page, 'GET', '/me')).status()).toBe(401)
  await page.getByLabel('Authenticator code').fill('123456')
  await page.getByRole('button', { name: 'Verify', exact: true }).click()
  await preparedDashboard(page)
  const identity = (await read(page, '/me')).user.id
  await page.reload()
  expect((await read(page, '/me')).user.id).toBe(identity)
  await expect(page.getByLabel('Authenticator setup key')).toHaveCount(0)
  await page.goto('/#/account')
  await page.getByRole('button', { name: 'Sign Out', exact: true }).click()
  await page.getByRole('dialog', { name: 'Sign out?' }).getByRole('button', { name: 'Sign Out' }).click()
  await expect(page.getByRole('heading', { name: 'Sign in', exact: true })).toBeVisible()
  await page.goBack()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Sign in', exact: true })).toBeVisible()
  expect((await apiRequest(page, 'GET', '/api/directory')).status()).toBe(401)
  expect(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).not.toContain('ABCDEFGHIJKLMNOP234567')
})

for (const mode of ['change', 'reset']) test(`password ${mode} revokes existing real sessions and requires MFA for the next login`, async ({ page, browser }) => {
  const email = account(`auth${mode}`), nextPassword = `new-${mode}-passphrase-only`
  await page.goto('/')
  const context = await freshContext(browser, page)
  try {
    const other = await context.newPage()
    // Both independent sessions must be live before the password mutation.
    await Promise.all([signIn(page, 'owner', email), signIn(other, 'owner', email, '/#/account')])
    await expect(other.getByRole('heading', { name: 'Your account', exact: true })).toBeVisible()
    const identity = (await read(page, '/me')).user.id
    if (mode === 'change') {
      await page.goto('/#/change-password')
      await page.getByLabel('Current password').fill('browser-test-password-only')
      await page.getByLabel('New password', { exact: true }).fill(nextPassword)
      await page.getByLabel('Confirm new password').fill(nextPassword)
      await page.getByRole('button', { name: 'Save Password', exact: true }).click()
      await page.getByRole('dialog').getByRole('button', { name: 'Change Password', exact: true }).click()
    } else {
      await page.goto('/#/account')
      // Reproduce the CI race with a real signed-out /me response delivered only
      // after recovery succeeds. No fake API data or timing sleeps.
      let release, observed, delivered
      const held = new Promise(resolve => { release = resolve })
      const captured = new Promise(resolve => { observed = resolve })
      const finished = new Promise(resolve => { delivered = resolve })
      let capturedOnce = false
      const staleSession = async route => {
        const response = await fetchRoute(route)
        if (response.status() !== 401 || capturedOnce) { await route.fulfill({ response }); return }
        capturedOnce = true
        expect(response.status()).toBe(401)
        observed()
        await held
        await route.fulfill({ response })
        delivered()
      }
      // Arm before sign-out starts its anonymous refresh. A later focus can reuse
      // that in-flight request instead of making a new interceptable request.
      await page.route('**/me', staleSession)
      try {
        await page.getByRole('button', { name: 'Sign Out', exact: true }).click()
        await page.getByRole('dialog', { name: 'Sign out?' }).getByRole('button', { name: 'Sign Out' }).click()
        await expect(page.getByRole('heading', { name: 'Sign in', exact: true })).toBeVisible()
        await captured
        await page.getByLabel('Email', { exact: true }).fill(email)
        await page.getByRole('button', { name: 'Forgot password?', exact: true }).click()
        await page.getByRole('button', { name: 'Send recovery code', exact: true }).click()
        await expect(page.getByRole('heading', { name: 'Enter recovery code', exact: true })).toBeFocused()
        release()
        await finished
        await page.getByLabel('Recovery code').fill('654321')
      } finally { release(); await page.unroute('**/me', staleSession) }
      await page.getByLabel('New password', { exact: true }).fill(nextPassword)
      await page.getByLabel('Confirm new password').fill(nextPassword)
      await page.getByRole('button', { name: 'Reset Password', exact: true }).click()
    }
    await expect(page.getByRole('heading', { name: 'Sign in', exact: true })).toBeVisible()
    expect((await apiRequest(other, 'GET', '/me')).status()).toBe(401)
    expect((await apiRequest(other, 'GET', '/api/directory')).status()).toBe(401)
    await password(page, email, nextPassword)
    expect((await apiRequest(page, 'GET', '/api/directory')).status()).toBe(401)
    await mfa(page)
    await page.reload()
    expect((await read(page, '/me')).user.id).toBe(identity)
  } finally { await context.close() }
})

test('real directory pagination and Back survive reload but do not cross account boundaries', async ({ page }, info) => {
  await test.step('return from another tab to the original MFA prompt and verify once', async () => {
    await page.addInitScript(() => {
      const matchMedia = window.matchMedia.bind(window)
      window.matchMedia = query => {
        const result = matchMedia(query)
        if (query === '(display-mode: standalone)') Object.defineProperty(result, 'matches', { value: true })
        return result
      }
    })
    const authWrites = []
    const record = request => {
      const path = new URL(request.url()).pathname
      if (request.method() === 'POST' && path.startsWith('/auth/')) authWrites.push(path)
    }
    page.on('request', record)
    try {
      await password(page, account('authnav'))
      const code = page.getByLabel('Authenticator code')
      await expect(page.getByRole('heading', { name: 'Multi-factor authentication' })).toBeFocused()
      await expect(code).toBeVisible()
      expect(await page.evaluate(() => matchMedia('(display-mode: standalone)').matches)).toBe(true)
      const original = await code.elementHandle()
      const other = await page.context().newPage()
      try {
        await other.setContent('<title>Other tab</title><h1>Other tab</h1>')
        await other.bringToFront()
        await expect(other.getByRole('heading', { name: 'Other tab' })).toBeVisible()
        await page.bringToFront()
        await expect(code).toBeVisible()
        expect(await original.evaluate(node => node.isConnected)).toBe(true)
        await expect(page.getByLabel('Password', { exact: true })).toHaveCount(0)
        expect((await apiRequest(page, 'GET', '/me')).status()).toBe(401)
        expect(authWrites).toEqual(['/auth/sign-in'])
        await code.fill('123456')
        await page.getByRole('button', { name: 'Verify', exact: true }).click()
        await preparedDashboard(page)
        expect(authWrites).toEqual(['/auth/sign-in', '/auth/challenge'])
      } finally { await other.close() }
    } finally { page.off('request', record) }
  })
  const all = (await read(page, '/api/directory')).clients
  expect(all.filter(client => client.name.startsWith(info.project.name)).length).toBeGreaterThan(20)
  await page.goto('/#/clients')
  await expandFilters(page)
  await page.getByLabel('Search client', { exact: true }).fill(info.project.name)
  await page.getByRole('button', { name: 'Next', exact: true }).click()
  await expect(page.getByLabel('List pages')).toContainText('Page 2 of')
  const row = page.getByLabel('Client list', { exact: true }).getByRole('button', { name: /^View / }).first()
  const name = (await row.getAttribute('aria-label')).slice(5)
  expect(all.some(client => client.name === name)).toBe(true)
  const foreign = all.find(client => client.name === name)
  expect((await read(page, `/api/clients/${foreign.id}/deactivation`)).id).toBe(foreign.id)
  await row.click()
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible()
  await page.goBack()
  await expect(page.getByLabel('Search client', { exact: true })).toHaveValue(info.project.name)
  await expect(page.getByLabel('List pages')).toContainText('Page 2 of')
  await page.reload()
  await expect(page.getByLabel('Search client', { exact: true })).toHaveValue(info.project.name)
  await expect(page.getByLabel('List pages')).toContainText('Page 2 of')
  await page.goto('/#/account')
  await page.getByRole('button', { name: 'Sign Out', exact: true }).click()
  await page.getByRole('dialog', { name: 'Sign out?' }).getByRole('button', { name: 'Sign Out' }).click()
  await expect(page.getByRole('heading', { name: 'Sign in', exact: true })).toBeVisible()
  await signIn(page, 'trainer')
  await page.goto('/#/clients')
  await expect(page.getByLabel('Search client', { exact: true })).toHaveValue('')
  await expect(page.getByLabel('Client list', { exact: true }).getByRole('button', { name: /^View / })).toHaveCount(1)
  expect((await read(page, '/api/directory')).clients.map(client => client.name)).toEqual(['Browser Client'])
  expect((await apiRequest(page, 'GET', `/api/clients/${foreign.id}/deactivation`)).status()).toBe(403)
})
