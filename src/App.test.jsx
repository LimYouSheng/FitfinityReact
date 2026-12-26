import { webcrypto } from 'node:crypto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import App from './App.jsx'
import { formatDate } from './utils/date.js'
import { ActionConfirmationProvider } from './components/ActionConfirmationProvider.jsx'
import { EditGuardProvider } from './components/EditGuardProvider.jsx'
import { NotificationProvider } from './components/NotificationProvider.jsx'
// Load the real demo adapter with the fixture. Transpiling its lazy imports
// on the first navigation can consume the entire DOM assertion window.
import './services/mockPortalAdapter.js'
import { mockDb } from './services/mockDb.js'
import { MOCK_SESSION_KEY } from './services/authService.js'
import { mockAccountPassword } from './data/mockPolicy.js'
import { drawSignature } from './test/drawSignature.js'
import { portalServices } from './services/defaultPortalServices.js'
import { withBusyCalendar } from './test/fixtures/calendar.js'
import * as progressPdf from './features/clients/progressReportPdf.jsx'

function profileTab(name) {
  const menu = document.querySelector('details.profile-menu')
  menu?.setAttribute('open', '')
  fireEvent.click(within(menu).getByRole('button', { name, exact: true }))
}

it('restores client history tab and page through a session, Back, Forward and a data refresh', async () => {
  // Exercise real routing, services and persistence without artificial demo
  // transport latency. Native history traversal remains asynchronous.
  vi.spyOn(await import('./services/mockDb.js'), 'delay').mockResolvedValue()
  mockDb.mutate(db => {
    const source = db.sessions.find(item => item.id === 's0')
    // Equal start times sort by ID in both the API and demo. Insert in reverse
    // so page two starts at history-10 only if that tie-breaker is applied.
    db.sessions = Array.from({ length: 22 }, (_, index) => ({
      ...source, id: `history-${String(index).padStart(2, '0')}`, clientId: 'c1',
      status: 'completed', date: '2026-08-01', sessionNumber: index + 1,
    })).reverse()
  })
  await act(async () => { show('clients/c1') })
  const content = () => within(document.querySelector('main.content'))
  const identity = () => within(document.querySelector('main.content .profile-identity-card'))
  // Observe the actual destination before asking for its accessible heading;
  // querying a missing role on the old page repeatedly builds large diagnostics.
  const clientHistory = async () => {
    await waitFor(() => {
      expect(location.hash).toBe('#/clients/c1')
      expect(document.querySelector('main.content [aria-label="Session History"]')).toBeInTheDocument()
    })
    const list = content().getByLabelText('Session History')
    expect(within(list.closest('section')).getByRole('heading', { name: 'Session History' })).toBeVisible()
    return list
  }
  const sessionOverview = async () => {
    await waitFor(() => {
      expect(location.hash).toBe('#/sessions/history-10')
      expect(document.querySelector('main.content .session-overview-panel')).toBeInTheDocument()
    })
    expect(within(document.querySelector('main.content .session-overview-panel')).getByRole('heading', { name: 'Session Overview' })).toBeVisible()
  }
  await waitFor(() => expect(document.querySelector('main.content .profile-identity-card h1')).toHaveTextContent('Amanda Lim'))
  expect(identity().getByRole('heading', { name: 'Amanda Lim' })).toBeVisible()
  await act(async () => { profileTab('Session History') })
  await act(async () => { click('Next') })
  const list = await clientHistory()
  const first = list.firstElementChild.textContent
  await act(async () => { fireEvent.click(within(list.firstElementChild).getByRole('button', { name: 'View', exact: true })) })
  await sessionOverview()
  await act(async () => { click('Back') })
  const restored = await clientHistory()
  expect(content().getByLabelText('List pages')).toHaveTextContent('Page 2 of 3')
  expect(restored.firstElementChild).toHaveTextContent(first)
  mockDb.mutate(db => { db.clients.find(client => client.id === 'c1').name = 'Amanda Refreshed' })
  await act(async () => { window.dispatchEvent(new Event('focus')) })
  // Wait for evidence of the new snapshot, not the heading already on screen.
  await waitFor(() => expect(document.querySelector('main.content .profile-identity-card h1')).toHaveTextContent('Amanda Refreshed'))
  expect(identity().getByRole('heading', { name: 'Amanda Refreshed' })).toBeVisible()
  expect((await clientHistory()).firstElementChild).toHaveTextContent(first)
  await act(async () => { history.forward() })
  await sessionOverview()
  await act(async () => { history.back() })
  expect((await clientHistory()).firstElementChild).toHaveTextContent(first)
  expect(content().getByLabelText('List pages')).toHaveTextContent('Page 2 of 3')
})

it('restores nested trainer assigned-client filters after returning from a client profile', async () => {
  mockDb.mutate(db => {
    const source = db.clients[0]
    db.clients.push(...Array.from({ length: 12 }, (_, index) => ({ ...structuredClone(source), id: `assigned-${index}`, name: `Assigned ${index}`, email: `assigned-${index}@example.com` })))
  })
  show('trainers/t1')
  await screen.findByRole('heading', { name: 'Marcus Tan' })
  profileTab('Assigned Clients')
  const assigned = screen.getByLabelText('Assigned client list')
  expect(assigned.querySelectorAll('.compact-list-row')).toHaveLength(10)
  click('Next')
  expect(assigned.querySelectorAll('.compact-list-row')).toHaveLength(3)
  fireEvent.click(within(assigned).getAllByRole('button', { name: /^View / })[0])
  await screen.findByRole('heading', { name: 'General Information' })
  click('Back')
  await screen.findByRole('heading', { name: 'Assigned Clients' })
  expect(screen.getByLabelText('List pages')).toHaveTextContent('Page 2 of 2')
  const assignedSearch = screen.getByLabelText('Search assigned clients')
  const fullQuery = '𠀀' + 'a'.repeat(399)
  change('Search assigned clients', fullQuery + 'x')
  expect(assignedSearch).toHaveValue(fullQuery)
  change('Search assigned clients', 'Amanda\tLim')
  expect(assignedSearch).toHaveValue('Amanda Lim')
  change('Search assigned clients', 'Amanda')
  fireEvent.click(within(screen.getByLabelText('Assigned client list')).getByRole('button', { name: 'View Amanda Lim' }))
  await screen.findByRole('heading', { name: 'Amanda Lim' })
  profileTab('Progress')
  click('Back')
  await screen.findByRole('heading', { name: 'Assigned Clients' })
  expect(screen.getByLabelText('Search assigned clients')).toHaveValue('Amanda')
  expect(screen.getByLabelText('Assigned client list')).toHaveTextContent('Amanda Lim')
})

