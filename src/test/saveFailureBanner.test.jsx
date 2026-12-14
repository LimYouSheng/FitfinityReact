import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen } from '@testing-library/react'
import { render } from './renderWithNotifications.jsx'
import { useNotifications } from '../components/NotificationProvider.jsx'
import { ApiError } from '../services/apiClient.js'
import { reconciledCommand } from '../services/apiCommand.js'

afterEach(cleanup)

function Save({ save }) {
  const { runAction } = useNotifications()
  return <button onClick={() => runAction(() => save({}, 1), { message: 'Saved' }).catch(() => {})}>Save</button>
}

it.each([
  ['Client information', 'forbidden', 403, 'Ask the owner to enable Add and Edit Clients.', 'Client information not saved. Ask the owner to enable Add and Edit Clients.'],
  ['Package action', 'forbidden', 403, 'Ask the owner to enable Manage Client Packages.', 'Package action not saved. Ask the owner to enable Manage Client Packages.'],
  ['Assessment', 'not_found', 404, 'The requested resource was not found.', 'Assessment not saved. This record is no longer available to you.'],
  ['Exercise plan', 'state_conflict', 409, 'Record changed or is read-only. Refresh and review it.', 'Exercise plan not saved. Record changed or is read-only. Refresh and review it.'],
  ['Client information', 'validation', 422, 'Enter a valid email address.', 'Enter a valid email address.'],
  ['Weekly schedule', 'NETWORK_ERROR', 0, 'Interrupted', "Connection interrupted. We couldn't confirm the weekly schedule save."],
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
  expect(screen.queryByText('Saved')).toBeNull()
  expect(save.hasPending(1)).toBe(status === 0)
  expect(post).toHaveBeenCalledTimes(1)
})
