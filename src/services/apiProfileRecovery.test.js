import { expect, it, vi } from 'vitest'
import { createApiPortalAdapter } from './apiPortalAdapter.js'
import { failure, jsonResponse, sessionInfo } from '../test/api.js'
import { directoryId } from '../test/directory.js'
import { ADMIN_APPROVAL_FIELDS } from '../app/adminApprovals.js'

const id = directoryId(7), personId = directoryId(3)
const approvals = { healthFormExchange: true, addClient: false, managePackages: false, availability: true, sessionTime: true, trainerReassignment: true, fixedWeeklySchedule: true }
const rows = [
  ['notes', 'Notes', 'clientService', 'update', { id, reviewed: { expectedVersion: 1 }, patch: { remarks: 'Original notes' } }, { id, version: 2 }],
  ['clientDetails', 'Client Information', 'clientService', 'update', { id, reviewed: { expectedVersion: 1, people: [{ id: personId, expectedVersion: 1 }] }, patch: { people: [{ name: 'Original Person', email: '', birthday: '1990-01-01', gender: 'Other', phone: {}, emergencyContact: {} }], remarks: '', genderPreference: '' } }, { id, version: 2, people: [{ id: personId, version: 2 }] }],
  ['trainerDetails', 'Trainer Information', 'trainerService', 'update', { id, expectedVersion: 1, patch: { name: 'Original Trainer' } }, { id, version: 2 }],
  ['trainerRates', 'Trainer Rates', 'trainerService', 'update', { id, expectedVersion: 1, patch: { rates: { peak: 65.43, offPeak: 43.21 } } }, { id, version: 2 }],
  ['trainerApprovals', 'Trainer Permissions', 'trainerService', 'updateAutonomy', { id, expectedVersion: 1, approvalNeeded: approvals }, { id, version: 2, approvalNeeded: approvals }],
  ['packages', 'Package Setup', 'packageService', 'save', { id, expectedVersion: 1, draft: { name: 'Original Package', total: 12, status: 'active' } }, { id, version: 2, name: 'Original Package', status: 'active', revision: 2, total_sessions: 12, validity_days: 90 }],
]

for (const committed of [true, false]) it.each(rows)('%s recovery retains exact transformed intent after Cancel (committed: '+committed+')', async (kind, label, service, operation, input, saved) => {
  let first = true
  const fetch = vi.fn(async (url, options) => {
    if (options.method === 'POST') {
      if (first) { first = false; throw new Error('Interrupted transmission') }
      return jsonResponse(saved)
    }
    if (!url.includes('saves/')) return jsonResponse(sessionInfo())
    return committed ? jsonResponse(saved) : failure('not_found', 404)
  })
  const adapter = createApiPortalAdapter({ baseUrl: 'https://api.example', fetchImpl: fetch })
  await expect(adapter.invoke({ service, operation, input })).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
  const recovered = await adapter.recoverProfileSaves({})
  expect(recovered).toEqual({ recovered: committed, pending: committed ? [] : [{ kind, label }] })
  expect(fetch.mock.calls.filter(([, options]) => options.method === 'POST')).toHaveLength(1)
  if (kind === 'packages' && committed) {
    await expect(adapter.invoke({ service, operation, input: { ...input, retryOnly: true } })).resolves.toMatchObject({ id, version: 2, total: 12, validityDays: 90 })
    await expect(adapter.invoke({ service, operation, input: { ...input, retryOnly: true } })).rejects.toMatchObject({ code: 'SAVE_SETTLED' })
    expect(fetch.mock.calls.filter(([, options]) => options.method === 'POST')).toHaveLength(1)
  }
  if (!committed) {
    expect(await adapter.invoke({ service, operation, input })).toMatchObject({ id, version: 2 })
    const writes = fetch.mock.calls.filter(([, options]) => options.method === 'POST')
    expect(writes).toHaveLength(2)
    const [[url, firstOptions], [retryUrl, retryOptions]] = writes
    expect(retryUrl).toBe(url)
    expect(firstOptions.signal).toBeInstanceOf(AbortSignal)
    expect(retryOptions.signal).toBeInstanceOf(AbortSignal)
    expect(retryOptions.signal).not.toBe(firstOptions.signal)
    expect(retryOptions.signal.aborted).toBe(false)
    expect(retryOptions).toEqual({ ...firstOptions, signal: retryOptions.signal })
  }
  expect(await adapter.recoverProfileSaves({})).toEqual({ pending: [], recovered: false })
})

it('rejects unknown recovery kinds without any request', async () => {
  const fetch = vi.fn()
  const adapter = createApiPortalAdapter({ fetchImpl: fetch })
  await expect(adapter.recoverProfileSaves({ kind: '__proto__' })).rejects.toMatchObject({ code: 'INVALID_REQUEST' })
  expect(fetch).not.toHaveBeenCalled()
})

