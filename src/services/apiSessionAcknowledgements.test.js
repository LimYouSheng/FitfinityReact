import { expect, it, vi } from 'vitest'
import { sessionAcknowledgementCommands } from './apiSessionAcknowledgements.js'
import { ApiError } from './apiClient.js'
import { createConfiguredPortalServices } from './defaultPortalServices.js'
import { jsonResponse, sessionInfo } from '../test/api.js'
import { directoryId as id } from '../test/directory.js'
import { signatureFixture } from '../test/fixtures/signature.js'

const reviewed = () => ({ sessionId: id(1), version: 2, expected: 'a'.repeat(64), previousMethod: null, used: 0, total: 12, signoffs: [] })
const input = () => ({ sessionId: id(1), reviewed: reviewed(), acknowledgement: { method: 'late_no_show', note: 'Absent', trainerSignature: signatureFixture } })
const saved = () => ({ sessionId: id(1), version: 3, acknowledgementId: id(8), method: 'late_no_show', sequence: 1, used: 1, savedAt: '2026-10-24T08:00:00Z' })
const actor = async () => ({ user: { role: 'trainer' }, sessionGeneration: 0 })

it.each(['owner', 'admin', 'trainer'])('configured %s reviews and completes a session through the API', async role => {
  const fetch = vi.fn(async (url, options) => jsonResponse(url.endsWith('/me') ? { ...sessionInfo(), user: { ...sessionInfo().user, role, ...(role === 'trainer' ? { trainerId: id(9) } : {}) } } : options.method === 'GET' ? reviewed() : saved()))
  const services = createConfiguredPortalServices({ mode: 'api', fetchImpl: fetch }).forSession(0)
  expect((await services.reviewSessionAcknowledgement({ id: id(1), expectedVersion: 2 })).reviewed).toEqual(reviewed())
  expect(await services.sessionService.acknowledge(input())).toEqual(saved())
  const [, options] = fetch.mock.calls.find(([, options]) => options.method === 'POST')
  expect(JSON.parse(options.body)).toEqual({ expected: 'a'.repeat(64), method: 'late_no_show', note: 'Absent', trainerSignature: signatureFixture })
})

it('recovers an interrupted completion without a second write or changed signature', async () => {
  const http = { post: vi.fn(async () => { throw new ApiError('NETWORK_ERROR', 'Lost') }), get: vi.fn(async () => saved()) }
  const service = sessionAcknowledgementCommands(http, actor)
  await expect(service.save(input(), 0)).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
  await expect(service.save({ ...input(), acknowledgement: { method: 'late_no_show', note: 'Changed' } }, 0)).rejects.toMatchObject({ code: 'SAVE_UNCERTAIN' })
  const restored = await service.review({ id: id(1), expectedVersion: 3 }, 0)
  expect(restored).toMatchObject({ uncertain: true, draft: input().acknowledgement })
  expect(await service.save({ sessionId: id(1), reviewed: restored.reviewed, acknowledgement: restored.draft }, 0)).toEqual(saved())
  expect(http.post).toHaveBeenCalledTimes(1)
  http.get.mockResolvedValueOnce(reviewed())
  expect((await service.review({ id: id(1), expectedVersion: 2 }, 0)).uncertain).toBe(false)
})

it('rejects stale reviews, invalid signatures and incorrect credit effects', async () => {
  const service = sessionAcknowledgementCommands({ get: async () => reviewed(), post: async () => ({ ...saved(), used: 2 }) }, actor)
  await expect(service.review({ id: id(1), expectedVersion: 1 }, 0)).rejects.toMatchObject({ code: 'VERSION_CONFLICT' })
  await expect(service.save({ ...input(), acknowledgement: { method: 'signature', signerName: 'Client', signature: [], note: '' } }, 0)).rejects.toMatchObject({ code: 'INVALID_REQUEST' })
  for (const signerName of ['\u200b', 'a'.repeat(201)]) {
    await expect(service.sign({ sessionId: id(1), reviewed: reviewed(), signoff: { kind: 'client', signerName, signature: signatureFixture } }, 0)).rejects.toMatchObject({ code: 'INVALID_REQUEST' })
  }
  await expect(service.save(input(), 0)).rejects.toMatchObject({ code: 'API_RESPONSE' })
})

