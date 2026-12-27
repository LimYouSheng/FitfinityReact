import { webcrypto } from 'node:crypto'
import { Blob, File, Buffer } from 'node:buffer'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ApiError, createApiClient } from './apiClient.js'
import { confirmReceipt } from './confirmReceipt.js'
import { sessionMediaCommands } from './apiSessionMedia.js'
import { fileDigest, getLibraryMedia } from './apiLibraryMedia.js'
import { directoryId as id } from '../test/directory.js'

beforeEach(() => { vi.stubGlobal('crypto', webcrypto); vi.stubGlobal('Blob', Blob); vi.stubGlobal('File', File) })
afterEach(() => vi.unstubAllGlobals())
const actor = async () => ({ user: { role: 'trainer' }, sessionGeneration: 0 })
const target = () => ({ sessionId: id(1), exerciseId: id(2) })
const reviewed = () => ({ ...target(), version: 3, expected: 'a'.repeat(64), media: null })
const input = () => ({ ...target(), reviewed: reviewed(), file: new File(['recording'], 'training.webm', { type: 'video/webm' }), metadata: { name: 'training.webm' } })
const saved = () => ({ ...target(), version: 4, savedAt: '2026-10-24T10:00:00Z', media: { id: id(3), name: 'training.webm', type: 'video/webm', size: 9, attachedAt: '2026-10-24T10:00:00Z', expiresAt: '2026-10-31T10:00:00Z' } })
const signed = `https://storage.example.test/private?X-Amz-Signature=${'a'.repeat(64)}`

it('rejects a stale recording review before reserving any upload', async () => {
  const http = { generation: () => 0, get: vi.fn(async () => reviewed()), post: vi.fn() }
  await expect(sessionMediaCommands(http, actor).review({ ...target(), expectedVersion: 2 }, 0)).rejects.toMatchObject({ code: 'VERSION_CONFLICT' })
  expect(http.post).not.toHaveBeenCalled()
})

it('recovers a lost recording commit without repeating the upload or write', async () => {
  let key, result = null
  const request = input(), checksum = Buffer.from(await fileDigest(request.file), 'hex').toString('base64')
  const http = { ...createApiClient({ origin: 'https://example.test' }), reconcileMutation: vi.fn(),
    get: vi.fn(async () => ({ key, state: result ? 'completed' : 'pending', result, uploadUntil: '2026-10-24T10:05:00Z' })),
    post: vi.fn(async (path, _body, options) => {
      key = options.idempotencyKey
      if (path.endsWith('/upload')) return { url: signed, headers: { 'Content-Type': 'video/webm', 'If-None-Match': '*', 'x-amz-checksum-sha256': checksum } }
      if (path.endsWith('/commit')) { result = saved(); throw new ApiError('NETWORK_ERROR', 'Lost response') }
      return {}
    }) }
  const fetch = vi.fn(async () => new Response('', { status: 200 }))
  const service = sessionMediaCommands(http, actor, fetch)
  await expect(service.save(request, 0)).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
  await expect(service.save({ ...request, file: new File(['different'], 'changed.webm', { type: 'video/webm' }) }, 0)).rejects.toMatchObject({ code: 'SAVE_UNCERTAIN' })
  expect(http.hasUnconfirmedSave()).toBe(true)
  expect(http.reconcileMutation).not.toHaveBeenCalled()
  const pending = await service.review({ ...target(), expectedVersion: 3 }, 0)
  expect(pending.uncertain).toBe(true)
  expect(await pending.candidate.blob.text()).toBe('recording')
  const originalResult = result
  result = { ...result, exerciseId: id(99) }
  await expect(service.resume(target(), 0)).rejects.toMatchObject({ code: 'API_RESPONSE' })
  expect(http.hasUnconfirmedSave()).toBe(true)
  expect(http.reconcileMutation).not.toHaveBeenCalled()
  result = originalResult
  expect(await service.resume(target(), 0)).toEqual(saved())
  expect(http.hasUnconfirmedSave()).toBe(false)
  expect(http.reconcileMutation).toHaveBeenCalledExactlyOnceWith('/api/session-media', 0)
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(http.post.mock.calls.filter(([path]) => path.endsWith('/commit'))).toHaveLength(1)
  expect(fetch.mock.calls[0][1]).toMatchObject({ credentials: 'omit', redirect: 'error', cache: 'no-store' })
})

