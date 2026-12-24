import { concurrentSummaries } from './masterConcurrency.js'
import { captureWrites, editBooking, preserveDraft, stayAndCancel, twice } from './masterInteractions.js'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { test, expect, account, confirm, signIn, read, post } from './fixtures.js'
import { onboardClient, runSessionJourney } from './sessionJourney.js'

const button = (page, name) => page.getByRole('button', { name, exact: true })
const field = (page, name) => page.getByLabel(name, { exact: true })

async function ownerProfile(page) {
  await signIn(page, 'owner', account('journey'))
  const before = await read(page, '/api/owner-profile')
  // Check the migrated catalogue before this journey creates any of its own records.
  const starters = (await read(page, '/api/exercise-library')).items
  expect(starters).toHaveLength(49)
  expect(starters.every(item => item.status === 'active')).toBe(true)
  expect(starters.map(item => item.name)).toContain('Smith back squat')
  await button(page, 'Open profile menu').click()
  await page.getByRole('menuitem', { name: 'My Profile', exact: true }).click()
  await button(page, 'Edit').click()
  await expect(field(page, 'Owner email')).toBeDisabled()
  await field(page, 'Owner name').fill('Journey Owner')
  await field(page, 'Owner phone number').fill('91234567')
  await field(page, 'Owner birthday').fill('1990-01-02')
  await field(page, 'Owner gender').selectOption('Other')
  await test.step('Back, stay and cancel without writing the profile', () => stayAndCancel(page, before))
  await button(page, 'Save').click()
  // The original heading differs only by case. Wait for the write before reloading.
  const [response] = await Promise.all([
    page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/owner-profile'),
    twice(page, button(page.getByRole('dialog', { name: 'Save Owner details?', exact: true }), 'Confirm')),
  ])
  expect(response.status()).toBe(200)
  const saved = await response.json()
  expect(saved).toMatchObject({
    id: before.id, email: before.email, version: before.version + 1, name: 'Journey Owner',
    phone_country_code: '+65', phone_number: '91234567', birthday: '1990-01-02', gender: 'Other',
  })
  const heading = page.getByRole('heading', { name: 'Journey Owner', exact: true })
  await expect(heading).toBeVisible()
  await page.reload()
  await expect(heading).toBeVisible()
  expect(await read(page, '/api/owner-profile')).toEqual(saved)
}

async function createExercise(page, name) {
  await page.goto('/#/exercises')
  await button(page, 'Add Exercise').click()
  await page.getByRole('textbox', { name: 'Exercise name', exact: true }).fill(name)
  await page.getByRole('combobox', { name: 'Category', exact: true }).selectOption('Lower Body')
  await confirm(page, 'Create Exercise')
  await page.locator('[data-created-row]').click()
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible()
  const matches = (await read(page, '/api/exercise-library')).items.filter(item => item.name === name)
  expect(matches).toHaveLength(1)
  expect(matches[0]).toMatchObject({ category: 'Lower Body', status: 'active' })
}

async function createPackage(page, token) {
  const name = 'Plan ' + token
  await page.goto('/#/packages/new')
  await field(page, 'Package name').fill(name)
  await field(page, 'Package session count').fill('2')
  await field(page, 'Package validity in days').fill('47')
  await confirm(page, 'Create Package')
  await page.locator('[data-created-row]').click()
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible()
  const pack = (await read(page, '/api/directory')).packages.find(p => p.name === name)
  expect(pack).toMatchObject({ total_sessions: 2, validity_days: 47, status: 'active' })
  return pack
}

async function openHealth(page) {
  const menu = page.locator('details.profile-menu')
  await menu.waitFor()
  if (await page.getByRole('heading', { name: 'Health & Assessments', exact: true }).isVisible()) return
  if (await menu.locator('summary').isVisible() && await menu.getAttribute('open') === null) await menu.locator('summary').click()
  await button(menu, 'Health & Assessments').click()
}

async function forms(page, client) {
  await openHealth(page)
  const container = process.env.FITFINITY_MASTER_CONTAINER
  if (!/^[a-f0-9]{64}$/.test(container)) throw new Error('Expected the isolated Compose test container')
  await button(page, 'Share All 11 Forms').click()
  const download = page.waitForEvent('download')
  await button(page, 'Download All as ZIP').click()
  const input = await readFile(await (await download).path())
  const buffer = execFileSync('docker', ['exec', '-i', container, 'python', '-m', 'scripts.master-form'], { input })
  await button(page.getByRole('dialog'), 'Close dialog').click()
  const choice = page.waitForEvent('filechooser')
  await button(page, 'Import Forms').click()
  const name = '35_Static_Balance_Assessment_Form.pdf'
  await (await choice).setFiles({ name, mimeType: 'application/pdf', buffer })
  const review = page.getByRole('dialog')
  await expect(review.getByText('Static Balance', { exact: true })).toBeVisible()
  await expect(review).toContainText('replaces all answers, including blanks')
  await twice(page, button(review, 'Import'))
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.reload()
  await openHealth(page)
  await button(page, 'Static Balance — Draft').click()
  await button(page, 'Resume Draft').click()
  await expect(field(page, 'Eyes open — trial 1 (seconds)')).toHaveValue('12')
  const originals = await read(page, '/api/people/' + client.people[0].id + '/assessment-pdfs/originals')
  expect(originals.items).toHaveLength(1)
  const retained = await read(page, '/api/assessment-pdf-originals/' + originals.items[0].id)
  expect(retained).toEqual({ filename: name, content: buffer.toString('base64') })
  await page.reload()
}