it('restores list filters after detail navigation and isolates view state when switching account', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-09-02T04:00:00Z'))
  mockDb.mutate(db => {
    const future = db.sessions.find(session => session.id === 's2')
    db.sessions = [
      ...db.sessions.filter(session => ['s0', 's1', 's2'].includes(session.id)),
      { ...future, id: 'later-time', from: '20:00', to: '21:00' },
      { ...future, id: 'other-trainer', trainerId: 't2', date: '2026-09-08' },
    ]
  })
  show('sessions')
  await screen.findByRole('heading', { name: 'Sessions', exact: true })
  expect(screen.getByLabelText('Filter sessions by period')).toHaveValue('upcoming')
  let rows = screen.getByLabelText('Session list').querySelectorAll('article')
  expect(rows).toHaveLength(4)
  expect(rows[0]).toHaveTextContent('02/09/2026')
  expect(screen.getByLabelText('Session list')).not.toHaveTextContent('31/08/2026')
  change('Filter sessions by period', 'all')
  change('Search sessions', 'Amanda')
  rows = screen.getByLabelText('Session list').querySelectorAll('article')
  expect(rows).toHaveLength(5)
  const expectedOrder = [
    ['02/09/2026', '18:00–19:00'],
    ['07/09/2026', '18:00–19:00'],
    ['07/09/2026', '20:00–21:00'],
    ['08/09/2026', '18:00–19:00'],
    ['31/08/2026', '18:00–19:00'],
  ]
  function checkOrder(items, order = expectedOrder) {
    expect(items).toHaveLength(order.length)
    order.forEach(([date, time], index) => {
      expect(items[index]).toHaveTextContent(date)
      expect(items[index]).toHaveTextContent(time)
    })
  }
  checkOrder(rows)
  fireEvent.click(within(rows[0]).getByRole('button', { name: /View session/ }))
  await screen.findByRole('heading', { name: 'Session Overview' })
  click('Back')
  await screen.findByRole('heading', { name: 'Sessions', exact: true })
  expect(screen.getByLabelText('Filter sessions by period')).toHaveValue('all')
  expect(screen.getByLabelText('Search sessions')).toHaveValue('Amanda')
  checkOrder(screen.getByLabelText('Session list').querySelectorAll('article'))
  click('Clients')
  await screen.findByRole('heading', { name: 'Clients' })
  change('Search client', 'Amanda')
  change('Filter clients by type', 'Individual')
  click('View Amanda Lim')
  await screen.findByRole('heading', { name: 'Amanda Lim' })
  click('Back')
  await screen.findByRole('heading', { name: 'Clients' })
  expect(screen.getByLabelText('Search client')).toHaveValue('Amanda')
  expect(screen.getByLabelText('Filter clients by type')).toHaveValue('Individual')
  change('Demo identity', 'u-marcus')
  await screen.findByRole('heading', { name: 'Welcome back, Marcus Tan' })
  click('Trainer section'); click('Clients')
  await screen.findByRole('heading', { name: 'Clients' })
  expect(screen.queryByLabelText('Filter clients by trainer')).not.toBeInTheDocument()
  expect(screen.getByLabelText('Search client')).toHaveValue('')
  expect(screen.getByLabelText('Filter clients by type')).toHaveValue('')
  click('Sessions')
  await screen.findByRole('heading', { name: 'Sessions', exact: true })
  expect(screen.getByLabelText('Filter sessions by period')).toHaveValue('upcoming')
  expect(screen.getByLabelText('Search sessions')).toHaveValue('')
  expect(screen.getByLabelText('Session list').querySelectorAll('article')).toHaveLength(4)
  change('Filter sessions by period', 'all')
  rows = screen.getByLabelText('Session list').querySelectorAll('article')
  expect(rows).toHaveLength(5)
  checkOrder(rows, expectedOrder)
  expect(rows[3]).toHaveTextContent('Rachel Ong')
  change('Filter sessions by period', 'history')
  expect(screen.getByLabelText('Session list').querySelectorAll('article')).toHaveLength(1)
  expect(screen.getByLabelText('Session list')).toHaveTextContent('31/08/2026')
})

function show(path='dashboard',signedIn=true,services) {
  if(signedIn) localStorage.setItem(MOCK_SESSION_KEY,JSON.stringify({userId:'u-owner',expiresAt:Date.now()+3600000}))
  window.history.replaceState(null,'',`/#/${path}`)
  return render(<NotificationProvider><ActionConfirmationProvider><EditGuardProvider><App services={services}/></EditGuardProvider></ActionConfirmationProvider></NotificationProvider>)
}
const change=(name,value)=>fireEvent.change(screen.getByLabelText(name),{target:{value}})
const click = name => {
  // Preserve role/name/visibility checks while avoiding unrelated form/calendar controls.
  const scope = ['Back', 'Home', 'Open profile menu'].includes(name)
    ? within(document.querySelector('.topbar'))
    : ['Next', 'Previous'].includes(name) ? within(screen.getByLabelText('List pages')) : screen
  fireEvent.click(scope.getByRole('button', { name, exact: true }))
}
// Query the explicit button labels/mode group without computing accessible names
// for every calendar session. Native button and label checks remain.
const calendarDate = day => screen.getByLabelText(`Show sessions for ${day}`, { selector: 'button', exact: true })
const calendarDay = day => document.querySelector(`.calendar-day[data-date="${day}"]`)
const displayedCalendarDates = () => [...document.querySelectorAll('.calendar-day')].map(day => day.dataset.date)
const calendarMode = name => {
  const filters = screen.getByRole('button', { name: 'Calendar filters' })
  if (filters.getAttribute('aria-expanded') === 'false') fireEvent.click(filters)
  return within(screen.getByLabelText('Calendar view')).getByRole('button', { name, exact: true })
}
const closeCalendar = () => fireEvent.click(screen.getByLabelText('Close calendar sessions', { selector: 'button', exact: true }))
const septemberDates = Array.from({ length: 30 }, (_, index) => `2026-09-${String(index + 1).padStart(2, '0')}`)
function fixCalendarClock() {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-09-02T04:00:00Z'))
}
beforeEach(()=>{localStorage.clear();mockDb.reset();mockDb.mutate(db => { db.sessions.find(item => item.id === 's1').date = '2026-09-02'; db.sessions.find(item => item.id === 's2').date = '2026-09-07' });vi.stubGlobal('crypto',webcrypto);window.scrollTo=vi.fn();vi.stubGlobal('matchMedia', query => ({ matches: ['(min-width: 700px)', '(min-width: 781px)'].includes(query), addEventListener() {}, removeEventListener() {} }))})
afterEach(()=>{cleanup();vi.useRealTimers();vi.restoreAllMocks();vi.unstubAllGlobals()})

