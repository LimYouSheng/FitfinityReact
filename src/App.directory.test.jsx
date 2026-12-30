import { PORTAL_NAVIGATION } from './hooks/usePortalData.js'
import { PortalDataProvider } from './components/PortalDataProvider.jsx'
import usePortalData from './hooks/usePortalData.js'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import App from './App.jsx'
import AppUpdateGate from './components/AppUpdateGate.jsx'
import { ActionConfirmationProvider } from './components/ActionConfirmationProvider.jsx'
import { EditGuardProvider } from './components/EditGuardProvider.jsx'
import { NotificationProvider } from './components/NotificationProvider.jsx'
import { createConfiguredPortalServices } from './services/defaultPortalServices.js'
import { authPolicy, failure, jsonResponse, ownerProfile, sessionInfo } from './test/api.js'
import { portalContextData, directoryData, directoryId, onboardingPolicy } from './test/directory.js'
import { trainerDeactivationReview } from './test/trainerDeactivation.js'

beforeEach(() => { vi.spyOn(window, 'scrollTo').mockImplementation(() => {}) })
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals() })
function show(route = 'dashboard', data = directoryData(), authentication = {}) {
  window.history.replaceState({}, '', `/#${route}`)
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
  const state = { data, unavailable: false, signedIn: true, ...authentication }
  const fetchImpl = vi.fn(async (url, options) => {
    if (state.stalled && url.endsWith(state.stalled)) {
      return new Promise((_, reject) => options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true }))
    }
    if (state.outage) return state.outage()
    if (state.networkDown) throw new TypeError('Network unavailable')
    const path = new URL(url, 'https://api.example').pathname
    if (path === '/api/messages' && state.data.personalMessages) return jsonResponse([])
    if (path.endsWith('/deactivation-review') && state.data.trainerDeactivationWrites) return jsonResponse(trainerDeactivationReview())
    if (path === '/auth/policy') return jsonResponse(authPolicy)
    if (path === '/auth/refresh') { state.accessExpired = false; return jsonResponse({ refreshed: true }) }
    if (path === '/me' && state.accessExpired) return failure('TOKEN_EXPIRED')
    if (path === '/me' && state.afterUnlock && state.dailyMfa?.state === 'ready') await state.afterUnlock
    if (path === `/api/clients/${directoryId(7)}/progress` && state.data.sessionOutcomeWrites) return jsonResponse({ clientId: directoryId(7), exercises: [] })
    if (path.endsWith('/notes') && state.notesRead) return state.notesRead
    if (path === '/api/exercise-library' && state.libraryRead) return state.libraryRead
    if (path === '/api/directory' && state.changeBinding) { state.csrfToken = 'b'.repeat(64); state.changeBinding = state.keepRejecting; return failure('CSRF_REJECTED', 403) }
    if (path === '/api/directory' && state.csrfToken) expect(new Headers(options.headers).get('X-CSRF-Token')).toBe(state.csrfToken)
    if (path === '/api/directory') return state.unavailable ? failure('service_unavailable', 503) : jsonResponse(state.data)
    if (path === '/auth/sign-out') { state.signedIn = false; return jsonResponse({ signedOut: true }) }
    if (path === '/auth/daily-mfa/verify') { state.dailyMfa = { state: 'ready', serverTime: new Date().toISOString(), nextCheckAt: new Date(Date.now() + 86400000).toISOString() }; return jsonResponse({ verifiedAt: new Date().toISOString() }) }
    if (path === '/me' || path === '/auth/session') return state.signedIn ? jsonResponse({ ...sessionInfo(), ...(state.actor ? { user: state.actor } : {}), ...(state.csrfToken ? { csrfToken: state.csrfToken } : {}), ...(state.expiresAt ? { expiresAt: state.expiresAt } : {}), ...(state.dailyMfa ? { dailyMfa: state.dailyMfa } : {}) }) : failure('SESSION_EXPIRED')
    throw new Error(`Unexpected path ${path}`)
  })
  state.fetch = fetchImpl
  const services = createConfiguredPortalServices({ mode: 'api', baseUrl: 'https://api.example', fetchImpl })
  render(<NotificationProvider><ActionConfirmationProvider><EditGuardProvider><AppUpdateGate enabled={Boolean(authentication.updates)}><App services={services} /></AppUpdateGate></EditGuardProvider></ActionConfirmationProvider></NotificationProvider>)
  return state
}
function tab(label) {
  const menu = document.querySelector('details.profile-menu')
  menu?.setAttribute('open', '')
  fireEvent.click(within(menu).getByRole('button', { name: label, exact: true }))
}
it.each([[true, false], [true, true], [false, true], [false, false]])(
  'Trainer dashboard uses client permission %s independently of package permission %s',
  async (addClient, managePackages) => {
    const data = directoryData()
    const [trainer] = data.trainers
    const actor = { id: data.viewerId, role: 'trainer', trainerId: trainer.id, name: trainer.name, email: trainer.email }
    Object.assign(trainer, { can_add_client: addClient, can_manage_packages: managePackages })
    Object.assign(data, { clientCreation: true, clientOnboardingPolicy: onboardingPolicy, clients: [], packages: [] })
    show('dashboard', data, { actor })

    const header = within(await screen.findByRole('group', { name: 'Trainer Dashboard' }))
    expect(header.queryByRole('button', { name: 'Add Trainer' })).toBeNull()
    const button = header.queryByRole('button', { name: 'Add Client' })
    if (!addClient) {
      expect(button).toBeNull()
      return
    }
    expect(button).toBeVisible()
    fireEvent.click(button)
    const form = within(await screen.findByRole('dialog', { name: 'Add Client' }))
    expect(!!form.queryByRole('checkbox', { name: 'Add package now' })).toBe(managePackages)
  }
)

