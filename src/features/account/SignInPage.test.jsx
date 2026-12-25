import { render } from '../../test/renderWithNotifications.jsx'
import { emptyDirectory } from '../../test/directory.js'
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import SignInPage from './SignInPage.jsx'
import App from '../../App.jsx'
import { createConfiguredPortalServices } from '../../services/defaultPortalServices.js'
import { ActionConfirmationProvider } from '../../components/ActionConfirmationProvider.jsx'
import { EditGuardProvider } from '../../components/EditGuardProvider.jsx'
import { authPolicy, challenge, csrfToken, failure, jsonResponse, ownerProfile, sessionInfo } from '../../test/api.js'

afterEach(() => { cleanup(); sessionStorage.clear(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals() })
const fill = (name, value) => fireEvent.change(screen.getByLabelText(name), { target: { value } })
function selectProfileAction(name) {
  fireEvent.click(screen.getByRole('button', { name: 'Open profile menu' }))
  fireEvent.click(screen.getByRole('menuitem', { name }))
}
const credentials = () => { fill('Email', 'owner@example.test'); fill('Password', 'initial-password') }
const props = overrides => ({ policy: authPolicy.password, onSignIn: vi.fn().mockResolvedValue(challenge()), onChallenge: vi.fn().mockResolvedValue(sessionInfo()), onAuthenticated: vi.fn(), ...overrides })

it('requires the authenticator before loading the account and clears the password from the form', async () => {
  let prepared
  const actions = props({ onAuthenticated: vi.fn(() => new Promise(resolve => { prepared = resolve })) })
  render(<SignInPage {...actions} />)
  credentials(); fireEvent.click(screen.getByRole('button', { name: 'Sign In', exact: true }))
  await screen.findByRole('heading', { name: 'Multi-factor authentication' })
  expect(actions.onAuthenticated).not.toHaveBeenCalled()
  expect(screen.queryByLabelText('Password')).not.toBeInTheDocument()
  expect(screen.queryByText('Demo password:')).not.toBeInTheDocument()
  fill('Authenticator code', '123456'); fireEvent.click(screen.getByRole('button', { name: 'Verify' }))
  await waitFor(() => expect(actions.onAuthenticated).toHaveBeenCalledTimes(1))
  expect(actions.onChallenge).toHaveBeenCalledWith({ code: '123456' })
  expect(screen.getByText('Lifting the weights...')).toBeVisible()
  expect(document.querySelector('.auth-card')).toBeNull()
  await act(async () => prepared())
})
it('handles temporary password, strict policy and TOTP enrollment using the existing screen', async () => {
  const actions = props({ onSignIn: vi.fn().mockResolvedValue(challenge('NEW_PASSWORD_REQUIRED')), onChallenge: vi.fn().mockResolvedValueOnce(challenge('MFA_SETUP')).mockResolvedValueOnce(sessionInfo()) })
  render(<SignInPage {...actions} />)
  fill('Email', 'trainer@example.test'); fill('Password', 'Example:Test-123!')
  fireEvent.click(screen.getByRole('button', { name: 'Sign In', exact: true }))
  await screen.findByRole('heading', { name: 'Choose a new password' })
  expect(actions.onSignIn).toHaveBeenCalledWith({ identifier: 'trainer@example.test', password: 'Example:Test-123!' })
  fill('New password', 'not allowed spaces'); fill('Confirm new password', 'not allowed spaces')
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
  expect(screen.getByRole('alert')).toHaveTextContent('without spaces')
  expect(actions.onChallenge).not.toHaveBeenCalled()
  fill('New password', 'long-lowercase-passphrase'); fill('Confirm new password', 'long-lowercase-passphrase')
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
  await screen.findByRole('heading', { name: 'Set up your authenticator' })
  expect(screen.getByLabelText('Authenticator setup key')).toHaveTextContent('ABCDEFGHIJKLMNOP234567')
  fill('Authenticator code', '123456'); fireEvent.click(screen.getByRole('button', { name: 'Verify' }))
  await waitFor(() => expect(actions.onAuthenticated).toHaveBeenCalledTimes(1))
  expect(screen.queryByLabelText('Authenticator setup key')).not.toBeInTheDocument()
})
it('does not duplicate a pending sign-in and retains an invalid-code error for correction', async () => {
  let finish
  const actions = props({ onSignIn: vi.fn(() => new Promise(resolve => { finish = resolve })), onChallenge: vi.fn().mockRejectedValue(Object.assign(new Error('The code is incorrect.'), { code: 'INVALID_CODE' })) })
  render(<SignInPage {...actions} />)
  credentials()
  fireEvent.submit(screen.getByLabelText('Password').closest('form')); fireEvent.submit(screen.getByLabelText('Password').closest('form'))
  expect(actions.onSignIn).toHaveBeenCalledTimes(1)
  await act(async () => finish(challenge()))
  fill('Authenticator code', '123456'); fireEvent.click(screen.getByRole('button', { name: 'Verify' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Incorrect verification code. Try again.')
  expect(screen.getByLabelText('Authenticator code')).toHaveValue('123456')
})
it('copies the setup key itself and offers manual copy if clipboard access fails', async () => {
  const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('Clipboard blocked'))
  vi.stubGlobal('navigator', { clipboard: { writeText } })
  render(<SignInPage {...props({ onSignIn: vi.fn().mockResolvedValue(challenge('MFA_SETUP')) })} />)
  credentials()
  fireEvent.click(screen.getByRole('button', { name: 'Sign In' }))
  const key = await screen.findByRole('button', { name: 'Authenticator setup key' })
  expect(screen.queryByText('Copy setup key')).not.toBeInTheDocument()
  expect(key.closest('.auth-setup')).toHaveTextContent('In Microsoft Authenticator, tap +, choose Other account, then tap Enter code manually.')
  expect(key.closest('.auth-setup')).toHaveTextContent('Account name — Use any name you like.')
  expect(key.closest('.auth-setup')).toHaveTextContent('Secret key — Tap the key below to copy it, then paste it into Authenticator.')
  expect(screen.getByText(/then enter the 6-digit code here/)).toBeVisible()
  fireEvent.click(key)
  await screen.findByText('Copied ✓')
  expect(writeText).toHaveBeenCalledWith('ABCDEFGHIJKLMNOP234567')
  fireEvent.click(key)
  await screen.findByText('Select the key and copy it manually.')
  expect(screen.queryByText('Copied ✓')).not.toBeInTheDocument()
  expect(screen.getByLabelText('Authenticator code')).toHaveValue('')
})

it('expires the challenge and removes the enrollment secret', async () => {
  vi.useFakeTimers()
  const actions = props({ onSignIn: vi.fn().mockResolvedValue(challenge('MFA_SETUP')) })
  render(<SignInPage {...actions} />)
  credentials()
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Sign In', exact: true })))
  expect(screen.getByLabelText('Authenticator setup key')).toBeInTheDocument()
  await act(async () => vi.advanceTimersByTime(300001))
  expect(screen.queryByLabelText('Authenticator setup key')).not.toBeInTheDocument()
  expect(screen.getByRole('alert')).toHaveTextContent('expired')
  expect(screen.getByLabelText('Password')).toHaveValue('')
})
it('shows a session notice once above sign-in and retires it on the next step', async () => {
  const message = 'The session could not be renewed safely. Sign in again.'
  const actions = props({ authNotice: message })
  const page = render(<SignInPage {...actions} />)
  expect(screen.getByText(message).closest('.notification-banner')).toHaveAttribute('data-tone', 'warning')
  expect(document.querySelector('.auth-card [role="status"]')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }))
  page.rerender(<SignInPage {...actions} />)
  expect(screen.queryByText(message)).toBeNull()
  credentials()
  fireEvent.click(screen.getByRole('button', { name: 'Sign In', exact: true }))
  await screen.findByLabelText('Authenticator code')
  expect(screen.queryByText(message)).toBeNull()
})

it('clears the recovery banner on Back without exposing an inline notice', async () => {
  const actions = props({ onForgotPassword: vi.fn().mockResolvedValue({ message: 'If eligible, check your email.' }) })
  render(<SignInPage {...actions} />)
  fill('Email', 'owner@example.test')
  fireEvent.click(screen.getByRole('button', { name: 'Forgot password?' }))
  fireEvent.click(screen.getByRole('button', { name: 'Send recovery code' }))
  expect((await screen.findByText('If eligible, check your email.')).closest('.notification-banner')).toHaveAttribute('data-tone', 'info')
  fireEvent.click(screen.getByRole('button', { name: 'Back to sign in' }))
  expect(screen.queryByText('If eligible, check your email.')).toBeNull()
  // Native email validity is stricter than the historical login contract.
  const identifier = 'owner@old..example.test'
  fill('Email', identifier)
  fireEvent.click(screen.getByRole('button', { name: 'Forgot password?' }))
  fireEvent.click(screen.getByRole('button', { name: 'Send recovery code' }))
  expect(actions.onForgotPassword).toHaveBeenLastCalledWith({ identifier })
  await screen.findByRole('heading', { name: 'Enter recovery code' })
  fireEvent.click(screen.getByRole('button', { name: 'Back to sign in' }))
  fill('Password', 'legacy-password')
  fireEvent.click(screen.getByRole('button', { name: 'Sign In', exact: true }))
  expect(actions.onSignIn).toHaveBeenCalledExactlyOnceWith({ identifier, password: 'legacy-password' })
  await screen.findByLabelText('Authenticator code')
})

it('recovers by verified email and returns to sign-in without authenticating', async () => {
  const actions = props({ onForgotPassword: vi.fn().mockResolvedValue({ message: 'If eligible, check your email.' }), onResetPassword: vi.fn().mockResolvedValue({ signedOut: true }) })
  render(<SignInPage {...actions} />)
  fill('Email', 'owner@example.test'); fireEvent.click(screen.getByRole('button', { name: 'Forgot password?' }))
  fireEvent.click(screen.getByRole('button', { name: 'Send recovery code' }))
  await screen.findByRole('heading', { name: 'Enter recovery code' })
  fill('Recovery code', '987654'); fill('New password', 'recovered-separator-password'); fill('Confirm new password', 'recovered-separator-password')
  fireEvent.click(screen.getByRole('button', { name: 'Reset Password', exact: true }))
  await screen.findByRole('heading', { name: 'Sign in' })
  expect(actions.onResetPassword).toHaveBeenCalledWith({ code: '987654', newPassword: 'recovered-separator-password' })
  expect(actions.onAuthenticated).not.toHaveBeenCalled()
  const status = screen.getByRole('status')
  expect(status).toHaveTextContent('Password reset. Sign in with your new password.')
  expect(status.closest('.notification-banner')).toHaveAttribute('data-tone', 'success')
  expect(document.querySelector('.auth-card [role="status"]')).toBeNull()
  expect(screen.getByLabelText('Password')).toHaveValue('')
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }))
  expect(screen.queryByRole('status')).toBeNull()
})
it('retries only account loading when MFA succeeded but the following read failed', async () => {
  const actions = props({ onAuthenticated: vi.fn().mockRejectedValueOnce(new Error('Temporary outage.')).mockResolvedValueOnce() })
  render(<SignInPage {...actions} />)
  credentials(); fireEvent.click(screen.getByRole('button', { name: 'Sign In', exact: true }))
  await screen.findByLabelText('Authenticator code')
  fill('Authenticator code', '123456'); fireEvent.click(screen.getByRole('button', { name: 'Verify' }))
  await screen.findByRole('alert')
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
  await waitFor(() => expect(actions.onAuthenticated).toHaveBeenCalledTimes(2))
  expect(actions.onChallenge).toHaveBeenCalledTimes(1)
})
it('mounts the real account boundary, signs out after password change and never loads demo records', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
  window.history.replaceState({}, '', '/#dashboard')
  let signedIn = true
  const fetch = vi.fn(async (url, options) => {
    const path = new URL(url).pathname
    if (path === '/auth/policy') return jsonResponse(authPolicy)
    if (path === '/api/directory') return jsonResponse(emptyDirectory())
    if (path === '/me') return signedIn ? jsonResponse(sessionInfo()) : failure('SESSION_EXPIRED')
    if (path === '/auth/change-password') {
      expect(options.headers['X-CSRF-Token']).toBe(csrfToken)
      expect(JSON.parse(options.body)).toEqual({ currentPassword: 'old-password', newPassword: 'replacement-passphrase' })
      signedIn = false
      return jsonResponse({ passwordChanged: true, signedOut: true })
    }
    throw new Error(`Unexpected path ${path}`)
  })
  const services = createConfiguredPortalServices({ mode: 'api', baseUrl: 'https://api.example', fetchImpl: fetch })
  render(<><ActionConfirmationProvider><EditGuardProvider><App services={services} /></EditGuardProvider></ActionConfirmationProvider></>)
  await screen.findByRole('heading', { name: 'Welcome back, Owner' })
  expect(screen.queryByText('Reset Demo')).not.toBeInTheDocument()
  selectProfileAction('Change Password')
  await screen.findByLabelText('Current password')
  fill('Current password', 'old-password'); fill('New password', 'replacement-passphrase'); fill('Confirm new password', 'replacement-passphrase')
  fireEvent.click(screen.getByRole('button', { name: 'Save Password' }))
  const dialog = await screen.findByRole('dialog', { name: 'Change password?' })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm', description: 'Change Password' }))
  await screen.findByRole('heading', { name: 'Sign in' })
  expect(screen.queryByText('owner@example.test')).not.toBeInTheDocument()
})

