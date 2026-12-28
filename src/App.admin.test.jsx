import { defaultAdminApprovals } from './app/adminApprovals.js'
import { Profiler } from 'react'
import { PORTAL_NAVIGATION } from './hooks/usePortalData.js'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import App from './App.jsx'
import { ActionConfirmationProvider } from './components/ActionConfirmationProvider.jsx'
import { EditGuardProvider } from './components/EditGuardProvider.jsx'
import { NotificationProvider } from './components/NotificationProvider.jsx'
import { mockDb } from './services/mockDb.js'
import { MOCK_SESSION_KEY } from './services/authService.js'
import { createConfiguredPortalServices } from './services/defaultPortalServices.js'
import { directoryData, directoryId } from './test/directory.js'
import { authPolicy, failure, jsonResponse, ownerProfile, sessionInfo } from './test/api.js'

beforeEach(() => {
  localStorage.clear(); mockDb.reset()
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })
function show(route = 'dashboard', { admin = false, userId = admin ? 'test-admin' : 'u-owner', services, onRender } = {}) {
  window.history.replaceState({}, '', `/#${route}`)
  if (admin) mockDb.mutate(db => { db.users.push({ id: 'test-admin', name: 'Operations Admin', email: 'admin@example.test', role: 'admin', status: 'active' }) })
  localStorage.setItem(MOCK_SESSION_KEY, JSON.stringify({ userId, expiresAt: Date.now() + 3600000 }))
  const app = <NotificationProvider><ActionConfirmationProvider><EditGuardProvider><App services={services} /></EditGuardProvider></ActionConfirmationProvider></NotificationProvider>
  render(onRender ? <Profiler id="portal" onRender={onRender}>{app}</Profiler> : app)
}
async function openAdminCreationFromSystem() {
  const navigation = within(screen.getByRole('navigation', { name: 'Portal navigation' }))
  const system = navigation.getByRole('button', { name: 'System section', exact: true })
  if (system.getAttribute('aria-expanded') === 'false') fireEvent.click(system)
  fireEvent.click(navigation.getByRole('button', { name: 'Admin', exact: true }))
  await screen.findByRole('heading', { name: 'Admin', exact: true })
  fireEvent.click(screen.getByRole('button', { name: 'Create Admin', exact: true }))
  await screen.findByRole('dialog', { name: /^Add Admin/ })
}
it('opens Admin creation from System and returns to its directory through Back', async () => {
  vi.spyOn(await import('./services/mockDb.js'), 'delay').mockResolvedValue()
  await act(async () => { show() })
  await screen.findByRole('heading', { name: 'Welcome back, Chau' })
  await openAdminCreationFromSystem()
  const dialog = screen.getByRole('dialog', { name: /^Add Admin/ })
  expect(within(dialog).getByLabelText('Staff name')).toBeVisible()
  await act(async () => { history.back() })
  await waitFor(() => {
    expect(location.hash).toBe('#/admins')
    expect(dialog).not.toBeInTheDocument()
  })
  expect(await screen.findByRole('heading', { name: 'Admin', exact: true })).toBeVisible()
})
async function expectDraftRestored(traverse) {
  const traversed = vi.fn()
  window.addEventListener('popstate', traversed)
  try {
    await act(async () => { traverse() })
    await waitFor(() => expect(traversed).toHaveBeenCalledTimes(2))
  } finally { window.removeEventListener('popstate', traversed) }
  expect(location.hash).toBe('#/admins/new')
  expect(history.state.fitfinityDepth).toBe(2)
  expect(screen.queryByRole('dialog', { name: 'Leave without saving?' })).toBeNull()
}
it('keeps the Admin draft on native Back and only offers to discard through Close', async () => {
  show()
  await screen.findByRole('heading', { name: 'Welcome back, Chau' })
  await openAdminCreationFromSystem()
  await screen.findByRole('dialog', { name: /^Add Admin/ })
  fireEvent.change(screen.getByLabelText('Staff name'), { target: { value: 'Unsaved staff' } })
  await expectDraftRestored(() => history.back())
  expect(screen.getByLabelText('Staff name')).toHaveValue('Unsaved staff')
  fireEvent.click(screen.getByRole('button', { name: 'Close dialog', exact: true }))
  const leave = await screen.findByRole('dialog', { name: 'Leave without saving?' })
  await act(async () => { fireEvent.click(within(leave).getByRole('button', { name: 'Stay' })) })
  expect(screen.getByLabelText('Staff name')).toHaveValue('Unsaved staff')
  fireEvent.click(screen.getByRole('button', { name: 'Close dialog', exact: true }))
  const confirmedLeave = await screen.findByRole('dialog', { name: 'Leave without saving?' })
  await act(async () => { fireEvent.click(within(confirmedLeave).getByRole('button', { name: 'Leave' })) })
  await waitFor(() => {
    expect(location.hash).toBe('#/admins')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
  expect(history.state.fitfinityDepth).toBe(1)
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})
it('gives Admin operational trainer access without rates, remuneration or privileged menu actions', async () => {
  show('trainers/t1', { admin: true })
  await screen.findByRole('heading', { name: 'Marcus Tan' })
  expect(screen.queryByRole('heading', { name: 'Training & Rates' })).not.toBeInTheDocument()
  expect(document.querySelector('.profile-identity-card .eyebrow')).toHaveTextContent(/^Trainer$/)
  expect([...document.querySelectorAll('.profile-fields > .info-row > span:first-child')].map(el => el.textContent))
    .toEqual(['Name', 'Mobile Number', 'Email', 'Birthday', 'Gender', 'Role', 'Trainer type', 'Qualifications', 'Public profile'])
  expect(screen.getAllByRole('button', { name: 'Edit', exact: true }).length).toBeGreaterThan(0)
  expect(screen.queryByRole('button', { name: 'Remuneration', includeHidden: true })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Open profile menu' }))
  expect(screen.queryByRole('menuitem', { name: 'Create Admin' })).not.toBeInTheDocument()
  await act(async () => { location.hash = 'remuneration' })
  await screen.findByText('Remuneration is unavailable for this account.')
  await act(async () => { location.hash = 'owner-profile/create-admin' })
  await screen.findByText('This profile is available to the owner.')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})
it('lets Admin finish Add Trainer without a rate step, rate review or rate inputs', async () => {
  // This UI contract uses the real services, identity and storage; artificial
  // demo latency is covered separately and must not drive transition polling.
  vi.spyOn(await import('./services/mockDb.js'), 'delay').mockResolvedValue()
  HTMLElement.prototype.scrollIntoView = vi.fn()
  await act(async () => { show('trainers/new', { admin: true }) })
  const content = within(await screen.findByRole('dialog', { name: 'Add Trainer' }))
  const form = within(content.getByRole('form', { name: 'Trainer creation' }))
  for (const [label, value] of [['Trainer name', 'Admin Created Coach'], ['Trainer email', 'admin-coach@example.test'], ['Trainer phone number', '91234567'], ['Trainer birthday', '1990-01-02'], ['Trainer gender', 'Female'], ['Trainer type', 'Personal']]) {
    fireEvent.change(form.getByLabelText(label, { exact: true }), { target: { value } })
  }
  expect(form.getByLabelText('Creation progress')).toHaveTextContent('Step 1 of 4')
  expect(screen.queryByLabelText(/session rate/)).not.toBeInTheDocument()
  fireEvent.click(form.getByRole('button', { name: 'Continue to Trainer Availability' }))
  fireEvent.click(await form.findByRole('button', { name: 'Sunday', exact: true }))
  fireEvent.click(form.getByRole('button', { name: 'Add Time', exact: true }))
  fireEvent.click(form.getByRole('button', { name: 'Continue to Permissions' }))
  fireEvent.click(form.getByRole('button', { name: 'Continue to Review & Confirm' }))
  await form.findByRole('heading', { name: 'Review & Confirm', exact: true })
  expect(screen.queryByText('Training & Rates', { exact: true })).not.toBeInTheDocument()
  expect(screen.queryByLabelText(/session rate/)).not.toBeInTheDocument()
  fireEvent.click(form.getByRole('button', { name: 'Create Trainer', exact: true }))
  const dialog = await screen.findByRole('dialog', { name: 'Create Admin Created Coach?' })
  await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm', description: 'Create Trainer' })) })
  const row = await screen.findByRole('button', { name: 'View Admin Created Coach' })
  expect(row.closest('[data-created-row]')).toBeVisible()
  fireEvent.click(row)
  await screen.findByRole('heading', { name: 'Admin Created Coach', exact: true })
  expect(screen.queryByRole('heading', { name: 'Training & Rates' })).not.toBeInTheDocument()
  const state = mockDb.read()
  expect(state.trainers.find(row => row.email === 'admin-coach@example.test').rates).toEqual(state.settings.trainerRates)
})
it('opens the demo Admin profile from its menu and returns to the previous trainer through Back', async () => {
  show('trainers/t1', { admin: true })
  await screen.findByRole('heading', { name: 'Marcus Tan' })
  fireEvent.click(screen.getByRole('button', { name: 'Open profile menu' }))
  fireEvent.click(screen.getByRole('menuitem', { name: 'My Profile' }))
  await screen.findByRole('heading', { name: 'Operations Admin', exact: true })
  expect(document.querySelector('.profile-identity-card .eyebrow')).toHaveTextContent(/^Profile$/)
  expect([...document.querySelectorAll('.profile-fields > .info-row > span:first-child')].map(el => el.textContent))
    .toEqual(['Name', 'Mobile Number', 'Email', 'Birthday', 'Gender', 'Role'])
  expect(screen.getByText('Operations Admin', { exact: true, selector: '.info-row strong' })).toBeVisible()
  expect(screen.getByText('admin@example.test', { exact: true })).toBeVisible()
  expect(screen.getByText('Admin', { exact: true, selector: '.info-row strong' })).toBeVisible()
  expect(screen.queryByText(/Changes and other workflows will be available/)).not.toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: 'Page unavailable' })).not.toBeInTheDocument()
  expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  await act(async () => { history.back() })
  await screen.findByRole('heading', { name: 'Marcus Tan' })
})
it('opens the signed-in Trainer’s own profile from a legacy account link', async () => {
  show('/account', { userId: 'u-marcus' })
  await screen.findByRole('heading', { name: 'Marcus Tan' })
  expect(document.querySelector('.profile-identity-card .eyebrow')).toHaveTextContent(/^Profile$/)
  expect(screen.getByRole('heading', { name: 'General Information' })).toBeVisible()
  expect(screen.getByRole('heading', { name: 'Training & Rates' })).toBeVisible()
})
it('loads the demo Admin account directly and returns there from password settings', async () => {
  show('account', { admin: true })
  await screen.findByRole('heading', { name: 'Operations Admin', exact: true })
  expect(screen.getByText('admin@example.test', { exact: true })).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Remuneration', includeHidden: true })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Open profile menu' }))
  fireEvent.click(screen.getByRole('menuitem', { name: 'Change Password', exact: true }))
  await screen.findByRole('heading', { name: 'Change Password' })
  await act(async () => { history.back() })
  await screen.findByRole('heading', { name: 'Operations Admin', exact: true })
  expect(screen.getByText('Admin', { exact: true, selector: '.info-row strong' })).toBeVisible()
})
it('renders the live Admin directory without expecting hidden rate fields or enabling demo workflows', async () => {
  const raw = directoryData()
  delete raw.trainers[0].peak_rate_cents; delete raw.trainers[0].off_peak_rate_cents
  const fetchImpl = vi.fn(async url => jsonResponse(url.endsWith('/auth/policy') ? authPolicy : url.endsWith('/api/directory') ? raw : { ...sessionInfo(), user: { ...sessionInfo().user, role: 'admin' } }))
  const services = createConfiguredPortalServices({ mode: 'api', baseUrl: 'https://api.example', fetchImpl })
  show(`trainers/${directoryId(1)}`, { services })
  await screen.findByRole('heading', { name: 'API Trainer' })
  expect(screen.queryByText(/\/ session/)).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Edit', exact: true })).not.toBeInTheDocument()
  expect(screen.queryByLabelText('Demo account')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Open profile menu' }))
  fireEvent.click(screen.getByRole('menuitem', { name: 'My Profile' }))
  await screen.findByRole('heading', { name: 'Owner', exact: true })
  expect(screen.getByText('Admin', { exact: true, selector: '.info-row strong' })).toBeVisible()
  expect(screen.queryByRole('heading', { name: 'Account', exact: true })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Home', exact: true }))
  await screen.findByRole('heading', { name: 'Welcome back, Owner' })
  expect(screen.getByRole('group', { name: 'Admin Dashboard' })).toBeVisible()
  expect(screen.queryByRole('heading', { name: 'Calendar' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Calendar filters' })).not.toBeInTheDocument()
  expect(screen.queryByText(/Other workflows will be available in a later release/)).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Open navigation' }))
  const navigation = within(screen.getByRole('navigation', { name: 'Portal navigation' }))
  fireEvent.click(navigation.getByRole('button', { name: 'Operations section' }))
  expect(navigation.getByRole('button', { name: 'Clients' })).toBeEnabled()
})


function recoveryApp(route = 'owner-profile/create-admin', onRender) {
  const state = { unavailable: false, token: sessionInfo().csrfToken, user: sessionInfo().user, posts: [], receipts: [], post: async () => { throw new Error('Interrupted response') } }
  const fetchImpl = vi.fn(async (url, request) => {
    if (url.endsWith('/auth/policy')) return jsonResponse(authPolicy)
    if (url.endsWith('/me') || url.endsWith('/auth/session')) return state.session ? state.session() : state.user ? jsonResponse({ ...sessionInfo(), user: state.user, csrfToken: state.token }) : failure('SESSION_EXPIRED')
    if (url.endsWith('/api/owner-profile')) return jsonResponse(ownerProfile)
    if (url.endsWith('/auth/sign-out')) { state.user = null; return jsonResponse({ signedOut: true }) }
    if (url.endsWith('/api/directory')) {
      if (state.directoryRead) return state.directoryRead()
      const raw = directoryData(); raw.viewerId = state.user.id
      if (state.user.role === 'admin') for (const trainer of raw.trainers) { delete trainer.peak_rate_cents; delete trainer.off_peak_rate_cents }
      return state.unavailable ? failure('service_unavailable', 503) : jsonResponse(raw)
    }
    if (url.includes('/api/staff/admin-creations/') && request.method === 'GET') {
      state.receipts.push(url.split('/').at(-1))
      return state.receipt ? state.receipt() : failure('not_found', 404)
    }
    if (url.endsWith('/api/staff/admins')) {
      if (request.method === 'GET') return jsonResponse(state.admin ? [state.admin] : [])
      state.posts.push(request)
      const response = await state.post()
      if (response.ok) state.admin = { id: directoryId(88), version: 1, status: 'active', role: 'admin', details: JSON.parse(request.body), approvalNeeded: defaultAdminApprovals() }
      return response
    }
    throw new Error(`Unexpected request: ${url}`)
  })
  show(route, { onRender, services: createConfiguredPortalServices({ mode: 'api', baseUrl: 'https://api.example', fetchImpl }) })
  return state
}
function fillRecoveryAdmin() {
  for (const [label, value] of [['Staff name', 'Recovery Staff'], ['Staff email', 'recovery@example.test'], ['Staff phone number', '91234567'], ['Staff birthday', '1990-01-02'], ['Staff gender', 'Female']]) {
    fireEvent.change(screen.getByLabelText(label, { exact: true }), { target: { value } })
  }
}
const createdAdminResponse = () => jsonResponse({ id: directoryId(88), role: 'admin', name: 'Recovery Staff', email: 'recovery@example.test', invitation: 'sent' })
async function outage(state, event = 'focus') {
  const beforeOutage = screen.getByLabelText('Staff name').value
  state.unavailable = true
  await act(async () => { (event === 'visibilitychange' ? document : window).dispatchEvent(new Event(event)) })
  expect(screen.getByRole('dialog', { name: /^Add Admin/ })).toBeVisible()
  const form = screen.getByRole('form', { name: 'Admin creation' })
  expect(form).toBeVisible()
  expect(screen.getByLabelText('Staff name')).toHaveValue(beforeOutage)
  expect(document.querySelector('.portal-load-error')).toBeNull()
}
async function recover(state) {
  state.unavailable = false
  await act(async () => { window.dispatchEvent(new CustomEvent(PORTAL_NAVIGATION, { detail: { path: location.hash } })) })
  await screen.findByRole('dialog', { name: /^Add Admin/ })
}
it('accepts a retry started on the first offline frame without repeating the outage', async () => {
  // Start navigation after the indicator commits but before passive effects run.
  let retried = false
  const state = recoveryApp(undefined, () => {
    if (retried || !document.querySelector('[role="status"][aria-label="No connection"]')) return
    retried = true
    window.dispatchEvent(new CustomEvent(PORTAL_NAVIGATION, { detail: { path: location.hash } }))
  })
  await screen.findByRole('dialog', { name: /^Add Admin/ })
  const field = screen.getByLabelText('Staff name')
  fireEvent.change(field, { target: { value: 'Unsaved Admin' } })
  state.directoryRead = vi.fn(async () => jsonResponse(directoryData()))
    .mockRejectedValueOnce(new TypeError('Connection interrupted'))
  await act(async () => { window.dispatchEvent(new Event('focus')) })
  expect(retried).toBe(true)
  expect(state.directoryRead).toHaveBeenCalledTimes(2)
  expect(screen.queryByRole('status', { name: 'No connection' })).toBeNull()
  expect(screen.getByRole('status', { name: 'Connection restored' })).toBeVisible()
  expect(screen.getByLabelText('Staff name')).toHaveValue('Unsaved Admin')
  expect(state.posts).toHaveLength(0)
})

it.each(['focus', 'visibilitychange'])('recovers an unsaved Admin draft after a %s refresh outage and re-verifies its Owner', async event => {
  const state = recoveryApp()
  await screen.findByRole('dialog', { name: /^Add Admin/ })
  fireEvent.change(screen.getByLabelText('Staff name'), { target: { value: 'Unsaved Admin' } })
  let release
  state.directoryRead = () => new Promise(resolve => { release = resolve })
  await act(async () => { window.dispatchEvent(new Event('focus')) })
  await waitFor(() => expect(release).toBeTypeOf('function'))
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  await act(async () => {
    window.dispatchEvent(new Event('offline'))
    ;(event === 'visibilitychange' ? document : window).dispatchEvent(new Event(event))
  })
  expect(screen.getByRole('status', { name: 'No connection' })).toBeVisible()
  expect(screen.getByLabelText('Staff name')).toHaveValue('Unsaved Admin')
  expect(document.querySelector('.account-loading,.page-loading-overlay')).toBeNull()
  state.directoryRead = null
  await act(async () => { release(jsonResponse(directoryData())) })
  expect(screen.getByRole('status', { name: 'No connection' })).toBeVisible()
  // The browser's online event is a hint. Wait for a fresh server reply.
  let recoverRead
  state.directoryRead = vi.fn(() => new Promise(resolve => { recoverRead = resolve }))
  online.mockReturnValue(true)
  await act(async () => { window.dispatchEvent(new Event('online')); window.dispatchEvent(new Event('online')) })
  expect(screen.getByRole('status', { name: 'No connection' })).toBeVisible()
  expect(state.directoryRead).toHaveBeenCalledTimes(1)
  expect(screen.getByLabelText('Staff name')).toHaveValue('Unsaved Admin')
  state.directoryRead = null
  await act(async () => { recoverRead(jsonResponse(directoryData())) })
  expect(screen.queryByRole('status', { name: 'No connection' })).toBeNull()
  expect(screen.getByRole('status', { name: 'Connection restored' })).toBeVisible()
  expect(screen.getByLabelText('Staff name')).toHaveValue('Unsaved Admin')
  online.mockRestore()
  await outage(state, event)
  expect(screen.getByLabelText('Staff name')).toHaveValue('Unsaved Admin')
  const leaving = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(leaving)
  expect(leaving.defaultPrevented).toBe(true)
  await recover(state)
  expect(screen.getByLabelText('Staff name')).toHaveValue('Unsaved Admin')
  expect(state.posts).toHaveLength(0)
})
async function unresolvedAdmin(state) {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  try {
    await submitAdmin()
    await act(async () => vi.advanceTimersByTimeAsync(2000))
  } finally { vi.useRealTimers() }
  expect(state.posts).toHaveLength(1)
  expect(state.receipts).toEqual(Array(3).fill(state.posts[0].headers['Idempotency-Key']))
  expect(screen.getByRole('alert')).toHaveTextContent('We couldn’t confirm the change.')
  const form = within(screen.getByRole('form', { name: 'Admin creation' }))
  expect(form.queryByRole('button', { name: /Check|Retry|Resume/ })).toBeNull()
  expect(form.getByRole('button', { name: 'Create Admin' })).toBeEnabled()
}
it('keeps a single busy confirmation while automatically confirming an interrupted Admin creation', async () => {
  const state = recoveryApp()
  let finish
  state.receipt = () => new Promise(resolve => { finish = resolve })
  await screen.findByRole('dialog', { name: /^Add Admin/ })
  fillRecoveryAdmin()
  await submitAdmin()
  await waitFor(() => expect(state.receipts).toHaveLength(1))
  const confirm = screen.getByRole('button', { name: 'Confirm', description: 'Create Admin' })
  expect(confirm).toBeDisabled()
  expect(confirm.querySelector('.saving-spinner')).toBeVisible()
  expect(document.querySelectorAll('.saving-spinner')).toHaveLength(1)
  fireEvent.click(confirm)
  state.admin = { id: directoryId(88), version: 1, status: 'active', role: 'admin', details: JSON.parse(state.posts[0].body), approvalNeeded: defaultAdminApprovals() }
  await act(async () => finish(createdAdminResponse()))
  await screen.findByRole('button', { name: 'View Recovery Staff' })
  expect(state.posts).toHaveLength(1)
  expect(state.receipts).toEqual([state.posts[0].headers['Idempotency-Key']])
})
it('keeps the original Admin creation after dismissing an unresolved invitation', async () => {
  const state = recoveryApp('dashboard')
  await openRecoveryAdmin()
  fillRecoveryAdmin()
  await unresolvedAdmin(state)
  fireEvent.click(screen.getByRole('button', { name: 'Close dialog', exact: true }))
  const leave = await screen.findByRole('dialog', { name: 'Leave without saving?' })
  await act(async () => fireEvent.click(within(leave).getByRole('button', { name: 'Leave' })))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  fireEvent.click(screen.getByRole('button', { name: 'Create Admin', exact: true }))
  expect(await screen.findByLabelText('Staff email')).toHaveValue('recovery@example.test')
  expect(screen.getByLabelText('Staff email')).toBeDisabled()
  expect(state.posts).toHaveLength(1)
  state.post = async () => createdAdminResponse()
  await submitAdmin()
  await screen.findByRole('button', { name: 'View Recovery Staff' })
  expect(state.posts).toHaveLength(2)
  expect(state.posts[1].headers['Idempotency-Key']).toBe(state.posts[0].headers['Idempotency-Key'])
  expect(state.posts[1].body).toBe(state.posts[0].body)
})
it('reconciles an ambiguous Admin POST with its original frozen payload and key after a directory outage', async () => {
  const state = recoveryApp()
  await screen.findByRole('dialog', { name: /^Add Admin/ }); fillRecoveryAdmin()
  await unresolvedAdmin(state)
  await outage(state); await recover(state)
  expect(screen.getByLabelText('Staff email')).toBeDisabled()
  expect(screen.getByLabelText('Staff email')).toHaveValue('recovery@example.test')
  state.post = async () => createdAdminResponse()
  await submitAdmin()
  await screen.findByRole('button', { name: 'View Recovery Staff' })
  expect(state.posts).toHaveLength(2)
  expect(state.posts[1].body).toBe(state.posts[0].body)
  expect(state.posts[1].headers['Idempotency-Key']).toBe(state.posts[0].headers['Idempotency-Key'])
})
it('retains the original unresolved invitation key after a long installed PWA absence without resending', async () => {
  vi.stubGlobal('matchMedia', query => ({ matches: query === '(display-mode: standalone)', addEventListener() {}, removeEventListener() {} }))
  let now = Date.now()
  vi.spyOn(Date, 'now').mockImplementation(() => now)
  const state = recoveryApp()
  await screen.findByRole('dialog', { name: /^Add Admin/ })
  fillRecoveryAdmin()
  await unresolvedAdmin(state)
  await act(async () => window.dispatchEvent(new Event('pagehide')))
  now += 1800001
  await act(async () => window.dispatchEvent(new Event('pageshow')))
  await screen.findByRole('heading', { name: 'Welcome back, Owner' })
  await openAdminCreationFromSystem()
  expect(screen.getByLabelText('Staff email')).toBeDisabled()
  expect(state.posts).toHaveLength(1)
  state.post = async () => createdAdminResponse()
  await submitAdmin()
  await screen.findByRole('button', { name: 'View Recovery Staff' })
  expect(state.posts).toHaveLength(2)
  expect(state.posts[1].body).toBe(state.posts[0].body)
  expect(state.posts[1].headers['Idempotency-Key']).toBe(state.posts[0].headers['Idempotency-Key'])
})
it('recovers a confirmed Admin result after its follow-up directory read fails without another POST', async () => {
  const state = recoveryApp()
  state.post = async () => { state.unavailable = true; return createdAdminResponse() }
  await screen.findByRole('dialog', { name: /^Add Admin/ }); fillRecoveryAdmin()
  await submitAdmin()
  await screen.findByRole('button', { name: 'View Recovery Staff' })
  state.unavailable = false
  await act(async () => { window.dispatchEvent(new CustomEvent(PORTAL_NAVIGATION, { detail: { path: location.hash } })) })
  await screen.findByRole('button', { name: 'View Recovery Staff' })
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(state.posts).toHaveLength(1)
})
it('keeps an in-flight Admin request busy across an outage and accepts its later success once', async () => {
  const state = recoveryApp(); let finish
  state.post = () => new Promise(resolve => { finish = resolve })
  await screen.findByRole('dialog', { name: /^Add Admin/ }); fillRecoveryAdmin()
  await submitAdmin()
  await waitFor(() => expect(state.posts).toHaveLength(1))
  await outage(state); await recover(state)
  expect(screen.getByRole('button', { name: 'Create Admin', busy: true })).toBeDisabled()
  fireEvent.submit(screen.getByLabelText('Staff name').closest('form'))
  await act(async () => { finish(createdAdminResponse()) })
  await screen.findByRole('button', { name: 'View Recovery Staff' })
  expect(state.posts).toHaveLength(1)
})
it.each(['different Owner', 'lost Owner role', 'expired session'])('discards Admin recovery on %s and never restores it when the old Owner returns', async transition => {
  const state = recoveryApp(), original = state.user
  await screen.findByRole('dialog', { name: /^Add Admin/ }); fillRecoveryAdmin()
  await outage(state)
  state.user = transition === 'different Owner' ? { ...original, id: directoryId(99) } : transition === 'lost Owner role' ? { ...original, role: 'admin' } : null
  state.unavailable = false
  await act(async () => { fireEvent.focus(window) })
  await waitFor(() => expect(screen.queryByRole('heading', { name: /^(Temporarily unavailable|Maintenance in progress)$/ })).not.toBeInTheDocument())
  if (transition === 'different Owner') {
    await act(async () => { location.hash = 'owner-profile/create-admin' })
    expect(await screen.findByLabelText('Staff name')).toHaveValue('')
  } else expect(screen.queryByLabelText('Staff name')).not.toBeInTheDocument()
  state.user = original
  await act(async () => { window.dispatchEvent(new Event('focus')) })
  await waitFor(() => {
    expect(document.querySelector('.portal-shell')).toHaveAttribute('data-user-id', original.id)
    expect(document.querySelector('#portal-sidebar button[aria-label="Admin"]')).toBeEnabled()
  })
  await act(async () => { location.hash = 'owner-profile/create-admin' })
  await waitFor(() => expect(screen.getByLabelText('Staff name')).toHaveValue(''))
})
it('invalidates a forbidden creation attempt and requires a fresh verified Owner workflow', async () => {
  const state = recoveryApp()
  state.post = async () => failure('forbidden', 403)
  await screen.findByRole('dialog', { name: /^Add Admin/ }); fillRecoveryAdmin()
  await submitAdmin()
  await screen.findByText('Waiting for content…')
  expect(screen.queryByLabelText('Staff name')).not.toBeInTheDocument()
  await recover(state)
  expect(screen.getByLabelText('Staff name')).toHaveValue('')
  expect(screen.getByLabelText('Staff email')).toBeEnabled()
})
it('ignores a late Admin response after sign-out and cannot revive it for a later sign-in', async () => {
  const state = recoveryApp(), original = state.user; let finish
  state.post = () => new Promise(resolve => { finish = resolve })
  await screen.findByRole('dialog', { name: /^Add Admin/ }); fillRecoveryAdmin()
  await submitAdmin()
  await waitFor(() => expect(state.posts).toHaveLength(1))
  // The saving modal blocks the menu. Simulate a sign-out in another tab
  // while the first tab still has the original POST in flight.
  expect(screen.getByRole('button', { name: 'Confirm', busy: true })).toBeDisabled()
  state.user = null
  await act(async () => { window.dispatchEvent(new Event('focus')) })
  await waitFor(() => expect(document.querySelector('.portal-shell')).toBeNull())
  await act(async () => { finish(createdAdminResponse()) })
  expect(screen.queryByText('Admin created.')).not.toBeInTheDocument()
  expect(document.querySelector('[data-created-row]')).toBeNull()
  state.user = original
  await act(async () => { window.dispatchEvent(new Event('focus')) })
  await waitFor(() => {
    expect(document.querySelector('.portal-shell')).toHaveAttribute('data-user-id', original.id)
    expect(document.querySelector('#portal-sidebar button[aria-label="Admin"]')).toBeEnabled()
  })
  await act(async () => { location.hash = 'owner-profile/create-admin' })
  expect(await screen.findByLabelText('Staff name')).toHaveValue('')
})

it('blocks invalid optional client contacts before the normal Save confirmation and persistence', async () => {
  show('clients/c1')
  const heading = await screen.findByRole('heading', { name: 'General Information' })
  const panel = within(heading.closest('section')), before = mockDb.read()
  fireEvent.click(panel.getByRole('button', { name: 'Edit', exact: true }))
  fireEvent.change(screen.getByLabelText('Client email'), { target: { value: 'not-an-email' } })
  fireEvent.change(screen.getByLabelText('Client phone number'), { target: { value: 'letters-only' } })
  fireEvent.click(panel.getByRole('button', { name: 'Save', exact: true }))
  expect(screen.getByLabelText('Client email')).toHaveAttribute('aria-invalid', 'true')
  expect(screen.getByLabelText('Client phone number')).toHaveAttribute('aria-invalid', 'true')
  expect(screen.queryByRole('dialog', { name: 'Save client information?' })).not.toBeInTheDocument()
  expect(mockDb.reload()).toEqual(before)
})

it.each(['different Owner', 'lost Owner role'])('retires Admin recovery on %s even while the directory remains unavailable', async transition => {
  const state = recoveryApp(), original = state.user
  await screen.findByRole('dialog', { name: /^Add Admin/ }); fillRecoveryAdmin()
  await outage(state)
  state.user = transition === 'different Owner' ? { ...original, id: directoryId(99) } : { ...original, role: 'admin' }
  await act(async () => { window.dispatchEvent(new Event('focus')) })
  await waitFor(() => expect(screen.queryByLabelText('Staff name')).not.toBeInTheDocument())
  state.user = original
  await recover(state)
  expect(screen.getByLabelText('Staff name')).toHaveValue('')
})

async function openRecoveryAdmin() {
  await screen.findByRole('heading', { name: 'Welcome back, Owner' })
  await openAdminCreationFromSystem()
  await screen.findByRole('dialog', { name: /^Add Admin/ })
}
it.each(['draft', 'uncertain POST'])('guards native Back during an outage and preserves the %s after Cancel and Retry', async stage => {
  const state = recoveryApp('dashboard'); await openRecoveryAdmin(); fillRecoveryAdmin()
  if (stage === 'uncertain POST') {
    await unresolvedAdmin(state)
  }
  await outage(state)
  await expectDraftRestored(() => history.back())
  fireEvent.click(screen.getByRole('button', { name: 'Close dialog', exact: true }))
  const leave = await screen.findByRole('dialog', { name: 'Leave without saving?' })
  // Recovery while the prompt is open must retain the same history transaction.
  await recover(state)
  await act(async () => { fireEvent.click(within(leave).getByRole('button', { name: 'Stay' })) })
  expect(screen.getByLabelText('Staff name')).toHaveValue('Recovery Staff')
  if (stage === 'uncertain POST') {
    state.post = async () => createdAdminResponse()
    await submitAdmin()
    await screen.findByRole('button', { name: 'View Recovery Staff' })
    expect(state.posts).toHaveLength(2)
    expect(state.posts[1].body).toBe(state.posts[0].body)
    expect(state.posts[1].headers['Idempotency-Key']).toBe(state.posts[0].headers['Idempotency-Key'])
  }
})
it('explicitly discards an outage draft through Close, preserves Forward, and guards Forward and direct hash edits', async () => {
  const state = recoveryApp('dashboard'); await openRecoveryAdmin(); fillRecoveryAdmin()
  // Add a real forward destination, then return to the empty form before editing again.
  fireEvent.click(screen.getByRole('button', { name: 'Close dialog', exact: true }))
  let leave = await screen.findByRole('dialog', { name: 'Leave without saving?' })
  await act(async () => { fireEvent.click(within(leave).getByRole('button', { name: 'Leave' })) })
  await waitFor(() => {
    expect(location.hash).toBe('#/admins')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
  await act(async () => { history.forward() })
  await screen.findByRole('dialog', { name: /^Add Admin/ })
  await act(async () => { location.hash = 'account' })
  await screen.findByRole('heading', { name: ownerProfile.name })
  expect(screen.getByText(ownerProfile.email)).toBeVisible()
  await act(async () => { history.back() })
  await screen.findByRole('dialog', { name: /^Add Admin/ }); fillRecoveryAdmin()
  await outage(state)
  for (const traverse of [() => history.forward(), () => { location.hash = 'clients' }]) {
    await expectDraftRestored(traverse)
    expect(screen.getByLabelText('Staff name')).toHaveValue('Recovery Staff')
  }
  await expectDraftRestored(() => history.back())
  fireEvent.click(screen.getByRole('button', { name: 'Close dialog', exact: true }))
  leave = await screen.findByRole('dialog', { name: 'Leave without saving?' })
  await act(async () => { fireEvent.click(within(leave).getByRole('button', { name: 'Leave' })) })
  await waitFor(() => expect(location.hash).toBe('#/admins'))
  expect(screen.queryByText(/Your Admin setup progress is retained/)).not.toBeInTheDocument()
  await act(async () => { history.forward() })
  await waitFor(() => expect(location.hash).toBe('#/admins/new'))
  await recover(state)
  expect(screen.getByLabelText('Staff name')).toHaveValue('')
})
it.each(['same Owner', 'different Admin'])('keeps a newer verified %s login when an old Admin request expires', async mode => {
  const state = recoveryApp(); let finish
  state.post = () => new Promise(resolve => { finish = resolve })
  await screen.findByRole('dialog', { name: /^Add Admin/ }); fillRecoveryAdmin()
  await submitAdmin()
  await waitFor(() => expect(state.posts).toHaveLength(1))
  state.token = 'b'.repeat(64)
  if (mode === 'different Admin') state.user = { ...state.user, id: directoryId(91), role: 'admin', name: 'New Admin' }
  await act(async () => { window.dispatchEvent(new Event('focus')) })
  await waitFor(() => expect(document.querySelector('.portal-shell')).toHaveAttribute('data-user-id', state.user.id))
  if (mode === 'same Owner') {
    await waitFor(() => expect(screen.getByLabelText('Staff name')).toHaveValue(''))
    fireEvent.change(screen.getByLabelText('Staff name'), { target: { value: 'New session draft' } })
  }
  await act(async () => { finish(failure('SESSION_EXPIRED')) })
  expect(document.querySelector('.portal-shell')).toHaveAttribute('data-user-id', state.user.id)
  expect(screen.queryByRole('heading', { name: 'Sign In' })).not.toBeInTheDocument()
  if (mode === 'same Owner') expect(screen.getByLabelText('Staff name')).toHaveValue('New session draft')
  expect(state.posts).toHaveLength(1)
})
it('still ends the current login on a genuine terminal Admin request expiry', async () => {
  const state = recoveryApp()
  state.post = async () => { state.user = null; return failure('SESSION_EXPIRED') }
  await screen.findByRole('dialog', { name: /^Add Admin/ }); fillRecoveryAdmin()
  await submitAdmin()
  await waitFor(() => expect(document.querySelector('.portal-shell')).toBeNull())
  expect(screen.queryByText(/Your Admin setup progress is retained/)).not.toBeInTheDocument()
  expect(screen.queryByLabelText('Staff name')).not.toBeInTheDocument()
})

it.each(['before submit', 'during preflight', 'directory pending', 'directory failed', 'role changed'])('does not submit an old Admin draft when the session changes %s', async timing => {
  const state = recoveryApp()
  state.post = createdAdminResponse
  await screen.findByRole('dialog', { name: /^Add Admin/ }); fillRecoveryAdmin()
  let release, entered = false
  if (timing === 'during preflight') {
    state.session = () => { entered = true; state.session = null; return new Promise(resolve => { release = resolve }) }
    await submitAdmin()
    await waitFor(() => expect(entered).toBe(true))
  }
  state.token = 'b'.repeat(64)
  if (timing === 'role changed') state.user = { ...state.user, id: directoryId(92), role: 'admin', name: 'Replacement Admin' }
  if (timing.startsWith('directory')) {
    state.directoryRead = () => { entered = true; return new Promise(resolve => { release = resolve }) }
    await act(async () => { window.dispatchEvent(new Event('focus')) })
    await waitFor(() => expect(entered).toBe(true))
  }
  if (timing === 'during preflight') {
    await act(async () => { release(jsonResponse({ ...sessionInfo(), csrfToken: state.token })) })
  } else {
    await submitAdmin()
  }
  if (timing.startsWith('directory')) {
    state.directoryRead = null
    await act(async () => { release(timing === 'directory failed' ? failure('service_unavailable', 503) : jsonResponse(directoryData())) })
  }
  if (timing === 'directory failed') {
    await waitFor(() => expect(screen.queryByDisplayValue('Recovery Staff')).toBeNull())
    expect(screen.queryByText(/Your Admin setup progress is retained/)).not.toBeInTheDocument()
    fireEvent.focus(window)
  }
  if (timing === 'role changed') {
    await waitFor(() => expect(document.querySelector('.portal-shell')).toHaveAttribute('data-user-id', state.user.id))
    expect(screen.queryByLabelText('Staff name')).not.toBeInTheDocument()
  } else {
    await waitFor(() => expect(screen.getByLabelText('Staff name')).toHaveValue(''))
  }
  expect(state.posts).toHaveLength(0)
  if (timing === 'before submit') {
    fillRecoveryAdmin()
    await submitAdmin()
    await screen.findByRole('button', { name: 'View Recovery Staff' })
    expect(state.posts).toHaveLength(1)
    expect(state.posts[0].headers['X-CSRF-Token']).toBe(state.token)
  }
})

async function submitAdmin() {
  const next = screen.queryByRole('button', { name: 'Continue' })
  if (next) fireEvent.click(next)
  const invite = within(screen.getByRole('form', { name: 'Admin creation' })).queryByRole('button', { name: 'Create Admin', exact: true })
  if (invite) {
    fireEvent.click(invite)
    const dialog = screen.queryByRole('dialog', { name: /^Create .+\?$/ })
    if (dialog) await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm', description: 'Create Admin' })) })
  }
}

it('uses a verified email request on the active Admin profile without replacing the Owner login', async () => {
  const id = directoryId(87)
  const detail = { id, version: 3, status: 'active', role: 'admin', approvalNeeded: defaultAdminApprovals(),
    details: { name: 'Operations Admin', email: 'ops@example.test', phone_country_code: '+65', phone_number: '91234567', birthday: '1990-01-02', gender: 'Female' } }
  const pending = { id: directoryId(99), email: 'verified@example.test', state: 'pending', signedOut: false }
  const requests = []
  const fetchImpl = vi.fn(async (url, request) => {
    if (url.endsWith('/auth/policy')) return jsonResponse(authPolicy)
    if (url.endsWith('/me') || url.endsWith('/auth/session')) return jsonResponse(sessionInfo())
    if (url.endsWith('/api/directory')) return jsonResponse({ ...directoryData(), trainerEmailVerification: true, trainerEmailWrites: true })
    if (url.endsWith('/api/staff/admins/' + id)) return jsonResponse(detail)
    if (url.endsWith('/api/staff/admins/' + id + '/email-change')) {
      if (request.method === 'GET') return jsonResponse({ change: null })
      requests.push(JSON.parse(request.body))
      return jsonResponse(pending)
    }
    if (url.endsWith('/auth/email-change/' + pending.id + '/verify')) {
      requests.push(JSON.parse(request.body))
      detail.details.email = pending.email
      detail.version++
      return jsonResponse({ ...pending, state: 'completed' })
    }
    throw new Error('Unexpected route ' + url)
  })
  show('admins/' + id, { services: createConfiguredPortalServices({ mode: 'api', baseUrl: 'https://api.example', fetchImpl }) })
  fireEvent.click(await screen.findByRole('button', { name: 'Change Login Email' }))
  fireEvent.change(await screen.findByLabelText('New Admin login email'), { target: { value: pending.email } })
  fireEvent.click(screen.getByRole('button', { name: 'Send code' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Confirm' }))
  fireEvent.change(await screen.findByLabelText('Email verification code'), { target: { value: '123456' } })
  fireEvent.click(screen.getByRole('button', { name: 'Verify Email' }))
  await waitFor(() => expect(requests).toEqual([{ email: pending.email, expectedVersion: 3 }, { code: '123456' }]))
  await waitFor(() => expect(screen.getByLabelText('Admin login email')).toHaveTextContent(pending.email))
  expect(screen.getByRole('heading', { name: 'Operations Admin' })).toBeVisible()
})
