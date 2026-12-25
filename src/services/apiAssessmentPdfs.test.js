import { expect, it, vi } from 'vitest'
import { ASSESSMENT_FORMS } from '../app/assessmentForms.js'
import { createConfiguredPortalServices } from './defaultPortalServices.js'
import { createApiPortalAdapter } from './apiPortalAdapter.js'
import { jsonResponse, sessionInfo } from '../test/api.js'
import { directoryId } from '../test/directory.js'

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

it('checks an uncertain import receipt without posting the originals twice', async () => {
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
})

it.each(['trainer', 'admin'])('refuses clinical PDF exchange for %s before any domain request', async role => {
  const fetch = vi.fn(async () => jsonResponse({ ...sessionInfo(), user: { ...sessionInfo().user, role } }))
  const adapter = createApiPortalAdapter({ fetchImpl: fetch })
  await expect(adapter.exportAssessmentPdfs({ personId, version: 1 })).rejects.toMatchObject({ code: 'forbidden' })
  await expect(adapter.importAssessmentPdfs(input)).rejects.toMatchObject({ code: 'forbidden' })
  expect(fetch.mock.calls.every(([url]) => url.endsWith('/me'))).toBe(true)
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
