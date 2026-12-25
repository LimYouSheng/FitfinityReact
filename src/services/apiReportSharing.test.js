import { expect, it, vi } from 'vitest'
import { ApiError } from './apiClient.js'
import { reportSharingCommands } from './apiReportSharing.js'

const selection = { kind: 'session', targetId: 'session', purchaseId: 'purchase', includeSummary: true, videoIds: [] }
const reviewed = { kind: 'session', expected: 'a'.repeat(64), inputs: { client: { name: 'Synthetic client' }, session: { id: 'session', packageId: 'purchase' }, summary: 'Reviewed content', videos: [] } }
function setup() {
  const http = { post: vi.fn().mockResolvedValue(reviewed), get: vi.fn().mockResolvedValue([]) }
  const commands = reportSharingCommands(http, async () => ({ user: { id: 'admin', role: 'admin' }, sessionGeneration: 1 }))
  return { http, commands }
}
it('recovers an approved exact report from its original private proposal after navigation', async () => {
  const { http, commands } = setup()
  http.get.mockResolvedValueOnce([{ id: 'proposal', actorId: 'admin', operation: 'report.session', status: 'approved', body: { body: { ...selection, expected: reviewed.expected } } }]).mockResolvedValueOnce(reviewed)
  expect(await commands.prepare(selection, 1)).toEqual(reviewed)
  expect(http.post).toHaveBeenCalledTimes(1)
  expect(http.get).toHaveBeenLastCalledWith('/api/report-sharing/requests/proposal', { expectedGeneration: 1 })
})
it('checks a lost submission by receipt without automatically creating another proposal', async () => {
  const { http, commands } = setup()
  http.post.mockResolvedValueOnce(reviewed).mockRejectedValueOnce(new ApiError('NETWORK_ERROR', 'Interrupted'))
  await expect(commands.prepare(selection, 1)).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
  http.get.mockRejectedValueOnce(new ApiError('APPROVAL_PENDING', 'Waiting', 409))
  await expect(commands.prepare(selection, 1)).rejects.toMatchObject({ code: 'APPROVAL_PENDING' })
  expect(http.post).toHaveBeenCalledTimes(2)
})
it('does not return another report through an unresolved command or changed selection', async () => {
  const { http, commands } = setup()
  http.post.mockResolvedValueOnce(reviewed).mockRejectedValueOnce(new ApiError('NETWORK_ERROR', 'Interrupted'))
  await expect(commands.prepare(selection, 1)).rejects.toThrow('Interrupted')
  await expect(commands.retry({ ...selection, targetId: 'foreign' }, 1)).rejects.toMatchObject({ code: 'INVALID_REQUEST' })
  await expect(commands.retry({ ...selection, videoIds: ['another'] }, 1)).rejects.toMatchObject({ code: 'INVALID_REQUEST' })
  expect(http.post).toHaveBeenCalledTimes(2)
  // A separate review may run but cannot accept the original authorization.
  await expect(commands.prepare({ ...selection, targetId: 'foreign' }, 1)).rejects.toMatchObject({ code: 'API_RESPONSE' })
  expect(http.post).toHaveBeenCalledTimes(3)
  expect(http.post.mock.calls[2][0]).toBe('/api/report-sharing/review')
})
it('rejects a response for another purchase before preparing or authorizing a report', async () => {
  const { http, commands } = setup()
  http.post.mockResolvedValue({ ...reviewed, inputs: { ...reviewed.inputs, session: { ...reviewed.inputs.session, packageId: 'foreign' } } })
  await expect(commands.prepare(selection, 1)).rejects.toMatchObject({ code: 'API_RESPONSE' })
  expect(http.post).toHaveBeenCalledTimes(1)
  expect(http.get).not.toHaveBeenCalled()
})

it('checks the Admin PDF on the review route without a proposal, and authorizes direct Trainer sharing', async () => {
  const { http, commands } = setup()
  const request = { ...selection, background: true }
  await expect(commands.prepare(request, 1)).resolves.toEqual(reviewed)
  expect(http.post.mock.calls.map(call => call[0])).toEqual(['/api/report-sharing/review'])
  expect(http.get).not.toHaveBeenCalled()
  await expect(commands.prepare({ ...request, kind: 'progress' }, 1)).rejects.toMatchObject({ code: 'forbidden' })
  expect(http.post).toHaveBeenCalledTimes(1)
  http.post.mockClear()
  const direct = reportSharingCommands(http, async () => ({ user: { role: 'trainer' }, sessionGeneration: 1 }))
  await expect(direct.prepare(request, 1)).resolves.toEqual(reviewed)
  expect(http.post.mock.calls.map(call => call[0])).toEqual(['/api/report-sharing/review', '/api/report-sharing'])
  expect(http.post.mock.calls[0][1]).toEqual(selection)
  expect(http.post.mock.calls[1][1]).toMatchObject({ ...selection, expected: reviewed.expected })
})

it('checks Admin recording access on the review route only and rejects mismatched recording versions', async () => {
  const { http, commands } = setup()
  const files = { ...selection, videoIds: ['squat'], recordingVersion: 4 }
  const review = { ...reviewed, directRecordingShare: false, inputs: { ...reviewed.inputs, recordingVersion: 4, videos: [{ id: 'squat' }] } }
  http.post.mockResolvedValue(review)
  await expect(commands.prepare({ ...files, background: true }, 1)).resolves.toEqual(review)
  expect(http.post.mock.calls.map(call => call[0])).toEqual(['/api/report-sharing/review'])
  expect(http.get).not.toHaveBeenCalled()
  await expect(commands.prepare({ ...files, recordingVersion: 5 }, 1)).rejects.toMatchObject({ code: 'API_RESPONSE' })
  http.post.mockResolvedValue({ ...review, directRecordingShare: undefined })
  await expect(commands.prepare({ ...files, background: true }, 1)).rejects.toMatchObject({ code: 'API_RESPONSE' })
  expect(http.post.mock.calls.every(([path]) => path === '/api/report-sharing/review')).toBe(true)
})

