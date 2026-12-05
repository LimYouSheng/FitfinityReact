import { expect, it, vi } from 'vitest'
import { createApiClient } from './apiClient.js'
import { createPortalReadState } from './portalReadState.js'
import { directoryPageKey, portalDirectory } from './apiPortalDirectory.js'
import { directoryData } from '../test/directory.js'
import { failure, jsonResponse, sessionInfo } from '../test/api.js'

function subjectResponse() {
  const value = directoryData()
  return { identity: sessionInfo(), resource: 'clients', subject: value.clients[0].id, page: 1, pageCount: 1, total: 1, query: '', status: 'all', kind: '', gender: '', trainer: null, trainerChoices: [], typeChoices: [], revision: 'a'.repeat(64), unchanged: false, scope: { coachingNotes: true, personalWrite: true, personalNameWrite: true, rates: false, ownAvailability: false, authority: 'b'.repeat(64) }, value }
}
function setup(fetch) {
  const http = createApiClient({ baseUrl: 'https://api.example', fetchImpl: fetch })
  http.acceptSession(sessionInfo())
  const reads = createPortalReadState(http.generation)
  return { reads, read: portalDirectory(http, reads, () => 0) }
}

it('caches direct records and explicitly revalidates the unchanged complete projection', async () => {
  const response = subjectResponse()
  const fetch = vi.fn().mockResolvedValueOnce(jsonResponse(response)).mockResolvedValueOnce(jsonResponse({ ...response, unchanged: true, value: null }))
  const { read } = setup(fetch)
  const query = { resource: 'clients', subject: response.subject }
  const first = await read(query, 0)
  expect(await read(query, 0)).toBe(first)
  expect(fetch).toHaveBeenCalledTimes(1)
  const second = await read(query, 0, { force: true })
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(new URL(fetch.mock.calls[1][0]).searchParams.get('revision')).toBe(response.revision)
  expect(second.directory).toBe(first.directory)
  expect(second.scope).toEqual(response.scope)
})

it('rejects an unchanged reply with different authority and evicts a newly denied subject', async () => {
  const response = subjectResponse()
  const fetch = vi.fn().mockResolvedValueOnce(jsonResponse(response)).mockResolvedValueOnce(jsonResponse({ ...response, unchanged: true, value: null, scope: { ...response.scope, coachingNotes: false } })).mockResolvedValueOnce(failure('not_found', 404))
  const { reads, read } = setup(fetch)
  const query = { resource: 'clients', subject: response.subject }
  await read(query, 0)
  await expect(read(query, 0, { force: true })).rejects.toMatchObject({ code: 'API_RESPONSE' })
  await expect(read(query, 0, { force: true })).rejects.toMatchObject({ code: 'not_found', resourceDenied: true })
  expect(reads.value(directoryPageKey(query), 0)).toBeUndefined()
})

it('reuses only a self profile whose cached grants match the verified identity proof', async () => {
  const value = { ...directoryData(), packages: [], clients: [] }
  const authority = 'c'.repeat(64)
  const identity = { ...sessionInfo(), user: { ...sessionInfo().user, role: 'trainer', trainerId: value.trainers[0].id, selfProfileAuthority: authority } }
  const response = { ...subjectResponse(), identity, resource: 'trainers', subject: value.trainers[0].id, value, scope: { coachingNotes: false, personalWrite: true, personalNameWrite: false, rates: true, ownAvailability: true, authority } }
  const fetch = vi.fn(async () => jsonResponse(response))
  const http = createApiClient({ baseUrl: 'https://api.example', fetchImpl: fetch })
  http.acceptSession(identity)
  const read = portalDirectory(http, createPortalReadState(http.generation), () => 0)
  const query = { resource: 'trainers', subject: response.subject }
  await read(query, 0, { selfAuthority: authority })
  await read(query, 0, { selfAuthority: authority })
  expect(fetch).toHaveBeenCalledTimes(1)
  await read(query, 0, { force: true })
  expect(fetch).toHaveBeenCalledTimes(2)
  await read(query, 0, { selfAuthority: 'd'.repeat(64) })
  expect(fetch).toHaveBeenCalledTimes(3)
  response.scope = { ...response.scope, authority: 'e'.repeat(64) }
  await expect(read(query, 0, { force: true })).rejects.toMatchObject({ code: 'API_RESPONSE' })
})


it('keeps assigned-client query membership separate and caches repeat page reads', async () => {
  const original = subjectResponse()
  const trainer = original.value.trainers[0].id
  const response = { ...original, subject: null, scope: null, revision: null, assigned: true, trainer, frequency: 2 }
  const fetch = vi.fn(async () => jsonResponse(response))
  const { read } = setup(fetch)
  const query = { resource: 'clients', trainer, assigned: true, frequency: '2' }
  const first = await read(query, 0)
  expect(first.items[0].id).toBe(original.subject)
  expect(await read(query, 0)).toBe(first)
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(new URL(fetch.mock.calls[0][0]).searchParams.get('frequency')).toBe('2')
  response.assigned = false
  await expect(read(query, 0, { force: true })).rejects.toMatchObject({ code: 'API_RESPONSE' })
})
