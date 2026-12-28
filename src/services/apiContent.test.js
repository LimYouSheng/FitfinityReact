import { expect, it, vi } from 'vitest'
import { createApiPortalAdapter } from './apiPortalAdapter.js'
import { createPortalServices } from './portalService.js'
import { contentRecord } from './apiContent.js'
import { contentDraft, contentState } from '../test/contentApi.js'
import { failure, jsonResponse, sessionInfo } from '../test/api.js'

it('normalizes staff content and sends its reviewed version without caller identity', async () => {
  const fetch = vi.fn(async url => jsonResponse(url.endsWith('/me') ? sessionInfo() : contentState({ version: 2 })))
  const services = createPortalServices(createApiPortalAdapter({ fetchImpl: fetch }))
  const saved = await services.contentService.save({ id: contentState().id, expectedVersion: 1, draft: { ...contentDraft, body: ' Staff content. ' } })
  expect(saved).toMatchObject({ version: 2, createdAt: contentState().created_at, body: contentDraft.body })
  const [, options] = fetch.mock.calls.find(([, options]) => options.method === 'POST')
  expect(JSON.parse(options.body)).toEqual({ id: saved.id, expectedVersion: 1, draft: contentDraft })
})

it('reconciles an interrupted committed save on read without another POST', async () => {
  let writes = 0
  const fetch = vi.fn(async (url, options) => {
    if (url.endsWith('/me')) return jsonResponse(sessionInfo())
    if (options.method === 'POST') { writes++; throw new Error('offline') }
    return jsonResponse(url.includes('/content-saves/') ? contentState() : [contentState()])
  })
  const services = createPortalServices(createApiPortalAdapter({ fetchImpl: fetch }))
  await expect(services.contentService.save({ draft: contentDraft })).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
  const result = await services.readContent()
  expect(result.entries).toHaveLength(1)
  expect(result.pending).toBeNull()
  expect(await services.contentService.save({ draft: contentDraft, retryOnly: true })).toEqual(contentRecord(contentState()))
  await expect(services.contentService.save({ draft: contentDraft, retryOnly: true })).rejects.toMatchObject({ code: 'SAVE_SETTLED' })
  expect(writes).toBe(1)
})

it('retains the original missing receipt and explicitly retries its identical key/body', async () => {
  let writes = 0
  const fetch = vi.fn(async (url, options) => {
    if (url.endsWith('/me')) return jsonResponse(sessionInfo())
    if (options.method === 'POST') { if (++writes === 1) throw new Error('offline'); return jsonResponse(contentState()) }
    return url.includes('/content-saves/') ? failure('not_found', 404) : jsonResponse([])
  })
  const services = createPortalServices(createApiPortalAdapter({ fetchImpl: fetch }))
  await expect(services.contentService.save({ draft: contentDraft })).rejects.toThrow()
  const { pending } = await services.readContent()
  expect(writes).toBe(1)
  await expect(services.contentService.save({ draft: { ...contentDraft, title: 'Replacement' } })).rejects.toMatchObject({ code: 'SAVE_UNCERTAIN' })
  await services.contentService.save(pending)
  const posts = fetch.mock.calls.filter(([, options]) => options.method === 'POST').map(([, options]) => options)
  expect(posts).toHaveLength(2)
  expect(posts[1].body).toBe(posts[0].body)
  expect(posts[1].headers['Idempotency-Key']).toBe(posts[0].headers['Idempotency-Key'])
})

it.each([{ version: 0 }, { body: 123 }, { status: 'published' }, { extra: 'unknown' }, { updated_at: '1900-01-01' }])('rejects malformed content records: %j', patch => {
  expect(() => contentRecord(contentState(patch))).toThrow()
})

it('rejects duplicate collection identity/key and mismatched save receipts', async () => {
  const fetch = vi.fn(async (url, options) => jsonResponse(url.endsWith('/me') ? sessionInfo() : options.method === 'POST' ? contentState({ title: 'Wrong' }) : [contentState(), contentState()]))
  const services = createPortalServices(createApiPortalAdapter({ fetchImpl: fetch }))
  await expect(services.readContent()).rejects.toMatchObject({ code: 'API_RESPONSE' })
  await expect(services.contentService.save({ draft: contentDraft })).rejects.toMatchObject({ code: 'API_RESPONSE' })
})

it('rejects Trainer reads and writes before content access', async () => {
  const fetch = vi.fn(async () => jsonResponse({ ...sessionInfo(), user: { ...sessionInfo().user, role: 'trainer', trainerId: contentState().id } }))
  const services = createPortalServices(createApiPortalAdapter({ fetchImpl: fetch }))
  await expect(services.readContent()).rejects.toMatchObject({ status: 403 })
  await expect(services.contentService.save({ draft: contentDraft })).rejects.toMatchObject({ status: 403 })
  expect(fetch.mock.calls.every(([url]) => url.endsWith('/me'))).toBe(true)
})

