import { checkPersonalEdits, matchSunday, offerSunday } from './trainer-matching.js'
import {
  checkDuplicateTrainerEmail, confirmTrainer, correctTrainerEmail, editTrainerReview,
  fillTrainerQualification, setTrainerRatesAndPermissions,
} from './trainer-confirmation.js'
import {
  begin, checkPendingAvailability, checkTrainerAvailability, checkTrainerBack,
  checkTrainerEmail, checkTrainerFields, checkTrainerLeave, heading, next, noOverflow, openAddTrainer, ready,
  reviewLongQualifications, reviewRestrictedSchedule, reviewTrainer, stayOnTrainerReview,
} from './trainer-onboarding.js'
import { onboardingPolicy } from '../src/test/directory.js'
import { passwordSignIn, verifyAuthenticator } from './auth-api-fixture.js'
import { confirmCreation } from './creation-feedback.js'
import { chooseInvitationPassword } from './invitation-password.js'
import { expect, signIn, test as staff } from './navigation-api-fixture.js'
import { fillClientRequiredFields } from './required-fields.js'
import { signOut } from './staff-navigation.js'
import { setTrainerCreationDirectory } from './trainer-creation-api-fixture.js'

const test = staff.extend({
  baseURL: async ({ staffApi }, use) => use(staffApi.origin),
  page: async ({ page, staffApi }, use) => {
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    const { state } = staffApi
    state.step = 'SOFTWARE_TOKEN_MFA'
    setTrainerCreationDirectory(state)
    Object.assign(state.directory, { clientCreation: true, clientOnboardingPolicy: onboardingPolicy })
    await page.goto(staffApi.origin)
    await signIn(page, staffApi)
    await use(page)
    expect(errors).toEqual([])
  },
})

const schedulesOff = {
  approve_availability: true, approve_session_time: true, approve_session_trainer: true, approve_weekly_schedule: true,
  can_add_client: true, can_manage_packages: true, can_exchange_health_forms: true,
}

function unchanged({ state }, before, attempts = 0) {
  expect(state.directory).toEqual(before)
  expect(state.trainerCreationAttempts ?? []).toHaveLength(attempts)
  expect(state.trainerCreationReceipts?.size ?? 0).toBe(0)
  expect(state.invitedTrainer).toBeUndefined()
  expect(state.messageRecords).toEqual([])
}

async function create(page, { state }, name = 'M3 New Trainer', email = 'm3-trainer@example.com', attempts = 1) {
  await confirmTrainer(page, name)
  await page.locator('[data-created-row]').click()
  await expect(page.getByRole('heading', { name, level: 1, exact: true })).toBeVisible()
  await expect(page.getByRole('dialog', { name: 'Leave without saving?', exact: true })).toHaveCount(0)
  expect(state.trainerCreationAttempts).toHaveLength(attempts)
  const rows = state.directory.trainers.filter(row => row.email === email)
  expect(rows).toMatchObject([{ name, status: 'active', awaiting_first_sign_in: true }])
  expect([...state.trainerCreationReceipts.values()]).toEqual([{ id: rows[0].id, invitation: 'sent' }])
  expect(state.invitedTrainer).toMatchObject({ role: 'trainer', trainerId: rows[0].id, name, email })
  return rows[0]
}

// A new authenticated session gets only the linked Trainer and their clients.
// The connected API suite verifies the server applies this same restriction.
async function enterTrainer(page, { state }, trainer) {
  await page.getByRole('button', { name: 'Home', exact: true }).click()
  await signOut(page)
  expect(state.signedIn).toBe(false)
  const { directory } = state
  state.user = state.invitedTrainer
  state.step = 'NEW_PASSWORD_REQUIRED'
  state.directory = {
    ...directory, viewerId: state.user.id, trainers: [{ ...trainer, awaiting_first_sign_in: false }],
    clients: directory.clients.filter(row => row.trainer_id === trainer.id), packages: [],
    trainerCreation: false, trainerOnboardingPolicy: undefined, trainerPersonalWrites: true,
  }
  await passwordSignIn(page, trainer.email)
  await chooseInvitationPassword(page, 'enrolled-journey-passphrase')
  await expect(page.getByLabel('Authenticator setup key')).toBeVisible()
  await verifyAuthenticator(page)
  await expect(page.locator('.portal-shell')).toHaveAttribute('data-user-id', state.user.id)
  await expect(page.locator('.portal-shell')).toHaveAttribute('aria-busy', 'false')
  await expect(page.getByRole('heading', { name: 'Welcome back, ' + trainer.name, exact: true })).toBeVisible()
}

