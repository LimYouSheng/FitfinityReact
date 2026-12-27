import { webcrypto } from 'node:crypto'
import { Blob, File, Buffer } from 'node:buffer'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ApiError, createApiClient } from './apiClient.js'
import { exerciseLibraryCommands } from './apiExerciseLibrary.js'
import { portalRequest } from './portalContracts.js'
import { fileDigest, getLibraryMedia } from './apiLibraryMedia.js'
import { directoryId as id } from '../test/directory.js'
import { directoryData } from '../test/directory.js'
import { authPolicy, jsonResponse, sessionInfo } from '../test/api.js'
import { personalNotice } from '../test/messageApi.js'
import { createApiPortalAdapter } from './apiPortalAdapter.js'

beforeEach(() => { vi.stubGlobal('crypto', webcrypto); vi.stubGlobal('Blob', Blob); vi.stubGlobal('File', File) })
afterEach(() => vi.unstubAllGlobals())
const signed = `https://storage.example.test/private?X-Amz-Signature=${'a'.repeat(64)}`
const input = () => ({ draft: { name: 'Original exercise', category: 'Core', description: '', status: 'active' }, mediaFile: new File(['original'], 'reference.png', { type: 'image/png' }) })
const saved = () => ({ id: id(1), version: 1, name: 'Original exercise', category: 'Core', description: '', status: 'active', createdAt: '2026-10-24T10:00:00Z', updatedAt: '2026-10-24T10:00:00Z', media: { id: id(2), name: 'reference.png', type: 'image/png', size: 8 } })
const actor = async () => ({ user: { role: 'owner' }, sessionGeneration: 0 })

it('keeps reservations and original attachments independent across exercise records and a new draft', async () => {
  const original = input()
  const existing = { id: id(20), expectedVersion: 4, draft: { ...original.draft, name: 'Existing' } }
  const http = { ...createApiClient({ origin: 'https://example.test' }),
    get: vi.fn(async () => { throw new ApiError('not_found', 'Not received.', 404) }),
    post: vi.fn().mockRejectedValueOnce(new ApiError('NETWORK_ERROR', 'Lost create'))
      .mockRejectedValueOnce(new ApiError('NETWORK_ERROR', 'Lost edit'))
      .mockResolvedValueOnce({}).mockResolvedValueOnce({ ...saved(), id: existing.id, version: 5, name: 'Existing', media: null }),
  }
  const service = exerciseLibraryCommands(http, actor)
  await expect(service.save(original, 0)).rejects.toMatchObject({ code: 'NETWORK_ERROR', commandPending: true })
  await expect(service.save(existing, 0)).rejects.toMatchObject({ code: 'NETWORK_ERROR', commandPending: true })
  expect(service.pendingInput(0, 'new').mediaFile.name).toBe('reference.png')
  expect(service.pendingInput(0, existing.id)).toEqual(existing)
  expect(service.pendingInput(0, id(21))).toBeNull()
  await expect(service.save({ ...existing, expectedVersion: 5 }, 0)).rejects.toMatchObject({ code: 'SAVE_UNCERTAIN' })
  await expect(service.save({ ...existing, retryOnly: true }, 0)).resolves.toMatchObject({ id: existing.id, version: 5 })
  expect(service.pendingInput(0, existing.id)).toBeNull()
  expect(service.pendingInput(0, 'new').mediaFile.size).toBe(8)
  expect(http.hasUnconfirmedSave()).toBe(true)
  const keys = http.post.mock.calls.map(([, , options]) => options.idempotencyKey)
  expect(keys[0]).not.toBe(keys[1])
  expect(keys.slice(2)).toEqual([keys[1], keys[1]])
  http.clear()
  expect(service.pendingInput(0, 'new')).toBeNull()
})

it('keeps an unconfirmed status action with the original exercise without sending it as a field', async () => {
  const update = { id: id(20), expectedVersion: 4, statusOnly: true, draft: { ...input().draft, status: 'inactive' } }
  const http = { generation: () => 0, post: vi.fn().mockRejectedValue(new Error('Connection interrupted')) }
  const service = exerciseLibraryCommands(http, actor)
  const request = portalRequest({ service: 'exerciseLibraryService', operation: 'save', input: update }, 'api')
  await expect(service.save(request.input, 0)).rejects.toMatchObject({ commandPending: true })
  expect(service.pendingInput(0, update.id)).toEqual(update)
  expect(http.post).toHaveBeenCalledExactlyOnceWith('/api/exercise-library/save-intents', {
    id: update.id, expectedVersion: 4, ...update.draft, upload: null, removeMedia: false,
  }, expect.anything())
})

