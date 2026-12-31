import { render } from '../../test/renderWithNotifications.jsx'
import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { ActionConfirmationProvider } from '../../components/ActionConfirmationProvider.jsx'
import { EditGuardProvider, useEditGuard } from '../../components/EditGuardProvider.jsx'
import { trainerDeactivationReview } from '../../test/trainerDeactivation.js'
import ApiTrainerDeactivationButton from './ApiTrainerDeactivationButton.jsx'

afterEach(cleanup)
const reviewed = trainerDeactivationReview()
function Harness({ workflow }) {
  const { setActiveEdit, guardNavigation } = useEditGuard()
  return <ApiTrainerDeactivationButton trainer={reviewed} workflow={{ ...workflow, saved: () => guardNavigation(workflow.saved) }} onEditing={editing => setActiveEdit(editing ? 'Trainer deactivation' : null)} />
}
const show = workflow => render(<ActionConfirmationProvider><EditGuardProvider><Harness workflow={workflow} /></EditGuardProvider></ActionConfirmationProvider>)
const workflowFor = patch => ({ review: vi.fn().mockResolvedValue({ reviewed, replacements: {}, uncertain: false }), preview: vi.fn().mockResolvedValue(reviewed), save: vi.fn().mockResolvedValue({}), saved: vi.fn().mockResolvedValue(), ...patch })
async function choose(workflow) {
  fireEvent.click(screen.getByRole('button', { name: 'Deactivate Trainer', exact: true }))
  const dialog = await screen.findByRole('dialog', { name: `Deactivate ${reviewed.name}?` })
  expect(within(dialog).getByRole('button', { name: 'Deactivate Trainer' })).toBeDisabled()
  fireEvent.change(await within(dialog).findByLabelText('Reassign API Client'), { target: { value: reviewed.sessions[0].choices[0].id } })
  await waitFor(() => expect(workflow.preview).toHaveBeenCalledTimes(1))
  await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Deactivate Trainer' })).toBeEnabled())
  return dialog
}
it('retains replacement choices during a recheck and retires a changed Trainer review', async () => {
  const workflow = workflowFor(), onEditing = vi.fn()
  const view = (version, saveDisabled = false) => <ActionConfirmationProvider><EditGuardProvider>
    <ApiTrainerDeactivationButton trainer={{ ...reviewed, version }} workflow={workflow} onEditing={onEditing} saveDisabled={saveDisabled} />
  </EditGuardProvider></ActionConfirmationProvider>
  const { rerender } = render(view(1))
  const dialog = await choose(workflow)
  const confirm = within(dialog).getByRole('button', { name: 'Deactivate Trainer' })
  rerender(view(1, true))
  expect(confirm).toBeDisabled()
  expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeEnabled()
  rerender(view(1))
  expect(screen.getByRole('dialog')).toBe(dialog)
  expect(within(dialog).getByLabelText('Reassign API Client')).toHaveValue(reviewed.sessions[0].choices[0].id)
  expect(confirm).toBeEnabled()
  rerender(view(2))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(onEditing).toHaveBeenLastCalledWith(false)
  fireEvent.click(confirm)
  expect(workflow.save).not.toHaveBeenCalled()
})