it('keeps a lost Admin session check separate from another package and another booking', async () => {
  const { http, commands } = setup()
  const progress = { kind: 'progress', targetId: 'client', purchaseId: 'next', includeSummary: true, videoIds: [] }
  const report = { kind: 'progress', expected: 'b'.repeat(64), inputs: { client: { name: 'Alex', id: 'client', reportPackageId: 'next', strengthProgress: [] } } }
  const second = { ...selection, targetId: 'next-session' }
  const next = { ...reviewed, inputs: { ...reviewed.inputs, session: { ...reviewed.inputs.session, id: second.targetId } } }
  http.post.mockResolvedValueOnce(reviewed).mockRejectedValueOnce(new ApiError('NETWORK_ERROR', 'Interrupted'))
    .mockResolvedValueOnce(report).mockResolvedValueOnce(report).mockResolvedValueOnce(next).mockResolvedValueOnce(next)
  await expect(commands.prepare(selection, 1)).rejects.toThrow('Interrupted')
  await expect(commands.prepare(progress, 1)).resolves.toEqual(report)
  await expect(commands.prepare(second, 1)).resolves.toEqual(next)
  http.get.mockResolvedValueOnce(reviewed)
  await expect(commands.prepare(selection, 1)).resolves.toEqual(reviewed)
  expect(http.get).toHaveBeenLastCalledWith('/api/report-sharing/' + http.post.mock.calls[1][2].idempotencyKey, expect.objectContaining({ expectedGeneration: 1 }))
  expect(http.post).toHaveBeenCalledTimes(6)
})

it('drops interrupted checks on sign-out and revalidates a rejected permission before the same report can be prepared', async () => {
  const { http } = setup()
  const cleanups = new Set()
  const actor = vi.fn(async generation => ({ user: { role: 'owner' }, sessionGeneration: generation }))
  const checks = reportSharingCommands({ ...http, onSessionClear: fn => cleanups.add(fn) }, actor)
  http.post.mockResolvedValueOnce(reviewed).mockRejectedValueOnce(new ApiError('NETWORK_ERROR', 'Interrupted'))
  await expect(checks.prepare(selection, 0)).rejects.toThrow('Interrupted')
  cleanups.forEach(clear => clear())
  await expect(checks.retry(selection, 0)).rejects.toMatchObject({ code: 'INVALID_REQUEST' })
  http.post.mockRejectedValueOnce(new ApiError('forbidden', 'No longer available', 403))
  await expect(checks.prepare(selection, 1)).rejects.toMatchObject({ code: 'forbidden' })
  expect(http.post).toHaveBeenCalledTimes(3)
})

it.each([['forbidden', 403], ['state_conflict', 409]])('retires an interrupted permission check when the report receipt confirms %s', async (code, status) => {
  const { http, commands } = setup()
  http.post.mockResolvedValueOnce(reviewed).mockRejectedValueOnce(new ApiError('NETWORK_ERROR', 'Interrupted'))
  await expect(commands.prepare(selection, 1)).rejects.toThrow('Interrupted')
  http.get.mockRejectedValueOnce(new ApiError(code, 'Review is no longer valid', status))
  await expect(commands.prepare(selection, 1)).rejects.toMatchObject({ code, status })
  await expect(commands.retry(selection, 1)).rejects.toMatchObject({ code: 'INVALID_REQUEST' })
  expect(http.post).toHaveBeenCalledTimes(2)
  await expect(commands.prepare(selection, 1)).resolves.toEqual(reviewed)
  expect(http.post.mock.calls.slice(2).map(([path]) => path)).toEqual(['/api/report-sharing/review', '/api/report-sharing'])
  expect(http.post.mock.calls[3][2].idempotencyKey).not.toBe(http.post.mock.calls[1][2].idempotencyKey)
})

it('bounds idle permission checks and reviews an evicted selection anew', async () => {
  const { http, commands } = setup()
  const reports = Array.from({ length: 9 }, (_, i) => ({ ...selection, targetId: 'session-' + i }))
  for (const report of reports) {
    const inputs = { ...reviewed.inputs, session: { ...reviewed.inputs.session, id: report.targetId } }
    http.post.mockResolvedValueOnce({ ...reviewed, inputs }).mockRejectedValueOnce(new ApiError('NETWORK_ERROR', 'Interrupted'))
    await expect(commands.prepare(report, 1)).rejects.toThrow('Interrupted')
  }
  await expect(commands.retry(reports[0], 1)).rejects.toMatchObject({ code: 'INVALID_REQUEST' })
  expect(http.post).toHaveBeenCalledTimes(18)
  const first = { ...reviewed, inputs: { ...reviewed.inputs, session: { ...reviewed.inputs.session, id: reports[0].targetId } } }
  http.post.mockResolvedValue(first)
  await expect(commands.prepare(reports[0], 1)).resolves.toEqual(first)
  expect(http.post.mock.calls.slice(-2).map(([path]) => path)).toEqual(['/api/report-sharing/review', '/api/report-sharing'])
  expect(http.post.mock.calls[19][2].idempotencyKey).not.toBe(http.post.mock.calls[1][2].idempotencyKey)
  http.get.mockRejectedValueOnce(new ApiError('not_found', 'Missing', 404))
  await expect(commands.prepare(reports[1], 1)).rejects.toMatchObject({ code: 'SAVE_UNCERTAIN' })
  expect(http.post).toHaveBeenCalledTimes(20)
})
