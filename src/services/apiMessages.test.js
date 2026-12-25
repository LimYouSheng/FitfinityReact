import { expect, it, vi } from 'vitest'
import { createApiPortalAdapter } from './apiPortalAdapter.js'
import { createPortalServices } from './portalService.js'
import { ApiError, createApiClient } from './apiClient.js'
import { messageCommands, personalMessage } from './apiMessages.js'
import { directoryData, directoryId } from '../test/directory.js'
import { messageRequest, personalNotice } from '../test/messageApi.js'
import { authPolicy, failure, jsonResponse, sessionInfo, staff } from '../test/api.js'

function transport(handler) {
  return vi.fn(async (url, options) => {
    if (url.endsWith('/auth/policy')) return jsonResponse(authPolicy)
    if (url.endsWith('/me')) return jsonResponse(sessionInfo())
    if (url.endsWith('/api/directory')) return jsonResponse({ ...directoryData(), personalMessages: true })
    return handler(url, options)
  })
}
const input = { id: directoryId(90), expectedVersion: 1 }
const savedRead = { ...input, version: 2, read: true, readAt: '2026-10-13T11:00:00Z' }
delete savedRead.expectedVersion

it('loads personal messages into the scoped API snapshot and enables its existing route', async () => {
  const services = createPortalServices(createApiPortalAdapter({ fetchImpl: transport(() => jsonResponse([personalNotice()])) }))
  const snapshot = await services.load()
  expect(snapshot.capabilities.personalMessages).toBe(true)
  expect(snapshot.data.messages).toEqual([personalNotice()])
  expect(snapshot).not.toHaveProperty('messageReadPending')
})

it('uses a reviewed personal version for read and unread commands', async () => {
  const fetch = transport((_url, options) => {
    const body = JSON.parse(options.body)
    return jsonResponse({ id: input.id, version: body.expectedVersion + 1, read: body.read, readAt: body.read ? savedRead.readAt : null })
  })
  const services = createPortalServices(createApiPortalAdapter({ fetchImpl: fetch }))
  expect(await services.messageService.markRead(input)).toEqual(savedRead)
  expect(await services.messageService.markUnread({ ...input, expectedVersion: 2 })).toEqual({ id: input.id, version: 3, read: false, readAt: null })
  expect(fetch.mock.calls.filter(([, options]) => options.method === 'POST').map(([, options]) => JSON.parse(options.body))).toEqual([{ expectedVersion: 1, read: true }, { expectedVersion: 2, read: false }])
})

it('a snapshot read reconciles a committed unknown command without repeating it', async () => {
  let writes = 0
  const fetch = transport((url, options) => {
    if (options.method === 'POST') { writes++; throw new Error('offline') }
    return jsonResponse(url.includes('/message-read-saves/') ? savedRead : [personalNotice(savedRead)])
  })
  const services = createPortalServices(createApiPortalAdapter({ fetchImpl: fetch }))
  await expect(services.messageService.markRead(input)).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
  const snapshot = await services.load()
  expect(snapshot).not.toHaveProperty('messageReadPending')
  expect(snapshot.data.messages[0].read).toBe(true)
  expect(services.peekRecovery({ resource: 'update' })).toBe(false)
  expect(writes).toBe(1)
})

it('missing receipts retain the original intent across snapshot recovery and prevent replacement commands', async () => {
  let writes = 0
  const fetch = transport((url, options) => {
    if (options.method === 'POST') { if (++writes === 1) throw new Error('offline'); return jsonResponse(savedRead) }
    return url.includes('/message-read-saves/') ? failure('not_found', 404) : jsonResponse([personalNotice()])
  })
  const services = createPortalServices(createApiPortalAdapter({ fetchImpl: fetch }))
  await expect(services.messageService.markRead(input)).rejects.toThrow()
  const snapshot = await services.load()
  expect(snapshot).not.toHaveProperty('messageReadPending')
  expect(services.peekRecovery({ resource: 'update' })).toBe(true)
  await expect(services.messageService.markUnread(input)).rejects.toMatchObject({ code: 'SAVE_UNCERTAIN' })
  await services.messageService.markRead(input)
  const posts = fetch.mock.calls.filter(([, options]) => options.method === 'POST').map(([, options]) => options)
  expect(posts).toHaveLength(2)
  expect(posts[1].body).toBe(posts[0].body)
  expect(posts[1].headers['Idempotency-Key']).toBe(posts[0].headers['Idempotency-Key'])
})

