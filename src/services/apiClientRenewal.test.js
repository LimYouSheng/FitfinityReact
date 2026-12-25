import { expect, it, vi } from 'vitest'
import { createApiPortalAdapter } from './apiPortalAdapter.js'
import { createConfiguredPortalServices } from './defaultPortalServices.js'
import { confirmReceipt } from './confirmReceipt.js'
import { authPolicy, failure, jsonResponse, sessionInfo } from '../test/api.js'
import { directoryId as id, portalContextData, onboardingPolicy } from '../test/directory.js'

const review = () => ({ id: id(20), version: 8, name: 'Client One', trainerId: id(1), genderPreference: 'No gender preference', expected: 'a'.repeat(64), minimumStartDate: '2027-06-07',
  package: { id: id(21), version: 2, templateId: id(4), total: 12, validityDays: 90, sessionsPerWeek: 1, startDate: '2027-03-01', endDate: '2027-05-29' },
  fixedWeeklySchedule: [{ id: id(22), day: 'Monday', from: '10:00', to: '11:00' }], clientPreferences: [{ days: ['Monday'], from: '09:00', to: '12:00' }] })
const draft = () => ({ requestId: id(30), renewalExpected: 'a'.repeat(64), expectedVersion: 8, packageId: id(4), packageVersion: 2, startDate: '2027-06-07', sessionsPerWeek: 1,
  genderPreference: 'No gender preference', clientPreferences: [{ id: 'local-block', days: ['Monday'], from: '09:00', to: '12:00' }], trainerId: id(1), trainerVersion: 3,
  fixedWeeklySchedule: [{ id: id(22), day: 'Monday', from: '10:00', to: '11:00' }], packageName: 'Display only' })
const saved = { id: id(20), version: 9, purchaseId: id(31) }
const request = (value = draft()) => ({ service: 'clientService', operation: 'renewPackage', input: { id: id(20), draft: value } })

it('reads authoritative renewal defaults through the initiating session', async () => {
  const fetch = vi.fn(async url => jsonResponse(url.endsWith('/me') ? sessionInfo() : review()))
  const services = createConfiguredPortalServices({ mode: 'api', fetchImpl: fetch }).forSession(0)
  expect(await services.reviewClientRenewal({ id: id(20), expectedVersion: 8 })).toEqual(review())
  expect(fetch.mock.calls.every(([, o]) => o.method === 'GET')).toBe(true)
})

it.each([
  { version: 9 }, { fixedWeeklySchedule: [] }, { healthNotes: 'Unrequested information' },
])('rejects stale or unverifiable renewal defaults: %j', async patch => {
  const fetch = vi.fn(async url => jsonResponse(url.endsWith('/me') ? sessionInfo() : { ...review(), ...patch }))
  const adapter = createApiPortalAdapter({ fetchImpl: fetch })
  await expect(adapter.reviewClientRenewal({ id: id(20), expectedVersion: 8 })).rejects.toBeTruthy()
})

it('preserves exact saved intervals in matching without trusting display identities', async () => {
  const matches = [{ trainerId: id(1), trainerVersion: 3, matches: 1, total: 1, schedule: [{ day: 'Monday', from: '10:00', to: '11:00' }] }]
  const fetch = vi.fn(async url => jsonResponse(url.endsWith('/me') ? sessionInfo() : { matches }))
  const adapter = createApiPortalAdapter({ fetchImpl: fetch })
  expect(await adapter.previewClientRenewalMatches({ id: id(20), draft: draft() })).toEqual(matches)
  const [, options] = fetch.mock.calls.find(([url]) => url.endsWith('/renewal-matches?include_trainer_names=true'))
  const body = JSON.parse(options.body)
  expect(body.expected).toBe('a'.repeat(64))
  expect(body.fixedWeeklySchedule).toEqual(matches[0].schedule)
  expect(body).not.toHaveProperty('expectedVersion')
  expect(body).not.toHaveProperty('packageName')
  expect(body).not.toHaveProperty('clientId')
  const retained = { ...draft(), sessionMinutes: 45 }
  // Existing exact times can be longer than the new-match default.
  expect(await adapter.previewClientRenewalMatches({ id: id(20), draft: retained })).toEqual(matches)
  matches[0].schedule = [{ day: 'Monday', from: '10:15', to: '11:00' }]
  await expect(adapter.previewClientRenewalMatches({ id: id(20), draft: retained })).rejects.toMatchObject({ code: 'API_RESPONSE' })
  matches[0].trainerId = id(2)
  expect(await adapter.previewClientRenewalMatches({ id: id(20), draft: retained })).toEqual(matches)
})

