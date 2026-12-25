import { expect, it, vi } from 'vitest'
import { messageUndoCommands } from './apiMessageUndo.js'
import { personalNotice } from '../test/messageApi.js'
import { sessionInfo, staff } from '../test/api.js'
import { createApiClient } from './apiClient.js'

const client = createApiClient({ origin: 'https://example.test' })
client.remember(sessionInfo())
const { acceptSession } = client

const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const availableReview = () => ({ id: id(4), messageId: id(5), expected: 'b'.repeat(64), expiresAt: new Date(Date.now() + 3600000).toISOString() })
const auth = async generation => ({ sessionGeneration: generation, user: staff })

const inbox = messageId => '/api/portal/inbox?subject=' + messageId
const subject = (messageId = id(5), actionId = id(4), kind = 'package_deletion') => ({
  identity: sessionInfo(), subject: messageId, items: [personalNotice({ id: messageId, undo: { id: actionId, kind, count: 1, status: 'available', expiresAt: availableReview().expiresAt } })],
})

it('Undo reconciles the original result after transport loss rather than rebuilding a review', async () => {
  const saved = { id: id(8), status: 'undone', undoneAt: '2026-10-24T00:00:00Z' }
  const http = { acceptSession, get: vi.fn(async path => path === inbox(id(5)) ? subject() : path.endsWith('undo-review') ? availableReview() : saved), post: vi.fn().mockRejectedValue(new Error('lost')) }
  const undo = messageUndoCommands(http, auth)
  await expect(undo({ id: id(5) }, 1)).rejects.toThrow('lost')
  expect(undo.pendingId(1)).toBe(id(5))
  expect(undo.pendingId(2)).toBeUndefined()
  expect(await undo({ id: id(5), receiptOnly: true }, 1)).toEqual(saved)
  expect(undo.pendingId(1)).toBeUndefined()
  await expect(undo({ id: id(5), receiptOnly: true }, 1)).rejects.toMatchObject({ code: 'SAVE_UNCERTAIN' })
  expect(http.post).toHaveBeenCalledTimes(1)
  expect(http.get.mock.calls.filter(([path]) => path.endsWith('undo-review'))).toHaveLength(1)
})

it('allows an Owner to submit a reviewed package restoration while preserving package authority', async () => {
  const saved = { id: id(8), actionId: id(4), status: 'undone', undoneAt: '2026-10-24T00:00:00Z' }
  const http = { acceptSession, get: vi.fn(async path => path === inbox(id(5))
    ? subject()
    : availableReview()), post: vi.fn().mockResolvedValue(saved) }
  const trainer = async generation => ({ sessionGeneration: generation, user: { role: 'trainer' } })
  expect(await messageUndoCommands(http, auth)({ id: id(5) }, 1)).toEqual(saved)
  expect(http.post.mock.calls[0][0]).toBe(`/api/package-actions/${id(4)}/undo`)
  expect(http.post.mock.calls[0][1]).toEqual({ expected: 'b'.repeat(64) })
  http.get.mockResolvedValue(subject())
  await expect(messageUndoCommands(http, trainer)({ id: id(5) }, 1)).rejects.toMatchObject({ code: 'forbidden' })
  expect(http.post).toHaveBeenCalledTimes(1)
})

it('keeps an uncertain Undo private to its message and allows a separate restoration', async () => {
  const http = { acceptSession, get: vi.fn(async path => {
    if (path === inbox(id(5))) return subject()
    if (path === inbox(id(6))) return subject(id(6), id(7))
    if (path.endsWith('/' + id(7) + '/undo-review')) return { ...availableReview(), id: id(7), messageId: id(6) }
    return availableReview()
  }), post: vi.fn().mockRejectedValueOnce(new Error('lost')).mockResolvedValue({ id: id(9), actionId: id(7), status: 'undone', undoneAt: '2026-10-24T00:00:00Z' }) }
  const undo = messageUndoCommands(http, auth)
  await expect(undo({ id: id(5) }, 1)).rejects.toThrow('lost')
  await expect(undo({ id: id(6) }, 1)).resolves.toMatchObject({ status: 'undone', actionId: id(7) })
  expect(undo.pendingId(1, id(5))).toBe(id(5))
  expect(undo.pendingId(1, id(6))).toBeUndefined()
  expect(http.post.mock.calls.map(([path]) => path)).toEqual(['/api/package-actions/' + id(4) + '/undo', '/api/package-actions/' + id(7) + '/undo'])
  expect(http.get.mock.calls.filter(([path]) => path === '/api/messages')).toHaveLength(0)
})