it('does not freeze the exercise editor on a session check failure before reservation', async () => {
  const http = { generation: () => 0, post: vi.fn() }
  const check = vi.fn().mockRejectedValue(new ApiError('NETWORK_ERROR', 'Could not reach the server.'))
  const service = exerciseLibraryCommands(http, check)
  await expect(service.save(input(), 0)).rejects.toMatchObject({ commandPending: false })
  expect(http.post).not.toHaveBeenCalled()
  expect(service.pendingInput(0)).toBeNull()
})

it('keeps the library and inbox together in the authenticated snapshot', async () => {
  const fetch = async url => {
    if (url.endsWith('/auth/policy')) return jsonResponse(authPolicy)
    if (url.endsWith('/me')) return jsonResponse(sessionInfo())
    if (url.endsWith('/api/directory')) return jsonResponse({ ...directoryData(), personalMessages: true, exerciseLibraryWorkflows: true })
    if (url.endsWith('/api/exercise-library')) return jsonResponse({ items: [saved()], categories: ['Core'] })
    return jsonResponse([personalNotice()])
  }
  const result = await createApiPortalAdapter({ fetchImpl: fetch }).load()
  expect(result.data.exerciseLibrary).toEqual([saved()])
  expect(result.data.messages).toEqual([personalNotice()])
  expect(result.policy.exerciseCategories).toEqual(['Core'])
  expect(result.capabilities.exerciseLibraryWorkflows).toBe(true)
})

