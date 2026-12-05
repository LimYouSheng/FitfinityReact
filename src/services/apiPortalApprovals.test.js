import { expect, it, vi } from 'vitest'
import { createApiClient } from './apiClient.js'
import { createPortalReadState } from './portalReadState.js'
import { portalApprovals } from './apiPortalApprovals.js'
import { jsonResponse, sessionInfo } from '../test/api.js'
import { directoryId } from '../test/directory.js'

const proposal = { id: directoryId(80), version: 1, actorId: directoryId(81), actorName: 'Admin', operation: 'content.save', area: 'content', body: { body: { draft: { title: 'Original' } } }, status: 'pending', createdAt: '2026-12-01T00:00:00Z', resolvedAt: null, resolvedBy: null }
function setup(identity = sessionInfo()) {
  const fetch = vi.fn(async raw => {
    const query = new URL(raw).searchParams
    const subject = query.get('subject')
    return jsonResponse({ identity, subject, total: subject ? 1 : 11, page: subject ? 1 : Number(query.get('page')), pageCount: subject ? 1 : 2, items: subject || query.get('page') === '2' ? [proposal] : Array.from({ length: 10 }, (_, index) => ({ ...proposal, id: directoryId(100 + index) })) })
  })
  const http = createApiClient({ baseUrl: 'https://api.example', fetchImpl: fetch })
  http.acceptSession(identity)
  const reads = createPortalReadState(http.generation)
  return { fetch, reads, read: portalApprovals(http, reads, () => 0) }
}
it('caches each approval page and off-page direct request, including concurrent reads', async () => {
  const { read, fetch } = setup()
  const [first, concurrent] = await Promise.all([read({}, 0), read({}, 0)])
  expect(first.items).toHaveLength(10)
  expect(concurrent).toBe(first)
  const second = await read({ page: 2 }, 0)
  expect(second.items).toEqual([proposal])
  const direct = await read({ subject: proposal.id }, 0)
  expect(direct.items).toEqual([proposal])
  await read({}, 0); await read({ page: 2 }, 0); await read({ subject: proposal.id }, 0)
  expect(fetch).toHaveBeenCalledTimes(3)
})
it('refreshes invalidated approvals and explicit refresh while retaining cached page isolation', async () => {
  const { read, reads, fetch } = setup()
  await read({}, 0)
  await read({ page: 2 }, 0)
  await read({}, 0, { force: true })
  await read({ page: 2 }, 0)
  expect(fetch).toHaveBeenCalledTimes(3)
  reads.invalidate(0)
  await read({ page: 2 }, 0)
  expect(fetch).toHaveBeenCalledTimes(4)
})
it('rejects another Admin’s proposal even when the envelope is otherwise valid', async () => {
  const identity = sessionInfo()
  identity.user = { ...identity.user, role: 'admin' }
  const { read } = setup(identity)
  await expect(read({ subject: proposal.id }, 0)).rejects.toMatchObject({ code: 'API_RESPONSE' })
})
