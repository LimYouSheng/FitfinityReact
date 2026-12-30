import { fetchRoute, profileAction, test, expect, preparedDashboard, signIn, signOut, read, account, freshContext } from './fixtures.js'

/** The overview owns Remarks. Wait for the active client’s notes before editing. */
async function openNotesEditor(page, panel) {
  await expect(panel.getByRole('button', { name: 'Edit', exact: true })).toBeEnabled()
  await panel.getByRole('button', { name: 'Edit', exact: true }).click()
  await expect(page.getByRole('textbox', { name: 'Remarks', exact: true })).toBeEditable()
}

/** Real notes workflow, with connectivity loss rather than substituted API responses. */
async function notesPage(page, info, purpose = 'contacts') {
  await signIn(page, 'owner', account(purpose))
  const client = (await read(page, '/api/directory')).clients.find(row => row.name === `${info.project.name} ${purpose}`)
  await page.goto(`/#/clients/${client.id}`)
  const panel = page.locator('.panel').filter({ has: page.getByRole('heading', { name: 'Remarks', exact: true }) })
  await openNotesEditor(page, panel)
  return { client, panel }
}

test('offline notes retain the original draft through navigation recovery, persist once and clear the connection warning', async ({ page, context, browser }, info) => {
  const { client, panel } = await notesPage(page, info)
  const value = `Recovered private draft ${info.project.name}`
  await page.getByRole('textbox', { name: 'Remarks', exact: true }).fill(value)
  await panel.getByRole('button', { name: 'Save', exact: true }).click()
  await context.setOffline(true)
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true }).click()
  // Returning while offline must preserve the mounted editor and its reviewed draft.
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.getByRole('status', { name: 'No connection', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Open profile menu', exact: true }).click()
  const menu = page.getByRole('menu', { name: 'Profile menu', exact: true })
  await expect(menu).toBeVisible()
  const menuBox = await menu.boundingBox()
  expect(menuBox.width).toBeGreaterThanOrEqual(220)
  expect(menuBox.x).toBeGreaterThanOrEqual(0)
  expect(menuBox.x + menuBox.width).toBeLessThanOrEqual(page.viewportSize().width)
  await expect(menu.getByRole('menuitem', { name: 'Change Password', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Open profile menu', exact: true }).click()

  await expect(page.getByRole('textbox', { name: 'Remarks', exact: true })).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Remarks', exact: true })).toHaveValue(value)
  await expect(page.locator('.account-loading,.page-loading-overlay')).toHaveCount(0)
  await context.setOffline(false)
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('fitfinity:navigation', { detail: { path: location.hash } })))
  await expect(page.getByRole('status', { name: 'No connection', exact: true })).toHaveCount(0)
  await expect(page.getByRole('textbox', { name: 'Remarks', exact: true })).toBeEditable()
  await expect(page.getByRole('textbox', { name: 'Remarks', exact: true })).toHaveValue(value)
  await panel.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true }).click()
  await expect(panel.getByRole('button', { name: 'Edit', exact: true })).toBeVisible()
  const saved = await read(page, `/api/clients/${client.id}/notes`)
  expect(saved.remarks).toBe(value)
  expect(saved.version).toBe(client.version + 1)
  const fresh = await freshContext(browser, page)
  try {
    const next = await fresh.newPage()
    await signIn(next, 'owner', account('contacts'))
    await next.goto(`/#/clients/${client.id}`)
    await expect(next.getByText(value, { exact: true })).toBeVisible()
  } finally { await fresh.close() }
})

test('an outage draft cannot cross a verified account change', async ({ page, context }, info) => {
  const { client, panel } = await notesPage(page, info)
  await page.getByRole('textbox', { name: 'Remarks', exact: true }).fill('Must not appear for Admin')
  await context.setOffline(true)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.getByRole('status', { name: 'No connection', exact: true })).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Remarks', exact: true })).toHaveValue('Must not appear for Admin')
  await expect(page.locator('.account-loading,.page-loading-overlay')).toHaveCount(0)
  await context.setOffline(false)
  const another = await context.newPage()
  await another.goto('/')
  await signOut(another)
  await signIn(another, 'admin')
  await another.close()
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('fitfinity:navigation', { detail: { path: location.hash } })))
  await expect(page.getByRole('heading', { name: 'Welcome back, Browser Admin', exact: true })).toBeVisible()
  await page.goto(`/#/clients/${client.id}`)
  await openNotesEditor(page, panel)
  await expect(page.getByRole('textbox', { name: 'Remarks', exact: true })).not.toHaveValue('Must not appear for Admin')
  await expect(page.getByText('Your unsaved draft is available. Choose Edit to resume it.', { exact: true })).toHaveCount(0)
})

