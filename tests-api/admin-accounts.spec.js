import { randomUUID } from 'node:crypto'
import {
  checkAdminDismissal, checkAdminFields, checkAdminHistory, checkCreatedPosition, checkRestrictedTrainerCreation,
  createAdmin, fillAdminDetails, openAdminProfileMenu, openCreate, withoutRandomUUID,
} from '../tests/admin-interactions.js'
import { account, apiRequest, expect, read, signIn, signOut, test } from './fixtures.js'
import { enterInvitedAccount } from './invited-account.js'

const owner = page => signIn(page, 'owner', account('admincreate'))
const uniqueEmail = () => `${randomUUID()}@example.test`
const requestId = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

async function submitAdmin(page, name = 'Operations Staff') {
  const email = uniqueEmail()
  await openCreate(page)
  await checkAdminFields(page)
  await fillAdminDetails(page, email, name)
  const response = page.waitForResponse(r => r.url().endsWith('/api/staff/admins') && r.request().method() === 'POST')
  await createAdmin(page)
  const saved = await response
  expect(saved.status()).toBe(200)
  expect(saved.request().headers()['idempotency-key']).toMatch(requestId)
  const admin = await saved.json()
  expect(admin).toMatchObject({ id: expect.stringMatching(requestId), name, email, role: 'admin', invitation: 'sent' })
  await expect(page.locator('[data-created-row]')).toContainText(email)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('dialog', { name: /^Add Admin(?: · |$)/ })).toHaveCount(0)
  return admin
}

async function invitedAdminAtTrainer(page) {
  await owner(page)
  const admin = await submitAdmin(page)
  await enterInvitedAccount(page, admin.email, admin.name)
  const { user } = await read(page, '/me')
  expect(user).toMatchObject({ id: admin.id, role: 'admin', email: admin.email })
  const trainerName = test.info().project.name + ' navhistory Trainer'
  const directory = await read(page, '/api/directory')
  const trainer = directory.trainers.find(t => t.name === trainerName)
  expect(trainer).toBeDefined()
  expect(trainer).not.toHaveProperty('peak_rate_cents')
  expect(trainer).not.toHaveProperty('off_peak_rate_cents')
  await page.goto('/#/trainers/' + trainer.id)
  await expect(page.getByRole('heading', { name: trainerName, exact: true })).toBeVisible()
  return { admin, trainer }
}

async function unavailable(page, path) {
  await page.goto('/#/' + path)
  await expect(page).toHaveURL(url => url.hash === '#/' + path)
  await expect(page.getByRole('heading', { name: 'Page unavailable', exact: true })).toBeVisible()
  await expect(page.getByText('This workflow is not available yet.', { exact: true })).toBeVisible()
}

test('invited Admin creates a Trainer at default rates without pay or Admin access', async ({ page }) => {
  await invitedAdminAtTrainer(page)
  await expect(page.getByRole('heading', { name: 'Training & Rates' })).toHaveCount(0)
  await expect(page.getByText('$80 / session', { exact: true })).toHaveCount(0)
  await openAdminProfileMenu(page)
  await unavailable(page, 'remuneration')
  await expect(page.getByRole('heading', { name: 'Remuneration', exact: true })).toHaveCount(0)
  const email = uniqueEmail()
  const response = page.waitForResponse(r => r.url().endsWith('/api/staff/trainers') && r.request().method() === 'POST')
  await checkRestrictedTrainerCreation(page, email)
  const saved = await response
  expect(saved.status()).toBe(200)
  expect(saved.request().postDataJSON()).not.toHaveProperty('rates')
  const result = await saved.json()
  expect(result.invitation).toBe('sent')
  const restricted = (await read(page, '/api/directory')).trainers.find(t => t.email === email)
  expect(restricted).toMatchObject({ id: result.id, name: 'Admin Created Coach', status: 'active' })
  expect(restricted).not.toHaveProperty('peak_rate_cents')
  expect(restricted).not.toHaveProperty('off_peak_rate_cents')
  await signOut(page)
  await owner(page)
  const { trainers, trainerOnboardingPolicy } = await read(page, '/api/directory')
  const defaults = trainerOnboardingPolicy.trainerRates
  expect(defaults).toEqual({ peak: 80, offPeak: 55 })
  expect(trainers.filter(t => t.email === email)).toEqual([expect.objectContaining({
    id: result.id, peak_rate_cents: defaults.peak * 100, off_peak_rate_cents: defaults.offPeak * 100,
  })])
})

test('Admin creation validates fields and preserves edits through Back and Stay until Leave', async ({ page, hasTouch }) => {
  await owner(page)
  const writes = []
  page.on('request', r => {
    if (r.method() === 'POST' && r.url().endsWith('/api/staff/admins')) writes.push(r.url())
  })
  const before = await read(page, '/api/staff/admins')
  await checkAdminDismissal(page, hasTouch)
  expect(await read(page, '/api/staff/admins')).toEqual(before)
  expect(writes).toEqual([])
})

test('Trainer cannot open either Admin creation address or read the Admin directory', async ({ page }, info) => {
  await signIn(page, 'trainer', info.project.name + '-navhistory@example.test')
  for (const path of ['owner-profile/create-admin', 'admins/new']) {
    await unavailable(page, path)
    await expect(page.getByRole('dialog', { name: /^Add Admin(?: · |$)/ })).toHaveCount(0)
    await expect(page.getByLabel('Staff email', { exact: true })).toHaveCount(0)
  }
  expect((await apiRequest(page, 'GET', '/api/staff/admins')).status()).toBe(403)
})

test('invited Admin reloads My Profile and goes Back to the same Trainer', async ({ page }) => {
  const { admin, trainer } = await invitedAdminAtTrainer(page)
  await checkAdminHistory(page, admin.email, trainer.name)
  await expect(page).toHaveURL(url => url.hash === '#/trainers/' + trainer.id)
  expect((await read(page, '/me')).user.id).toBe(admin.id)
})

test('Admin creation without randomUUID stores one active account across reload', async ({ page }) => {
  await withoutRandomUUID(page)
  await owner(page)
  expect(await page.evaluate(() => typeof crypto.randomUUID)).toBe('undefined')
  expect(await page.evaluate(() => typeof crypto.getRandomValues)).toBe('function')
  const admin = await submitAdmin(page)
  await expect(page.getByRole('button', { name: 'Creating', exact: true })).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Admin', exact: true })).toBeVisible()
  await expect(page.locator('.portal-shell')).toHaveAttribute('aria-busy', 'false')
  const rows = (await read(page, '/api/staff/admins')).filter(row => row.details.email === admin.email)
  expect(rows).toHaveLength(1)
  expect(rows[0]).toMatchObject({ id: admin.id, role: 'admin', status: 'active', details: { name: admin.name } })
})

test('Admin creation locates the new namesake on page two in row six', async ({ page }) => {
  await owner(page)
  const name = 'Acm Operations', duplicateEmail = 'existing-operations@example.test'
  const admin = await submitAdmin(page, name)
  await checkCreatedPosition(page, admin.email, duplicateEmail)
  const { csrfToken } = await read(page, '/auth/session')
  const result = await apiRequest(page, 'GET', '/api/portal/admins?locate=' + admin.id, {
    headers: { 'X-CSRF-Token': csrfToken },
  })
  expect(result.status()).toBe(200)
  const directory = await result.json()
  expect(directory.page).toBe(2)
  expect(directory.items[5]).toMatchObject({ id: admin.id, details: { name, email: admin.email } })
  expect(directory.items[6]).toMatchObject({ details: { name, email: duplicateEmail } })
})
