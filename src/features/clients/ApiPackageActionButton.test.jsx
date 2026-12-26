import { act, fireEvent, cleanup, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { render } from '../../test/renderWithNotifications.jsx'
import { EditGuardProvider, useEditGuard } from '../../components/EditGuardProvider.jsx'
import { ActionConfirmationProvider } from '../../components/ActionConfirmationProvider.jsx'
import { confirmReceipt } from '../../services/confirmReceipt.js'
import { ApiError } from '../../services/apiClient.js'
import { packageActionCommands } from '../../services/apiPackageActions.js'
import { directoryId } from '../../test/directory.js'
import ApiPackageActionButton from './ApiPackageActionButton.jsx'

function ReviewState() {
  const { activeEdit } = useEditGuard()
  return <output data-testid="package-review">{activeEdit ?? 'none'}</output>
}

afterEach(() => { vi.useRealTimers(); cleanup() })
it('holds an open package confirmation during authority revalidation without losing its reviewed intent', async () => {
  const user = userEvent.setup()
  const reviewed = { id: 'package', name: 'Reviewed purchase', eligible: [] }
  const workflow = { review: vi.fn().mockResolvedValue({ reviewed, deleteUpcomingSessions: false }), save: vi.fn().mockResolvedValue({}), saved: vi.fn().mockResolvedValue({}) }
  const page = saveDisabled => <ActionConfirmationProvider><EditGuardProvider><ApiPackageActionButton recordId="package" operation="deactivate" workflow={workflow} saveDisabled={saveDisabled} /></EditGuardProvider></ActionConfirmationProvider>
  const view = render(page(false))
  const action = screen.getByRole('button', { name: 'Deactivate Package' })
  expect(action).toHaveClass('action-icon', 'lifecycle-action', 'danger-button')
  expect(action.querySelector('svg')).toBeInTheDocument()
  expect(action).toHaveTextContent(/^$/)
  await user.click(action)
  expect(action).toBeDisabled()
  expect(action.querySelector('svg')).toBeInTheDocument()
  expect(action.querySelector('.saving-spinner')).toBeNull()
  const dialog = await screen.findByRole('dialog')
  await within(dialog).findByText(/Reviewed purchase/)
  expect(within(dialog).queryByRole('checkbox')).toBeNull()
  expect(dialog).not.toHaveTextContent('Undo')
  view.rerender(page(true))
  const confirm = within(dialog).getByRole('button', { name: 'Deactivate Package' })
  expect(confirm).toBeDisabled()
  await user.click(confirm)
  expect(workflow.save).not.toHaveBeenCalled()
  expect(dialog).toHaveTextContent('Reviewed purchase')
  view.rerender(page(false))
  await user.click(within(dialog).getByRole('button', { name: 'Deactivate Package' }))
  expect(workflow.save).toHaveBeenCalledExactlyOnceWith({ reviewed, deleteUpcomingSessions: false })
  expect(workflow.review).toHaveBeenCalledTimes(1)
})

it('opens the final confirmation before review and discards late results after Cancel', async () => {
  let resolve
  const workflow = { review: vi.fn(() => new Promise(done => { resolve = done })), save: vi.fn() }
  render(<ActionConfirmationProvider><EditGuardProvider><ApiPackageActionButton recordId="package" operation="deactivate" workflow={workflow} /></EditGuardProvider></ActionConfirmationProvider>)
  const action = screen.getByRole('button', { name: 'Deactivate Package' })
  fireEvent.click(action)
  const dialog = screen.getByRole('dialog')
  expect(within(dialog).getByRole('button', { name: 'Deactivate Package' })).toBeDisabled()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
  await act(async () => resolve({ reviewed: { name: 'Retired', eligible: [] } }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(action).toBeEnabled()
  expect(workflow.save).not.toHaveBeenCalled()
})

it.each(['still missing', 'late receipt', 'check failed', 'write rejected'])('retries the exact package action only on request (%s)', async mode => {
  const target = { id: directoryId(1), packageId: directoryId(2), operation: 'deactivate' }
  const reviewed = { clientId: target.id, purchaseId: target.packageId, operation: target.operation, name: 'Reviewed purchase',
    clientVersion: 2, purchaseVersion: 1, status: 'active', expected: 'a'.repeat(64), eligible: [{ id: directoryId(3), version: 1 }] }
  const receipt = { id: directoryId(4), clientId: target.id, purchaseId: target.packageId, status: 'inactive', purchaseVersion: 2,
    deletedSessionIds: [directoryId(3)], messageId: directoryId(5), undoUntil: null }
  const absent = new ApiError('not_found', 'No receipt.', 404)
  const get = vi.fn().mockResolvedValueOnce(reviewed)
  for (let i = 0; i < 3; i++) get.mockRejectedValueOnce(absent)
  if (mode === 'late receipt') get.mockResolvedValueOnce(receipt)
  else if (mode === 'check failed') get.mockRejectedValueOnce(new ApiError('SERVICE_UNAVAILABLE', 'Try again later.', 429))
  else get.mockRejectedValueOnce(absent)
  const post = vi.fn().mockRejectedValueOnce(Object.assign(new ApiError('NETWORK_ERROR', 'Response lost.'), { requestMethod: 'POST' }))
  if (mode === 'write rejected') post.mockRejectedValueOnce(new ApiError('SERVICE_UNAVAILABLE', 'Try again later.', 429))
  else post.mockResolvedValueOnce(receipt)
  const commands = packageActionCommands({ get, post, confirmReceipt }, async () => ({ user: { role: 'owner' }, sessionGeneration: 1 }))
  const workflow = { review: () => commands.review(target, 1), save: input => commands.save({ ...target, ...input }, 1),
    reconcile: () => commands.reconcile(1), saved: vi.fn().mockResolvedValue() }
  render(<ActionConfirmationProvider><EditGuardProvider><ReviewState /><ApiPackageActionButton recordId={target.packageId} operation={target.operation} workflow={workflow} /></EditGuardProvider></ActionConfirmationProvider>)
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: 'Deactivate Package' }))
  const dialog = within(screen.getByRole('dialog'))
  const checkbox = dialog.getByRole('checkbox', { name: /1 session\).*24 hours/ })
  await user.click(checkbox)
  vi.useFakeTimers()
  fireEvent.click(dialog.getByRole('button', { name: 'Deactivate Package' }))
  expect(checkbox).toBeDisabled()
  expect(screen.getByTestId('package-review')).toHaveTextContent('Deactivate Package')
  expect(dialog.getByRole('button', { name: 'Deactivating' })).toBeDisabled()
  await act(() => vi.advanceTimersByTimeAsync(2000))
  vi.useRealTimers()
  expect(screen.getByRole('alert')).toHaveTextContent(/couldn’t confirm/)
  expect(dialog.queryByRole('button', { name: /Check|Retry/ })).toBeNull()
  expect(get).toHaveBeenCalledTimes(4)
  expect(post).toHaveBeenCalledTimes(1)
  expect(checkbox).toBeChecked()
  expect(checkbox).toBeDisabled()
  expect(workflow.saved).not.toHaveBeenCalled()
  await user.click(dialog.getByRole('button', { name: 'Deactivate Package' }))
  const original = post.mock.calls[0]
  expect(original[1]).toEqual({ operation: target.operation, expected: reviewed.expected, deleteUpcomingSessions: true })
  expect(original[2].idempotencyKey).toBeTruthy()
  expect(get.mock.calls.slice(1).map(([url]) => url)).toEqual(Array(4).fill('/api/package-actions/' + original[2].idempotencyKey))
  const resubmitted = mode === 'still missing' || mode === 'write rejected'
  expect(post).toHaveBeenCalledTimes(resubmitted ? 2 : 1)
  if (resubmitted) expect(post.mock.calls[1]).toEqual(original)
  if (mode === 'check failed') {
    expect(commands.pendingInput(1)).toMatchObject({ ...target, deleteUpcomingSessions: true })
    expect(checkbox).toBeChecked()
    expect(checkbox).toBeDisabled()
    expect(dialog.getByRole('button', { name: 'Deactivate Package' })).toBeEnabled()
    expect(workflow.saved).not.toHaveBeenCalled()
    return
  }
  if (mode === 'write rejected') {
    expect(commands.pendingInput(1)).toBeNull()
    expect(checkbox).toBeEnabled()
    expect(dialog.getByRole('button', { name: 'Deactivate Package' })).toBeEnabled()
    expect(workflow.saved).not.toHaveBeenCalled()
    return
  }
  expect(workflow.saved).toHaveBeenCalledTimes(1)
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByTestId('package-review')).toHaveTextContent('none')
})

