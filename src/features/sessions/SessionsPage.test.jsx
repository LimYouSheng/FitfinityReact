import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import SessionsPage from './SessionsPage.jsx'
import { createApiClient } from '../../services/apiClient.js'
import { createPortalReadState } from '../../services/portalReadState.js'
import { portalSessionPage } from '../../services/apiPortalSessionPage.js'
import { calendarData } from '../../test/sessionReads.js'
import { directoryId } from '../../test/directory.js'
import { jsonResponse, sessionInfo, staff } from '../../test/api.js'
import { businessClock } from '../../app/clock.js'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

it('reuses exact session pages with their labels and keeps the form scaffold while pending', async () => {
  const fixture = calendarData()
  const today = businessClock(new Date()).date
  const sessions = Array.from({ length: 11 }, (_, index) => ({ ...fixture.sessions[0], id: directoryId(100 + index), sessionNumber: index + 1, date: today }))
  const fetch = vi.fn(async url => {
    const query = Object.fromEntries(new URL(url).searchParams)
    const page = Number(query.page)
    return jsonResponse({ identity: sessionInfo(), page, pageCount: 2, total: 11, query: query.query, period: query.period, status: query.status, start: null, end: null, businessDate: today, value: { ...fixture, sessions: sessions.slice((page - 1) * 10, page * 10) } })
  })
  const http = createApiClient({ baseUrl: 'https://api.example', fetchImpl: fetch })
  http.acceptSession(sessionInfo())
  const read = portalSessionPage(http, createPortalReadState(http.generation), () => 0)
  const open = vi.fn()
  render(<SessionsPage today={today} user={staff} sessions={[]} clients={[]} trainers={[]} onOpen={open} readPage={query => read(query, 0)} />)
  expect(screen.getByLabelText('Search sessions')).not.toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'List filters' }))
  expect(screen.getByLabelText('Search sessions')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Next', exact: true })).toBeDisabled()
  await screen.findByText('Page 1 of 2')
  expect(screen.getAllByText('API Client')).toHaveLength(10)
  fireEvent.click(screen.getByRole('button', { name: 'Next', exact: true }))
  await screen.findByText('Page 2 of 2')
  expect(screen.getAllByText('API Client')).toHaveLength(1)
  const trainer = screen.getByText('Trainer: API Trainer')
  expect(trainer).toBeVisible()
  expect(trainer.closest('.session-list-row').querySelector('.session-date-line .session-number')).toHaveTextContent('Session 11 / 12')
  expect(document.querySelector('.list-count')).toHaveTextContent('11 sessions')
  fireEvent.click(trainer)
  expect(open).toHaveBeenCalledExactlyOnceWith(sessions[10].id)
  fireEvent.click(screen.getByRole('button', { name: 'Previous', exact: true }))
  await screen.findByText('Page 1 of 2')
  expect(fetch).toHaveBeenCalledTimes(2)
})

