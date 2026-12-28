import { account, test, expect, signIn, watchPlaceholders, checkQuietReturn } from './fixtures.js'

// The restart matrix signs in seven times per role. Keep those real sign-ins
// separate from other scenarios that use the default staff accounts.
const returnAccount = role => role === 'owner' ? account('returncheck') : `${test.info().project.name}-returncheck@example.test`

const standalone = page => page.addInitScript(() => {
  Object.defineProperty(navigator, 'standalone', { value: true })
})

function preparedViews(prepared, role) {
  const client = prepared.clients.value.clients[0]
  return [
    ['messages', 'Messages'],
    ['clients', 'Clients'],
    ['clients/' + client.id, client.name],
    ['sessions', 'Sessions'],
    ['sessions/' + prepared.sessions.details[0].subject, 'Session Overview'],
    role === 'owner' ? ['owner-profile', prepared.profile.name] : ['my-profile', prepared.trainers.value.trainers.find(row => row.id === prepared.context.identity.user.trainerId).name],
  ]
}

// Exercise a quick visit even when a busy runner takes longer than the Owner's
// 500 ms PDF toolbar dwell. records.spec.js tests the sustained visit and ZIP.
async function startTour(page) {
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now()) + 1000))
}

async function visitPreparedView(page, path, title) {
  await page.goto('/#/' + path)
  await expect(page.getByRole('heading', { name: title, exact: true }).first()).toBeVisible()
  await page.clock.runFor(64) // Four animation frames, independent of host speed.
}

async function returnAfter(page, elapsed) {
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await page.clock.fastForward(elapsed)
  const verified = page.waitForResponse(response => response.url().endsWith('/me'))
  await page.evaluate(() => {
    delete document.hidden
    document.dispatchEvent(new Event('visibilitychange'))
    window.dispatchEvent(new Event('focus'))
  })
  await (await verified).finished()
}

async function checkPayReturn(page, key, role) {
  const history = page.waitForResponse(response => response.url().includes('/api/portal/remuneration-cycles'))
  await page.goto('/#/remuneration')
  await (await history).finished()
  const cycle = page.getByRole('button', { name: 'View pay cycle ' + key })
  const payReads = []
  page.on('request', request => {
    if (request.url().includes('/remuneration')) payReads.push(new URL(request.url()).pathname)
  })
  async function quickReturn(control) {
    await expect(control).toBeEnabled()
    await page.evaluate(() => window.flash.splice(0))
    payReads.length = 0
    await returnAfter(page, 1000)
    await page.clock.runFor(64)
    await expect(control).toBeEnabled()
    expect(payReads).toEqual([])
    expect(await page.evaluate(() => window.flash.splice(0))).toEqual([])
  }
  await quickReturn(cycle)
  await cycle.click()
  const group = page.locator('.pay-group').first()
  await expect(group).toBeEnabled()
  await group.click()
  await quickReturn(group)
  await expect(group).toHaveAttribute('aria-expanded', 'true')
  if (role === 'owner') {
    await page.locator('.remuneration-trainer-row').first().getByRole('button').click()
    await quickReturn(page.getByRole('button', { name: /^Not completed/ }))
  }
}

for (const role of ['trainer', 'owner']) test(role + ' cached views survive foreground return', async ({ page }) => {
  await page.clock.install()
  await standalone(page)
  const initial = page.waitForResponse(response => response.url().endsWith('/api/portal/initial'))
  await signIn(page, role, returnAccount(role))
  const prepared = await (await initial).json()
  const paths = preparedViews(prepared, role)
  await startTour(page)
  const reads = []
  page.on('request', request => reads.push(new URL(request.url()).pathname))
  await watchPlaceholders(page)
  for (const elapsed of [0, 1000, 370000]) {
    if (elapsed) await returnAfter(page, elapsed)
    for (const [path, title] of paths) await visitPreparedView(page, path, title)
    if (elapsed < 120000) expect(reads.splice(0)).toEqual(elapsed ? ['/me'] : [])
    else expect(reads).toContain('/api/portal/context')
    expect.soft(await page.evaluate(() => window.flash.splice(0))).toEqual([])
  }
  await checkPayReturn(page, prepared.pay.cycle.key, role)
  if (role === 'trainer') {
    await visitPreparedView(page, 'clients', 'Clients')
    const client = page.locator('.client-compact-grid .compact-primary').first()
    const name = prepared.clients.value.clients[0].name
    await expect(client).toHaveText(name)
    await checkQuietReturn(page, '/api/portal/directory', async () => {
      await expect(client).toBeVisible()
      await expect(client).toHaveText(name)
    }, { reconnect: true })
    await expect(page.getByRole('status', { name: 'No connection', exact: true })).toHaveCount(0)
    await page.clock.runFor(64)
    await expect(client).toHaveText(name)
    expect(await page.evaluate(() => window.flash)).toEqual([])
  }
})

// A discarded app can restart at any of its prepared routes. Exercise each
// entry as a new document, then visit every other prepared view in that app.
for (const role of ['trainer', 'owner']) {
  const routes = ['messages', 'clients', 'client details', 'sessions', 'session details', 'profile']
  for (const [index, route] of routes.entries()) test(`${role} standalone restore at ${route} prepares every first view`, async ({ page }) => {
    await page.clock.install()
    await standalone(page)
    const initial = page.waitForResponse(response => response.url().endsWith('/api/portal/initial'))
    await signIn(page, role, returnAccount(role))
    const paths = preparedViews(await (await initial).json(), role)
    const [path, title] = paths[index]
    await startTour(page)
    await page.goto('about:blank')
    const reads = []
    page.on('request', request => {
      const pathname = new URL(request.url()).pathname
      if (pathname.startsWith('/api/')) reads.push(pathname)
    })
    await page.goto('/#/' + path)
    await expect(page.getByRole('heading', { name: title, exact: true }).first()).toBeVisible()
    await expect(page.locator('.resource-loading-bar,.account-loading')).toHaveCount(0)
    await watchPlaceholders(page)
    for (const [next, heading] of [...paths.slice(index + 1), ...paths.slice(0, index + 1)]) await visitPreparedView(page, next, heading)
    expect(await page.evaluate(() => window.flash)).toEqual([])
    expect(reads).toEqual(['/api/portal/initial'])
  })
}