it.each(['sign-out', 'change-password'])('preserves a replacement login and its new form after delayed %s completion', async operation => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
  window.history.replaceState({}, '', '/#dashboard')
  let token = csrfToken, finish, started, directoryReads = 0
  const entered = new Promise(resolve => { started = resolve })
  const fetch = vi.fn(async url => {
    if (url.endsWith('/auth/policy')) return jsonResponse(authPolicy)
    if (url.endsWith('/api/directory')) { directoryReads++; return jsonResponse(emptyDirectory()) }
    if (url.endsWith(`/auth/${operation}`)) { started(); return new Promise(resolve => { finish = resolve }) }
    return jsonResponse({ ...sessionInfo(), csrfToken: token })
  })
  const services = createConfiguredPortalServices({ mode: 'api', baseUrl: 'https://api.example', fetchImpl: fetch })
  render(<><ActionConfirmationProvider><EditGuardProvider><App services={services} /></EditGuardProvider></ActionConfirmationProvider></>)
  await screen.findByRole('heading', { name: 'Welcome back, Owner' })
  if (operation === 'sign-out') {
    selectProfileAction('Sign Out')
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Sign out?' })).getByRole('button', { name: 'Sign Out' }))
  } else {
    selectProfileAction('Change Password')
    fill('Current password', 'old-password'); fill('New password', 'old-replacement-passphrase'); fill('Confirm new password', 'old-replacement-passphrase')
    fireEvent.click(screen.getByRole('button', { name: 'Save Password' }))
    const dialog = await screen.findByRole('dialog', { name: 'Change password?' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm', description: 'Change Password' }))
  }
  await entered
  const reads = directoryReads
  token = 'b'.repeat(64)
  await act(async () => window.dispatchEvent(new Event('focus')))
  await waitFor(() => expect(directoryReads).toBeGreaterThan(reads))
  if (operation === 'sign-out') selectProfileAction('Change Password')
  await waitFor(() => expect(screen.getByLabelText('Current password')).toHaveValue(''))
  expect(screen.getByLabelText('Current password')).toBeEnabled()
  fill('Current password', 'new-session-password'); fill('New password', 'new-session-passphrase'); fill('Confirm new password', 'new-session-passphrase')
  await act(async () => finish(jsonResponse({ signedOut: true })))
  expect(screen.getByLabelText('Current password')).toHaveValue('new-session-password')
  expect(screen.getByLabelText('New password')).toHaveValue('new-session-passphrase')
  expect(screen.queryByRole('heading', { name: 'Sign in' })).not.toBeInTheDocument()
  expect(fetch.mock.calls.filter(([url]) => url.endsWith(`/auth/${operation}`))).toHaveLength(1)
})


it('keeps verification inline and restores correction after failure', async () => {
  let reject
  const actions = props({ onChallenge: vi.fn(() => new Promise((resolve, fail) => { reject = fail })) })
  render(<SignInPage {...actions} />)
  credentials(); fireEvent.click(screen.getByRole('button', { name: 'Sign In', exact: true }))
  const code = await screen.findByLabelText('Authenticator code')
  expect(code).toHaveAttribute('placeholder', '6-digit code')
  fill('Authenticator code', '123456')
  fireEvent.click(screen.getByRole('button', { name: 'Verify' }))
  const verifying = screen.getByRole('button', { name: 'Verifying' })
  expect(verifying).toBeDisabled()
  expect(verifying.querySelector('.saving-spinner')).toBeVisible()
  expect(code).toBeDisabled()
  expect(code).toHaveAccessibleDescription('Enter the 6-digit code from your authenticator app.')
  expect(screen.getByRole('button', { name: 'Back to sign in' })).toBeDisabled()
  expect(document.querySelector('.account-loading')).toBeNull()
  await act(async () => reject(new Error('Invalid code.')))
  expect(await screen.findByRole('alert')).toHaveTextContent('Invalid code.')
  expect(screen.getByLabelText('Authenticator code')).toHaveValue('123456')
  expect(screen.getByRole('heading', { name: 'Multi-factor authentication' })).toHaveFocus()
  expect(actions.onChallenge).toHaveBeenCalledTimes(1)
  expect(actions.onAuthenticated).not.toHaveBeenCalled()
})


it.each(['SOFTWARE_TOKEN_MFA', 'MFA_SETUP'])('resumes the original %s step after Chrome recreates the document without storing credentials', async kind => {
  const actions = props({ onSignIn: vi.fn().mockResolvedValue(challenge(kind)) })
  const original = render(<SignInPage {...actions} />)
  credentials()
  fireEvent.click(screen.getByRole('button', { name: 'Sign In', exact: true }))
  await screen.findByLabelText('Authenticator code')
  fill('Authenticator code', '987654')
  original.unmount()
  render(<SignInPage {...actions} />)
  expect(screen.getByLabelText('Authenticator code')).toHaveValue('')
  expect(screen.queryByLabelText('Authenticator setup key')).not.toBeInTheDocument()
  for (const privateValue of ['initial-password', '987654', 'owner@example.test', 'ABCDEFGHIJKLMNOP234567']) {
    expect(JSON.stringify([sessionStorage, localStorage, history.state])).not.toContain(privateValue)
  }
  fill('Authenticator code', '123456')
  fireEvent.click(screen.getByRole('button', { name: 'Verify' }))
  await waitFor(() => expect(actions.onAuthenticated).toHaveBeenCalledTimes(1))
  expect(actions.onSignIn).toHaveBeenCalledTimes(1)
  expect(actions.onChallenge.mock.calls).toEqual([[{ code: '123456' }]])
  cleanup()
  render(<SignInPage {...actions} />)
  expect(screen.getByLabelText('Password')).toHaveValue('')
})

it('honors the server deadline when Android resumes before suspended timers have run', async () => {
  vi.useFakeTimers()
  const result = challenge()
  const actions = props({ onSignIn: vi.fn().mockResolvedValue(result) })
  render(<SignInPage {...actions} />)
  credentials()
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Sign In', exact: true })))
  expect(screen.getByLabelText('Authenticator code')).toHaveValue('')
  vi.setSystemTime(new Date(result.expiresAt))
  await act(async () => window.dispatchEvent(new Event('pageshow')))
  expect(screen.getByRole('alert')).toHaveTextContent('expired')
  expect(actions.onChallenge).not.toHaveBeenCalled()
  cleanup()
  render(<SignInPage {...actions} />)
  expect(screen.getByLabelText('Password')).toHaveValue('')
})

it('preserves the installed workspace for exactly thirty minutes away, then retires an older edit without signing out', async () => {
  vi.stubGlobal('matchMedia', query => ({ matches: query === '(display-mode: standalone)', addEventListener() {}, removeEventListener() {} }))
  let hidden = false, now = Date.now()
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden)
  vi.spyOn(Date, 'now').mockImplementation(() => now)
  const identity = { ...sessionInfo(), expiresAt: new Date(now + 86400000).toISOString() }
  let valid = true
  const writes = []
  const fetch = async (url, options) => {
    if (options.method !== 'GET') writes.push(new URL(url).pathname)
    if (url.endsWith('/auth/policy')) return jsonResponse(authPolicy)
    if (url.endsWith('/api/directory')) return jsonResponse(emptyDirectory())
    if (url.endsWith('/me')) return valid ? jsonResponse(identity) : failure('SESSION_EXPIRED')
    throw new Error('Unexpected authentication or domain write')
  }
  const services = createConfiguredPortalServices({ mode: 'api', baseUrl: 'https://api.example', fetchImpl: fetch })
  history.replaceState(null, '', '/#/change-password')
  render(<><ActionConfirmationProvider><EditGuardProvider><App services={services} /></EditGuardProvider></ActionConfirmationProvider></>)
  const current = await screen.findByLabelText('Current password')
  fill('Current password', 'unsaved-edit')
  const visibility = async value => {
    hidden = value
    await act(async () => document.dispatchEvent(new Event('visibilitychange')))
  }
  await visibility(true)
  now += 1799999
  await act(async () => window.dispatchEvent(new Event('pagehide')))
  now += 1
  await visibility(false)
  await act(async () => window.dispatchEvent(new Event('pageshow')))
  expect(screen.getByLabelText('Current password')).toBe(current)
  expect(current).toHaveValue('unsaved-edit')
  expect(location.hash).toBe('#/change-password')
  await visibility(true)
  now += 1800001
  await visibility(false)
  await screen.findByRole('heading', { name: 'Welcome back, Owner' })
  expect(location.hash).toBe('#/dashboard')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.queryByLabelText('Current password')).not.toBeInTheDocument()
  valid = false
  await act(async () => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })))
  await screen.findByRole('heading', { name: 'Sign in', exact: true })
  expect(writes).toEqual([])
})