it.each([true, false])('recovers the cold-open connection loader without navigation (browser online: %s)', async online => {
  const network = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(online)
  vi.useFakeTimers()
  const state = show('clients', directoryData(), { networkDown: true })
  await act(async () => { await vi.advanceTimersByTimeAsync(0) })
  expect(document.querySelector('.loading-caption')).toHaveTextContent('Checking your connection…')
  expect(document.querySelector('.loading-indicator svg')).toBeInTheDocument()
  expect(document.querySelector('.resource-loading')).toBeNull()
  expect(screen.queryByText('Lifting the weights...')).not.toBeInTheDocument()
  const calls = state.fetch.mock.calls.length
  await act(async () => { window.dispatchEvent(new Event('focus')) })
  expect(state.fetch).toHaveBeenCalledTimes(calls)
  if (online) {
    state.networkDown = false
    // Wi-Fi can remain connected throughout a loss of Internet access.
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
  } else {
    await act(async () => { await vi.advanceTimersByTimeAsync(29999) })
    expect(state.fetch).toHaveBeenCalledTimes(calls)
    await act(async () => { await vi.advanceTimersByTimeAsync(1) })
    expect(state.fetch).toHaveBeenCalledTimes(calls + 1)
    state.networkDown = false
    network.mockReturnValue(true)
    await act(async () => {
      window.dispatchEvent(new Event('online'))
      window.dispatchEvent(new Event('online'))
    })
  }
  fireEvent.click(screen.getByRole('button', { name: 'List filters' }))
  expect(screen.getByRole('textbox', { name: /search client/i })).toBeVisible()
  expect(document.querySelector('.account-loading')).toBeNull()
  expect(state.fetch.mock.calls.filter(([url]) => url.endsWith('/me'))).toHaveLength(1)
  expect(state.fetch.mock.calls.some(([, init]) => init.method === 'POST')).toBe(false)
})

it('recovers a missed online event while the browser still reports offline', async () => {
  vi.useFakeTimers()
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  const state = show('clients', directoryData(), { networkDown: true })
  await act(async () => { await vi.advanceTimersByTimeAsync(0) })
  state.networkDown = false
  await act(async () => { await vi.advanceTimersByTimeAsync(30000) })
  expect(screen.getByRole('button', { name: 'List filters' })).toBeVisible()
  const calls = state.fetch.mock.calls.length
  await act(async () => { await vi.advanceTimersByTimeAsync(60000) })
  expect(state.fetch).toHaveBeenCalledTimes(calls)
  expect(state.fetch.mock.calls.every(([, init]) => init.method === 'GET')).toBe(true)
})

it.each(['/auth/policy', '/me', '/api/directory'])('aborts stalled %s and reconnects without a second overlapping read', async stalled => {
  vi.useFakeTimers()
  const state = show('clients', directoryData(), { stalled })
  await act(async () => { await vi.advanceTimersByTimeAsync(14999) })
  const requests = () => state.fetch.mock.calls.filter(([url]) => url.endsWith(stalled))
  expect(requests()).toHaveLength(1)
  expect(requests()[0][1].signal.aborted).toBe(false)
  await act(async () => { await vi.advanceTimersByTimeAsync(1) })
  expect(requests()[0][1].signal.aborted).toBe(true)
  expect(document.querySelector('.loading-caption')).toHaveTextContent('Checking your connection…')
  state.stalled = null
  await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
  expect(screen.getByRole('button', { name: 'List filters' })).toBeVisible()
  expect(requests()).toHaveLength(2)
  expect(state.fetch.mock.calls.every(([, init]) => init.method === 'GET')).toBe(true)
})

it('waits while hidden, retries an early online signal and stops after reaching sign in', async () => {
  vi.useFakeTimers()
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  const state = show('clients', directoryData(), { networkDown: true, signedIn: false })
  await act(async () => { await vi.advanceTimersByTimeAsync(0) })
  const calls = state.fetch.mock.calls.length
  hidden.mockReturnValue(true)
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'))
    window.dispatchEvent(new Event('online'))
    await vi.advanceTimersByTimeAsync(60000)
  })
  expect(state.fetch).toHaveBeenCalledTimes(calls)
  hidden.mockReturnValue(false)
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
  expect(state.fetch).toHaveBeenCalledTimes(calls + 1)
  state.networkDown = false
  await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
  expect(screen.getByRole('button', { name: 'Sign In', exact: true })).toBeEnabled()
  const recovered = state.fetch.mock.calls.length
  await act(async () => {
    window.dispatchEvent(new Event('online'))
    await vi.advanceTimersByTimeAsync(60000)
  })
  expect(state.fetch).toHaveBeenCalledTimes(recovered)
})

it('does not replace an already-open page with the connection entry loader', async () => {
  show('clients')
  fireEvent.click(await screen.findByRole('button', { name: 'List filters' }))
  const search = await screen.findByRole('textbox', { name: /search client/i })
  fireEvent.change(search, { target: { value: 'Amanda' } })
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  await act(async () => { window.dispatchEvent(new Event('offline')) })
  expect(search).toBeVisible()
  expect(search).toHaveValue('Amanda')
  expect(document.querySelector('.account-loading,.loading-indicator')).toBeNull()
})

it.each(['online', 'return'])('rechecks the open client after %s without navigation or a write', async event => {
  const network = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true)
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  const state = show(`clients/${directoryId(7)}`)
  await screen.findByRole('heading', { name: 'API Client' })
  if (event === 'return') {
    hidden.mockReturnValue(true)
    fireEvent(document, new Event('visibilitychange'))
  }
  network.mockReturnValue(false)
  fireEvent(window, new Event('offline'))
  expect(screen.getByRole('status', { name: 'No connection' })).toBeVisible()
  state.data.clients[0].name = 'Updated Client'
  const reads = () => state.fetch.mock.calls.filter(([url]) => url.endsWith('/api/directory')).length
  const before = reads()
  network.mockReturnValue(true)
  await act(async () => { window.dispatchEvent(new Event('online')) })
  if (event === 'return') {
    expect(reads()).toBe(before)
    hidden.mockReturnValue(false)
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
      window.dispatchEvent(new Event('focus'))
    })
  }
  expect(reads()).toBe(before + 1)
  expect(screen.getByRole('heading', { name: 'Updated Client' })).toBeVisible()
  expect(screen.queryByRole('status', { name: 'No connection' })).toBeNull()
  expect(state.fetch.mock.calls.some(([, options]) => options.method === 'POST')).toBe(false)
})