it('uses the stable wizard request ID and strips local metadata from the atomic command', async () => {
  const fetch = vi.fn(async url => jsonResponse(url.endsWith('/me') ? sessionInfo() : saved))
  const adapter = createApiPortalAdapter({ fetchImpl: fetch })
  expect(await adapter.invoke(request())).toEqual(saved)
  expect(await adapter.invoke(request())).toEqual(saved)
  const calls = fetch.mock.calls.filter(([, o]) => o.method === 'POST')
  expect(calls).toHaveLength(2)
  expect(calls.map(([, o]) => o.headers['Idempotency-Key'])).toEqual([id(30), id(30)])
  const body = JSON.parse(calls[0][1].body)
  expect(body.expected).toBe('a'.repeat(64))
  expect(body.trainerVersion).toBe(3)
  expect(body.fixedWeeklySchedule[0]).not.toHaveProperty('id')
  expect(body).not.toHaveProperty('requestId')
  expect(body).not.toHaveProperty('packageName')
  expect(body).not.toHaveProperty('actor')
})

it('reconciles a committed uncertain save without another POST', async () => {
  const fetch = vi.fn(async (url, options) => {
    if (url.endsWith('/me')) return jsonResponse(sessionInfo())
    if (options.method === 'POST') throw new Error('response lost')
    return jsonResponse(saved)
  })
  const adapter = createApiPortalAdapter({ fetchImpl: fetch })
  await expect(adapter.invoke(request())).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
  expect(await adapter.invoke(request())).toEqual(saved)
  expect(fetch.mock.calls.filter(([, o]) => o.method === 'POST')).toHaveLength(1)
  expect(fetch.mock.calls.some(([url]) => url.endsWith(`/client-renewals/${id(30)}`))).toBe(true)
})

it('keeps an absent receipt uncertain until an explicit retry with the same request ID', async () => {
  let writes = 0
  const fetch = vi.fn(async (url, options) => {
    if (url.endsWith('/me')) return jsonResponse(sessionInfo())
    if (options.method === 'GET') return failure('not_found', 404)
    if (++writes === 1) throw new Error('request lost')
    return jsonResponse(saved)
  })
  const adapter = createApiPortalAdapter({ fetchImpl: fetch })
  await expect(adapter.invoke(request())).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
  const retry = request()
  retry.input.retryOnly = true
  expect(await adapter.invoke(retry)).toEqual(saved)
  await expect(adapter.invoke(retry)).rejects.toMatchObject({ code: 'SAVE_SETTLED' })
  expect(fetch.mock.calls.filter(([, o]) => o.method === 'POST').map(([, o]) => o.headers['Idempotency-Key'])).toEqual([id(30), id(30)])
})

it('preserves an uncertain renewal while allowing a different client’s preview', async () => {
  const fetch = vi.fn(async url => { if (url.endsWith('/me')) return jsonResponse(sessionInfo()); throw new Error('offline') })
  const adapter = createApiPortalAdapter({ fetchImpl: fetch })
  await expect(adapter.invoke(request())).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
  await expect(adapter.invoke(request({ ...draft(), startDate: '2027-06-14' }))).rejects.toMatchObject({ code: 'SAVE_UNCERTAIN' })
  await expect(adapter.previewClientRenewalMatches({ id: id(20), draft: draft() })).rejects.toMatchObject({ code: 'SAVE_UNCERTAIN' })
  expect(await adapter.reviewClientRenewal({ id: id(20), expectedVersion: 8 })).toEqual({ pending: draft() })
  const other = { ...review(), id: id(21) }
  fetch.mockResolvedValueOnce(jsonResponse(sessionInfo())).mockResolvedValueOnce(jsonResponse(other))
  expect(await adapter.reviewClientRenewal({ id: other.id, expectedVersion: other.version })).toMatchObject(other)
  expect(fetch.mock.calls.filter(([, o]) => o.method === 'POST')).toHaveLength(1)
})

it('rejects mismatched receipt identity and keeps the original command for checking', async () => {
  let malformed = true
  const fetch = vi.fn(async url => jsonResponse(url.endsWith('/me') ? sessionInfo() : malformed ? { ...saved, id: id(99) } : saved))
  const adapter = createApiPortalAdapter({ fetchImpl: fetch })
  await expect(adapter.invoke(request())).rejects.toMatchObject({ code: 'API_RESPONSE' })
  malformed = false
  expect(await adapter.invoke(request())).toEqual(saved)
  expect(fetch.mock.calls.filter(([, o]) => o.method === 'POST')).toHaveLength(1)
})

it('refuses trainer renewal reads and saves before any domain request', async () => {
  const fetch = vi.fn(async () => jsonResponse({ ...sessionInfo(), user: { ...sessionInfo().user, role: 'trainer', trainerId: id(1) } }))
  const adapter = createApiPortalAdapter({ fetchImpl: fetch })
  await expect(adapter.reviewClientRenewal({ id: id(20), expectedVersion: 8 })).rejects.toMatchObject({ code: 'forbidden' })
  await expect(adapter.invoke(request())).rejects.toMatchObject({ code: 'forbidden' })
  expect(fetch.mock.calls.every(([url]) => url.endsWith('/me'))).toBe(true)
})

const purchase = id(31)
const action = { id: id(20), packageId: purchase, name: 'Client', version: 8, expected: 'a'.repeat(64), purchaseIds: [purchase], rows: [], packageError: null }
const deactivate = { service: 'clientService', operation: 'deactivatePackage', input: { id: id(20), options: { packageId: purchase, deleteUpcomingSessions: true,
  reviewed: { clientId: id(20), purchaseId: purchase, operation: 'deactivate', status: 'active', name: 'Trial', expected: action.expected, eligible: [{ id: id(11), version: 1 }] } } } }

