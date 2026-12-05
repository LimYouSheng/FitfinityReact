import { test, expect, signIn, account } from './fixtures.js'

for (const group of ['own profile', 'Overview', 'Package', 'Progress', 'Session History', 'Upcoming Sessions', 'trainers and sessions']) test(`login prepares ${group} and navigation has no shimmer, repeat reads or document reloads`, async ({ page }, info) => {
  const reads = [], documents = []
  let warmedContent = false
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
    if (url.pathname === '/api/portal/content' && response.ok()) warmedContent = true
    if (response.ok() && url.pathname === '/api/portal/directory' && !url.searchParams.has('subject') && !url.searchParams.has('trainer')) responses.push(response.json().then(value => { firstPages[value.resource] = value.value[value.resource] }))
    if (response.ok() && url.pathname === '/api/portal/sessions' && !url.searchParams.has('client')) responses.push(response.json().then(value => { firstPages.sessions = value.value.sessions }))
    if (response.ok() && url.pathname === '/api/portal/sessions' && url.searchParams.has('client') && url.searchParams.get('period') === ({ 'Session History': 'history', 'Upcoming Sessions': 'upcoming' })[group]) responses.push(response.json().then(value => { for (const session of value.value.sessions) tabSessions.add(session.id) }))
  })
  await signIn(page, 'owner', account('ownerprofile'))
  await expect.poll(() => warmedContent).toBe(true)
  await Promise.all(responses)
  const initial = [...reads]
  expect(initial.filter(path => path === '/api/owner-profile')).toHaveLength(1)
  expect(initial.filter(path => path === '/auth/email-change')).toHaveLength(1)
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
    await expect(page.getByRole('heading', { name: 'Owner Dashboard', exact: true })).toBeVisible()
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
    const expectedDetails = [...tabSessions].map(id => `/api/portal/view?subject=${encodeURIComponent(id)}&view=session`).filter(path => !initial.includes(path))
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
    await expect.poll(() => records.every(record => completedDetails.has(record.id))).toBe(true)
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
