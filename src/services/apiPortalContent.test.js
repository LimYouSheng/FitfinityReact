import { expect, it, vi } from 'vitest'
import { createApiClient } from './apiClient.js'
import { createPortalReadState } from './portalReadState.js'
import { portalContent } from './apiPortalContent.js'
import { contentState } from '../test/contentApi.js'
import { jsonResponse, sessionInfo } from '../test/api.js'

const summary = () => Object.fromEntries(Object.entries(contentState()).filter(([key]) => key !== 'body'))
const page = patch => ({ identity: sessionInfo(), subject: null, page: 1, pageCount: 1, total: 1, query: '', status: '', items: [summary()], ...patch })
function setup(value) {
  const fetch = vi.fn(async () => jsonResponse(value))
  const http = createApiClient({ baseUrl: 'https://api.example', fetchImpl: fetch })
  http.acceptSession(value.identity)
  return { fetch, read: portalContent(http, createPortalReadState(http.generation), () => 0) }
}
it('reuses summary pages without materializing editor bodies', async () => {
  const { fetch, read } = setup(page())
  const first = await read({}, 0)
  expect(first.items[0]).not.toHaveProperty('body')
  expect(await read({ page: 1 }, 0)).toEqual(first)
  expect(fetch).toHaveBeenCalledTimes(1)
})
it('reads the complete separately addressed editor record', async () => {
  const { read } = setup(page({ subject: contentState().id, items: [contentState()] }))
  expect((await read({ subject: contentState().id }, 0)).items[0].body).toBe(contentState().body)
})
it.each([
  ['mismatched total', { total: 2 }],
  ['complete editor body', { items: [contentState()] }],
  ['different query', { query: 'different' }],
  ['Trainer identity', { identity: { ...sessionInfo(), user: { ...sessionInfo().user, role: 'trainer', trainerId: contentState().id } } }],
])('rejects oversized or mismatched summary projection (%s)', (_, patch) => {
  const { read } = setup(page(patch))
  return expect(read({}, 0)).rejects.toMatchObject({ code: 'API_RESPONSE' })
})
it('rejects a summary passed off as an editor body', () => {
  const { read } = setup(page({ subject: contentState().id }))
  return expect(read({ subject: contentState().id }, 0)).rejects.toMatchObject({ code: 'API_RESPONSE' })
})