it.each([false, true])('rechecks a cached Trainer edit after a short absence (earlier check outstanding: %s)', async interrupted => {
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  const identity = { ...sessionInfo(), readCaching: true, user: { ...sessionInfo().user, role: 'admin' } }
  const value = { ...directoryData(), clients: [], packages: [], trainerPersonalWrites: true, personalMessages: true,
    trainerProfilePolicy: { defaultCountryCode: '+65', trainerTypes: ['Strength & Conditioning', 'Personal Trainer'] } }
  const [trainer] = value.trainers
  delete trainer.peak_rate_cents
  delete trainer.off_peak_rate_cents
  trainer.trainer_type = 'Personal Trainer'
  let blocked = false, hold = false, release
  const context = vi.fn(() => {
    const response = jsonResponse({ ...portalContextData(identity, value), blockedActions: blocked ? ['trainerCreation', 'trainerDetails'] : [] })
    return hold ? new Promise(resolve => { release = () => resolve(response) }) : response
  })
  const calls = []
  const fetchImpl = async (url, request) => {
    const { pathname, searchParams } = new URL(url)
    calls.push([pathname, request.method])
    if (pathname === '/auth/policy') return jsonResponse(authPolicy)
    if (pathname === '/me') return jsonResponse(identity)
    // Unrelated speculative page preparation must not gate the open profile.
    if (pathname === '/api/portal/sessions') return new Promise(() => {})
    if (pathname === '/api/portal/alerts') return jsonResponse({ live: false, cursor: 'after', messages: [], publicKey: null, bindings: [] })
    if (pathname === '/api/portal/context') return context()
    if (pathname === '/api/portal/summary') return jsonResponse({ identity, unread: 0, renewalCount: 0, approvalCount: 0, renewals: [] })
    if (pathname === '/api/portal/view') return jsonResponse({ identity, view: 'calendar', subject: null, start: searchParams.get('start'), end: searchParams.get('end'),
      scope: null, unchanged: false, revision: 'a'.repeat(64), value: { viewerId: identity.user.id, sessions: [], clients: [], trainers: [], purchases: [] } })
    if (pathname === '/api/portal/directory') {
      const authority = (blocked ? 'b' : 'a').repeat(64)
      return jsonResponse({ identity, resource: 'trainers', subject: trainer.id, page: 1, pageCount: 1, total: 1, query: '', status: 'all', kind: '', gender: '', trainer: null,
        trainerChoices: [], typeChoices: [], revision: authority, unchanged: false, value,
        scope: { authority, coachingNotes: false, personalWrite: !blocked, personalNameWrite: !blocked, ownAvailability: false, rates: false } })
    }
    throw new Error('Unexpected request ' + pathname)
  }
  const services = createConfiguredPortalServices({ mode: 'api', baseUrl: 'https://api.example', fetchImpl })
  window.history.replaceState({}, '', '/#trainers/' + trainer.id)
  render(<NotificationProvider><ActionConfirmationProvider><EditGuardProvider><App services={services} /></EditGuardProvider></ActionConfirmationProvider></NotificationProvider>)
  const panel = within((await screen.findByRole('heading', { name: 'General Information' })).closest('section'))
  await waitFor(() => expect(panel.getByRole('button', { name: 'Edit' })).toBeEnabled())
  // A quick return while simply viewing should only check identity.
  const flashes = []
  const observer = new MutationObserver(changes => {
    const labels = '.account-loading,.resource-loading-bar,.resource-spinner,.loading-indicator,.saving-spinner,.resource-loading,.page-loading-overlay'
    for (const change of changes) for (const node of change.addedNodes) {
      if (node.matches?.(labels) || node.querySelector?.(labels)) flashes.push(node.nodeName)
    }
  })
  observer.observe(document.body, { childList: true, subtree: true })
  const initialReads = calls.length
  hidden.mockReturnValue(true)
  fireEvent(document, new Event('visibilitychange'))
  hidden.mockReturnValue(false)
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'))
    window.dispatchEvent(new Event('focus'))
  })
  expect(calls.slice(initialReads).filter(([path]) => path !== '/api/portal/alerts')).toEqual([['/me', 'GET']])
  fireEvent.click(panel.getByRole('button', { name: 'Edit' }))
  const field = screen.getByLabelText('Qualification 1')
  const pristine = context.mock.calls.length
  hidden.mockReturnValue(true)
  fireEvent(document, new Event('visibilitychange'))
  hidden.mockReturnValue(false)
  await act(async () => document.dispatchEvent(new Event('visibilitychange')))
  expect(context).toHaveBeenCalledTimes(pristine + 1)
  expect(screen.getByLabelText('Qualification 1')).toBe(field)
  fireEvent.change(field, { target: { value: 'Unsaved' } })
  expect(panel.getByRole('button', { name: 'Save' })).toBeEnabled()
  if (interrupted) {
    hold = true
    hidden.mockReturnValue(true)
    fireEvent(document, new Event('visibilitychange'))
    hidden.mockReturnValue(false)
    await act(async () => document.dispatchEvent(new Event('visibilitychange')))
    expect(release).toBeTypeOf('function')
    hold = false
  }
  hidden.mockReturnValue(true)
  fireEvent(document, new Event('visibilitychange'))
  blocked = true
  const before = context.mock.calls.length
  hidden.mockReturnValue(false)
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'))
    window.dispatchEvent(new Event('focus'))
  })
  if (interrupted) await act(async () => release())
  expect(context).toHaveBeenCalledTimes(before + 1)
  expect(screen.getByLabelText('Qualification 1')).toBe(field)
  expect(field).toHaveValue('Unsaved')
  expect(field).toBeDisabled()
  expect(panel.queryByRole('button', { name: 'Save' })).toBeNull()
  observer.disconnect()
  expect(flashes).toEqual([])
  expect(calls.filter(([, method]) => method !== 'GET')).toEqual([])
})