it('recovers a lost signature response with its original receipt and never completes implicitly', async () => {
  const value = { id: id(20), kind: 'client', signerName: 'Client', signature: signatureFixture,
    contentSha256: 'b'.repeat(64), recordedAt: '2026-10-24T08:00:00Z', recordedBy: id(3) }
  const http = { post: vi.fn(async () => { throw new ApiError('NETWORK_ERROR', 'Lost') }), get: vi.fn(async () => value) }
  const service = sessionAcknowledgementCommands(http, actor)
  const original = { sessionId: id(1), reviewed: reviewed(), signoff: { kind: 'client', signerName: 'Client', signature: signatureFixture } }
  await expect(service.sign(original, 0)).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
  await expect(service.sign({ ...original, signoff: { ...original.signoff, signerName: 'Changed' } }, 0)).rejects.toMatchObject({ code: 'SAVE_UNCERTAIN' })
  const restored = await service.review({ id: id(1), expectedVersion: 2 }, 0)
  expect(restored).toMatchObject({ uncertain: true, draft: original.signoff })
  expect(await service.sign({ sessionId: id(1), reviewed: restored.reviewed, signoff: restored.draft }, 0)).toEqual(value)
  expect(http.post).toHaveBeenCalledTimes(1)
  expect(http.post.mock.calls[0][0]).toBe(`/api/sessions/${id(1)}/sign-offs`)
  expect(http.get.mock.calls[0][0]).toMatch(/^\/api\/session-sign-offs\//)
  http.get.mockResolvedValueOnce({ ...reviewed(), signoffs: [value] })
  const next = await service.review({ id: id(1), expectedVersion: 2 }, 0)
  expect(next.uncertain).toBe(false)
  expect(next.reviewed.signoffs).toEqual([value])
})

it('refuses duplicate or malformed current signatures in completion review', async () => {
  const value = reviewed()
  const signature = { id: id(20), kind: 'trainer', signerName: 'Trainer', signature: signatureFixture,
    contentSha256: 'b'.repeat(64), recordedAt: '2026-10-24T08:00:00Z', recordedBy: id(3) }
  const service = sessionAcknowledgementCommands({ get: async () => value }, actor)
  value.signoffs = [signature, { ...signature, id: id(21) }]
  await expect(service.review({ id: id(1), expectedVersion: 2 }, 0)).rejects.toMatchObject({ code: 'API_RESPONSE' })
  value.signoffs = [{ ...signature, signature: [] }]
  await expect(service.review({ id: id(1), expectedVersion: 2 }, 0)).rejects.toMatchObject({ code: 'API_RESPONSE' })
})

it.each(['signature', 'completion'])('checks the original %s receipt when reviewing another session', async kind => {
  const release = vi.fn()
  const signoff = { kind: 'client', signerName: 'Client', signature: signatureFixture }
  const signature = { ...signoff, id: id(20), contentSha256: 'b'.repeat(64), recordedAt: '2026-10-24T08:00:00Z', recordedBy: id(3) }
  const http = {
    holdUpdate: () => release,
    post: vi.fn().mockRejectedValue(new ApiError('NETWORK_ERROR', 'Lost')),
    get: vi.fn(async path => {
      if (path.endsWith('/acknowledgement-review')) return { ...reviewed(), sessionId: id(2) }
      return kind === 'signature' ? signature : saved()
    }),
  }
  const service = sessionAcknowledgementCommands(http, actor)
  const write = kind === 'signature' ? service.sign({ sessionId: id(1), reviewed: reviewed(), signoff }, 0) : service.save(input(), 0)
  await expect(write).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
  await expect(service.review({ id: id(2), expectedVersion: 2 }, 0)).resolves.toMatchObject({ uncertain: false })
  expect(http.get.mock.calls[0][0]).toMatch(kind === 'signature' ? /^\/api\/session-sign-offs\// : /^\/api\/session-acknowledgements\//)
  expect(release).toHaveBeenCalledOnce()
  expect(http.post).toHaveBeenCalledOnce()
})