function interruptedPurchase(command, receiptPath, receipt, role = 'trainer', outage = false) {
  const identity = { ...sessionInfo(), readCaching: true, user: { ...sessionInfo().user, role, trainerId: role === 'trainer' ? id(1) : undefined } }
  const context = { ...portalContextData(identity), canManagePackages: true, personalMessages: true, clientOnboardingPolicy: onboardingPolicy, clientRenewalWrites: true, packageReactivationWrites: true, packageActionWrites: true }
  const writes = [], checks = []
  const adapter = createApiPortalAdapter({ confirmReceipt, baseUrl: 'https://example.invalid', fetchImpl: async (url, options) => {
    const path = new URL(url).pathname
    if (path === '/auth/policy') return jsonResponse(authPolicy)
    if (path === '/me') return jsonResponse(identity)
    if (path === '/api/portal/context') return jsonResponse(context)
    if (path === '/api/portal/summary') return jsonResponse({ identity, unread: 0, renewalCount: 0, approvalCount: 0, renewals: [] })
    if (options.method === 'POST') {
      writes.push({ path, body: JSON.parse(options.body), key: new Headers(options.headers).get('Idempotency-Key') })
      if (writes.length === 1) throw new Error('lost reply')
      return jsonResponse(receipt)
    }
    if (path.startsWith('/api/' + receiptPath + '/')) {
      checks.push(path.split('/').pop())
      if (outage && checks.length <= 4) return failure('service_unavailable', 503)
      if (receipt && checks.length > 3) return jsonResponse(receipt)
    }
    return failure('not_found', 404)
  } })
  const load = (path = 'clients/' + id(20)) => adapter.load({ path, resources: ['directory'], fresh: true, passive: true })
  return { context, writes, checks, load, adapter, held: () => adapter.peekRecovery({ resource: 'update' }), send: () => adapter.invoke(command) }
}

it.each([
  [request(), 'client-renewals', saved, 'trainer'],
  [{ service: 'clientService', operation: 'reactivatePackage', input: { id: id(20), options: { packageId: purchase, reviewed: action, dates: {} } } }, 'package-reactivations', { id: id(20), version: 9, packageId: purchase, status: 'active' }, 'trainer'],
  [deactivate, 'package-actions', { id: id(32), clientId: id(20), purchaseId: purchase, purchaseVersion: 2, status: 'inactive', deletedSessionIds: [id(11)], messageId: null, undoUntil: null }, 'owner'],
])('recovers interrupted package operation %# on the next read even after the original action disappears', async (command, path, receipt, role) => {
  const flow = interruptedPurchase(command, path, receipt, role)
  await flow.load()
  await expect(flow.send()).rejects.toMatchObject({ code: 'SAVE_UNCERTAIN' })
  expect(flow.held()).toBe(true)
  await flow.load()
  await flow.load()
  expect(flow.writes).toHaveLength(1)
  expect(flow.writes[0].key).toBeTruthy()
  expect(flow.checks).toEqual(Array(4).fill(flow.writes[0].key))
  expect(flow.held()).toBe(false)
})

it('distinguishes a missing package grant from confirmed loss after an interrupted action', async () => {
  const flow = interruptedPurchase(deactivate, 'package-actions', null)
  await flow.load()
  await expect(flow.send()).rejects.toMatchObject({ code: 'SAVE_UNCERTAIN' })
  delete flow.context.canManagePackages
  expect(await flow.load()).not.toHaveProperty('packageActionPending')
  expect(flow.held()).toBe(true)
  flow.context.canManagePackages = true
  expect(await flow.load()).not.toHaveProperty('packageActionPending')
  expect(flow.held()).toBe(true)
  expect(flow.writes[0].body.deleteUpcomingSessions).toBe(true)
  flow.context.canManagePackages = false
  expect(await flow.load()).not.toHaveProperty('packageActionPending')
  expect(flow.held()).toBe(false)
  await expect(flow.send()).rejects.toMatchObject({ code: 'forbidden' })
  expect(flow.writes).toHaveLength(1)
})

it('allows unrelated navigation during a receipt outage and confirms the original purchase later', async () => {
  const receipt = { id: id(32), clientId: id(20), purchaseId: purchase, purchaseVersion: 2, status: 'inactive', deletedSessionIds: [id(11)], messageId: null, undoUntil: null }
  const flow = interruptedPurchase(deactivate, 'package-actions', receipt, 'owner', true)
  await flow.load()
  await expect(flow.send()).rejects.toMatchObject({ code: 'SAVE_UNCERTAIN' })
  expect(flow.checks).toHaveLength(3)
  await flow.load('trainers')
  expect(flow.held()).toBe(true)
  await flow.load()
  expect(flow.held()).toBe(false)
  expect(flow.checks).toHaveLength(5)
  expect(flow.writes).toHaveLength(1)
})
