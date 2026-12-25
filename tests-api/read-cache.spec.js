import { test, expect, signIn, account } from './fixtures.js'

for (const group of ['own profile', 'Overview', 'Package', 'Progress', 'Session History', 'Upcoming Sessions', 'trainers and sessions']) test(`login prepares ${group} and navigation has no shimmer, repeat reads or document reloads`, async ({ page }, info) => {
  const reads = [], documents = []
  const firstPages = {}, responses = [], errors = []
  const completedDetails = new Set()
  const tabSessions = new Set()
  page.on('requestfinished', request => {
    const url = new URL(request.url())
    if (url.pathname === '/api/portal/view' && url.searchParams.get('view') === 'session') completedDetails.add(url.searchParams.get('subject'))
  })
  page.on('pageerror', error => errors.push(error.message))
  page.on('request', request => {
    const url = new URL(request.url())
    if (request.resourceType() === 'document') documents.push(url.pathname)
    if (request.method() === 'GET' && (url.pathname.startsWith('/api/') || ['/me', '/auth/email-change'].includes(url.pathname))) reads.push(url.pathname + url.search)
  })
  page.on('response', response => {
    const url = new URL(response.url())
    if (response.ok() && url.pathname === '/api/portal/initial') responses.push(response.json())
  })
  await signIn(page, 'owner', account('readcache'))
  expect(responses).toHaveLength(1)
  const [prepared] = await Promise.all(responses)
  expect(prepared.profile.id).toBe(prepared.context.identity.user.id)
  expect(prepared.email).toHaveProperty('change')
  expect(prepared.content.items).toBeInstanceOf(Array)
  expect(prepared.weeks).toHaveLength(4)
  for (const resource of ['clients', 'trainers', 'sessions']) firstPages[resource] = prepared[resource].value[resource]
  for (const resource of ['clients', 'trainers']) expect(prepared[resource].prepared.map(row => row.profile.subject)).toEqual(firstPages[resource].map(item => item.id))
  for (const client of prepared.clients.prepared) {
    expect(client.sessions.map(page => page.period)).toEqual(['history', 'upcoming'])
    const period = ({ 'Session History': 'history', 'Upcoming Sessions': 'upcoming' })[group]
    for (const list of client.sessions) if (period === list.period) for (const session of list.value.sessions) tabSessions.add(session.id)
  }
  expect(prepared.sessions.details.map(row => row.subject)).toEqual(firstPages.sessions.map(item => item.id))
  const initialDetails = new Set(prepared.sessions.details.map(row => row.subject))
  for (const id of initialDetails) completedDetails.add(id)
  const initial = [...reads]
  expect(initial).toEqual(['/me', '/api/portal/initial'])
  expect(initial).not.toContain('/api/directory')
  expect(initial).not.toContain('/api/exercise-library')
  expect(initial.some(path => path.startsWith('/api/staff/admins/'))).toBe(false)
  expect(initial.some(path => path.startsWith('/api/portal/catalogue/packages?') && new URLSearchParams(path.split('?')[1]).has('subject'))).toBe(false)
  const documentCount = documents.length
  await page.evaluate(() => {
    window.cacheViewShimmers = []
    new MutationObserver(() => {
      const labels = [...document.querySelectorAll('.resource-loading')].filter(node => node.getClientRects().length).map(node => node.textContent.trim())
      if (labels.length) window.cacheViewShimmers.push({ path: location.hash, labels })
    }).observe(document.body, { subtree: true, childList: true, attributes: true })
  })
  if (group === 'own profile') for (let visit = 0; visit < 2; visit++) {
    await page.getByRole('button', { name: 'Open profile menu', exact: true }).click()
    await page.getByRole('menuitem', { name: 'My Profile', exact: true }).click()
    await expect(page.getByRole('region', { name: 'Owner login email' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Edit', exact: true })).toBeEnabled()
    await page.getByRole('button', { name: 'Home', exact: true }).click()
    await expect(page.getByRole('group', { name: 'Owner Dashboard', exact: true }).getByRole('heading', { name: /^Welcome back, .+/ })).toBeVisible()
  }
  expect(firstPages.clients.length).toBeGreaterThan(0)
  expect(firstPages.trainers.length).toBeGreaterThan(0)
  expect(firstPages.sessions.length).toBeGreaterThan(0)
  const settle = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  const openClientTab = async client => {
    await page.evaluate(id => { location.hash = `/clients/${id}` }, client.id)
    await expect(page.getByRole('heading', { name: client.name, exact: true })).toBeVisible()
    for (const tab of [group]) {
      const menu = page.locator('.profile-menu > summary')
      if (await menu.isVisible()) await menu.click()
      await page.locator('.profile-tabs').getByRole('button', { name: tab, exact: true }).click()
      await settle()
      await expect(page.locator('.resource-loading-bar:visible')).toHaveCount(0)
    }
  }
  if (!['own profile', 'trainers and sessions'].includes(group)) for (const client of firstPages.clients) await openClientTab(client)
  if (group === 'trainers and sessions') for (const trainer of firstPages.trainers) {
    await page.evaluate(id => { location.hash = `/trainers/${id}` }, trainer.id)
    await expect(page.getByRole('heading', { name: trainer.name, exact: true })).toBeVisible()
    await settle()
  }
  if (group === 'trainers and sessions') for (const session of firstPages.sessions) {
    await page.evaluate(id => { location.hash = `/sessions/${id}` }, session.id)
    await expect(page.getByRole('heading', { name: 'Session Overview', exact: true })).toBeVisible()
    await settle()
  }
  expect(await page.evaluate(() => window.cacheViewShimmers)).toEqual([])
  expect(errors).toEqual([])
  if (['Session History', 'Upcoming Sessions'].includes(group)) {
    // Opening a retained session list prepares only its not-yet-prepared children.
    // Every initial display read must still be reused, and each new detail is read once.
    await expect.poll(() => [...tabSessions].every(id => completedDetails.has(id))).toBe(true)
    const expectedDetails = [...tabSessions].filter(id => !initialDetails.has(id)).map(id => `/api/portal/view?subject=${encodeURIComponent(id)}&view=session`).filter(path => !initial.includes(path))
    expect(reads.slice(initial.length).sort()).toEqual(expectedDetails.sort())
    const preparedReads = [...reads]
    for (const client of firstPages.clients) await openClientTab(client)
    expect(reads).toEqual(preparedReads)
    expect(await page.evaluate(() => window.cacheViewShimmers)).toEqual([])
  } else expect(reads).toEqual(initial)
  expect(documents).toHaveLength(documentCount)
  await info.attach('cold-login-and-revisit-reads', { body: JSON.stringify({ initial, afterRevisits: reads, documentCount }, null, 2), contentType: 'application/json' })
  if (group === 'trainers and sessions') {
    await page.evaluate(() => { location.hash = '/sessions' })
    await expect(page.getByRole('heading', { name: 'Sessions', exact: true })).toBeVisible()
    const beforePage = new Set(completedDetails)
    const secondPage = page.waitForResponse(response => {
      const url = new URL(response.url())
      return url.pathname === '/api/portal/sessions' && url.searchParams.get('page') === '2' && !url.searchParams.has('client') && response.ok()
    })
    await page.getByRole('button', { name: 'Next', exact: true }).click()
    const payload = await (await secondPage).json()
    expect(payload.page).toBe(2)
    const records = payload.value.sessions
    expect(records.length).toBeGreaterThan(0)
    expect(records.some(record => !beforePage.has(record.id))).toBe(true)
    expect(payload.details.map(row => row.subject)).toEqual(records.map(row => row.id))
    expect(reads.slice(initial.length)).toEqual([new URL((await secondPage).url()).pathname + new URL((await secondPage).url()).search])
    await settle()
    const preparedReads = [...reads]
    await page.evaluate(() => { window.cacheViewShimmers = [] })
    for (const record of records) {
      await page.evaluate(id => { location.hash = `/sessions/${id}` }, record.id)
      await expect(page.getByRole('heading', { name: 'Session Overview', exact: true })).toBeVisible()
      await settle()
      await expect(page.locator('.resource-loading-bar:visible')).toHaveCount(0)
    }
    await page.evaluate(() => { location.hash = '/sessions' })
    await expect(page.getByRole('navigation', { name: 'List pages' })).toContainText('Page 1 of')
    await page.getByRole('button', { name: 'Next', exact: true }).click()
    await page.getByRole('button', { name: 'Previous', exact: true }).click()
    await page.getByRole('button', { name: 'Next', exact: true }).click()
    await settle()
    expect(await page.evaluate(() => window.cacheViewShimmers)).toEqual([])
    expect(reads).toEqual(preparedReads)
    expect(documents).toHaveLength(documentCount)
    expect(errors).toEqual([])
    await info.attach('next-page-preparation-and-revisits', { body: JSON.stringify({ records: records.map(record => record.id), preparedReads, afterRevisits: reads }, null, 2), contentType: 'application/json' })
  }
})

test('Trainer update reload prepares the first views before returning from Account to Dashboard', async ({ page }) => {
  await signIn(page, 'trainer')
  await page.goto('/#/account')
  await expect(page.getByRole('heading', { name: 'Browser Trainer', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Check for updates' })).toHaveCount(0)
  await expect(page).toHaveURL(/#\/account$/)
  const reads = []
  page.on('request', request => {
    const path = new URL(request.url()).pathname
    if (path.startsWith('/api/') || ['/me', '/auth/email-change'].includes(path)) reads.push(path)
  })
  // Old clients reload the Account URL without adding any new history flag.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'standalone', { value: true, configurable: true })
    sessionStorage.setItem('fitfinity.pwa-hidden-at', String(Date.now() - 31 * 60000))
  })
  const initial = page.waitForResponse(response => new URL(response.url()).pathname === '/api/portal/initial')
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Welcome back, Browser Trainer', exact: true })).toBeVisible()
  expect(reads).toEqual(['/me', '/api/portal/initial'])
  const prepared = await (await initial).json()
  expect(prepared.context.identity.user.role).toBe('trainer')
  expect(prepared.weeks).toHaveLength(4)
  expect(prepared.inbox.items).toBeInstanceOf(Array)
  expect(prepared.clients.prepared.length).toBeGreaterThan(0)
  expect(prepared.sessions.details.length).toBeGreaterThan(0)
  await page.evaluate(() => {
    window.updateShimmers = []
    new MutationObserver(() => {
      if (document.querySelector('.resource-loading-bar,.account-loading')) window.updateShimmers.push([location.hash, document.querySelector('h1,h2')?.innerText, document.querySelector('.loading-status-text')?.textContent])
    }).observe(document.body, { subtree: true, childList: true })
  })
  const client = prepared.clients.value.clients[0]
  for (let visit = 0; visit < 2; visit++) {
    for (const [path, title] of [
      ['messages', 'Messages'], ['clients', 'Clients'], ['clients/' + client.id, client.name],
      ['sessions', 'Sessions'], ['sessions/' + prepared.sessions.details[0].subject, 'Session Overview'],
      ['my-profile', prepared.context.identity.user.name],
    ]) {
      await page.goto('/#/' + path)
      await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible()
    }
  }
  expect(await page.evaluate(() => window.updateShimmers)).toEqual([])
  expect(reads).toEqual(['/me', '/api/portal/initial'])
  // Only the current month is in scope for login preparation.
  const history = page.waitForResponse(response => new URL(response.url()).pathname === '/api/portal/remuneration-cycles')
  await page.goto('/#/remuneration')
  await expect(page.getByRole('button', { name: 'View pay cycle ' + prepared.pay.cycle.key })).toBeVisible()
  expect((await history).ok()).toBe(true)
  expect(await page.evaluate(() => window.updateShimmers)).toEqual([])
  expect(reads.slice(2)).toEqual(['/api/portal/remuneration-cycles'])
})
