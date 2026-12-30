import { checkTimeRow, removeAvailability } from './availability-controls.js'
import { recoverPortalOnReturn, expectBackgroundReadFailure } from './fixtures.js'
import { directoryData, directoryId, onboardingPolicy } from '../src/test/directory.js'
import { expect, passwordSignIn, test, verifyAuthenticator } from './auth-api-fixture.js'

async function openAvailability(page, staffApi, supervised = false) {
  const state = staffApi.state
  state.step = 'SOFTWARE_TOKEN_MFA'
  state.user = { ...state.user, role: 'trainer', id: directoryId(902), trainerId: directoryId(1), name: 'API Trainer' }
  state.directory = { ...directoryData(), viewerId: state.user.id, packages: [], clientOnboardingPolicy: onboardingPolicy, trainerAvailabilityWrites: true, personalMessages: true, requestCancellationWrites: true }
  state.directory.trainers[0].approve_availability = supervised
  state.messageRecords = []
  await page.goto(staffApi.origin)
  await passwordSignIn(page)
  await verifyAuthenticator(page)
  await page.goto(`${staffApi.origin}/#/my-profile`)
  const menu = page.locator('details.profile-menu')
  if (await menu.locator('summary').isVisible() && await menu.getAttribute('open') === null) await menu.locator('summary').click()
  await menu.getByRole('button', { name: 'Availability', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Approved Availability', exact: true })).toBeVisible()
  if (supervised) return
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await removeAvailability(page)
}
async function submit(page) {
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByRole('dialog', { name: 'Save availability?', exact: true }).getByRole('button', { name: 'Confirm', exact: true }).click()
}

test('API blocked availability preserves approved hours without a request', async ({ page, staffApi }) => {
  await openAvailability(page, staffApi, true)
  await expect(page.getByRole('button', { name: /^(Request Change|Edit|Send Request)$/ })).toHaveCount(0)
  await expect(page.getByText('10:00 – 11:00', { exact: true })).toBeVisible()
  expect(staffApi.state.directory.trainers[0].availability).toHaveLength(1)
  expect(staffApi.state.messageRecords).toHaveLength(0)
})
test('API direct availability save survives a failed directory refresh without resubmission', async ({ page, staffApi }) => {
  await openAvailability(page, staffApi, false)
  staffApi.state.availabilityRefreshFailure = true
  await submit(page)
  await expectBackgroundReadFailure(page)
  staffApi.state.unavailable = false
  await recoverPortalOnReturn(page)
  await expect(page.getByRole('heading', { name: 'Approved Availability', exact: true })).toBeVisible()
  await expect(page.getByText('10:00 – 11:00', { exact: true })).toHaveCount(0)
  expect(staffApi.state.directory.trainers[0].availability).toEqual([])
  expect(staffApi.state.availabilityAttempts).toHaveLength(1)
})
test('API availability keeps an uncommitted intent until its explicit original retry', async ({ page, staffApi }) => {
  await openAvailability(page, staffApi)
  await checkTimeRow(page)
  staffApi.state.availabilityAbsentUnknown = true
  await submit(page)
  await expect(page.getByRole('alert').first()).toContainText('We couldn’t confirm the change.')
  await expect(page.getByText('We couldn’t confirm the change.', { exact: true })).toHaveCount(1)
  await expect(page.getByRole('heading', { name: 'Edit Availability', exact: true })).toBeVisible()
  expect(staffApi.state.availabilityAttempts).toHaveLength(1)
  await submit(page)
  await expect(page.getByRole('heading', { name: 'Approved Availability', exact: true })).toBeVisible()
  const attempts = staffApi.state.availabilityAttempts
  expect(attempts).toHaveLength(2)
  expect(attempts[1]).toEqual(attempts[0])
  expect(staffApi.state.messageRecords).toHaveLength(0)
  expect(staffApi.state.directory.trainers[0].availability).toEqual([])
})
test('API committed interrupted availability reconciles automatically without a duplicate proposal', async ({ page, staffApi }) => {
  await openAvailability(page, staffApi)
  staffApi.state.availabilityUnknown = true
  await submit(page)
  await expect(page.getByRole('heading', { name: 'Approved Availability', exact: true })).toBeVisible()
  expect(staffApi.state.availabilityAttempts).toHaveLength(1)
  expect(staffApi.state.messageRecords).toHaveLength(0)
  expect(staffApi.state.directory.trainers[0].availability).toEqual([])
})
