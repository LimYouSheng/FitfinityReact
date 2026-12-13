import { readFileSync } from 'node:fs'
import { activeMarkup, assertInert, proveActiveControl, settleMedia, appendWebmVoid } from './mediaSecurity.js'
import { apiRequest, fetchRoute, test, expect, signIn, read, post, account, freshContext, confirm } from './fixtures.js'
import { createHash } from 'node:crypto'

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwaPj/HwAFQgKv8Qz/1QAAAABJRU5ErkJggg==', 'base64')
const catalogue = page => read(page, '/api/exercise-library')
async function create(page, name, media = false, filename = 'reference.png', beforeSave = () => {}) {
  await page.goto('/#/exercises/new')
  await page.getByLabel('Exercise name', { exact: false }).fill(name)
  if (media) await page.getByLabel('Photo / video', { exact: true }).setInputFiles({ name: filename, mimeType: 'image/png', buffer: png })
  beforeSave()
  await confirm(page, 'Create Exercise')
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible()
  return (await catalogue(page)).items.find(item => item.name === name)
}

for (const role of ['owner', 'admin']) test(`${role} library UI stores real media and retains it after fresh login`, async ({ page, browser }, info) => {
  let holdInbox = false, release, entered
  const held = new Promise(resolve => { release = resolve })
  const requested = new Promise(resolve => { entered = resolve })
  const timings = []
  const started = performance.now()
  const record = event => timings.push({ event, atMs: performance.now() - started })
  await page.route('**/api/portal/inbox?*', async route => {
    if (!holdInbox) return route.continue()
    const response = await fetchRoute(route)
    record('inbox-response-held'); entered()
    await held
    await route.fulfill({ response })
  })
  const scope = role === 'owner' ? 'library' : 'libraryadmin', email = account(scope, role)
  const name = `${info.project.name} ${role} persisted movement`
  await signIn(page, role, email, '/#/exercises')
  // Hold a new filtered inbox read only after the authenticated library entry.
  holdInbox = true
  await page.goto('/#/messages')
  await page.getByPlaceholder('Search message content').fill('library background read')
  const filename = '"><img src=x onerror=globalThis.mediaInjected=true>.png'
  let saved
  try {
    await requested
    saved = await create(page, name, true, filename, () => record('save-click'))
    await expect(page.getByRole('button', { name: 'Edit Exercise', exact: true })).toBeEnabled()
    await expect(page.locator('.account-loading,.page-loading-overlay')).toHaveCount(0)
    record('saved-detail-interactive-before-inbox-release')
  } finally {
    holdInbox = false; release(); record('inbox-released')
    await info.attach('exercise-save-timing', { body: JSON.stringify(timings, null, 2), contentType: 'application/json' })
  }
  expect(saved.media).toMatchObject({ name: filename, type: 'image/png', size: png.length })
  await expect(page.getByAltText('Exercise reference')).toBeVisible()
  expect(await page.getByAltText('Exercise reference').evaluate(image => image.naturalWidth)).toBe(1)
  await expect(page.getByAltText('Exercise reference')).toHaveAttribute('src', /^blob:/)
  expect(await page.evaluate(() => globalThis.mediaInjected)).toBeUndefined()
  await expect(page.locator('[onerror]')).toHaveCount(0)
  const context = await freshContext(browser, page)
  try {
    const fresh = await context.newPage()
    // A fresh authenticated deep link reads the saved record before unrelated warming.
    await signIn(fresh, role, email, `/#/exercises/${saved.id}`)
    await expect(fresh.getByRole('heading', { name, exact: true })).toBeVisible()
    await expect(fresh.getByAltText('Exercise reference')).toBeVisible()
    expect(await fresh.getByAltText('Exercise reference').evaluate(image => image.naturalWidth)).toBe(1)
    await expect(fresh.getByAltText('Exercise reference')).toHaveAttribute('src', /^blob:/)
    expect(await fresh.evaluate(() => globalThis.mediaInjected)).toBeUndefined()
    await expect(fresh.locator('[onerror]')).toHaveCount(0)
    await fresh.getByRole('button', { name: 'Edit Exercise', exact: true }).click()
    const remove = fresh.getByRole('button', { name: 'Remove Attachment', exact: true })
    // Finish phone viewport scrolling before click performs its stability checks.
    // The editor mounts a fresh protected preview while this control is below the fold.
    await remove.scrollIntoViewIfNeeded()
    await remove.click()
    await expect(remove).toHaveCount(0)
    await expect(fresh.getByAltText('Exercise reference')).toHaveCount(0)
    await expect(fresh.getByRole('button', { name: 'Save Exercise', exact: true })).toBeEnabled()
    await confirm(fresh, 'Save Exercise')
    await expect(fresh.getByText('No attachment', { exact: true })).toBeVisible()
    await fresh.reload()
    await expect(fresh.getByText('No attachment', { exact: true })).toBeVisible()
    expect((await apiRequest(fresh, 'GET', `/api/exercise-library/media/${saved.media.id}`)).status()).toBe(404)
    expect((await catalogue(fresh)).items.find(item => item.id === saved.id)).toMatchObject({ version: 2, media: null })
  } finally { await context.close() }
})