it.each([
  { recipientUserId: directoryId(99) }, { readBy: { other: true } }, { read: true }, { version: -1 },
  { requestId: directoryId(91) }, { createdAt: 'invalid' },
])('rejects malformed or wrongly scoped message projections: %j', patch => {
  expect(() => personalMessage(personalNotice(patch), staff)).toThrow()
})

it.each(['trainer_rates', 'remuneration_pending'])('rejects Admin financial message leakage: %s', kind => {
  expect(() => personalMessage(personalNotice({ kind }), { ...staff, role: 'admin' })).toThrow()
})

it.each(['trainer_availability', 'fixed_weekly_schedule', 'session_time', 'session_trainer'])('maps the exact %s proposal into the approved read-only comparison', kind => {
  const fields = kind === 'trainer_availability' ? {} : { client_id: directoryId(7), purchase_id: directoryId(8) }
  if (kind.startsWith('session_')) Object.assign(fields, { session_id: directoryId(9), slots: [] })
  if (kind === 'session_time') Object.assign(fields, { old_date: '2026-10-13', new_date: '2026-10-14', old_start: '10:00:00', old_end: '11:00:00', new_start: '11:00:00', new_end: '12:00:00' })
  if (kind === 'session_trainer') fields.replacement_trainer_id = directoryId(2)
  const request = messageRequest({ kind, ...fields })
  const result = personalMessage(personalNotice({ requestId: request.id, request }), staff)
  expect(result.status).toBe('pending')
  expect(result.request.type).toBe(kind)
  if (kind === 'trainer_availability') expect(result.request.newAvailability.Monday).toEqual([['11:00', '12:00']])
  if (kind === 'fixed_weekly_schedule') expect(result.request.newSlots[0]).toMatchObject({ day: 'Monday', from: '11:00', to: '12:00' })
  if (kind === 'session_time') expect(result.request.next).toEqual({ date: '2026-10-14', from: '11:00', to: '12:00' })
  if (kind === 'session_trainer') expect(result.request.replacementTrainerId).toBe(directoryId(2))
})

it('rejects missing reviewed versions and stale rendered login commands', async () => {
  const fetch = transport(() => jsonResponse(savedRead))
  const services = createPortalServices(createApiPortalAdapter({ fetchImpl: fetch }))
  await expect(services.messageService.markRead({ id: input.id })).rejects.toMatchObject({ code: 'INVALID_REQUEST' })
  await expect(services.forSession(999).messageService.markRead(input)).rejects.toMatchObject({ code: 'SESSION_CHANGED' })
  expect(fetch).not.toHaveBeenCalled()
})

it('a later Messages command detects account changes before submitting a write', async () => {
  let identities = 0
  const fetch = vi.fn(async (url, options) => {
    if (url.endsWith('/auth/policy')) return jsonResponse(authPolicy)
    if (url.endsWith('/me')) return jsonResponse(++identities === 1 ? sessionInfo() : { ...sessionInfo(), user: { ...staff, id: directoryId(99), role: 'admin' } })
    if (url.endsWith('/api/directory')) return jsonResponse({ ...directoryData(), personalMessages: true })
    if (url.endsWith('/api/messages') && options.method === 'GET') return jsonResponse([])
    throw new Error('Must not submit a command with old authority')
  })
  const services = createPortalServices(createApiPortalAdapter({ fetchImpl: fetch }))
  const snapshot = await services.load()
  await expect(services.forSession(snapshot.sessionGeneration).messageService.markRead(input)).rejects.toMatchObject({ code: 'SESSION_CHANGED' })
  expect(fetch.mock.calls.some(([, options]) => options.method === 'POST')).toBe(false)
})