it.each(['trainer', 'owner', 'admin'])('shows the right session column and names for %s', role => {
  const { clients, trainers, sessions } = calendarData()
  const user = { ...staff, role, trainerId: role === 'trainer' ? trainers[0].id : undefined }
  const layout = Object.assign(new EventTarget(), { matches: false })
  const match = window.matchMedia
  vi.spyOn(window, 'matchMedia').mockImplementation(query => query === '(max-width: 550px)' ? layout : match(query))
  const session = { ...sessions[0], packageTotal: 12, status: 'planned', from: '10:00', to: '11:00' }
  const input = [session, { ...session, id: 'past', status: 'not_planned', date: '2026-09-28' },
    { ...session, id: 'signed', status: 'completed', date: '2026-09-29' }]
  render(<SessionsPage user={user} clients={clients} trainers={trainers} sessions={input} today="2026-10-01" onOpen={vi.fn()} />)
  const clientOnly = role === 'trainer'
  expect(document.querySelector('.session-compact-list .compact-list-head span:nth-child(2)').textContent).toBe(clientOnly ? 'Client' : 'Client / Trainer')
  const cell = document.querySelector('.session-client-cell')
  expect(cell.textContent).toBe(clientOnly ? 'API Client' : 'API ClientTrainer: API Trainer')
  expect(screen.getByLabelText('Search sessions')).toHaveAttribute('placeholder', clientOnly ? 'Search clients' : 'Search client or trainer')
  act(() => {
    layout.matches = true
    layout.dispatchEvent(new Event('change'))
  })
  const clock = screen.getByText('10:00–11:00')
  expect(clock.closest(clientOnly ? '.session-client-cell' : '.session-date-cell')).not.toBeNull()
  expect(screen.getByText('Session 1/12')).toBeVisible()
  expect(document.querySelector('.session-day')).toHaveTextContent('Tue, 13/10/2026')
  expect(screen.queryAllByText('Trainer: API Trainer')).toHaveLength(clientOnly ? 0 : 1)
  fireEvent.click(screen.getByRole('button', { name: 'List filters' }))
  const period = screen.getByLabelText('Filter sessions by period')
  fireEvent.change(period, { target: { value: 'all' } })
  expect(screen.getAllByText('API Client')).toHaveLength(3)
  fireEvent.change(screen.getByLabelText('Filter sessions by status'), { target: { value: 'not_completed' } })
  expect(screen.getAllByText('API Client')).toHaveLength(2)
  fireEvent.change(period, { target: { value: 'history' } })
  expect(screen.getAllByText('API Client')).toHaveLength(1)
  expect(document.querySelector('.session-day')).toHaveTextContent('28/09/2026')
})

it.each(['owner', 'trainer', 'admin'])('keeps onboarding badges off the session list for %s', role => {
  const { clients, trainers, sessions } = calendarData()
  const user = { ...staff, role, trainerId: role === 'trainer' ? trainers[0].id : undefined }
  const client = { ...clients[0], intakePending: true }
  render(<SessionsPage user={user} clients={[client]} trainers={trainers} sessions={[sessions[0]]} today="2026-10-01" onOpen={vi.fn()} />)
  const cell = document.querySelector('.session-client-cell')
  expect(cell).toHaveTextContent(client.name)
  expect(cell).not.toHaveTextContent(/pending|inactive/i)
  expect(cell.querySelector('.status-badge')).toBeNull()
})

it('outlines either missing field, keeps undated sessions first and files dated gaps in ordinary History order', () => {
  const { clients, trainers, sessions } = calendarData()
  const dated = { ...sessions[0], from: '10:00', to: '11:00', status: 'planned', packageTotal: 12 }
  const open = { ...dated, date: null, from: null, to: null, sessionNumber: null, scheduleState: 'open' }
  const input = [dated, { ...dated, id: 'waiting', trainerId: null, date: '2026-10-14' }, { ...open, id: 'a' },
    { ...open, id: 'b', trainerId: null }, { ...dated, id: 'past', date: '2026-09-28', trainerId: null },
    { ...dated, id: 'newer', date: '2026-09-29' }]
  render(<SessionsPage user={staff} clients={clients} trainers={trainers} sessions={input} today="2026-10-01" onOpen={vi.fn()} />)
  const rows = () => [...document.querySelectorAll('.session-list-row')]
  expect(rows().map(row => row.classList.contains('open-session-row'))).toEqual([true, true, false, true])
  expect(screen.getAllByText('Needs trainer')).toHaveLength(2)
  expect(document.querySelectorAll('.amber-word')).toHaveLength(4)
  expect(rows()[1]).toHaveTextContent('Open session')
  expect(rows()[1]).toHaveTextContent('Needs trainer')
  fireEvent.change(screen.getByLabelText('Filter sessions by period'), { target: { value: 'history' } })
  expect(rows()).toHaveLength(2)
  expect(rows()[0]).toHaveTextContent('29/09/2026')
  expect(rows()[1]).toHaveTextContent('28/09/2026')
  expect(rows()[1]).toHaveClass('open-session-row')
  expect(rows()[1].querySelector('.amber-word')).toHaveTextContent('Needs trainer')
})
