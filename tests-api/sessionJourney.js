import { provideCamera } from './camera.js'
import { drawSignature } from '../tests/drawSignature.js'
import { finishPreparation } from './mediaPreparation.js'
import { createHmac, randomUUID } from 'node:crypto'
import { apiRequest, expect, fetchRoute, read, post, signOut } from './fixtures.js'

const button = (page, name) => page.getByRole('button', { name, exact: true })
const field = (page, name) => page.getByLabel(name, { exact: true })

/** Lose only the successful POST reply. Hold the automatic GET while inspecting the original form. */
export async function confirmLostSessionSave(page, { action, receipt, submit, frozen, message, beforeLoss }) {
  const writePath = action === 'video' ? '**/api/session-media/intents/*/commit' : `**/api/sessions/*/${action}`
  const receiptPath = `**/api/${receipt}/*`
  const writes = []
  await page.route(writePath, async route => {
    expect(route.request().method()).toBe('POST')
    writes.push(route.request().headers()['idempotency-key'])
    const response = await fetchRoute(route)
    expect(response.status()).toBe(200)
    await beforeLoss?.()
    await route.abort('failed')
  })
  const gate = Promise.withResolvers()
  await page.route(receiptPath, async route => {
    await gate.promise
    await route.continue()
  }, { times: 1 })
  const requested = page.waitForRequest(receiptPath)
  let request
  try {
    await submit()
    request = await requested
    expect(request.method()).toBe('GET')
    expect(writes[0]).toBeTruthy()
    expect(request.url()).toMatch(new RegExp('/api/' + receipt + '/' + writes[0] + '$'))
    const dialog = page.getByRole('dialog')
    const action = dialog.locator('button[aria-busy="true"]')
    await expect(action).toBeDisabled()
    await expect(action.locator('.saving-spinner')).toBeVisible()
    await frozen()
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(action).toBeDisabled()
    await expect(page.getByRole('button', { name: /check original|save original|resume upload|retry/i })).toHaveCount(0)
  } finally { gate.resolve() }
  expect((await request.response()).status()).toBe(200)
  if (message) await expect(page.getByText(message, { exact: true })).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(writes).toHaveLength(1)
  return writes[0]
}

/** Exercise the actual signed dispatcher and collect only this synthetic recipient's envelopes. */
async function dispatchMail(page, recipient) {
  const received = []
  for (;;) {
    const body = JSON.stringify({ at: Math.floor(Date.now() / 1000), id: randomUUID() })
    const signature = createHmac('sha256', Buffer.alloc(32, 0x42)).update('fitfinity.email.dispatch.v1\n').update(body).digest('hex')
    const response = await apiRequest(page, 'POST', '/internal/email-dispatch', {
      data: body, headers: { 'content-type': 'application/json', 'x-fitfinity-email-signature': signature },
    })
    expect(response.status()).toBe(200)
    const { delivery } = await response.json()
    if (!delivery) return received
    expect(delivery.state).toBe('accepted')
    if (delivery.testEnvelope.recipient === recipient) received.push(delivery.testEnvelope)
  }
}

async function inviteTrainer(page, name, email, weekday, allowAddClient) {
  await page.goto('/#/trainers/new')
  for (const [label, value] of [['Trainer name', name], ['Trainer email', email], ['Trainer phone number', '91234567'],
    ['Trainer birthday', '1990-01-02'], ['Trainer type', 'Personal Trainer']]) await field(page, label).fill(value)
  await field(page, 'Trainer gender').selectOption('Female')
  await button(page, 'Continue to Training & Rates').click()
  await button(page, 'Continue to Trainer Availability').click()
  await field(page, 'Availability from').fill('18:00')
  await field(page, 'Availability to').fill('22:00')
  await button(page, weekday).click()
  await button(page, 'Add Time').click()
  await button(page, 'Continue to Permissions').click()
  const permissions = page.locator('.approval-grid input[type="checkbox"]')
  await expect(permissions).toHaveCount(4)
  await expect(page.locator('.approval-grid input:checked')).toHaveCount(4)
  if (!allowAddClient) await field(page, 'Add and Edit Clients').uncheck()
  for (const label of ['Manage Schedules']) {
    await field(page, label).uncheck()
  }
  await button(page, 'Continue to Review & Confirm').click()
  await button(page, 'Create Trainer').click()
  const created = page.waitForResponse(response => response.url().endsWith('/api/staff/trainers') && response.request().method() === 'POST')
  await button(page.getByRole('dialog', { name: `Create ${name}?`, exact: true }), 'Confirm').click()
  const response = await created
  expect(response.status()).toBe(200)
  const result = await response.json()
  expect(result.invitation).toBe('sent')
  await page.locator('[data-created-row]').click()
  const [receipt] = await Promise.all([
    read(page, `/api/staff/trainer-creations/${response.request().headers()['idempotency-key']}`),
    expect(page.getByRole('heading', { name, exact: true })).toBeVisible(),
  ])
  expect(receipt).toEqual(result)
  return result.id
}

