import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { render } from '../../test/renderWithNotifications.jsx'
import AuthenticatorSecurity from './AuthenticatorSecurity.jsx'

afterEach(cleanup)
async function review(role, onReset) {
  const props = { role, onReset, readStatus: async () => 'available', profileId: 'person', name: 'Jamie', email: 'jamie@example.test' }
  const view = render(<AuthenticatorSecurity {...props} />)
  const registered = await screen.findByRole('button', { name: 'Authenticator registered' })
  const reset = screen.getByRole('button', { name: 'Reset' })
  expect(reset.closest('.section-head')).toBeNull()
  const action = reset.querySelector('svg path')
  expect(action).toHaveAttribute('d')
  expect(action.getAttribute('d')).not.toBe(registered.querySelector('svg path').getAttribute('d'))
  expect(reset.closest('section').textContent).toBe('AuthenticatorReset')
  fireEvent.click(reset)
  const dialog = within(screen.getByRole('dialog'))
  expect(dialog.getByText('Jamie’s')).toBeVisible()
  const input = dialog.getByLabelText('Owner authenticator code')
  const confirm = dialog.getByRole('button', { name: 'Reset' })
  expect(confirm).toBeDisabled()
  fireEvent.change(input, { target: { value: '123456' } })
  return { props, view, dialog, confirm, input }
}

it.each(['admin', 'trainer'])('submits one reviewed %s and discards the code', async role => {
  const onReset = vi.fn().mockResolvedValue({ completedAt: new Date().toISOString() })
  const { confirm, input } = await review(role, onReset)
  fireEvent.click(confirm)
  fireEvent.submit(input.form)
  expect(onReset).toHaveBeenCalledTimes(1)
  expect(onReset).toHaveBeenCalledWith({ role, profileId: 'person', email: 'jamie@example.test', code: '123456', requestId: expect.stringMatching(/^[a-f0-9-]{36}$/) })
  expect(input).toHaveValue('')
  await screen.findByText('Authenticator reset. Setup required at next sign-in.')
  expect(screen.getByRole('button', { name: 'Setup pending' })).toBeVisible()
  expect(screen.getByRole('button', { name: 'Reset' })).toBeDisabled()
})
it('blocks stale reviews and cancels without sending a code', async () => {
  const onReset = vi.fn()
  const { view, props, dialog, confirm } = await review('admin', onReset)
  view.rerender(<AuthenticatorSecurity {...props} email="changed@example.test" />)
  expect(confirm).toBeDisabled()
  fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }))
  expect(onReset).not.toHaveBeenCalled()
})
it('prevents a second attempt after a lost reset response', async () => {
  const onReset = vi.fn().mockRejectedValue(new Error('Lost response'))
  fireEvent.click((await review('trainer', onReset)).confirm)
  await screen.findByText(/Reset unconfirmed/)
  expect(screen.getByRole('button', { name: 'Reset' })).toBeDisabled()
})

it('uses a text status without a spinner while waiting for the reset response', async () => {
  let finish
  const onReset = vi.fn(() => new Promise(resolve => { finish = resolve }))
  const { confirm, input, dialog } = await review('admin', onReset)
  fireEvent.click(confirm)
  expect(dialog.getByRole('status')).toHaveTextContent('Resetting…')
  expect(confirm).toBeDisabled()
  expect(input).toHaveValue('')
  expect(document.querySelector('.saving-spinner')).toBeNull()
  finish({ completedAt: new Date().toISOString() })
  await screen.findByRole('button', { name: 'Setup pending' })
})

it('keeps a pending reset disabled on return until the staff member has enrolled', async () => {
  const readStatus = vi.fn().mockResolvedValueOnce('setup_pending').mockResolvedValue('available')
  render(<AuthenticatorSecurity role="trainer" profileId="person" email="test@example.test" readStatus={readStatus} onReset={vi.fn()} />)
  await screen.findByRole('button', { name: 'Setup pending' })
  const reset = screen.getByRole('button', { name: 'Reset' })
  expect(reset).toBeDisabled()
  const badge = screen.getByRole('button', { name: 'Setup pending' })
  expect(badge).toHaveTextContent(/^$/)
  fireEvent.click(badge)
  await screen.findByText(/must set up their authenticator/)
  fireEvent.focus(window)
  await waitFor(() => expect(reset).toBeEnabled())
  expect(screen.queryByRole('button', { name: 'Setup pending' })).toBeNull()
  const registered = screen.getByRole('button', { name: 'Authenticator registered' })
  expect(registered.querySelector('.status-badge.green')).toBeVisible()
  fireEvent.click(registered)
  await screen.findByText('This staff member has set up their authenticator.')
})

it('refreshes a changed email and discards the old confirmation and authenticator code', async () => {
  const reset = vi.fn().mockRejectedValue({ code: 'STALE_PROFILE', status: 409 })
  const refresh = vi.fn()
  const { view, props, confirm } = await review('admin', reset)
  view.rerender(<AuthenticatorSecurity {...props} onStaleProfile={refresh} />)
  fireEvent.click(confirm)
  await waitFor(() => expect(refresh).toHaveBeenCalledOnce())
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(reset).toHaveBeenCalledOnce()
  view.rerender(<AuthenticatorSecurity {...props} email="updated@example.test" onStaleProfile={refresh} />)
  await screen.findByRole('button', { name: 'Authenticator registered' })
  fireEvent.click(screen.getByRole('button', { name: 'Reset' }))
  expect(screen.getByLabelText('Owner authenticator code')).toHaveValue('')
  expect(reset).toHaveBeenCalledOnce()
})
