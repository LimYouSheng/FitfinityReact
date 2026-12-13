import { cleanup, screen, within } from '@testing-library/react'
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
