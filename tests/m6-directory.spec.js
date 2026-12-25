import { expandFilters } from './expand-filters.js'
import { recoverPortalOnReturn, expectBackgroundReadFailure } from './fixtures.js'
import { directoryData, directoryId } from '../src/test/directory.js'
import { expect, passwordSignIn, test, verifyAuthenticator } from './auth-api-fixture.js'
import { fillClientRequiredFields } from './fixtures.js'

async function profileTab(page, name) {
  const menu = page.locator('details.profile-menu')
  const button = menu.getByRole('button', { name, exact: true })
  const summary = menu.locator('summary')
  if (await summary.isVisible() && await menu.getAttribute('open') === null) await summary.click()
  await button.click()
}
async function openDirectory(page, staffApi, legacy = false) {
  staffApi.state.step = 'SOFTWARE_TOKEN_MFA'
  staffApi.state.directory = directoryData()
  if (legacy) delete staffApi.state.directory.packagePolicy
  await page.goto(staffApi.origin)
  await passwordSignIn(page)
  await verifyAuthenticator(page)
}

async function beginApiClient(page, staffApi, { admin = false, minutes = 45 } = {}) {
  await openDirectory(page, staffApi)
  Object.assign(staffApi.state.directory, { clientCreation: true, clientOnboardingPolicy: {
    defaultCountryCode: '+65', defaultRelationship: 'Spouse', weeklyFrequencies: [1, 2, 3, 4, 5, 6, 7], freeGymMinimumFrequency: 2, availability: { from: '18:00', to: '19:00' },
  } })
  if (admin) {
    staffApi.state.user = { ...staffApi.state.user, role: 'admin', name: 'API Admin' }
    delete staffApi.state.directory.trainers[0].peak_rate_cents
    delete staffApi.state.directory.trainers[0].off_peak_rate_cents
  }
  await page.reload()
  await page.getByRole('button', { name: 'View Clients', exact: true }).click()
  await page.getByRole('button', { name: 'Add Client', exact: true }).click()
  await page.getByLabel('Client name', { exact: true }).fill('Created API Client')
  await fillClientRequiredFields(page)
  await page.getByRole('checkbox', { name: 'Add package now' }).check()
  await page.getByRole('button', { name: 'Continue to Package Details', exact: true }).click()
  await page.getByLabel('Available from', { exact: true }).fill('2027-06-07')
  await page.getByRole('button', { name: 'Continue to Client Availability', exact: true }).click()
  await page.getByLabel('Session length (minutes)', { exact: true }).fill(String(minutes))
  await page.getByLabel('Availability from', { exact: true }).fill('09:00')
  await page.getByLabel('Availability to', { exact: true }).fill('12:00')
  await page.getByRole('button', { name: 'Monday', exact: true }).click()
  await page.getByRole('button', { name: 'Add Time', exact: true }).click()
  await page.getByRole('button', { name: 'Continue to Trainer Matching', exact: true }).click()
}

test('API client creation retries matching and recovers the original save through a directory outage', async ({ page, staffApi }) => {
  staffApi.state.clientMatchFailure = true
  await beginApiClient(page, staffApi)
  await expect(page.locator('.onboarding-matching').getByText('Waiting for content…', { exact: true })).toBeVisible()
  await expect(page.getByLabel('Matched trainer', { exact: true }).locator('option:checked')).toHaveText('Unavailable')
  await expect(page.getByText(/No active trainer is free for every session/)).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Continue to Review & Confirm', exact: true })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Back to Client Availability', exact: true })).toBeEnabled()
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('fitfinity:navigation', { detail: { path: location.hash } })))
  await expect(page.getByLabel('Matched trainer', { exact: true })).toHaveValue(directoryId(1))
  await expect(page.getByLabel('Fixed Weekly Schedule')).toContainText('10:00–10:45')
  await page.getByRole('button', { name: 'Continue to Review & Confirm', exact: true }).click()
  staffApi.state.clientCreateUnknown = true
  staffApi.state.clientCreationReads = []
  staffApi.state.clientCreationUnavailable = true
  await page.getByRole('button', { name: 'Create Client', exact: true }).click()
  // Wait for the actual receipt requests before checking the resulting banner.
  const interrupted = page.waitForResponse(response => response.request().method() === 'POST' && response.url().endsWith('/api/clients'))
  await page.getByRole('dialog', { name: 'Create Created API Client?', exact: true }).getByRole('button', { name: 'Confirm', exact: true }).click()
  const response = await interrupted
  expect(response.status()).toBe(503)
  const key = await response.request().headerValue('Idempotency-Key')
  expect(key).toBeTruthy()
  await expect.poll(() => staffApi.state.clientCreationReads).toEqual([key, key, key])
  await expect(page.getByRole('alert')).toHaveText('We couldn’t confirm the change.')
  staffApi.state.clientCreationUnavailable = false
  expect(staffApi.state.mutations.filter(m => m.path === '/api/clients')).toHaveLength(1)
  await expect(page.getByRole('button', { name: 'Create Client', exact: true })).toBeEnabled()
  await page.getByRole('button', { name: 'Close dialog', exact: true }).focus()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'Create Client', exact: true })).toBeFocused()
  staffApi.state.unavailable = true
  const outage = page.waitForResponse(r => r.request().method() === 'GET' && r.status() === 503 && !r.url().includes('/api/client-creations/'))
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await outage
  await expectBackgroundReadFailure(page)
  await expect(page.getByRole('button', { name: 'Create Client', exact: true })).toBeVisible()
  staffApi.state.unavailable = false
  await recoverPortalOnReturn(page)
  await page.getByRole('button', { name: 'Create Client', exact: true }).click()
  await page.locator('[data-created-row]').click()
  expect(staffApi.state.clientCreationReads).toEqual([key, key, key, key])
  await expect(page).toHaveURL(new RegExp(`#/clients/${directoryId(100)}$`))
  await expect(page.getByRole('heading', { name: 'Created API Client', exact: true })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Created API Client', exact: true })).toBeVisible()
  expect(staffApi.state.mutations.filter(m => m.path === '/api/clients')).toHaveLength(1)
  expect(staffApi.state.directory.clients.filter(c => c.name === 'Created API Client')).toHaveLength(1)
  expect(staffApi.state.clientCreationBody.fixedWeeklySchedule).toEqual([{ day: 'Monday', from: '10:00', to: '10:45' }])
  expect(staffApi.state.directory.clients.find(client => client.name === 'Created API Client').purchases[0].schedule)
    .toEqual([{ id: directoryId(104), weekday: 0, starts_at: '10:00:00', ends_at: '10:45:00' }])
  expect(staffApi.state.clientCreationBody.people[0].assessments).toEqual([])
})

