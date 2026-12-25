import { expect, it, vi } from 'vitest'
import { createApiPortalAdapter } from './apiPortalAdapter.js'
import { withClientNotes } from './apiClientNotes.js'
import { jsonResponse, sessionInfo, failure } from '../test/api.js'
import { directoryId } from '../test/directory.js'

const id = directoryId(7)
const input = { id, reviewed: { expectedVersion: 2 }, patch: { healthNotes: 'General limitation' } }
const result = { id, version: 3 }
const request = (value = input) => ({ service: 'clientService', operation: 'update', input: value })
const make = fetchImpl => createApiPortalAdapter({ baseUrl: 'https://api.example', fetchImpl })

it.each(['owner', 'admin', 'trainer'])('allows %s general-note requests without sending assessment fields', async role => {
  const fetch = vi.fn(async (_url, options) => jsonResponse(options.method === 'POST' ? result : { ...sessionInfo(), user: { ...sessionInfo().user, role } }))
  expect(await make(fetch).invoke(request())).toEqual(result)
  const [url, options] = fetch.mock.calls.find(([, value]) => value.method === 'POST')
  expect(url).toBe(`https://api.example/api/clients/${id}/notes`)
  expect(JSON.parse(options.body)).toEqual({ expectedVersion: 2, patch: input.patch })
})
it('reconciles an uncertain note save before retry and blocks changed drafts', async () => {
  const fetch = vi.fn(async (url, options) => {
    if (options.method === 'POST') throw new Error('Lost response')
    return jsonResponse(url.includes('client-note-saves') ? result : sessionInfo())
  })
  const adapter = make(fetch)
  await expect(adapter.invoke(request())).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
  await expect(adapter.invoke(request({ ...input, patch: { healthNotes: 'Changed' } }))).rejects.toMatchObject({ code: 'SAVE_UNCERTAIN' })
  expect(await adapter.invoke(request())).toEqual(result)
  expect(fetch.mock.calls.filter(([, options]) => options.method === 'POST')).toHaveLength(1)
})
it('propagates server assignment rejection without pretending to save', async () => {
  const fetch = vi.fn(async (_url, options) => options.method === 'POST' ? failure('not_found', 404) : jsonResponse(sessionInfo()))
  await expect(make(fetch).invoke(request())).rejects.toMatchObject({ code: 'not_found' })
})
it('rejects missing review and forbidden assessment fields before any mutation', async () => {
  const fetch = vi.fn()
  const adapter = make(fetch)
  for (const healthNotes of ['a'.repeat(10001), 'bad\u0000note']) {
    await expect(adapter.invoke(request({ ...input, patch: { healthNotes } }))).rejects.toMatchObject({ code: 'INVALID_REQUEST' })
  }
  await expect(adapter.invoke(request({ ...input, reviewed: {} }))).rejects.toMatchObject({ code: 'INVALID_REQUEST' })
  await expect(adapter.invoke(request({ ...input, patch: { ...input.patch, assessments: {} } }))).rejects.toMatchObject({ code: 'OPERATION_UNAVAILABLE' })
  expect(fetch).not.toHaveBeenCalled()
})
it('requires matching client/person versions and rejects assessment data in note projections', () => {
  const client = { id, version: 2, people: [{ id: directoryId(3), version: 1 }] }
  const notes = { id, version: 2, remarks: '', healthNotes: '', people: [{ ...client.people[0], healthNotes: '' }] }
  expect(withClientNotes(client, notes)).toMatchObject({ notesAvailable: true, healthNotes: '' })
  expect(() => withClientNotes(client, { ...notes, version: 3 })).toThrow(expect.objectContaining({ code: 'CLIENT_NOTES_CHANGED' }))
  expect(() => withClientNotes(client, { ...notes, people: [{ ...notes.people[0], version: 2 }] })).toThrow(expect.objectContaining({ code: 'CLIENT_NOTES_CHANGED' }))
  expect(() => withClientNotes(client, { ...notes, assessments: {} })).toThrow()
})

it('recovers a committed original save after Cancel without replaying it or blocking a new draft', async () => {
  let lost = true
  const fetch = vi.fn(async (url, options) => {
    if (options.method === 'POST') {
      if (lost) { lost = false; throw new Error('Lost response') }
      return jsonResponse({ id, version: 4 })
    }
    return jsonResponse(url.includes('client-note-saves') ? result : sessionInfo())
  })
  const adapter = make(fetch)
  await expect(adapter.invoke(request())).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
  expect(await adapter.recoverProfileSaves({ kind: 'notes' })).toEqual({ pending: [], recovered: true })
  expect(fetch.mock.calls.filter(([, options]) => options.method === 'POST')).toHaveLength(1)
  await expect(adapter.invoke(request({ ...input, reviewed: { expectedVersion: 3 }, patch: { remarks: 'New review' } }))).resolves.toEqual({ id, version: 4 })
})

