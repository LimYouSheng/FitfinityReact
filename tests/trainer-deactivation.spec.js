import { directoryData, directoryId } from '../src/test/directory.js'
import { trainerDeactivationReview } from '../src/test/trainerDeactivation.js'
import { checkProtectedDialog } from './dialog-dismissal.js'
import { expect, signIn, test as staff } from './navigation-api-fixture.js'
import { mockPhysicalOrientation } from './physical-orientation.js'
import { attachPointerEvents, cancelAndLeave, checkAvailable, confirmAndReopen, openReplacementReview, scrollAndChoose } from './trainer-replacements.js'

const test = staff.extend({
  page: async ({ page }, use) => {
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await use(page)
    expect(errors).toEqual([])
  },
})

const scrollTitle = 'trainer reassignment dropdown waits for release and permits scrolling from the field'

test.afterEach(async ({ page }, testInfo) => {
  if (testInfo.title === scrollTitle) await attachPointerEvents(page, testInfo)
})

function replacementRecords(state, count) {
  const directory = { ...directoryData(), viewerId: state.user.id, trainerDeactivationWrites: true, personalMessages: true }
  const [trainer] = directory.trainers
  const [client] = directory.clients
  const [booking] = trainerDeactivationReview().sessions
  const [free] = booking.choices
  const busy = { id: directoryId(32), name: 'Busy Trainer', version: 1, error: 'Already booked' }
  const inactive = directoryId(33)
  directory.trainers.push(
    { ...trainer, id: free.id, name: free.name, email: 'free@example.test', availability: [] },
    { ...trainer, id: busy.id, name: busy.name, email: 'busy@example.test', availability: [] },
    { ...trainer, id: inactive, name: 'Inactive Trainer', email: 'inactive@example.test', status: 'inactive', availability: [] },
  )
  client.purchases[0].used = 0
  // Controlled responses exercise the dropdown. The API suite creates the actual conflict.
  const rows = Array.from({ length: count }, (_, i) => ({
    ...booking, id: directoryId(50 + i), date: '2026-10-' + String(i + 1).padStart(2, '0'), choices: [busy, free],
  }))
  state.step = 'SOFTWARE_TOKEN_MFA'
  state.directory = directory
  state.messageRecords = []
  state.trainerDeactivationSessions = rows
  return { trainer, client, free, busy, inactive, rows }
}

async function openReview(page, staffApi, count, viewport) {
  const records = replacementRecords(staffApi.state, count)
  const { trainer, client } = records
  await page.goto(staffApi.origin)
  await signIn(page, staffApi)
  if (viewport) await page.setViewportSize(viewport)
  const { dialog, controls } = await openReplacementReview(page, trainer, client.name, count)
  return { ...records, dialog, controls }
}

function unchanged(state, trainer, rows) {
  expect(trainer.status).toBe('active')
  expect(state.trainerDeactivationAttempts ?? []).toEqual([])
  expect(state.trainerDeactivationReceipts.size).toBe(0)
  expect(state.trainerDeactivationSavedSessions).toBeUndefined()
  expect(rows.every(row => row.trainerId === trainer.id)).toBe(true)
}

test(scrollTitle, async ({ page, staffApi, browserName, hasTouch }) => {
  await mockPhysicalOrientation(page)
  const { trainer, client, free, dialog, controls, rows } = await openReview(page, staffApi, 10, { width: 390, height: 480 })
  const before = structuredClone(rows)
  await scrollAndChoose({ page, browserName, hasTouch, dialog, clientName: client.name, replacementId: free.id })
  await cancelAndLeave(page, dialog, controls, free.id)
  unchanged(staffApi.state, trainer, rows)
  expect(staffApi.state.trainerDeactivationSessions).toEqual(before)
})

test('trainer deactivation offers free replacements only and saves the chosen assignment', async ({ page, staffApi, hasTouch }) => {
  const { state } = staffApi
  const { trainer, client, free, busy, inactive, dialog, controls, rows } = await openReview(page, staffApi, 1)
  const before = structuredClone(client)
  await checkAvailable(controls, { current: trainer.id, busy: busy.id, inactive, free: free.id })
  const confirm = dialog.getByRole('button', { name: 'Deactivate Trainer', exact: true })
  await expect(confirm).toBeDisabled()
  await controls.selectOption(free.id)
  await expect(confirm).toBeEnabled()
  await checkProtectedDialog(page, hasTouch, dialog)
  await expect(controls).toHaveValue(free.id)
  unchanged(state, trainer, rows)
  await confirmAndReopen(page, dialog, trainer)
  expect(state.trainerDeactivationAttempts).toHaveLength(1)
  expect(state.trainerDeactivationAttempts[0].body.replacements).toEqual({ [rows[0].id]: free.id })
  expect(state.trainerDeactivationReceipts.size).toBe(1)
  expect(trainer.status).toBe('inactive')
  expect(state.directory.clients).toEqual([before])
  expect(state.trainerDeactivationSavedSessions).toEqual([{ ...rows[0], trainerId: free.id, purchaseId: before.purchases[0].id }])
})