it('recovers a lost commit without sending another file or accepting changed intent', async () => {
  let key, result = null
  const original = input(), hash = await fileDigest(original.mediaFile)
  const http = { ...createApiClient({ origin: 'https://example.test' }), reconcileMutation: vi.fn(),
    get: vi.fn(async () => ({ key, state: result ? 'completed' : 'pending', result, uploadUntil: '2026-10-24T10:05:00Z' })),
    post: vi.fn(async (path, _body, options) => {
      key = options.idempotencyKey
      if (path.endsWith('/upload')) return { url: signed, headers: { 'Content-Type': 'image/png', 'If-None-Match': '*', 'x-amz-checksum-sha256': Buffer.from(hash, 'hex').toString('base64') } }
      if (path.endsWith('/commit')) { result = saved(); throw new ApiError('NETWORK_ERROR', 'Lost commit response') }
      return { key, state: 'pending', result: null, uploadUntil: '2026-10-24T10:05:00Z' }
    }) }
  const fetch = vi.fn(async () => new Response('', { status: 200 }))
  const service = exerciseLibraryCommands(http, actor, fetch)
  await expect(service.save(original, 0)).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
  await expect(service.save({ ...original, draft: { ...original.draft, name: 'Changed' } }, 0)).rejects.toMatchObject({ code: 'SAVE_UNCERTAIN' })
  expect(http.hasUnconfirmedSave()).toBe(true)
  expect(http.reconcileMutation).not.toHaveBeenCalled()
  expect(service.hasPending(0)).toBe(true)
  expect(service.hasPending(1)).toBe(false)
  const originalResult = result
  result = { ...result, name: 'Wrong receipt' }
  await expect(service.recover(0)).rejects.toMatchObject({ code: 'API_RESPONSE' })
  expect(http.hasUnconfirmedSave()).toBe(true)
  expect(http.reconcileMutation).not.toHaveBeenCalled()
  result = originalResult
  expect(await service.recover(0)).toEqual(saved())
  expect(service.hasPending(0)).toBe(false)
  expect(http.hasUnconfirmedSave()).toBe(false)
  expect(http.reconcileMutation).toHaveBeenCalledExactlyOnceWith('/api/exercise-library', 0)
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(fetch.mock.calls[0][1]).toMatchObject({ credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer' })
  expect(Object.keys(fetch.mock.calls[0][1].headers).sort()).toEqual(['Content-Type', 'If-None-Match', 'x-amz-checksum-sha256'])
  expect(http.post.mock.calls.filter(([path]) => path.endsWith('/commit'))).toHaveLength(1)
})

it('drops an unresolved library file and its update hold immediately on account replacement', async () => {
  const fetchImpl = vi.fn().mockRejectedValue(new Error('Lost reservation'))
  const http = createApiClient({ origin: 'https://example.test', fetchImpl })
  http.remember(sessionInfo())
  const upload = vi.fn()
  const service = exerciseLibraryCommands(http, actor, upload)
  await expect(service.save(input(), 0)).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
  expect(service.pendingInput(0).mediaFile.size).toBe(8)
  expect(http.hasUnconfirmedSave()).toBe(true)
  const replacement = sessionInfo()
  http.remember({ ...replacement, user: { ...replacement.user, id: id(22) } })
  expect(http.generation()).toBe(1)
  expect(service.pendingInput(0)).toBeNull()
  expect(http.hasUnconfirmedSave()).toBe(false)
  expect(upload).not.toHaveBeenCalled()
  expect(fetchImpl).toHaveBeenCalledOnce()
})

it('stops before sending bytes if the login changes after the upload lease', async () => {
  let generation = 0
  const original = input(), hash = await fileDigest(original.mediaFile)
  const http = { generation: () => generation, post: async path => {
    if (path.endsWith('/upload')) {
      generation++
      return { url: signed, headers: { 'Content-Type': 'image/png', 'If-None-Match': '*', 'x-amz-checksum-sha256': Buffer.from(hash, 'hex').toString('base64') } }
    }
    return {}
  } }
  const fetch = vi.fn()
  const service = exerciseLibraryCommands(http, actor, fetch)
  await expect(service.save(original, 0)).rejects.toMatchObject({ code: 'SESSION_CHANGED' })
  expect(fetch).not.toHaveBeenCalled()
})

it('denies Trainer saves before any upload or API mutation', async () => {
  const http = { generation: () => 0, post: vi.fn() }, fetch = vi.fn()
  const service = exerciseLibraryCommands(http, async () => ({ user: { role: 'trainer' }, sessionGeneration: 0 }), fetch)
  await expect(service.save(input(), 0)).rejects.toMatchObject({ status: 403 })
  expect(http.post).not.toHaveBeenCalled(); expect(fetch).not.toHaveBeenCalled()
})

it('rejects changed download bytes before offering playback', async () => {
  const file = input().mediaFile
  const http = { get: vi.fn(async () => ({ url: signed, sha256: await fileDigest(file), size: 8, type: 'image/png', version: 1 })) }
  const fetch = vi.fn(async () => new Response('tampered', { headers: { 'Content-Type': 'image/png', 'Content-Length': '8' } }))
  await expect(getLibraryMedia(http, fetch, id(2), 0, () => {})).rejects.toMatchObject({ code: 'MEDIA_RESPONSE' })
  expect(http.get).toHaveBeenCalledTimes(1)
})

it('rechecks current authority after exact bytes arrive and denies revoked playback', async () => {
  const file = input().mediaFile
  const http = { get: vi.fn(async path => {
    if (path.includes('/check?')) throw new ApiError('not_found', 'Attachment removed', 404)
    return { url: signed, sha256: await fileDigest(file), size: 8, type: 'image/png', version: 1 }
  }) }
  const fetch = vi.fn(async () => new Response('original', { headers: { 'Content-Type': 'image/png', 'Content-Length': '8' } }))
  await expect(getLibraryMedia(http, fetch, id(2), 0, () => {})).rejects.toMatchObject({ status: 404 })
  expect(http.get.mock.calls[1][0]).toContain('/check?version=1')
})

it.each(['APPROVAL_PENDING', 'approval_closed'])('retires an uncertain upload after its original receipt confirms %s', async code => {
  const original = input(), hash = await fileDigest(original.mediaFile)
  const http = { ...createApiClient({ origin: 'https://example.test' }),
    get: vi.fn(async () => { throw new ApiError(code, 'Original review outcome', 409) }),
    post: vi.fn(async path => {
      if (path.endsWith('/upload')) return { url: signed, headers: { 'Content-Type': 'image/png', 'If-None-Match': '*', 'x-amz-checksum-sha256': Buffer.from(hash, 'hex').toString('base64') } }
      if (path.endsWith('/commit')) throw new ApiError('NETWORK_ERROR', 'Lost submission response')
      return {}
    }) }
  const fetch = vi.fn(async () => new Response('', { status: 200 }))
  const service = exerciseLibraryCommands(http, async () => ({ user: { role: 'admin' }, sessionGeneration: 0 }), fetch)
  await expect(service.save(original, 0)).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
  expect(service.pendingInput(0)).not.toBeNull()
  expect(http.hasUnconfirmedSave()).toBe(true)
  const writes = http.post.mock.calls.length
  await expect(service.recover(0)).rejects.toMatchObject({ code })
  expect(service.pendingInput(0)).toBeNull()
  expect(http.hasUnconfirmedSave()).toBe(false)
  expect(await service.recover(0)).toBeNull()
  expect(http.post).toHaveBeenCalledTimes(writes)
  expect(fetch).toHaveBeenCalledTimes(1)
})
