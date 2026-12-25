import { render } from '../../test/renderWithNotifications.jsx'
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import DailyMfaScreen from './DailyMfaScreen.jsx'

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })
const verified = { verifiedAt: '2026-12-01T12:00:00Z' }
const setup = (state = 'locked', patch = {}) => {
  const services = { verifyDailyMfa: vi.fn().mockResolvedValue(verified), auth: { signOut: vi.fn().mockResolvedValue({ signedOut: true }) }, ...patch }
  const onUnlocked = vi.fn().mockResolvedValue(undefined)
  render(<DailyMfaScreen name="Taylor" state={state} services={services} onUnlocked={onUnlocked} />)
  return { services, onUnlocked }
}
it('identifies the returning account between the logo and code, with sign out available', async () => {
  const { services } = setup()
  const welcome = screen.getByRole('heading', { name: 'Welcome Back, Taylor' })
  expect(welcome.previousElementSibling).toHaveClass('auth-logo')
  const exit = screen.getByRole('button', { name: 'Sign out' })
  expect(exit).toBeEnabled()
  expect(exit).toHaveClass('auth-back')
  expect(exit.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
  await act(async () => fireEvent.click(exit))
  expect(services.auth.signOut).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(services.auth.signOut).not.toHaveBeenCalled()
  fireEvent.click(exit)
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Sign Out', exact: true })))
  expect(services.auth.signOut).toHaveBeenCalledTimes(1)
  expect(services.verifyDailyMfa).not.toHaveBeenCalled()
})

const submit = () => {
  fireEvent.change(screen.getByLabelText('Authenticator code'), { target: { value: '123456' } })
  fireEvent.click(screen.getByRole('button', { name: 'Verify', exact: true }))
}

it('shows the verification spinner then the brand loader until first preparation settles', async () => {
  let verify, finish
  const wait = () => new Promise(resolve => { verify = resolve })
  const { onUnlocked } = setup('locked', { verifyDailyMfa: wait })
  onUnlocked.mockImplementation(() => new Promise(resolve => { finish = resolve }))
  submit()
  const button = screen.getByRole('button', { name: 'Verifying', exact: true })
  expect(button).toBeDisabled()
  expect(button.querySelector('.saving-spinner')).toBeVisible()
  expect(onUnlocked).not.toHaveBeenCalled()
  await act(async () => verify(verified))
  expect(screen.getByText('Lifting the weights...')).toBeVisible()
  expect(screen.queryByLabelText('Authenticator code')).toBeNull()
  expect(screen.queryByLabelText('Authenticator setup key')).toBeNull()
  await act(async () => finish({ dailyMfa: { state: 'ready' } }))
  expect(screen.queryByText('Lifting the weights...')).toBeNull()
})

it('unlocks with one request and no password or business-write replay', async () => {
  const { services, onUnlocked } = setup()
  submit()
  await waitFor(() => expect(onUnlocked).toHaveBeenCalledTimes(1))
  expect(services.verifyDailyMfa).toHaveBeenCalledTimes(1)
  expect(services.verifyDailyMfa).toHaveBeenCalledWith({ code: '123456', requestId: expect.any(String) })
  expect(screen.queryByLabelText('Authenticator setup key')).toBeNull()
  expect(screen.queryByLabelText('Password')).not.toBeInTheDocument()
})

it('keeps the exact code and request ID after a lost verification response', async () => {
  const verifyDailyMfa = vi.fn().mockRejectedValueOnce(new Error('Response interrupted')).mockResolvedValue(verified)
  const { onUnlocked } = setup('locked', { verifyDailyMfa })
  submit()
  await screen.findByText('Response interrupted')
  expect(screen.queryByRole('button', { name: /Check|Retry|Resume/ })).toBeNull()
  expect(screen.getByLabelText('Authenticator code')).toBeDisabled()
  expect(screen.getByLabelText('Authenticator code')).toHaveValue('123456')
  expect(onUnlocked).not.toHaveBeenCalled()
  expect(verifyDailyMfa).toHaveBeenCalledTimes(1)
  onUnlocked.mockResolvedValueOnce({ dailyMfa: { state: 'locked' } })
  fireEvent.click(screen.getByRole('button', { name: 'Verify' }))
  await waitFor(() => expect(onUnlocked).toHaveBeenCalledTimes(2))
  expect(verifyDailyMfa).toHaveBeenCalledTimes(2)
  expect(verifyDailyMfa.mock.calls[1][0]).toEqual(verifyDailyMfa.mock.calls[0][0])
})

it('reads the current session without resending the code after an interrupted success', async () => {
  const verifyDailyMfa = vi.fn().mockRejectedValueOnce(new Error('Response interrupted'))
  const { onUnlocked } = setup('locked', { verifyDailyMfa })
  submit()
  await screen.findByText('Response interrupted')
  onUnlocked.mockResolvedValueOnce({ dailyMfa: { state: 'ready' } })
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Verify' })))
  expect(onUnlocked).toHaveBeenCalledTimes(1)
  expect(verifyDailyMfa).toHaveBeenCalledTimes(1)
})

it('allows correction after a rejected code without unlocking', async () => {
  const verifyDailyMfa = vi.fn().mockRejectedValueOnce(Object.assign(new Error('Invalid code'), { status: 400, code: 'INVALID_CODE' })).mockResolvedValue(verified)
  const { onUnlocked } = setup('locked', { verifyDailyMfa })
  submit()
  await screen.findByText('Incorrect verification code. Try again.')
  expect(onUnlocked).not.toHaveBeenCalled()
  expect(screen.getByLabelText('Authenticator code')).toBeEnabled()
  submit()
  await waitFor(() => expect(onUnlocked).toHaveBeenCalledTimes(1))
  expect(verifyDailyMfa.mock.calls[1][0].requestId).not.toBe(verifyDailyMfa.mock.calls[0][0].requestId)
})

it('retries only account loading after successful verification', async () => {
  const { services, onUnlocked } = setup()
  onUnlocked.mockRejectedValueOnce(new Error('Loading unavailable')).mockResolvedValue(undefined)
  submit()
  await screen.findByText('Loading unavailable')
  expect(screen.queryByRole('button', { name: /Check|Retry|Resume/ })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Verify' }))
  await waitFor(() => expect(onUnlocked).toHaveBeenCalledTimes(2))
  expect(services.verifyDailyMfa).toHaveBeenCalledTimes(1)
  // A delayed receipt must not trap the next daily window in account loading.
  onUnlocked.mockResolvedValueOnce({ dailyMfa: { state: 'locked' } })
  fireEvent.click(screen.getByRole('button', { name: 'Verify' }))
  await screen.findByText('Verification is required again. Enter your current authenticator code.')
  expect(screen.getByLabelText('Authenticator code')).toBeEnabled()
  const original = services.verifyDailyMfa.mock.calls[0][0].requestId
  submit()
  await waitFor(() => expect(services.verifyDailyMfa).toHaveBeenCalledTimes(2))
  expect(services.verifyDailyMfa.mock.calls[1][0].requestId).not.toBe(original)
})