it('refuses a receipt for another change and blocks simultaneous Undo submissions', async () => {
  let finish
  const http = { acceptSession, get: vi.fn(async path => path === inbox(id(5))
    ? subject()
    : availableReview()), post: vi.fn(() => new Promise(resolve => { finish = resolve })) }
  const undo = messageUndoCommands(http, auth), first = undo({ id: id(5) }, 1)
  await vi.waitFor(() => expect(http.post).toHaveBeenCalledTimes(1))
  await expect(undo({ id: id(6) }, 1)).rejects.toMatchObject({ code: 'SAVE_PENDING' })
  finish({ id: id(8), actionId: id(9), status: 'undone', undoneAt: '2026-10-24T00:00:00Z' })
  await expect(first).rejects.toMatchObject({ code: 'API_RESPONSE' })
})

it('rejects a retired action even if a cached inbox supplied a valid identifier', async () => {
  const http = { acceptSession, get: vi.fn().mockResolvedValue(subject(id(5), id(4), 'session_change')), post: vi.fn() }
  await expect(messageUndoCommands(http, auth)({ id: id(5) }, 1)).rejects.toMatchObject({ code: 'OPERATION_UNAVAILABLE' })
  expect(http.post).not.toHaveBeenCalled()
})

it.each(['available', 'expired', 'changed', 'unreachable'])('checks a missing Undo receipt before a deliberate retry when the review is %s', async outcome => {
  const saved = { id: id(8), status: 'undone', undoneAt: new Date().toISOString() }
  const review = availableReview()
  let reviews = 0
  const http = { acceptSession, get: vi.fn(async path => {
    if (path === inbox(id(5))) return subject()
    if (path.endsWith('undo-review')) {
      if (++reviews === 1) return review
      if (outcome === 'expired') return { ...review, expiresAt: new Date(0).toISOString() }
      if (outcome === 'changed') return { ...review, expected: 'c'.repeat(64) }
      return review
    }
    if (outcome === 'unreachable') throw Object.assign(new Error('Offline'), { code: 'NETWORK_ERROR' })
    throw Object.assign(new Error('Missing'), { code: 'not_found', status: 404 })
  }), post: vi.fn().mockRejectedValueOnce(new Error('Interrupted')).mockResolvedValue(saved) }
  const undo = messageUndoCommands(http, auth)
  await expect(undo({ id: id(5) }, 1)).rejects.toThrow('Interrupted')
  await expect(undo({ id: id(5), receiptOnly: true }, 1)).rejects.toMatchObject({ code: outcome === 'unreachable' ? 'NETWORK_ERROR' : 'SAVE_UNCERTAIN' })
  expect(http.post).toHaveBeenCalledTimes(1)
  expect(reviews).toBe(outcome === 'unreachable' ? 1 : 2)
  const retry = () => undo({ id: id(5), retryOnly: true }, 1)
  if (outcome === 'available') {
    await expect(retry()).resolves.toEqual(saved)
    expect(http.post.mock.calls[1]).toEqual(http.post.mock.calls[0])
    await expect(retry()).rejects.toMatchObject({ code: 'SAVE_SETTLED' })
  } else await expect(retry()).rejects.toMatchObject({ code: outcome === 'unreachable' ? 'NETWORK_ERROR' : 'state_conflict' })
  expect(reviews).toBe(outcome === 'unreachable' ? 1 : 3)
  expect(http.post).toHaveBeenCalledTimes(outcome === 'available' ? 2 : 1)
  expect(undo.pendingId(1)).toBe(outcome === 'unreachable' ? id(5) : undefined)
})