it('retains the rejected review warning when a refresh removes the stale package action', async () => {
  const reviewed = { name: 'Purchased', eligible: [{ id: 'session' }] }
  const message = 'Package action wasn’t saved because the record changed or is read-only.'
  const workflow = { review: async () => ({ reviewed, deleteUpcomingSessions: false }),
    save: vi.fn().mockRejectedValue(new ApiError('state_conflict', message, 409)), saved: vi.fn() }
  const view = render(<ActionConfirmationProvider><EditGuardProvider>
    <ApiPackageActionButton recordId="package" operation="deactivate" workflow={workflow} />
  </EditGuardProvider></ActionConfirmationProvider>)
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: 'Deactivate Package' }))
  const dialog = within(screen.getByRole('dialog'))
  await user.click(await dialog.findByRole('checkbox'))
  await user.click(dialog.getByRole('button', { name: 'Deactivate Package' }))
  expect(workflow.save).toHaveBeenCalledExactlyOnceWith({ reviewed, deleteUpcomingSessions: true })
  expect(workflow.saved).not.toHaveBeenCalled()
  // Another device's deactivation can remove this button as soon as the 409 invalidates the directory.
  view.rerender(null)
  expect(screen.getByRole('alert')).toHaveTextContent(message)
  expect(screen.queryByRole('dialog')).toBeNull()
})

