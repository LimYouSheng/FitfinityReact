import { expectCreated, watchCreation } from './creation-feedback.js'
import {
  checkAdminDismissal, checkAdminFields, checkAdminHistory, checkCreatedPosition, checkRestrictedTrainerCreation,
  createAdmin, fillAdminDetails, openAdminProfileMenu, openCreate, openSidebarItem, withoutRandomUUID,
} from './admin-interactions.js'
import { recoverPortalOnReturn, expectBackgroundReadFailure } from './fixtures.js'
import { expect, test as demoTest, selectDemoIdentity, waitForPortal } from './fixtures.js'
import { test as apiTest, passwordSignIn, verifyAuthenticator } from './auth-api-fixture.js'
import { directoryData } from '../src/test/directory.js'

const details = page => fillAdminDetails(page, 'admin@example.test', 'Operations Staff')

async function apiSignIn(page, staffApi) {
  staffApi.state.step = 'SOFTWARE_TOKEN_MFA'
  await page.goto(staffApi.origin)
  await passwordSignIn(page)
  await verifyAuthenticator(page)
}

demoTest('Owner creates Admin through System and the Admin cannot open rates or remuneration', async ({ page }) => {
  await page.goto('/')
  await waitForPortal(page)
  await openCreate(page)
  await checkAdminFields(page)
  await details(page)
  await createAdmin(page)
  await expect(page.locator('[data-created-row]')).toContainText('admin@example.test')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('dialog', { name: /^Add Admin(?: · |$)/ })).toHaveCount(0)
  const id = await page.evaluate(() => JSON.parse(localStorage.getItem('fitfinity-m2-demo-db-v4')).users.find(row => row.email === 'admin@example.test').id)
  await selectDemoIdentity(page, id)
  await page.goto('/#/trainers/t1')
  await expect(page.getByRole('heading', { name: 'Marcus Tan', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Training & Rates' })).toHaveCount(0)
  await expect(page.getByText('$80 / session', { exact: true })).toHaveCount(0)
  await openAdminProfileMenu(page)
  await page.goto('/#/remuneration')
  await expect(page.getByText('Remuneration is unavailable for this account.')).toBeVisible()
  await checkRestrictedTrainerCreation(page, 'admin-coach@example.test')
  const saved = await page.evaluate(() => {
    const db = JSON.parse(localStorage.getItem('fitfinity-m2-demo-db-v4'))
    return { rates: db.trainers.find(row => row.email === 'admin-coach@example.test').rates, defaults: db.settings.trainerRates }
  })
  expect(saved.rates).toEqual(saved.defaults)
})

demoTest('Admin popup validates required fields and preserves the draft on browser Back until Close', async ({ page, hasTouch }) => {
  await page.goto('/')
  await waitForPortal(page)
  await checkAdminDismissal(page, hasTouch)
})

demoTest('Trainer cannot reach Admin creation by a direct URL', async ({ page }) => {
  await page.goto('/')
  await waitForPortal(page)
  const id = await page.evaluate(() => JSON.parse(localStorage.getItem('fitfinity-m2-demo-db-v4')).users.find(row => row.role === 'trainer').id)
  await selectDemoIdentity(page, id)
  await page.goto('/#/owner-profile/create-admin')
  await expect(page.getByText('This profile is available to the owner.')).toBeVisible()
  await expect(page.getByRole('dialog', { name: /^Add Admin(?: · |$)/ })).toHaveCount(0)
})

demoTest('A created demo Admin can open My Profile, reload it and go Back to the previous page', async ({ page }) => {
  await page.goto('/')
  await waitForPortal(page)
  await openCreate(page)
  await details(page)
  await createAdmin(page)
  await expect(page.locator('[data-created-row]')).toContainText('admin@example.test')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const id = await page.evaluate(() => JSON.parse(localStorage.getItem('fitfinity-m2-demo-db-v4')).users.find(row => row.email === 'admin@example.test').id)
  await selectDemoIdentity(page, id)
  await page.goto('/#/trainers/t1')
  await expect(page.getByRole('heading', { name: 'Marcus Tan', exact: true })).toBeVisible()
  await checkAdminHistory(page, 'admin@example.test', 'Marcus Tan')
})

demoTest('HTTP-preview capabilities allow Admin creation without randomUUID or a stuck submit button', async ({ page }) => {
  await withoutRandomUUID(page)
  await page.goto('/')
  await waitForPortal(page)
  expect(await page.evaluate(() => typeof crypto.randomUUID)).toBe('undefined')
  expect(await page.evaluate(() => typeof crypto.getRandomValues)).toBe('function')
  await openCreate(page)
  await details(page)
  await createAdmin(page)
  await expect(page.locator('[data-created-row]')).toContainText('admin@example.test')
  await expect(page.getByRole('button', { name: 'Creating', exact: true })).toHaveCount(0)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.reload()
  await waitForPortal(page)
  const rows = await page.evaluate(() => JSON.parse(localStorage.getItem('fitfinity-m2-demo-db-v4')).users.filter(row => row.email === 'admin@example.test'))
  expect(rows).toHaveLength(1)
  expect(rows[0]).toMatchObject({ role: 'admin', status: 'active' })
  expect(rows[0].id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
})

apiTest('Live-mode Owner creation uses the authenticated API and preserves the same account after reload', async ({ page, staffApi }) => {
  await apiSignIn(page, staffApi)
  await openCreate(page)
  await details(page)
  await createAdmin(page)
  await expect(page.locator('[data-created-row]')).toContainText('admin@example.test')
  const writes = staffApi.state.mutations.filter(row => row.path === '/api/staff/admins')
  expect(writes).toHaveLength(1)
  expect(writes[0].idempotencyKey).toMatch(/^[0-9a-f-]{36}$/)
  expect(writes[0].keys.sort()).toEqual(['birthday', 'email', 'gender', 'name', 'phone_country_code', 'phone_number'])
  expect(staffApi.state.adminAccounts.size).toBe(1)
  const saved = await page.evaluate(() => JSON.stringify({ local: localStorage, session: sessionStorage }))
  expect(saved).not.toContain('admin@example.test')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.reload()
  expect(staffApi.state.adminAccounts.size).toBe(1)
})

apiTest('An interrupted invitation resolves from its receipt without another account or invitation', async ({ page, staffApi }) => {
  staffApi.state.adminCreateFailure = true
  await apiSignIn(page, staffApi)
  await openCreate(page)
  await details(page)
  await createAdmin(page)
  await expect(page.getByText('Account created. Invitation delivery could not be confirmed.')).toBeVisible()
  await expect(page.locator('[data-created-row]')).toContainText('admin@example.test')
  const writes = staffApi.state.mutations.filter(row => row.path === '/api/staff/admins')
  expect(writes).toHaveLength(1)
  expect(staffApi.state.adminReceiptReads).toEqual([writes[0].idempotencyKey])
  expect(staffApi.state.adminAccounts.size).toBe(1)
})

apiTest('An interrupted invitation keeps the form fixed and retries the same request without another account', async ({ page, staffApi }) => {
  staffApi.state.adminCreateFailure = true
  staffApi.state.adminReceiptUnavailable = true
  await apiSignIn(page, staffApi)
  await openCreate(page)
  await details(page)
  await createAdmin(page)
  await expect(page.getByRole('alert')).toContainText('We couldn’t confirm the change.')
  expect(staffApi.state.adminReceiptReads).toHaveLength(3)
  await expect(page.getByRole('button', { name: 'Check Account Setup' })).toHaveCount(0)
  await expect(page.getByLabel('Staff email', { exact: true })).toBeDisabled()
  // The native history guard must retain its mounted draft during a background outage.
  staffApi.state.unavailable = true
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expectBackgroundReadFailure(page)
  const path = page.url()
  await page.goBack()
  await expect(page).toHaveURL(path)
  const leave = page.getByRole('dialog', { name: 'Leave without saving?' })
  await expect(leave).toHaveCount(0)
  await expect(page.getByLabel('Staff email', { exact: true })).toHaveValue('admin@example.test')
  await page.getByRole('button', { name: 'Close dialog', exact: true }).click()
  await expect(leave).toBeVisible()
  await leave.getByRole('button', { name: 'Stay', exact: true }).click()
  staffApi.state.unavailable = false
  await recoverPortalOnReturn(page)
  await expect(page.getByLabel('Staff email', { exact: true })).toHaveValue('admin@example.test')
  await expect(page.getByLabel('Staff email', { exact: true })).toBeDisabled()
  expect(staffApi.state.mutations.filter(row => row.path === '/api/staff/admins')).toHaveLength(1)
  await page.getByRole('form', { name: 'Admin creation' }).getByRole('button', { name: 'Create Admin', exact: true }).click()
  await expect(page.getByText('Account created. Invitation delivery could not be confirmed.')).toBeVisible()
  const writes = staffApi.state.mutations.filter(row => row.path === '/api/staff/admins')
  expect(writes).toHaveLength(2)
  expect(writes[1].idempotencyKey).toBe(writes[0].idempotencyKey)
  expect(writes[1].body).toEqual(writes[0].body)
  expect(staffApi.state.adminAccounts.size).toBe(1)
})

apiTest('Live Admin opens trainer and package directories with rates absent and creation unavailable', async ({ page, staffApi }) => {
  staffApi.state.user = { ...staffApi.state.user, name: 'Operations Admin', role: 'admin' }
  const data = directoryData()
  delete data.trainers[0].peak_rate_cents; delete data.trainers[0].off_peak_rate_cents
  staffApi.state.directory = data
  await apiSignIn(page, staffApi)
  await openSidebarItem(page, 'Trainers')
  await page.getByRole('button', { name: 'View API Trainer', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Training & Rates' })).toHaveCount(0)
  await expect(page.getByText('$80 / session', { exact: true })).toHaveCount(0)
  await openAdminProfileMenu(page)
  await page.getByRole('menuitem', { name: 'My Profile', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Operations Admin', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Home', exact: true }).click()
  await expect(page.getByRole('heading', { name: /^Welcome back/ })).toBeVisible()
  await openSidebarItem(page, 'Packages')
  await expect(page.getByRole('button', { name: 'View package Current Template', exact: true })).toBeVisible()
})

apiTest('A delayed old-session expiry preserves a newer Owner login and its new Admin draft', async ({ page, staffApi }) => {
  await apiSignIn(page, staffApi)
  const oldToken = staffApi.state.csrfToken
  const held = staffApi.holdNextAdminExpiry()
  try {
    await apiTest.step('Hold the old-session Admin POST at the HTTP server', async () => {
      await openCreate(page); await details(page)
      await createAdmin(page)
      await expect.poll(() => held.request?.csrf).toBe(oldToken)
      expect(staffApi.state.adminAccounts.size).toBe(0)
    })
    await apiTest.step('Verify the replacement Owner session and enter its new draft', async () => {
      staffApi.state.csrfToken = 'b'.repeat(64)
      await page.evaluate(() => window.dispatchEvent(new Event('focus')))
      await expect(page.getByLabel('Staff name', { exact: true })).toHaveValue('')
      await details(page)
      await page.getByLabel('Staff name', { exact: true }).fill('New Session Staff')
    })
    await apiTest.step('Deliver the old expiry and retain the new draft', async () => {
      const expired = page.waitForResponse(response => response.url().endsWith('/api/staff/admins') && response.status() === 401)
      held.release()
      const response = await expired
      expect(await response.json()).toMatchObject({ error: { code: 'SESSION_EXPIRED' } })
      expect(response.headers()['set-cookie']).toBeUndefined()
      await expect.poll(() => held.sent).toBe(true)
      await expect(page.getByLabel('Staff name', { exact: true })).toHaveValue('New Session Staff')
    })
    await apiTest.step('Create exactly one Admin under the new session', async () => {
      await createAdmin(page)
      await expect(page.locator('[data-created-row]')).toContainText('admin@example.test')
      // Both requests now cross HTTP: the expired old request and the successful new one.
      const writes = staffApi.state.mutations.filter(row => row.path === '/api/staff/admins')
      expect(writes).toHaveLength(2)
      expect(writes[0]).toMatchObject({ csrf: oldToken, body: { name: 'Operations Staff' } })
      expect(writes[1]).toMatchObject({ csrf: staffApi.state.csrfToken, body: { name: 'New Session Staff' } })
      expect(writes[1].idempotencyKey).not.toBe(writes[0].idempotencyKey)
      expect(staffApi.state.adminAccounts.size).toBe(1)
    })
  } finally { held.release() }
})


apiTest('An Admin draft cannot cross a replacement session discovered at submit', async ({ page, staffApi }) => {
  await apiSignIn(page, staffApi)
  await openCreate(page); await details(page)
  await apiTest.step('Discover the replacement at preflight without submitting the old draft', async () => {
    staffApi.state.csrfToken = 'b'.repeat(64)
    await createAdmin(page)
    await expect(page.getByLabel('Staff name', { exact: true })).toHaveValue('')
    expect(staffApi.state.mutations.filter(row => row.path === '/api/staff/admins')).toHaveLength(0)
    expect(staffApi.state.adminAccounts.size).toBe(0)
  })
  await apiTest.step('Submit once after entering the new session draft', async () => {
    await details(page)
    await page.getByLabel('Staff name', { exact: true }).fill('Replacement Session Staff')
    await createAdmin(page)
    await expect(page.locator('[data-created-row]')).toContainText('admin@example.test')
    const writes = staffApi.state.mutations.filter(row => row.path === '/api/staff/admins')
    expect(writes).toHaveLength(1)
    expect(writes[0]).toMatchObject({ csrf: staffApi.state.csrfToken, body: { name: 'Replacement Session Staff' } })
    expect(staffApi.state.adminAccounts.size).toBe(1)
  })
})

apiTest('Admin creation waits on Confirm and returns without a receipt dialog', async ({ page, staffApi }) => {
  await apiSignIn(page, staffApi)
  await openCreate(page)
  await details(page)
  const form = page.getByRole('dialog', { name: /^Add Admin · / })
  const button = form.getByRole('button', { name: 'Create Admin', exact: true })
  const decision = page.getByRole('dialog', { name: 'Create Operations Staff?' })
  await form.getByRole('button', { name: 'Continue', exact: true }).click()
  await button.click()
  await decision.getByRole('button', { name: 'Cancel', exact: true }).click()
  expect(staffApi.state.adminAccounts.size).toBe(0)
  await expect(form).toContainText('admin@example.test')
  await button.click()
  const hold = staffApi.holdNextRead('/api/directory')
  try {
    await watchCreation(page)
    await decision.getByRole('button', { name: 'Confirm', exact: true }).click()
    await hold.entered
    await expect(decision).toBeVisible()
    const submit = decision.getByRole('button', { name: 'Confirm', exact: true })
    await expect(submit).toBeDisabled()
    await expect(submit).toHaveAttribute('aria-busy', 'true')
    await expect(decision.getByRole('button', { name: 'Cancel' })).toBeDisabled()
    await expect(decision.getByRole('button', { name: 'Close dialog' })).toBeDisabled()
    await expect(submit.locator('.saving-spinner')).toHaveCount(1)
    await expect(form.locator('.saving-spinner')).toHaveCount(0)
    await expect(page.locator('.saving-spinner')).toHaveCount(1)
    await expect(page.locator('.notification-banner')).toHaveCount(0)
  } finally { hold.release({ status: 200, body: staffApi.state.directory }) }
  await expectCreated(page)
  await expect(page.locator('.notification-banner')).toContainText('Admin created.')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.locator('[data-created-row]')).toContainText('admin@example.test')
  await page.getByRole('button', { name: 'Dismiss notification' }).click()
  await expect(page.locator('[data-created-row]')).toHaveCount(0)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^(Done|Close)$/ })).toHaveCount(0)
  expect(staffApi.state.mutations.filter(row => row.path === '/api/staff/admins')).toHaveLength(1)
})

demoTest('Admin creation opens page two and outlines row six even with a duplicate name', async ({ page }) => {
  await page.goto('/')
  await waitForPortal(page)
  await page.evaluate(() => {
    const key = 'fitfinity-m2-demo-db-v4'
    const db = JSON.parse(localStorage.getItem(key))
    const admins = db.users.filter(user => user.role === 'admin')
    for (const user of admins) user.status = 'inactive'
    for (let i = 0; i < 16; i++) {
      db.users.push({ ...admins[0], id: 'zz-' + i, role: 'admin', status: 'active',
        name: i === 15 ? 'Operations Staff' : 'A Staff ' + i, email: 'example' + i + '@example.test' })
    }
    localStorage.setItem(key, JSON.stringify(db))
  })
  await page.reload()
  await waitForPortal(page)
  await openCreate(page)
  await details(page)
  await createAdmin(page)
  await checkCreatedPosition(page, 'admin@example.test', 'example15@example.test')
})
