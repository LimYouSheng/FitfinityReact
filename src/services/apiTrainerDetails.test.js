import { expect, it, vi } from 'vitest'
import { createApiPortalAdapter } from './apiPortalAdapter.js'
import { authPolicy, jsonResponse, sessionInfo } from '../test/api.js'
import { directoryData, directoryId, portalContextData } from '../test/directory.js'

const input = { id: directoryId(1), expectedVersion: 2, patch: { name: 'Changed', birthday: '', phone: { countryCode: '+60', number: '' } } }
const update = input => ({ service: 'trainerService', operation: 'update', input })

it('sends only reviewed profile fields and preserves cleared contacts', async () => {
  const fetch = vi.fn(async url => jsonResponse(url.endsWith('/me') ? sessionInfo() : { id: input.id, version: 3 }))
  const adapter = createApiPortalAdapter({ fetchImpl: fetch })
  await adapter.invoke(update(input))
  const [, options] = fetch.mock.calls.find(([url]) => url.endsWith('/personal-details'))
  expect(JSON.parse(options.body)).toEqual({ expectedVersion: 2, patch: { name: 'Changed', birthday: null, phone: { countryCode: '+60', number: '' } } })
  expect(options.headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/)
})

it.each([true, false])('recovers only the active Trainer’s own five-field save by receipt (cached %s)', async readCaching => {
  const id = directoryId(1)
  const identity = { ...sessionInfo(), readCaching, user: { ...sessionInfo().user, role: 'trainer', trainerId: id } }
  const directory = { ...directoryData(), clients: [], packages: [], trainerPersonalWrites: true,
    trainerProfilePolicy: { defaultCountryCode: '+65', trainerTypes: ['Strength & Conditioning', 'Personal Trainer'] } }
  const posts = []
  const adapter = createApiPortalAdapter({ fetchImpl: async (url, options) => {
    if (url.endsWith('/auth/policy')) return jsonResponse(authPolicy)
    if (url.endsWith('/me')) return jsonResponse(identity)
    if (url.endsWith('/api/portal/context')) return jsonResponse(portalContextData(identity, directory))
    if (url.endsWith('/api/portal/summary')) return jsonResponse({ identity, unread: 0, renewalCount: 0, approvalCount: 0, renewals: [] })
    if (url.endsWith('/api/directory')) return jsonResponse(directory)
    if (url.endsWith('/personal-details') && options.method === 'POST') {
      posts.push(JSON.parse(options.body))
      throw new Error('Interrupted')
    }
    if (url.includes('/api/trainer-detail-saves/')) return jsonResponse({ id, version: 2 })
    throw new Error('Unexpected request')
  } })
  const snapshot = await adapter.load({ resources: ['directory'], path: 'account', passive: true, recheckGrants: true })
  expect(snapshot.capabilities.trainerPersonalWrites).toBe(true)
  if (!readCaching) expect(snapshot.data.trainers[0]).not.toHaveProperty('publicProfile')
  const patch = { phone: { countryCode: '+65', number: '91234567' }, birthday: '', gender: 'Other', trainerType: 'Personal Trainer', qualifications: 'ACE' }
  await expect(adapter.invoke(update({ id, expectedVersion: 1, patch }))).rejects.toMatchObject({ commandPending: true })
  const original = adapter.peekRecovery({ resource: 'trainerDetails', id })
  expect(original).toEqual({ id, expectedVersion: 1, patch: { ...patch, birthday: null } })
  expect(adapter.peekRecovery({ resource: 'trainerDetails', id: directoryId(2) })).toBeNull()
  await expect(adapter.invoke(update({ ...original, retryOnly: true }))).resolves.toEqual({ id, version: 2 })
  expect(posts).toEqual([{ expectedVersion: 1, patch: original.patch }])
})