it('keeps an uncertain removal tied to its original recording and never uploads bytes', async () => {
  let key
  const http = { ...createApiClient({ origin: 'https://example.test' }),
    confirmReceipt: (read, active) => confirmReceipt(read, active, [0]),
    get: vi.fn(async () => ({ key, state: 'pending', result: null, uploadUntil: '2026-10-24T10:05:00Z' })),
    post: vi.fn(async (_path, _body, options) => { key = options.idempotencyKey; throw Object.assign(new ApiError('NETWORK_ERROR', 'Lost request'), { requestMethod: 'POST' }) }) }
  const fetch = vi.fn(), service = sessionMediaCommands(http, actor, fetch)
  await expect(service.save({ ...target(), reviewed: reviewed() }, 0, true)).rejects.toMatchObject({ code: 'SAVE_UNCERTAIN' })
  const receipt = '/api/session-media/intents/' + key
  expect(http.get.mock.calls.map(([path]) => path)).toEqual([receipt])
  await expect(service.review({ ...target(), exerciseId: id(9), expectedVersion: 3 }, 0)).rejects.toMatchObject({
    code: 'SAVE_UNCERTAIN', message: 'We couldn’t confirm the previous recording change for this session.',
  })
  expect(http.get.mock.calls.map(([path]) => path)).toEqual([receipt, receipt])
  expect(http.hasUnconfirmedSave()).toBe(true)
  http.get.mockResolvedValueOnce({ key, state: 'expired', result: null, uploadUntil: '2026-10-24T10:05:00Z' })
  await expect(service.resume(target(), 0)).rejects.toMatchObject({ code: 'SAVE_EXPIRED' })
  expect(http.hasUnconfirmedSave()).toBe(false)
  await expect(service.resume(target(), 0)).rejects.toMatchObject({ code: 'SAVE_PENDING' })
  expect(http.get.mock.calls.map(([path]) => path)).toEqual([receipt, receipt, receipt])
  expect(http.post).toHaveBeenCalledTimes(1); expect(fetch).not.toHaveBeenCalled()
})

it('clears the recording hold on sign-out and ignores a late storage acknowledgement', async () => {
  const request = input()
  const checksum = Buffer.from(await fileDigest(request.file), 'hex').toString('base64')
  const response = Promise.withResolvers()
  let tracker
  const http = {
    ...createApiClient({ origin: 'https://example.test' }),
    trackSessionIntent: intent => { tracker = intent },
    post: vi.fn().mockResolvedValueOnce({}).mockResolvedValueOnce({
      url: signed, headers: { 'Content-Type': 'video/webm', 'If-None-Match': '*', 'x-amz-checksum-sha256': checksum },
    }),
  }
  const upload = vi.fn().mockReturnValueOnce(response.promise)
  const media = sessionMediaCommands(http, actor, upload)
  const save = media.save(request, 0)
  await vi.waitFor(() => expect(upload).toHaveBeenCalledOnce())
  expect(http.hasUnconfirmedSave()).toBe(true)
  http.clear()
  expect(http.generation()).toBe(1)
  expect(http.hasUnconfirmedSave()).toBe(false)
  response.resolve(new Response('', { status: 200 }))
  await expect(save).rejects.toMatchObject({ code: 'SESSION_CHANGED' })
  expect(tracker.subject(0)).toBeNull()
  expect(http.post).toHaveBeenCalledTimes(2)
  expect(upload).toHaveBeenCalledOnce()
})