test('notes navigation refreshes stale directory authority after another device saves', async ({ page, context }, info) => {
  const profiles = new Map()
  const capture = response => {
    const url = new URL(response.url())
    if (url.pathname === '/api/portal/directory' && url.searchParams.get('resource') === 'clients' && url.searchParams.has('subject') && response.ok()) profiles.set(url.searchParams.get('subject'), response)
  }
  page.on('response', capture)
  const { client, panel } = await notesPage(page, info)
  await panel.getByRole('button', { name: 'Cancel', exact: true }).click()
  await page.getByRole('button', { name: 'Home', exact: true }).click()
  page.off('response', capture)
  // Login warms other records too; retain the response for this exact client.
  expect(profiles.has(client.id)).toBe(true)
  const staleDirectory = await profiles.get(client.id).json()
  const another = await context.newPage()
  try {
    await another.goto(`/#/clients/${client.id}`)
    const notes = another.locator('.panel').filter({ has: another.getByRole('heading', { name: 'Remarks', exact: true }) })
    await openNotesEditor(another, notes)
    const value = `Other device revision ${info.project.name}`
    await another.getByRole('textbox', { name: 'Remarks', exact: true }).fill(value)
    await notes.getByRole('button', { name: 'Save', exact: true }).click()
    await another.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true }).click()
    await notes.getByRole('button', { name: 'Edit', exact: true }).waitFor()
    // Start cold against an earlier scoped record and newer notes from another device.
    const stalePath = url => url.pathname === '/api/portal/directory' && url.searchParams.get('subject') === client.id
    await page.route(stalePath, route => route.fulfill({ json: staleDirectory }))
    let releaseNotes
    const heldNotes = new Promise(resolve => { releaseNotes = resolve })
    await page.route(`**/api/clients/${client.id}/notes`, async route => {
      const response = await fetchRoute(route)
      await heldNotes
      await route.fulfill({ response })
    })
    await page.goto(`/#/clients/${client.id}`)
    await page.reload()
    await expect(page.locator('.profile-tabs').getByRole('button', { name: 'Health & Assessments', exact: true, includeHidden: true })).toHaveCount(1)
    for (const title of ['General Information', 'Health / Limitation Notes', 'Remarks']) {
      await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible()
    }
    // The real profile remains mounted. Only unavailable note values shimmer;
    // the pending notes must not enable an edit against an unreviewed version.
    await expect(panel.getByRole('status')).toHaveText('Loading remarks…')
    await expect(panel.getByRole('button', { name: 'Edit', exact: true })).toBeDisabled()
    await expect(page.locator('.resource-scaffold')).toHaveCount(0)
    const shimmer = await panel.locator('.resource-loading-bar').first().evaluate(bar => {
      const animation = bar.getAnimations({ subtree: true }).find(item => item.animationName === 'resource-shimmer')
      if (!animation) throw new Error('Resource shimmer animation is missing')
      const duration = animation.effect.getTiming().duration
      animation.pause()
      const positions = [0, .25, .5, .75, .999].map(fraction => {
        animation.currentTime = duration * fraction
        return new DOMMatrix(getComputedStyle(bar, '::after').transform).m41
      })
      animation.play()
      return { positions, width: bar.getBoundingClientRect().width, opacity: getComputedStyle(bar).opacity }
    })
    expect(shimmer.opacity).toBe('1')
    expect(shimmer.positions[0]).toBeCloseTo(-shimmer.width, 0)
    for (let index = 1; index < shimmer.positions.length; index++) expect(shimmer.positions[index]).toBeGreaterThan(shimmer.positions[index - 1])
    expect(shimmer.positions.at(-1)).toBeGreaterThan(shimmer.width * .99)

    // The mismatched notes must trigger a new authorised directory read
    // without navigation or any attempt to write the user's data.
    await page.unroute(stalePath)
    const freshProfile = page.waitForResponse(response => stalePath(new URL(response.url())) && response.ok())
    releaseNotes()
    await freshProfile
    await expect(panel.getByText(value, { exact: true })).toBeVisible()
    expect((await read(page, `/api/clients/${client.id}/notes`)).version).toBe(client.version + 1)
    await openNotesEditor(page, panel)
    await page.getByRole('textbox', { name: 'Remarks', exact: true }).fill('Unsaved after refreshed review')
    const refreshed = page.waitForResponse(response => new URL(response.url()).pathname === '/me')
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await refreshed
    await expect(page.getByRole('textbox', { name: 'Remarks', exact: true })).toHaveValue('Unsaved after refreshed review')
  } finally { await another.close() }
})