it('blocks account actions until a delayed switch commits and restores the current account after failure', async () => {
  let release
  const switchDemoIdentity = vi.fn().mockRejectedValueOnce(new Error('Account unavailable')).mockImplementation(async id => {
    await new Promise(resolve => { release = resolve })
    return portalServices.auth.switchDemoIdentity(id)
  })
  show('dashboard', true, { ...portalServices, auth: { ...portalServices.auth, switchDemoIdentity } })
  await screen.findByRole('heading', { name: 'Calendar' })
  change('Demo identity', 'u-marcus')
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Account unavailable'))
  expect(document.querySelector('.portal-shell')).toHaveAttribute('data-user-id', 'u-owner')
  expect(document.querySelector('.sidebar')).not.toHaveAttribute('inert')
  change('Demo identity', 'u-marcus')
  await screen.findByText('Switching account…')
  expect(document.querySelector('.sidebar')).toHaveAttribute('inert')
  expect(document.querySelector('.portal-main')).toHaveAttribute('inert')
  expect(document.querySelector('.portal-shell')).toHaveAttribute('data-user-id', 'u-owner')
  // Even a duplicate programmatic event cannot start another pending switch.
  change('Demo identity', 'u-daniel')
  expect(switchDemoIdentity).toHaveBeenCalledTimes(2)
  await act(async () => { release() })
  await waitFor(() => expect(document.querySelector('.portal-shell')).toHaveAttribute('data-user-id', 'u-marcus'))
  expect(document.querySelector('.portal-shell')).toHaveAttribute('aria-busy', 'false')
  expect(document.querySelector('.sidebar')).not.toHaveAttribute('inert')
  expect(screen.queryByText('Switching account…')).not.toBeInTheDocument()
})

