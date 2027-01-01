import { useLayoutEffect, useState } from 'react'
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
import ExercisePlanEditor from './ExercisePlanEditor.jsx'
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
  expect(screen.queryByText('Stored Squat')).toBeNull()
  expect(screen.getByRole('button', { name: 'Add Exercise' })).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(screen.getByText('Stored Squat')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Edit exercise plan' }))
  expect(screen.getByText('Remove all exercises from this session.')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Previous Plan' })).toBeNull()
  expect(saveExercisePlan).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1))
  expect(saveExercisePlan).toHaveBeenCalledExactlyOnceWith({ ...pending, retryOnly: true })
})

// Click as soon as the edit control mounts, before passive effects can run.
function ImmediateEdit({ items, recovery, onSave }) {
  const [editing, setEditing] = useState(false)
  useLayoutEffect(() => {
    screen.getByRole('button', { name: items.length ? 'Edit exercise plan' : 'Start Plan' }).click()
  }, [items])
  return <ExercisePlanEditor canEdit items={items} catalog={[]} editing={editing} recovery={recovery}
    onBeginEdit={() => setEditing(true)} onEndEdit={() => setEditing(false)} onSave={onSave} />
}

it.each([
  ['clear', []],
  ['replacement', [{ id: 'original', name: 'Pending row', reps: '6' }]],
])('shows the pending %s on the first click and checks only that plan', async (_, recovery) => {
  const onSave = vi.fn()
  const items = [{ id: 'saved', name: 'Stored Squat' }]
  render(<ActionConfirmationProvider><ImmediateEdit items={items} recovery={recovery} onSave={onSave} /></ActionConfirmationProvider>)
  expect(screen.queryByText('Stored Squat')).toBeNull()
  if (recovery.length) {
    expect(screen.getByRole('combobox', { name: 'Exercise 1 name' })).toHaveTextContent('Pending row')
    expect(screen.getByDisplayValue('6')).toBeDisabled()
  } else {
    expect(screen.getByText('Remove all exercises from this session.')).toBeVisible()
    expect(screen.queryByRole('combobox')).toBeNull()
  }
  expect(screen.getByRole('button', { name: 'Add Exercise' })).toBeDisabled()
  expect(onSave).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await screen.findByRole('button', { name: 'Edit exercise plan' })
  expect(onSave).toHaveBeenCalledExactlyOnceWith(recovery)
})

it('starts with one editable exercise on the first click on an empty plan', () => {
  const onSave = vi.fn()
  render(<ActionConfirmationProvider><ImmediateEdit items={[]} onSave={onSave} /></ActionConfirmationProvider>)
  expect(screen.getByRole('combobox', { name: 'Exercise 1 name' })).toBeEnabled()
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
  expect(onSave).not.toHaveBeenCalled()
})