const trainer = { ...staff, role: 'trainer', trainerId: directoryId(1) }
const cancellationInput = { id: directoryId(91), expectedVersion: 1 }
const cancellation = { id: directoryId(91), version: 2, status: 'cancelled', at: '2026-10-13T16:00:00Z', by: { id: trainer.id, name: trainer.name } }
function cancellationTransport(handler) {
  return vi.fn(async (url, options) => {
    if (url.endsWith('/auth/policy')) return jsonResponse(authPolicy)
    if (url.endsWith('/me')) return jsonResponse({ ...sessionInfo(), user: trainer })
    if (url.endsWith('/api/directory')) return jsonResponse({ ...directoryData(), packages: [], personalMessages: true, requestCancellationWrites: true })
    if (url.endsWith('/api/messages')) return jsonResponse([])
    return handler(url, options)
  })
}
it('cancellation retains its version and historical actor in personal messages', () => {
  const request = messageRequest({ status: 'cancelled', version: 2, resolved_at: cancellation.at, resolved_by: cancellation.by })
  expect(personalMessage(personalNotice({ requestId: request.id, request }), trainer)).toMatchObject({ requestVersion: 2, status: 'cancelled', cancelledAt: cancellation.at, cancelledBy: cancellation.by })
  expect(() => personalMessage(personalNotice({ requestId: request.id, request: { ...request, resolved_by: { ...cancellation.by, email: 'private@example.test' } } }), trainer)).toThrow()
})
it('an interrupted committed cancellation reconciles before any retry and never cancels twice', async () => {
  const fetch = cancellationTransport((_url, options) => {
    if (options.method === 'POST') throw new Error('offline')
    return jsonResponse(cancellation)
  })
  const services = createPortalServices(createApiPortalAdapter({ fetchImpl: fetch }))
  await expect(services.requestService.cancel(cancellationInput)).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
  expect(await services.requestService.cancel(cancellationInput)).toEqual(cancellation)
  const posts = fetch.mock.calls.filter(([, options]) => options.method === 'POST')
  expect(posts).toHaveLength(1)
  expect(JSON.parse(posts[0][1].body)).toEqual({ expectedVersion: 1 })
})
it('an absent cancellation receipt preserves original input and key until explicit retry', async () => {
  let writes = 0
  const fetch = cancellationTransport((_url, options) => {
    if (options.method === 'POST') { if (++writes === 1) throw new Error('offline'); return jsonResponse(cancellation) }
    return failure('not_found', 404)
  })
  const services = createPortalServices(createApiPortalAdapter({ fetchImpl: fetch }))
  await expect(services.requestService.cancel(cancellationInput)).rejects.toThrow()
  const snapshot = await services.load()
  expect(snapshot).not.toHaveProperty('requestCancellationPending')
  expect(services.peekRecovery({ resource: 'update' })).toBe(true)
  expect(snapshot.capabilities.requestCancellationWrites).toBe(true)
  await expect(services.requestService.cancel({ ...cancellationInput, expectedVersion: 2 })).rejects.toMatchObject({ code: 'SAVE_UNCERTAIN' })
  await services.requestService.cancel(cancellationInput)
  const posts = fetch.mock.calls.filter(([, options]) => options.method === 'POST').map(([, options]) => options)
  expect(posts).toHaveLength(2)
  expect(posts[0].body).toBe(posts[1].body)
  expect(posts[0].headers['Idempotency-Key']).toBe(posts[1].headers['Idempotency-Key'])
})
it('owners and invalid versions cannot issue cancellation commands', async () => {
  const fetch = transport(() => { throw new Error('No command allowed') })
  const services = createPortalServices(createApiPortalAdapter({ fetchImpl: fetch }))
  await expect(services.requestService.cancel(cancellationInput)).rejects.toMatchObject({ code: 'forbidden' })
  await expect(services.requestService.cancel({ ...cancellationInput, expectedVersion: 0 })).rejects.toMatchObject({ code: 'INVALID_REQUEST' })
  expect(fetch.mock.calls.some(([, options]) => options.method === 'POST')).toBe(false)
})