it('warns about unsaved replacement choices before signing out from daily MFA', async () => {
  const record = trainerDeactivationReview()
  const state = show(`trainers/${record.id}`, { ...directoryData(), personalMessages: true, trainerDeactivationWrites: true })
  await waitFor(() => expect(document.querySelector('main.content .profile-identity-card h1')).toHaveTextContent(record.name))
  const menu = document.querySelector('.profile-menu')
  fireEvent.click(menu.querySelector('summary'))
  fireEvent.click(within(menu).getByRole('button', { name: 'Deactivate Trainer', exact: true }))
  const dialog = await screen.findByRole('dialog', { name: `Deactivate ${record.name}?` })
  const choice = await within(dialog).findByLabelText('Reassign API Client')
  fireEvent.change(choice, { target: { value: record.sessions[0].choices[0].id } })
  await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Deactivate Trainer' })).toBeEnabled())
  state.dailyMfa = { state: 'locked', serverTime: new Date().toISOString(), nextCheckAt: new Date(Date.now() - 1000).toISOString() }
  await act(async () => { window.dispatchEvent(new Event('focus')) })
  const lock = await screen.findByRole('dialog', { name: 'Unlock your account' })
  fireEvent.click(within(lock).getByRole('button', { name: 'Sign out' }))
  const confirm = await screen.findByRole('dialog', { name: 'Sign out?' })
  expect(confirm).toHaveTextContent('Signing out will discard your unsaved changes.')
  fireEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }))
  expect(choice).toHaveValue(record.sessions[0].choices[0].id)
  expect(state.fetch.mock.calls.filter(([url, options]) => options.method === 'POST' && !url.endsWith('-review'))).toHaveLength(0)
})

it('locks the mounted page on daily MFA and resumes the same search without replaying writes', async () => {
  const active = {}
  const reg = Object.assign(new EventTarget(), { scope: location.origin + '/', active, update: vi.fn().mockResolvedValue(undefined) })
  const workers = Object.assign(new EventTarget(), { controller: active, getRegistration: async () => reg })
  vi.stubGlobal('navigator', { serviceWorker: workers, onLine: true, userAgent: navigator.userAgent })
  const state = show('clients', directoryData(), { updates: true })
  let releaseCheck
  fireEvent.click(await screen.findByRole('button', { name: 'List filters' }))
  const search = await screen.findByRole('textbox', { name: /search client/i })
  fireEvent.change(search, { target: { value: 'Amanda' } })
  expect(reg.update).toHaveBeenCalledOnce()
  reg.update.mockImplementationOnce(() => new Promise(resolve => { releaseCheck = resolve }))
  state.dailyMfa = { state: 'locked', serverTime: new Date().toISOString(), nextCheckAt: new Date(Date.now() - 1000).toISOString() }
  const before = state.fetch.mock.calls.length
  await act(async () => { window.dispatchEvent(new Event('focus')) })
  await waitFor(() => expect(reg.update).toHaveBeenCalledTimes(2))
  expect(search).not.toBeVisible()
  expect(search.closest('[inert]')).not.toBeNull()
  expect(screen.queryByLabelText('Authenticator code')).toBeNull()
  expect(screen.getByText('Lifting the weights...')).toBeVisible()
  await act(async () => releaseCheck())
  const lock = await screen.findByRole('dialog', { name: 'Unlock your account' })
  expect(search).not.toBeVisible()
  expect(search.closest('[inert]')).not.toBeNull()
  expect(search).toHaveValue('Amanda')
  expect(state.fetch.mock.calls.slice(before).filter(([url]) => url.includes('/api/'))).toHaveLength(0)
  let resume
  state.afterUnlock = new Promise(resolve => { resume = resolve })
  fireEvent.change(within(lock).getByLabelText('Authenticator code'), { target: { value: '123456' } })
  fireEvent.click(within(lock).getByRole('button', { name: 'Verify' }))
  await waitFor(() => expect(within(lock).queryByLabelText('Authenticator code')).toBeNull())
  expect(lock).toBeVisible()
  expect(within(lock).getByRole('button', { name: 'Verifying' })).toBeDisabled()
  expect(screen.queryByText('Lifting the weights...')).toBeNull()
  await act(async () => resume())
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Unlock your account' })).not.toBeInTheDocument())
  expect(screen.getByRole('textbox', { name: /search client/i })).toBe(search)
  expect(search).toHaveValue('Amanda')
  const writes = state.fetch.mock.calls.filter(([, options]) => options.method === 'POST')
  expect(writes.map(([url]) => new URL(url).pathname)).toEqual(['/auth/daily-mfa/verify'])
})