it.each(['Leave', 'Stay'])('keeps Cancel available during a replacement check and honours %s', async choice => {
  const check = Promise.withResolvers(), save = Promise.withResolvers()
  const workflow = workflowFor({ preview: vi.fn(() => check.promise), save: vi.fn(() => save.promise) })
  show(workflow)
  fireEvent.click(screen.getByRole('button', { name: 'Deactivate Trainer' }))
  const dialog = within(await screen.findByRole('dialog'))
  fireEvent.change(await dialog.findByLabelText('Reassign API Client'), { target: { value: reviewed.sessions[0].choices[0].id } })
  expect(workflow.preview).toHaveBeenCalledOnce()
  expect(dialog.getByRole('button', { name: 'Checking' })).toBeDisabled()
  fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }))
  await act(async () => fireEvent.click(await screen.findByRole('button', { name: choice })))
  if (choice === 'Stay') expect(dialog.getByRole('button', { name: 'Checking' })).toBeDisabled()
  else expect(screen.queryByRole('dialog')).toBeNull()
  await act(async () => check.resolve(reviewed))
  expect(workflow.save).not.toHaveBeenCalled()
  if (choice === 'Stay') {
    fireEvent.click(dialog.getByRole('button', { name: 'Deactivate Trainer' }))
    expect(dialog.getByRole('button', { name: 'Cancel' })).toBeDisabled()
    expect(dialog.getByRole('button', { name: 'Deactivating' })).toBeDisabled()
    expect(dialog.getByRole('button', { name: 'Close dialog' })).toBeDisabled()
    expect(document.querySelectorAll('.saving-spinner')).toHaveLength(1)
    await act(async () => save.resolve({}))
    expect(workflow.save).toHaveBeenCalledOnce()
  }
  expect(screen.queryByRole('dialog')).toBeNull()
})

it('checks the batch and releases its edit guard before refresh', async () => {
  const workflow = workflowFor({ saved: vi.fn().mockRejectedValue(new Error('refresh unavailable')) })
  show(workflow)
  const dialog = await choose(workflow)
  fireEvent.click(within(dialog).getByRole('button', { name: 'Deactivate Trainer' }))
  await waitFor(() => expect(workflow.saved).toHaveBeenCalledTimes(1))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(workflow.save).toHaveBeenCalledTimes(1)
})
it('freezes unknown replacement choices and checks the identical save explicitly', async () => {
  const workflow = workflowFor({ save: vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({}) })
  show(workflow)
  const dialog = await choose(workflow)
  fireEvent.click(within(dialog).getByRole('button', { name: 'Deactivate Trainer' }))
  await screen.findByText('offline')
  expect(screen.queryByRole('button', { name: /Check Deactivation/ })).toBeNull()
  const retry = within(dialog).getByRole('button', { name: 'Deactivate Trainer' })
  expect(screen.getByLabelText('Reassign API Client')).toBeDisabled()
  fireEvent.click(retry)
  await waitFor(() => expect(workflow.saved).toHaveBeenCalledTimes(1))
  expect(workflow.save.mock.calls[1]).toEqual([{ ...workflow.save.mock.calls[0][0], retryOnly: true }])
})

it.each([503, 429])('retains editable replacement choices after a preflight %s without entering receipt-only mode', async status => {
  const workflow = workflowFor({ save: vi.fn().mockRejectedValueOnce({ status, commandPending: false, message: 'Try again later.' }).mockResolvedValue({}) })
  show(workflow)
  const dialog = await choose(workflow)
  const confirm = within(dialog).getByRole('button', { name: 'Deactivate Trainer' })
  fireEvent.click(confirm)
  await screen.findByText('Try again later.')
  expect(screen.getByLabelText('Reassign API Client')).toBeEnabled()
  expect(screen.getByLabelText('Reassign API Client')).toHaveValue(reviewed.sessions[0].choices[0].id)
  expect(confirm).toBeEnabled()
  fireEvent.click(confirm)
  await waitFor(() => expect(workflow.saved).toHaveBeenCalledOnce())
  expect(workflow.save.mock.calls[1]).toEqual(workflow.save.mock.calls[0])
})
it('defaults to Assign Later when a preview removes the last eligible replacement', async () => {
  const blocked = trainerDeactivationReview(); blocked.sessions[0].choices[0].error = 'Already booked'
  const workflow = workflowFor({ preview: vi.fn().mockResolvedValue(blocked) })
  show(workflow)
  fireEvent.click(screen.getByRole('button', { name: 'Deactivate Trainer' }))
  const dialog = await screen.findByRole('dialog')
  fireEvent.change(await within(dialog).findByLabelText('Reassign API Client'), { target: { value: reviewed.sessions[0].choices[0].id } })
  const field = within(dialog).getByLabelText('Reassign API Client')
  await waitFor(() => expect(field).toHaveValue('later'))
  expect(field).toBeEnabled()
  expect([...field.options].map(option => option.text)).toEqual(['Assign Later'])
  expect(within(dialog).queryByText(/Choose a trainer or/)).not.toBeInTheDocument()
  expect(workflow.save).not.toHaveBeenCalled()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Deactivate Trainer' }))
  await waitFor(() => expect(workflow.save).toHaveBeenCalledWith({ reviewed: blocked, replacements: { [blocked.sessions[0].id]: null } }))
})