it('keeps a pending creation through a receipt outage only after authenticating the same session', async () => {
  let sessionUnavailable = false, denied = false
  const fetch = vi.fn(async (url, options) => {
    if (url.endsWith('/me')) return sessionUnavailable ? failure('unavailable', 503) : jsonResponse(sessionInfo())
    if (options.method === 'POST') throw new Error('offline')
    if (url.includes('/content-saves/')) return denied ? failure('forbidden', 403) : failure('unavailable', 503)
    throw new Error('Unexpected content read')
  })
  const services = createPortalServices(createApiPortalAdapter({ fetchImpl: fetch })).forSession(0)
  const recover = () => services.readContent({ recoveryOnly: true, id: 'new' })
  await expect(services.contentService.save({ draft: contentDraft })).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
  sessionUnavailable = true
  await expect(recover()).rejects.toMatchObject({ status: 503 })
  sessionUnavailable = false
  expect((await recover()).pending).toMatchObject({ draft: contentDraft })
  await expect(services.contentService.save({ draft: contentDraft, retryOnly: true })).rejects.toMatchObject({ commandPending: true })
  denied = true
  const retired = await recover()
  expect(retired.pending).toBeNull()
  expect(retired).not.toHaveProperty('receipt')
  expect(fetch.mock.calls.filter(([, options]) => options.method === 'POST')).toHaveLength(1)
})

it('rejects a read from an old rendered login generation', async () => {
  const fetch = vi.fn(async () => jsonResponse(sessionInfo()))
  const services = createPortalServices(createApiPortalAdapter({ fetchImpl: fetch })).forSession(999)
  await expect(services.readContent()).rejects.toMatchObject({ code: 'SESSION_CHANGED' })
  expect(fetch).not.toHaveBeenCalled()
})

it('recovers a saved receipt without fetching the entire content collection', async () => {
  const fetch = vi.fn(async (url, options) => {
    if (url.endsWith('/me')) return jsonResponse(sessionInfo())
    if (options.method === 'POST') throw new Error('offline')
    if (url.includes('/content-saves/')) return jsonResponse(contentState())
    throw new Error(`Unexpected full collection read: ${url}`)
  })
  const services = createPortalServices(createApiPortalAdapter({ fetchImpl: fetch }))
  await expect(services.contentService.save({ draft: contentDraft })).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
  expect((await services.readContent({ recoveryOnly: true })).pending).toBeNull()
  expect(fetch.mock.calls.filter(([, options]) => options.method === 'POST')).toHaveLength(1)
  expect(fetch.mock.calls.some(([url, options]) => url.endsWith('/api/content') && options.method !== 'POST')).toBe(false)
})

it.each([[1, false], [3, false], [1, true], [3, true]])('revalidates cached v%s after a confirmed receipt (explicit retry: %s)', async (cachedVersion, explicit) => {
  let current = contentState({ version: cachedVersion, body: cachedVersion === 1 ? 'Original' : 'Newer confirmed body' })
  let directReads = 0
  const receipt = contentState({ version: 2 })
  const fetch = vi.fn(async (url, options) => {
    if (url.endsWith('/me')) return jsonResponse(sessionInfo())
    if (options.method === 'POST') throw new Error('Response interrupted')
    if (url.includes('/content-saves/')) return jsonResponse(receipt)
    if (url.includes('/api/portal/content?')) {
      directReads++
      return jsonResponse({ identity: sessionInfo(), subject: current.id, page: 1, pageCount: 1, total: 1, query: '', status: '', items: [current] })
    }
    throw new Error(`Unexpected request ${url}`)
  })
  const services = createPortalServices(createApiPortalAdapter({ fetchImpl: fetch }))
  await expect(services.contentService.save({ id: current.id, expectedVersion: 1, draft: contentDraft })).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
  expect((await services.readContentPage({ subject: current.id })).items[0].version).toBe(cachedVersion)
  current = cachedVersion === 1 ? receipt : current
  if (explicit) await services.contentService.save({ id: current.id, expectedVersion: 1, draft: contentDraft })
  else {
    const recovered = await services.readContent({ recoveryOnly: true, id: current.id })
    expect(recovered.pending).toBeNull()
    expect(recovered.receipt).toMatchObject({ input: { id: current.id, expectedVersion: 1, draft: contentDraft }, result: { id: current.id, version: 2 } })
  }
  expect((await services.readContentPage({ subject: current.id })).items[0].version).toBe(Math.max(2, cachedVersion))
  expect(directReads).toBe(2)
  expect(fetch.mock.calls.filter(([, options]) => options.method === 'POST')).toHaveLength(1)
})

it('reads legacy pasted tabs in titles without admitting them on a new save', async () => {
  const historical = contentState({ title: 'Studio\tHours' })
  const { body, ...summary } = historical
  const fetch = vi.fn(async url => {
    if (url.endsWith('/me')) return jsonResponse(sessionInfo())
    if (url.includes('/api/portal/content?')) return jsonResponse({
      identity: sessionInfo(), subject: null, page: 1, pageCount: 1, total: 1, query: '', status: '', items: [summary],
    })
    return jsonResponse([historical])
  })
  const services = createPortalServices(createApiPortalAdapter({ fetchImpl: fetch }))
  await services.readContent({ recoveryOnly: true })
  expect((await services.readContentPage({})).items[0].title).toBe(historical.title)
  expect((await services.readContent()).entries[0]).toMatchObject({ title: historical.title, body })
  await expect(services.contentService.save({ draft: { ...contentDraft, title: historical.title } })).rejects.toMatchObject({ code: 'INVALID_REQUEST' })
  expect(fetch.mock.calls.some(([, options]) => options.method === 'POST')).toBe(false)
})