it('renews an expired access token on return, then discards Add Trainer without signing out', async () => {
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  const data = directoryData()
  data.trainerCreation = true
  data.personalMessages = true
  data.trainerProfilePolicy = { defaultCountryCode: '+65', trainerTypes: ['Strength & Conditioning', 'Personal Trainer'] }
  data.trainerOnboardingPolicy = {
    availability: { from: '18:00', to: '19:00' }, trainerRates: { peak: 80, offPeak: 55 },
    approvalDefaults: { availability: true, sessionTime: true, trainerReassignment: true, fixedWeeklySchedule: true },
  }
  const state = show('trainers', data)
  const add = () => screen.getByRole('button', { name: 'Add Trainer' })
  await screen.findByRole('button', { name: 'Add Trainer' })
  hidden.mockReturnValue(true)
  fireEvent(document, new Event('visibilitychange'))
  state.accessExpired = true
  hidden.mockReturnValue(false)
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'))
    window.dispatchEvent(new Event('focus'))
  })
  fireEvent.click(add())
  const dialog = within(await screen.findByRole('dialog', { name: 'Add Trainer' }))
  fireEvent.change(dialog.getByLabelText('Trainer name'), { target: { value: 'Test Coach' } })
  fireEvent.click(dialog.getByRole('button', { name: 'Close dialog' }))
  const prompt = within(await screen.findByRole('dialog', { name: 'Leave without saving?' }))
  fireEvent.click(prompt.getByRole('button', { name: 'Leave' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(add()).toBeEnabled()
  const routes = state.fetch.mock.calls.map(([url]) => new URL(url).pathname)
  expect(routes.filter(route => route === '/auth/refresh')).toHaveLength(1)
  expect(routes).not.toContain('/auth/sign-out')
})

it.each(['ready', 'locked'])('preserves a persistent %s session when returning from the authenticator with an expired access token', async mode => {
  let hidden = false
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden)
  const now = Date.now()
  const state = show('clients', directoryData(), {
    expiresAt: new Date(now + 3650 * 86400000).toISOString(),
    dailyMfa: { state: mode, serverTime: new Date(now).toISOString(), nextCheckAt: new Date(now + (mode === 'ready' ? 86400000 : -1000)).toISOString() },
  })
  const label = mode === 'locked' ? 'Unlock your account' : null
  if (label) await screen.findByRole('dialog', { name: label })
  else {
    fireEvent.click(await screen.findByRole('button', { name: 'List filters' }))
    await screen.findByRole('textbox', { name: /search client/i })
  }
  const prompt = label ? screen.getByLabelText('Authenticator code') : null
  if (prompt) fireEvent.change(prompt, { target: { value: '123' } })
  const before = state.fetch.mock.calls.length
  hidden = true
  await act(async () => document.dispatchEvent(new Event('visibilitychange')))
  state.accessExpired = true
  hidden = false
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'))
    window.dispatchEvent(new Event('focus'))
  })
  await waitFor(() => expect(state.accessExpired).toBe(false))
  expect(screen.queryByLabelText('Password')).not.toBeInTheDocument()
  if (prompt) {
    expect(screen.getByLabelText('Authenticator code')).toBe(prompt)
    expect(prompt).toHaveValue('123')
    expect(screen.getByRole('dialog', { name: label })).toBeVisible()
  } else expect(screen.getByRole('textbox', { name: /search client/i })).toBeVisible()
  const calls = state.fetch.mock.calls.slice(before)
  expect(calls.filter(([, options]) => options.method === 'POST').map(([url]) => new URL(url).pathname)).toEqual(['/auth/refresh'])
  if (label) expect(calls.filter(([url]) => new URL(url).pathname.startsWith('/api/'))).toHaveLength(0)
})

it('locks on the server-relative daily deadline without a refresh or losing the page', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'Date'] })
  const state = show('clients', directoryData(), { dailyMfa: { state: 'ready', serverTime: '2026-01-01T00:00:00Z', nextCheckAt: '2026-01-01T00:00:05Z' } })
  await act(async () => {})
  fireEvent.click(screen.getByRole('button', { name: 'List filters' }))
  const search = screen.getByRole('textbox', { name: /search client/i })
  state.fetch.mockClear()
  await act(async () => { await vi.advanceTimersByTimeAsync(4999) })
  expect(search).toBeVisible()
  await act(async () => { await vi.advanceTimersByTimeAsync(1) })
  expect(screen.getByRole('dialog', { name: 'Unlock your account' })).toBeVisible()
  expect(search).not.toBeVisible()
  expect(state.fetch).not.toHaveBeenCalled()
})

it('does not immediately expire a session beyond the browser timer maximum', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'Date'] })
  const state = show('clients', directoryData(), { expiresAt: new Date(Date.now() + 3650 * 86400000).toISOString() })
  await act(async () => {})
  state.fetch.mockClear()
  await act(async () => { await vi.advanceTimersByTimeAsync(60000) })
  fireEvent.click(screen.getByRole('button', { name: 'List filters' }))
  expect(screen.getByRole('textbox', { name: /search client/i })).toBeVisible()
  expect(state.fetch).not.toHaveBeenCalled()
  expect(screen.queryByText('Your session has expired. Please sign in again.')).not.toBeInTheDocument()
})
it('shows real client/package details through existing pages and preserves Back navigation', async () => {
  show()
  await screen.findByRole('heading', { name: 'Welcome back, Owner' })
  fireEvent.click(screen.getByRole('button', { name: 'Open navigation' }))
  const navigation = within(screen.getByRole('navigation', { name: 'Portal navigation' }))
  fireEvent.click(navigation.getByRole('button', { name: 'Operations section' }))
  fireEvent.click(navigation.getByRole('button', { name: 'Clients' }))
  await screen.findByRole('heading', { name: 'Clients', exact: true })
  expect(screen.queryByRole('button', { name: 'Add Client' })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'View API Client' }))
  await screen.findByRole('heading', { name: 'General Information' })
  expect(screen.getByText('client@fixture.test')).toBeVisible()
  expect(screen.queryByRole('heading', { name: 'Health & Assessments' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Edit', exact: true })).not.toBeInTheDocument()
  tab('Package')
  expect(screen.getByText('Purchased Twelve')).toBeVisible()
  expect(screen.getByRole('progressbar', { name: 'Sessions completed' })).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Add Package' })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Back', exact: true }))
  await screen.findByRole('heading', { name: 'Clients', exact: true })
})
it('shows real trainer availability and template details without enabling mutations', async () => {
  const legacy = directoryData(); delete legacy.packagePolicy
  show(`trainers/${directoryId(1)}`, legacy)
  await screen.findByRole('heading', { name: 'API Trainer' })
  expect(screen.getByText('$80 / session')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Edit', exact: true })).not.toBeInTheDocument()
  tab('Availability')
  expect(screen.getByText('10:00 – 11:00')).toBeVisible()
  await act(async () => { window.location.hash = `packages/${directoryId(5)}` })
  await screen.findByRole('heading', { name: 'Current Template' })
  expect(screen.getByText('180 days')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Edit Package' })).not.toBeInTheDocument()
})
it('retains the visible profile on a failed read and clears it on confirmed session expiry', async () => {
  const raw = directoryData(); raw.clients[0].purchases = []
  const state = show(`clients/${directoryId(7)}`, raw)
  await screen.findByRole('heading', { name: 'API Client' })
  tab('Package')
  expect(screen.getByText('No current packages.')).toBeVisible()
  state.unavailable = true
  await act(async () => { window.dispatchEvent(new Event('focus')) })
  expect(screen.getByRole('heading', { name: 'API Client' })).toBeVisible()
  expect(screen.getByText('No current packages.')).toBeVisible()
  expect(screen.queryByRole('button', { name: /Retry/ })).not.toBeInTheDocument()
  state.unavailable = false
  window.dispatchEvent(new CustomEvent(PORTAL_NAVIGATION, { detail: { path: location.hash } }))
  await act(async () => {})
  expect(screen.queryByRole('button', { name: 'Retry loading' })).not.toBeInTheDocument()
  state.signedIn = false
  await act(async () => { window.dispatchEvent(new Event('focus')) })
  expect(screen.queryByText('API Client')).not.toBeInTheDocument()
})
it('rejects a direct route to an unavailable write workflow', async () => {
  show('clients/new')
  await screen.findByText('This workflow is not available yet.')
  expect(screen.queryByRole('button', { name: 'Save Client' })).not.toBeInTheDocument()
})

it.each([[true, 'Visible'], [false, 'Hidden']])('renders API public_profile=%s using the canonical visibility value', async (visible, expected) => {
  const raw = directoryData(); raw.trainers[0].public_profile = visible
  show(`trainers/${directoryId(1)}`, raw)
  await screen.findByRole('heading', { name: 'API Trainer' })
  const label = screen.getByText('Public profile', { selector: '.info-row span' })
  expect(label.parentElement.querySelector('strong')).toHaveTextContent(expected)
})

it('allows persisted progress routes only with outcome capability and keeps exports unavailable', async () => {
  const data = directoryData(); data.sessionOutcomeWrites = true
  show(`clients/${directoryId(7)}/progress`, data)
  expect(await screen.findByRole('heading', { name: 'Progress' })).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Download Progress Report PDF' })).toBeNull()
  cleanup()
  show(`clients/${directoryId(7)}/progress`)
  expect(await screen.findByText('This workflow is not available yet.')).toBeVisible()
})


it('ignores unrelated storage and clock ticks but retires private content at the issued absolute expiry', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'Date'] })
  const state = show(`clients/${directoryId(7)}`)
  await act(async () => {})
  expect(screen.getByRole('heading', { name: 'API Client' })).toBeVisible()
  state.fetch.mockClear()
  await act(async () => {
    window.dispatchEvent(new StorageEvent('storage', { key: 'fitfinity-theme', newValue: 'light' }))
    await vi.advanceTimersByTimeAsync(30000)
  })
  expect(state.fetch).not.toHaveBeenCalled()
  expect(screen.getByRole('heading', { name: 'API Client' })).toBeVisible()
  await act(async () => { await vi.advanceTimersByTimeAsync(3570000) })
  expect(screen.queryByText('API Client')).not.toBeInTheDocument()
  expect(screen.getByText('Your session has expired. Please sign in again.').closest('.notification-banner')).toHaveAttribute('data-tone', 'warning')
  expect(document.querySelector('.auth-card [role="status"]')).toBeNull()
  expect(state.fetch).not.toHaveBeenCalled()
})