it('refuses oversized files before issuing an intent or uploading bytes', async () => {
  const http = { generation: () => 0, post: vi.fn() }, fetch = vi.fn()
  await expect(sessionMediaCommands(http, actor, fetch).save({ ...input(), file: new Blob([new Uint8Array(10 * 1024 * 1024 + 1)], { type: 'video/webm' }) }, 0)).rejects.toMatchObject({ code: 'INVALID_REQUEST' })
  expect(http.post).not.toHaveBeenCalled(); expect(fetch).not.toHaveBeenCalled()
})

it('rejects malformed recording metadata before reserving the upload', async () => {
  const http = { generation: () => 0, post: vi.fn() }, fetch = vi.fn()
  const service = sessionMediaCommands(http, actor, fetch)
  for (const metadata of [{ name: 'x'.repeat(256) }, { name: '\u200b' }, { duration: 61 }, { duration: 0 }, { caption: 'x'.repeat(10001) }]) {
    await expect(service.save({ ...input(), metadata }, 0)).rejects.toMatchObject({ code: 'INVALID_REQUEST' })
  }
  expect(http.post).not.toHaveBeenCalled()
  expect(fetch).not.toHaveBeenCalled()
})

it('allows an absent session recording without weakening library response validation', async () => {
  const http = { generation: () => 0, get: vi.fn(async () => null) }, fetch = vi.fn()
  expect(await sessionMediaCommands(http, actor, fetch).load(target(), 0)).toBeNull()
  await expect(getLibraryMedia(http, fetch, id(3), 0, () => {})).rejects.toMatchObject({ code: 'MEDIA_RESPONSE' })
  expect(fetch).not.toHaveBeenCalled()
})

it('requires the leased recording ID and version before playback and rejects lost scope or replacement', async () => {
  const file = input().file
  const lease = { url: signed, sha256: await fileDigest(file), size: file.size, type: file.type, version: 2 }
  const route = `/api/sessions/${id(1)}/exercises/${id(2)}/video`
  const http = { generation: () => 0, get: vi.fn(async () => lease) }
  const fetch = vi.fn(async () => new Response('recording', { headers: { 'Content-Type': file.type, 'Content-Length': String(file.size) } }))
  const load = () => sessionMediaCommands(http, actor, fetch).load(target(), 0)
  await expect(load()).rejects.toMatchObject({ code: 'MEDIA_RESPONSE' })
  lease.assetId = 'untrusted&version=3'
  await expect(load()).rejects.toMatchObject({ code: 'MEDIA_RESPONSE' })
  expect(fetch).not.toHaveBeenCalled()

  lease.assetId = id(3)
  for (const status of [404, 409, 200]) {
    http.get.mockClear().mockResolvedValueOnce(lease)
    if (status === 200) {
      http.get.mockResolvedValueOnce({ valid: true })
      expect(await (await load()).text()).toBe('recording')
    } else {
      http.get.mockRejectedValueOnce(new ApiError(status === 404 ? 'not_found' : 'conflict', 'Unavailable', status))
      await expect(load()).rejects.toMatchObject({ status })
    }
    expect(http.get.mock.calls).toEqual([
      [route, { expectedGeneration: 0 }],
      [`${route}/check?version=2&assetId=${id(3)}`, { expectedGeneration: 0 }],
    ])
  }
})

it('normalizes MediaRecorder codec parameters while signing and retaining the exact bytes', async () => {
  const request = { ...input(), file: new File(['recording'], 'training.webm', { type: 'video/webm;codecs=vp8' }) }
  const checksum = Buffer.from(await fileDigest(request.file), 'hex').toString('base64')
  const http = { generation: () => 0, post: vi.fn(async path => {
    if (path.endsWith('/upload')) return { url: signed, headers: { 'Content-Type': 'video/webm', 'If-None-Match': '*', 'x-amz-checksum-sha256': checksum } }
    return path.endsWith('/commit') ? saved() : {}
  }) }
  const fetch = vi.fn(async () => new Response('', { status: 200 }))
  expect(await sessionMediaCommands(http, actor, fetch).save(request, 0)).toEqual(saved())
  expect(http.post.mock.calls[0][1].upload.type).toBe('video/webm')
  expect(fetch.mock.calls[0][1].body.type).toBe('video/webm')
  expect(await fetch.mock.calls[0][1].body.text()).toBe('recording')
})

