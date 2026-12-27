import { ClientReview } from './useClientDecision.js'
import { render } from '../../test/renderWithNotifications.jsx'
import { useEffect, useState } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { ActionConfirmationProvider } from '../../components/ActionConfirmationProvider.jsx'
import { EditGuardProvider, useEditGuard } from '../../components/EditGuardProvider.jsx'
import { weeklyInput, weeklyReview, weeklyResult } from '../../test/clientWeeklySchedule.js'
import { weeklySlots } from '../../services/apiClientWeeklySchedule.js'
import ApiFixedWeeklySchedule from './ApiFixedWeeklySchedule.jsx'
afterEach(cleanup)
function Harness({ workflow, version = weeklyReview().version }) {
  const [editing, setEditing] = useState(false)
  const { setActiveEdit, guardNavigation } = useEditGuard()
  useEffect(() => { setActiveEdit(editing ? 'Weekly schedule' : null) }, [editing, setActiveEdit])
  return <ApiFixedWeeklySchedule client={{ version, fixedWeeklySchedule: weeklySlots(weeklyReview()) }} workflow={{ ...workflow, saved: () => guardNavigation(workflow.saved) }} editable editing={editing} onEditing={setEditing} />
}
const workflowFor = patch => ({ review: vi.fn().mockResolvedValue({ reviewed: weeklyReview(), slots: weeklySlots(weeklyReview()), uncertain: false }), preview: vi.fn().mockResolvedValue({ outcome: 'applied', updatedSessions: 1 }), save: vi.fn().mockResolvedValue(weeklyResult()), saved: vi.fn().mockResolvedValue({ refreshed: true }), ...patch })
const show = workflow => render(<ActionConfirmationProvider><EditGuardProvider><Harness workflow={workflow} /></EditGuardProvider></ActionConfirmationProvider>)
async function confirm() {
  fireEvent.click(screen.getByRole('button', { name: 'Edit', exact: true }))
  expect(screen.getByLabelText('Monday from')).toBeEnabled()
  fireEvent.change(screen.getByLabelText('Monday from'), { target: { value: '12:00' } })
  fireEvent.change(screen.getByLabelText('Monday to'), { target: { value: '13:00' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save', exact: true }))
  const dialog = await screen.findByRole('dialog', { name: 'Save fixed weekly schedule?' })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm', description: 'Save Schedule', exact: true }))
}
it('previews before confirmation, releases editing before refresh and permits a fresh review', async () => {
  const workflow = workflowFor(); show(workflow); await confirm()
  await waitFor(() => expect(workflow.saved).toHaveBeenCalledTimes(1))
  expect(workflow.preview).toHaveBeenCalledWith({ reviewed: weeklyReview(), slots: weeklyInput().slots })
  expect(workflow.save).toHaveBeenCalledWith({ reviewed: weeklyReview(), slots: weeklyInput().slots })
  expect(screen.queryByRole('dialog')).toBeNull()
  fireEvent.click(await screen.findByRole('button', { name: 'Edit', exact: true }))
  expect(screen.getByLabelText('Monday from')).toBeEnabled()
  expect(workflow.review).toHaveBeenCalledTimes(1)
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(workflow.review).toHaveBeenCalledTimes(1)
  expect(workflow.save).toHaveBeenCalledTimes(1)
})
it('freezes uncertain times and explicitly checks the original intent without previewing again', async () => {
  const workflow = workflowFor({ save: vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(weeklyResult()) }); show(workflow); await confirm()
  await screen.findByText('offline')
  expect(workflow.save).toHaveBeenCalledTimes(1)
  const check = screen.getByRole('button', { name: 'Save' })
  expect(screen.getByLabelText('Monday from')).toBeDisabled()
  fireEvent.click(check)
  await waitFor(() => expect(workflow.saved).toHaveBeenCalledTimes(1))
  expect(workflow.save.mock.calls[1]).toEqual([{ ...workflow.save.mock.calls[0][0], retryOnly: true }])
  expect(workflow.preview).toHaveBeenCalledTimes(1)
})
it('resumes the original times only on Edit and requires Save before resubmitting', async () => {
  const workflow = workflowFor({ pending: () => weeklyInput() })
  show(workflow)
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
  expect(screen.getByLabelText('Monday from')).toHaveValue('12:00')
  expect(screen.getByLabelText('Monday to')).toBeDisabled()
  expect(workflow.save).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(workflow.saved).toHaveBeenCalledTimes(1))
  expect(workflow.save).toHaveBeenCalledExactlyOnceWith({ reviewed: weeklyReview(), slots: weeklyInput().slots, retryOnly: true })
  expect(workflow.preview).not.toHaveBeenCalled()
})
it('keeps a confirmed save after failed refresh and never invites another write', async () => {
  const workflow = workflowFor({ saved: vi.fn().mockRejectedValue(new Error('refresh unavailable')) })
  const paint = version => <ActionConfirmationProvider><EditGuardProvider><Harness workflow={workflow} version={version} /></EditGuardProvider></ActionConfirmationProvider>
  const view = render(paint(2))
  await confirm()
  await waitFor(() => expect(workflow.saved).toHaveBeenCalledTimes(1))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Edit', exact: true })).toBeNull()
  view.rerender(paint(3))
  expect(await screen.findByRole('button', { name: 'Edit', exact: true })).toBeEnabled()
  expect(workflow.saved).toHaveBeenCalledTimes(1)
  expect(workflow.save).toHaveBeenCalledTimes(1)
})

it('blocks a stale draft and presents saved times on a fresh decision', async () => {
  const slots = weeklySlots(weeklyReview())
  const reviewed = { ...weeklyReview(), version: 4, expected: 'b'.repeat(64) }
  const preview = Promise.withResolvers()
  const workflow = workflowFor({ preview: vi.fn().mockReturnValue(preview.promise) })
  workflow.review.mockResolvedValueOnce({ reviewed: { ...weeklyReview(), version: 3 }, slots })
    .mockResolvedValue({ reviewed, slots: slots.map(row => ({ ...row, from: '09:01' })) })
  const view = version => <ActionConfirmationProvider><EditGuardProvider>
    <ClientReview value={{ version, package: { id: reviewed.purchaseId, version: reviewed.purchaseVersion } }}>
      <Harness workflow={workflow} />
    </ClientReview>
  </EditGuardProvider></ActionConfirmationProvider>
  const { rerender } = render(view(2))
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
  fireEvent.change(screen.getByLabelText('Monday from'), { target: { value: '12:00' } })
  fireEvent.change(screen.getByLabelText('Monday to'), { target: { value: '13:00' } })
  expect(workflow.review).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await screen.findByText(/weekly schedule changed/)
  expect(screen.getByLabelText('Monday from')).toHaveValue('12:00')
  expect(workflow.preview).not.toHaveBeenCalled()
  expect(workflow.save).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(workflow.preview).toHaveBeenCalledOnce())
  // The read for this comparison updates the profile before the preview replies.
  rerender(view(4))
  await act(async () => preview.resolve({ outcome: 'applied', updatedSessions: 1 }))
  const dialog = await screen.findByRole('dialog')
  expect(dialog).toHaveTextContent('09:01–11:00')
  expect(dialog).toHaveTextContent('12:00–13:00')
  expect(workflow.preview).toHaveBeenCalledExactlyOnceWith({ reviewed, slots: weeklyInput().slots })
  expect(workflow.save).not.toHaveBeenCalled()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }))
  await waitFor(() => expect(workflow.save).toHaveBeenCalledExactlyOnceWith({ reviewed, slots: weeklyInput().slots }))
})