async function notice(page, staffApi, unread) {
  const response = await page.request.get(staffApi.origin + '/api/messages')
  expect(response.status()).toBe(200)
  const messages = await response.json()
  expect(messages).toMatchObject([{
    kind: 'trainer_created', recipientUserId: staffApi.state.user.id, trainerId: staffApi.state.invitedTrainer.trainerId,
    read: !unread, readAt: unread ? null : expect.any(String),
  }])
  await expect(page.locator('.message-button')).toHaveAttribute('aria-description', unread ? '1 unread' : '0 unread')
  return messages[0]
}

async function tab(page, name) {
  const menu = page.locator('.profile-menu')
  await expect(menu).toBeVisible()
  if (await menu.locator('summary').isVisible()) await menu.locator('summary').click()
  await menu.getByRole('button', { name, exact: true }).click()
}

test('M3 Add Trainer shows one validated section, required fields and default rates', async ({ page, staffApi }) => {
  await openAddTrainer(page)
  const before = structuredClone(staffApi.state.directory)
  await checkTrainerFields(page)
  unchanged(staffApi, before)
  await noOverflow(page)
})

test('M3 owner creates a trainer with rates, phone, availability, controls, identity and routed messages', async ({ page, staffApi }) => {
  await begin(page)
  await setTrainerRatesAndPermissions(page)
  const trainer = await create(page, staffApi)
  expect(trainer).toMatchObject({
    phone_country_code: '+60', phone_number: '123456789', birthday: '1990-01-02',
    peak_rate_cents: 8550, off_peak_rate_cents: 6000, ...schedulesOff,
    availability: [{ weekday: 6, starts_at: '10:00', ends_at: '12:00' }],
  })
  await tab(page, 'Availability')
  await expect(heading(page, 'Approved Availability')).toBeVisible()
  await expect(page.locator('.week-row').filter({ hasText: 'Sunday' }).locator('.hours')).toHaveText('10:00 – 12:00')
  await page.reload()
  await expect(page.getByRole('heading', { name: 'M3 New Trainer', level: 1, exact: true })).toBeVisible()
  const confirmation = await notice(page, staffApi, false)
  expect(confirmation.readAt).toBe(confirmation.createdAt)
  expect(confirmation.title).toBe('New trainer created: M3 New Trainer')
  await enterTrainer(page, staffApi, trainer)
  const welcome = await notice(page, staffApi, true)
  expect(welcome.title).toBe('Welcome to OneFitfinity')
  expect(welcome.id).not.toBe(confirmation.id)
})

test('M3 trainer reset and Back preserve other sections, rates and controls without saving', async ({ page, staffApi }) => {
  const before = structuredClone(staffApi.state.directory)
  await checkTrainerBack(page)
  unchanged(staffApi, before)
})

test('M3 trainer availability blocks overlaps and pending days and retains compact controls', async ({ page, staffApi }) => {
  const before = structuredClone(staffApi.state.directory)
  await checkTrainerAvailability(page)
  unchanged(staffApi, before)
})

test('M3 trainer confirmation can be cancelled and retried without duplicate records', async ({ page, staffApi }) => {
  await begin(page)
  await ready(page)
  await reviewTrainer(page)
  const before = structuredClone(staffApi.state.directory)
  await page.getByRole('button', { name: 'Create Trainer', exact: true }).click()
  await page.getByRole('dialog', { name: 'Create M3 New Trainer?', exact: true }).getByRole('button', { name: 'Cancel', exact: true }).click()
  unchanged(staffApi, before)
  await create(page, staffApi)
})

test('M3 duplicate trainer email leaves the draft recoverable and writes nothing until corrected', async ({ page, staffApi }) => {
  const email = 'trainer@fixture.test'
  const before = structuredClone(staffApi.state.directory)
  const original = rows => rows.filter(row => row.email === email)
  expect(original(before.trainers)).toMatchObject([{ name: 'API Trainer' }])
  await begin(page, 'M3 Duplicate Trainer', email.toUpperCase())
  await ready(page)
  await confirmTrainer(page, 'M3 Duplicate Trainer', false)
  await checkDuplicateTrainerEmail(page)
  unchanged(staffApi, before, 1)
  await correctTrainerEmail(page, 'corrected@example.com')
  await create(page, staffApi, 'M3 Duplicate Trainer', 'corrected@example.com', 2)
  expect(original(staffApi.state.directory.trainers)).toEqual(original(before.trainers))
})