test('API Admin client creation remains successful when the follow-up directory read fails', async ({ page, staffApi }) => {
  await beginApiClient(page, staffApi, { admin: true })
  await expect(page.getByLabel('Matched trainer', { exact: true })).toHaveValue(directoryId(1))
  await page.getByRole('button', { name: 'Continue to Review & Confirm', exact: true }).click()
  staffApi.state.clientCreateRefreshFailure = true
  await page.getByRole('button', { name: 'Create Client', exact: true }).click()
  await page.getByRole('dialog', { name: 'Create Created API Client?', exact: true }).getByRole('button', { name: 'Confirm', exact: true }).click()
  await expectBackgroundReadFailure(page)
  staffApi.state.unavailable = false
  await recoverPortalOnReturn(page)
  await page.getByRole('button', { name: 'View Created API Client' }).click()
  await expect(page).toHaveURL(new RegExp(`#/clients/${directoryId(100)}$`))
  await expect(page.getByRole('heading', { name: 'Created API Client', exact: true })).toBeVisible()
  expect(staffApi.state.mutations.filter(m => m.path === '/api/clients')).toHaveLength(1)
})

test('API client onboarding keeps creation blocked when the server finds no free cadence', async ({ page, staffApi }) => {
  await beginApiClient(page, staffApi, { minutes: 61 })
  await expect(page.getByLabel('Matched trainer', { exact: true })).toBeDisabled()
  await expect(page.getByText(/No active trainer is free for every session/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Continue to Review & Confirm', exact: true })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Back to Client Availability', exact: true })).toBeEnabled()
  await expect(page.getByRole('button', { name: 'Create Client', exact: true })).toHaveCount(0)
  expect(staffApi.state.mutations.filter(m => m.path === '/api/clients')).toHaveLength(0)
})

test('API trainer profile saves preserve verified email and cleared optional contacts across reload', async ({ page, staffApi }) => {
  await openDirectory(page, staffApi)
  staffApi.state.directory.trainerPersonalWrites = true
  staffApi.state.directory.trainerProfilePolicy = { defaultCountryCode: '+65', trainerTypes: ['Strength & Conditioning', 'Personal Trainer'] }
  await page.reload()
  await page.getByRole('button', { name: 'View Trainers', exact: true }).click()
  await page.getByRole('button', { name: 'View API Trainer', exact: true }).click()
  const panel = page.locator('.panel').filter({ has: page.getByRole('heading', { name: 'General Information', exact: true }) })
  await panel.getByRole('button', { name: 'Edit', exact: true }).click()
  await expect(page.getByLabel('Trainer email', { exact: true })).toHaveAttribute('readonly', '')
  await expect(page.getByLabel('Trainer email', { exact: true })).toBeDisabled()
  await page.getByLabel('Trainer name', { exact: true }).fill('Updated Trainer')
  await page.getByLabel('Trainer phone number', { exact: true }).fill('')
  await page.getByLabel('Trainer birthday', { exact: true }).click()
  await page.getByRole('dialog', { name: 'Trainer birthday calendar', exact: true }).getByRole('button', { name: 'Clear', exact: true }).click()
  const save = async () => {
    await panel.getByRole('button', { name: 'Save', exact: true }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true }).click()
  }
  staffApi.state.trainerDetailUnknown = true
  const receipt = page.waitForRequest(request => request.method() === 'GET' && request.url().includes('/api/trainer-detail-saves/'))
  await save()
  await receipt
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Updated Trainer', exact: true })).toBeVisible()
  await expect(panel.locator('.info-row').filter({ hasText: 'Mobile Number' }).locator('strong')).toHaveText('—')
  expect(staffApi.state.mutations.filter(m => m.path.endsWith('/personal-details'))).toHaveLength(1)
  await page.reload()
  await panel.getByRole('button', { name: 'Edit', exact: true }).click()
  await expect(page.getByLabel('Trainer phone number', { exact: true })).toHaveValue('')
  await expect(page.getByLabel('Trainer birthday', { exact: true })).toHaveValue('')
  await expect(page.getByLabel('Trainer email', { exact: true })).toHaveValue('trainer@fixture.test')
  if (!await page.getByLabel('Qualification 1', { exact: true }).count()) await page.getByRole('button', { name: 'Add qualification' }).click()
  await page.getByLabel('Qualification 1', { exact: true }).fill('Revised credentials')
  staffApi.state.trainerDetailRefreshFailure = true
  await save()
  await expectBackgroundReadFailure(page)
  staffApi.state.unavailable = false
  await recoverPortalOnReturn(page)
  await expect(page.getByText('Revised credentials', { exact: true })).toBeVisible()
  await expect(panel.getByRole('button', { name: 'Edit', exact: true })).toBeVisible()
  expect(staffApi.state.directory.trainers[0].peak_rate_cents).toBe(8000)
  expect(staffApi.state.mutations.filter(m => m.path.endsWith('/personal-details'))).toHaveLength(2)
})

