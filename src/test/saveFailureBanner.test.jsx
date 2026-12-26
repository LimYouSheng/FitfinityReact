import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { render } from './renderWithNotifications.jsx'
import { useNotifications } from '../components/NotificationProvider.jsx'
import useConflictReview from '../hooks/useConflictReview.js'
import { ApiError } from '../services/apiClient.js'
import { reconciledCommand } from '../services/apiCommand.js'

afterEach(cleanup)

function Save({ save }) {
  const { runAction } = useNotifications()
  return <button onClick={() => runAction(() => save({}, 1), { message: 'Saved' }).catch(() => {})}>Save</button>
}

it.each([
  ['Client information', 'forbidden', 403, 'Ask the owner to enable Add and Edit Clients.', 'Ask the owner to enable Add and Edit Clients.'],
  ['Package action', 'forbidden', 403, 'Ask the owner to enable Manage Client Packages.', 'Ask the owner to enable Manage Client Packages.'],
  ['Assessment', 'not_found', 404, 'The requested resource was not found.', 'Assessment wasn’t saved because the record is unavailable.'],
  ['Exercise plan', 'state_conflict', 409, 'Record changed or is read-only. Refresh and review it.', 'Exercise plan wasn’t saved because the record changed or is read-only.'],
  ['Client information', 'validation', 422, 'Enter a valid email address.', 'Enter a valid email address.'],
  ['Weekly schedule', 'NETWORK_ERROR', 0, 'Interrupted', "We couldn't confirm the weekly schedule save because the connection dropped."],
  ['Client information', 'CSRF_REJECTED', 403, 'Verify your sign-in again.', 'Verify your sign-in again.'],
])('%s shows the reason in the shared banner for %s', async (label, code, status, reason, expected) => {
  const error = Object.assign(new ApiError(code, reason, status), { requestMethod: 'POST' })
  const post = vi.fn().mockRejectedValue(error)
  const save = reconciledCommand({ post }, async () => ({ user: { role: 'trainer' }, sessionGeneration: 1 }),
    { roles: ['trainer'], label, path: () => '/api/example' })
  render(<Save save={save} />)
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  const alert = await screen.findByRole('alert')
  expect(alert.closest('.notification-error')).toBeVisible()
  expect(alert).toHaveTextContent(expected)
  expect(alert.textContent.match(/[.!?]/g)).toHaveLength(1)
  expect(screen.queryByText('Saved')).toBeNull()
  expect(save.hasPending(1)).toBe(status === 0)
  expect(post).toHaveBeenCalledTimes(1)
})

function InlineSave({ save, read }) {
  const { runAction } = useNotifications()
  const review = useConflictReview('client', 'c1', read)
  const submit = () => runAction(save, { message: 'Saved' }, { inlineReview: true })
    .catch(error => review.rejected(error, 1))
  return <button onClick={submit}>Save</button>
}

it('waits for the current record before showing a single rejected-edit banner', async () => {
  const save = vi.fn().mockRejectedValue(new ApiError('state_conflict', 'Raw conflict', 409))
  const gate = Promise.withResolvers()
  const read = vi.fn().mockReturnValue(gate.promise)
  render(<InlineSave save={save} read={read} />)
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(read).toHaveBeenCalledOnce())
  expect(screen.queryByRole('alert')).toBeNull()
  gate.resolve({ id: 'c1', version: 2 })
  expect(await screen.findByRole('alert')).toHaveTextContent('The client changed and your edits weren’t saved — review the latest details before trying again.')
  expect(screen.getAllByRole('alert')).toHaveLength(1)
  expect(save).toHaveBeenCalledOnce()
})

it('keeps the original receipt banner when the write is still unresolved', async () => {
  const save = vi.fn().mockRejectedValue(Object.assign(new ApiError('state_conflict', 'Still checking the save.', 409), { commandPending: true }))
  const read = vi.fn()
  render(<InlineSave save={save} read={read} />)
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Still checking the save.')
  expect(read).not.toHaveBeenCalled()
  expect(save).toHaveBeenCalledOnce()
})