it('keeps a committed package change separate from a failed follow-up read', async () => {
  const workflow = { review: async () => ({ reviewed: { name: 'Purchased', eligible: [] } }),
    save: vi.fn().mockResolvedValue({}), saved: vi.fn().mockRejectedValue(new Error('offline')) }
  render(<ActionConfirmationProvider><EditGuardProvider><ApiPackageActionButton recordId="package" operation="deactivate" workflow={workflow} /></EditGuardProvider></ActionConfirmationProvider>)
  fireEvent.click(screen.getByRole('button', { name: 'Deactivate Package' }))
  const dialog = screen.getByRole('dialog')
  await within(dialog).findByText(/Purchased/)
  expect(screen.getByRole('dialog')).toBe(dialog)
  fireEvent.click(within(dialog).getByRole('button', { name: 'Deactivate Package' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('The package was updated, but its latest details couldn’t load.')
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(workflow.save).toHaveBeenCalledTimes(1)
})

it('does not promise an Undo or report a deletion when no upcoming sessions qualify', async () => {
  const reviewed = { name: 'Inactive purchase', eligible: [] }
  const workflow = { review: vi.fn().mockResolvedValue({ reviewed }), save: vi.fn(), saved: vi.fn() }
  render(<ActionConfirmationProvider><EditGuardProvider>
    <ApiPackageActionButton recordId="package" operation="delete_sessions" workflow={workflow} />
  </EditGuardProvider></ActionConfirmationProvider>)
  fireEvent.click(screen.getByRole('button', { name: 'Delete Upcoming Sessions' }))
  const dialog = await screen.findByRole('dialog')
  expect(await within(dialog).findByText(/No upcoming sessions are eligible/)).toBeVisible()
  expect(dialog).not.toHaveTextContent('Undo')
  const confirm = within(dialog).getByRole('button', { name: 'Delete Sessions' })
  expect(confirm).toBeDisabled()
  fireEvent.click(confirm)
  expect(workflow.save).not.toHaveBeenCalled()
  expect(workflow.saved).not.toHaveBeenCalled()
})

it.each([[1, 'session'], [2, 'sessions']])('uses the correct noun for %i in the delete confirmation', async (count, word) => {
  const reviewed = { name: 'Trial', eligible: Array.from({ length: count }, (_, i) => i) }
  const workflow = { review: vi.fn().mockResolvedValue({ reviewed }), save: vi.fn() }
  render(<ActionConfirmationProvider><EditGuardProvider>
    <ApiPackageActionButton recordId="package" operation="delete_sessions" workflow={workflow} />
  </EditGuardProvider></ActionConfirmationProvider>)
  fireEvent.click(screen.getByRole('button', { name: 'Delete Upcoming Sessions' }))
  const dialog = await screen.findByRole('dialog')
  expect(await within(dialog).findByText(`Delete ${count} unacknowledged upcoming ${word} from Trial? Undo is available in Messages for 24 hours.`)).toBeVisible()
  expect(workflow.save).not.toHaveBeenCalled()
})
