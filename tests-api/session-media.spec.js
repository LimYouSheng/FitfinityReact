import { confirmLostSessionSave } from './sessionJourney.js'
import { waitForDialogLayout } from '../tests/dialog-layout.js'
import { provideCamera } from './camera.js'
import { finishPreparation } from './mediaPreparation.js'
import { activeMarkup, assertInert, proveActiveControl, settleMedia, appendWebmVoid } from './mediaSecurity.js'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { apiRequest, test, expect, signIn, read, post, account, freshContext } from './fixtures.js'

async function open(page, info, purpose, role = 'trainer') {
  await signIn(page, role, role === 'trainer' ? `${info.project.name}-${purpose}@example.test` : account(purpose, role), '/#/sessions')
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
}
async function save(page) {
  await finishPreparation(page)
  await expect(page.getByRole('dialog')).toHaveCount(0)
}

test('Trainer recording UI persists real bytes after fresh login and removal remains durable', async ({ page, browser }, info) => {
  const original = await open(page, info, 'videowrite')
  await expect(page.locator('.exercise-video-saved-badge')).toHaveCount(0)
  const uploadIntent = page.waitForRequest(request => request.url().endsWith('/api/session-media/intents') && request.method() === 'POST')
  await choose(page, true)
  await save(page)
  const submitted = (await uploadIntent).postDataJSON()
  const converted = submitted.processingStatus === 'complete'
  if (info.project.name === 'desktop-chromium') expect(converted).toBe(true)
  expect(submitted).toMatchObject({ audioIncluded: converted ? true : null, processingStatus: converted ? 'complete' : 'deferred' })
  await expect(page.locator('.exercise-video-saved-badge')).toBeVisible()
  await page.reload()
  await expect(page.locator('.exercise-video-saved-badge')).toBeVisible()
  const context = await freshContext(browser, page)
  try {
    const fresh = await context.newPage()
    await signIn(fresh, 'trainer', `${info.project.name}-videowrite@example.test`, '/#/sessions')
    await fresh.goto(`/#/sessions/${original.booking.id}`)
    let releasePreview
    const previewGate = new Promise(resolve => { releasePreview = resolve })
    await fresh.route(`**${original.path}`, async route => { await previewGate; await route.continue() })
    await fresh.getByRole('button', { name: 'Manage video for Recorded squat', exact: true }).click()
    try {
      // The immediate details placeholder is replaced before the saved file arrives.
      const preview = fresh.locator('.exercise-video-placeholder').filter({ hasText: 'Loading saved video…' })
      const spinner = preview.locator('.resource-spinner .saving-spinner')
      await expect(spinner).toHaveCount(1)
      await expect(spinner).toBeVisible()
      await waitForDialogLayout(preview)
      expect(await spinner.evaluate(node => [node.offsetWidth, node.offsetHeight])).toEqual([30, 30])
      await expect(preview.locator('.resource-loading-bar')).toHaveCount(0)
    } finally { releasePreview() }
    await expect(fresh.locator('video')).toHaveAttribute('src', /^blob:/)
    await fresh.unroute(`**${original.path}`)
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

test('camera cancellation or unavailable notice, MP4 attachment, playback and removal use the same staff flow on every device', async ({ page }, info) => {
  await signIn(page, 'trainer', `${info.project.name}-videowrite@example.test`, '/#/sessions')
  const booking = (await read(page, '/api/session-calendar')).sessions.find(row => row.sessionNumber === 2)
  const details = `/api/sessions/${booking.id}/details`
  await page.goto(`/#/sessions/${booking.id}`)
  await page.getByRole('button', { name: 'Start Plan', exact: true }).click()
  await page.getByRole('combobox', { name: 'Exercise 1 name', exact: true }).click()
  await page.getByRole('button', { name: 'Custom Exercise', exact: true }).click()
  await page.getByLabel('Exercise 1 custom name', { exact: true }).fill('Recorded squat')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByRole('button', { name: 'Confirm', exact: true }).click()
  await expect(page.getByText('Exercise plan saved.', { exact: true })).toBeVisible()
  const [item] = (await read(page, details)).exercisePlan
  const nameOnly = { name: 'Recorded squat', weight: '', reps: '', rounds: '', rest: '', customDetails: [] }
  expect(item).toMatchObject({ ...nameOnly, videoAttached: false })
  const path = `/api/sessions/${booking.id}/exercises/${item.id}/video`
  await page.getByRole('button', { name: 'Manage video for Recorded squat' }).click()
  const camera = page.getByLabel('Record new video for Recorded squat', { exact: true })
  const dialog = page.getByRole('dialog')
  await expect(dialog.locator('input[capture]')).toHaveCount(0)
  await expect(dialog.getByText('Maximum video length: 1 minute')).toBeVisible()
  await expect(dialog.getByLabel('Include original audio (if present)')).not.toBeChecked()
  await expect(page.getByRole('button', { name: /Trace recording|Export trace|Clear trace/ })).toHaveCount(0)
  const supported = await provideCamera(page)
  await camera.click()
  if (supported) {
    await expect(dialog.getByRole('button', { name: 'Start' })).toBeEnabled()
    await expect(dialog.getByText('1 minute maximum', { exact: true })).toBeVisible()
    expect(await dialog.locator('.camera-preview video').evaluate(video => video.srcObject.getAudioTracks().length)).toBe(0)
    await dialog.getByRole('button', { name: 'Cancel' }).click()
  } else {
    await expect(page.getByRole('alert')).toContainText('cannot record in OneFitfinity')
  }
  await expect(camera).toBeVisible()
  expect(await read(page, path)).toBeNull()
  const intent = page.waitForRequest(request => request.method() === 'POST' && request.url().endsWith('/api/session-media/intents'))
  await dialog.getByLabel('Attach video for Recorded squat').setInputFiles('tests/fixtures/camera-one-second.mp4')
  await save(page)
  expect((await intent).postDataJSON()).toMatchObject({ source: 'attached' })
  await page.reload()
  expect((await read(page, details)).exercisePlan[0]).toMatchObject({ ...nameOnly, id: item.id, videoAttached: true })
  await page.getByRole('button', { name: 'Manage video for Recorded squat' }).click()
  const clip = dialog.locator('video')
  await expect(clip).toHaveAttribute('src', /^blob:/)
  await expect(clip).toHaveAttribute('preload', 'auto')
  await clip.evaluate(video => { video.muted = true })
  await dialog.getByRole('button', { name: 'Play video', exact: true }).click()
  await expect.poll(() => clip.evaluate(video => !video.paused && video.videoWidth > 0 && video.videoHeight > 0)).toBe(true)
  await dialog.getByRole('button', { name: 'Remove saved video' }).click()
  await dialog.getByRole('button', { name: 'Remove Video', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  expect(await read(page, path)).toBeNull()

})

test('lost recording commit freezes the original action and recovers without another upload', async ({ page }, info) => {
  const original = await open(page, info, 'videoloss', 'owner')
  let uploads = 0
  page.on('request', request => { if (request.method() === 'PUT') uploads++ })
  await confirmLostSessionSave(page, {
    action: 'video', receipt: 'session-media/intents',
    submit: async () => { await choose(page); await finishPreparation(page) },
    frozen: async () => {
      await expect(page.getByRole('dialog').locator('input[type=file]')).toHaveCount(0)
    },
  })
  expect(uploads).toBe(1)
  await page.reload()
  expect((await read(page, `/api/sessions/${original.booking.id}/details`)).exercisePlan[0].videoAttached).toBe(true)

})

test('stale recording review and foreign Trainer requests leave all records unchanged', async ({ page, browser }, info) => {
  const original = await open(page, info, 'videostale')
  const context = await freshContext(browser, page)
  try {
    const owner = await context.newPage()
    await signIn(owner, 'owner', account('videostale'), '/#/sessions')
    const review = await read(owner, `/api/sessions/${original.booking.id}/plan-review`)
    const items = review.items.map(({ id, name, reps, rounds, rest, customDetails }) => ({ id, name, weight: '18 kg', reps, rounds, rest, customDetails }))
    expect((await post(owner, `/api/sessions/${original.booking.id}/plan`, { expected: review.expected, items })).status()).toBe(200)
    const rejected = page.waitForResponse(response => response.url().endsWith('/api/session-media/intents') && response.request().method() === 'POST')
    await choose(page)
    await finishPreparation(page)
    expect((await rejected).status()).toBe(409)
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.getByRole('alert')).toHaveText('The session changed and your edits weren’t saved — review the latest details before trying again.')
    expect(await read(owner, original.path)).toBeNull()
    const directory = await read(owner, '/api/directory')
    const foreign = directory.clients.find(row => row.name === `${info.project.name} videoforeign`)
    expect(foreign).toBeDefined()
    const booking = (await read(owner, '/api/session-calendar')).sessions.find(row => row.clientId === foreign.id && row.sessionNumber === 1)
    const item = (await read(owner, `/api/sessions/${booking.id}/details`)).exercisePlan[0]
    const foreignPath = `/api/sessions/${booking.id}/exercises/${item.id}/video`
    const viewed = await read(owner, `${foreignPath}/review`)
    expect((await apiRequest(page, 'GET', foreignPath)).status()).toBe(404)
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
  const file = { name: 'camera-original.webm', mimeType: 'video/webm', buffer: bytes }
  const intents = []
  page.on('request', request => {
    if (request.url().endsWith('/api/session-media/intents') && request.method() === 'POST') intents.push(request)
  })
  const attach = page.getByLabel('Attach video for Recorded squat', { exact: true })
  await attach.setInputFiles(file)
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Save Video', exact: true })).toBeEnabled()
  if (info.project.name === 'desktop-chromium') expect(await page.evaluate(() => window.__recordingConversionFailures)).toBe(1)
  await expect(page.getByText(/Save Video will upload the original/)).toBeVisible()
  await expect(page.getByText(/with any audio/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Prepare Video', exact: true })).toHaveCount(0)
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click()
  await page.getByRole('button', { name: 'Manage video for Recorded squat', exact: true }).click()
  await attach.setInputFiles(file)
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Save Video', exact: true })).toBeEnabled()
  if (info.project.name === 'desktop-chromium') expect(await page.evaluate(() => window.__recordingConversionFailures)).toBe(2)
  expect(intents).toHaveLength(0)
  const intent = page.waitForRequest(request => request.url().endsWith('/api/session-media/intents') && request.method() === 'POST')
  await save(page)
  expect(intents).toHaveLength(1)
  expect((await intent).postDataJSON()).toMatchObject({ source: 'attached', processingStatus: 'deferred', audioIncluded: null, upload: { size: total, sha256: digest } })
  const context = await freshContext(browser, page)
  try {
    const fresh = await context.newPage()
    await signIn(fresh, 'trainer', `${info.project.name}-videolarge@example.test`, '/#/sessions')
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
  await expect(page.getByRole('alert')).toHaveText(/^(Tap Save Video to retry reading this unsaved recording\.|Choose a video with a positive duration\.)$/)
  const retained = (await page.getByRole('alert').textContent()).includes('retry reading this unsaved recording')
  await expect(page.getByRole('button', { name: 'Save Video', exact: true })).toHaveCount(retained ? 1 : 0)
  await expect(page.getByRole('button', { name: 'Prepare Video', exact: true })).toHaveCount(0)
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
    await signIn(fresh, 'trainer', `${info.project.name}-videowrite@example.test`, '/#/sessions')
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