test('an active notes draft survives a concurrent directory version and still rejects a stale write', async ({ page, context }, info) => {
  const { client, panel } = await notesPage(page, info, 'notes-stale')
  const draft = `Preserved draft ${info.project.name}`
  await page.getByRole('textbox', { name: 'Remarks', exact: true }).fill(draft)
  const another = await context.newPage()
  try {
    await another.goto(`/#/clients/${client.id}`)
    const otherPanel = another.locator('.panel').filter({ has: another.getByRole('heading', { name: 'Remarks', exact: true }) })
    await openNotesEditor(another, otherPanel)
    await another.getByRole('textbox', { name: 'Remarks', exact: true }).fill('Concurrent committed value')
    await otherPanel.getByRole('button', { name: 'Save', exact: true }).click()
    await another.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true }).click()
    await expect(otherPanel.getByRole('button', { name: 'Edit', exact: true })).toBeVisible()
    // Login can finish while the profile is still checking access. Wait for the
    // exact client and return context before trying the original draft.
    const [identity, access, profile] = await Promise.all([
      page.waitForResponse(response => new URL(response.url()).pathname === '/me'),
      page.waitForResponse(response => new URL(response.url()).pathname === '/api/portal/context'),
      page.waitForResponse(response => {
        const url = new URL(response.url())
        return url.pathname === '/api/portal/directory' && url.searchParams.get('resource') === 'clients' &&
          url.searchParams.get('subject') === client.id
      }),
      page.evaluate(() => window.dispatchEvent(new Event('focus'))),
    ])
    for (const response of [identity, access, profile]) {
      expect(response.status()).toBe(200)
      await response.finished()
    }
    await expect(page.getByRole('textbox', { name: 'Remarks', exact: true })).toHaveValue(draft)
    const save = panel.getByRole('button', { name: 'Save', exact: true })
    await expect(save).toBeEnabled()
    await save.click()
    const confirm = page.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true })
    await expect(confirm).toBeEnabled()
    const rejected = page.waitForResponse(response => response.url().endsWith(`/api/clients/${client.id}/notes`) && response.request().method() === 'POST')
    await confirm.click()
    expect((await rejected).status()).toBe(409)
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.getByRole('alert')).toHaveText('The client changed and your edits weren’t saved — review the latest details before trying again.')
    await expect(page.getByRole('textbox', { name: 'Remarks', exact: true })).toHaveValue(draft)
    expect(await read(page, `/api/clients/${client.id}/notes`)).toMatchObject({
      remarks: 'Concurrent committed value', version: client.version + 1,
    })
  } finally { await another.close() }
})

for (const committed of [true, false]) test(`interrupted notes recover their original ${committed ? 'committed' : 'uncommitted'} command without replacing its intent`, async ({ page, browser }, info) => {
  const purpose = committed ? 'notes-committed' : 'notes-uncommitted'
  const { client, panel } = await notesPage(page, info, purpose)
  const original = `Original uncertain ${committed} ${info.project.name}`
  await page.getByRole('textbox', { name: 'Remarks', exact: true }).fill(original)
  await expect(page.getByRole('textbox', { name: 'Remarks', exact: true })).toHaveValue(original)
  const writes = []
  const committedReceipt = committed && page.waitForResponse(response =>
    response.request().method() === 'GET' && new URL(response.url()).pathname.startsWith('/api/client-note-saves/'))
  await page.route(`**/api/clients/${client.id}/notes`, async route => {
    if (route.request().method() !== 'POST') return route.continue()
    writes.push({ body: route.request().postData(), key: route.request().headers()['idempotency-key'] })
    if (writes.length > 1) return route.continue()
    if (committed) expect((await fetchRoute(route)).status()).toBe(200)
    await route.abort('failed')
  })
  await panel.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true }).click()
  if (committed) {
    const receipt = await committedReceipt
    expect(receipt.status()).toBe(200)
    expect(writes).toHaveLength(1)
    expect(new URL(receipt.url()).pathname).toBe(`/api/client-note-saves/${writes[0].key}`)
  } else {
    await expect(page.getByRole('alert')).toContainText('couldn’t confirm')
    const field = page.getByRole('textbox', { name: 'Remarks', exact: true })
    await expect(field).toHaveValue(original)
    await panel.getByRole('button', { name: 'Cancel', exact: true }).click()
    const receipt = page.waitForResponse(response => response.url().includes('/api/client-note-saves/'))
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('fitfinity:navigation', { detail: { path: location.hash } })))
    expect((await receipt).status()).toBe(404)
    await expect(page.locator('.recovery-panel')).toHaveCount(0)
    await panel.getByRole('button', { name: 'Edit', exact: true }).click()
    await expect(field).toHaveValue(original)
    await expect(field).toBeDisabled()
    expect(writes).toHaveLength(1)
    await panel.getByRole('button', { name: 'Save', exact: true }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true }).click()
  }
  // A controlled textarea can match its own draft before the save even starts.
  await expect(panel.getByRole('button', { name: 'Edit', exact: true })).toBeEnabled()
  await expect(panel.getByText(original, { exact: true })).toBeVisible()
  expect(JSON.parse(writes[0].body)).toEqual({ expectedVersion: client.version, patch: { remarks: original } })
  await expect(page.getByRole('alert').filter({ hasText: 'couldn’t confirm' })).toHaveCount(0)
  expect(writes).toHaveLength(committed ? 1 : 2)
  if (!committed) expect(writes[1]).toEqual(writes[0])
  const fresh = await freshContext(browser, page)
  try {
    const next = await fresh.newPage()
    await signIn(next, 'owner', account(purpose))
    const saved = await read(next, `/api/clients/${client.id}/notes`)
    expect(saved.remarks).toBe(original)
    expect(saved.version).toBe(client.version + 1)
    // A resolved command must no longer block a different client or a fresh intent.
    const other = (await read(page, '/api/directory')).clients.find(row => row.name === `${info.project.name} contacts`)
    expect(other.id).not.toBe(client.id)
    await page.goto(`/#/clients/${other.id}`)
    await expect(page.getByRole('heading', { name: other.name, exact: true })).toBeVisible()
    const otherPanel = page.locator('.panel').filter({ has: page.getByRole('heading', { name: 'Remarks', exact: true }) })
    await openNotesEditor(page, otherPanel)
    await page.getByRole('textbox', { name: 'Remarks', exact: true }).fill(`Fresh intent after ${committed}`)
    await otherPanel.getByRole('button', { name: 'Save', exact: true }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true }).click()
    await expect(otherPanel.getByRole('button', { name: 'Edit', exact: true })).toBeEnabled()
    await expect(otherPanel.getByText(`Fresh intent after ${committed}`, { exact: true })).toBeVisible()
    expect((await read(next, `/api/clients/${client.id}/notes`))).toEqual(saved)
  } finally { await fresh.close() }
})