it('resumes account checks after leaving an MFA prompt and respects an early server expiry after recreation', async () => {
  let signedIn = false
  const writes = []
  const fetch = async (url, options) => {
    const path = new URL(url).pathname
    if (options.method === 'POST') writes.push(path)
    if (path === '/auth/policy') return jsonResponse(authPolicy)
    if (path === '/me') return signedIn ? jsonResponse(sessionInfo()) : failure('SESSION_EXPIRED')
    if (path === '/api/directory') return jsonResponse(emptyDirectory())
    if (path === '/auth/sign-in') return jsonResponse(challenge())
    if (path === '/auth/challenge') return failure('SESSION_EXPIRED')
    throw new Error('Unexpected request')
  }
  const show = () => {
    const services = createConfiguredPortalServices({ mode: 'api', baseUrl: 'https://api.example', fetchImpl: fetch })
    return render(<><ActionConfirmationProvider><EditGuardProvider><App services={services} /></EditGuardProvider></ActionConfirmationProvider></>)
  }
  history.replaceState(null, '', '/#/dashboard')
  const first = show()
  await screen.findByLabelText('Email')
  credentials(); fireEvent.click(screen.getByRole('button', { name: 'Sign In', exact: true }))
  await screen.findByLabelText('Authenticator code')
  first.unmount()
  const recreated = show()
  const restored = await screen.findByLabelText('Authenticator code')
  fireEvent.change(restored, { target: { value: '123456' } })
  fireEvent.click(screen.getByRole('button', { name: 'Verify' }))
  await screen.findByLabelText('Password')
  expect(screen.queryByLabelText('Authenticator code')).not.toBeInTheDocument()
  recreated.unmount()
  show()
  await screen.findByLabelText('Password')
  credentials(); fireEvent.click(screen.getByRole('button', { name: 'Sign In', exact: true }))
  await screen.findByLabelText('Authenticator code')
  fireEvent.click(screen.getByRole('button', { name: 'Back to sign in' }))
  expect(screen.getByLabelText('Password')).toHaveValue('')
  signedIn = true // Another tab has now completed its own login.
  await act(async () => window.dispatchEvent(new Event('focus')))
  await screen.findByRole('heading', { name: 'Welcome back, Owner' })
  expect(writes).toEqual(['/auth/sign-in', '/auth/challenge', '/auth/sign-in'])
})