it('exports only the reviewed recording after verifying bytes and checking scope again', async () => {
  const file = input().file
  const media = saved().media
  const lease = { url: signed, sha256: await fileDigest(file), size: file.size, type: file.type, version: 2, assetId: id(7) }
  const http = { generation: () => 0, get: vi.fn(async path =>
    path.endsWith('/review') ? { ...reviewed(), media } : path.includes('/check?') ? { valid: true } : lease) }
  const fetch = vi.fn(async () => new Response('recording', { headers: { 'Content-Type': file.type, 'Content-Length': String(file.size) } }))
  const load = () => sessionMediaCommands(http, actor, fetch).load({ ...target(), forExport: true, expectedVersion: 3 }, 0)
  await expect(load()).rejects.toMatchObject({ code: 'MEDIA_RESPONSE' })
  expect(fetch).not.toHaveBeenCalled()
  lease.assetId = media.id
  const exported = await load()
  expect(await exported.blob.text()).toBe('recording')
  expect(exported.expiresAt).toBe(media.expiresAt)
  expect(http.get.mock.lastCall[0]).toContain('/check?version=2&assetId=' + media.id)
})

it('stops a pending recording recovery before upload or commit if this same cover loses access', async () => {
  const receipt = Promise.withResolvers()
  let tracker
  const http = {
    ...createApiClient({ origin: 'https://example.test' }),
    trackSessionIntent: intent => { tracker = intent },
    post: vi.fn().mockRejectedValueOnce(new ApiError('NETWORK_ERROR', 'Lost response')),
    get: vi.fn().mockReturnValueOnce(receipt.promise),
  }
  const upload = vi.fn()
  const media = sessionMediaCommands(http, actor, upload)
  await expect(media.save(input(), 0)).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
  tracker.retire(id(9), 0)
  tracker.retire(id(1), 1)
  expect(tracker.subject(0)).toBe(id(1))
  expect(http.hasUnconfirmedSave()).toBe(true)
  const resume = media.resume(target(), 0)
  await vi.waitFor(() => expect(http.get).toHaveBeenCalledOnce())
  tracker.retire(id(1), 0)
  expect(http.hasUnconfirmedSave()).toBe(false)
  receipt.reject(new ApiError('not_found', 'Unavailable', 404))
  await expect(resume).rejects.toMatchObject({ status: 404 })
  expect(upload).not.toHaveBeenCalled()
  expect(http.post).toHaveBeenCalledOnce()
  await expect(media.resume(target(), 0)).rejects.toMatchObject({ code: 'SAVE_PENDING' })
})