it.each(['success', 'expired', 'required'])('awaits only required page reads and observes the later inbox outcome: %s', async outcome => {
  let current, hold = false, release, entered
  const held = new Promise(resolve => { release = resolve })
  const requested = new Promise(resolve => { entered = resolve })
  const fetchImpl = async url => {
    if (url.endsWith('/auth/policy')) return jsonResponse(authPolicy)
    if (url.endsWith('/me')) return jsonResponse(sessionInfo())
    if (url.endsWith('/api/directory')) return jsonResponse({ ...directoryData(), personalMessages: true })
    if (url.endsWith('/api/messages')) {
      if (hold) { entered(); await held }
      return hold && outcome === 'expired' ? failure('SESSION_EXPIRED') : jsonResponse([])
    }
    throw new Error(`Unexpected request ${url}`)
  }
  const services = createConfiguredPortalServices({ mode: 'api', baseUrl: 'https://api.example', fetchImpl })
  function Probe() { current = usePortalData(); return null }
  window.history.replaceState({}, '', '/#/clients')
  render(<PortalDataProvider services={services}><Probe /></PortalDataProvider>)
  await waitFor(() => expect(current.snapshot?.resources.inbox.ready).toBe(true))
  hold = true
  let completed = false
  try {
    await act(async () => {
      void current.refresh({ path: outcome === 'required' ? 'messages' : 'clients' }).then(() => { completed = true })
      await requested
    })
    if (outcome === 'required') expect(completed).toBe(false)
    else await waitFor(() => expect(completed).toBe(true))
    expect(current.snapshot.user.email).toBe('owner@example.test')
    expect(current.snapshot.resources.inbox.loading).toBe(true)
    await act(async () => { release() })
    if (outcome === 'expired') await waitFor(() => expect(current.snapshot.user).toBeNull())
    else await waitFor(() => expect(current.snapshot.resources.inbox.loading).toBe(false))
    await waitFor(() => expect(completed).toBe(true))
  } finally { await act(async () => { release() }) }
})