it('previews the edited weekday with the original slot ID and discloses manual changes', async () => {
  const workflow = workflowFor()
  show(workflow)
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
  fireEvent.change(screen.getByLabelText('Training day 1'), { target: { value: 'Wednesday' } })
  expect(screen.getByLabelText('Wednesday from')).toHaveValue('10:00')
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  const dialog = await screen.findByRole('dialog', { name: 'Save fixed weekly schedule?' })
  expect(dialog).toHaveTextContent('including manual changes')
  const expected = { reviewed: weeklyReview(), slots: [{ ...weeklySlots(weeklyReview())[0], day: 'Wednesday' }] }
  expect(workflow.preview).toHaveBeenCalledWith(expected)
  fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm', description: 'Save Schedule' }))
  await waitFor(() => expect(workflow.save).toHaveBeenCalledWith(expected))
})

it('withdraws obsolete weekly confirmation while retaining the edited times', async () => {
  const workflow = workflowFor()
  const view = version => <ActionConfirmationProvider><EditGuardProvider>
    <ClientReview value={{ version, package: { id: weeklyReview().purchaseId, version: 1 } }}>
      <Harness workflow={workflow} />
    </ClientReview>
  </EditGuardProvider></ActionConfirmationProvider>
  const { rerender } = render(view(2))
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
  fireEvent.change(screen.getByLabelText('Monday from'), { target: { value: '12:00' } })
  fireEvent.change(screen.getByLabelText('Monday to'), { target: { value: '13:00' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await screen.findByRole('dialog')
  rerender(view(3))
  expect(screen.getByRole('alert')).toHaveTextContent('The client changed and your edits weren’t saved')
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByLabelText('Monday from')).toHaveValue('12:00')
  expect(workflow.save).not.toHaveBeenCalled()
  const comparison = { ...weeklyReview(), version: 4, expected: 'c'.repeat(64) }
  workflow.review.mockResolvedValue({ reviewed: comparison, slots: weeklySlots(comparison) })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  const dialog = await screen.findByRole('dialog')
  // The exact reviewed revision may arrive after opening the comparison.
  rerender(view(4))
  expect(screen.getByRole('dialog')).toBe(dialog)
  rerender(view(5))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(workflow.save).not.toHaveBeenCalled()
  const checked = { ...weeklyReview(), version: 5, expected: 'b'.repeat(64) }
  workflow.review.mockResolvedValue({ reviewed: checked, slots: weeklySlots(checked) })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Confirm' }))
  await waitFor(() => expect(workflow.save).toHaveBeenCalledExactlyOnceWith({ reviewed: checked, slots: weeklyInput().slots }))
})