it('checks an uncommitted save without writing and explicitly resumes its immutable key and body', async () => {
  let lost = true
  const fetch = vi.fn(async (url, options) => {
    if (options.method === 'POST') {
      if (lost) { lost = false; throw new Error('Lost request') }
      return jsonResponse(result)
    }
    return url.includes('client-note-saves') ? failure('not_found', 404) : jsonResponse(sessionInfo())
  })
  const adapter = make(fetch)
  await expect(adapter.invoke(request())).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
  expect(await adapter.recoverProfileSaves({ kind: 'notes' })).toEqual({ pending: [{ kind: 'notes', label: 'Notes' }], recovered: false })
  expect(fetch.mock.calls.filter(([, options]) => options.method === 'POST')).toHaveLength(1)
  const retry = request({ ...input, reviewed: { ...input.reviewed, retryOnly: true } })
  await expect(adapter.invoke(retry)).resolves.toEqual(result)
  await expect(adapter.invoke(retry)).rejects.toMatchObject({ code: 'SAVE_SETTLED' })
  const writes = fetch.mock.calls.filter(([, options]) => options.method === 'POST')
  expect(writes).toHaveLength(2)
  const [[url, firstOptions], [retryUrl, retryOptions]] = writes
  expect(retryUrl).toBe(url)
  expect(firstOptions.signal).toBeInstanceOf(AbortSignal)
  expect(retryOptions.signal).toBeInstanceOf(AbortSignal)
  expect(retryOptions.signal).not.toBe(firstOptions.signal)
  expect(retryOptions.signal.aborted).toBe(false)
  expect(retryOptions).toEqual({ ...firstOptions, signal: retryOptions.signal })
})

it('retains both note panels by field while their version and receipt checks stay independent', async () => {
  const keys = []
  const fetch = vi.fn(async (url, options) => {
    if (url.endsWith('/api/staff/admins')) return jsonResponse([])
    if (url.endsWith('/me')) return jsonResponse(sessionInfo())
    if (options.method === 'POST') {
      keys.push(options.headers['Idempotency-Key'])
      if (keys.length <= 2) throw new Error('Interrupted')
      return failure('state_conflict', 409)
    }
    if (url.endsWith(keys[0])) return failure('not_found', 404)
    return jsonResponse(result)
  })
  const adapter = make(fetch)
  await adapter.invoke({ service: 'staffService', operation: 'getAll', input: {} })
  const pending = field => adapter.peekRecovery({ resource: 'clientNotes', id, field })
  const remarks = { ...input, patch: { remarks: 'Coaching goal' } }
  await expect(adapter.invoke(request())).rejects.toMatchObject({ code: 'NETWORK_ERROR', commandPending: true })
  expect(pending('remarks')).toBeNull()
  await expect(adapter.invoke(request(remarks))).rejects.toMatchObject({ code: 'NETWORK_ERROR', commandPending: true })
  expect(pending('remarks')).toMatchObject({ patch: remarks.patch })
  expect(pending('healthNotes')).toMatchObject({ patch: input.patch })
  await expect(adapter.invoke(request({ ...input, patch: { ...input.patch, ...remarks.patch } })))
    .rejects.toMatchObject({ code: 'SAVE_UNCERTAIN', commandPending: false })
  const retry = value => adapter.invoke(request({ ...value, reviewed: { ...value.reviewed, retryOnly: true } }))
  await expect(retry(remarks)).resolves.toEqual(result)
  expect(pending('remarks')).toBeNull()
  expect(pending('healthNotes')).toMatchObject({ patch: input.patch })
  await expect(retry(input)).rejects.toMatchObject({ code: 'state_conflict', status: 409 })
  expect(pending('healthNotes')).toBeNull()
  expect(keys).toHaveLength(3)
  expect(keys[1]).not.toBe(keys[0])
  expect(keys[2]).toBe(keys[0])
  const writes = fetch.mock.calls.filter(([, options]) => options.method === 'POST').map(([, options]) => JSON.parse(options.body))
  expect(writes).toEqual([input.patch, remarks.patch, input.patch].map(patch => ({ expectedVersion: 2, patch })))
})

it('prevents a combined patch from racing either note panel through preflight or an interrupted response', async () => {
  const response = Promise.withResolvers()
  const writing = Promise.withResolvers()
  const fetch = vi.fn(async (url, options) => {
    if (url.endsWith('/api/staff/admins')) return jsonResponse([])
    if (url.endsWith('/me')) return jsonResponse(sessionInfo())
    if (options.method === 'POST') { writing.resolve(); return response.promise }
    return failure('not_found', 404)
  })
  const adapter = make(fetch)
  await adapter.invoke({ service: 'staffService', operation: 'getAll', input: {} })
  const combined = { ...input, patch: { healthNotes: 'Combined health', remarks: 'Combined remarks' } }
  const saving = adapter.invoke(request(combined))
  const tryPanel = field => expect(adapter.invoke(request({ ...input, patch: { [field]: 'Individual' } })))
    .rejects.toMatchObject({ code: 'SAVE_UNCERTAIN', commandPending: false })
  await tryPanel('healthNotes')
  await writing.promise
  await tryPanel('remarks')
  response.reject(new Error('Interrupted'))
  await expect(saving).rejects.toMatchObject({ commandPending: true })
  await tryPanel('healthNotes')
  expect(adapter.peekRecovery({ resource: 'clientNotes', id, field: 'remarks' })).toBeNull()
  expect(adapter.peekRecovery({ resource: 'clientNotes', id })).toMatchObject({ patch: combined.patch })
  expect(fetch.mock.calls.filter(([, options]) => options.method === 'POST')).toHaveLength(1)
})
