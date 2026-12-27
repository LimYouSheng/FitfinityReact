import { ApiError } from '../../services/apiClient.js'
import { clientReactivationCommands, packageReactivationCommands } from '../../services/apiClientReactivation.js'
import { render } from '../../test/renderWithNotifications.jsx'
import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { ActionConfirmationProvider } from '../../components/ActionConfirmationProvider.jsx'
import { EditGuardProvider, useEditGuard } from '../../components/EditGuardProvider.jsx'
import { reactivationReview } from '../../test/clientLifecycleApi.js'
import ApiClientReactivationButton from './ApiClientReactivationButton.jsx'

afterEach(cleanup)
const reviewed = reactivationReview()
function Harness({ workflow, packageName }) {
  const { setActiveEdit, guardNavigation } = useEditGuard()
  return <ApiClientReactivationButton packageName={packageName} workflow={{ ...workflow, saved: () => guardNavigation(workflow.saved) }} onEditing={editing => setActiveEdit(editing ? 'Client reactivation' : null)} />
}
const show = (workflow, packageName) => render(<ActionConfirmationProvider><EditGuardProvider><Harness workflow={workflow} packageName={packageName} /></EditGuardProvider></ActionConfirmationProvider>)
const workflowFor = patch => ({ review: vi.fn().mockResolvedValue({ reviewed, dates: {}, uncertain: false }), preview: vi.fn(), save: vi.fn().mockResolvedValue({}), saved: vi.fn().mockResolvedValue(), ...patch })

