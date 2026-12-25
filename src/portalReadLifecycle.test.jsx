import { staleRecord } from './services/mockDb.js'
import { StrictMode } from 'react'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import App from './App.jsx'
import { ActionConfirmationProvider } from './components/ActionConfirmationProvider.jsx'
import { EditGuardProvider } from './components/EditGuardProvider.jsx'
import { NotificationProvider } from './components/NotificationProvider.jsx'
import { PortalDataProvider } from './components/PortalDataProvider.jsx'
import usePortalData from './hooks/usePortalData.js'
import { createConfiguredPortalServices } from './services/defaultPortalServices.js'
import { authPolicy, jsonResponse, sessionInfo } from './test/api.js'
import { emptyDirectory, portalContextData } from './test/directory.js'
import { calendarData } from './test/sessionReads.js'

afterEach(() => { cleanup(); vi.restoreAllMocks() })

function ConnectionStatus() {
  const { noConnection, snapshot } = usePortalData()
  return <output>{noConnection ? 'Offline' : snapshot?.user?.name ?? 'Loading'}</output>
}

it('refreshes the rolling Singapore week at midnight without showing an unloaded day as empty', async () => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] })
  vi.setSystemTime(new Date('2026-09-22T05:00:00Z'))
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
  window.history.replaceState({}, '', '/#/dashboard')
  const week = (businessDate, serverAt, booked) => ({
    user: sessionInfo().user, sessionGeneration: 1, policy: { timeZone: 'Asia/Singapore' },
    capabilities: { readCaching: true, apiBackedWorkflows: true, sessionReads: true },
    businessDate, serverAt, directoryReceivedAt: Date.now(),
    data: { clients: [], trainers: [], packages: [], messages: [],
      sessions: [{ id: 'booked', date: booked, from: '10:00', to: '11:00', scheduleState: 'booked' }] },
  })
  let release
  const nextWeek = new Promise(resolve => { release = resolve })
  const load = vi.fn().mockResolvedValueOnce(week('2026-09-22', '2026-09-22T15:59:59.750Z', '2026-09-22')).mockReturnValue(nextWeek)
  try {
    const view = render(<NotificationProvider><ActionConfirmationProvider><EditGuardProvider>
      <App services={{ load }} />
    </EditGuardProvider></ActionConfirmationProvider></NotificationProvider>)
    await act(async () => { await vi.advanceTimersByTimeAsync(249) })
    expect(load).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: 'Show sessions for 2026-09-22' })).toHaveAttribute('aria-current', 'date')
    await act(async () => { await vi.advanceTimersByTimeAsync(1) })
    expect(load).toHaveBeenCalledTimes(2)
    expect(load.mock.calls[1][0]).toMatchObject({ passive: true, resources: ['calendar'] })
    expect(screen.getByRole('button', { name: 'Show sessions for 2026-09-22' })).toBeVisible()
    expect(view.container.querySelector('[data-date="2026-09-29"]')).toBeNull()
    const fresh = week('2026-09-23', '2026-09-22T16:00:00Z', '2026-09-29')
    await act(async () => {
      load.mock.calls[1][0].onSnapshot({ ...fresh, data: { ...fresh.data, sessions: [] },
        pendingResources: ['calendar'], resources: { calendar: { ready: false, loading: true } } })
    })
    expect(view.container.querySelector('[data-date="2026-09-29"]')).toHaveTextContent('Loading session count…')
    await act(async () => { release(fresh) })
    expect(screen.getByRole('button', { name: 'Show sessions for 2026-09-29' })).toBeVisible()
    expect(screen.queryByText('Loading session count…')).not.toBeInTheDocument()
    expect(view.container.querySelector('[data-date="2026-09-23"]')).toHaveAttribute('aria-current', 'date')
    await act(async () => { await vi.advanceTimersByTimeAsync(30000) })
    expect(load).toHaveBeenCalledTimes(2)
  } finally {
    cleanup()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  }
})