async function checkBooking(page, { bookings, booking, start, trainerId, review, sessionPath, change }) {
  const next = new Date(start + 'T00:00:00Z')
  next.setUTCDate(next.getUTCDate() + 7)
  expect(bookings.map(b => b.date).sort()).toEqual([start, next.toISOString().slice(0, 10)])
  for (const item of bookings) expect(item).toMatchObject({ trainerId, startsAt: '18:00', endsAt: '19:00' })
  // A stale submission from the original review must not overwrite the rescheduled booking.
  const stale = await post(page, sessionPath + '/booking', { expected: review.expected, ...change, startsAt: '01:00', endsAt: '02:00' })
  expect(stale.status()).toBe(409)
  expect((await read(page, sessionPath + '/details')).session).toMatchObject({ id: booking.id, ...change })
}

async function secondClient(page, { client, token, trainerId, template, start, weekday }) {
  await page.goto('/#/clients')
  await expect(button(page, 'Add Client')).toBeVisible()
  const second = await onboardClient(page, 'Second ' + token, 'other-' + token + '@example.test', trainerId, template.id, start, weekday, true)
  expect(second.id).not.toBe(client.id)
  // Correct a newly assigned client before the first booking, without opening coaching access.
  const panel = page.locator('.panel').filter({ has: page.getByRole('heading', { name: 'General Information', exact: true }) })
  await button(panel, 'Edit').click()
  await expect(panel.getByLabel('Remarks')).toHaveCount(0)
  await field(panel, 'Client phone number').fill('91234568')
  await button(panel, 'Save').click()
  await button(page.getByRole('dialog'), 'Confirm').click()
  const mobile = panel.locator('.info-row').filter({ has: page.getByText('Mobile Number', { exact: true }) }).locator('strong')
  await expect(mobile).toHaveText('+65 9123 4568')
  await page.reload()
  await expect(mobile).toHaveText('+65 9123 4568')
  const updated = (await read(page, '/api/directory')).clients.find(row => row.id === second.id)
  expect(updated.people[0].phone_number).toBe('91234568')
  expect(updated.purchases).toEqual(second.purchases)
  await openHealth(page)
  await expect(button(page, 'Share All 11 Forms')).toBeEnabled()
  await expect(button(page, 'Import Forms')).toBeEnabled()
  await button(page, 'Static Balance — Not filled').click()
  await field(page, 'Eyes open — trial 1 (seconds)').fill('12')
  await button(page, 'Save as Draft').click()
  await expect(button(page, 'Static Balance — Draft')).toBeVisible()
  const menu = page.locator('details.profile-menu')
  await menu.waitFor()
  if (await menu.locator('summary').isVisible() && await menu.getAttribute('open') === null) await menu.locator('summary').click()
  await button(menu, 'Package').click()
  await expect(button(page, 'Add Package')).toBeEnabled()
  await expect(button(page, 'Deactivate Package')).toBeEnabled()
  const { sessions } = await read(page, '/api/session-calendar')
  const created = sessions.filter(row => row.clientId === second.id)
  expect(created).toHaveLength(2)
  for (const row of created) expect(row).toMatchObject({ trainerId, startsAt: '19:00', endsAt: '20:00' })
}

async function plan(page, exercise, planExercises) {
  // Compare the first page against an independent read, outside the portal cache.
  const library = await read(page, '/api/exercise-library')
  const active = library.items.filter(item => item.status === 'active').slice(0, 10).map(item => item.name)
  expect(active).toContain(exercise)
  await planExercises(page, exercise, async () => {
    const menu = field(page, 'Exercise 1 choices')
    const choices = menu.locator('.exercise-picker-group button')
    await expect(field(menu, 'Search exercise 1')).toHaveValue('')
    await expect(menu).toBeInViewport({ ratio: 0.99 })
    await expect(choices.first()).toBeInViewport()
    await expect.poll(async () => (await choices.allTextContents()).sort())
      .toEqual(active.sort())
    await expect(button(menu, 'Custom Exercise')).toBeVisible()
    await field(menu, 'Search exercise 1').fill('Smith back squat')
    await expect(button(menu, 'Smith back squat')).toBeVisible()
  })
}

async function payment(page, { booking, trainerId, client }) {
  const cycles = await read(page, '/api/remuneration')
  const records = cycles.flatMap(cycle => cycle.trainers).filter(record => record.trainerId === trainerId && record.rows.some(row => row.sessionId === booking.id))
  expect(records).toHaveLength(1)
  expect(records[0].sessions).toBe(1)
  const items = records[0].rows.filter(row => row.sessionId === booking.id)
  expect(items).toHaveLength(1)
  expect(items[0]).toMatchObject({ status: 'completed', billable: true, clientId: client.id })
  expect(records[0].amountCents).toBe(items[0].amountCents)
}

