import { act, fireEvent, cleanup, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { render } from '../../test/renderWithNotifications.jsx'
import { EditGuardProvider } from '../../components/EditGuardProvider.jsx'
import { ActionConfirmationProvider } from '../../components/ActionConfirmationProvider.jsx'
import ApiPackageActionButton from './ApiPackageActionButton.jsx'

afterEach(cleanup)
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
  const dialog = await screen.findByRole('dialog')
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

it('keeps a committed package change separate from a failed follow-up read', async () => {
  const workflow = { review: async () => ({ reviewed: { name: 'Purchased', eligible: [] } }),
    save: vi.fn().mockResolvedValue({}), saved: vi.fn().mockRejectedValue(new Error('offline')) }
  render(<ActionConfirmationProvider><EditGuardProvider><ApiPackageActionButton recordId="package" operation="deactivate" workflow={workflow} /></EditGuardProvider></ActionConfirmationProvider>)
  fireEvent.click(screen.getByRole('button', { name: 'Deactivate Package' }))
  const dialog = screen.getByRole('dialog')
  await within(dialog).findByText(/Purchased: 0 eligible/)
  expect(screen.getByRole('dialog')).toBe(dialog)
  fireEvent.click(within(dialog).getByRole('button', { name: 'Deactivate Package' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Package updated. Reopen the client')
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(workflow.save).toHaveBeenCalledTimes(1)
})