it('recovers a lost profile response by receipt without rewriting the record', async () => {
  let writes = 0
  const fetch = vi.fn(async (url, options) => {
    if (url.endsWith('/me')) return jsonResponse(sessionInfo())
    if (options.method === 'POST') { writes++; throw new Error('offline') }
    return jsonResponse({ id: input.id, version: 3 })
  })
  const adapter = createApiPortalAdapter({ fetchImpl: fetch })
  await expect(adapter.invoke(update(input))).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
  await expect(adapter.invoke(update({ ...input, patch: { name: 'Other' } }))).rejects.toMatchObject({ code: 'SAVE_UNCERTAIN' })
  expect(await adapter.invoke(update(input))).toEqual({ id: input.id, version: 3 })
  expect(writes).toBe(1)
})

it.each([{ status: 'inactive' }, { name: 'Changed', email: 'unverified@example.test' }, { role: 'owner' }])('rejects mixed or protected profile fields before HTTP: %j', async patch => {
  const fetch = vi.fn()
  const adapter = createApiPortalAdapter({ fetchImpl: fetch })
  await expect(adapter.invoke(update({ ...input, patch }))).rejects.toMatchObject({ code: 'OPERATION_UNAVAILABLE' })
  expect(fetch).not.toHaveBeenCalled()
})

it('rejects a profile receipt with an unrelated ID or version', async () => {
  const fetch = vi.fn(async url => jsonResponse(url.endsWith('/me') ? sessionInfo() : { id: input.id, version: 2 }))
  const adapter = createApiPortalAdapter({ fetchImpl: fetch })
  await expect(adapter.invoke(update(input))).rejects.toMatchObject({ code: 'API_RESPONSE' })
})

it('retires the original trainer profile draft on verified access loss even after a regrant', async () => {
  let blockedActions = []
  const identity = { ...sessionInfo(), readCaching: true, user: { ...sessionInfo().user, role: 'admin' } }
  const fetch = vi.fn(async (url, options) => {
    if (url.endsWith('/auth/policy')) return jsonResponse(authPolicy)
    if (url.endsWith('/api/portal/context')) return jsonResponse({ ...portalContextData(identity), blockedActions })
    if (url.endsWith('/api/portal/summary')) return jsonResponse({ identity, unread: 0, renewalCount: 0, approvalCount: 0, renewals: [] })
    if (options.method === 'POST') throw new Error('Interrupted')
    if (url.endsWith('/me')) return jsonResponse(identity)
    throw new Error('Unexpected request')
  })
  const adapter = createApiPortalAdapter({ fetchImpl: fetch })
  const refresh = () => adapter.load({ resources: ['directory'], path: 'account', passive: true, recheckGrants: true })
  const peek = () => adapter.peekRecovery({ resource: 'trainerDetails', id: input.id })
  await refresh()
  await expect(adapter.invoke(update(input))).rejects.toMatchObject({ commandPending: true })
  expect(peek()).toMatchObject({ id: input.id, expectedVersion: input.expectedVersion })
  blockedActions = ['trainerDetails']
  await refresh()
  expect(peek()).toBeNull()
  blockedActions = []
  await refresh()
  expect(peek()).toBeNull()
  await expect(adapter.invoke(update({ ...input, retryOnly: true }))).rejects.toMatchObject({ code: 'SAVE_SETTLED' })
  expect(fetch.mock.calls.filter(([, options]) => options.method === 'POST')).toHaveLength(1)
})

it('checks only the supplied Trainer profile fields and rejects malformed optional contacts before HTTP', async () => {
  const fetch = vi.fn()
  const adapter = createApiPortalAdapter({ fetchImpl: fetch })
  for (const patch of [
    { birthday: '2999-03-12' }, { birthday: false }, { name: ' ' }, { trainerType: 'Coach\x7f' }, { qualifications: 'a'.repeat(10001) },
    { phone: { countryCode: '+65', number: '123\n456' } }, { phone: null },
  ]) await expect(adapter.invoke(update({ ...input, patch }))).rejects.toMatchObject({ code: 'INVALID_REQUEST' })
  expect(fetch).not.toHaveBeenCalled()
})