async function exportSession(page, { exercise, savedClip, booking }) {
  // Capture only the browser handoff. The authenticated media and PDF paths stay real.
  await page.evaluate(() => {
    window.handoffs = []
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: ({ files }) => files.every(file => file instanceof File) })
    Object.defineProperty(navigator, 'share', { configurable: true, value: async ({ files }) => {
      window.handoffs.push(await Promise.all(files.map(async file => ({
        type: file.type, bytes: Array.from(new Uint8Array(await file.arrayBuffer())),
      }))))
    } })
  })
  await button(page, 'Export Summary').click()
  await expect(field(page, 'Include video for ' + exercise)).toBeChecked()
  const download = page.waitForEvent('download')
  await button(page, 'Download ZIP').click()
  const archive = await readFile(await (await download).path())
  const archiveProof = execFileSync('python3', ['-c', `
import io, sys, zipfile
with zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())) as bundle:
    pdf, = [name for name in bundle.namelist() if name.lower().endswith('.pdf')]
    clip, = [name for name in bundle.namelist() if name != pdf]
    import hashlib
    assert clip.startswith("1-") and clip.endswith(".mp4")
    data = bundle.read(clip)
    assert data[4:8] == b"ftyp" and b"avc1" in data and b"mp4a" in data
    assert data.index(b"moov") < data.index(b"mdat")
    sys.stdout.buffer.write(hashlib.sha256(data).digest())
    sys.stdout.buffer.write(bundle.read(pdf))
`], { input: archive })
  const bytes = archiveProof.subarray(32)
  expect(bytes.subarray(0, 5).toString()).toBe('%PDF-')
  expect(bytes.subarray(-16).toString()).toContain('%%EOF')
  const share = button(page, 'Share files')
  await expect(share).toBeEnabled()
  expect(await page.evaluate(() => window.handoffs.length)).toBe(0)
  await share.click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const handoffs = await page.evaluate(() => window.handoffs)
  expect(handoffs).toHaveLength(1)
  expect(handoffs[0]).toHaveLength(2)
  expect(handoffs[0][0].type).toBe('application/pdf')
  expect(Buffer.from(handoffs[0][0].bytes).equals(bytes)).toBe(true)
  const clip = handoffs[0][1]
  expect(clip.type).toBe('video/mp4')
  expect(createHash('sha256').update(Buffer.from(clip.bytes)).digest()).toEqual(archiveProof.subarray(0, 32))
  if (savedClip.type === 'video/webm') {
    // A deferred upload keeps the original fixture. The recipient gets an indexed MP4.
    expect(Buffer.from(savedClip.bytes).equals(await readFile('tests/fixtures/tone-one-second.webm'))).toBe(true)
    const duration = await page.evaluate(async clip => {
      const player = document.createElement('video')
      const url = URL.createObjectURL(new Blob([Uint8Array.from(clip.bytes)], { type: clip.type }))
      try {
        player.src = url
        return await new Promise((resolve, reject) => {
          player.onloadedmetadata = () => resolve(player.duration)
          player.onerror = () => reject(new Error('Unplayable shared MP4'))
        })
      } finally { URL.revokeObjectURL(url) }
    }, clip)
    expect(Math.abs(duration - 1)).toBeLessThan(0.2)
  } else {
    expect(savedClip.type).toBe('video/mp4')
    expect(Buffer.from(clip.bytes).equals(Buffer.from(savedClip.bytes))).toBe(true)
  }
  expect((await read(page, '/api/sessions/' + booking.id + '/details')).whatsappOpenCount).toBe(0)
}

const step = (title, action) => (...args) => test.step(title, () => action(...args))

test('Owner and Trainer complete one stateful client journey', async ({ page, browserName }, info) => {
  const verifyWrites = captureWrites(page)
  await test.step('Owner edits profile and reloads', () => ownerProfile(page))
  const result = await test.step('Invite, purchase, switch roles, plan, record, sign twice and complete', () =>
    runSessionJourney(page, browserName, info, {
      twice,
      concurrentSummaries,
      editBooking: step('Reschedule through the session editor with a rapid repeat press', editBooking),
      preserveDraft: step('Preserve the exercise draft offline and after cancelling Save', preserveDraft),
      createExercise: step('Create an exercise through the library', createExercise),
      createPackage: step('Create a new package', createPackage),
      forms: step('Export eleven forms and import an edited draft', forms),
      checkBooking: step('Check both dates and reject a stale booking', checkBooking),
      secondClient: step('Trainer creates a separate client without overlapping slots', secondClient),
      plan: step('Trainer checks the unfiltered exercise library, selects a result and saves the plan', plan),
    }))
  await test.step('Verify one write per repeated action', () => verifyWrites(result.booking.id))
  await test.step('Count the exact session once in remuneration', () => payment(page, result))
  await test.step('Download session PDF and share it with the exact saved video', () => exportSession(page, result))
})