it('does not expose or resume an old-login intent through a new generation', async () => {
  const fetch = vi.fn(async (_url, options) => {
    if (options.method === 'POST') throw new Error('Lost response')
    return jsonResponse(sessionInfo())
  })
  const adapter = createApiPortalAdapter({ fetchImpl: fetch })
  const [, , service, operation, input] = rows[0]
  await expect(adapter.invoke({ service, operation, input })).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
  const before = fetch.mock.calls.length
  expect(await adapter.recoverProfileSaves({}, { expectedGeneration: 999 })).toEqual({ pending: [], recovered: false })
  expect(await adapter.recoverProfileSaves({ kind: 'notes' }, { expectedGeneration: 999 })).toEqual({ pending: [], recovered: false })
  expect(fetch).toHaveBeenCalledTimes(before)
})

const staffRows = [
  ...rows.filter(([, , service]) => service === 'trainerService'),
  ['admins', 'Admin Account', 'staffService', 'update', { id, body: { operation: 'deactivate', expectedVersion: 1 } },
    { id, role: 'admin', version: 2, status: 'inactive',
      details: { name: 'Jamie', email: 'admin@example.test', phone_country_code: '+65', phone_number: '91234567', birthday: '1990-01-01', gender: 'Other' },
      approvalNeeded: Object.fromEntries(ADMIN_APPROVAL_FIELDS.map(([area]) => [area, false])) }],
]

it.each([...staffRows, ['packageDraft', ...rows.find(([kind]) => kind === 'packages').slice(1)]])('keeps %s attempts independent and retires each retryOnly after confirmation', async (resource, _label, service, operation, input, saved) => {
  const identity = { ...sessionInfo(), readCaching: true }
  const receipts = new Map()
  const fetch = vi.fn(async (url, options) => {
    if (options.method === 'POST') {
      const key = options.headers['Idempotency-Key']
      receipts.set(key, { ...saved, id: url.includes(personId) || JSON.parse(options.body).id === personId ? personId : id })
      throw new Error('Lost response')
    }
    if (url.endsWith('/api/staff/admins')) return jsonResponse([])
    if (url.includes('saves/') || url.includes('changes/')) return jsonResponse(receipts.get(url.split('/').at(-1)))
    return jsonResponse(identity)
  })
  const adapter = createApiPortalAdapter({ fetchImpl: fetch })
  await adapter.invoke({ service: 'staffService', operation: 'getAll', input: {} })
  const submit = payload => adapter.invoke({ service, operation, input: payload })
  await expect(submit(input)).rejects.toMatchObject({ commandPending: true })
  const original = adapter.peekRecovery({ resource, id })
  expect(original).toMatchObject({ id })
  expect(adapter.peekRecovery({ resource, id: personId })).toBeNull()
  expect(adapter.peekRecovery({ resource, id }, { expectedGeneration: 999 })).toBeNull()
  const changed = service === 'staffService' ? { ...input, body: { ...input.body, expectedVersion: 3 } } : { ...input, expectedVersion: 3 }
  await expect(submit(changed)).rejects.toMatchObject({ code: 'SAVE_UNCERTAIN' })
  const other = { ...input, id: personId }
  await expect(submit(other)).rejects.toMatchObject({ commandPending: true })
  expect(receipts.size).toBe(2)
  expect(adapter.peekRecovery({ resource, id: personId })).toMatchObject({ id: personId })
  await expect(submit({ ...other, retryOnly: true })).resolves.toMatchObject({ id: personId, version: 2 })
  expect(adapter.peekRecovery({ resource, id: personId })).toBeNull()
  expect(adapter.peekRecovery({ resource, id })).toEqual(original)
  const retry = { ...input, retryOnly: true }
  const expected = resource === 'packageDraft' ? { id, version: 2, name: saved.name, total: 12, validityDays: 90, revision: 2, status: 'active' } : saved
  await expect(submit(retry)).resolves.toEqual(expected)
  expect(adapter.peekRecovery({ resource, id })).toBeNull()
  await expect(submit(retry)).rejects.toMatchObject({ code: 'SAVE_SETTLED' })
  expect(fetch.mock.calls.filter(([, options]) => options.method === 'POST')).toHaveLength(2)
})

it('retains the exact note in the current login even without permission to cache portal reads', async () => {
  const identity = { ...sessionInfo(), readCaching: false }
  const fetch = vi.fn(async (url, options) => {
    if (options.method === 'POST') throw new Error('Lost response')
    if (url.endsWith('/api/staff/admins')) return jsonResponse([])
    return jsonResponse(identity)
  })
  const adapter = createApiPortalAdapter({ fetchImpl: fetch })
  await adapter.invoke({ service: 'staffService', operation: 'getAll', input: {} })
  const [, , service, operation, input] = rows[0]
  await expect(adapter.invoke({ service, operation, input })).rejects.toMatchObject({ commandPending: true })
  const query = { resource: 'clientNotes', id }
  expect(adapter.peekRecovery(query)).toMatchObject({ id, patch: input.patch })
  expect(adapter.peekRecovery({ ...query, id: personId })).toBeNull()
  expect(adapter.peekRecovery(query, { expectedGeneration: 1 })).toBeNull()
  expect(fetch.mock.calls.filter(([, options]) => options.method === 'POST')).toHaveLength(1)
})

