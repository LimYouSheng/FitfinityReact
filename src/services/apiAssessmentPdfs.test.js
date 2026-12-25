import { expect, it, vi } from 'vitest'
import { ASSESSMENT_FORMS } from '../app/assessmentForms.js'
import { createConfiguredPortalServices } from './defaultPortalServices.js'
import { createApiPortalAdapter } from './apiPortalAdapter.js'
import { assessmentPdfCommands } from './apiAssessmentPdfs.js'
import { ApiError, createApiClient } from './apiClient.js'
import { authPolicy, failure, jsonResponse, sessionInfo } from '../test/api.js'
import { directoryData, directoryId, emptyDirectory, portalContextData } from '../test/directory.js'

const files = ASSESSMENT_FORMS.map(form => ({ filename: form.source, content: btoa('%PDF-test') }))
const personId = directoryId(1)
const input = { personId, files: [files[0]], expected: 'a'.repeat(64) }
const saved = { importId: directoryId(2), saved: ['health_history'], retained: [files[0].filename] }

it('exports exactly all original form filenames and rejects foreign filename responses', async () => {
  const fetch = vi.fn(async (_url, options) => jsonResponse(options.method === 'POST'
    ? { exportId: directoryId(2), files } : sessionInfo()))
  const adapter = createApiPortalAdapter({ fetchImpl: fetch })
  const requestId = directoryId(77)
  expect(await adapter.exportAssessmentPdfs({ personId, version: 1, requestId })).toEqual(files)
  expect(fetch.mock.calls.find(([, options]) => options.method === 'POST')[1].headers['Idempotency-Key']).toBe(requestId)
  fetch.mockImplementation(async (_url, options) => jsonResponse(options.method === 'POST'
    ? { exportId: directoryId(2), files: [{ ...files[0], filename: 'foreign.pdf' }, ...files.slice(1)] } : sessionInfo()))
  await expect(adapter.exportAssessmentPdfs({ personId, version: 1 })).rejects.toMatchObject({ code: 'API_RESPONSE' })
})

