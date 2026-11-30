import { expect, it, vi } from 'vitest'
import { ASSESSMENT_FORMS } from '../app/assessmentForms.js'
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
  expect(await adapter.exportAssessmentPdfs({ personId, version: 1 })).toEqual(files)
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
})

it.each(['trainer', 'admin'])('refuses clinical PDF exchange for %s before any domain request', async role => {
  const fetch = vi.fn(async () => jsonResponse({ ...sessionInfo(), user: { ...sessionInfo().user, role } }))
  const adapter = createApiPortalAdapter({ fetchImpl: fetch })
  await expect(adapter.exportAssessmentPdfs({ personId, version: 1 })).rejects.toMatchObject({ code: 'forbidden' })
  await expect(adapter.importAssessmentPdfs(input)).rejects.toMatchObject({ code: 'forbidden' })
  expect(fetch.mock.calls.every(([url]) => url.endsWith('/me'))).toBe(true)
})