test('stale library edits, foreign recovery and Trainer mutations cannot change stored records', async ({ page, browser }, info) => {
  // Library authority journeys do not need the separately tested Dashboard preparation.
  await signIn(page, 'owner', account('librarystale'), '/#/exercises')
  const saved = await create(page, `${info.project.name} original library`)
  const key = crypto.randomUUID()
  const body = { id: saved.id, expectedVersion: saved.version, name: `${info.project.name} reviewed library`, category: saved.category, description: 'Original reviewed change', status: 'active' }
  expect((await post(page, '/api/exercise-library/save-intents', body, key)).status()).toBe(200)
  const stale = crypto.randomUUID()
  expect((await post(page, '/api/exercise-library/save-intents', { ...body, name: `${info.project.name} stale library` }, stale)).status()).toBe(200)
  const changed = await post(page, `/api/exercise-library/save-intents/${key}/commit`, {}, key)
  expect(changed.status()).toBe(200)
  expect((await post(page, `/api/exercise-library/save-intents/${stale}/commit`, {}, stale)).status()).toBe(409)
  expect((await post(page, `/api/exercise-library/save-intents/${key}/commit`, { actorId: saved.id }, key)).status()).toBe(422)
  const hidden = await create(page, `${info.project.name} inactive library`)
  await confirm(page, 'Deactivate Exercise')
  const context = await freshContext(browser, page)
  try {
    const other = await context.newPage()
    await signIn(other, 'owner', account('libraryforeign'), '/#/exercises')
    expect((await apiRequest(other, 'GET', `/api/exercise-library/save-intents/${key}`)).status()).toBe(404)
    expect((await catalogue(other)).items.some(item => item.id === hidden.id)).toBe(true)
  } finally { await context.close() }
  const trainerContext = await freshContext(browser, page)
  try {
    const trainer = await trainerContext.newPage()
    await signIn(trainer, 'trainer', `${info.project.name}-plan@example.test`, '/#/exercises')
    const visible = (await catalogue(trainer)).items
    expect(visible.some(item => item.id === saved.id)).toBe(true)
    expect(visible.some(item => item.id === hidden.id)).toBe(false)
    expect((await post(trainer, '/api/exercise-library/save-intents', body)).status()).toBe(403)
    expect((await apiRequest(trainer, 'GET', `/api/exercise-library/save-intents/${key}`)).status()).toBe(403)
    const calendar = await read(trainer, '/api/session-calendar')
    const target = calendar.sessions.find(item => item.sessionNumber === 2)
    await trainer.goto(`/#/sessions/${target.id}`)
    await trainer.getByRole('button', { name: 'Start Plan', exact: true }).click()
    const picker = trainer.getByRole('combobox', { name: 'Exercise 1 name' })
    await picker.click()
    const choices = trainer.getByLabel('Exercise 1 choices')
    await expect(choices.getByRole('button', { name: hidden.name, exact: true })).toHaveCount(0)
    await choices.getByRole('button', { name: body.name, exact: true }).click()
    await expect(picker).toHaveText(body.name)
  } finally { await trainerContext.close() }
  const current = (await catalogue(page)).items.find(item => item.id === saved.id)
  expect(current).toMatchObject({ version: 2, name: body.name, description: body.description })
})