it('checks a completed import without another write and retires a rejected retry of the original import', async () => {
  const fetch = vi.fn(async (url, options) => {
    if (options.method === 'POST') throw new Error('Response lost')
    return jsonResponse(url.includes('/assessment-pdf-imports/') ? saved : sessionInfo())
  })
  const adapter = createApiPortalAdapter({ fetchImpl: fetch })
  await expect(adapter.importAssessmentPdfs(input)).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
  await expect(adapter.importAssessmentPdfs({ ...input, expected: 'b'.repeat(64) })).rejects.toMatchObject({ code: 'SAVE_UNCERTAIN' })
  expect(await adapter.importAssessmentPdfs(input)).toEqual(saved)
  expect(fetch.mock.calls.filter(([, options]) => options.method === 'POST')).toHaveLength(1)

  fetch.mockClear()
  await expect(adapter.importAssessmentPdfs(input)).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
  const before = fetch.mock.calls.length
  await expect(adapter.recoverAssessmentPdfImport(null, { expectedGeneration: 1 })).rejects.toMatchObject({ code: 'SESSION_CHANGED' })
  expect(fetch).toHaveBeenCalledTimes(before)
  await expect(adapter.recoverAssessmentPdfImport()).resolves.toEqual({ recovered: { input, result: saved }, pending: null })
  const recovery = fetch.mock.calls.slice(before).map(([url]) => new URL(url).pathname)
  expect(recovery).toEqual(['/me', expect.stringMatching(/^\/api\/assessment-pdf-imports\//)])
  await expect(adapter.recoverAssessmentPdfImport()).resolves.toEqual({ recovered: null, pending: null })
  expect(fetch).toHaveBeenCalledTimes(before + 2)
  expect(fetch.mock.calls.filter(([, options]) => options.method === 'POST')).toHaveLength(1)

  fetch.mockClear()
  await expect(adapter.importAssessmentPdfs(input)).rejects.toMatchObject({ code: 'NETWORK_ERROR', assessmentImportPending: true })
  fetch.mockResolvedValueOnce(jsonResponse(sessionInfo())).mockResolvedValueOnce(failure('AUTH_BUSY', 409))
  await expect(adapter.importAssessmentPdfs(input)).rejects.toMatchObject({ code: 'AUTH_BUSY', assessmentImportPending: true })
  fetch.mockResolvedValueOnce(jsonResponse(sessionInfo())).mockResolvedValueOnce(failure('not_found', 404))
    .mockResolvedValueOnce(failure('state_conflict', 409))
  await expect(adapter.importAssessmentPdfs(input)).rejects.toMatchObject({ code: 'state_conflict', assessmentImportPending: false })
  const writes = fetch.mock.calls.filter(([, options]) => options.method === 'POST')
  expect(writes).toHaveLength(2)
  expect(writes[1][1].headers['Idempotency-Key']).toBe(writes[0][1].headers['Idempotency-Key'])
  await expect(adapter.recoverAssessmentPdfImport()).resolves.toEqual({ recovered: null, pending: null })
})

it.each(['trainer', 'admin'])('refuses clinical PDF exchange for %s before any domain request', async role => {
  const fetch = vi.fn(async () => jsonResponse({ ...sessionInfo(), user: { ...sessionInfo().user, role } }))
  const adapter = createApiPortalAdapter({ fetchImpl: fetch })
  await expect(adapter.exportAssessmentPdfs({ personId, version: 1 })).rejects.toMatchObject({ code: 'forbidden' })
  await expect(adapter.importAssessmentPdfs(input)).rejects.toMatchObject({ code: 'forbidden' })
  expect(fetch.mock.calls.every(([url]) => url.endsWith('/me'))).toBe(true)
})

it.each([['trainer', true], ['admin', true], ['trainer', false], ['admin', false]])(
  'retires only a confirmed %s form grant loss after an interrupted import (cached reads: %s)', async (role, readCaching) => {
    const identity = { ...sessionInfo(), readCaching, user: { ...sessionInfo().user, role, trainerId: role === 'trainer' ? directoryId(42) : null } }
    let grant = true
    const fetch = vi.fn(async raw => {
      const path = new URL(raw).pathname
      if (path === '/auth/policy') return jsonResponse(authPolicy)
      if (path === '/me') return jsonResponse(identity)
      if (path === '/api/portal/context' || path === '/api/directory') {
        const directory = { ...emptyDirectory(), clientAssessmentWorkflows: true, ...(grant !== undefined && { canExchangeHealthForms: grant }) }
        return jsonResponse(readCaching ? portalContextData(identity, directory) : directory)
      }
      if (path === '/api/portal/summary') return jsonResponse({ identity, unread: 0, renewalCount: 0, approvalCount: 0, renewals: [] })
      if (path === '/api/portal/directory') return jsonResponse({
        identity, resource: 'clients', subject: directoryId(7), page: 1, pageCount: 1, total: 1, query: '', status: 'all', kind: '', gender: '', trainer: null,
        trainerChoices: [], typeChoices: [], revision: 'a'.repeat(64), unchanged: false,
        scope: { authority: 'b'.repeat(64), temporaryCover: true, coachingNotes: true, personalWrite: false, personalNameWrite: false, rates: false, ownAvailability: false },
        value: { ...directoryData(), trainers: [], packages: [], canExchangeHealthForms: false },
      })
      if (path.endsWith('/assessment-pdfs/import')) throw new Error('Lost response')
      if (path.startsWith('/api/assessment-pdf-imports/')) return failure('not_found', 404)
      throw new Error(`Unexpected request ${path}`)
    })
    const adapter = createApiPortalAdapter({ fetchImpl: fetch })
    const refresh = () => adapter.load({ resources: ['directory'], fresh: true, recheckGrants: true, passive: true })
    const held = () => adapter.peekRecovery({ resource: 'update' })
    expect((await refresh()).user.healthFormExchange).toBe(true)
    await expect(adapter.importAssessmentPdfs(input)).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
    expect(held()).toBe(true)

    // No grant in a partial response disables actions without proving revocation.
    grant = undefined
    expect((await refresh()).user.healthFormExchange).not.toBe(true)
    await expect(adapter.recoverAssessmentPdfImport()).rejects.toMatchObject({ code: 'forbidden' })
    expect(held()).toBe(true)
    grant = true
    await refresh()
    if (role === 'trainer' && readCaching) {
      const other = await adapter.readDirectoryPage({ resource: 'clients', subject: directoryId(7) })
      expect(other.scope.temporaryCover).toBe(true)
    }
    await expect(adapter.recoverAssessmentPdfImport()).resolves.toEqual({ recovered: null, pending: input })
    expect(held()).toBe(true)

    grant = false
    expect((await refresh()).user.healthFormExchange).not.toBe(true)
    expect(held()).toBe(false)
    const requests = fetch.mock.calls.length
    await expect(adapter.recoverAssessmentPdfImport()).resolves.toEqual({ recovered: null, pending: null })
    expect(fetch).toHaveBeenCalledTimes(requests)
    expect(fetch.mock.calls.filter(([, options]) => options.method === 'POST')).toHaveLength(1)
  },
)

it.each(['recover', 'retry'])('releases only the denied PDF import on %s and keeps transient failures checkable', async mode => {
  const http = {
    ...createApiClient({ origin: 'https://example.test' }),
    post: vi.fn().mockRejectedValue(new ApiError('NETWORK_ERROR', 'Lost response')),
    get: vi.fn().mockRejectedValueOnce(new ApiError('NETWORK_ERROR', 'Offline'))
      .mockRejectedValueOnce(new ApiError('forbidden', 'No longer available', 403)),
  }
  const service = assessmentPdfCommands(http, async () => ({ user: { role: 'trainer' }, sessionGeneration: 0 }), null, () => true)
  const releaseOther = http.holdUpdate()
  await expect(service.import(input, 0)).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
  const check = () => mode === 'recover' ? service.recover(0) : service.import(input, 0)
  await expect(check()).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
  await expect(check()).rejects.toMatchObject({ code: 'forbidden', status: 403, ...(mode === 'retry' && { assessmentImportPending: false }) })
  expect(http.hasUnconfirmedSave()).toBe(true)
  releaseOther()
  expect(http.hasUnconfirmedSave()).toBe(false)
  await expect(service.recover(0)).resolves.toEqual({ recovered: null, pending: null })
  expect(http.get).toHaveBeenCalledTimes(2)
  expect(http.get.mock.calls[0][0]).toBe(http.get.mock.calls[1][0])
  expect(http.post).toHaveBeenCalledOnce()
})

it('prevents a late missing receipt from replaying a retired import during an explicit retry', async () => {
  const receipt = Promise.withResolvers()
  const http = {
    ...createApiClient({ origin: 'https://example.test' }),
    post: vi.fn().mockRejectedValue(new ApiError('NETWORK_ERROR', 'Lost response')),
    get: vi.fn().mockReturnValueOnce(receipt.promise),
  }
  const service = assessmentPdfCommands(http, async () => ({ user: { role: 'admin' }, sessionGeneration: 0 }), null, () => true)
  await expect(service.import(input, 0)).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
  const retry = service.import(input, 0)
  await vi.waitFor(() => expect(http.get).toHaveBeenCalledOnce())
  service.retireImport(1)
  expect(http.hasUnconfirmedSave()).toBe(true)
  service.retireImport(0)
  expect(http.hasUnconfirmedSave()).toBe(false)
  receipt.reject(new ApiError('not_found', 'Unavailable', 404))
  await expect(retry).rejects.toMatchObject({ code: 'forbidden' })
  expect(http.post).toHaveBeenCalledOnce()
})


it('caches each original-PDF history page and refreshes it after a confirmed import', async () => {
  let imported = false
  const fetch = vi.fn(async (raw, options) => {
    const url = new URL(raw)
    if (url.pathname === '/me') return jsonResponse({ ...sessionInfo(), readCaching: true })
    if (url.pathname.endsWith('/assessment-pdfs/export')) return jsonResponse({ exportId: directoryId(2), files })
    if (options.method === 'POST') { imported = true; return jsonResponse(saved) }
    const offset = Number(url.searchParams.get('offset'))
    return jsonResponse({ offset, hasMore: false, items: imported ? [{ id: directoryId(50), filename: files[0].filename, createdAt: '2026-12-01T00:00:00Z' }] : [] })
  })
  const adapter = createConfiguredPortalServices({ mode: 'api', fetchImpl: fetch }).forSession(0)
  for (const method of ['exportAssessmentPdfs', 'reviewAssessmentPdfs', 'importAssessmentPdfs',
    'recoverAssessmentPdfImport', 'readOriginalAssessmentPdfs', 'readOriginalAssessmentPdf']) {
    expect(adapter[method], method).toBeTypeOf('function')
  }
  for (let visit = 0; visit < 20; visit++) {
    await expect(adapter.recoverAssessmentPdfImport()).resolves.toEqual({ recovered: null, pending: null })
  }
  expect(fetch).not.toHaveBeenCalled()
  const [first, same] = await Promise.all([adapter.readOriginalAssessmentPdfs({ personId }), adapter.readOriginalAssessmentPdfs({ personId })])
  expect(first).toBe(same)
  expect(first.items).toEqual([])
  await adapter.readOriginalAssessmentPdfs({ personId, offset: 25 })
  const cold = fetch.mock.calls.length
  await adapter.exportAssessmentPdfs({ personId, version: 1 })
  expect(fetch.mock.calls.slice(cold).map(([url]) => new URL(url).pathname)).toEqual(['/me', `/api/people/${personId}/assessment-pdfs/export`])
  const before = fetch.mock.calls.length
  await adapter.exportAssessmentPdfs({ personId, version: 1 })
  expect(fetch.mock.calls.slice(before).map(([url]) => new URL(url).pathname)).toEqual([`/api/people/${personId}/assessment-pdfs/export`])
  const calls = fetch.mock.calls.length
  await adapter.readOriginalAssessmentPdfs({ personId })
  await adapter.readOriginalAssessmentPdfs({ personId, offset: 25 })
  expect(fetch).toHaveBeenCalledTimes(calls)
  await adapter.importAssessmentPdfs(input)
  expect((await adapter.readOriginalAssessmentPdfs({ personId })).items[0].id).toBe(directoryId(50))
})

it('scopes interrupted PDF imports, file selections and late receipts to each partner', async () => {
  const partner = { ...input, personId: directoryId(17), files: [{ ...files[0], content: btoa('%PDF-other') }] }
  const writes = [], reads = []
  let ready = false
  const adapter = createApiPortalAdapter({ fetchImpl: async (url, options) => {
    if (url.endsWith('/me')) return jsonResponse(sessionInfo())
    if (options.method === 'POST') {
      writes.push({ url, key: options.headers['Idempotency-Key'], body: options.body })
      throw new Error('Lost')
    }
    reads.push(url.split('/').at(-1))
    return ready ? jsonResponse(saved) : failure('not_found', 404)
  } })
  for (const entry of [input, partner]) await expect(adapter.importAssessmentPdfs(entry)).rejects.toMatchObject({ assessmentImportPending: true })
  expect(writes[0].key).not.toBe(writes[1].key)
  expect((await adapter.recoverAssessmentPdfImport({ personId: partner.personId })).pending).toEqual(partner)
  expect((await adapter.recoverAssessmentPdfImport({ personId })).pending).toEqual(input)
  expect((await adapter.recoverAssessmentPdfImport({ personId: directoryId(88) })).pending).toBeNull()
  expect(reads).toEqual([writes[1].key, writes[0].key])
  ready = true
  await expect(adapter.importAssessmentPdfs({ ...partner, retryOnly: true })).resolves.toEqual(saved)
  await expect(adapter.importAssessmentPdfs({ ...partner, retryOnly: true })).rejects.toMatchObject({ code: 'SAVE_SETTLED' })
  expect((await adapter.recoverAssessmentPdfImport({ personId })).recovered).toEqual({ input, result: saved })
  expect(reads).toEqual([writes[1].key, writes[0].key, writes[1].key, writes[0].key])
  expect(writes).toHaveLength(2)
})

it.each(['filename', 'bytes', 'review'])('never adopts different %s as a pending import for the same person', async difference => {
  const http = {
    post: vi.fn().mockRejectedValueOnce(new ApiError('NETWORK_ERROR', 'Response lost')).mockResolvedValue(saved),
    get: vi.fn().mockRejectedValueOnce(new ApiError('service_unavailable', 'Receipt unavailable', 503))
      .mockRejectedValue(new ApiError('not_found', 'No receipt', 404)),
  }
  const session = async () => ({ user: { role: 'owner' }, sessionGeneration: 1 })
  const commands = assessmentPdfCommands(http, session, session)
  await expect(commands.import(input, 1)).rejects.toMatchObject({ assessmentImportPending: true })
  const changed = structuredClone(input)
  if (difference === 'filename') changed.files[0].filename = files[1].filename
  if (difference === 'bytes') changed.files[0].content = btoa('%PDF-different')
  if (difference === 'review') changed.expected = 'b'.repeat(64)
  await expect(commands.recover(1, personId)).rejects.toMatchObject({ status: 503 })
  await expect(commands.import(changed, 1)).rejects.toMatchObject({ code: 'SAVE_UNCERTAIN', commandPending: false, assessmentImportPending: false })
  expect(http.post).toHaveBeenCalledOnce()
  expect((await commands.recover(1, personId)).pending).toEqual(input)
  await expect(commands.import({ ...input, retryOnly: true }, 1)).resolves.toEqual(saved)
  expect(http.post.mock.calls[1]).toEqual(http.post.mock.calls[0])
})

it('marks only the identical same-person files as pending while the original import is in flight', async () => {
  const result = Promise.withResolvers()
  const http = { post: vi.fn().mockReturnValue(result.promise) }
  const session = async () => ({ user: { role: 'owner' }, sessionGeneration: 1 })
  const commands = assessmentPdfCommands(http, session, session)
  const original = commands.import(input, 1)
  await vi.waitFor(() => expect(http.post).toHaveBeenCalledOnce())
  await expect(commands.import(input, 1)).rejects.toMatchObject({ code: 'SAVE_PENDING', commandPending: true, assessmentImportPending: true })
  await expect(commands.import({ ...input, files: [files[1]] }, 1)).rejects.toMatchObject({
    code: 'SAVE_UNCERTAIN', commandPending: false, assessmentImportPending: false,
  })
  result.resolve(saved)
  await expect(original).resolves.toEqual(saved)
  expect(http.post).toHaveBeenCalledOnce()
})