it.each(['completed', 'pending'])('checks an interrupted recording removal automatically when the receipt is %s', async state => {
  const removed = { ...saved(), media: null }
  const http = {
    ...createApiClient({ origin: 'https://example.test' }), confirmReceipt,
    get: vi.fn(async path => ({ key: path.split('/').at(-1), state, result: state === 'completed' ? removed : null, uploadUntil: '2026-10-24T10:05:00Z' })),
    post: vi.fn(async path => {
      if (path.endsWith('/commit')) throw Object.assign(new ApiError('NETWORK_ERROR', 'Lost response'), { requestMethod: 'POST' })
      return {}
    }),
  }
  const upload = vi.fn(), media = sessionMediaCommands(http, actor, upload)
  vi.useFakeTimers()
  try {
    const saving = media.save({ ...target(), reviewed: { ...reviewed(), media: saved().media } }, 0, true)
    if (state === 'completed') await expect(saving).resolves.toEqual(removed)
    else {
      const timeout = expect(saving).rejects.toMatchObject({ code: 'SAVE_UNCERTAIN', commandPending: true })
      await vi.advanceTimersByTimeAsync(10000)
      await timeout
    }
    const key = http.post.mock.calls[0][2].idempotencyKey
    expect(http.get).toHaveBeenCalledTimes(state === 'completed' ? 1 : 3)
    for (const [path] of http.get.mock.calls) expect(path).toBe('/api/session-media/intents/' + key)
    expect(http.post.mock.calls.map(([path]) => path)).toEqual(['/api/session-media/intents', '/api/session-media/intents/' + key + '/commit'])
    expect(upload).not.toHaveBeenCalled()
    expect(http.hasUnconfirmedSave()).toBe(state === 'pending')
    if (state === 'pending') {
      http.get.mockResolvedValueOnce({ key, state: 'completed', result: removed, uploadUntil: '2026-10-24T10:05:00Z' })
      await expect(media.resume(target(), 0)).resolves.toEqual(removed)
      expect(http.hasUnconfirmedSave()).toBe(false)
      expect(http.post).toHaveBeenCalledTimes(2)
      expect(upload).not.toHaveBeenCalled()
    }
  } finally { vi.useRealTimers() }
})

it('checks a lost recording removal after sign-off when another booking is opened', async () => {
  const other = { ...reviewed(), sessionId: id(6) }
  const http = {
    ...createApiClient({ origin: 'https://example.test' }),
    get: vi.fn(async path => path.endsWith('/review') ? other : {
      key: path.split('/').at(-1), state: 'completed', result: { ...saved(), media: null }, uploadUntil: '2026-10-24T10:05:00Z',
    }),
    post: vi.fn().mockResolvedValueOnce({}).mockRejectedValueOnce(new Error('Lost')),
  }
  const upload = vi.fn(), media = sessionMediaCommands(http, actor, upload)
  await expect(media.save({ ...target(), reviewed: { ...reviewed(), media: saved().media } }, 0, true)).rejects.toThrow('Lost')
  expect(http.hasUnconfirmedSave()).toBe(true)
  await expect(media.review({ ...other, expectedVersion: 3 }, 0)).resolves.toMatchObject({ reviewed: other, uncertain: false })
  expect(http.hasUnconfirmedSave()).toBe(false)
  expect(upload).not.toHaveBeenCalled()
  expect(http.post).toHaveBeenCalledTimes(2)
})

it('bounds an unrelated recording receipt read and keeps the unresolved removal', async () => {
  const other = { ...reviewed(), sessionId: id(6) }
  const http = {
    ...createApiClient({ origin: 'https://example.test' }), confirmReceipt,
    get: vi.fn(async path => path.endsWith('/review') ? other : new Promise(() => {})),
    post: vi.fn().mockResolvedValueOnce({}).mockRejectedValueOnce(new Error('Lost')),
  }
  const media = sessionMediaCommands(http, actor)
  await expect(media.save({ ...target(), reviewed: { ...reviewed(), media: saved().media } }, 0, true)).rejects.toThrow('Lost')
  vi.useFakeTimers()
  try {
    const opening = media.review({ ...other, expectedVersion: 3 }, 0)
    await vi.advanceTimersByTimeAsync(10000)
    expect(http.get.mock.calls[0][1].signal?.aborted).toBe(true)
    await expect(opening).resolves.toMatchObject({ reviewed: other, uncertain: false })
    expect(http.hasUnconfirmedSave()).toBe(true)
    expect(http.post).toHaveBeenCalledTimes(2)
  } finally { vi.useRealTimers() }
})