it('retains a single postponed-session comparison without inventing a replacement booking', () => {
  const request = messageRequest({ kind: 'session_postpone', client_id: directoryId(7), purchase_id: directoryId(4), session_id: directoryId(5), old_date: '2026-10-14', old_start: '10:00:00', old_end: '11:00:00', slots: [] })
  const row = personalMessage(personalNotice({ requestId: request.id, request }), staff)
  expect(row.request.changes).toEqual([{ sessionId: directoryId(5), before: { scheduleState: 'scheduled', date: '2026-10-14', from: '10:00', to: '11:00' }, next: { scheduleState: 'open', date: '', from: '', to: '' } }])
  for (const patch of [{ new_date: '2026-10-20' }, { old_date: null }, { old_end: '09:00:00' }]) expect(() => personalMessage(personalNotice({ requestId: request.id, request: { ...request, ...patch } }), staff)).toThrow()
})

it('retains Open as the original state when a pending request proposes booking it', () => {
  const request = messageRequest({ kind: 'session_time', client_id: directoryId(7), purchase_id: directoryId(4), session_id: directoryId(5), new_date: '2026-10-14', new_start: '10:00:00', new_end: '11:00:00', slots: [] })
  const row = personalMessage(personalNotice({ requestId: request.id, request }), staff)
  expect(row.request.previous).toEqual({ scheduleState: 'open', date: '', from: '', to: '' })
  expect(row.request.next).toEqual({ date: '2026-10-14', from: '10:00', to: '11:00' })
  expect(() => personalMessage(personalNotice({ requestId: request.id, request: { ...request, old_start: '09:00:00' } }), staff)).toThrow()
})

it('a background snapshot does not replace the inbox while its read command is still in flight', async () => {
  let finish, started
  const active = new Promise(resolve => { started = resolve })
  const fetch = transport((url, options) => {
    if (options.method === 'POST') { started(); return new Promise(resolve => { finish = () => resolve(jsonResponse(savedRead)) }) }
    return url.includes('/message-read-saves/') ? failure('not_found', 404) : jsonResponse([personalNotice()])
  })
  const services = createPortalServices(createApiPortalAdapter({ fetchImpl: fetch }))
  const saving = services.messageService.markRead(input)
  await active
  try {
    const snapshot = await services.load()
    expect(snapshot).not.toHaveProperty('messageReadPending')
    expect(fetch.mock.calls.some(([url]) => url.includes('/message-read-saves/'))).toBe(false)
  } finally { finish(); await saving }
  expect(await services.load()).not.toHaveProperty('messageReadPending')
  expect(services.peekRecovery({ resource: 'update' })).toBe(false)
})

