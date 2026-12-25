import { expect, it, vi } from 'vitest'
import { messageUndoCommands } from './apiMessageUndo.js'

const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const availableReview = () => ({ id: id(4), messageId: id(5), expected: 'b'.repeat(64), expiresAt: new Date(Date.now() + 3600000).toISOString() })
const auth = async generation => ({ sessionGeneration: generation, user: { role: 'owner' } })

it('Undo reconciles the original result after transport loss rather than rebuilding a review', async () => {
  const saved = { id: id(8), status: 'undone', undoneAt: '2026-10-24T00:00:00Z' }
  const http = { get: vi.fn(async path => path === '/api/messages' ? [{ id: id(5), undo: { id: id(4), kind: 'package_deletion' } }] : path.endsWith('undo-review') ? availableReview() : saved), post: vi.fn().mockRejectedValue(new Error('lost')) }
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
  const http = { get: vi.fn(async path => path === '/api/messages'
    ? [{ id: id(5), undo: { id: id(4), kind: 'package_deletion' } }]
    : availableReview()), post: vi.fn().mockResolvedValue(saved) }
  const trainer = async generation => ({ sessionGeneration: generation, user: { role: 'trainer' } })
  expect(await messageUndoCommands(http, auth)({ id: id(5) }, 1)).toEqual(saved)
  expect(http.post.mock.calls[0][0]).toBe(`/api/package-actions/${id(4)}/undo`)
  expect(http.post.mock.calls[0][1]).toEqual({ expected: 'b'.repeat(64) })
  http.get.mockResolvedValue([{ id: id(5), undo: { id: id(4), kind: 'package_deletion' } }])
  await expect(messageUndoCommands(http, trainer)({ id: id(5) }, 1)).rejects.toMatchObject({ code: 'forbidden' })
  expect(http.post).toHaveBeenCalledTimes(1)
})

it('keeps an uncertain package Undo from being replaced by a package Undo', async () => {
  const http = { get: vi.fn(async path => path === '/api/messages'
    ? [{ id: id(5), undo: { id: id(4), kind: 'package_deletion' } }]
    : availableReview()), post: vi.fn().mockRejectedValue(new Error('lost')) }
  const undo = messageUndoCommands(http, auth)
  await expect(undo({ id: id(5) }, 1)).rejects.toThrow('lost')
  await expect(undo({ id: id(6) }, 1)).rejects.toMatchObject({ code: 'SAVE_UNCERTAIN' })
  expect(http.post).toHaveBeenCalledTimes(1)
  expect(http.get).toHaveBeenCalledTimes(2)
})

it('refuses a receipt for another change and blocks simultaneous Undo submissions', async () => {
  let finish
  const http = { get: vi.fn(async path => path === '/api/messages'
    ? [{ id: id(5), undo: { id: id(4), kind: 'package_deletion' } }]
    : availableReview()), post: vi.fn(() => new Promise(resolve => { finish = resolve })) }
  const undo = messageUndoCommands(http, auth), first = undo({ id: id(5) }, 1)
  await vi.waitFor(() => expect(http.post).toHaveBeenCalledTimes(1))
  await expect(undo({ id: id(6) }, 1)).rejects.toMatchObject({ code: 'SAVE_PENDING' })
  finish({ id: id(8), actionId: id(9), status: 'undone', undoneAt: '2026-10-24T00:00:00Z' })
  await expect(first).rejects.toMatchObject({ code: 'API_RESPONSE' })
})

it('rejects a retired action even if a cached inbox supplied a valid identifier', async () => {
  const http = { get: vi.fn().mockResolvedValue([{ id: id(5), undo: { id: id(4), kind: 'session_change' } }]), post: vi.fn() }
  await expect(messageUndoCommands(http, auth)({ id: id(5) }, 1)).rejects.toMatchObject({ code: 'OPERATION_UNAVAILABLE' })
  expect(http.post).not.toHaveBeenCalled()
})

it.each(['available', 'expired', 'changed', 'unreachable'])('checks a missing Undo receipt before a deliberate retry when the review is %s', async outcome => {
  const saved = { id: id(8), status: 'undone', undoneAt: new Date().toISOString() }
  const review = availableReview()
  let reviews = 0
  const http = { get: vi.fn(async path => {
    if (path === '/api/messages') return [{ id: id(5), undo: { id: id(4), kind: 'package_deletion' } }]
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
  expect(reviews).toBe(1)
  const retry = () => undo({ id: id(5), retryOnly: true }, 1)
  if (outcome === 'available') {
    await expect(retry()).resolves.toEqual(saved)
    expect(http.post.mock.calls[1]).toEqual(http.post.mock.calls[0])
    await expect(retry()).rejects.toMatchObject({ code: 'SAVE_SETTLED' })
  } else await expect(retry()).rejects.toMatchObject({ code: outcome === 'unreachable' ? 'NETWORK_ERROR' : 'state_conflict' })
  expect(reviews).toBe(outcome === 'unreachable' ? 1 : 2)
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
    const http = { holdUpdate: () => release, get: vi.fn(async path => {
      if (path === '/api/messages') return [{ id: id(5), undo: { id: id(4), kind: 'package_deletion' } }]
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