for (const editor of ['general information', 'assessment']) test(`${editor} draft survives another device's notes write`, async ({ page, context }, info) => {
  const { client, panel } = await notesPage(page, info, editor === 'assessment' ? 'draft-assessment' : 'draft-general')
  await panel.getByRole('button', { name: 'Cancel', exact: true }).click()
  let field
  if (editor === 'general information') {
    const general = page.locator('.panel').filter({ has: page.getByRole('heading', { name: 'General Information', exact: true }) })
    await general.getByRole('button', { name: 'Edit', exact: true }).click()
    field = page.getByLabel('Client email', { exact: true })
    await field.fill('preserve-unsaved@example.test')
  } else {
    await profileAction(page, 'Health & Assessments')
    await page.getByRole('button', { name: 'Static Balance — Not filled', exact: true }).click()
    field = page.getByRole('dialog', { name: 'Static Balance', exact: true }).getByRole('spinbutton', { name: 'Eyes open — trial 1 (seconds)', exact: true })
    await field.fill('17')
  }
  const another = await context.newPage()
  try {
    await another.goto(`/#/clients/${client.id}`)
    const otherPanel = another.locator('.panel').filter({ has: another.getByRole('heading', { name: 'Remarks', exact: true }) })
    await openNotesEditor(another, otherPanel)
    await another.getByRole('textbox', { name: 'Remarks', exact: true }).fill(`Concurrent notes while editing ${editor}`)
    await otherPanel.getByRole('button', { name: 'Save', exact: true }).click()
    await another.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true }).click()
    await expect(otherPanel.getByRole('button', { name: 'Edit', exact: true })).toBeVisible()
    const refreshed = page.waitForResponse(response => new URL(response.url()).pathname === '/me')
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await refreshed
    await expect(field).toHaveValue(editor === 'assessment' ? '17' : 'preserve-unsaved@example.test')
    expect((await read(page, `/api/clients/${client.id}/notes`)).version).toBe(client.version + 1)
  } finally { await another.close() }
})

test('a dropped startup read recovers the prepared Dashboard on reconnect without another reload', async ({ page, context }) => {
  await signIn(page)
  const writes = [], navigations = []
  page.on('request', request => {
    if (request.method() === 'POST') writes.push(new URL(request.url()).pathname)
    if (request.isNavigationRequest()) navigations.push(request.url())
  })
  // Lose connectivity after the shell and identity loaded, before private views arrive.
  await page.route('**/api/portal/initial', async route => {
    await context.setOffline(true)
    await route.abort('internetdisconnected')
  }, { times: 1 })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.locator('.loading-caption')).toHaveText('Checking your connection…')
  await expect(page.locator('.portal-shell')).toHaveCount(0)
  const prepared = page.waitForResponse(r => r.url().endsWith('/api/portal/initial') && r.ok())
  await context.setOffline(false)
  await prepared
  await preparedDashboard(page)
  expect(writes).toEqual([])
  expect(navigations).toHaveLength(1)
})
