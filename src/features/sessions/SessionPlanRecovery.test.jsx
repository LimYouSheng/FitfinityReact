import { render } from '../../test/renderWithNotifications.jsx'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { portalRequest } from '../../services/portalContracts.js'
import { sessionDetail } from '../../services/apiSessionReads.js'
import { sessionDetailData } from '../../test/sessionReads.js'
import { staff } from '../../test/api.js'
import { PortalData } from '../../hooks/usePortalData.js'
import { ActionConfirmationProvider } from '../../components/ActionConfirmationProvider.jsx'
import { EditGuardProvider } from '../../components/EditGuardProvider.jsx'
import SessionsRoute from './SessionsRoute.jsx'

afterEach(cleanup)
const sessionId = sessionDetailData().session.id

async function reopen(pending, sessionService) {
  const data = sessionDetail(sessionDetailData(), sessionId, staff)
  const snapshot = {
    user: staff, sessionGeneration: 0, data: { clients: [], trainers: [] }, policy: { timeZone: 'Asia/Singapore' },
    capabilities: { apiBackedWorkflows: true, readCaching: true, sessionPlanWrites: true },
  }
  const services = {
    sessionService, readPortalView: async () => ({ data, scope: { authority: 'owner' } }),
    peekRecovery: input => input.resource === 'session' && input.sessionId === sessionId ? { plan: pending } : null,
  }
  const refresh = vi.fn()
  render(<PortalData.Provider value={{ snapshot, services, refresh }}>
    <ActionConfirmationProvider><EditGuardProvider><SessionsRoute detailId={sessionId} clients={[]} trainers={[]} /></EditGuardProvider></ActionConfirmationProvider>
  </PortalData.Provider>)
  fireEvent.click(await screen.findByRole('button', { name: 'Edit exercise plan' }))
  expect(screen.queryByRole('button', { name: /check original|save original/i })).toBeNull()
  return refresh
}

it('reopens the original copy in Previous Plan and submits only the declared input', async () => {
  const items = [{ id: 'source-item', name: 'Original squat' }]
  const pending = { sessionId, reviewed: {}, copySource: { items }, items }
  const copyPreviousPlan = vi.fn(async input => portalRequest({ service: 'sessionService', operation: 'copyPreviousPlan', input }, 'api'))
  const refresh = await reopen(pending, { copyPreviousPlan, previousPlanFor: async () => ({ source: pending.copySource, target: pending.reviewed, uncertain: true }) })
  fireEvent.click(screen.getByRole('button', { name: 'Previous Plan' }))
  expect(await screen.findByText('Original squat')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Previous Plan' }))
  expect(await screen.findByText('Original squat')).toBeVisible()
  expect(copyPreviousPlan).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Replace Plan' }))
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1))
  expect(copyPreviousPlan).toHaveBeenCalledExactlyOnceWith({ sessionId, reviewed: {}, copySource: pending.copySource, retryOnly: true })
})

it('reopens a pending clear in the plan editor and saves the original empty replacement', async () => {
  const pending = { sessionId, reviewed: { expected: 'original' }, items: [] }
  const saveExercisePlan = vi.fn()
  const refresh = await reopen(pending, { saveExercisePlan })
  expect(screen.getByText('Remove all exercises from this session.')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Previous Plan' })).toBeNull()
  expect(saveExercisePlan).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1))
  expect(saveExercisePlan).toHaveBeenCalledExactlyOnceWith({ ...pending, retryOnly: true })
})