test('M3 trainer Cancel uses the existing unsaved-edit guard and returns to Trainers', async ({ page, staffApi, hasTouch }) => {
  const before = structuredClone(staffApi.state.directory)
  await checkTrainerLeave(page, hasTouch)
  unchanged(staffApi, before)
})

test('M3 a newly created Trainer matches automatically and sees the assigned client after sign-in', async ({ page, staffApi }) => {
  await begin(page)
  await offerSunday(page)
  const trainer = await create(page, staffApi)
  await page.goto('/#/clients/new')
  await page.getByLabel('Client name', { exact: true }).fill('Assigned To New Trainer')
  await fillClientRequiredFields(page)
  await page.getByRole('checkbox', { name: 'Add package now' }).check()
  await next(page, 'Package Details')
  await page.getByLabel('Available from', { exact: true }).fill('2027-06-07')
  await matchSunday(page, trainer.id)
  await next(page, 'Review & Confirm')
  await expect(heading(page, 'Review & Confirm')).toBeVisible()
  await page.getByRole('button', { name: 'Create Client', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Create Assigned To New Trainer?', exact: true })).toBeVisible()
  await confirmCreation(page)
  await page.locator('[data-created-row]').click()
  await expect(page.getByRole('heading', { name: 'Assigned To New Trainer', level: 1, exact: true })).toBeVisible()
  expect(staffApi.state.clientCreationBody).toMatchObject({
    trainerId: trainer.id, fixedWeeklySchedule: [{ day: 'Sunday', from: '14:00', to: '15:00' }],
  })
  expect(staffApi.state.clientCreationReceipts.size).toBe(1)
  await enterTrainer(page, staffApi, trainer)
  expect(staffApi.state.directory.clients).toMatchObject([{
    name: 'Assigned To New Trainer', trainer_id: trainer.id, purchases: [{ trainer_id: trainer.id, purchased_trainer_id: trainer.id }],
  }])
  await page.evaluate(() => { location.hash = '#/my-profile' })
  await expect(page.getByRole('heading', { name: 'M3 New Trainer', level: 1, exact: true })).toBeVisible()
  await checkPersonalEdits(page)
  await page.evaluate(() => { location.hash = '#/clients' })
  await expect(page.getByRole('heading', { name: 'Clients', level: 1, exact: true })).toBeVisible()
  await expect(page.getByText('Assigned To New Trainer', { exact: true })).toBeVisible()
  await expect(page.getByText('API Client', { exact: true })).toHaveCount(0)
})

test('M3 trainer summary shows all sections and saves the reviewed rate and approval quick edits once', async ({ page, staffApi }) => {
  await begin(page)
  await fillTrainerQualification(page)
  const before = structuredClone(staffApi.state.directory)
  await editTrainerReview(page)
  unchanged(staffApi, before)
  const trainer = await create(page, staffApi)
  expect(trainer).toMatchObject({ peak_rate_cents: 9550, off_peak_rate_cents: 5500, qualifications: 'ACE qualification', ...schedulesOff })
})

test('M3 trainer summary General Information edit cannot return with an invalid required email', async ({ page, staffApi }) => {
  const before = structuredClone(staffApi.state.directory)
  await checkTrainerEmail(page)
  unchanged(staffApi, before)
})

test('M3 trainer summary availability quick edit checks pending blocks and preserves the other draft sections', async ({ page, staffApi }) => {
  await reviewRestrictedSchedule(page)
  const before = structuredClone(staffApi.state.directory)
  await checkPendingAvailability(page)
  unchanged(staffApi, before)
})

test('M3 long form summary wraps without overflow and Cancel retains the whole draft when staying', async ({ page, staffApi }) => {
  const longText = await reviewLongQualifications(page)
  const before = structuredClone(staffApi.state.directory)
  await stayOnTrainerReview(page, longText)
  unchanged(staffApi, before)
})