it.each(['succeeds', 'loses its connection'])('finishes warming for the replacement Provider when a retired week %s', async outcome => {
  window.history.replaceState({}, '', '/#/dashboard')
  const weeks = ['2026-09-22', '2026-09-29', '2026-10-06', '2026-10-13']
  const identity = { ...sessionInfo(), readCaching: true }
  const directory = { ...emptyDirectory(), businessDate: weeks[0], sessionReads: true, personalMessages: true, readCaching: true }
  const { id, name, email } = identity.user
  const profile = { id, name, email, version: 1, phone_country_code: '+65', phone_number: '90000000', birthday: '1990-01-01', gender: 'Male' }
  const emptyWeek = { viewerId: identity.user.id, sessions: [], clients: [], trainers: [], purchases: [] }
  const startedWeeks = []
  let releaseWeek, releaseSessionPage
  const heldWeek = new Promise(resolve => { releaseWeek = resolve })
  const heldSessionPage = new Promise(resolve => { releaseSessionPage = resolve })
  const fetchImpl = vi.fn(async raw => {
    const { pathname, searchParams } = new URL(raw)
    if (pathname === '/auth/policy') return jsonResponse(authPolicy)
    if (pathname === '/me') return jsonResponse(identity)
    if (pathname === '/api/portal/context') return jsonResponse(portalContextData(identity, directory))
    if (pathname === '/api/owner-profile') return jsonResponse(profile)
    if (pathname === '/auth/email-change') return jsonResponse({ change: null })
    if (pathname === '/api/portal/summary') return jsonResponse({ identity, unread: 0, renewalCount: 0, approvalCount: 0, renewals: [] })
    if (pathname === '/api/portal/sessions') {
      // Hold the replacement's next priority group while the retired week settles.
      await heldSessionPage
      return jsonResponse({ identity, query: '', period: 'upcoming', status: '', start: null, end: null,
        page: 1, pageCount: 1, total: 0, businessDate: weeks[0], value: emptyWeek })
    }
    if (pathname !== '/api/portal/view') throw new Error(`Unexpected path ${pathname}`)
    const start = searchParams.get('start')
    const retired = start === weeks[1] && !startedWeeks.includes(start)
    startedWeeks.push(start)
    let value = emptyWeek
    if (retired) {
      await heldWeek
      if (outcome === 'loses its connection') throw new TypeError('Connection lost')
      value = calendarData()
      value.sessions[0].date = start
    }
    return jsonResponse({ identity, view: 'calendar', start, end: searchParams.get('end'), subject: null, scope: null,
      revision: (retired ? 'a' : 'b').repeat(64), unchanged: false, value })
  })
  const services = createConfiguredPortalServices({ mode: 'api', baseUrl: 'https://api.example', fetchImpl })
  const activity = vi.spyOn(services, 'setReadActivity')
  const provider = key => <StrictMode><PortalDataProvider key={key} services={services}><ConnectionStatus /></PortalDataProvider></StrictMode>
  const view = render(provider('original'))
  try {
    await waitFor(() => expect(startedWeeks).toEqual(weeks.slice(0, 2)))
    view.rerender(provider('replacement'))
    await waitFor(() => expect(startedWeeks).toEqual([weeks[0], weeks[1], ...weeks.slice(1)]))
    await waitFor(() => expect(fetchImpl.mock.calls.some(([url]) => new URL(url).pathname === '/api/portal/sessions')).toBe(true))
    const requests = fetchImpl.mock.calls.length
    await act(async () => { releaseWeek() })
    const currentWeek = await services.readPortalView({ view: 'calendar', start: weeks[1], end: '2026-10-05' })
    expect(currentWeek.data.sessions).toEqual([])
    expect(currentWeek.revision).toBe('b'.repeat(64))
    expect(fetchImpl).toHaveBeenCalledTimes(requests)
    expect(activity.mock.calls.some(([state]) => state.connected === false)).toBe(false)
    // The replacement is still preparing its held session page; no partial Dashboard.
    expect(screen.getByRole('status')).toHaveTextContent('Loading')
  } finally {
    view.unmount()
    releaseWeek()
    releaseSessionPage()
  }
})

it('publishes scoped validated inbox counts centrally without overwriting a newer summary', async () => {
  let portal
  function Probe() { portal = usePortalData(); return <output>{portal.snapshot?.unreadCount ?? 'loading'}</output> }
  let snapshot = { user: sessionInfo().user, sessionGeneration: 1, data: {}, policy: {}, homeSummary: { unread: 2 }, resources: { summary: { validatedAt: 100 } } }
  const services = { load: vi.fn(async () => snapshot), readInboxPage: vi.fn().mockResolvedValue({ unread: 0, validatedAt: 200 }) }
  render(<PortalDataProvider services={services}><Probe /></PortalDataProvider>)
  await screen.findByText('2')
  await act(async () => portal.services.readInboxPage({}))
  expect(screen.getByText('0')).toBeVisible()
  snapshot = { ...snapshot, homeSummary: { unread: 3 }, resources: { summary: { validatedAt: 300 } } }
  await act(async () => portal.refresh())
  expect(screen.getByText('3')).toBeVisible()
  services.readInboxPage.mockResolvedValue({ unread: 1, validatedAt: 150 })
  await act(async () => portal.services.readInboxPage({}))
  expect(screen.getByText('3')).toBeVisible()
})