it('checks identity on the first navigation after reconnect before reusing an outage draft', async () => {
  let current
  let identity = { ...sessionInfo(), readCaching: true }
  const requests = []
  const fetchImpl = async (url, options) => {
    const { pathname: path, searchParams } = new URL(url)
    requests.push([options.method, path])
    if (path === '/auth/policy') return jsonResponse(authPolicy)
    if (path === '/me') return jsonResponse(identity)
    if (path === '/api/portal/context') return jsonResponse(portalContextData(identity))
    if (path === '/api/owner-profile') return jsonResponse(ownerProfile)
    if (path === '/auth/email-change') return jsonResponse({ change: null })
    if (path === '/api/portal/sessions') return new Promise(() => {}) // Unrelated speculative reads remain pending.
    if (path === '/api/portal/summary') return jsonResponse({ identity, unread: 0, renewalCount: 0, approvalCount: 0, renewals: [] })
    if (path === '/api/portal/view') return jsonResponse({ identity, view: 'calendar', subject: null, start: searchParams.get('start'), end: searchParams.get('end'),
      scope: null, unchanged: false, revision: 'a'.repeat(64), value: { viewerId: identity.user.id, sessions: [], clients: [], trainers: [], purchases: [] } })
    throw new Error('Unexpected request ' + path)
  }
  const services = createConfiguredPortalServices({ mode: 'api', baseUrl: 'https://api.example', fetchImpl })
  const checks = () => requests.filter(([, path]) => path === '/me').length
  const navigate = () => act(async () => {
    window.dispatchEvent(new CustomEvent(PORTAL_NAVIGATION, { detail: { path: location.hash } }))
  })
  function Probe() { current = usePortalData(); return null }
  window.history.replaceState({}, '', '/#/clients')
  render(<PortalDataProvider services={services}><Probe /></PortalDataProvider>)
  await waitFor(() => expect(current.snapshot?.user?.role).toBe('owner'))
  const ownerDraft = current.draftRecovery
  ownerDraft.set('remarks', 'Private draft')
  fireEvent(window, new Event('offline'))
  await act(async () => { window.dispatchEvent(new Event('online')) })
  expect(current.noConnection).toBe(false)
  expect(current.draftRecovery.get('remarks')).toBe('Private draft')
  expect(checks()).toBe(2)

  // The shared login changes in a second tab after the original tab has
  // already reconnected. Its recent Owner check no longer describes the login.
  identity = { ...identity, csrfToken: 'b'.repeat(64), user: { ...identity.user,
    role: 'admin', id: directoryId(99), email: 'admin@example.test', name: 'Admin' } }
  await navigate()
  expect(checks()).toBe(3)
  expect(current.snapshot.user.role).toBe('admin')
  expect(current.draftRecovery.get('remarks')).toBeUndefined()
  expect(ownerDraft.get('remarks')).toBeUndefined()
  await navigate()
  expect(checks()).toBe(3)
  expect(requests.every(([method]) => method === 'GET')).toBe(true)
})

it('does not reload a healthy page when its current navigation item is selected again', async () => {
  const state = show('clients')
  fireEvent.click(await screen.findByRole('button', { name: 'List filters' }))
  const search = await screen.findByRole('textbox', { name: /search client/i })
  fireEvent.change(search, { target: { value: 'Amanda' } })
  state.fetch.mockClear()
  await act(async () => window.dispatchEvent(new CustomEvent(PORTAL_NAVIGATION, { detail: { path: 'clients', reselect: true } })))
  expect(state.fetch).not.toHaveBeenCalled()
  expect(screen.getByRole('textbox', { name: /search client/i })).toBe(search)
  expect(search).toHaveValue('Amanda')
})

it('mounts exercise creation safely before its catalogue arrives and uses only provider categories', async () => {
  let release
  const libraryRead = new Promise(resolve => { release = resolve })
  show('exercises/new', { ...directoryData(), exerciseLibraryWorkflows: true }, { libraryRead })
  const name = await screen.findByLabelText('Exercise name', { exact: false })
  expect(name).toBeDisabled()
  await act(async () => release(jsonResponse({ items: [], categories: ['Provider category'] })))
  await waitFor(() => expect(name).toBeEnabled())
  expect(screen.getByLabelText('Category', { exact: false })).toHaveValue('Provider category')
  expect(screen.getByLabelText('Exercise name', { exact: false })).toBe(name)
})

it('retains the real client identity and open package while notes are pending and then resolve', async () => {
  let release
  const notesRead = new Promise(resolve => { release = resolve })
  const data = { ...directoryData(), clientNoteWrites: true }
  show(`clients/${directoryId(7)}`, data, { notesRead })
  const identity = await screen.findByRole('heading', { name: 'API Client', exact: true })
  tab('Package')
  const purchased = screen.getByRole('button', { name: /Purchased Twelve/ })
  expect(purchased).toHaveAttribute('aria-expanded', 'true')
  const client = data.clients[0]
  await act(async () => release(jsonResponse({ id: client.id, version: client.version, healthNotes: '', remarks: client.remarks,
    people: client.people.map(({ id, version }) => ({ id, version, healthNotes: '' })) })))
  expect(screen.getByRole('heading', { name: 'API Client', exact: true })).toBe(identity)
  expect(screen.getByRole('button', { name: /Purchased Twelve/ })).toBe(purchased)
  expect(purchased).toHaveAttribute('aria-expanded', 'true')
})

it('shows the authenticator on a cold account lock before any directory data is released', async () => {
  window.history.replaceState({}, '', '/#dashboard')
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
  let releaseDirectory, lockProfile
  const fetchImpl = vi.fn(async url => {
    const path = new URL(url).pathname
    if (path === '/auth/policy') return jsonResponse(authPolicy)
    if (path === '/me') return jsonResponse({ ...sessionInfo(), readCaching: true })
    if (path === '/api/portal/context') return new Promise(resolve => { releaseDirectory = () => resolve(jsonResponse(portalContextData({ ...sessionInfo(), readCaching: true }, directoryData()))) })
    if (path === '/api/owner-profile') return new Promise(resolve => { lockProfile = () => resolve(failure('DAILY_MFA_REQUIRED', 423)) })
    if (path === '/auth/email-change') return jsonResponse({ change: null })
    throw new Error(`Unexpected path ${path}`)
  })
  const services = createConfiguredPortalServices({ mode: 'api', baseUrl: 'https://api.example', fetchImpl })
  render(<NotificationProvider><ActionConfirmationProvider><EditGuardProvider><App services={services} /></EditGuardProvider></ActionConfirmationProvider></NotificationProvider>)
  await waitFor(() => expect(releaseDirectory).toEqual(expect.any(Function)))
  await act(async () => lockProfile())
  expect(await screen.findByLabelText('Authenticator code')).toBeVisible()
  expect(document.querySelector('.portal-main')).toBeNull()
  const before = fetchImpl.mock.calls.length
  await act(async () => releaseDirectory())
  expect(screen.getByLabelText('Authenticator code')).toBeVisible()
  expect(fetchImpl.mock.calls).toHaveLength(before)
})