test('API trainer email stays pending until account-holder verification and reconciles a lost result', async ({ page, staffApi }) => {
  await openDirectory(page, staffApi)
  staffApi.state.directory.trainerEmailWrites = true
  await page.reload()
  await page.getByRole('button', { name: 'View Trainers', exact: true }).click()
  await page.getByRole('button', { name: 'View API Trainer', exact: true }).click()
  const emailLabel = page.getByText('Email', { exact: true })
  const emailAction = page.getByRole('button', { name: 'Change Login Email', exact: true })
  await expect(emailAction).toBeVisible()
  const emailRow = page.locator('.info-row').filter({ has: emailLabel })
  const [valueBox, actionBox] = await Promise.all([emailRow.getByText('trainer@fixture.test', { exact: true }).boundingBox(), emailAction.boundingBox()])
  expect(actionBox.x).toBeGreaterThanOrEqual(valueBox.x + valueBox.width)
  expect(Math.abs(actionBox.y + actionBox.height / 2 - valueBox.y - valueBox.height / 2)).toBeLessThan(1)
  expect(actionBox.x - valueBox.x - valueBox.width).toBeLessThanOrEqual(10)
  expect(actionBox.height).toBe(28)
  expect(actionBox.width).toBe(28)
  await expect(emailAction.locator('svg')).toBeVisible()
  await expect(emailAction).toHaveText('')
  await emailAction.click()
  // With managed verification disabled the holder still verifies from My Profile.
  const editor = emailRow.locator('form')
  await expect(editor.getByText('Current email', { exact: true })).toBeVisible()
  await expect(editor.getByText('trainer@fixture.test', { exact: true })).toBeVisible()
  await expect(editor.getByText('New email', { exact: true })).toBeVisible()
  const newEmail = emailRow.getByLabel('New trainer login email', { exact: true })
  await newEmail.fill('new@fixture.test')
  const inputBox = await newEmail.boundingBox()
  const oldBox = await editor.getByText('trainer@fixture.test', { exact: true }).boundingBox()
  const newColumn = await editor.locator('.mail-label').boundingBox()
  const cancelBox = await emailRow.getByRole('button', { name: 'Cancel', exact: true }).boundingBox()
  const arrowBox = await emailRow.getByRole('button', { name: 'Send code', exact: true }).boundingBox()
  expect(Math.abs(newColumn.width - oldBox.width)).toBeLessThan(1)
  expect(Math.abs(inputBox.x - newColumn.x)).toBeLessThan(1)
  expect(Math.abs(inputBox.x + inputBox.width - arrowBox.x - arrowBox.width)).toBeLessThan(1)
  await expect(newEmail).toHaveCSS('padding-inline-end', '50px')
  expect(Math.abs(inputBox.y - arrowBox.y)).toBeLessThan(1)
  expect(cancelBox.y + cancelBox.height).toBeLessThan(arrowBox.y)
  expect(inputBox.height).toBe(44)
  if (newColumn.x > oldBox.x + 1) {
    expect(oldBox.height).toBe(44)
    expect(Math.abs(inputBox.y - oldBox.y)).toBeLessThan(1)
  } else expect(inputBox.y).toBeGreaterThan(oldBox.y + oldBox.height)
  expect(arrowBox.width).toBe(44)
  expect(arrowBox.height).toBe(44)
  expect(Math.abs(arrowBox.x + arrowBox.width - cancelBox.x - cancelBox.width)).toBeLessThan(1)
  await expect(emailRow.getByRole('img', { name: 'Email verified' })).toHaveCount(0)
  const submit = async () => {
    await page.getByRole('button', { name: 'Send code', exact: true }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true }).click()
  }
  staffApi.state.emailRequestUnknown = true
  const receipt = page.waitForRequest(request => request.method() === 'GET' && request.url().endsWith(`/api/trainer-email-requests/${staffApi.state.emailRequestKey}`))
  await submit()
  await receipt
  await expect(page.getByRole('button', { name: 'Check Original Request', exact: true })).toHaveCount(0)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(emailRow.getByText('The Trainer must verify this address in My Profile.')).toBeVisible()
  expect(staffApi.state.directory.trainers[0].email).toBe('trainer@fixture.test')
  expect(staffApi.state.mutations.filter(m => m.path === `/api/trainers/${directoryId(1)}/email-change`)).toHaveLength(1)
  await page.reload()
  await expect(emailAction).toBeEnabled()
  await expect(emailRow).toContainText('trainer@fixture.test')
  await expect(emailRow).not.toContainText('new@fixture.test')
  await expect(page.getByRole('region', { name: 'Email verification' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Home', exact: true }).click()
  await page.getByRole('button', { name: 'Sign Out', exact: true }).click()
  await page.getByRole('dialog', { name: 'Sign out?' }).getByRole('button', { name: 'Sign Out' }).click()
  staffApi.state.user = { id: directoryId(80), name: 'API Trainer', role: 'trainer', trainerId: directoryId(1), email: 'trainer@fixture.test' }
  staffApi.state.directory.viewerId = directoryId(80)
  staffApi.state.directory.packages = []
  await page.getByLabel('Email', { exact: true }).fill('trainer@fixture.test')
  await page.getByLabel('Password', { exact: true }).fill('initial-password')
  await page.getByRole('button', { name: 'Sign In', exact: true }).click()
  await verifyAuthenticator(page)
  const profile = async () => {
    await page.getByRole('button', { name: 'Open profile menu' }).click()
    await page.getByRole('menuitem', { name: 'My Profile', exact: true }).click()
  }
  await profile()
  await expect(emailAction).toBeEnabled()
  await expect(page.getByRole('region', { name: 'Email verification' })).toHaveCount(0)
  await emailAction.click()
  await expect(page.getByRole('region', { name: 'Email verification' })).toContainText('new@fixture.test')
  await page.getByRole('button', { name: 'Send Code', exact: true }).click()
  await page.getByLabel('Email verification code', { exact: true }).fill('123456')
  staffApi.state.emailVerifyUnknown = true
  await page.getByRole('button', { name: 'Verify Email', exact: true }).click()
  await expect(page.getByRole('alert')).toHaveText('Staff service unavailable. Please retry.')
  await expect(page.getByRole('button', { name: 'Check Result', exact: true })).toHaveCount(0)
  await expect(page.getByLabel('Email verification code', { exact: true })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Resend Code', exact: true })).toBeDisabled()
  expect(staffApi.state.user.email).toBe('trainer@fixture.test')
  expect(staffApi.state.mutations.filter(m => m.path.endsWith('/reconcile'))).toHaveLength(0)
  await page.getByRole('button', { name: 'Verify Email', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Sign in', exact: true })).toBeVisible()
  expect(staffApi.state.user.email).toBe('new@fixture.test')
  expect(staffApi.state.mutations.filter(m => m.path.endsWith('/verify'))).toHaveLength(1)
  await page.getByLabel('Email', { exact: true }).fill('new@fixture.test')
  await page.getByLabel('Password', { exact: true }).fill('initial-password')
  await page.getByRole('button', { name: 'Sign In', exact: true }).click()
  await verifyAuthenticator(page)
  await profile()
  await expect(page.getByText('new@fixture.test', { exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Email verification' })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Verify your new email', exact: true })).toHaveCount(0)
})

test('API directory searches clients and opens purchased terms with working Back', async ({ page, staffApi }) => {
  await openDirectory(page, staffApi)
  await page.getByRole('button', { name: 'View Clients', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Clients', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add Client' })).toHaveCount(0)
  await expandFilters(page)
  await page.getByLabel('Search client', { exact: true }).fill('API Client')
  await page.getByRole('button', { name: 'View API Client', exact: true }).click()
  await expect(page.getByText('client@fixture.test', { exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'General Information', exact: true })).toHaveCSS('font-size', '20px')
  await expect(page.getByText('client@fixture.test', { exact: true })).toHaveCSS('font-size', page.viewportSize().width <= 699 ? '14px' : '15px')
  await expect(page.getByRole('heading', { name: 'Health & Assessments' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Edit', exact: true })).toHaveCount(0)
  await profileTab(page, 'Package')
  await expect(page.getByText('Purchased Twelve', { exact: true })).toBeVisible()
  await expect(page.getByRole('progressbar', { name: 'Sessions completed' })).toHaveAttribute('aria-valuenow', '3')
  await expect(page.getByRole('progressbar', { name: 'Sessions completed' })).toHaveAttribute('aria-valuemax', '12')
  await expect(page.getByRole('heading', { name: 'Packages', exact: true })).toHaveCSS('font-size', page.viewportSize().width <= 600 ? '16px' : '17px')
  await expect(page.getByText('No past packages.', { exact: true })).toHaveCSS('font-size', '16px')
  await expect(page.getByRole('button', { name: 'Add Package' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await expandFilters(page)
  await expect(page.getByLabel('Search client', { exact: true })).toHaveValue('API Client')
})

test('older API keeps trainer and package writes unavailable without the package policy', async ({ page, staffApi }) => {
  await openDirectory(page, staffApi, true)
  await page.getByRole('button', { name: 'View Trainers', exact: true }).click()
  await page.getByRole('button', { name: 'View API Trainer', exact: true }).click()
  await expect(page.getByText('$80 / session', { exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'General Information', exact: true })).toHaveCSS('font-size', '20px')
  await expect(page.getByText('$80 / session', { exact: true })).toHaveCSS('font-size', page.viewportSize().width <= 699 ? '14px' : '15px')
  await expect(page.getByRole('button', { name: 'Edit', exact: true })).toHaveCount(0)
  await profileTab(page, 'Availability')
  await expect(page.getByText('10:00 – 11:00', { exact: true })).toBeVisible()
  await expect(page.getByText('10:00 – 11:00', { exact: true })).toHaveCSS('font-size', '14px')
  await page.getByRole('button', { name: 'Home', exact: true }).click()
  await page.getByRole('button', { name: 'View Packages', exact: true }).click()
  await page.getByRole('button', { name: 'View package Current Template', exact: true }).click()
  await expect(page.getByText('180 days', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Edit Package', exact: true })).toHaveCount(0)
})

test('API empty purchase and interrupted refresh never become fabricated or cached records', async ({ page, staffApi }) => {
  await openDirectory(page, staffApi)
  staffApi.state.directory.clients[0].purchases = []
  await page.reload()
  await page.getByRole('button', { name: 'View Clients', exact: true }).click()
  await page.getByRole('button', { name: 'View API Client', exact: true }).click()
  await profileTab(page, 'Package')
  await expect(page.getByText('No current packages.', { exact: true })).toBeVisible()
  staffApi.state.unavailable = true
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expectBackgroundReadFailure(page)
  await expect(page.getByRole('heading', { name: 'API Client' })).toBeVisible()
  staffApi.state.unavailable = false
  await recoverPortalOnReturn(page)
  await expect(page.getByRole('heading', { name: 'API Client' })).toBeVisible()
  const saved = await page.evaluate(() => JSON.stringify({ local: localStorage, session: sessionStorage }))
  expect(saved).not.toContain('client@fixture.test')
  expect(saved.replace(/\s/g, '')).not.toContain('91234568')
  await page.getByRole('button', { name: 'Home', exact: true }).click()
  await page.getByRole('button', { name: 'Sign Out', exact: true }).click()
  await page.getByRole('dialog', { name: 'Sign out?' }).getByRole('button', { name: 'Sign Out' }).click()
  await page.goBack()
  await expect(page.getByRole('heading', { name: 'Sign in', exact: true })).toBeVisible()
})

test('API package setup reconciles interruption and retains a committed save through refresh failure', async ({ page, staffApi }) => {
  await openDirectory(page, staffApi)
  await page.getByRole('button', { name: 'View Packages', exact: true }).click()
  await page.getByRole('button', { name: 'Add Package', exact: true }).click()
  await page.getByLabel('Package name', { exact: true }).fill('API Eighteen')
  await page.getByLabel('Package session count', { exact: true }).fill('18')
  await page.getByLabel('Package validity in days', { exact: true }).fill('135')
  const confirm = async name => {
    await page.getByRole('button', { name, exact: true }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true }).click()
  }
  staffApi.state.packageUnknown = true
  const receipt = page.waitForResponse(response => response.url().includes('/api/packages/saves/'))
  await confirm('Create Package')
  expect((await receipt).status()).toBe(200)
  await expect(page.getByRole('alert')).toHaveCount(0)
  await page.locator('[data-created-row]').click()
  await expect(page.getByRole('heading', { name: 'API Eighteen', exact: true })).toBeVisible()
  await expect(page.getByText('135 days', { exact: true })).toBeVisible()
  expect(staffApi.state.mutations.filter(m => m.path === '/api/packages')).toHaveLength(1)
  await page.getByRole('button', { name: 'Edit Package', exact: true }).click()
  await page.getByLabel('Package name', { exact: true }).fill('API Edited')
  staffApi.state.packageRefreshFailure = true
  await confirm('Save Package')
  await expectBackgroundReadFailure(page)
  const saved = staffApi.state.directory.packages.find(p => p.name === 'API Edited')
  expect(saved.version).toBe(2)
  staffApi.state.unavailable = false
  await recoverPortalOnReturn(page)
  await expect(page.getByRole('heading', { name: 'API Edited', exact: true })).toBeVisible()
  await confirm('Deactivate Package')
  await expect(page.getByRole('button', { name: 'Reactivate Package', exact: true })).toBeVisible()
  await confirm('Reactivate Package')
  await expect(page.getByRole('button', { name: 'Deactivate Package', exact: true })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'API Edited', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Deactivate Package', exact: true })).toBeVisible()
  expect(staffApi.state.directory.clients[0].purchases[0].name).toBe('Purchased Twelve')
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Packages', exact: true })).toBeVisible()
})

test('API approval settings reconcile interrupted saves and survive refresh failure without unlocking other edits', async ({ page, staffApi }) => {
  await openDirectory(page, staffApi)
  staffApi.state.directory.trainerApprovalWrites = true
  await page.reload()
  await page.getByRole('button', { name: 'View Trainers', exact: true }).click()
  await page.getByRole('button', { name: 'View API Trainer', exact: true }).click()
  await profileTab(page, 'Permissions')
  const panel = page.locator('.panel').filter({ has: page.getByRole('heading', { name: 'Permissions' }) })
  await expect(page.getByRole('button', { name: 'Edit', exact: true })).toHaveCount(1)
  await panel.getByRole('button', { name: 'Edit', exact: true }).click()
  await panel.getByRole('checkbox', { name: 'Manage Schedules' }).check()
  const save = async () => {
    await panel.getByRole('button', { name: 'Save', exact: true }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true }).click()
  }
  staffApi.state.approvalUnknown = true
  const receipt = page.waitForRequest(request => request.method() === 'GET' && request.url().includes('/api/trainer-approval-saves/'))
  await save()
  await receipt
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(panel.getByRole('button', { name: 'Edit', exact: true })).toBeVisible()
  await expect(panel.getByRole('checkbox', { name: 'Manage Schedules' })).toBeChecked()
  expect(staffApi.state.mutations.filter(m => m.path.endsWith('/approvals'))).toHaveLength(1)
  await panel.getByRole('button', { name: 'Edit', exact: true }).click()
  await panel.getByRole('checkbox', { name: 'Manage Client Packages' }).check()
  staffApi.state.approvalRefreshFailure = true
  await save()
  await expectBackgroundReadFailure(page)
  staffApi.state.unavailable = false
  await recoverPortalOnReturn(page)
  await expect(panel.getByRole('button', { name: 'Edit', exact: true })).toBeVisible()
  await expect(panel.getByRole('checkbox', { name: 'Manage Client Packages' })).toBeChecked()
  await page.reload()
  await expect(panel.getByRole('checkbox', { name: 'Manage Schedules' })).toBeChecked()
  expect(staffApi.state.mutations.filter(m => m.path.endsWith('/approvals'))).toHaveLength(2)
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Trainers', exact: true })).toBeVisible()
})

test('API client optional contacts stay cleared after saving and reloading', async ({ page, staffApi }) => {
  await openDirectory(page, staffApi)
  staffApi.state.directory.clientPersonalWrites = true
  await page.reload()
  await page.getByRole('button', { name: 'View Clients', exact: true }).click()
  await page.getByRole('button', { name: 'View API Client', exact: true }).click()
  const panel = page.locator('.panel').filter({ has: page.getByRole('heading', { name: 'General Information' }) })
  await panel.getByRole('button', { name: 'Edit', exact: true }).click()
  await page.getByLabel('Client email', { exact: true }).fill('')
  await page.getByLabel('Client birthday', { exact: true }).click()
  await page.getByRole('dialog', { name: 'Client birthday calendar', exact: true }).getByRole('button', { name: 'Clear', exact: true }).click()
  await panel.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true }).click()
  await expect(panel.getByRole('button', { name: 'Edit', exact: true })).toBeVisible()
  await page.reload()
  await panel.getByRole('button', { name: 'Edit', exact: true }).click()
  await expect(page.getByLabel('Client email', { exact: true })).toHaveValue('')
  await expect(page.getByLabel('Client birthday', { exact: true })).toHaveValue('')
  expect(staffApi.state.directory.clients[0].people[0].birthday).toBeNull()
  expect(staffApi.state.mutations.filter(m => m.path.endsWith('/personal-details'))).toHaveLength(1)
})

test('API client contact edits preserve purchases and automatically reconcile an interrupted save', async ({ page, staffApi }) => {
  await openDirectory(page, staffApi)
  staffApi.state.directory.clientPersonalWrites = true
  const purchases = structuredClone(staffApi.state.directory.clients[0].purchases)
  await page.reload()
  await page.getByRole('button', { name: 'View Clients', exact: true }).click()
  await page.getByRole('button', { name: 'View API Client', exact: true }).click()
  const panel = page.locator('.panel').filter({ has: page.getByRole('heading', { name: 'General Information' }) })
  await expect(page.getByRole('button', { name: 'Reassign Trainer' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Edit', exact: true })).toHaveCount(1)
  await panel.getByRole('button', { name: 'Edit', exact: true }).click()
  await page.getByLabel('Client name', { exact: true }).fill('Updated API Client')
  const save = async () => {
    await panel.getByRole('button', { name: 'Save', exact: true }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true }).click()
  }
  staffApi.state.clientDetailUnknown = true
  const receipt = page.waitForResponse(response => response.url().includes('/api/client-detail-saves/'))
  await save()
  expect((await receipt).status()).toBe(200)
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Updated API Client', exact: true })).toBeVisible()
  expect(staffApi.state.mutations.filter(m => m.path.endsWith('/personal-details'))).toHaveLength(1)
  await panel.getByRole('button', { name: 'Edit', exact: true }).click()
  await page.getByLabel('Client email', { exact: true }).fill('updated@fixture.test')
  staffApi.state.clientDetailRefreshFailure = true
  await save()
  await expectBackgroundReadFailure(page)
  staffApi.state.unavailable = false
  await recoverPortalOnReturn(page)
  await expect(page.getByText('updated@fixture.test', { exact: true })).toBeVisible()
  await expect(panel.getByRole('button', { name: 'Edit', exact: true })).toBeVisible()
  await page.reload()
  await expect(page.getByText('updated@fixture.test', { exact: true })).toBeVisible()
  expect(staffApi.state.directory.clients[0].purchases).toEqual(purchases)
  expect(staffApi.state.mutations.filter(m => m.path.endsWith('/personal-details'))).toHaveLength(2)
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Clients', exact: true })).toBeVisible()
})


test('API general notes reconcile saves and survive reload without enabling assessment forms', async ({ page, staffApi }) => {
  await openDirectory(page, staffApi)
  staffApi.state.directory.clientNoteWrites = true
  await page.reload()
  await page.getByRole('button', { name: 'View Clients', exact: true }).click()
  await page.getByRole('button', { name: 'View API Client', exact: true }).click()
  const panel = page.locator('.panel').filter({ has: page.getByRole('heading', { name: 'Health / Limitation Notes', exact: true }) })
  await panel.getByRole('button', { name: 'Edit', exact: true }).click()
  await page.getByLabel('Health / Limitation Notes', { exact: true }).fill('General knee guidance')
  const save = async () => {
    await panel.getByRole('button', { name: 'Save', exact: true }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true }).click()
  }
  staffApi.state.clientNoteUnknown = true
  const receipt = page.waitForResponse(response => response.url().includes('/api/client-note-saves/'))
  await save()
  expect((await receipt).status()).toBe(200)
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(panel.getByRole('button', { name: 'Edit', exact: true })).toBeVisible()
  await page.reload()
  await expect(panel.getByText('General knee guidance', { exact: true })).toBeVisible()
  expect(staffApi.state.mutations.filter(m => m.path.endsWith('/notes'))).toHaveLength(1)
  await expect(page.getByRole('heading', { name: 'Initial Assessment', exact: true })).toHaveCount(0)
  await panel.getByRole('button', { name: 'Edit', exact: true }).click()
  await page.getByLabel('Health / Limitation Notes', { exact: true }).fill('')
  staffApi.state.clientNoteRefreshFailure = true
  await save()
  await expectBackgroundReadFailure(page)
  staffApi.state.unavailable = false
  await recoverPortalOnReturn(page)
  await panel.getByRole('button', { name: 'Edit', exact: true }).click()
  await expect(page.getByLabel('Health / Limitation Notes', { exact: true })).toHaveValue('')
  expect(staffApi.state.mutations.filter(m => m.path.endsWith('/notes'))).toHaveLength(2)
})

test('API Owner rates reconcile uncertain saves and persist exact cents after reload', async ({ page, staffApi }) => {
  await openDirectory(page, staffApi)
  staffApi.state.directory.trainerRateWrites = true
  await page.reload()
  await page.getByRole('button', { name: 'View Trainers', exact: true }).click()
  await page.getByRole('button', { name: 'View API Trainer', exact: true }).click()
  const panel = page.locator('.panel').filter({ has: page.getByRole('heading', { name: 'Training & Rates', exact: true }) })
  await expect(page.getByRole('button', { name: 'Edit', exact: true })).toHaveCount(1)
  await panel.getByRole('button', { name: 'Edit', exact: true }).click()
  await page.getByLabel('Peak rate', { exact: true }).fill('65.43')
  const save = async () => {
    await panel.getByRole('button', { name: 'Save', exact: true }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true }).click()
  }
  staffApi.state.rateUnknown = true
  const receipt = page.waitForRequest(request => request.method() === 'GET' && request.url().includes('/api/trainer-rate-saves/'))
  await save()
  await receipt
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(panel.getByRole('button', { name: 'Edit', exact: true })).toBeVisible()
  await page.reload()
  await panel.getByRole('button', { name: 'Edit', exact: true }).click()
  await expect(page.getByLabel('Peak rate', { exact: true })).toHaveValue('65.43')
  expect(staffApi.state.directory.trainers[0].peak_rate_cents).toBe(6543)
  expect(staffApi.state.mutations.filter(m => m.path.endsWith('/rates'))).toHaveLength(1)
})


async function inactiveApiTrainer(page, staffApi, admin = false) {
  await openDirectory(page, staffApi)
  staffApi.state.directory.trainerReactivationWrites = true
  staffApi.state.directory.trainers[0].status = 'inactive'
  if (admin) {
    staffApi.state.user = { ...staffApi.state.user, role: 'admin', name: 'API Admin' }
    delete staffApi.state.directory.trainers[0].peak_rate_cents
    delete staffApi.state.directory.trainers[0].off_peak_rate_cents
  }
  await page.goto(`${staffApi.origin}/#/trainers/${directoryId(1)}`)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'API Trainer', exact: true })).toBeVisible()
  const summary = page.locator('details.profile-menu > summary')
  if (await summary.isVisible()) await summary.click()
}

test('API trainer reactivation reconciles an interrupted response and persists across reload', async ({ page, staffApi }) => {
  await inactiveApiTrainer(page, staffApi)
  staffApi.state.trainerReactivationUnknown = true
  await page.getByRole('button', { name: 'Reactivate Trainer', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Reactivate API Trainer?', exact: true })
  await expect(dialog).toContainText('A fresh sign-in is required')
  await dialog.getByRole('button', { name: 'Confirm', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Check Reactivation' })).toHaveCount(0)
  await expect(page.getByLabel('Trainer status', { exact: true })).toContainText('Active')
  await page.reload()
  await expect(page.getByLabel('Trainer status', { exact: true })).toContainText('Active')
  await expect(page.getByRole('button', { name: 'Reactivate Trainer', exact: true })).toHaveCount(0)
  expect(staffApi.state.mutations.filter(m => m.path.endsWith('/reactivation'))).toHaveLength(1)
})

test('API Admin trainer reactivation remains successful after directory refresh failure', async ({ page, staffApi }) => {
  await inactiveApiTrainer(page, staffApi, true)
  staffApi.state.trainerReactivationRefreshFailure = true
  await page.getByRole('button', { name: 'Reactivate Trainer', exact: true }).click()
  await page.getByRole('dialog', { name: 'Reactivate API Trainer?', exact: true }).getByRole('button', { name: 'Confirm', exact: true }).click()
  await expectBackgroundReadFailure(page)
  staffApi.state.unavailable = false
  await recoverPortalOnReturn(page)
  await expect(page.getByLabel('Trainer status', { exact: true })).toContainText('Active')
  await expect(page.getByRole('heading', { name: 'Pay Rates', exact: true })).toHaveCount(0)
  expect(staffApi.state.mutations.filter(m => m.path.endsWith('/reactivation'))).toHaveLength(1)
})

test('API background directory failure preserves the visible profile throughout the request', async ({ page, context, staffApi }, testInfo) => {
  staffApi.state.signedIn = true
  staffApi.state.directory = directoryData()
  await context.addCookies([{ name: 'staff-session', value: 'browser-test', url: staffApi.origin }])
  const timeline = []
  const started = performance.now()
  const record = (event, request, extra = {}) => timeline.push({ event, atMs: performance.now() - started, path: new URL(request.url()).pathname, ...extra })
  page.on('request', request => record('request', request))
  page.on('response', response => record('response', response.request(), { status: response.status() }))
  await page.goto(`${staffApi.origin}/#/clients/${directoryId(7)}`)
  const profile = page.getByRole('heading', { name: 'API Client', exact: true })
  await expect(profile).toBeVisible()
  const hold = staffApi.holdNextRead('/api/directory')
  const release = () => hold.release({ status: 503, body: { error: { code: 'service_unavailable', message: 'Directory temporarily unavailable.' } } })
  const refreshStarted = performance.now() - started
  await page.evaluate(() => {
    window.refreshSamples = []
    window.sampleRefresh = true
    const sample = () => {
      if (!window.sampleRefresh) return
      const heading = [...document.querySelectorAll('h1,h2')].find(node => node.textContent === 'API Client')
      const visible = Boolean(heading && heading.getBoundingClientRect().height && getComputedStyle(heading).visibility !== 'hidden' && !heading.closest('[inert],[aria-hidden="true"]'))
      window.refreshSamples.push({ atMs: performance.now(), visible, fullLoader: Boolean(document.querySelector('.account-loading,.page-loading-overlay')) })
      requestAnimationFrame(sample)
    }
    sample()
    window.dispatchEvent(new Event('focus'))
    document.dispatchEvent(new Event('visibilitychange'))
  })
  try {
    await hold.entered
    await expect(profile).toBeVisible()
    // Exercise navigation while the server response is deliberately held, without sleeps.
    await profileTab(page, 'Package')
    await expect(page.getByText('Purchased Twelve', { exact: true })).toBeVisible()
    await profileTab(page, 'Overview')
    await expect(page.getByRole('heading', { name: 'General Information' })).toBeVisible()
    release()
    await expect.poll(() => timeline.some(event => event.event === 'response' && event.path === '/api/directory' && event.status === 503 && event.atMs >= refreshStarted)).toBe(true)
    await expect(page.getByRole('button', { name: /Retry/i })).toHaveCount(0)
    await expect(profile).toBeVisible()
    const samples = await page.evaluate(() => { window.sampleRefresh = false; return window.refreshSamples })
    await testInfo.attach('refresh-timing', { body: JSON.stringify({ browser: context.browser().version(), timeline, samples }, null, 2), contentType: 'application/json' })
    const refreshRequests = timeline.filter(event => event.event === 'request' && event.atMs >= refreshStarted)
    expect(refreshRequests.filter(event => event.path === '/me')).toHaveLength(1)
    expect(refreshRequests.filter(event => event.path === '/api/directory')).toHaveLength(1)
    expect(samples.length).toBeGreaterThan(0)
    expect(samples.every(sample => sample.visible && !sample.fullLoader)).toBe(true)
  } finally {
    release()
  }
})

test('API cold client profile renders before a held inbox and survives its failure', async ({ page, context, staffApi }, testInfo) => {
  staffApi.state.signedIn = true
  staffApi.state.directory = { ...directoryData(), personalMessages: true }
  await context.addCookies([{ name: 'staff-session', value: 'browser-test', url: staffApi.origin }])
  const hold = staffApi.holdNextRead('/api/messages')
  const release = () => hold.release({ status: 503, body: { error: { code: 'service_unavailable', message: 'Inbox temporarily unavailable.' } } })
  const timings = []
  const started = performance.now()
  const record = event => timings.push({ event, atMs: performance.now() - started })
  try {
    record('navigation')
    await page.goto(`${staffApi.origin}/#/clients/${directoryId(7)}`)
    await hold.entered
    record('inbox-request-held')
    await expect(page.getByRole('heading', { name: 'API Client', exact: true })).toBeVisible()
    record('client-visible-before-inbox')
    await profileTab(page, 'Package')
    await expect(page.getByText('Purchased Twelve', { exact: true })).toBeVisible()
    record('profile-interactive-before-inbox')
    const failed = page.waitForResponse(response => response.url().endsWith('/api/messages') && response.status() === 503)
    release()
    await failed
    await expect(page.getByText('Purchased Twelve', { exact: true })).toBeVisible()
    await expect(page.locator('.account-loading,.page-loading-overlay')).toHaveCount(0)
    record('profile-visible-after-inbox-failure')
  } finally {
    release()
    await testInfo.attach('cold-resource-timing', { body: JSON.stringify(timings, null, 2), contentType: 'application/json' })
  }
})