for (const interrupted of ['commit', 'upload']) test(`lost library ${interrupted} response recovers the original stored upload without repeating it`, async ({ page, browser }, info) => {
  const email = account(interrupted === 'commit' ? 'libraryloss' : 'libraryuploadloss'), name = `${info.project.name} interrupted library ${interrupted}`
  await signIn(page, 'owner', email, '/#/exercises')
  let commits = 0, uploads = 0, key
  page.on('request', request => {
    if (request.method() === 'PUT') uploads++
    if (request.method() === 'POST' && request.url().endsWith('/commit')) { commits++; key = request.url().split('/').at(-2) }
  })
  const interruptedRoute = interrupted === 'commit' ? '**/api/exercise-library/save-intents/*/commit' : '**/library/**'
  await page.route(interruptedRoute, async route => {
    if (interrupted === 'upload') {
      expect(route.request().method()).toBe('PUT')
      expect(await route.request().headerValue('x-amz-checksum-sha256')).toBe(createHash('sha256').update(png).digest('base64'))
    }
    // WebKit interception omits File body bytes. Forward the exact selected fixture
    // while retaining its real signed checksum, conditional write and length check.
    const response = await fetchRoute(route, interrupted === 'upload' ? { postData: png } : {})
    expect(response.status()).toBe(200)
    await route.abort('failed')
  })
  await page.goto('/#/exercises/new')
  await page.getByLabel('Exercise name', { exact: false }).fill(name)
  await page.getByLabel('Photo / video', { exact: true }).setInputFiles({ name: 'reference.png', mimeType: 'image/png', buffer: png })
  await confirm(page, 'Create Exercise')
  await expect(page.getByRole('button', { name: 'Check original exercise save', exact: true })).toBeVisible()
  // Focus refresh may already replace the frozen editor with the original-save recovery page.
  await expect(page.getByRole('textbox', { name: /Exercise name/ }).and(page.locator(':enabled'))).toHaveCount(0)
  await page.unroute(interruptedRoute)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await page.getByRole('button', { name: 'Check original exercise save', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Check original exercise save', exact: true })).toHaveCount(0)
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible()
  expect(commits).toBe(1); expect(uploads).toBe(1)
  const original = await read(page, `/api/exercise-library/save-intents/${key}`)
  expect(original.state).toBe('completed')
  expect((await catalogue(page)).items.filter(item => item.name === name)).toHaveLength(1)
  const context = await freshContext(browser, page)
  try {
    const fresh = await context.newPage()
    await signIn(fresh, 'owner', email, '/#/exercises')
    await fresh.goto(`/#/exercises/${original.result.id}`)
    await expect(fresh.getByAltText('Exercise reference')).toBeVisible()
    expect(await fresh.getByAltText('Exercise reference').evaluate(image => image.naturalWidth)).toBe(1)
  } finally { await context.close() }
})


test('Admin library upload waits for reviewed publication and recovers a lost Owner decision', async ({ page, browser }, info) => {
  await signIn(page, 'owner', account('libraryapproval'), '/#/exercises')
  const admin = (await read(page, '/api/staff/admins')).find(row => row.details.email === account('libraryapproval', 'admin'))
  expect(admin).toBeTruthy()
  const policy = await post(page, `/api/staff/admins/${admin.id}`, {
    expectedVersion: admin.version, operation: 'approvals',
    approvalNeeded: { ...admin.approvalNeeded, exerciseLibrary: true },
  })
  expect(policy.status()).toBe(200)
  const context = await freshContext(browser, page)
  try {
    const staff = await context.newPage(), name = `${info.project.name} approved library attachment`
    await signIn(staff, 'admin', account('libraryapproval', 'admin'), '/#/exercises')
    await staff.goto('/#/exercises/new')
    await staff.getByLabel('Exercise name', { exact: false }).fill(name)
    await staff.getByLabel('Photo / video', { exact: true }).setInputFiles({ name: 'reference.png', mimeType: 'image/png', buffer: png })
    let submissions = 0
    staff.on('request', request => { if (request.method() === 'POST' && request.url().endsWith('/commit')) submissions++ })
    await staff.route('**/api/exercise-library/save-intents/*/commit', async route => {
      const response = await fetchRoute(route)
      expect(response.status()).toBe(202)
      await route.abort('failed')
    }, { times: 1 })
    await confirm(staff, 'Create Exercise')
    await staff.getByRole('button', { name: 'Check original exercise save', exact: true }).click()
    await expect(staff.getByRole('heading', { name: 'Exercise submitted for approval', exact: true })).toBeVisible()
    expect((await catalogue(staff)).items.some(item => item.name === name)).toBe(false)
    expect(submissions).toBe(1)
    const proposals = (await read(staff, '/api/admin-requests')).filter(item => item.operation === 'library.publish' && item.body.review.proposed.name === name)
    expect(proposals).toHaveLength(1)
    const proposal = proposals[0]
    await page.goto('/#/messages/approvals')
    await page.getByRole('button', { name: 'Refresh Requests', exact: true }).click()
    const row = page.locator('.info-row').filter({ hasText: proposal.actorName }).filter({ hasText: 'Manage the Exercise Library' }).filter({ hasText: 'pending' })
    await row.getByRole('button', { name: 'Review', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Save Exercise Library entry', exact: true })).toBeVisible()
    await expect(page.getByAltText('Exercise reference')).toBeVisible()
    expect(await page.getByAltText('Exercise reference').evaluate(image => image.naturalWidth)).toBe(1)
    let decisions = 0
    page.on('request', request => { if (request.method() === 'POST' && request.url().endsWith(`/${proposal.id}/decision`)) decisions++ })
    await page.route(`**/api/admin-requests/${proposal.id}/decision`, async route => {
      const response = await fetchRoute(route)
      expect(response.status()).toBe(200)
      await route.abort('failed')
    }, { times: 1 })
    await page.getByRole('button', { name: 'Approve', exact: true }).click()
    await page.getByRole('dialog', { name: 'Approve?', exact: true }).getByRole('button', { name: 'Approve', exact: true }).click()
    await page.getByRole('button', { name: 'Check Original Decision', exact: true }).click()
    await expect(page.getByText(`${proposal.actorName} · approved`, { exact: true })).toBeVisible()
    expect(decisions).toBe(1)
    expect((await apiRequest(page, 'GET', `/api/admin-requests/${proposal.id}/attachment`)).status()).toBe(404)
    const saved = (await catalogue(staff)).items.filter(item => item.name === name)
    expect(saved).toHaveLength(1)
    expect(saved[0]).toMatchObject({ version: 1, media: { name: 'reference.png', size: png.length } })
    await staff.goto(`/#/exercises/${saved[0].id}`)
    await staff.reload()
    await expect(staff.getByRole('heading', { name, exact: true })).toBeVisible()
    await expect(staff.getByAltText('Exercise reference')).toBeVisible()
    expect(await staff.getByAltText('Exercise reference').evaluate(image => image.naturalWidth)).toBe(1)
  } finally { await context.close() }
})


for (const [type, extension] of [['image/png', 'png'], ['video/webm', 'webm']]) test(`library ${extension} sink keeps active file contents inert before and after persistence`, async ({ page, browser }, info) => {
  await proveActiveControl(browser)
  await signIn(page, 'owner', account('library'), '/#/exercises')
  await page.goto('/#/exercises/new')
  const name = `${info.project.name} inert ${extension} content`
  await page.getByLabel('Exercise name', { exact: false }).fill(name)
  await page.getByLabel('Photo / video', { exact: true }).setInputFiles({ name: `payload.${extension}`, mimeType: type, buffer: Buffer.from(activeMarkup) })
  const preview = page.locator('.library-media-preview img, .library-media-preview video')
  if (type.startsWith('video/')) {
    const unavailable = page.getByText('This browser cannot preview this video format.', { exact: true })
    await expect(preview.or(unavailable)).toBeVisible()
    // WebKit honors preload=none. Request metadata explicitly; either a
    // decode error or unusable metadata must produce the same error UI.
    await preview.evaluateAll(elements => elements.forEach(video => { video.preload = 'metadata'; video.load() }))
    await expect(unavailable).toBeVisible()
  } else {
    await settleMedia(preview)
    expect(await preview.evaluate(async element => (await fetch(element.src)).text())).toBe(activeMarkup)
  }
  await assertInert(page)
  const rejection = page.waitForResponse(response => response.url().includes('/api/exercise-library/save-intents/') && response.url().endsWith('/commit'))
  await confirm(page, 'Create Exercise')
  expect((await rejection).status()).toBe(422)
  expect(await (await rejection).json()).toMatchObject({ error: { code: 'MEDIA_INVALID' } })
  expect((await catalogue(page)).items.some(item => item.name === name)).toBe(false)
  await page.reload()
  const bytes = type.startsWith('image/') ? Buffer.concat([png, Buffer.from(activeMarkup)]) : appendWebmVoid(readFileSync('tests/fixtures/silent-one-second.webm'), activeMarkup)
  await page.getByLabel('Exercise name', { exact: false }).fill(name)
  await page.getByLabel('Photo / video', { exact: true }).setInputFiles({ name: `embedded.${extension}`, mimeType: type, buffer: bytes })
  expect(await settleMedia(preview)).toBe(true)
  await assertInert(page)
  await confirm(page, 'Create Exercise')
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible()
  const saved = (await catalogue(page)).items.find(item => item.name === name)
  expect(saved.media).toMatchObject({ type, size: bytes.length })
  const context = await freshContext(browser, page)
  try {
    const fresh = await context.newPage()
    await signIn(fresh, 'owner', account('library'), '/#/exercises')
    await fresh.goto(`/#/exercises/${saved.id}`)
    const stored = fresh.locator('.library-media-preview img, .library-media-preview video')
    expect(await settleMedia(stored)).toBe(true)
    await assertInert(fresh)
    const retained = await stored.evaluate(async element => Array.from(new Uint8Array(await (await fetch(element.src)).arrayBuffer())))
    expect(Buffer.from(retained)).toEqual(bytes)
  } finally { await context.close() }
})

test('Owner changes a selected page of exercise statuses and retains descriptions through reload', async ({ page }, info) => {
  await signIn(page, 'owner', account('libraryforeign'), '/#/exercises')
  const prefix = `${info.project.name} selected pair`
  const names = [`${prefix} A`, `${prefix} B`]
  for (const name of names) {
    const key = crypto.randomUUID()
    const input = { name, category: 'Full Body', description: `Keep ${name}`, status: 'active' }
    expect((await post(page, '/api/exercise-library/save-intents', input, key)).status()).toBe(200)
    expect((await post(page, `/api/exercise-library/save-intents/${key}/commit`, {}, key)).status()).toBe(200)
  }
  await page.getByRole('searchbox', { name: 'Search exercises' }).fill(prefix)
  await expect(page.locator('.library-row')).toHaveCount(2)
  await page.getByRole('checkbox', { name: 'Select all active exercises on this page' }).check()
  await page.getByRole('button', { name: 'Deactivate selected exercises' }).click()
  const dialog = page.getByRole('dialog', { name: 'Deactivate 2 exercises?' })
  for (const name of names) await expect(dialog.getByText(name, { exact: true })).toBeVisible()
  await dialog.getByRole('button', { name: 'Deactivate', exact: true }).click()
  await expect(page.locator('.library-row')).toHaveCount(0)
  await page.reload()
  await page.getByLabel('Exercise status').selectOption('inactive')
  await page.getByRole('searchbox', { name: 'Search exercises' }).fill(prefix)
  await expect(page.locator('.library-row')).toHaveCount(2)
  const retained = (await catalogue(page)).items
  for (const name of names) expect(retained.find(item => item.name === name)).toMatchObject({ description: `Keep ${name}`, version: 2, status: 'inactive' })
})
