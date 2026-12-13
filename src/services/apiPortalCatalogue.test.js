import { expect, it, vi } from 'vitest'
import { createApiClient } from './apiClient.js'
import { createPortalReadState } from './portalReadState.js'
import { portalCatalogue } from './apiPortalCatalogue.js'
import { jsonResponse, sessionInfo } from '../test/api.js'
import { directoryData, directoryId } from '../test/directory.js'

const exercise = { id: directoryId(80), version: 1, name: 'Test movement', category: 'Core', status: 'active', mediaType: null }
const page = (resource, patch = {}) => ({ identity: sessionInfo(), resource, subject: null, page: 1, pageCount: 1, total: 1, query: '', status: '', category: '', categories: resource === 'packages' ? [] : ['Core'], items: resource === 'packages' ? directoryData().packages : [exercise], ...patch })
function setup(value) {
  const fetch = vi.fn(async () => jsonResponse(value))
  const http = createApiClient({ baseUrl: 'https://api.example', fetchImpl: fetch })
  http.acceptSession(value.identity)
  return { fetch, read: portalCatalogue(http, createPortalReadState(http.generation), () => 0) }
}
it.each(['packages', 'exercises'])('reuses the complete default %s page', async resource => {
  const { fetch, read } = setup(page(resource))
  const first = await read({ resource }, 0)
  expect(first.items).toHaveLength(1)
  expect(await read({ resource, page: 1 }, 0)).toEqual(first)
  expect(fetch).toHaveBeenCalledTimes(1)
})
it('fetches complete exercise details only for the selected subject', async () => {
  const { mediaType: _mediaType, ...fields } = exercise
  const full = { ...fields, description: 'Complete movement details', media: null, createdAt: '2026-10-01T00:00:00Z', updatedAt: '2026-10-01T00:00:00Z' }
  const { read } = setup(page('exercises', { subject: exercise.id, items: [full] }))
  expect((await read({ resource: 'exercises', subject: exercise.id }, 0)).items[0]).toEqual(full)
})
it.each([{ total: 2 }, { resource: 'packages' }, { items: [{ ...exercise, description: 'Unexpected full body' }] }, { subject: exercise.id }])('rejects incomplete or misaddressed summaries %j', patch => {
  const { read } = setup(page('exercises', patch))
  return expect(read({ resource: 'exercises' }, 0)).rejects.toMatchObject({ code: 'API_RESPONSE' })
})

it.each([true, false])('confirms a previously empty library once when planning, published=%s', async published => {
  const query = { resource: 'exercises', status: 'active' }
  const empty = page('exercises', { status: 'active', items: [], total: 0 })
  const { read, fetch } = setup(empty)
  expect((await read(query, 0, { speculative: true })).total).toBe(0)
  const current = published ? page('exercises', { status: 'active' }) : empty
  fetch.mockResolvedValueOnce(jsonResponse(current))
  const open = () => read({ ...query, forPlan: true }, 0)
  const [first, concurrent] = await Promise.all([open(), open()])
  expect(first.items).toEqual(current.items)
  expect(concurrent).toEqual(first)
  expect(await open()).toEqual(first)
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(fetch.mock.calls[1][0]).toBe(fetch.mock.calls[0][0])
  expect(fetch.mock.calls[1][0]).not.toContain('forPlan')
})