it('requires confirmation and blocks duplicate saves until successful close', async () => {
  let finish
  const workflow = workflowFor({ save: vi.fn(() => new Promise(resolve => { finish = resolve })) })
  show(workflow)
  fireEvent.click(screen.getByRole('button', { name: 'Reactivate Client' }))
  const dialog = await screen.findByRole('dialog')
  expect(dialog).toHaveTextContent('1 retained session checked.')
  expect(workflow.save).not.toHaveBeenCalled()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Reactivate Client' }))
  expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeDisabled()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Checking' }))
  expect(workflow.save).toHaveBeenCalledTimes(1)
  finish()
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  await waitFor(() => expect(workflow.saved).toHaveBeenCalledTimes(1))
})
it('retains an uncertain command and retries its exact reviewed values', async () => {
  const workflow = workflowFor({ save: vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({}) })
  show(workflow)
  fireEvent.click(screen.getByRole('button', { name: 'Reactivate Client' }))
  const dialog = await screen.findByRole('dialog')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Reactivate Client' }))
  await screen.findByText('offline')
  expect(workflow.save).toHaveBeenCalledTimes(1)
  fireEvent.click(within(dialog).getByRole('button', { name: 'Reactivate Client' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(workflow.save.mock.calls[1]).toEqual([{ ...workflow.save.mock.calls[0][0], retryOnly: true }])
})
it('does not turn a confirmed save into an uncertain retry when the following refresh fails', async () => {
  const workflow = workflowFor({ saved: vi.fn().mockRejectedValue(new Error('refresh failed')) })
  show(workflow)
  fireEvent.click(screen.getByRole('button', { name: 'Reactivate Client' }))
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Reactivate Client' }))
  await waitFor(() => expect(workflow.saved).toHaveBeenCalled())
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Check Reactivation' })).toBeNull()
  expect(workflow.save).toHaveBeenCalledTimes(1)
})

it.each(['Client', 'Package'])('allows cancelling a pending %s replacement date check without reopening it', async target => {
  const check = Promise.withResolvers()
  const rows = reviewed.rows.map(row => ({ ...row, error: 'Conflicting booking.' }))
  const workflow = workflowFor({
    review: async () => ({ reviewed: { ...reviewed, rows }, dates: {}, uncertain: false }),
    preview: vi.fn(() => check.promise),
  })
  show(workflow, target === 'Package' ? 'Monthly' : undefined)
  const label = 'Reactivate ' + target
  fireEvent.click(screen.getByRole('button', { name: label }))
  const dialog = within(await screen.findByRole('dialog'))
  fireEvent.change(await dialog.findByRole('textbox'), { target: { value: '08/09/2026' } })
  expect(workflow.preview).toHaveBeenCalledOnce()
  expect(dialog.getByRole('button', { name: 'Checking' })).toBeDisabled()
  fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Leave' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  fireEvent.click(screen.getByRole('button', { name: label }))
  await screen.findByText('Conflicting booking.')
  await act(async () => check.resolve(reviewed))
  expect(screen.getByText('Conflicting booking.')).toBeVisible()
  expect(within(screen.getByRole('dialog')).getByRole('button', { name: label })).toBeDisabled()
  expect(workflow.save).not.toHaveBeenCalled()
})

it('withdraws a previous all-clear until a changed date has been checked successfully', async () => {
  const rows = reviewed.rows.map(row => ({ ...row, error: 'Conflicting booking.' }))
  let rejectCheck
  const workflow = workflowFor({
    review: async () => ({ reviewed: { ...reviewed, rows }, dates: {}, uncertain: false }),
    preview: vi.fn()
      .mockResolvedValueOnce({ ...reviewed, rows: reviewed.rows.map(row => ({ ...row, date: '2026-09-08' })) })
      .mockImplementationOnce(() => new Promise((_, reject) => { rejectCheck = reject }))
      .mockResolvedValueOnce({ ...reviewed, rows: reviewed.rows.map(row => ({ ...row, date: '2026-09-09' })) }),
  })
  show(workflow)
  fireEvent.click(screen.getByRole('button', { name: 'Reactivate Client' }))
  const dialog = within(await screen.findByRole('dialog'))
  const change = value => fireEvent.change(dialog.getByRole('textbox'), { target: { value } })
  const clear = 'All retained sessions are conflict-free.'
  const checkPending = () => {
    expect(dialog.queryByText(clear)).toBeNull()
    expect(dialog.queryByText('No scheduling conflict.')).toBeNull()
  }
  await dialog.findByText('Conflicting booking.')
  change('08/09/2026')
  expect(await dialog.findByText(clear)).toBeVisible()
  change('')
  checkPending()
  for (const partial of ['0', '08', '081', '0812', '08122', '081220', '0812202']) {
    change(partial)
    expect(dialog.getByRole('textbox')).toBeEnabled()
    expect(dialog.getByRole('button', { name: 'Reactivate Client' })).toBeDisabled()
    expect(workflow.preview).toHaveBeenCalledOnce()
  }
  change('08122027')
  expect(workflow.preview).toHaveBeenCalledTimes(2)
  expect(workflow.preview.mock.calls[1][0].dates).toEqual({ [rows[0].id]: '2027-12-08' })
  await act(async () => rejectCheck(new Error('Choose a date.')))
  checkPending()
  expect(dialog.getByRole('button', { name: 'Reactivate Client' })).toBeDisabled()
  change('09/09/2026')
  expect(await dialog.findByText(clear)).toBeVisible()
  expect(dialog.getByRole('button', { name: 'Reactivate Client' })).toBeEnabled()
  expect(workflow.save).not.toHaveBeenCalled()
})

it('shows an open session with an inactive trainer without inventing an editable date', async () => {
  const open = { ...reviewed, rows: reviewed.rows.map(row => ({ ...row, scheduleState: 'open', originalDate: null, date: null, startsAt: null, endsAt: null, error: 'Reactivate the assigned trainer before restoring this session.' })) }
  const workflow = workflowFor({ review: vi.fn().mockResolvedValue({ reviewed: open, dates: {}, uncertain: false }) })
  show(workflow)
  fireEvent.click(screen.getByRole('button', { name: 'Reactivate Client' }))
  const dialog = await screen.findByRole('dialog')
  expect(within(dialog).getByText('Open session · No date or time assigned.')).toBeTruthy()
  expect(within(dialog).queryByRole('textbox')).toBeNull()
  expect(within(dialog).getByRole('button', { name: 'Reactivate Client' }).disabled).toBe(true)
  expect(workflow.save).not.toHaveBeenCalled()
})

it('restores one package through the shared guarded confirmation without client lifecycle copy', async () => {
  const packageReview = { ...reviewed, packageId: reviewed.purchaseIds[0] }
  const workflow = workflowFor({ review: vi.fn().mockResolvedValue({ reviewed: packageReview, dates: {}, uncertain: false }) })
  function PackageHarness() {
    const { setActiveEdit } = useEditGuard()
    return <ApiClientReactivationButton packageName="Purchased Twelve" workflow={workflow} onEditing={editing => setActiveEdit(editing ? 'Package reactivation' : null)} />
  }
  render(<ActionConfirmationProvider><EditGuardProvider><PackageHarness /></EditGuardProvider></ActionConfirmationProvider>)
  fireEvent.click(screen.getByRole('button', { name: 'Reactivate Package', exact: true }))
  const dialog = await screen.findByRole('dialog', { name: 'Reactivate Package?' })
  expect(dialog).toHaveTextContent('Purchased Twelve will become active again.')
  expect(dialog).not.toHaveTextContent('Packages disabled with this client')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Reactivate Package', exact: true }))
  await waitFor(() => expect(workflow.saved).toHaveBeenCalledTimes(1))
  expect(workflow.save).toHaveBeenCalledWith({ id: reviewed.id, reviewed: packageReview, dates: {} })
  expect(screen.queryByRole('dialog')).toBeNull()
})

async function submitReactivation(target, failure, stage) {
  const review = reactivationReview({ rows: [] })
  const purchase = target === 'Package'
  const subject = { id: review.id, ...(purchase && { packageId: review.purchaseIds[0] }) }
  const result = { ...subject, version: review.version + 1, status: 'active' }
  const actor = { user: { role: 'owner' }, sessionGeneration: 0 }
  const verification = vi.fn().mockResolvedValue(actor)
  const post = vi.fn().mockResolvedValue(result)
  const get = vi.fn().mockResolvedValue({ ...review, ...subject })
  const service = (purchase ? packageReactivationCommands : clientReactivationCommands)({ post, get }, verification)
  const workflow = {
    review: () => service.review({ ...subject, expectedVersion: review.version }, 0),
    save: vi.fn(input => service.save({ ...subject, ...input }, 0)),
    saved: vi.fn().mockResolvedValue(undefined),
  }
  const label = 'Reactivate ' + target
  render(<ActionConfirmationProvider><EditGuardProvider>
    <ApiClientReactivationButton recordId={review.id} clientName={review.name} packageName={purchase ? 'Twelve' : undefined}
      workflow={workflow} onEditing={vi.fn()} />
  </EditGuardProvider></ActionConfirmationProvider>)
  const opener = screen.getByRole('button', { name: label })
  fireEvent.click(opener)
  expect(opener).toBeDisabled()
  expect(opener).toHaveTextContent(label)
  expect(opener.querySelector('.saving-spinner')).toBeNull()
  const dialog = await screen.findByRole('dialog')
  const confirm = within(dialog).getByRole('button', { name: label })
  await waitFor(() => expect(confirm).toBeEnabled())
  const pending = Promise.withResolvers()
  const operation = stage === 'preflight' ? verification : post
  operation.mockReturnValueOnce(pending.promise)
  fireEvent.click(confirm)
  await waitFor(() => expect(workflow.save).toHaveBeenCalledOnce())
  expect(confirm).toBeDisabled()
  expect(confirm).toHaveAttribute('aria-busy', 'true')
  pending.reject(failure)
  expect(await screen.findByRole('alert')).toHaveTextContent(failure.message)
  if (failure.code === 'state_conflict') expect(screen.queryByRole('dialog')).toBeNull()
  else expect(screen.getByRole('dialog')).toBe(dialog)
  expect(workflow.saved).not.toHaveBeenCalled()
  expect(post).toHaveBeenCalledTimes(stage === 'preflight' ? 0 : 1)
  return { confirm, workflow, post, get }
}

for (const target of ['Client', 'Package']) {
  it.each([['preflight', 503], ['preflight', 423], ['write', 423]])(
    'keeps Reactivate ' + target + ' available after %s returns %i with no dates to change', async (stage, status) => {
      const failure = new ApiError(status === 423 ? 'DAILY_MFA_REQUIRED' : 'service_unavailable', 'Verification unavailable.', status)
      const { confirm, workflow, post, get } = await submitReactivation(target, failure, stage)
      expect(confirm).toBeEnabled()
      fireEvent.click(confirm)
      await waitFor(() => expect(workflow.saved).toHaveBeenCalledOnce())
      expect(workflow.save).toHaveBeenCalledTimes(2)
      expect(workflow.save.mock.calls[1]).toEqual(workflow.save.mock.calls[0])
      expect(get).toHaveBeenCalledOnce()
      expect(post).toHaveBeenCalledTimes(stage === 'preflight' ? 1 : 2)
    })
}

it.each(['Client', 'Package'])('closes rejected %s reactivation after another edit wins', async target => {
  const { workflow, post } = await submitReactivation(target, new ApiError('state_conflict', 'The record changed.', 409), 'write')
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(workflow.save).toHaveBeenCalledOnce()
  expect(post).toHaveBeenCalledOnce()
})