async function prepareLibraryExercise(page, exercise) {
  // Library-authoring UI has dedicated owner/admin persistence coverage. Prepare
  // this movement through the real API, then test its invited-Trainer visibility.
  const libraryKey = randomUUID()
  const libraryBody = { name: exercise, category: 'Lower Body', description: '', status: 'active' }
  expect((await post(page, '/api/exercise-library/save-intents', libraryBody, libraryKey)).status()).toBe(200)
  const libraryCommit = await post(page, `/api/exercise-library/save-intents/${libraryKey}/commit`, {}, libraryKey)
  expect(libraryCommit.status()).toBe(200)
  expect(await libraryCommit.json()).toMatchObject({ name: exercise, category: 'Lower Body', status: 'active', version: 1 })
}

export async function onboardClient(page, name, email, trainerId, templateId, start, weekday, asTrainer = false) {
  if (asTrainer) {
    await button(page, 'Home').click()
    await button(page.getByRole('group', { name: 'Trainer Dashboard' }), 'Add Client').click()
  } else await page.goto('/#/clients/new')
  for (const [label, value] of [['Client name', name], ['Client email', email], ['Client phone number', '91234567'],
    ['Client birthday', '1990-01-02'], ['Client emergency contact name', 'Emergency Contact'],
    ['Client emergency contact phone number', '98765432']]) await field(page, label).fill(value)
  await field(page, 'Client gender').selectOption('Female')
  await page.getByRole('checkbox', { name: 'Add package now' }).check()
  await button(page, 'Continue to Package Details').click()
  await field(page, 'PT Package').selectOption(templateId)
  const startField = field(page, 'Available from')
  await expect(startField).toHaveAttribute('min', start)
  await startField.fill(start)
  await field(page, 'Weekly frequency').selectOption('1')
  await button(page, 'Continue to Client Availability').click()
  await expect(field(page, 'Session length (minutes)')).toHaveValue('60')
  await field(page, 'Availability from').fill('18:00')
  await field(page, 'Availability to').fill('22:00')
  await button(page, weekday).click()
  await button(page, 'Add Time').click()
  await button(page, 'Continue to Trainer Matching').click()
  await field(page, 'Matched trainer').selectOption(trainerId)
  await expect(field(page, 'Start time')).toHaveValue(asTrainer ? '19:00' : '18:00')
  await expect(field(page, 'End time')).toHaveValue(asTrainer ? '20:00' : '19:00')
  await button(page, 'Continue to Review & Confirm').click()
  const creation = page.waitForResponse(response => response.url().endsWith('/api/clients') && response.request().method() === 'POST')
  await button(page, 'Create Client').click()
  await button(page.getByRole('dialog', { name: `Create ${name}?`, exact: true }), 'Confirm').click()
  const response = await creation
  expect(response.status()).toBe(200)
  const { id } = await response.json()
  await page.locator('[data-created-row]').click()
  await expect(page).toHaveURL(new RegExp(`#/clients/${id}$`))
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible()
  const client = (await read(page, '/api/directory')).clients.find(row => row.id === id)
  expect(client.people.map(person => person.email)).toEqual([email])
  expect(client.purchases).toHaveLength(1)
  expect(client.purchases[0].start_date).toBe(start)
  return client
}

async function enterInvitedAccount(page, email, name) {
  await button(page, 'Home').click()
  await signOut(page)
  await field(page, 'Email').fill(email)
  await field(page, 'Password').fill('browser-test-password-only')
  await button(page, 'Sign In').click()
  await field(page, 'New password').fill('enrolled-journey-passphrase')
  await field(page, 'Confirm new password').fill('enrolled-journey-passphrase')
  await button(page, 'Continue').click()
  await expect(field(page, 'Authenticator setup key')).toBeVisible()
  const alternate = await page.context().newPage()
  await alternate.goto('about:blank')
  await alternate.bringToFront()
  await page.bringToFront()
  await expect(field(page, 'Authenticator setup key')).toBeVisible()
  await expect(field(page, 'Authenticator code')).toBeVisible()
  await alternate.close()
  await field(page, 'Authenticator code').fill('123456')
  await button(page, 'Verify').click()
  await expect(page.getByRole('heading', { name: `Welcome back, ${name}`, exact: true })).toBeVisible()
}

