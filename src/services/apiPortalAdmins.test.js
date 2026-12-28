import { expect, it, vi } from 'vitest'
import { createApiClient } from './apiClient.js'
import { createPortalReadState } from './portalReadState.js'
import { createApiPortalAdapter } from './apiPortalAdapter.js'
import { authPolicy } from '../test/api.js'
import { emptyDirectory, portalContextData } from '../test/directory.js'
import { portalAdmins } from './apiPortalAdmins.js'
import { ADMIN_APPROVAL_FIELDS } from '../app/adminApprovals.js'
import { jsonResponse, sessionInfo } from '../test/api.js'
import { directoryId } from '../test/directory.js'

const record = { id: directoryId(91), version: 1, role: 'admin', status: 'active', details: { name: 'Admin', email: 'admin@example.test', phone_country_code: '+65', phone_number: '81234567', birthday: '1990-01-01', gender: 'Other' }, approvalNeeded: Object.fromEntries(ADMIN_APPROVAL_FIELDS.map(([key]) => [key, false])) }
const page = patch => ({ identity: sessionInfo(), page: 1, pageCount: 1, total: 1, query: '', status: 'all', gender: '', items: [record], ...patch })
function setup(value) {
  const fetch = vi.fn(async () => jsonResponse(value))
  const http = createApiClient({ baseUrl: 'https://api.example', fetchImpl: fetch })
  http.acceptSession(value.identity)
  return { fetch, read: portalAdmins(http, createPortalReadState(http.generation), () => 0) }
}

it('caches complete reviewed Admin pages and supervision flags', async () => {
  const { fetch, read } = setup(page())
  expect((await read({}, 0)).items).toEqual([record])
  expect((await read({ page: 1, status: 'all' }, 0)).items).toEqual([record])
  expect(fetch).toHaveBeenCalledTimes(1)
})

it.each([
  ['mismatched total', { total: 2 }],
  ['different query', { query: 'other' }],
  ['missing grants', { items: [{ ...record, approvalNeeded: {} }] }],
  ['Admin identity', { identity: { ...sessionInfo(), user: { ...sessionInfo().user, role: 'admin' } } }],
])('rejects incomplete, mismatched or unauthorized Admin projections (%s)', (_, patch) => {
  const { read } = setup(page(patch))
  return expect(read({}, 0)).rejects.toMatchObject({ code: 'API_RESPONSE' })
})


it('reuses an on-demand Admin detail and identity until a write invalidates it', async () => {
  const identity = { ...sessionInfo(), readCaching: true }
  let version = 1
  const fetch = vi.fn(async (raw, options) => {
    const path = new URL(raw).pathname
    if (path === '/auth/policy') return jsonResponse(authPolicy)
    if (path === '/me') return jsonResponse(identity)
    if (path === '/api/portal/context') return jsonResponse(portalContextData(identity, emptyDirectory()))
    if (path === '/api/portal/summary') return jsonResponse({ identity, unread: 0, renewalCount: 0, approvalCount: 0, renewals: [] })
    if (path === '/api/client-onboarding/matches') return jsonResponse({ matches: [] })
    if (path === '/auth/email-change') return jsonResponse({ change: null })
    if (path === '/api/owner-profile') return jsonResponse({ id: identity.user.id, version: 1, ...record.details })
    if (path === `/api/staff/admins/${record.id}`) {
      if (options.method === 'POST') version++
      return jsonResponse({ ...record, version })
    }
    throw new Error(`Unexpected ${path}`)
  })
  const adapter = createApiPortalAdapter({ baseUrl: 'https://api.example', fetchImpl: fetch })
  await adapter.load({ resources: ['directory'] })
  const query = { service: 'staffService', operation: 'getById', input: { id: record.id } }
  expect(await adapter.invoke(query)).toEqual(record)
  const count = fetch.mock.calls.length
  expect(await adapter.invoke(query)).toEqual(record)
  expect(fetch).toHaveBeenCalledTimes(count)
  await adapter.previewClientMatches({ packageId: directoryId(4), packageVersion: 1, startDate: '2027-06-07', sessionsPerWeek: 1, genderPreference: 'No gender preference', clientPreferences: [{ days: ['Monday'], from: '18:00', to: '19:00' }] })
  const afterPreview = fetch.mock.calls.length
  expect(await adapter.invoke(query)).toEqual(record)
  expect(fetch).toHaveBeenCalledTimes(afterPreview)
  await adapter.invoke({ service: 'staffService', operation: 'update', input: { id: record.id, body: { operation: 'details', expectedVersion: 1, details: { ...record.details, name: 'New Admin' } } } })
  expect(await adapter.invoke(query)).toEqual({ ...record, version: 2 })

  // Returning again while a read is in flight must wait for the newer version.
  const fresh = { ...query, input: { id: record.id, fresh: true } }
  const older = Promise.withResolvers()
  const entered = Promise.withResolvers()
  fetch.mockImplementationOnce(async () => { entered.resolve(); return older.promise })
  const previous = adapter.invoke(fresh)
  await entered.promise
  version = 3
  const reads = fetch.mock.calls.length
  const latest = adapter.invoke(fresh)
  try {
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(reads + 1))
    await expect(latest).resolves.toEqual({ ...record, version: 3 })
  } finally {
    older.resolve(jsonResponse({ ...record, version: 2 }))
  }
  await expect(previous).rejects.toMatchObject({ code: 'READ_SUPERSEDED' })
  expect(await adapter.invoke(query)).toEqual({ ...record, version: 3 })
})