it('releases an expired Undo only after its missing receipt and unavailable review are confirmed', async () => {
  const clock = vi.spyOn(Date, 'now').mockReturnValue(1700000000000)
  try {
    const expiresAt = new Date(Date.now() + 1000).toISOString()
    const review = { ...availableReview(), expiresAt }
    let result = review
    const release = vi.fn()
    const http = { acceptSession, holdUpdate: () => release, get: vi.fn(async path => {
      if (path === inbox(id(5))) return subject()
      if (path.endsWith('undo-review')) {
        if (result instanceof Error) throw result
        return result
      }
      throw Object.assign(new Error('Missing'), { code: 'not_found', status: 404 })
    }), post: vi.fn().mockRejectedValue(new Error('Interrupted')) }
    const undo = messageUndoCommands(http, auth)
    await expect(undo({ id: id(5) }, 1)).rejects.toThrow('Interrupted')
    clock.mockReturnValue(Date.parse(expiresAt))
    const check = () => undo({ id: id(5), receiptOnly: true }, 1)
    result = Object.assign(new Error('Offline'), { code: 'NETWORK_ERROR' })
    await expect(check()).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
    expect(release).not.toHaveBeenCalled()
    expect(undo.pendingId(1)).toBe(id(5))
    result = Object.assign(new Error('Expired'), { code: 'state_conflict', status: 409 })
    await expect(check()).rejects.toMatchObject({ code: 'state_conflict' })
    expect(release).toHaveBeenCalledTimes(1)
    expect(undo.pendingId(1)).toBeUndefined()
    expect(http.post).toHaveBeenCalledTimes(1)
  } finally { clock.mockRestore() }
})

it('releases an unexpired Undo after a missing receipt and a confirmed restoration on another device', async () => {
  const release = vi.fn()
  const http = { acceptSession, holdUpdate: () => release, get: vi.fn(async path => {
    if (path === inbox(id(5))) return subject()
    if (path.endsWith('/undo-review')) {
      if (http.post.mock.calls.length) throw Object.assign(new Error('Already restored'), { code: 'state_conflict', status: 409 })
      return availableReview()
    }
    if (path.startsWith('/api/package-undos/')) throw Object.assign(new Error('Missing'), { code: 'not_found', status: 404 })
    throw new Error('Unexpected read')
  }), post: vi.fn().mockRejectedValue(new Error('Interrupted')) }
  const undo = messageUndoCommands(http, auth)
  await expect(undo({ id: id(5) }, 1)).rejects.toThrow('Interrupted')
  await expect(undo({ id: id(5), receiptOnly: true }, 1)).rejects.toMatchObject({ code: 'state_conflict' })
  expect(undo.pendingId(1)).toBeUndefined()
  expect(release).toHaveBeenCalledOnce()
  expect(http.post).toHaveBeenCalledOnce()
})

it('loads a single subject for Undo even when the complete inbox exceeds 2,000 messages', async () => {
  const http = { acceptSession, get: vi.fn(async path => {
    if (path === '/api/messages') throw Object.assign(new Error('Inbox too large'), { code: 'directory_capacity', status: 503 })
    if (path === inbox(id(5))) return subject()
    return availableReview()
  }), post: vi.fn().mockResolvedValue({ id: id(8), actionId: id(4), status: 'undone', undoneAt: '2026-10-24T00:00:00Z' }) }
  await expect(messageUndoCommands(http, auth)({ id: id(5) }, 1)).resolves.toMatchObject({ status: 'undone' })
  expect(http.get.mock.calls.map(([path]) => path)).toEqual([inbox(id(5)), '/api/package-actions/' + id(4) + '/undo-review'])
  expect(http.post).toHaveBeenCalledOnce()
})

it('checks the selected inbox response belongs to this sign-in before reviewing Undo', async () => {
  const response = { ...subject(), identity: { ...sessionInfo(), csrfToken: 'b'.repeat(64) } }
  const http = { acceptSession, get: vi.fn(async path => path === inbox(id(5)) ? response : availableReview()), post: vi.fn() }
  await expect(messageUndoCommands(http, auth)({ id: id(5) }, 1)).rejects.toMatchObject({ code: 'SESSION_CHANGED' })
  expect(http.post).not.toHaveBeenCalled()
  expect(http.get).toHaveBeenCalledOnce()
})
