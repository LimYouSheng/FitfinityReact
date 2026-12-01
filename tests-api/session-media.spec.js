import { activeMarkup, assertInert, proveActiveControl, settleMedia, appendWebmVoid } from './mediaSecurity.js'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { fetchRoute, test, expect, signIn, read, post, account, freshContext } from './fixtures.js'

async function open(page, info, purpose, role = 'trainer') {
  await signIn(page, role, role === 'trainer' ? `${info.project.name}-${purpose}@example.test` : account(purpose, role))
  const directory = await read(page, '/api/directory')
  const client = directory.clients.find(row => row.name === `${info.project.name} ${purpose}`)
  expect(client).toBeDefined()
  const bookings = (await read(page, '/api/session-calendar')).sessions.filter(row => row.clientId === client.id)
  const booking = bookings.find(row => row.sessionNumber === 1)
  const detail = await read(page, `/api/sessions/${booking.id}/details`)
  const item = detail.exercisePlan[0]
  expect(item.name).toBe('Recorded squat')
  await page.goto(`/#/sessions/${booking.id}`)
  await page.getByRole('button', { name: 'Manage video for Recorded squat', exact: true }).click()
  return { booking, item, path: `/api/sessions/${booking.id}/exercises/${item.id}/video` }
}
async function choose(page, audio = false) {
  const checkbox = page.getByRole('checkbox', { name: 'Include original audio (if present)', exact: true })
  await expect(checkbox).not.toBeChecked()
  if (audio) await checkbox.check()
  await page.getByLabel('Attach video for Recorded squat', { exact: true }).setInputFiles({
    name: '"><img src=x onerror=globalThis.mediaInjected=true>.webm',
    mimeType: 'video/webm',
    buffer: readFileSync(audio ? 'tests/fixtures/tone-one-second.webm' : 'tests/fixtures/silent-one-second.webm'),
  })
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Save Video', exact: true })).toBeEnabled()
}
async function save(page) {
  await page.getByRole('dialog').getByRole('button', { name: 'Save Video', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
}

async function exportTrace(page, scope = page) {
  const exported = page.waitForEvent('download')
  await scope.getByRole('button', { name: 'Export trace', exact: true }).click()
  const stream = await (await exported).createReadStream()
  const chunks = []
  for await (const chunk of stream) chunks.push(chunk)
  return JSON.parse(Buffer.concat(chunks).toString())
}

test('Trainer recording UI persists real bytes after fresh login and removal remains durable', async ({ page, browser }, info) => {
  const original = await open(page, info, 'videowrite')
  await expect(page.locator('.exercise-video-saved-badge')).toHaveCount(0)
  await choose(page, true)
  await expect(page.locator('video')).toHaveAttribute('src', /^blob:/)
  expect(await page.evaluate(() => globalThis.mediaInjected)).toBeUndefined()
  await expect(page.locator('[onerror]')).toHaveCount(0)
  const converted = await page.getByText('Original audio included (if present)', { exact: true }).count() > 0
  if (info.project.name === 'desktop-chromium') expect(converted).toBe(true)
  const uploadIntent = page.waitForRequest(request => request.url().endsWith('/api/session-media/intents') && request.method() === 'POST')
  await save(page)
  expect((await uploadIntent).postDataJSON()).toMatchObject({ audioIncluded: converted ? true : null, processingStatus: converted ? 'complete' : 'deferred' })
  await expect(page.locator('.exercise-video-saved-badge')).toBeVisible()
  await page.reload()
  await expect(page.locator('.exercise-video-saved-badge')).toBeVisible()
  const context = await freshContext(browser, page)
  try {
    const fresh = await context.newPage()
    await signIn(fresh, 'trainer', `${info.project.name}-videowrite@example.test`)
    await fresh.goto(`/#/sessions/${original.booking.id}`)
    await fresh.getByRole('button', { name: 'Manage video for Recorded squat', exact: true }).click()
    await expect(fresh.locator('video')).toHaveAttribute('src', /^blob:/)
    expect(await fresh.evaluate(() => globalThis.mediaInjected)).toBeUndefined()
    await expect(fresh.locator('[onerror]')).toHaveCount(0)
    await expect(fresh.getByText('Available until', { exact: false })).toBeVisible()
    const detail = await read(fresh, `/api/sessions/${original.booking.id}/details`)
    expect(detail.exercisePlan[0]).toMatchObject({ id: original.item.id, name: 'Recorded squat', videoAttached: true })
    if (converted) {
      const peak = await fresh.locator('video').evaluate(async video => {
        const context = new AudioContext()
        try {
          const bytes = await (await fetch(video.src)).arrayBuffer()
          const decoded = await context.decodeAudioData(bytes)
          return decoded.getChannelData(0).reduce((maximum, sample) => Math.max(maximum, Math.abs(sample)), 0)
        } finally { await context.close() }
      })
      expect(peak).toBeGreaterThan(0.02)
    }
    expect(detail.purchase.used).toBe(0)
    await fresh.getByRole('button', { name: 'Remove saved video', exact: true }).click()
    await fresh.getByRole('dialog').getByRole('button', { name: 'Remove Video', exact: true }).click()
    await expect(fresh.getByRole('dialog')).toHaveCount(0)
    await fresh.reload()
    expect(await read(fresh, original.path)).toBeNull()
    expect((await read(fresh, `/api/sessions/${original.booking.id}/details`)).exercisePlan[0]).toMatchObject({ id: original.item.id, videoAttached: false })
  } finally { await context.close() }
})

test('camera cancellation, MP4 recording, playback and removal use the same staff flow on every device', async ({ page }, info) => {
  const { path } = await open(page, info, 'videowrite')
  const camera = page.getByLabel('Record new video for Recorded squat', { exact: true })
  const dialog = page.getByRole('dialog')
  await expect(camera).toHaveAttribute('capture', 'environment')
  await expect(dialog.getByText('Maximum video length: 1 minute')).toBeVisible()
  await expect(dialog.getByLabel('Include original audio (if present)')).not.toBeChecked()
  await dialog.getByRole('button', { name: 'Trace recording', exact: true }).click()
  await camera.dispatchEvent('click')
  await camera.dispatchEvent('cancel')
  await expect(dialog.getByText(/No recording was returned/)).toBeVisible()
  expect(await read(page, path)).toBeNull()
  await camera.dispatchEvent('click')
  await camera.setInputFiles('tests/fixtures/camera-one-second.mp4')
  await expect(dialog.getByRole('button', { name: 'Save Video' })).toBeEnabled()
  const intent = page.waitForRequest(request => request.method() === 'POST' && request.url().endsWith('/api/session-media/intents'))
  await save(page)
  expect((await intent).postDataJSON()).toMatchObject({ source: 'recorded' })
  await page.reload()
  await page.getByRole('button', { name: 'Manage video for Recorded squat' }).click()
  const clip = dialog.locator('video')
  await expect(clip).toHaveAttribute('src', /^blob:/)
  expect(await clip.evaluate(async video => {
    video.muted = true
    await video.play()
    return video.videoWidth > 0 && video.videoHeight > 0
  })).toBe(true)
  await dialog.getByRole('button', { name: 'Remove saved video' }).click()
  await dialog.getByRole('button', { name: 'Remove Video', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  expect(await read(page, path)).toBeNull()
  const trace = await exportTrace(page)
  expect(trace.events.some(event => event.event === 'input.cancelled')).toBe(true)
  expect(trace.events.some(event => event.event === 'save.commit.finished')).toBe(true)
  expect(trace.events.some(event => event.event === 'save.confirmed')).toBe(true)
  expect(trace.events.some(event => event.event === 'preview.playing')).toBe(true)
  expect(trace.events.some(event => event.event === 'page.mounted')).toBe(true)
  expect(JSON.stringify(trace)).not.toContain('camera-one-second.mp4')
  await info.attach('recording-diagnostic-trace', { body: JSON.stringify(trace, null, 2), contentType: 'application/json' })
  await page.getByRole('button', { name: 'Clear trace', exact: true }).click()
  await expect(page.getByRole('complementary', { name: 'Recording diagnostics' })).toHaveCount(0)
})

test('lost recording commit freezes the original action and recovers without another upload', async ({ page }, info) => {
  const original = await open(page, info, 'videoloss', 'owner')
  await page.getByRole('button', { name: 'Trace recording', exact: true }).click()
  await choose(page)
  let commits = 0, uploads = 0
  page.on('request', request => { if (request.method() === 'PUT') uploads++ })
  await page.route('**/api/session-media/intents/*/commit', async route => {
    commits++
    const response = await fetchRoute(route)
    expect(response.status()).toBe(200)
    await route.abort('failed')
  })
  await page.getByRole('dialog').getByRole('button', { name: 'Save Video', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('button', { name: 'Check Original Request', exact: true })).toBeVisible()
  await expect(dialog.locator('input[type=file]')).toHaveCount(0)
  const beforeRecovery = await exportTrace(page, dialog)
  expect(beforeRecovery.events.some(event => event.event === 'save.commit.failed')).toBe(true)
  expect(beforeRecovery.events.some(event => event.event === 'save.receipt-validated')).toBe(false)
  await dialog.getByRole('button', { name: 'Check Original Request', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  expect(commits).toBe(1); expect(uploads).toBe(1)
  await page.reload()
  expect((await read(page, `/api/sessions/${original.booking.id}/details`)).exercisePlan[0].videoAttached).toBe(true)
  const trace = await exportTrace(page)
  const failed = trace.events.find(event => event.event === 'save.commit.failed')
  const validated = trace.events.find(event => event.event === 'save.receipt-validated')
  expect(failed?.attempt).toBeTruthy()
  expect(validated?.attempt).toBe(failed.attempt)
  expect(trace.events.some(event => event.event === 'recovery.confirmed')).toBe(true)
  expect(trace.events.some(event => event.event === 'save.confirmed')).toBe(false)
  await info.attach('recording-lost-commit-trace', { body: JSON.stringify(trace, null, 2), contentType: 'application/json' })
  await page.getByRole('button', { name: 'Clear trace', exact: true }).click()
})

test('stale recording review and foreign Trainer requests leave all records unchanged', async ({ page, browser }, info) => {
  const original = await open(page, info, 'videostale')
  await choose(page)
  const context = await freshContext(browser, page)
  try {
    const owner = await context.newPage()
    await signIn(owner, 'owner', account('videostale'))
    const review = await read(owner, `/api/sessions/${original.booking.id}/plan-review`)
    const items = review.items.map(({ id, name, reps, rounds, rest, customDetails }) => ({ id, name, weight: '18 kg', reps, rounds, rest, customDetails }))
    expect((await post(owner, `/api/sessions/${original.booking.id}/plan`, { expected: review.expected, items })).status()).toBe(200)
    const rejected = page.waitForResponse(response => response.url().endsWith('/api/session-media/intents') && response.request().method() === 'POST')
    await page.getByRole('dialog').getByRole('button', { name: 'Save Video', exact: true }).click()
    await expect(page.getByRole('dialog').getByRole('alert')).toBeVisible()
    expect((await rejected).status()).toBe(409)
    expect(await read(owner, original.path)).toBeNull()
    const directory = await read(owner, '/api/directory')
    const foreign = directory.clients.find(row => row.name === `${info.project.name} videoforeign`)
    expect(foreign).toBeDefined()
    const booking = (await read(owner, '/api/session-calendar')).sessions.find(row => row.clientId === foreign.id && row.sessionNumber === 1)
    const item = (await read(owner, `/api/sessions/${booking.id}/details`)).exercisePlan[0]
    const foreignPath = `/api/sessions/${booking.id}/exercises/${item.id}/video`
    const viewed = await read(owner, `${foreignPath}/review`)
    expect((await page.request.get(foreignPath)).status()).toBe(404)
    expect((await post(page, '/api/session-media/intents', { sessionId: booking.id, exerciseId: item.id, expected: viewed.expected, remove: true, upload: null })).status()).toBe(404)
    expect(await read(owner, `${foreignPath}/review`)).toEqual(viewed)
  } finally { await context.close() }
})


test('failed conversion retains the 10 MiB camera original byte-for-byte after a fresh login', async ({ page, browser }, info) => {
  await page.addInitScript(() => {
    window.__recordingConversionFailures = 0
    if (HTMLCanvasElement.prototype.captureStream) {
      HTMLCanvasElement.prototype.captureStream = () => {
        window.__recordingConversionFailures++
        throw new Error('Camera conversion stream unavailable')
      }
    }
  })
  const original = await open(page, info, 'videolarge')
  const clip = readFileSync('tests/fixtures/silent-one-second.webm')
  // EBML Void is padding, preserving the real one-second video and its duration.
  const total = 10 * 1024 * 1024, padding = Buffer.alloc(5)
  padding[0] = 0xec
  padding.writeUInt32BE(0x10000000 + total - clip.length - padding.length, 1)
  const bytes = Buffer.concat([clip, padding, Buffer.alloc(total - clip.length - padding.length)])
  const digest = createHash('sha256').update(bytes).digest('hex')
  await page.getByLabel('Record new video for Recorded squat', { exact: true }).setInputFiles({ name: 'camera-original.webm', mimeType: 'video/webm', buffer: bytes })
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Save Video', exact: true })).toBeEnabled()
  if (info.project.name === 'desktop-chromium') expect(await page.evaluate(() => window.__recordingConversionFailures)).toBe(1)
  await expect(page.getByText(/it will not be converted later/)).toBeVisible()
  await page.getByRole('button', { name: 'Retry preparation', exact: true }).click()
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Save Video', exact: true })).toBeEnabled()
  if (info.project.name === 'desktop-chromium') expect(await page.evaluate(() => window.__recordingConversionFailures)).toBe(2)
  const intent = page.waitForRequest(request => request.url().endsWith('/api/session-media/intents') && request.method() === 'POST')
  await save(page)
  expect((await intent).postDataJSON()).toMatchObject({ source: 'recorded', processingStatus: 'deferred', audioIncluded: null, upload: { size: total, sha256: digest } })
  const context = await freshContext(browser, page)
  try {
    const fresh = await context.newPage()
    await signIn(fresh, 'trainer', `${info.project.name}-videolarge@example.test`)
    await fresh.goto(`/#/sessions/${original.booking.id}`)
    await fresh.getByRole('button', { name: 'Manage video for Recorded squat', exact: true }).click()
    await expect(fresh.locator('video')).toHaveAttribute('src', /^blob:/)
    const stored = await fresh.locator('video').evaluate(async video => {
      const bytes = await (await fetch(video.src)).arrayBuffer()
      const hash = await crypto.subtle.digest('SHA-256', bytes)
      return { size: bytes.byteLength, sha256: Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('') }
    })
    expect(stored).toEqual({ size: total, sha256: digest })
    expect((await read(fresh, `/api/sessions/${original.booking.id}/details`)).purchase.used).toBe(0)
  } finally { await context.close() }
})


test('recording preview and failed preparation retain active bytes without HTML execution', async ({ page, browser }, info) => {
  await proveActiveControl(browser)
  await page.addInitScript(() => {
    if (globalThis.MediaRecorder) globalThis.MediaRecorder = new Proxy(globalThis.MediaRecorder, { construct() { throw new Error('Synthetic encoder failure') } })
  })
  const original = await open(page, info, 'videowrite')
  const uploads = []
  const trackUpload = request => { if (request.method() === 'POST' && request.url().endsWith('/api/session-media/intents')) uploads.push(request) }
  page.on('request', trackUpload)
  await page.getByLabel('Attach video for Recorded squat', { exact: true }).setInputFiles({ name: 'active.webm', mimeType: 'video/webm', buffer: Buffer.from(activeMarkup) })
  // Chromium reports a decode error; WebKit exposes zero duration for these bytes.
  await expect(page.getByRole('dialog').getByRole('alert')).toHaveText(/^(The video could not be read\. Nothing has been saved\. Your recording is retained; retry preparation or choose another clip\.|Choose a video with a positive duration\.)$/)
  await expect(page.getByRole('button', { name: 'Save Video', exact: true })).toHaveCount(0)
  await expect(page.locator('video')).toHaveCount(0)
  await assertInert(page)
  expect(uploads).toHaveLength(0)
  page.off('request', trackUpload)
  // Bypass the UI deliberately: independent server validation must still reject
  // identical active bytes submitted as video by an authenticated client.
  const reviewBefore = await read(page, `${original.path}/review`)
  const key = crypto.randomUUID()
  const intentResponse = await post(page, '/api/session-media/intents', {
    sessionId: original.booking.id, exerciseId: original.item.id, expected: reviewBefore.expected,
    remove: false, upload: { name: 'active.webm', type: 'video/webm', size: Buffer.byteLength(activeMarkup), sha256: createHash('sha256').update(activeMarkup).digest('hex') },
    duration: null, source: 'attached', caption: '', processingStatus: 'deferred', audioIncluded: null,
  }, key)
  expect(intentResponse.ok()).toBe(true)
  const leaseResponse = await post(page, `/api/session-media/intents/${key}/upload`, {}, key)
  expect(leaseResponse.ok()).toBe(true)
  const lease = await leaseResponse.json()
  const uploadStatus = await page.evaluate(async ({ lease, bytes }) => {
    const response = await fetch(lease.url, { method: 'PUT', headers: lease.headers, body: bytes, credentials: 'omit', redirect: 'error' })
    return response.status
  }, { lease, bytes: activeMarkup })
  expect(uploadStatus).toBe(200)
  const rejection = await post(page, `/api/session-media/intents/${key}/commit`, {}, key)
  expect(rejection.status()).toBe(422)
  expect(await rejection.json()).toMatchObject({ error: { code: 'MEDIA_INVALID' } })
  await expect(page.locator('.exercise-video-saved-badge')).toHaveCount(0)
  expect(await read(page, original.path)).toBeNull()
  await page.reload()
  await page.getByRole('button', { name: 'Manage video for Recorded squat', exact: true }).click()
  const bytes = appendWebmVoid(readFileSync('tests/fixtures/silent-one-second.webm'), activeMarkup)
  await page.getByLabel('Attach video for Recorded squat', { exact: true }).setInputFiles({ name: 'embedded.webm', mimeType: 'video/webm', buffer: bytes })
  await expect(page.getByRole('button', { name: 'Save Video', exact: true })).toBeEnabled()
  expect(await settleMedia(page.locator('video'))).toBe(true)
  await assertInert(page)
  const deferred = page.waitForRequest(request => request.url().endsWith('/api/session-media/intents') && request.method() === 'POST')
  await save(page)
  expect((await deferred).postDataJSON()).toMatchObject({ processingStatus: 'deferred', upload: { size: bytes.length } })
  const context = await freshContext(browser, page)
  try {
    const fresh = await context.newPage()
    await signIn(fresh, 'trainer', `${info.project.name}-videowrite@example.test`)
    await fresh.goto(`/#/sessions/${original.booking.id}`)
    await fresh.getByRole('button', { name: 'Manage video for Recorded squat', exact: true }).click()
    expect(await settleMedia(fresh.locator('video'))).toBe(true)
    await assertInert(fresh)
    expect(Buffer.from(await fresh.locator('video').evaluate(async video => Array.from(new Uint8Array(await (await fetch(video.src)).arrayBuffer()))))).toEqual(bytes)
    const review = await read(fresh, `${original.path}/review`)
    expect(review.media).toMatchObject({ name: 'embedded.webm', type: 'video/webm', size: bytes.length })
    await fresh.getByRole('button', { name: 'Remove saved video', exact: true }).click()
    await fresh.getByRole('dialog').getByRole('button', { name: 'Remove Video', exact: true }).click()
    await expect(fresh.getByRole('dialog')).toHaveCount(0)
    expect(await read(fresh, original.path)).toBeNull()
  } finally { await context.close() }
})