it('retires only the explicitly denied profile receipt and checks the other pending profiles without writing', async () => {
  const keys = []
  const fetch = vi.fn(async (url, options) => {
    if (options.method === 'POST') {
      keys.push(options.headers['Idempotency-Key'])
      throw new Error('Lost response')
    }
    if (url.endsWith('/api/staff/admins')) return jsonResponse([])
    if (url.endsWith('/me')) return jsonResponse(sessionInfo())
    const index = keys.indexOf(url.split('/').at(-1))
    if (index === 0) return failure('forbidden', 403)
    if (index === 1) return failure('not_found', 404)
    if (index === 2) return jsonResponse({ id: directoryId(9), version: 2 })
    throw new Error('Unexpected lookup')
  })
  const adapter = createApiPortalAdapter({ fetchImpl: fetch })
  await adapter.invoke({ service: 'staffService', operation: 'getAll', input: {} })
  const [, , service, operation, input] = rows[0]
  for (const target of [7, 8, 9]) {
    await expect(adapter.invoke({ service, operation, input: { ...input, id: directoryId(target) } }))
      .rejects.toMatchObject({ commandPending: true })
  }
  await expect(adapter.recoverProfileSaves({ kind: 'notes' })).resolves.toEqual({
    recovered: true, pending: [{ kind: 'notes', label: 'Notes' }],
  })
  const pending = target => adapter.peekRecovery({ resource: 'clientNotes', id: directoryId(target) })
  expect(pending(7)).toBeNull()
  expect(pending(8)).toMatchObject({ id: directoryId(8) })
  expect(pending(9)).toBeNull()
  expect(keys).toHaveLength(3)
  expect(new Set(keys).size).toBe(3)
})

it('checks only the exact status receipt and shares a confirmed result with a returning profile', async () => {
  const input = { id, expectedVersion: 1, statusOnly: true, draft: { name: 'Original Package', total: 12, status: 'inactive' } }
  const saved = { id, version: 2, name: 'Original Package', status: 'inactive', revision: 2, total_sessions: 12, validity_days: 90 }
  let available = false
  const fetch = vi.fn(async (url, options) => {
    if (options.method === 'POST') throw new Error('Interrupted transmission')
    if (url.includes('/saves/')) return available ? jsonResponse(saved) : failure('not_found', 404)
    return jsonResponse(sessionInfo())
  })
  const adapter = createApiPortalAdapter({ baseUrl: 'https://api.example', fetchImpl: fetch })
  const check = statusChange => adapter.recoverProfileSaves({ kind: 'packages', statusChange })
  await expect(adapter.invoke({ service: 'packageService', operation: 'save', input })).rejects.toMatchObject({ commandPending: true })
  const before = fetch.mock.calls.length
  const post = fetch.mock.calls.find(([, options]) => options.method === 'POST')[1]
  expect(JSON.parse(post.body)).toEqual({ id, expectedVersion: 1, draft: input.draft })
  await expect(check({ ...input, statusOnly: false })).resolves.toEqual({ recovered: false })
  await expect(check({ ...input, id: directoryId(8) })).resolves.toEqual({ recovered: false })
  await expect(check({ ...input, expectedVersion: 2 })).resolves.toEqual({ recovered: false })
  expect(fetch).toHaveBeenCalledTimes(before)
  await expect(check(input)).resolves.toEqual({ recovered: false })
  available = true
  await expect(adapter.recoverProfileSaves({})).resolves.toMatchObject({ recovered: true })
  await expect(check(input)).resolves.toEqual({ recovered: true })
  const after = fetch.mock.calls.length
  await expect(check(input)).resolves.toEqual({ recovered: true })
  expect(fetch).toHaveBeenCalledTimes(after)
  expect(fetch.mock.calls.filter(([, options]) => options.method === 'POST')).toHaveLength(1)
})

it('reads an interrupted Admin status without a replacement write or consuming a different intent', async () => {
  const [, , service, operation, input, saved] = staffRows.find(([kind]) => kind === 'admins')
  let available = false
  const fetch = vi.fn(async (url, options) => {
    if (options.method === 'POST') throw new Error('Interrupted transmission')
    if (url.includes('/changes/')) return available ? jsonResponse(saved) : failure('not_found', 404)
    return jsonResponse(sessionInfo())
  })
  const adapter = createApiPortalAdapter({ baseUrl: 'https://api.example', fetchImpl: fetch })
  const read = statusChange => adapter.recoverProfileSaves({ kind: 'admins', statusChange })
  await expect(adapter.invoke({ service, operation, input })).rejects.toMatchObject({ commandPending: true })
  const before = fetch.mock.calls.length
  await expect(read({ ...input, body: { ...input.body, operation: 'reactivate' } })).resolves.toEqual({ recovered: false })
  expect(fetch).toHaveBeenCalledTimes(before)
  await expect(read(input)).resolves.toEqual({ recovered: false })
  available = true
  await expect(read(input)).resolves.toEqual({ recovered: true })
  expect(fetch.mock.calls.filter(([, options]) => options.method === 'POST')).toHaveLength(1)
})
