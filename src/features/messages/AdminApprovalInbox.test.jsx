import { render } from '../../test/renderWithNotifications.jsx'
import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { ActionConfirmationProvider } from '../../components/ActionConfirmationProvider.jsx'
import AdminApprovalInbox from './AdminApprovalInbox.jsx'

afterEach(cleanup)
const proposal = {
  id: 'proposal', version: 1, actorId: 'admin', actorName: 'Test Admin',
  operation: 'content.save', area: 'content', status: 'pending',
  body: { body: { draft: { key: 'about', title: 'Reviewed title', body: 'Reviewed body', status: 'draft' } } },
}
function show(overrides = {}, role = 'owner') {
  const services = {
    readAdminRequests: vi.fn().mockResolvedValue({ items: [proposal], pending: null }),
    decideAdminRequest: vi.fn(), recoverAdminDecision: vi.fn(), ...overrides,
  }
  render(<ActionConfirmationProvider><AdminApprovalInbox services={services} user={{ id: role, role }} /></ActionConfirmationProvider>)
  return services
}
async function review() {
  await waitFor(() => expect(screen.getByRole('button', { name: 'Review', exact: true })).toBeEnabled())
  fireEvent.click(screen.getByRole('button', { name: 'Review', exact: true }))
}
async function approve() {
  fireEvent.click(screen.getByRole('button', { name: 'Approve', exact: true }))
  fireEvent.click(within(await screen.findByRole('dialog', { name: 'Approve?' })).getByRole('button', { name: 'Approve', exact: true }))
}

it('reviews the exact content and recovers a lost decision response without repeating its write', async () => {
  const services = show({
    decideAdminRequest: vi.fn().mockRejectedValue(new Error('Lost response')),
    recoverAdminDecision: vi.fn().mockResolvedValue({ result: { ...proposal, version: 2, status: 'approved' } }),
  })
  await review()
  expect(screen.getByRole('heading', { name: 'Reviewed title' })).toBeInTheDocument()
  expect(screen.getByText('Reviewed body')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Back to Requests' }))
  let finishRefresh
  services.readAdminRequests.mockImplementationOnce(() => new Promise(resolve => { finishRefresh = resolve }))
  fireEvent.click(screen.getByRole('button', { name: 'Refresh Requests' }))
  await review()
  await act(async () => finishRefresh({ items: [proposal], pending: null }))
  expect(screen.getByRole('heading', { name: 'Reviewed title' })).toBeInTheDocument()
  await approve()
  expect(await screen.findByRole('alert')).toHaveTextContent('Lost response')
  expect(screen.getByRole('button', { name: 'Back to Requests' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Refresh Requests' })).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: 'Check Original Decision' }))
  await screen.findByText('Test Admin · approved')
  expect(services.decideAdminRequest).toHaveBeenCalledExactlyOnceWith({ id: proposal.id, expectedVersion: 1, decision: 'approved' })
  expect(services.recoverAdminDecision).toHaveBeenCalledTimes(1)
  expect(screen.queryByRole('button', { name: 'Approve', exact: true })).not.toBeInTheDocument()
})

it('offers an Admin only cancellation of their own pending request', async () => {
  const services = show({ decideAdminRequest: vi.fn().mockResolvedValue({ ...proposal, version: 2, status: 'cancelled' }) }, 'admin')
  await review()
  expect(screen.queryByRole('button', { name: 'Approve', exact: true })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Reject', exact: true })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Cancel Request', exact: true }))
  fireEvent.click(within(await screen.findByRole('dialog', { name: 'Cancel Request?' })).getByRole('button', { name: 'Cancel Request', exact: true }))
  await screen.findByText('Test Admin · cancelled')
  expect(services.decideAdminRequest).toHaveBeenCalledExactlyOnceWith({ id: proposal.id, expectedVersion: 1, decision: 'cancelled' })
})

it('blocks approval when the current screen cannot fully review the requested operation', async () => {
  const services = show()
  await review()
  services.readAdminRequests.mockResolvedValue({ items: [{ ...proposal, version: 2, operation: 'unknown.future' }], pending: null })
  fireEvent.click(screen.getByRole('button', { name: 'Refresh Requests' }))
  await waitFor(() => expect(screen.queryByRole('heading', { name: 'Reviewed title' })).not.toBeInTheDocument())
  await review()
  expect(screen.getByRole('button', { name: 'Approve', exact: true })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Reject', exact: true })).toBeEnabled()
})

it('reads the next server page without reverting to the previous page', async () => {
  const readAdminRequests = vi.fn(async ({ page }) => ({
    items: [{ ...proposal, id: `page-${page}`, actorName: `Page ${page}` }],
    currentPage: page, pageCount: 2, total: 11, pending: null,
  }))
  show({ readAdminRequests })
  await screen.findByText('Page 1 · Manage content · pending')
  fireEvent.click(screen.getByRole('button', { name: 'Next', exact: true }))
  await screen.findByText('Page 2 · Manage content · pending')
  expect(readAdminRequests).toHaveBeenLastCalledWith({ page: 2, force: false })
  expect(screen.queryByText('Page 1 · Manage content · pending')).not.toBeInTheDocument()
})


it('restores the original uncertain decision even when its request is outside the current page', async () => {
  show({ readAdminRequests: vi.fn().mockResolvedValue({ items: [], currentPage: 1, pageCount: 1, total: 0, pending: { id: proposal.id, expectedVersion: 1, decision: 'approved' }, selected: proposal }) })
  expect(await screen.findByRole('heading', { name: 'Reviewed title' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Check Original Decision' })).toBeEnabled()
  expect(screen.getByRole('button', { name: 'Back to Requests' })).toBeDisabled()
})
