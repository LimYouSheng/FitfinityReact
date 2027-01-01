import { test as base, expect } from '@playwright/test'
import { API_BROWSER_PROJECTS } from '../scripts/verify-api-shards.mjs'
export { expect }

// A proposal is now reviewed inside its own message. Reopen the inbox after
// the other actor submits it, so a cached empty category cannot mask delivery.
export async function openApprovalMessage(page, actor, status = 'pending') {
  await page.goto('/#/messages')
  await page.reload()
  const inbox = page.getByLabel('Message list', { exact: true })
  const suffix = status === 'pending' ? 'awaiting review' : 'approved'
  const title = new RegExp('^.+ ' + suffix + ' · ' + actor.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$')
  const messages = inbox.getByRole('button', { name: new RegExp('^Open ' + title.source.slice(1)) })
  await expect(messages.first()).toBeVisible()
  const dialog = page.getByRole('dialog', { name: title })
  for (let i = 0; i < await messages.count(); i++) {
    await messages.nth(i).click()
    await expect(dialog.getByText(/ · (pending|approved|rejected|cancelled)$/)).toBeVisible()
    if (await dialog.getByText(`${actor} · ${status}`, { exact: true }).isVisible()) return
    await dialog.getByRole('button', { name: 'Close message' }).click()
    await expect(dialog).toHaveCount(0)
  }
  throw new Error(`No ${status} proposal found for ${actor}`)
}

/** Keep worker databases distinct when device partitions use separate Playwright processes. */
export function browserWorkerId(info) {
  const project = API_BROWSER_PROJECTS.indexOf(info.project.name)
  if (project < 0 || !Number.isInteger(info.workerIndex) || info.workerIndex < 0 || info.workerIndex >= 64) throw new Error('Invalid isolated browser worker')
  return String(info.workerIndex * API_BROWSER_PROJECTS.length + project)
}
export const test = base.extend({
  browserDailyMfa: [false, { scope: 'worker', option: true }],
  workerApplication: [async ({ playwright, browserDailyMfa }, use, info) => {
    // Real database migration/seeding belongs to worker setup, before scenario timing.
    // Existing workers remain responsive while this isolated application is created.
    const baseURL = info.project.use.baseURL
    if (baseURL !== 'http://127.0.0.1:4180') throw new Error('Only the isolated browser API is allowed')
    const context = await playwright.request.newContext({ baseURL,
      extraHTTPHeaders: { 'X-Fitfinity-Browser-Worker': browserWorkerId(info), ...(browserDailyMfa ? { 'X-Fitfinity-Browser-Daily-Mfa': 'true' } : {}) } })
    try {
      const response = await context.get('/auth/policy')
      expect(response.status()).toBe(200)
      expect((await response.json()).mfa.required).toBe(true)
    } finally { await context.dispose() }
    await use(true)
  }, { scope: 'worker', auto: true }],
  extraHTTPHeaders: async ({ extraHTTPHeaders }, use, info) => {
    await use({ ...extraHTTPHeaders, 'X-Fitfinity-Browser-Worker': browserWorkerId(info) })
  },
})

/** Fresh authentication context, retaining this worker's isolated real database. */
export function freshContext(browser, page) {
  return browser.newContext({ baseURL: new URL(page.url()).origin,
    extraHTTPHeaders: { 'X-Fitfinity-Browser-Worker': browserWorkerId(test.info()) } })
}

export async function signIn(page, role = 'owner', email = `${role}@example.test`, destination = '/') {
  await page.goto(destination)
  await page.getByLabel('Email', { exact: true }).fill(email)
  await page.getByLabel('Password', { exact: true }).fill('browser-test-password-only')
  const login = page.waitForResponse(response => response.url().endsWith('/auth/sign-in'))
  await page.getByRole('button', { name: 'Sign In', exact: true }).click()
  expect((await login).status()).toBe(200)
  // Finish the page's accessible stage-focus transition before entering the code.
  await expect(page.getByRole('heading', { name: 'Multi-factor authentication', exact: true })).toBeFocused()
  await page.getByLabel('Authenticator code').fill('123456')
  const challenge = page.waitForResponse(response => response.url().endsWith('/auth/challenge'))
  await page.getByRole('button', { name: 'Verify', exact: true }).click()
  expect((await challenge).status()).toBe(200)
  if (destination === '/') await preparedDashboard(page, role)
  else {
    await page.getByRole('button', { name: 'Home', exact: true }).waitFor({ state: 'visible' })
    await expect(page.locator('.account-loading')).toHaveCount(0)
  }
}

export async function signOut(page) {
  await page.getByRole('button', { name: 'Open profile menu', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Sign Out', exact: true }).click()
  await page.getByRole('dialog', { name: 'Sign out?', exact: true }).getByRole('button', { name: 'Sign Out', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Sign in', exact: true })).toBeVisible()
}

/** Initial preparation completes within the scenario's unchanged overall deadline. */
export async function preparedDashboard(page, role = 'owner') {
  const dashboard = page.getByRole('group', { name: `${role[0].toUpperCase()}${role.slice(1)} Dashboard`, exact: true })
  const heading = dashboard.getByRole('heading', { level: 1, name: /^Welcome back, .+/ })
  await heading.waitFor({ state: 'visible' })
  await expect(heading).toBeVisible()
  await expect(page.locator('.account-loading')).toHaveCount(0)
}

/** Direct fixture requests share browser cookies but must not retain idle sockets. */
export function apiRequest(page, method, path, options = {}) {
  const headers = Object.fromEntries(Object.entries(options.headers ?? {}).filter(([name]) => name.toLowerCase() !== 'connection'))
  return page.request.fetch(path, { ...options, method, headers: { ...headers, Connection: 'close' } })
}

export async function read(page, path) {
  const response = await apiRequest(page, 'GET', path)
  expect(response.status()).toBe(200)
  return response.json()
}

/** Open the shared responsive profile menu without forcing hidden controls. */
export async function profileAction(page, name) {
  const menu = page.locator('details.profile-menu')
  await expect(menu).toBeVisible()
  if (await menu.locator('summary').isVisible() && await menu.getAttribute('open') === null) await menu.locator('summary').click()
  await menu.getByRole('button', { name, exact: true }).click()
}

export async function confirm(page, action) {
  await page.getByRole('button', { name: action, exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: action.startsWith('Deactivate ') ? action : 'Confirm', exact: true }).click()
}

export async function post(page, path, data, key = crypto.randomUUID()) {
  const session = await read(page, '/auth/session')
  return apiRequest(page, 'POST', path, { data, headers: {
    Origin: new URL(page.url()).origin,
    'X-CSRF-Token': session.csrfToken,
    'Idempotency-Key': key,
  } })
}

/** Choose a seeded real identity with a scenario-specific authentication budget. */
export function account(scope, role = 'owner') {
  return `${test.info().project.name}-${scope}-${role}@example.test`
}

/** Intercepted real requests must not leave pooled sockets for later assertions. */
export async function fetchRoute(route, options = {}) {
  const response = await route.fetch({ ...options,
    headers: { ...route.request().headers(), ...options.headers, connection: 'close' },
  })
  expect(response.headers().connection).toBe('close')
  return response
}

export async function watchPlaceholders(page) {
  // Catch even short-lived placeholders that disappear before the heading assertion.
  await page.evaluate(() => {
    window.flash = []
    if (window.watchingPlaceholders) return
    window.watchingPlaceholders = true
    new MutationObserver(() => {
      const labels = [...document.querySelectorAll('.resource-loading-bar,.account-loading,.resource-spinner,.loading-indicator,.saving-spinner,.resource-loading,.page-loading-overlay')]
        .filter(node => node.getClientRects().length)
      if (labels.length) window.flash.push([location.hash, labels.length])
    }).observe(document.body, { subtree: true, childList: true, attributes: true })
  })
}

// Hold just the relevant GET while the app comes back. Exercise the
// real response and fail on a loader even if it vanishes before the assertion.
export async function checkQuietReturn(page, path, whileHeld, { reconnect = false, whileOffline } = {}) {
  const target = url => url.pathname === path
  const gate = Promise.withResolvers()
  const request = page.waitForRequest(req => req.method() === 'GET' && target(new URL(req.url())))
  const routeRead = async route => {
    if (route.request().method() === 'GET') await gate.promise
    await route.continue()
  }
  await page.route(target, routeRead)
  try {
    await watchPlaceholders(page)
    if (whileOffline) {
      await page.context().setOffline(true)
      try {
        await expect(page.getByRole('status', { name: 'No connection', exact: true })).toBeVisible()
        await whileOffline()
      } finally {
        await page.context().setOffline(false)
      }
    } else if (reconnect) {
      await page.evaluate(() => window.dispatchEvent(new Event('offline')))
      await expect(page.getByRole('status', { name: 'No connection', exact: true })).toBeVisible()
      await page.evaluate(() => window.dispatchEvent(new Event('online')))
    } else await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { value: true, configurable: true })
      document.dispatchEvent(new Event('visibilitychange'))
      delete document.hidden
      document.dispatchEvent(new Event('visibilitychange'))
      window.dispatchEvent(new Event('focus'))
    })
    const pending = await request
    await whileHeld()
    expect(await page.evaluate(() => window.flash)).toEqual([])
    gate.resolve()
    const response = await pending.response()
    expect(response?.status()).toBe(200)
    await response.finished()
    expect(await page.evaluate(() => window.flash)).toEqual([])
  } finally {
    gate.resolve()
    await page.unroute(target, routeRead)
  }
}

// A recovered write can clear its warning before the returning client view
// finishes checking access. Observe the real reads before the next action.
export async function focusClientProfile(page, clientId) {
  const [identity, access, profile] = await Promise.all([
    page.waitForResponse(response => new URL(response.url()).pathname === '/me'),
    page.waitForResponse(response => new URL(response.url()).pathname === '/api/portal/context'),
    page.waitForResponse(response => {
      const url = new URL(response.url())
      return url.pathname === '/api/portal/directory' && url.searchParams.get('resource') === 'clients' &&
        url.searchParams.get('subject') === clientId
    }),
    page.evaluate(() => window.dispatchEvent(new Event('focus'))),
  ])
  for (const response of [identity, access, profile]) {
    expect(response.status()).toBe(200)
    await response.finished()
  }
}

/** Exercise the approved five-minute detail freshness boundary without sleeping. */
export async function staleFocus(page) {
  await page.clock.setFixedTime(new Date(await page.evaluate(() => Date.now()) + 301000))
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
}

export function sessionView(raw, id) {
  const url = new URL(raw)
  return url.pathname === '/api/portal/view' && url.searchParams.get('view') === 'session' && url.searchParams.get('subject') === id
}