it.each(['unmounted', 'another edit', 'edit ended'])('ignores a delayed review after the button is %s', async change => {
  let resolve
  const workflow = workflowFor({ review: vi.fn(() => new Promise(done => { resolve = done })) })
  const onEditing = vi.fn()
  const app = (visible, disabled = false) => <ActionConfirmationProvider><EditGuardProvider>{visible && <ApiTrainerDeactivationButton trainer={reviewed} workflow={workflow} disabled={disabled} onEditing={onEditing} />}</EditGuardProvider></ActionConfirmationProvider>
  const view = render(app(true))
  const start = screen.getByRole('button', { name: 'Deactivate Trainer', exact: true })
  fireEvent.click(start)
  expect(start).toBeDisabled()
  expect(start).toHaveAccessibleName('Deactivate Trainer')
  expect(start.querySelector('.saving-spinner')).toBeNull()
  expect(within(screen.getByRole('dialog')).getByText('Loading reassignment choices…')).toBeInTheDocument()
  view.rerender(app(change !== 'unmounted', true))
  if (change === 'edit ended') view.rerender(app(true))
  await act(async () => resolve({ reviewed, replacements: {}, uncertain: false }))
  expect(onEditing).not.toHaveBeenCalled()
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(workflow.save).not.toHaveBeenCalled()
})

it('retires rejected replacements and releases the edit guard without reporting success', async () => {
  const failure = Object.assign(new Error('Record changed'), { status: 409, code: 'state_conflict' })
  const workflow = workflowFor({ save: vi.fn().mockRejectedValue(failure) })
  show(workflow)
  const dialog = await choose(workflow)
  fireEvent.click(within(dialog).getByRole('button', { name: 'Deactivate Trainer' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(workflow.save).toHaveBeenCalledOnce()
  expect(workflow.saved).not.toHaveBeenCalled()
  expect(screen.getByRole('button', { name: 'Deactivate Trainer' })).toBeEnabled()
})

it('hides only the instruction on the first choice and requires a decision on every row', async () => {
  const batch = trainerDeactivationReview()
  const first = batch.sessions[0]
  const second = { ...first, id: 'other', clientName: 'Other client' }
  batch.sessions.push(second)
  const workflow = workflowFor({
    review: vi.fn().mockResolvedValue({ reviewed: batch, replacements: {}, uncertain: false }),
    preview: vi.fn().mockResolvedValue(batch),
  })
  show(workflow)
  fireEvent.click(screen.getByRole('button', { name: 'Deactivate Trainer' }))
  const dialog = within(await screen.findByRole('dialog'))
  const firstField = await dialog.findByLabelText('Reassign API Client')
  const save = dialog.getByRole('button', { name: 'Deactivate Trainer' })
  expect(dialog.getByText(/Choose a trainer or/)).toBeVisible()
  expect([...firstField.options].filter(row => !row.hidden).map(row => row.text)).toEqual(['Assign Later', 'Replacement Trainer'])
  fireEvent.change(firstField, { target: { value: 'later' } })
  await waitFor(() => expect(firstField).toBeEnabled())
  expect(dialog.queryByText(/Choose a trainer or/)).toBeNull()
  expect(save).toBeDisabled()
  fireEvent.change(dialog.getByLabelText('Reassign Other client'), { target: { value: first.choices[0].id } })
  await waitFor(() => expect(save).toBeEnabled())
  fireEvent.click(save)
  await waitFor(() => expect(workflow.save).toHaveBeenCalledWith({ reviewed: batch, replacements: { [first.id]: null, other: first.choices[0].id } }))
})