it('quietly polls only visible Home data and stops ordinary polling when hidden or disconnected', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'Date'] })
  window.history.replaceState({}, '', '/#dashboard')
  let hidden = false
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden)
  const identity = sessionInfo()
  const snapshot = { user: identity.user, sessionGeneration: 0, sessionExpiresAt: identity.expiresAt, data: { clients: [], trainers: [], messages: [] }, policy: { timeZone: 'Asia/Singapore' }, capabilities: { realAuthentication: true, readCaching: true } }
  const services = { load: vi.fn(async () => snapshot), setReadActivity: vi.fn() }
  render(<PortalDataProvider services={services}><div>Mounted structure</div></PortalDataProvider>)
  await act(async () => {})
  expect(services.load).toHaveBeenCalledTimes(1)
  await act(async () => { await vi.advanceTimersByTimeAsync(119999) })
  expect(services.load).toHaveBeenCalledTimes(1)
  await act(async () => { await vi.advanceTimersByTimeAsync(1) })
  expect(services.load).toHaveBeenCalledTimes(2)
  expect(services.load.mock.calls[1][0]).toMatchObject({ passive: true, resources: ['calendar'] })
  expect(screen.getByText('Mounted structure')).toBeVisible()
  hidden = true
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')); await vi.advanceTimersByTimeAsync(240000) })
  expect(services.load).toHaveBeenCalledTimes(2)
  hidden = false
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
  expect(services.load).toHaveBeenCalledTimes(3)
  const network = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  await act(async () => { window.dispatchEvent(new Event('offline')); await vi.advanceTimersByTimeAsync(240000); window.dispatchEvent(new Event('focus')) })
  expect(services.load).toHaveBeenCalledTimes(3)
  network.mockReturnValue(true)
  await act(async () => { window.dispatchEvent(new Event('online')) })
  expect(services.load).toHaveBeenCalledTimes(4)
  expect(services.load.mock.calls[3][0]).toMatchObject({ passive: false, fresh: true })
  expect(screen.getByText('Mounted structure')).toBeVisible()
})


it.each([false, true])('rechecks a changed cookie once without looping or replaying writes (continued rejection: %s)', async keepRejecting => {
  const state = show('clients')
  fireEvent.click(await screen.findByRole('button', { name: 'List filters' }))
  await screen.findByRole('textbox', { name: /search client/i })
  const before = state.fetch.mock.calls.length
  state.changeBinding = true
  state.keepRejecting = keepRejecting
  await act(async () => window.dispatchEvent(new Event('focus')))
  await waitFor(() => expect(state.fetch.mock.calls.slice(before).filter(([url]) => new URL(url).pathname === '/api/directory')).toHaveLength(2))
  if (!keepRejecting) {
    fireEvent.click(await screen.findByRole('button', { name: 'List filters' }))
    await screen.findByRole('textbox', { name: /search client/i })
  }
  else expect(screen.queryByRole('textbox', { name: /search client/i })).toBeNull()
  const calls = state.fetch.mock.calls.slice(before)
  expect(calls.map(([url]) => new URL(url).pathname)).toEqual(['/me', '/api/directory', '/me', '/api/directory'])
  expect(calls.every(([, options]) => options.method === 'GET')).toBe(true)
})


it('does not start follow-on business reads after its mounted load owner retires', async () => {
  window.history.replaceState({}, '', '/#dashboard')
  let releaseDirectory
  const fetchImpl = vi.fn(async url => {
    const path = new URL(url).pathname
    if (path === '/auth/policy') return jsonResponse(authPolicy)
    if (path === '/me') return jsonResponse(sessionInfo())
    if (path === '/api/directory') return new Promise(resolve => { releaseDirectory = () => resolve(jsonResponse({ ...directoryData(), readCaching: true })) })
    throw new Error(`Unexpected follow-on request: ${path}`)
  })
  const services = createConfiguredPortalServices({ mode: 'api', baseUrl: 'https://api.example', fetchImpl })
  const view = render(<PortalDataProvider services={services}><span>Mounted</span></PortalDataProvider>)
  await waitFor(() => expect(releaseDirectory).toEqual(expect.any(Function)))
  view.unmount()
  const before = fetchImpl.mock.calls.length
  await act(async () => releaseDirectory())
  expect(fetchImpl).toHaveBeenCalledTimes(before)
})


it('does not begin identity verification after an abandoned cold policy read resolves', async () => {
  let release
  const fetchImpl = vi.fn(() => new Promise(resolve => { release = () => resolve(jsonResponse(authPolicy)) }))
  const services = createConfiguredPortalServices({ mode: 'api', baseUrl: 'https://api.example', fetchImpl })
  const view = render(<PortalDataProvider services={services}><span>Mounted</span></PortalDataProvider>)
  await waitFor(() => expect(release).toEqual(expect.any(Function)))
  view.unmount()
  await act(async () => release())
  expect(fetchImpl).toHaveBeenCalledTimes(1)
})

it.each([
  [() => new Response('Service unavailable', { status: 503 }), 'Temporarily unavailable'],
  [() => jsonResponse({ message: 'Internal Server Error' }, 500), 'Temporarily unavailable'],
  [() => failure('MAINTENANCE', 503), 'Maintenance in progress'],
])('shows maintenance guidance on startup and recovers without a reload (%#)', async (outage, title) => {
  vi.useFakeTimers()
  const state = show('clients', directoryData(), { outage })
  await act(async () => { await vi.advanceTimersByTimeAsync(0) })
  expect(screen.getByRole('heading', { name: title })).toBeVisible()
  expect(document.querySelector('.maintenance-state svg')).toBeVisible()
  expect(document.querySelector('.resource-loading')).toBeNull()
  const notice = title === 'Maintenance in progress' ? 'We’re updating OneFitfinity.' : 'OneFitfinity may be undergoing maintenance.'
  expect(screen.getByText(notice + ' We’ll reconnect automatically.')).toBeVisible()
  state.outage = null
  await act(async () => { await vi.advanceTimersByTimeAsync(15000) })
  expect(document.querySelector('.maintenance-state')).toBeNull()
  expect(document.querySelector('.portal-shell')).toBeVisible()
})
