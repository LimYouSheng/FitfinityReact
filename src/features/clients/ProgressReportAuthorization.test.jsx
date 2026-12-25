import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { PortalData } from '../../hooks/usePortalData.js'
import { createConfiguredPortalServices } from '../../services/defaultPortalServices.js'
import { failure, jsonResponse, sessionInfo, staff } from '../../test/api.js'
import { directoryId } from '../../test/directory.js'
import { render } from '../../test/renderWithNotifications.jsx'
import StrengthProgress from './StrengthProgress.jsx'

afterEach(() => { cleanup(); vi.useRealTimers() })

const clientId = directoryId(20)
const first = directoryId(31), second = directoryId(32)
const client = packageId => ({
  id: clientId, reportPackageId: packageId, name: 'Alex',
  strengthProgress: [{ id: directoryId(93), name: 'Squat', points: [
    { id: directoryId(39), packageId, date: '2026-10-06', load: 16, reps: 11, sets: 3 },
  ] }],
})

it.each(['owner', 'trainer', 'admin'])('isolates a lost %s report check before sharing and keeps both packages available', async role => {
  const login = { ...sessionInfo(), user: { ...staff, role, trainerId: role === 'trainer' ? directoryId(65) : null } }
  const checks = []
  const fetchImpl = async (url, { method, body, headers }) => {
    const path = new URL(url).pathname
    if (path === '/me') return jsonResponse(login)
    if (path === '/api/admin-requests') return jsonResponse([])
    if (method === 'GET' && path.startsWith('/api/report-sharing/')) return failure('not_found', 404)
    if (method !== 'POST' || !['/api/report-sharing/review', '/api/report-sharing'].includes(path)) throw new Error('Unexpected path ' + path)
    const { purchaseId } = JSON.parse(body)
    if (path === '/api/report-sharing') {
      checks.push({ purchaseId, key: headers['Idempotency-Key'] })
      if (checks.length === 1) throw new Error('Interrupted permission check')
    }
    return jsonResponse({ kind: 'progress', expected: 'a'.repeat(64), inputs: { client: client(purchaseId), timeZone: 'Asia/Singapore' } })
  }
  const reportService = {
    progressFile: async ({ client }) => new File(['pdf'], client.reportPackageId + '.pdf', { type: 'application/pdf' }),
    canShare: () => true, share: vi.fn().mockResolvedValue(),
  }
  const services = { ...createConfiguredPortalServices({ mode: 'api', fetchImpl }).forSession(0), reportService }
  const history = vi.fn().mockResolvedValue()
  const node = id => <PortalData.Provider value={{ services }}>
    <StrengthProgress key={id} client={client(id)} completed={4} total={12} timeZone="Asia/Singapore" user={login.user} onRecordAction={history} />
  </PortalData.Provider>
  const view = render(node(first))
  const press = async () => {
    const button = screen.getByRole('button', { name: 'Share Progress Report PDF' })
    await waitFor(() => expect(button).toBeEnabled())
    vi.useFakeTimers()
    try {
      await act(async () => { fireEvent.click(button); await vi.advanceTimersByTimeAsync(2200) })
    } finally { vi.useRealTimers() }
  }
  await press()
  expect(reportService.share).not.toHaveBeenCalled()
  expect(history).not.toHaveBeenCalled()
  view.rerender(node(second))
  await press()
  expect(checks.map(row => row.purchaseId)).toEqual([first, second])
  expect(services.peekRecovery({ resource: 'update' })).toBe(false)
  expect(reportService.share).not.toHaveBeenCalled()
  await press()
  expect(reportService.share).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ name: second + '.pdf' }))
  expect(history).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ packageId: second, kind: 'pdf_share_opened' }))
  view.rerender(node(first))
  await press()
  // Reopening may verify the historical receipt. Only a deliberate tap
  // may repeat the original check, and it must never open device sharing.
  expect(checks).toHaveLength(2)
  await press()
  expect(checks.map(row => row.purchaseId)).toEqual([first, second, first])
  expect(checks[2].key).toBe(checks[0].key)
  expect(checks[1].key).not.toBe(checks[0].key)
  expect(reportService.share).toHaveBeenCalledOnce()
  await press()
  expect(reportService.share).toHaveBeenCalledTimes(2)
  expect(reportService.share).toHaveBeenLastCalledWith(expect.objectContaining({ name: first + '.pdf' }))
  expect(history).toHaveBeenCalledTimes(2)
  expect(history).toHaveBeenLastCalledWith(expect.objectContaining({ packageId: first, kind: 'pdf_share_opened' }))
})
