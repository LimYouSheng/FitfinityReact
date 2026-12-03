import { PORTAL_NAVIGATION } from './hooks/usePortalData.js'
import { PortalDataProvider } from './components/PortalDataProvider.jsx'
import usePortalData from './hooks/usePortalData.js'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import App from './App.jsx'
import { ActionConfirmationProvider } from './components/ActionConfirmationProvider.jsx'
import { EditGuardProvider } from './components/EditGuardProvider.jsx'
import { NotificationProvider } from './components/NotificationProvider.jsx'
import { createConfiguredPortalServices } from './services/defaultPortalServices.js'
import { authPolicy, failure, jsonResponse, sessionInfo } from './test/api.js'
import { directoryData, directoryId } from './test/directory.js'

afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals() })
function show(route = 'dashboard', data = directoryData(), authentication = {}) {
  window.history.replaceState({}, '', `/#${route}`)
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
  const state = { data, unavailable: false, signedIn: true, ...authentication }
  const fetchImpl = vi.fn(async url => {
    const path = new URL(url, 'https://api.example').pathname
    if (path === '/auth/policy') return jsonResponse(authPolicy)
    if (path === '/auth/refresh') { state.accessExpired = false; return jsonResponse({ refreshed: true }) }
    if (path === '/me' && state.accessExpired) return failure('TOKEN_EXPIRED')
    if (path === `/api/clients/${directoryId(7)}/progress` && state.data.sessionOutcomeWrites) return jsonResponse({ clientId: directoryId(7), exercises: [] })
    if (path.endsWith('/notes') && state.notesRead) return state.notesRead
    if (path === '/api/exercise-library' && state.libraryRead) return state.libraryRead
    if (path === '/api/directory') return state.unavailable ? failure('service_unavailable', 503) : jsonResponse(state.data)
    if (path === '/auth/sign-out') { state.signedIn = false; return jsonResponse({ signedOut: true }) }
    if (path === '/auth/daily-mfa/verify') { state.dailyMfa = { state: 'ready', serverTime: new Date().toISOString(), nextCheckAt: new Date(Date.now() + 86400000).toISOString() }; return jsonResponse({ verifiedAt: new Date().toISOString() }) }
    if (path === '/me' || path === '/auth/session') return state.signedIn ? jsonResponse({ ...sessionInfo(), ...(state.expiresAt ? { expiresAt: state.expiresAt } : {}), ...(state.dailyMfa ? { dailyMfa: state.dailyMfa } : {}) }) : failure('SESSION_EXPIRED')
    throw new Error(`Unexpected path ${path}`)
  })
  state.fetch = fetchImpl
  const services = createConfiguredPortalServices({ mode: 'api', baseUrl: 'https://api.example', fetchImpl })
  render(<NotificationProvider><ActionConfirmationProvider><EditGuardProvider><App services={services} /></EditGuardProvider></ActionConfirmationProvider></NotificationProvider>)
  return state
}
function tab(label) {
  const menu = document.querySelector('details.profile-menu')
  menu?.setAttribute('open', '')
  fireEvent.click(within(menu).getByRole('button', { name: label, exact: true }))
}
it('locks the mounted page on daily MFA and resumes the same search without replaying writes', async () => {
  const state = show('clients')
  const search = await screen.findByRole('textbox', { name: /search client/i })
  fireEvent.change(search, { target: { value: 'Amanda' } })
  state.dailyMfa = { state: 'locked', serverTime: new Date().toISOString(), nextCheckAt: new Date(Date.now() - 1000).toISOString() }
  const before = state.fetch.mock.calls.length
  await act(async () => { window.dispatchEvent(new Event('focus')) })
  const lock = await screen.findByRole('dialog', { name: 'Unlock your account' })
  expect(search).not.toBeVisible()
  expect(search.closest('[inert]')).not.toBeNull()
  expect(search).toHaveValue('Amanda')
  expect(state.fetch.mock.calls.slice(before).filter(([url]) => url.includes('/api/'))).toHaveLength(0)
  fireEvent.change(within(lock).getByLabelText('Authenticator code'), { target: { value: '123456' } })
  fireEvent.click(within(lock).getByRole('button', { name: 'Verify' }))
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Unlock your account' })).not.toBeInTheDocument())
  expect(screen.getByRole('textbox', { name: /search client/i })).toBe(search)
  expect(search).toHaveValue('Amanda')
  const writes = state.fetch.mock.calls.filter(([, options]) => options.method === 'POST')
  expect(writes.map(([url]) => new URL(url).pathname)).toEqual(['/auth/daily-mfa/verify'])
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
  else await screen.findByRole('textbox', { name: /search client/i })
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
  expect(screen.getByRole('textbox', { name: /search client/i })).toBeVisible()
  expect(state.fetch).not.toHaveBeenCalled()
  expect(screen.queryByText('Your session has ended. Sign in again.')).not.toBeInTheDocument()
})
it('shows real client/package details through existing pages and preserves Back navigation', async () => {
  show()
  await screen.findByRole('heading', { name: 'Your account' })
  fireEvent.click(screen.getByRole('button', { name: 'View Clients' }))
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
  expect(screen.getByText('10:00am–11:00am')).toBeVisible()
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
  expect(await screen.findByRole('heading', { name: 'Progress Packages' })).toBeVisible()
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
  expect(screen.getByText('Your session has ended. Sign in again.')).toBeVisible()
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

it('does not reload a healthy page when its current navigation item is selected again', async () => {
  const state = show('clients')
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
