import { expect, it, vi } from 'vitest'
import { createApiClient } from './apiClient.js'
import { createPortalReadState } from './portalReadState.js'
import { inboxPageKey, portalInbox } from './apiPortalInbox.js'
import { jsonResponse, sessionInfo, failure } from '../test/api.js'
import { personalNotice } from '../test/messageApi.js'

const response = patch => ({ identity: sessionInfo(), subject: null, page: 1, pageCount: 1, total: 1, unread: 3, category: 'all', query: '', start: null, end: null, items: [personalNotice()], ...patch })
function setup(fetch) {
  const http = createApiClient({ baseUrl: 'https://api.example', fetchImpl: fetch })
  http.acceptSession(sessionInfo())
  const reads = createPortalReadState(http.generation)
  return { reads, read: portalInbox(http, reads, () => 0) }
}

it('reuses exact page queries while preserving global unread counts independently of visible rows', async () => {
  const fetch = vi.fn().mockResolvedValue(jsonResponse(response()))
  const { read } = setup(fetch)
  const first = await read({}, 0)
  expect(first.items).toHaveLength(1)
  expect(first.unread).toBe(3)
  expect(await read({ page: 1, category: 'all' }, 0)).toEqual(first)
  expect(fetch).toHaveBeenCalledTimes(1)
})

it('revalidates direct off-page items and retires a denied item', async () => {
  const subject = personalNotice().id
  const fetch = vi.fn().mockResolvedValueOnce(jsonResponse(response({ subject }))).mockResolvedValueOnce(failure('not_found', 404))
  const { read, reads } = setup(fetch)
  expect((await read({ subject }, 0)).items[0].id).toBe(subject)
  await expect(read({ subject }, 0)).rejects.toMatchObject({ resourceDenied: true })
  expect(reads.value(inboxPageKey({ subject }), 0)).toBeUndefined()
})

it.each([{ total: 2 }, { unread: -1 }, { query: 'different' }, { items: [personalNotice({ recipientUserId: 'foreign' })] }])('rejects incomplete or foreign pages %j', patch => {
  const { read } = setup(vi.fn().mockResolvedValue(jsonResponse(response(patch))))
  return expect(read({}, 0)).rejects.toMatchObject({ code: 'API_RESPONSE' })
})

it('uses current direct-message links and renewal versions independently of cached directory membership', async () => {
  const subject = personalNotice().id
  const context = { links: [{ type: 'session', id: subject, label: 'Session · Authorized client · 01/12/2026' }], renewalClientVersion: 4, canDismissRenewal: true }
  const { read } = setup(vi.fn().mockResolvedValue(jsonResponse(response({ subject, context, observedAt: '2026-12-04T00:00:00Z' }))))
  const value = await read({ subject }, 0)
  expect(value.items[0]).toMatchObject({ relatedLinks: context.links, renewalClientVersion: 4, canDismissRenewal: true })
  expect(value.observedAt).toBe(Date.parse('2026-12-04T00:00:00Z'))
})