it('uses the inbox count without a Home summary and rejects reversed older observations', async () => {
  let portal
  function Probe() { portal = usePortalData(); return <output>{portal.snapshot?.unreadCount ?? 'unknown'}</output> }
  const snapshot = { user: sessionInfo().user, sessionGeneration: 1, data: {}, policy: {} }
  const services = { load: vi.fn(async () => snapshot), readInboxPage: vi.fn().mockResolvedValue({ unread: 7, validatedAt: 100, observedAt: 50 }) }
  render(<PortalDataProvider services={services}><Probe /></PortalDataProvider>)
  await waitFor(() => expect(portal.snapshot?.user).toBeTruthy())
  await act(async () => portal.services.readInboxPage({}))
  expect(screen.getByText('7')).toBeVisible()
  services.readInboxPage.mockResolvedValue({ unread: 9, validatedAt: 200, observedAt: 40 })
  await act(async () => portal.services.readInboxPage({}))
  expect(screen.getByText('7')).toBeVisible()
})


it.each(['dashboard', 'sessions/prepared'])('keeps cache peeks synchronous and prioritizes the requested %s route', async path => {
  window.history.replaceState({}, '', `/#/${path}`)
  const retained = { value: { items: [{ id: 'prepared' }] }, validatedAt: Date.now() }
  const recovery = { pending: null }
  const observed = []
  function Probe() {
    const { services, snapshot } = usePortalData()
    if (snapshot?.user) observed.push([services.peekRead({ key: 'clients/page=1' }), services.peekRecovery({ resource: 'content' })])
    return <output>{snapshot?.user ? 'Ready' : 'Loading'}</output>
  }
  const services = {
    load: vi.fn().mockResolvedValue({ user: sessionInfo().user, sessionGeneration: 1, data: {}, policy: {} }),
    peekRead: vi.fn(() => retained), peekRecovery: vi.fn(() => recovery),
  }
  render(<PortalDataProvider services={services}><Probe /></PortalDataProvider>)
  await screen.findByText('Ready')
  expect(services.load).toHaveBeenCalledWith(expect.objectContaining({ prepareInitial: path === 'dashboard' }))
  expect(observed.length).toBeGreaterThan(0)
  for (const [value, command] of observed) { expect(value).toBe(retained); expect(command).toBe(recovery) }
})

it('retains update preparation across the daily MFA gate on a restored non-dashboard route', async () => {
  history.replaceState({ fitfinityUpdate: true, fitfinityPath: 'clients' }, '', '/#/clients')
  const session = { user: sessionInfo().user, sessionGeneration: 1, policy: {} }
  const services = { load: vi.fn()
    .mockResolvedValueOnce({ ...session, data: null, dailyMfa: { state: 'locked' } })
    .mockResolvedValue({ ...session, data: {}, dailyMfa: { state: 'ready' } }) }
  let portal
  function Probe() {
    portal = usePortalData()
    return <output>{portal.snapshot?.dailyMfa.state}</output>
  }
  render(<PortalDataProvider services={services}><Probe /></PortalDataProvider>)
  await screen.findByText('locked')
  expect(history.state).toEqual({ fitfinityPath: 'clients' })
  history.replaceState({}, '', '/#/clients')
  await act(async () => portal.refresh({ waitForBackground: true }))
  await screen.findByText('ready')
  await act(async () => portal.refresh())
  expect(services.load.mock.calls.map(([options]) => options.prepareInitial)).toEqual([true, true, false])
})

it('refreshes a stale demo record once without replaying the rejected command', async () => {
  let portal
  function Probe() {
    portal = usePortalData()
    return <output>{portal.snapshot?.data.packages[0].name}</output>
  }
  const snapshot = name => ({ user: sessionInfo().user, data: { packages: [{ name }] }, policy: {} })
  const load = vi.fn().mockResolvedValueOnce(snapshot('Original')).mockResolvedValue(snapshot('Updated elsewhere'))
  const save = vi.fn().mockRejectedValue(staleRecord('Package changed.'))
  render(<PortalDataProvider services={{ load, packageService: { save } }}><Probe /></PortalDataProvider>)
  await screen.findByText('Original')
  await act(async () => {
    await expect(portal.services.packageService.save({})).rejects.toThrow('Package changed.')
  })
  expect(screen.getByText('Updated elsewhere')).toBeVisible()
  expect(load).toHaveBeenCalledTimes(2)
  expect(save).toHaveBeenCalledOnce()
})