async function signAndComplete(page, walkthrough) {
  for (const [action, label] of [['Client Sign', 'Draw client signature'], ['Trainer Sign', 'Draw trainer signature']]) {
    await button(page, action).click()
    await drawSignature(page, label)
    const submit = button(page.getByRole('dialog'), action === 'Client Sign' ? 'Save Signature' : 'Complete Session')
    if (walkthrough) await walkthrough.twice(page, submit)
    else await submit.click()
    if (action === 'Client Sign') await expect(page.getByRole('dialog')).toHaveCount(0)
  }
  await expect(page.getByLabel('Session status summary')).toHaveText('Completed')
  await expect(button(page, 'View Trainer Signature')).toBeVisible()
  await expect(button(page, 'View Client Signature')).toBeVisible()
}

/** Decode the persisted file and measure the caption panel and original tone. */
async function inspectClip(video) {
  return video.evaluate(async element => {
    await new Promise((resolve, reject) => {
      element.onloadeddata = resolve
      element.onerror = () => reject(new Error('Saved clip could not be decoded'))
      element.load()
    })
    // loadeddata reports decode readiness before Chromium presents a frame.
    element.muted = true
    const presented = new Promise(resolve => element.requestVideoFrameCallback(resolve))
    await element.play()
    await presented
    element.pause()
    const canvas = document.createElement('canvas')
    canvas.width = element.videoWidth
    canvas.height = element.videoHeight
    const context = canvas.getContext('2d')
    context.drawImage(element, 0, 0)
    const pixels = context.getImageData(canvas.width / 2, 0, canvas.width / 2, canvas.height).data
    let white = 0, ink = 0
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i] > 240 && pixels[i + 1] > 240 && pixels[i + 2] > 240) white++
      if (pixels[i] < 50 && pixels[i + 1] < 50 && pixels[i + 2] < 50) ink++
    }
    const audio = new AudioContext()
    try {
      const decoded = await audio.decodeAudioData(await (await fetch(element.src)).arrayBuffer())
      const peak = decoded.getChannelData(0).reduce((maximum, sample) => Math.max(maximum, Math.abs(sample)), 0)
      return { width: canvas.width, height: canvas.height, white, ink, peak }
    } finally { await audio.close() }
  })
}

async function planExercises(page, exercise, checkChoices, walkthrough) {
  await button(page, 'Start Plan').click()
  await page.getByRole('combobox', { name: 'Exercise 1 name' }).click()
  if (checkChoices) await checkChoices()
  await field(page, 'Search exercise 1').fill(exercise)
  await button(page, exercise).click()
  const trigger = page.getByRole('combobox', { name: 'Exercise 1 name' })
  await expect(trigger).toHaveAttribute('aria-expanded', 'false')
  await expect(trigger).toContainText(exercise)
  await field(page, 'Exercise 1 rest').fill('60')
  await field(page, 'Exercise 1 reps').fill('8')
  await field(page, 'Exercise 1 rounds').fill('3')
  await button(page, 'Add Exercise').click()
  await page.getByRole('combobox', { name: 'Exercise 1 name' }).click()
  await button(page, 'Custom Exercise').click()
  await field(page, 'Exercise 1 custom name').fill(walkthrough ? 'Warm-up' : 'Warm-up walk')
  if (walkthrough) await walkthrough.preserveDraft(page)
  await button(page, 'Save').click()
  const submit = button(page.getByRole('dialog'), 'Confirm')
  if (walkthrough) await walkthrough.twice(page, submit)
  else await submit.click()
  await expect(page.locator('.exercise-display-title > strong')).toHaveText(['Warm-up walk', exercise])
  if (walkthrough) await expect(page.getByLabel('No connection', { exact: true })).toHaveCount(0)
}

