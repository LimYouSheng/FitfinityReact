import { createHmac } from 'node:crypto'
import { apiRequest, test, expect, preparedDashboard, browserWorkerId } from './fixtures.js'

// Seed the separate daily-MFA database during worker setup, like the default application.
test.use({ browserDailyMfa: true })

function codeFor(secret, serverTime) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  const bits = [...secret].map(character => alphabet.indexOf(character).toString(2).padStart(5, '0')).join('')
  const key = Buffer.from(bits.match(/.{8}/g).map(byte => parseInt(byte, 2)))
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.parse(serverTime) / 30000)))
  const digest = createHmac('sha1', key).update(counter).digest()
  const offset = digest.at(-1) & 15
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1000000).padStart(6, '0')
}

test('daily enrollment gates real API reads and persists only after a valid authenticator code', async ({ browser }, info) => {
  // A separate real application/database uses the supported long-session configuration.
  const context = await browser.newContext({ ...info.project.use, baseURL: 'http://127.0.0.1:4180',
    extraHTTPHeaders: { 'X-Fitfinity-Browser-Worker': browserWorkerId(info), 'X-Fitfinity-Browser-Daily-Mfa': 'true' } })
  try {
    const page = await context.newPage()
    await page.goto('/')
    await page.getByLabel('Email', { exact: true }).fill('owner@example.test')
    await page.getByLabel('Password', { exact: true }).fill('browser-test-password-only')
    await page.getByRole('button', { name: 'Sign In', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Multi-factor authentication', exact: true })).toBeFocused()
    await page.getByLabel('Authenticator code').fill('123456')
    await page.getByRole('button', { name: 'Verify', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Set up daily authenticator' })
    await expect(dialog).toBeVisible()
    await expect(dialog.locator('form')).toHaveCSS('row-gap', '20px')
    const key = dialog.getByLabel('Authenticator setup key')
    await expect(key).toHaveValue(/^[A-Z2-7]{32}$/)
    const secret = await key.inputValue()
    expect((await apiRequest(page, 'GET', '/api/directory')).status()).toBe(423)
    const me = await (await apiRequest(page, 'GET', '/me')).json()
    expect(me.dailyMfa.state).toBe('enroll')
    expect(Date.parse(me.expiresAt) - Date.parse(me.dailyMfa.serverTime)).toBeGreaterThan(3649 * 86400000)
    const validWindow = [-30000, 0, 30000].map(offset => codeFor(secret, new Date(Date.parse(me.dailyMfa.serverTime) + offset).toISOString()))
    const invalid = ['000000', '111111', '222222', '333333'].find(code => !validWindow.includes(code))
    await dialog.getByLabel('Authenticator code').fill(invalid)
    await dialog.getByRole('button', { name: 'Verify', exact: true }).click()
    await expect(page.getByRole('alert')).toHaveText('Incorrect verification code. Try again.')
    expect((await apiRequest(page, 'GET', '/api/directory')).status()).toBe(423)
    const current = await (await apiRequest(page, 'GET', '/me')).json()
    // The verified workspace includes the inbox. Hold the post-MFA bundle, not the
    // earlier challenge, to prove the dashboard waits for its prepared data.
    let release
    const held = new Promise(resolve => { release = resolve })
    await page.route('**/api/portal/initial', async route => { await held; await route.continue() }, { times: 1 })
    const preparation = page.waitForRequest('**/api/portal/initial')
    const prepared = page.waitForResponse('**/api/portal/initial')
    try {
      await dialog.getByLabel('Authenticator code').fill(codeFor(secret, current.dailyMfa.serverTime))
      await dialog.getByRole('button', { name: 'Verify', exact: true }).click()
      await preparation
      await expect(dialog.getByText('Lifting the weights...', { exact: true })).toBeVisible()
      await expect(page.getByRole('group', { name: / Dashboard$/ })).toHaveCount(0)
    } finally { release() }
    const response = await prepared
    expect(response.status()).toBe(200)
    expect((await response.json()).inbox.items).toBeInstanceOf(Array)
    await preparedDashboard(page)
    await page.reload()
    await preparedDashboard(page)
    expect((await apiRequest(page, 'GET', '/api/directory')).status()).toBe(200)
    const verified = await (await apiRequest(page, 'GET', '/me')).json()
    expect(verified.dailyMfa.state).toBe('ready')
    expect(Date.parse(verified.dailyMfa.nextCheckAt) - Date.parse(verified.dailyMfa.serverTime)).toBeGreaterThan(23 * 3600000)
    expect(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).not.toContain(secret)
    await expect(page.getByLabel('Authenticator setup key')).toHaveCount(0)
  } finally { await context.close() }
})