it.each([true, false])('checks the target before retiring an absent removal receipt (exercise removed: %s)', async retired => {
  const other = { ...reviewed(), exerciseId: id(9), version: 5 }
  const original = { ...reviewed(), media: saved().media }
  const absent = new ApiError('not_found', 'Unavailable', 404)
  const http = {
    ...createApiClient({ origin: 'https://example.test' }), confirmReceipt,
    get: vi.fn(async url => {
      if (url.endsWith('/' + other.exerciseId + '/video/review')) return other
      if (!retired && url.endsWith('/' + original.exerciseId + '/video/review')) return { ...original, version: 5 }
      throw absent
    }),
    post: vi.fn().mockRejectedValueOnce(Object.assign(new ApiError('NETWORK_ERROR', 'Lost response'), { requestMethod: 'POST' })),
  }
  const media = sessionMediaCommands(http, actor)
  vi.useFakeTimers()
  try {
    const removing = media.save({ ...target(), reviewed: original }, 0, true)
    const unconfirmed = expect(removing).rejects.toMatchObject({ code: 'SAVE_UNCERTAIN', commandPending: true })
    await vi.advanceTimersByTimeAsync(10000)
    await unconfirmed
    expect(http.hasUnconfirmedSave()).toBe(true)
    const review = media.review({ ...other, expectedVersion: 5 }, 0)
    if (retired) await expect(review).resolves.toMatchObject({ reviewed: other, uncertain: false })
    else await expect(review).rejects.toMatchObject({ code: 'SAVE_UNCERTAIN' })
    expect(http.hasUnconfirmedSave()).toBe(!retired)
    if (!retired) await expect(media.review({ ...target(), expectedVersion: 5 }, 0)).resolves.toMatchObject({ reviewed: original, uncertain: true, remove: true })
    expect(http.post).toHaveBeenCalledOnce()
  } finally { vi.useRealTimers() }
})

it('checks a lost removal before reviewing another exercise when the original exercise left the booking', async () => {
  const other = { ...reviewed(), exerciseId: id(9), version: 5 }
  const http = {
    ...createApiClient({ origin: 'https://example.test' }), confirmReceipt,
    get: vi.fn().mockRejectedValue(new ApiError('unavailable', 'Receipt temporarily unavailable.', 503)),
    post: vi.fn().mockResolvedValueOnce({}).mockRejectedValueOnce(Object.assign(
      new ApiError('NETWORK_ERROR', 'Lost response'), { requestMethod: 'POST' })),
  }
  const upload = vi.fn(), media = sessionMediaCommands(http, actor, upload)
  vi.useFakeTimers()
  try {
    const removing = media.save({ ...target(), reviewed: { ...reviewed(), media: saved().media } }, 0, true)
    const unconfirmed = expect(removing).rejects.toMatchObject({ code: 'SAVE_UNCERTAIN', commandPending: true })
    await vi.advanceTimersByTimeAsync(10000)
    await unconfirmed
    const key = http.post.mock.calls[0][2].idempotencyKey
    const receipt = '/api/session-media/intents/' + key
    expect(http.get.mock.calls.map(([path]) => path)).toEqual([receipt, receipt, receipt])
    expect(http.hasUnconfirmedSave()).toBe(true)
    // The removal committed at version 4. A later plan edit removed that exercise.
    http.get.mockResolvedValueOnce({ key, state: 'completed', result: { ...saved(), media: null }, uploadUntil: '2026-10-24T10:05:00Z' })
      .mockResolvedValueOnce(other)
    await expect(media.review({ ...other, expectedVersion: 5 }, 0)).resolves.toMatchObject({ reviewed: other, uncertain: false })
    expect(http.get.mock.calls.slice(3).map(([path]) => path)).toEqual([
      receipt, '/api/sessions/' + other.sessionId + '/exercises/' + other.exerciseId + '/video/review',
    ])
    expect(http.hasUnconfirmedSave()).toBe(false)
    expect(http.post.mock.calls.map(([path]) => path)).toEqual(['/api/session-media/intents', receipt + '/commit'])
    expect(upload).not.toHaveBeenCalled()
  } finally { vi.useRealTimers() }
})
