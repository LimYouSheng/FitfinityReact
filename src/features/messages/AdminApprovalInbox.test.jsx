import { render } from '../../test/renderWithNotifications.jsx'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, within } from '@testing-library/react'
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
    decideAdminRequest: vi.fn(), ...overrides,
  }
  render(<ActionConfirmationProvider><AdminApprovalInbox subject={proposal.id} services={services} user={{ id: role, role }} /></ActionConfirmationProvider>)
  return services
}
async function review() {
  await screen.findByText('Test Admin · pending')
}
async function approve() {
  fireEvent.click(screen.getByRole('button', { name: 'Approve', exact: true }))
  fireEvent.click(within(await screen.findByRole('dialog', { name: 'Approve?' })).getByRole('button', { name: 'Confirm', description: 'Approve', exact: true }))
}

it('retains one reviewed decision on the original button until explicitly resubmitted', async () => {
  const services = show({
    decideAdminRequest: vi.fn().mockRejectedValueOnce(new Error('Lost response')).mockResolvedValue({ ...proposal, version: 2, status: 'approved' }),
  })
  await review()
  expect(screen.getByRole('heading', { name: 'Reviewed title' })).toBeInTheDocument()
  expect(screen.getByText('Reviewed body')).toBeInTheDocument()
  expect(services.readAdminRequests).toHaveBeenCalledWith({ subject: proposal.id, force: false })
  await approve()
  expect(await screen.findByRole('alert')).toHaveTextContent('Lost response')
  expect(screen.queryByRole('button', { name: 'Back to Requests' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Refresh Requests' })).toBeNull()
  expect(screen.queryByRole('button', { name: /Check|Retry|Resume/ })).toBeNull()
  expect(screen.getByRole('button', { name: 'Reject' })).toBeDisabled()
  const original = { id: proposal.id, expectedVersion: 1, decision: 'approved' }
  expect(services.decideAdminRequest).toHaveBeenCalledExactlyOnceWith(original)
  fireEvent.click(screen.getByRole('button', { name: 'Approve' }))
  await screen.findByText('Test Admin · approved')
  expect(services.decideAdminRequest.mock.calls).toEqual([[original], [{ ...original, retryOnly: true }]])
  expect(screen.queryByRole('button', { name: 'Approve', exact: true })).not.toBeInTheDocument()
})

it('offers an Admin only cancellation of their own pending request', async () => {
  const services = show({ decideAdminRequest: vi.fn().mockResolvedValue({ ...proposal, version: 2, status: 'cancelled' }) }, 'admin')
  await review()
  expect(screen.queryByRole('button', { name: 'Approve', exact: true })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Reject', exact: true })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Cancel Request', exact: true }))
  fireEvent.click(within(await screen.findByRole('dialog', { name: 'Cancel Request?' })).getByRole('button', { name: 'Confirm', description: 'Cancel Request', exact: true }))
  await screen.findByText('Test Admin · cancelled')
  expect(services.decideAdminRequest).toHaveBeenCalledExactlyOnceWith({ id: proposal.id, expectedVersion: 1, decision: 'cancelled' })
})

it('blocks approval when the current screen cannot fully review the requested operation', async () => {
  show({ readAdminRequests: vi.fn().mockResolvedValue({ items: [{ ...proposal, version: 2, operation: 'unknown.future' }], pending: null }) })
  await review()
  expect(screen.getByRole('button', { name: 'Approve', exact: true })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Reject', exact: true })).toBeEnabled()
})

it('rejects a response for a different message subject', async () => {
  const services = show({ readAdminRequests: vi.fn().mockResolvedValue({ items: [{ ...proposal, id: 'unrelated' }] }) })
  expect(await screen.findByText('Waiting for content…')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull()
  expect(services.decideAdminRequest).not.toHaveBeenCalled()
})

it('restores the original uncertain decision for the selected message', async () => {
  show({ readAdminRequests: vi.fn().mockResolvedValue({ items: [proposal], currentPage: 1, pageCount: 1, total: 1, pending: { id: proposal.id, expectedVersion: 1, decision: 'approved' } }) })
  expect(await screen.findByRole('heading', { name: 'Reviewed title' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /Check|Retry|Resume/ })).toBeNull()
  expect(screen.getByRole('button', { name: 'Approve' })).toBeEnabled()
  expect(screen.getByRole('button', { name: 'Reject' })).toBeDisabled()
  expect(screen.queryByRole('button', { name: 'Back to Requests' })).toBeNull()
})

it.each([
  [{}, 'Share session PDF'],
  [{ recordingVersion: 7 }, 'Share session PDF and recordings'],
])('shows the Owner the exact sharing scope for %j', async (scope, name) => {
  const inputs = {
    client: { id: 'client', name: 'Amanda Lim' },
    session: { id: 'session', date: '2026-09-02', from: '18:00', to: '19:00', sessionNumber: 1 },
    summary: 'Session complete', videos: [{ id: 'squat', name: 'Squat', reps: '8' }], ...scope,
  }
  const item = {
    ...proposal, operation: 'report.session', area: 'sessionPdfSharing',
    body: { body: { videoIds: ['squat'], ...scope }, review: { proposed: { kind: 'session', inputs } } },
  }
  show({ readAdminRequests: vi.fn().mockResolvedValue({ items: [item], pending: null }) })
  await review()
  expect(screen.getByRole('heading', { name, exact: true })).toBeInTheDocument()
  expect(screen.getByText('Squat')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Approve' })).toBeEnabled()
})

it('withdraws the Owner decision when the fresh proposal replaces an older pending review', async () => {
  const read = Promise.withResolvers()
  const services = show({
    peekRead: () => ({ value: { items: [proposal] } }),
    readAdminRequests: () => read.promise,
  })
  await review()
  fireEvent.click(screen.getByRole('button', { name: 'Approve' }))
  expect(await screen.findByRole('button', { name: 'Confirm' })).toBeVisible()
  read.resolve({ items: [{ ...proposal, version: 2, status: 'cancelled' }], pending: null })
  expect(await screen.findByText('Test Admin · cancelled')).toBeVisible()
  expect(screen.getByRole('alert')).toHaveTextContent('The request changed before you confirmed your decision.')
  expect(screen.queryByRole('button', { name: 'Confirm' })).toBeNull()
  expect(services.decideAdminRequest).not.toHaveBeenCalled()
})

it('allows a different decision and asks again after an unsent approval fails its account check', async () => {
  const services = show({ decideAdminRequest: vi.fn().mockRejectedValue(Object.assign(new Error('Account unavailable.'), { commandPending: false, status: 503 })) })
  await review()
  await approve()
  expect(await screen.findByRole('alert')).toHaveTextContent('Account unavailable.')
  expect(screen.getByRole('button', { name: 'Reject' })).toBeEnabled()
  fireEvent.click(screen.getByRole('button', { name: 'Approve' }))
  expect(await screen.findByRole('button', { name: 'Confirm' })).toBeVisible()
  expect(services.decideAdminRequest).toHaveBeenCalledOnce()
})

it('rechecks a proposal after a competing decision without asking the Owner to approve it again', async () => {
  const services = show({
    readAdminRequests: vi.fn().mockResolvedValueOnce({ items: [proposal], pending: null })
      .mockResolvedValue({ items: [{ ...proposal, version: 2, status: 'cancelled' }], pending: null }),
    decideAdminRequest: vi.fn().mockRejectedValue(Object.assign(new Error('The proposal changed.'), {
      commandPending: false, code: 'state_conflict', status: 409,
    })),
  })
  await review()
  await approve()
  expect(await screen.findByText('Test Admin · cancelled')).toBeVisible()
  expect(services.readAdminRequests).toHaveBeenLastCalledWith({ subject: proposal.id, force: true })
  expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull()
  expect(services.decideAdminRequest).toHaveBeenCalledOnce()
})