it('checks an interrupted read against the current personal version and isolates unrelated messages', async () => {
  const release = vi.fn()
  let version = 1
  const client = createApiClient({ origin: 'https://example.test' })
  client.remember(sessionInfo())
  const auth = async generation => ({ user: staff, sessionGeneration: generation, readCaching: true })
  const http = { generation: () => 1, holdUpdate: () => release, get: vi.fn(async path => {
    if (path.startsWith('/api/message-read-saves/')) throw Object.assign(new Error('Missing'), { code: 'not_found', status: 404 })
    if (path === '/api/portal/inbox?subject=' + input.id) return { identity: sessionInfo(), subject: input.id, items: [personalNotice(version === 1 ? {} : savedRead)] }
    throw new Error('Unexpected read')
  }), post: vi.fn().mockRejectedValueOnce(new Error('Lost'))
    .mockResolvedValueOnce({ ...savedRead, id: directoryId(80) })
    .mockResolvedValueOnce({ ...savedRead, version: 3, read: false, readAt: null }) }
  const messages = messageCommands({ ...http, acceptSession: client.acceptSession }, auth)
  await expect(messages.save(input, true, 1)).rejects.toThrow('Lost')
  await messages.reconcileForSession(await auth(1))
  expect(release).not.toHaveBeenCalled()
  await expect(messages.save({ ...input, id: directoryId(80) }, true, 1)).resolves.toMatchObject({ id: directoryId(80) })
  version = 2
  await messages.reconcileForSession(await auth(1))
  expect(release).toHaveBeenCalledTimes(2)
  await expect(messages.save({ ...input, expectedVersion: 2 }, false, 1)).resolves.toMatchObject({ version: 3, read: false })
  expect(http.post.mock.calls.map(([, body]) => body)).toEqual([{ expectedVersion: 1, read: true }, { expectedVersion: 1, read: true }, { expectedVersion: 2, read: false }])
})

it('keeps a lost read private to its message when the subject recheck is offline', async () => {
  const release = vi.fn()
  const auth = async generation => ({ user: staff, sessionGeneration: generation, readCaching: true })
  const http = { generation: () => 1, holdUpdate: () => release, get: vi.fn(async path => {
    if (path.startsWith('/api/message-read-saves/')) throw Object.assign(new Error('Missing'), { code: 'not_found', status: 404 })
    throw Object.assign(new Error('Offline'), { code: 'NETWORK_ERROR' })
  }), post: vi.fn().mockRejectedValueOnce(new Error('Lost')).mockResolvedValueOnce({ ...savedRead, id: directoryId(80) }) }
  const messages = messageCommands(http, auth)
  await expect(messages.save(input, true, 1)).rejects.toThrow('Lost')
  await messages.reconcileForSession(await auth(1))
  expect(release).not.toHaveBeenCalled()
  await expect(messages.save({ ...input, id: directoryId(80) }, true, 1)).resolves.toMatchObject({ id: directoryId(80) })
  expect(http.post).toHaveBeenCalledTimes(2)
})

it('retires an unavailable message after a missing receipt without blocking the inbox or writing again', async () => {
  const release = vi.fn()
  const auth = async generation => ({ user: staff, sessionGeneration: generation, readCaching: true })
  const http = { generation: () => 1, holdUpdate: () => release, get: vi.fn(async () => {
    throw Object.assign(new Error('Unavailable'), { code: 'not_found', status: 404 })
  }), post: vi.fn().mockRejectedValue(new Error('Lost')) }
  const messages = messageCommands(http, auth)
  await expect(messages.save(input, true, 1)).rejects.toThrow('Lost')
  await messages.reconcileForSession(await auth(1))
  expect(http.get.mock.calls[1][0]).toContain('/api/portal/inbox?subject=' + input.id)
  expect(release).toHaveBeenCalledOnce()
  await messages.reconcileForSession(await auth(1))
  expect(http.get).toHaveBeenCalledTimes(2)
  expect(http.post).toHaveBeenCalledOnce()
})