it('returns a recreated PWA to the dashboard after a hidden navigation replaced its history entry', async () => {
  vi.stubGlobal('matchMedia', query => ({ matches: query === '(display-mode: standalone)', addEventListener() {}, removeEventListener() {} }))
  let now = Date.now(), hidden = false
  vi.spyOn(Date, 'now').mockImplementation(() => now)
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden)
  const fetch = async url => {
    if (url.endsWith('/auth/policy')) return jsonResponse(authPolicy)
    if (url.endsWith('/api/directory')) return jsonResponse(emptyDirectory())
    if (url.endsWith('/api/owner-profile')) return jsonResponse(ownerProfile)
    return jsonResponse(sessionInfo())
  }
  const show = () => {
    const services = createConfiguredPortalServices({ mode: 'api', baseUrl: 'https://api.example', fetchImpl: fetch })
    return render(<><ActionConfirmationProvider><EditGuardProvider><App services={services} /></EditGuardProvider></ActionConfirmationProvider></>)
  }
  history.replaceState(null, '', '/#/account')
  const original = show()
  await screen.findByRole('heading', { name: ownerProfile.name })
  expect(screen.getByText(ownerProfile.email)).toBeVisible()
  hidden = true
  await act(async () => document.dispatchEvent(new Event('visibilitychange')))
  // A pending route transition can finish before Android discards the hidden document.
  history.replaceState(null, '', '/#/change-password')
  original.unmount()
  now += 1800001
  hidden = false
  show()
  await screen.findByRole('heading', { name: 'Welcome back, Owner' })
  expect(location.hash).toBe('#/dashboard')
  expect(screen.queryByLabelText('Current password')).not.toBeInTheDocument()
})

it('rejects overlong credentials and pasted codes without truncating them or rewriting a legacy password', async () => {
  const actions = props()
  render(<SignInPage {...actions} />)
  const submit = label => fireEvent.submit(screen.getByLabelText(label).closest('form'))
  const password = ' Legacy password '
  fill('Email', 'a'.repeat(320) + '@example.test'); fill('Password', password); submit('Password')
  expect(screen.getByRole('alert')).toHaveTextContent('Enter a valid email address.')
  fill('Email', 'owner@legacy'); fill('Password', '🌱'.repeat(257)); submit('Password')
  expect(actions.onSignIn).not.toHaveBeenCalled()
  fill('Password', password); submit('Password')
  await screen.findByLabelText('Authenticator code')
  expect(actions.onSignIn).toHaveBeenCalledExactlyOnceWith({ identifier: 'owner@legacy', password })
  for (const code of ['1234567', '123 45', '12345A', '１２３４５６']) {
    fill('Authenticator code', code); submit('Authenticator code')
    expect(screen.getByLabelText('Authenticator code')).toHaveValue(code)
    expect(screen.getByRole('alert')).toHaveTextContent('six-digit authenticator code')
  }
  expect(actions.onChallenge).not.toHaveBeenCalled()
})