export async function runSessionJourney(page, browserName, testInfo, walkthrough) {
  const directory = await read(page, '/api/directory')
  const tomorrow = new Date(directory.businessDate + 'T00:00:00Z')
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1)
  const start = tomorrow.toISOString().slice(0, 10)
  const weekday = tomorrow.toLocaleDateString('en', { weekday: 'long', timeZone: 'UTC' })
  const token = randomUUID(), name = `Client ${token}`, trainer = `Coach ${token}`
  const clientEmail = `client-${token}@example.test`, trainerEmail = `coach-${token}@example.test`
  const exercise = `Squat ${token.slice(0, 8)}`
  if (walkthrough) await walkthrough.createExercise(page, exercise)
  const [trainerId] = await Promise.all([
    inviteTrainer(page, trainer, trainerEmail, weekday, Boolean(walkthrough)),
    !walkthrough && prepareLibraryExercise(page, exercise),
  ])
  const template = walkthrough ? await walkthrough.createPackage(page, token) : directory.packages.find(row => row.name === 'Two sessions')
  const client = await onboardClient(page, name, clientEmail, trainerId, template.id, start, weekday)
  if (walkthrough) await walkthrough.forms(page, client)
  const [eveningMessages, calendar] = await Promise.all([
    dispatchMail(page, clientEmail),
    read(page, '/api/session-calendar'),
  ])
  expect(eveningMessages).toHaveLength(2)
  const [welcome, reminder] = eveningMessages
  expect(reminder.id).not.toBe(welcome.id)
  expect(reminder.subject).toBe('Your OneFitfinity session is tomorrow')
  expect(reminder.text).toContain(`Date: ${start.split('-').reverse().join('/')}\nTime: 18:00 – 19:00 SGT\nTrainer: ${trainer}`)
  expect(welcome.subject).toBe('Welcome to OneFitfinity')
  expect(welcome.text).toContain(trainer)
  expect(welcome.text).toContain('Sessions used: 0 / 2')
  const bookings = calendar.sessions.filter(row => row.clientId === client.id)
  expect(bookings).toHaveLength(2)
  const booking = bookings.find(row => row.sessionNumber === 1)
  expect(booking).toMatchObject({ date: start, trainerId, startsAt: '18:00', endsAt: '19:00' })
  // The previous Singapore day is already past opening even when CI runs before 05:00.
  // Use the Owner's reviewed command to move the booked session, keeping sign-off real.
  const yesterday = new Date(directory.businessDate + 'T00:00:00Z')
  yesterday.setUTCDate(yesterday.getUTCDate() - 1)
  const sessionPath = `/api/sessions/${booking.id}`
  const review = await read(page, `${sessionPath}/booking-review`)
  expect(review.session).toMatchObject({ id: booking.id, date: start, trainerId, startsAt: '18:00', endsAt: '19:00' })
  const change = { date: yesterday.toISOString().slice(0, 10), trainerId, startsAt: '05:00', endsAt: '06:00' }
  const rescheduled = walkthrough ? await walkthrough.editBooking(page, sessionPath, change) : await post(page, `${sessionPath}/booking`, { expected: review.expected, ...change })
  expect(rescheduled.status()).toBe(200)
  expect(await rescheduled.json()).toMatchObject({ client: { id: client.id }, session: { id: booking.id, ...change } })
  expect((await read(page, `${sessionPath}/details`)).session).toMatchObject({ id: booking.id, ...change })
  if (walkthrough) await walkthrough.checkBooking(page, { bookings, booking, start, trainerId, review, sessionPath, change })
  await enterInvitedAccount(page, trainerEmail, trainer)
  await expect(button(page, 'Add Trainer')).toHaveCount(0)
  if (!walkthrough) await expect(button(page, 'Add Client')).toHaveCount(0)
  if (walkthrough) await walkthrough.secondClient(page, { client, token, trainerId, template, start, weekday })
  await page.goto(`/#/sessions/${booking.id}`)
  if (walkthrough) await walkthrough.plan(page, exercise, (page, name, check) => planExercises(page, name, check, walkthrough))
  else await planExercises(page, exercise)
  await button(page, `Manage video for ${exercise}`).click()
  await field(page, 'Include original audio (if present)').check()
  const camera = field(page, `Record new video for ${exercise}`)
  const supported = walkthrough
    ? browserName === 'chromium' || await page.evaluate(() => Boolean(window.MediaRecorder && HTMLCanvasElement.prototype.captureStream))
    : await provideCamera(page)
  if (browserName === 'chromium') expect(supported).toBe(true)
  await camera.click()
  const intent = page.waitForRequest(request => request.url().endsWith('/api/session-media/intents') && request.method() === 'POST')
  if (supported) {
    await expect(page.getByText(/Microphone on/)).toBeVisible()
    await button(page, 'Start').click()
    const timer = page.getByRole('timer')
    await expect(timer).toHaveText(/Recording · 0:0[1-9]/)
    await page.mouse.click(4, 4)
    await page.keyboard.press('Escape')
    await expect(timer).toHaveText(/Recording · /)
    await button(page, 'Stop').click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
  } else {
    await expect(page.getByRole('alert')).toContainText('cannot record in OneFitfinity')
    await field(page, `Attach video for ${exercise}`).setInputFiles('tests/fixtures/tone-one-second.webm')
    await finishPreparation(page)
  }
  const metadata = (await intent).postDataJSON()
  const converted = metadata.processingStatus === 'complete'
  if (supported) expect(converted).toBe(true)
  expect(metadata).toMatchObject({ source: supported ? 'recorded' : 'attached', audioIncluded: converted ? true : null,
    processingStatus: converted ? 'complete' : 'deferred', caption: `${exercise} — 8 reps · 3 rounds · 1 minute rest interval` })
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.reload()
  await expect(page.locator('.exercise-display-title > strong')).toHaveText(['Warm-up walk', exercise])
  await button(page, `Manage video for ${exercise}`).click()
  const video = page.getByRole('dialog').locator('video')
  await expect(video).toHaveAttribute('src', /^blob:/)
  const savedClip = await video.evaluate(async element => {
    const response = await fetch(element.src), blob = await response.blob()
    return { type: blob.type, bytes: Array.from(new Uint8Array(await blob.arrayBuffer())) }
  })
  await testInfo.attach('saved-session-video', { body: Buffer.from(savedClip.bytes), contentType: savedClip.type })
  if (converted && browserName === 'chromium') {
    const media = await inspectClip(video)
    expect([media.width, media.height]).toEqual([720, 720])
    expect(media.white).toBeGreaterThan(200000)
    expect(media.ink).toBeGreaterThan(500)
    expect(media.peak).toBeGreaterThan(0.02)
  }
  await expect(button(page.getByRole('dialog'), 'Close')).toHaveCount(0)
  await button(page.getByRole('dialog'), 'Close dialog').click()
  if (walkthrough) await walkthrough.concurrentSummaries(page, booking.id)
  const trainerComments = 'Reviewed range of motion before signing.'
  const clientSummary = 'Completed the warm-up and three rounds.'
  for (const [selector, label, value, title, action] of [
    ['.session-outcome-panel', 'Personal notes', trainerComments, 'Save personal notes?', 'Save Notes'],
    ['.client-summary-panel', 'Client-facing summary', clientSummary, 'Save client-facing summary?', 'Save Summary'],
  ]) {
    const panel = page.locator(selector)
    await button(panel, 'Edit').click()
    await field(panel, label).fill(value)
    await button(panel, 'Save').click()
    const submit = button(page.getByRole('dialog', { name: title, exact: true }), 'Confirm')
    await expect(submit).toHaveAccessibleDescription(action)
    await submit.click()
    await expect(panel.getByText(value, { exact: true })).toBeVisible()
  }
  await signAndComplete(page, walkthrough)
  // Completion is confirmed above. Independently verify durable state, delivery and
  // a fresh UI read together, retaining the same account/database and all assertions.
  const [final, deliveries] = await Promise.all([
    read(page, `/api/sessions/${booking.id}/details`),
    dispatchMail(page, clientEmail),
    page.reload().then(async () => {
      await expect(button(page, 'View Client Signature')).toBeVisible()
      await expect(button(page, 'View Trainer Signature')).toBeVisible()
      await expect(page.getByLabel('Session status summary')).toHaveText('Completed')
    }),
  ])
  expect(final.session).toMatchObject({ id: booking.id, clientId: client.id, trainerId, status: 'completed' })
  expect(final.purchase.used).toBe(1)
  expect(final.trainerComments).toBe(trainerComments)
  expect(final.clientSummary).toBe(clientSummary)
  expect(final.exercisePlan.map(item => item.name)).toEqual(['Warm-up walk', exercise])
  expect(final.exercisePlan[1]).toMatchObject({ name: exercise, reps: '8', rounds: '3', videoAttached: true })
  expect(final.signoffHistory.map(row => row.kind)).toEqual(['client', 'trainer'])
  expect(final.acknowledgementHistory.map(row => row.method)).toEqual(['signature'])
  expect(final.acknowledgementHistory[0].signature[0].length).toBeGreaterThan(2)
  expect(deliveries).toHaveLength(1)
  expect(deliveries[0].subject).toBe('Your OneFitfinity session is complete')
  expect(deliveries[0].text).toContain('Sessions used: 1 / 2')
  expect(deliveries[0].text).toContain('Sessions remaining: 1')
  expect(deliveries[0].id).not.toBe(welcome.id)
  return { booking, exercise, trainerId, client, final, savedClip }
}