function interruptedInbox(operation) {
  const user = operation === 'cancel' ? trainer : staff
  const identity = { ...sessionInfo(), user }
  const http = createApiClient({ origin: 'https://api.example' })
  http.remember(identity)
  const auth = async () => ({ user, sessionGeneration: 0, readCaching: true })
  const decision = operation === 'cancel' ? 'cancelled' : 'rejected'
  const { at, by } = cancellation
  const messageId = directoryId(90)
  const initial = operation === 'dismiss' ? { id: messageId, expectedClientVersion: 2 }
    : { id: directoryId(91), messageId, expectedVersion: 1, ...(operation === 'resolve' && { decision }) }
  const other = { ...initial, id: directoryId(51), ...(operation !== 'dismiss' && { messageId: directoryId(50) }) }
  const saved = id => operation === 'dismiss'
    ? { id, renewalStatus: 'removed', renewalDismissal: { at, by } }
    : { id, version: 2, status: decision, at, by }
  const transport = { ...http,
    get: vi.fn(async path => {
      if (path === '/api/portal/inbox?subject=' + messageId) {
        if (transport.state === 'offline') throw new ApiError('NETWORK_ERROR', 'Interrupted')
        if (transport.state === 'revoked') throw new ApiError('not_found', 'Unavailable', 404)
        const closed = transport.state === 'closed'
        const context = { canDismissRenewal: !closed, renewalClientVersion: closed ? null : transport.state === 'new version' ? 3 : 2 }
        const request = messageRequest({ id: initial.id, ...(closed && { version: 2, status: 'approved', resolved_at: at, resolved_by: by }) })
        const item = personalNotice(operation === 'dismiss' ? { kind: 'renewal', renewalStatus: closed ? 'renewed' : 'active' }
          : { request, requestId: initial.id })
        return { identity, subject: messageId, items: [item], context }
      }
      if (transport.state === 'confirmed') return saved(initial.id)
      throw new ApiError('not_found', 'Missing receipt', 404)
    }),
    post: vi.fn().mockRejectedValueOnce(new Error('Lost reply')).mockImplementation(async path => saved(path.includes(initial.id) ? initial.id : other.id)),
  }
  const commands = messageCommands(transport, auth)
  return { transport, initial, other, submit: input => commands[operation](input, 0),
    refresh: async state => { transport.state = state; await commands.reconcileForSession(await auth()) } }
}

it.each(['dismiss', 'resolve', 'cancel'])('isolates an interrupted %s by target and preserves its original key through an outage', async operation => {
  const { transport, initial, other, submit, refresh } = interruptedInbox(operation)
  await expect(submit(initial)).rejects.toThrow('Lost reply')
  await refresh('offline')
  expect(transport.hasUnconfirmedSave()).toBe(true)
  await expect(submit(other)).resolves.toMatchObject({ id: other.id })
  await refresh('open')
  expect(transport.hasUnconfirmedSave()).toBe(true)
  await expect(submit({ ...initial, retryOnly: true })).resolves.toMatchObject({ id: initial.id })
  const attempts = transport.post.mock.calls
  expect(attempts).toHaveLength(3)
  expect(attempts[0]).toEqual(attempts[2])
  expect(attempts[0][2].idempotencyKey).not.toBe(attempts[1][2].idempotencyKey)
  expect(attempts[0][1]).not.toHaveProperty('messageId')
  expect(transport.hasUnconfirmedSave()).toBe(false)
})

it.each([
  ['dismiss', 'closed'], ['dismiss', 'new version'], ['dismiss', 'revoked'],
  ['resolve', 'closed'], ['cancel', 'closed'],
])('retires the interrupted %s after a missing receipt and a verified %s message', async (operation, state) => {
  const { transport, initial, submit, refresh } = interruptedInbox(operation)
  await expect(submit(initial)).rejects.toThrow('Lost reply')
  await refresh(state)
  expect(transport.hasUnconfirmedSave()).toBe(false)
  expect(transport.get.mock.calls[1][0]).toBe('/api/portal/inbox?subject=' + (initial.messageId ?? initial.id))
  await expect(submit({ ...initial, retryOnly: true })).rejects.toMatchObject({ code: 'SAVE_SETTLED' })
  expect(transport.post).toHaveBeenCalledOnce()
})

it.each(['dismiss', 'resolve', 'cancel'])('hands a confirmed %s receipt to the same reopened decision without another POST', async operation => {
  const { transport, initial, submit, refresh } = interruptedInbox(operation)
  await expect(submit(initial)).rejects.toThrow('Lost reply')
  await refresh('confirmed')
  await expect(submit({ ...initial, retryOnly: true })).resolves.toMatchObject({ id: initial.id })
  expect(transport.post).toHaveBeenCalledOnce()
  expect(transport.hasUnconfirmedSave()).toBe(false)
})