it('M4 assembled app signs in, exposes a real calendar and signs out to an account form',async()=>{
  vi.spyOn(await import('./services/mockDb.js'), 'delay').mockResolvedValue()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-09-02T04:00:00Z'))
  await act(async () => { show('dashboard',false) })
  await screen.findByRole('heading',{name:'Sign in'})
  change('Account','u-owner');change('Password',mockAccountPassword)
  await act(async () => { click('Sign In') })
  // Calendar controls have a small owning region. Preserve accessible role/name
  // checks without rescanning every session button on each month transition.
  const period = name => fireEvent.click(within(document.querySelector('.calendar-toolbar')).getByRole('button', { name, exact: true }))
  expect(within(document.querySelector('.calendar-header')).getByRole('heading', { name: 'Calendar' })).toBeVisible()
  expect(calendarMode('Weekly')).toHaveAttribute('aria-pressed', 'true')
  expect(screen.queryByLabelText('Calendar date')).not.toBeInTheDocument()
  const initialWeek = ['2026-09-02', '2026-09-03', '2026-09-04', '2026-09-05', '2026-09-06', '2026-09-07', '2026-09-08']
  expect(displayedCalendarDates()).toEqual(initialWeek)
  period('Next calendar period')
  expect(displayedCalendarDates()).toEqual(['2026-09-09', '2026-09-10', '2026-09-11', '2026-09-12', '2026-09-13', '2026-09-14', '2026-09-15'])
  period('Previous calendar period')
  expect(displayedCalendarDates()).toEqual(initialWeek)
  fireEvent.click(calendarMode('Monthly'));expect(calendarMode('Monthly')).toHaveAttribute('aria-pressed','true')
  expect(screen.queryByLabelText('Calendar date')).not.toBeInTheDocument()
  expect(displayedCalendarDates()).toEqual(septemberDates)
  period('Next calendar period')
  expect(displayedCalendarDates()).toEqual(Array.from({ length: 31 }, (_, index) => `2026-10-${String(index + 1).padStart(2, '0')}`))
  expect(document.querySelector('.calendar-range option:checked')).toHaveTextContent('Oct 2026')
  period('Next calendar period')
  expect(displayedCalendarDates()).toEqual(Array.from({ length: 30 }, (_, index) => `2026-11-${String(index + 1).padStart(2, '0')}`))
  expect(screen.queryByLabelText('Selected day sessions')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Today', exact: true })).not.toBeInTheDocument()
  expect(screen.getByLabelText('Monthly calendar').querySelectorAll('.calendar-event')).toHaveLength(0)
  period('Next calendar period')
  expect(displayedCalendarDates()).toEqual(Array.from({ length: 31 }, (_, index) => `2026-12-${String(index + 1).padStart(2, '0')}`))
  expect(screen.getByLabelText('Monthly calendar').querySelectorAll('button, .calendar-count-label, .calendar-date-action')).toHaveLength(0)
  period('Previous calendar period')
  expect(calendarDay('2026-11-30').querySelector('time')).toHaveTextContent('30')
  period('Previous calendar period')
  expect(displayedCalendarDates()).toEqual(Array.from({ length: 31 }, (_, index) => `2026-10-${String(index + 1).padStart(2, '0')}`))
  period('Previous calendar period')
  expect(displayedCalendarDates()).toEqual(septemberDates)
  click('Open profile menu')
  await act(async () => { fireEvent.click(screen.getByRole('menuitem',{name:'Sign Out'})) })
  fireEvent.click(within(await screen.findByRole('dialog', { name: 'Sign out?' })).getByRole('button', { name: 'Sign Out' }))
  await screen.findByRole('heading',{name:'Sign in'})
  expect(screen.queryByRole('heading',{name:'Calendar'})).not.toBeInTheDocument()
})
it('M4 assembled content form previews safe text, saves and reopens persisted content',async()=>{
  show('content/new');await screen.findByLabelText('Content title')
  change('Content title','New studio details');change('Content key','studio/details');change('Content body','<script>unsafe()</script> Our studio.');change('Content status','ready')
  click('Preview');expect(screen.getByRole('dialog',{name:'Content preview'})).toHaveTextContent('<script>unsafe()</script>')
  expect(document.querySelector('.content-preview script')).toBeNull();click('Close Preview')
  click('Create Content');fireEvent.click(within(screen.getByRole('dialog',{name:'Create Content?'})).getByRole('button',{name:'Confirm',description:'Create Content'}))
  await waitFor(()=>expect(mockDb.read().contentEntries).toHaveLength(1))
  await waitFor(()=>expect(window.location.hash).toBe('#/content'))
  expect(mockDb.read().contentEntries[0]).toMatchObject({key:'studio/details',status:'ready'})
})
it('M4 assembled signature dialog requires drawing, supports clear and saves visible evidence',async()=>{
  const saveSignature = vi.spyOn(portalServices.sessionService, 'signoff')
  const acknowledge = vi.spyOn(portalServices.sessionService, 'acknowledge')
  show('sessions/s1');fireEvent.click(await screen.findByRole('button',{name:'Client Sign'}))
  const signing = within(await screen.findByRole('dialog', { name: 'Client signature', exact: true }))
  const reviewCompletion = signing.getByRole('button', { name: 'Save Signature', exact: true })
  expect(reviewCompletion).toBeDisabled()
  drawSignature(signing.getByRole('img',{name:'Draw client signature'}));expect(reviewCompletion).toBeEnabled()
  fireEvent.click(signing.getByRole('button', { name: 'Clear Signature', exact: true }));expect(reviewCompletion).toBeDisabled()
  drawSignature(signing.getByRole('img',{name:'Draw client signature'}));fireEvent.click(reviewCompletion)
  await waitFor(() => expect(saveSignature).toHaveBeenCalledTimes(1))
  await act(async () => { await saveSignature.mock.results[0].value })
  expect(acknowledge).not.toHaveBeenCalled()
  fireEvent.click(await screen.findByRole('button',{name:'View Client Signature'}))
  const preview = screen.getByRole('dialog',{name:'View Signature'})
  expect(preview).toHaveTextContent('Amanda Lim')
  expect(within(preview).getByRole('img', { name: 'Saved client signature' })).toBeVisible()
  const saved = mockDb.read().sessions.find(item => item.id === 's1')
  expect(preview.querySelector('time')).toHaveAttribute('datetime', saved.signoffHistory[0].recordedAt)
  expect(saved.signoffHistory).toHaveLength(1)
  expect(saved.signoffHistory[0].recordedBy).toMatchObject({ id: 'u-owner', role: 'owner' })
  expect(within(preview).queryByRole('button', { name: 'Clear Signature' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Update Completion' })).not.toBeInTheDocument()
  expect(mockDb.read().packageCreditTransactions.filter(item=>item.sessionId==='s1')).toHaveLength(0)
})
it('M4 assembled app retries loads and uses an injected account for saves, refresh and sign-out without demo controls',async()=>{
  const owner = { id: 'external-id', name: 'External account', role: 'owner' }
  const data = { users: [owner], clients: [], trainers: [], sessions: [], messages: [], packages: [], exerciseLibrary: [], contentEntries: [], remunerationViews: [] }
  const snapshot = { user: null, accounts: [owner], capabilities: { demoControls: false }, policy: { timeZone: 'UTC' }, data: null }
  const services = {
    load: vi.fn().mockRejectedValueOnce(new Error('Network unavailable')).mockImplementation(async () => structuredClone(snapshot)),
    auth: {
      signIn: vi.fn(async () => { snapshot.user = owner; snapshot.data = data; return owner }),
      signOut: vi.fn(async () => { snapshot.user = null; snapshot.data = null }),
    },
    contentService: {
      save: vi.fn().mockRejectedValueOnce(new Error('Save unavailable')).mockImplementation(async ({ draft }) => {
        const saved = { ...draft, id: 'external-content', version: 1 }
        data.contentEntries = [saved]
        return saved
      }),
    },
  }
  const localRecords = mockDb.read()
  show('content/new',false,services)
  await screen.findByText('Waiting for content…')
  await act(async () => window.dispatchEvent(new CustomEvent('fitfinity:navigation', { detail: { path: location.hash } })))
  await screen.findByRole('heading',{name:'Sign in'})
  expect(screen.getByRole('option',{name:'External account'})).toHaveValue('external-id')
  expect(screen.queryByText(mockAccountPassword)).not.toBeInTheDocument()
  change('Account', owner.id); change('Password', 'external-password'); click('Sign In')
  await screen.findByLabelText('Content title')
  expect(services.auth.signIn).toHaveBeenCalledWith({ identifier: owner.id, password: 'external-password' })
  expect(document.querySelector('.portal-shell')).toHaveAttribute('data-user-id', owner.id)
  expect(screen.queryByLabelText('Demo identity')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Reset Demo Data' })).not.toBeInTheDocument()

  change('Content title', 'External studio'); change('Content key', 'external/studio'); change('Content body', 'Saved through the injected service.')
  const confirmSave = async () => {
    // The failure banner can render before the pending dialog releases the form.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Create Content', exact: true })).toBeEnabled())
    click('Create Content')
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Create Content?' })).getByRole('button', { name: 'Confirm', description: 'Create Content' }))
  }
  await confirmSave()
  await waitFor(() => expect(screen.getAllByRole('alert').some(item => item.textContent.includes('Save unavailable'))).toBe(true))
  expect(screen.getByLabelText('Content title')).toHaveValue('External studio')
  expect(data.contentEntries).toEqual([])
  const loadsBeforeSave = services.load.mock.calls.length
  await confirmSave()
  await waitFor(() => expect(window.location.hash).toBe('#/content'))
  await waitFor(() => expect(document.querySelector('[data-created-row]')).toHaveTextContent('External studio'))
  expect(services.contentService.save).toHaveBeenCalledTimes(2)
  expect(services.contentService.save).toHaveBeenLastCalledWith({ id: undefined, expectedVersion: undefined, draft: { title: 'External studio', key: 'external/studio', body: 'Saved through the injected service.', status: 'draft' } })
  expect(services.load.mock.calls.length).toBeGreaterThan(loadsBeforeSave)

  services.load.mockRejectedValueOnce(new Error('Refresh unavailable'))
  click('Open profile menu'); fireEvent.click(screen.getByRole('menuitem', { name: 'Sign Out' }))
  fireEvent.click(within(await screen.findByRole('dialog', { name: 'Sign out?' })).getByRole('button', { name: 'Sign Out' }))
  await screen.findByRole('heading', { name: 'Sign in' })
  expect(services.auth.signOut).toHaveBeenCalledOnce()
  expect(document.querySelector('.portal-shell')).toBeNull()
  expect(screen.queryByLabelText('Content title')).not.toBeInTheDocument()
  expect(mockDb.read()).toEqual(localRecords)
  expect(localStorage.getItem(MOCK_SESSION_KEY)).toBeNull()
})
it('M4 assembled password form keeps a failed draft and saves a verified replacement',async()=>{
  show('change-password');await screen.findByLabelText('Current password')
  change('Current password','wrong-password');change('New password','ReplacementPass42!');change('Confirm new password','ReplacementPass42!');click('Save Password')
  fireEvent.click(within(screen.getByRole('dialog',{name:'Change password?'})).getByRole('button',{name:'Confirm', description: 'Change Password'}))
  await waitFor(()=>expect(screen.getAllByRole('alert').some(item=>item.textContent.includes('current password is incorrect'))).toBe(true))
  expect(screen.getByLabelText('New password')).toHaveValue('ReplacementPass42!')
  change('Current password',mockAccountPassword);click('Save Password')
  fireEvent.click(within(screen.getByRole('dialog',{name:'Change password?'})).getByRole('button',{name:'Confirm', description: 'Change Password'}))
  await screen.findByRole('heading', { name: 'Sign in' })
  expect(screen.queryByLabelText('New password')).not.toBeInTheDocument()
  expect(screen.getByLabelText('Password', { exact: true })).toHaveValue('')
  expect(await screen.findByRole('status')).toHaveTextContent('Password changed. Please sign in again.')
  expect(localStorage.getItem('fitfinity-demo-credentials-v1')).not.toContain('ReplacementPass42!')
})

it('resets the route on sign-out before unmounting and returns to Dashboard after password replacement and re-login', async () => {
  show('change-password')
  await screen.findByLabelText('Current password')
  change('Current password', mockAccountPassword)
  change('New password', 'NewDemoPassword42!')
  change('Confirm new password', 'NewDemoPassword42!')
  click('Save Password')
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Change password?' })).getByRole('button', { name: 'Confirm', description: 'Change Password' }))
  await screen.findByRole('heading', { name: 'Sign in' })
  expect(screen.queryByLabelText('Current password')).not.toBeInTheDocument()
  expect(await screen.findByRole('status')).toHaveTextContent('Password changed. Please sign in again.')
  expect(location.hash).toBe('#/dashboard')
  expect(document.querySelector('.portal-shell')).toBeNull()
  change('Account', 'u-owner'); change('Password', mockAccountPassword); click('Sign In')
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('incorrect'))
  change('Password', 'NewDemoPassword42!'); click('Sign In')
  await screen.findByRole('heading', { name: 'Calendar' })
  expect(location.hash).toBe('#/dashboard')
  expect(screen.queryByLabelText('Current password')).not.toBeInTheDocument()
})

it('password notifications reflect loaded requirements and block invalid drafts before saving', async () => {
  mockDb.mutate(db => { db.settings.credentialRules = { minimumLength: 16, maximumLength: 20 } })
  const changePassword = vi.fn()
  show('change-password', true, { ...portalServices, auth: { ...portalServices.auth, changePassword } })
  await screen.findByLabelText('New password')
  expect(document.querySelector('.account-form .helper')).toBeNull()
  fireEvent.focus(screen.getByLabelText('New password'))
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  click('Password requirements')
  expect(screen.getByRole('status')).toHaveTextContent('16–20 characters')
  click('Dismiss notification'); click('Password requirements')
  expect(screen.getByRole('status')).toHaveTextContent('differ from your current password and match the confirmation')
  click('Save Password')
  expect(screen.getByRole('alert')).toHaveTextContent('Enter your current password.')
  change('Current password', mockAccountPassword)
  for (const draft of ['x'.repeat(15), 'x'.repeat(21)]) {
    change('New password', draft); change('Confirm new password', draft); click('Save Password')
    expect(screen.getByRole('alert')).toHaveTextContent('16–20 characters')
    expect(screen.getByLabelText('New password')).toHaveValue(draft)
  }
  change('New password', 'x'.repeat(16)); change('Confirm new password', 'y'.repeat(16)); click('Save Password')
  expect(screen.getByRole('alert')).toHaveTextContent('The new passwords do not match.')
  change('Current password', 'x'.repeat(16)); change('Confirm new password', 'x'.repeat(16)); click('Save Password')
  expect(screen.getByRole('alert')).toHaveTextContent('Choose a different new password.')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(changePassword).not.toHaveBeenCalled()
})

it('dashboard renewals share persisted read state with the routed renewal filter', async () => {
  show(); await screen.findByRole('heading', { name: 'Calendar' })
  const renewals = screen.getByLabelText('Renewal messages')
  expect(renewals.querySelectorAll('.message-title-row')).toHaveLength(1)
  expect(renewals.querySelector('.message-title-row strong')).toHaveTextContent(/^Nadia Koh$/)
  const purchase = mockDb.read().clients.find(item => item.id === 'c3').package
  expect(within(renewals).getByText('2 sessions remaining')).toBeVisible()
  expect(within(renewals).getByText(`Expiry · ${formatDate(purchase.endDate)}`)).toBeVisible()
  expect(renewals.compareDocumentPosition(screen.getByLabelText('Weekly calendar')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  fireEvent.click(within(renewals).getByRole('button', { name: 'Open Renewal follow-up · Nadia Koh' }))
  expect(await screen.findByRole('dialog', { name: 'Renewal follow-up · Nadia Koh' })).toHaveTextContent('10 / 12 sessions used 2 sessions remaining')
  expect(mockDb.read().messages.find(item => item.id === 'm3').readBy['u-owner']?.readAt).toBeUndefined()
  click('Close message')
  await waitFor(() => expect(mockDb.read().messages.find(item => item.id === 'm3').readBy['u-owner']?.readAt).toEqual(expect.any(String)))
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  click('View All Renewals')
  expect(window.location.hash).toBe('#/messages/renewals')
  click('Message filters')
  expect(screen.getByLabelText('Message category')).toHaveValue('renewals')
  await waitFor(() => expect(screen.getByRole('button', { name: 'Open Renewal follow-up · Nadia Koh' }).closest('article')).toHaveClass('read'))
})

it('calendar dates open scoped sessions in a routed dialog and session Back retains the calendar', async () => {
  fixCalendarClock()
  show(); await screen.findByRole('heading', { name: 'Calendar' })
  fireEvent.click(calendarMode('Monthly'))
  fireEvent.click(calendarDate('2026-09-02'))
  const dialog = await screen.findByRole('dialog', { name: 'Calendar sessions' })
  expect(window.location.hash).toBe('#/dashboard/day/2026-09-02')
  expect(document.body.style.position).toBe('fixed')
  const session = within(dialog).getAllByRole('button').find(button => button.textContent.includes('Amanda Lim'))
  expect(session).toBeDefined(); fireEvent.click(session)
  await screen.findByRole('button', { name: 'Client Sign' })
  click('Back')
  await screen.findByRole('heading', { name: 'Calendar' })
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(calendarMode('Monthly')).toHaveAttribute('aria-pressed', 'true')
  expect(displayedCalendarDates()).toEqual(septemberDates)
  expect(document.querySelector('.calendar-range option:checked')).toHaveTextContent('Sept 2026')
})

it('calendar empty-day dialog closes with Escape and a trainer sees only their sessions', async () => {
  fixCalendarClock()
  show(); await screen.findByRole('heading', { name: 'Calendar' })
  change('Demo identity', 'u-marcus')
  await screen.findByRole('heading', { name: 'Welcome back, Marcus Tan' })
  fireEvent.click(calendarDate('2026-09-02'))
  const ownSessions = mockDb.read().sessions.filter(item => item.date === '2026-09-02' && item.trainerId === 't1')
  const dialog = screen.getByRole('dialog', { name: 'Calendar sessions' })
  expect(dialog.querySelectorAll('.calendar-event')).toHaveLength(ownSessions.length)
  closeCalendar()
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  await act(async () => { window.location.hash = '#/dashboard/day/2032-02-29' })
  expect(await screen.findByRole('dialog', { name: 'Calendar sessions' })).toHaveTextContent('No sessions for this day.')
  fireEvent.keyDown(screen.getByLabelText('Close calendar sessions', { selector: 'button', exact: true }), { key: 'Escape' })
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(document.body.style.position).not.toBe('fixed')
})

it('owner counts and trainer weekly rows open complete scoped days and retain Monthly state on Back', async () => {
  // Exercise real calendar scoping, account switching and history without demo latency.
  vi.spyOn(await import('./services/mockDb.js'), 'delay').mockResolvedValue()
  fixCalendarClock()
  mockDb.write(withBusyCalendar(mockDb.read()))
  const calendarReady = async () => {
    await waitFor(() => {
      expect(location.hash).toBe('#/dashboard')
      expect(document.querySelector('main.content .calendar-header')).toBeInTheDocument()
      expect(document.querySelector('.calendar-day-dialog')).not.toBeInTheDocument()
    })
    expect(within(document.querySelector('main.content .calendar-header')).getByRole('heading', { name: 'Calendar' })).toBeVisible()
  }
  const closeDay = async () => {
    await act(async () => { closeCalendar() })
    await calendarReady()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  }
  await act(async () => { show() })
  await calendarReady()
  expect(calendarDate('2026-09-02').querySelector('strong')).toHaveTextContent(/^14$/)
  expect(screen.getByLabelText('Weekly calendar').querySelector('.calendar-event')).toBeNull()
  await act(async () => { fireEvent.click(calendarDate('2026-09-02')) })
  expect(screen.getByRole('dialog').querySelectorAll('.calendar-trainer-group')).toHaveLength(2)
  expect(screen.getByRole('dialog').querySelectorAll('.calendar-event')).toHaveLength(14)
  await closeDay()
  await act(async () => { change('Demo identity', 'u-marcus') })
  await waitFor(() => {
    expect(document.querySelector('.portal-shell')).toHaveAttribute('data-user-id', 'u-marcus')
    expect(document.querySelector('.portal-shell')).toHaveAttribute('aria-busy', 'false')
    expect(document.querySelector('main.content .page-head h1')).toHaveTextContent('Welcome back, Marcus Tan')
  })
  expect(within(document.querySelector('main.content .page-head')).getByRole('heading', { name: 'Welcome back, Marcus Tan' })).toBeVisible()
  for (const mode of ['Weekly', 'Monthly']) {
    fireEvent.click(calendarMode(mode))
    expect(screen.queryByLabelText('Calendar date')).not.toBeInTheDocument()
    const date = calendarDate('2026-09-02')
    expect(date).toHaveAttribute('aria-haspopup', 'dialog')
    if (mode === 'Weekly') expect(date.closest('[data-agenda-date]').querySelectorAll('.calendar-event')).toHaveLength(8)
    expect(document.querySelector('[data-agenda-date="2026-09-04"]')).toBeNull()
    if (mode === 'Weekly') {
      expect(document.querySelector('.calendar-grid, .calendar-summary, .calendar-agenda-date > span')).toBeNull()
      expect(date.querySelector('time')).toHaveAttribute('datetime', '2026-09-02')
    } else {
      expect(calendarDay('2026-09-02').querySelector('.calendar-quantity')).toHaveTextContent(/8\s*sessions/)
      const empty = calendarDay('2026-09-04')
      expect(empty.querySelector('button, [tabindex], .calendar-event, .calendar-more')).toBeNull()
      expect(empty.querySelector('time')).toHaveTextContent('4')
    }
    await act(async () => { fireEvent.click(date) })
    const dialog = screen.getByRole('dialog', { name: 'Calendar sessions' })
    expect(dialog.querySelectorAll('.calendar-event')).toHaveLength(8)
    expect(dialog.querySelector('.calendar-event:last-child strong')).toHaveTextContent('15:00–16:00')
    await closeDay()
  }
  await act(async () => { fireEvent.click(calendarDate('2026-09-02')) })
  await act(async () => { fireEvent.click(screen.getByRole('dialog', { name: 'Calendar sessions' }).querySelector('.calendar-event:last-child')) })
  await waitFor(() => expect(document.querySelector('main.content .session-overview-panel')).toBeInTheDocument())
  expect(within(document.querySelector('main.content')).getByRole('button', { name: 'Client Sign' })).toBeVisible()
  expect(window.location.hash).toBe('#/sessions/busy-7')
  await act(async () => { click('Back') })
  await calendarReady()
  expect(calendarMode('Monthly')).toHaveAttribute('aria-pressed', 'true')
  expect(displayedCalendarDates()).toEqual(septemberDates)
  expect(document.querySelector('.calendar-range option:checked')).toHaveTextContent('Sept 2026')
})


it('preserves a Progress share audit on refresh without exposing report history', async () => {
  // Keep the real adapter, persistence and authorization; this scenario does
  // not measure the mock transport's artificial 20/120/180 ms latency.
  vi.spyOn(await import('./services/mockDb.js'), 'delay').mockResolvedValue()
  vi.spyOn(progressPdf, 'progressReportPdf').mockResolvedValue(new Blob(['%PDF-1.4'], { type: 'application/pdf' }))
  const share = vi.fn().mockResolvedValue()
  vi.stubGlobal('navigator', { ...navigator, canShare: () => true, share })
  // Wait inside the owning region: an expected loading state should not
  // repeatedly compute role diagnostics for the entire assembled app.
  await act(async () => { show('clients/c1') })
  await waitFor(() => {
    expect(location.hash).toBe('#/clients/c1')
    expect(document.querySelector('main.content .profile-identity-card h1')).toHaveTextContent('Amanda Lim')
  })
  const content = () => within(document.querySelector('main.content'))
  expect(content().getByRole('heading', { name: 'General Information' })).toBeVisible()
  expect(screen.queryByText('Renewal status')).not.toBeInTheDocument()
  expect(screen.queryByText('Renewal History')).not.toBeInTheDocument()
  await act(async () => { profileTab('Progress') })
  const report = within(screen.getByLabelText('Strength progress'))
  expect(report.queryByRole('button', { name: /download|history/i })).not.toBeInTheDocument()
  const button = report.getByRole('button', { name: 'Share Progress Report PDF' })
  await waitFor(() => expect(button).toBeEnabled())
  await act(async () => { fireEvent.click(button) })
  await waitFor(() => expect(mockDb.read().progressReportEvents).toHaveLength(1))
  expect(share).toHaveBeenCalledTimes(1)
  const saved = mockDb.read().progressReportEvents[0]
  expect(saved).toMatchObject({ by: { id: 'u-owner' }, kind: 'pdf_share_opened', packageId: 'client-package-c1' })
  await act(async () => { window.dispatchEvent(new Event('focus')) })
  expect(mockDb.read().progressReportEvents).toEqual([saved])
  expect(document.querySelector('.report-history-row')).not.toBeInTheDocument()
  await act(async () => { change('Demo identity', 'u-marcus') })
  // Wait on the actual identity transition before checking its heading. A
  // missing global role query otherwise builds diagnostics for the old page.
  await waitFor(() => {
    expect(document.querySelector('.portal-shell')).toHaveAttribute('data-user-id', 'u-marcus')
    expect(document.querySelector('.portal-shell')).toHaveAttribute('aria-busy', 'false')
  })
  expect(within(document.querySelector('main.content .page-head')).getByRole('heading', { name: 'Welcome back, Marcus Tan' })).toBeVisible()
  await act(async () => { location.hash = '#/clients/c1' })
  await waitFor(() => expect(document.querySelector('main.content')).toHaveTextContent('General Information'))
  expect(content().getByRole('heading', { name: 'General Information' })).toBeVisible()
  await act(async () => { profileTab('Progress') })
  expect(screen.queryByRole('button', { name: 'View Export/WhatsApp History' })).not.toBeInTheDocument()
})

it('opens a package report through shared navigation and restores its package list page with Back and Forward', async () => {
  mockDb.mutate(db => {
    const client = db.clients[0]
    client.packageHistory = Array.from({ length: 12 }, (_, index) => ({ id: `purchase-${index}`, total: 12, used: 12, fullyUsedAt: `20${10 + index}-04-01T00:00:00Z`,
      startDate: `20${10 + index}-01-01`, endDate: `20${10 + index}-04-01` }))
  })
  await act(async () => { show('clients/c1') })
  await screen.findByRole('heading', { name: 'Amanda Lim' })
  await act(async () => { profileTab('Progress') })
  const list = screen.getByRole('heading', { name: 'Past Progress' }).closest('section')
  expect(list.querySelectorAll('article')).toHaveLength(10)
  click('Next')
  const selected = list.querySelector('article')
  const id = selected.dataset.packageId
  await act(async () => { fireEvent.click(within(selected).getByRole('button', { expanded: false })) })
  await screen.findByText('No completed exercise loads yet.')
  expect(location.hash).toBe(`#/clients/c1/progress/${id}`)
  await act(async () => { click('Back') })
  await screen.findByRole('heading', { name: 'Past Progress' })
  expect(screen.getByLabelText('List pages')).toHaveTextContent('Page 2 of 2')
  expect(screen.getByRole('heading', { name: 'Past Progress' }).closest('section').querySelector('article').dataset.packageId).toBe(id)
  await act(async () => { history.forward() })
  await screen.findByText('No completed exercise loads yet.')
  expect(location.hash).toBe(`#/clients/c1/progress/${id}`)
  await act(async () => { profileTab('Upcoming Sessions') })
  expect(screen.getByRole('heading', { name: 'Upcoming Sessions' })).toBeVisible()
  expect(location.hash).toBe('#/clients/c1')
})

for (const flow of ['sign-in', 'recovery']) for (const outcome of ['SESSION_CHANGED', 'NETWORK_ERROR', 'stale account']) it(`retires a ${outcome} background load when ${flow} starts`, async () => {
  const snapshot = { user: null, data: null, accounts: [], capabilities: { realAuthentication: true }, policy: { timeZone: 'Asia/Singapore', password: { minimumLength: 15, maximumLength: 128 } } }
  let resolveLoad, rejectLoad
  const pendingLoad = new Promise((resolve, reject) => { resolveLoad = resolve; rejectLoad = reject })
  const services = {
    load: vi.fn().mockResolvedValue(snapshot),
    auth: {
      signIn: vi.fn().mockResolvedValue({ challenge: 'SOFTWARE_TOKEN_MFA', expiresAt: new Date(Date.now() + 300000).toISOString() }),
      challenge: vi.fn(),
      forgotPassword: vi.fn().mockResolvedValue({ message: 'Enter the recovery code.' }),
    },
  }
  show('dashboard', false, services)
  await screen.findByRole('heading', { name: 'Sign in', exact: true })
  services.load.mockReturnValueOnce(pendingLoad)
  await act(async () => { window.dispatchEvent(new Event('focus')) })
  expect(services.load).toHaveBeenCalledTimes(2)
  change('Email', 'owner@example.test')
  if (flow === 'sign-in') { change('Password', 'browser-test-password-only'); click('Sign In') }
  else { click('Forgot password?'); click('Send recovery code') }
  const label = flow === 'sign-in' ? 'Authenticator code' : 'Recovery code'
  await screen.findByLabelText(label)
  change(label, '123456')
  await act(async () => {
    if (outcome === 'stale account') resolveLoad({ ...snapshot, user: mockDb.read().users[0], data: mockDb.read() })
    else rejectLoad(Object.assign(new Error('Retired background failure'), { code: outcome }))
  })
  expect(screen.getByLabelText(label)).toHaveValue('123456')
  expect(screen.queryByRole('heading', { name: 'Unable to load the portal' })).not.toBeInTheDocument()
  expect(document.querySelector('.portal-shell')).toBeNull()
  await act(async () => { window.dispatchEvent(new Event('focus')); window.dispatchEvent(new Event('storage')) })
  expect(services.load).toHaveBeenCalledTimes(2)
  expect(screen.getByLabelText(label)).toHaveValue('123456')
  if (flow === 'recovery') {
    click('Back to sign in'); change('Password', 'browser-test-password-only'); click('Sign In')
    await screen.findByLabelText('Authenticator code')
    change('Authenticator code', '123456')
  }
  services.auth.challenge.mockResolvedValue({})
  services.load.mockResolvedValue({ ...snapshot, user: mockDb.read().users[0], data: mockDb.read() })
  click('Verify')
  await screen.findByRole('heading', { name: 'Welcome back, Chau', exact: true })
  expect(services.load).toHaveBeenCalledTimes(3)
  await act(async () => { window.dispatchEvent(new Event('focus')) })
  expect(services.load).toHaveBeenCalledTimes(4)
})

it('shows a current recovery failure and allows an explicit retry', async () => {
  const services = {
    load: vi.fn().mockResolvedValue({ user: null, data: null, accounts: [], capabilities: { realAuthentication: true }, policy: { timeZone: 'Asia/Singapore' } }),
    auth: { challenge: vi.fn(), forgotPassword: vi.fn().mockRejectedValueOnce(new Error('Recovery unavailable')).mockResolvedValue({ message: 'Enter the recovery code.' }) },
  }
  show('dashboard', false, services)
  await screen.findByRole('heading', { name: 'Sign in', exact: true })
  change('Email', 'owner@example.test'); click('Forgot password?'); click('Send recovery code')
  await screen.findByText('Recovery unavailable')
  expect(screen.getByLabelText('Email')).toHaveValue('owner@example.test')
  click('Send recovery code')
  await screen.findByLabelText('Recovery code')
  expect(services.auth.forgotPassword).toHaveBeenCalledTimes(2)
})

it('reports a concurrent renewal accurately when dismissal loses the race', async () => {
  show()
  await screen.findByRole('heading', { name: 'Calendar' })
  click('Open Renewal follow-up · Nadia Koh')
  const dialog = await screen.findByRole('dialog', { name: 'Renewal follow-up · Nadia Koh' })
  fireEvent.click(within(dialog).getByRole('button', { name: /Delete .*Nadia Koh from renewals/ }))
  const confirm = await screen.findByRole('dialog', { name: 'Delete renewal follow-up?' })
  mockDb.mutate(db => {
    const client = db.clients.find(item => item.id === 'c3')
    client.additionalPackages = [{ ...client.package, id: 'other', used: 0, startDate: '2099-01-01', endDate: '2099-03-31' }]
  })
  fireEvent.click(within(confirm).getByRole('button', { name: 'Confirm' }))
  await waitFor(() => expect(confirm).not.toBeInTheDocument())
  expect(mockDb.read().messages.find(item => item.id === 'm3').renewalDismissal).toBeUndefined()
  expect(screen.queryByText('Renewal follow-up removed.')).toBeNull()
  expect(await screen.findByText('This package was already renewed.')).toBeVisible()
})
