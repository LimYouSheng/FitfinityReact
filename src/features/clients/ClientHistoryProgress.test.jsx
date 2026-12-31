import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react'
import { ActionConfirmationProvider } from '../../components/ActionConfirmationProvider.jsx'
import { EditGuardProvider } from '../../components/EditGuardProvider.jsx'
import { seed } from '../../data/seed.js'
import useAppNavigation from '../../hooks/useAppNavigation.js'
import { PageState } from '../../hooks/usePageState.js'
import { PortalData } from '../../hooks/usePortalData.js'
import { normalizeSessionPage, sessionPageQuery } from '../../services/apiPortalSessionPage.js'
import { staff } from '../../test/api.js'
import { directoryId } from '../../test/directory.js'
import { render } from '../../test/renderWithNotifications.jsx'
import { calendarData } from '../../test/sessionReads.js'
import ClientProfilePage from './ClientProfilePage.jsx'
import PackageProgress from './PackageProgress.jsx'

const today = '2026-09-09'
const client = seed.clients[0]
const click = name => fireEvent.click(screen.getByRole('button', { name, exact: true }))

function Profile({ selected }) {
  const { pageState, path, navigate } = useAppNavigation(staff.id)
  return <PageState.Provider value={pageState}>
    {path === 'clients' ? <h1>Clients</h1> : <>
      <button onClick={() => navigate('clients')}>All clients</button>
      <ClientProfilePage client={selected} user={staff} trainer={seed.trainers[0]} trainers={seed.trainers}
        sessions={[]} policy={seed.settings} today={today} progressReportsAvailable={false} />
    </>}
  </PageState.Provider>
}

function showProfile(services, selected = client) {
  const snapshot = { user: staff, capabilities: { readCaching: true, apiBackedWorkflows: true, sessionOutcomeWrites: true } }
  render(<PortalData.Provider value={{ services, snapshot }}>
    <ActionConfirmationProvider><EditGuardProvider><Profile selected={selected} /></EditGuardProvider></ActionConfirmationProvider>
  </PortalData.Provider>)
}

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  history.replaceState(null, '', '/#/clients/' + client.id)
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); history.replaceState(null, '', '/') })

it('retains independent server pages when switching between History and Upcoming', async () => {
  const readSessionPage = vi.fn(async ({ period, page }) => ({
    currentPage: page, pageCount: 2, total: 20, sessionTrainers: seed.trainers,
    items: Array.from({ length: 10 }, (_, i) => ({
      id: period + page + '-' + i, clientId: client.id, packageId: client.package.id, trainerId: client.trainerId,
      sessionNumber: i + (page - 1) * 10 + 1, from: '10:00', to: '11:00',
      date: period === 'history' ? '2026-09-08' : '2026-09-10', status: period === 'history' ? 'completed' : 'planned',
    })),
  }))
  showProfile({ readSessionPage })
  for (const name of ['Session History', 'Next', 'Upcoming Sessions', 'Next', 'Session History']) {
    await act(async () => click(name))
  }
  expect(screen.getByLabelText('Session History')).toHaveTextContent('Session 11 /')
  expect(screen.getByLabelText('List pages')).toHaveTextContent('Page 2 of 2')
  expect(readSessionPage).toHaveBeenLastCalledWith(expect.objectContaining({ client: client.id, period: 'history', page: 2 }))
  for (const tab of ['Session History', 'Upcoming Sessions']) {
    if (tab === 'Upcoming Sessions') await act(async () => click(tab))
    expect(screen.getByLabelText(tab)).toHaveTextContent('Session 11 /')
    await act(async () => click('Previous'))
    expect(screen.getByLabelText(tab)).toHaveTextContent('Session 1 /')
    expect(screen.getByLabelText(tab)).not.toHaveTextContent('Session 11 /')
    expect(screen.getByLabelText('List pages')).toHaveTextContent('Page 1 of 2')
  }
})

it('shows only the current no-show in client history and rejects out-of-page attendance', async () => {
  const value = calendarData()
  value.sessions[0].status = 'completed'
  value.sessions.push({ ...value.sessions[0], id: directoryId(33), sessionNumber: 2 })
  const query = sessionPageQuery({ client: value.clients[0].id, period: 'history' })
  const page = { ...query, value, businessDate: '2026-12-21', pageCount: 1, total: 2, start: null, end: null }
  const read = lateNoShowIds => normalizeSessionPage({ acceptSession: () => ({ user: staff }) }, { ...page, lateNoShowIds }, query)
  const [missed, attended] = value.sessions
  const readSessionPage = vi.fn(async () => read([missed.id]))
  showProfile({ readSessionPage }, { ...client, id: value.clients[0].id, package: value.purchases[0] })
  await act(async () => click('Session History'))
  const rows = within(screen.getByLabelText('Session History')).getAllByRole('article')
  expect(rows[0]).toHaveTextContent('Late/no-show')
  expect(rows[1]).not.toHaveTextContent('Late/no-show')
  expect(read(undefined).items.map(row => row.id)).toEqual([missed.id, attended.id])
  for (const invalid of [null, 'invalid', [directoryId(99)], [missed.id, missed.id]]) {
    expect(() => read(invalid)).toThrow('The session page could not be verified.')
  }
  attended.status = 'scheduled'
  expect(() => read([attended.id])).toThrow('The session page could not be verified.')
})

it.each([[0, 1, 'session'], [1, 1, 'session'], [1, 3, 'sessions']])('agrees on the unit for %i / %i completed in Package and Progress', async (used, total, unit) => {
  const purchase = { ...client.package, total, used, startDate: today }
  showProfile({ readClientProgress: async () => ({ exercises: [], completedByPackage: { [purchase.id]: used } }) },
    { ...client, package: purchase })
  const expected = `${used} / ${total} ${unit} completed`
  await act(async () => click('Package'))
  expect(screen.getByText(expected)).toBeVisible()
  await act(async () => click('Progress'))
  const count = screen.getByText(`${used} / ${total}`)
  expect(count.parentElement).toHaveTextContent(expected)
  // Keep the approved spacing of the caption after the bold count.
  expect(count.nextSibling.textContent).toBe(` ${unit} completed`)
})

it('preserves page two and the selected exercise on Back while progress loads again', async () => {
  const exercises = Array.from({ length: 12 }, (_, i) => ({
    id: 'exercise-' + i, name: 'Exercise ' + (i + 1),
    points: [{ id: 'point-' + i, sessionId: 'signed', packageId: client.package.id, date: today, load: 12 + i }],
  }))
  const data = { exercises, completedByPackage: { [client.package.id]: 1 } }
  let finish
  const readClientProgress = vi.fn().mockResolvedValueOnce(data)
    .mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  showProfile({ readClientProgress })
  await act(async () => click('Progress'))
  click('Next')
  expect(screen.queryByRole('button', { name: 'Show Exercise 1 progress chart' })).toBeNull()
  click('Previous')
  expect(screen.getByRole('button', { name: 'Show Exercise 1 progress chart' })).toBeVisible()
  click('Next')
  click('Show Exercise 11 progress chart')
  click('All clients')
  expect(screen.getByRole('heading', { name: 'Clients' })).toBeVisible()
  await act(async () => history.back())
  await screen.findByText('Loading completed sessions…')
  await act(async () => finish(data))
  expect(screen.getByLabelText('List pages')).toHaveTextContent('Page 2 of 2')
  expect(screen.getByRole('button', { name: 'Hide Exercise 11 progress chart' })).toBeVisible()
})

it('orders same-day loads by workout time and counts sessions separately from sets of results', () => {
  const workout = (id, from, to, loads) => ({
    id, date: today, from, to, status: 'completed', acknowledgement: { method: 'signature' }, clientId: client.id, packageId: client.package.id,
    exerciseResults: loads.map((loadKg, i) => ({ id: id + i, name: 'Squat', loadKg, reps: 10, sets: 3 })),
  })
  const sessions = [workout('a', '18:00', '19:00', [12.6]), workout('z', '08:00', '09:00', [12.4, 12.5]),
    { ...workout('unsigned', '20:00', '21:00', [55]), acknowledgement: null }]
  render(<PackageProgress client={client} user={staff} today={today} sessions={sessions} reportsAvailable={false} />)
  const row = screen.getByRole('button', { name: 'Show Squat progress chart' })
  expect(row).toHaveTextContent('12.6 kg')
  expect(row).toHaveTextContent('+0.2 kg')
  expect(row.querySelector('span:last-of-type')).toHaveTextContent(/^2$/)
  fireEvent.click(row)
  expect(screen.getByText('Completed').nextElementSibling).toHaveTextContent(/^2$/)
  expect(screen.getByText(`3 / ${client.package.total}`)).toBeVisible()
  expect(screen.getByRole('img', { name: 'Squat load progress chart' }).querySelectorAll('circle')).toHaveLength(3)
})

it('keeps the chosen past package expanded across page turns without moving the current package', () => {
  const packageHistory = Array.from({ length: 12 }, (_, i) => ({
    id: 'past-' + i, name: 'Past purchase ' + i, used: 1, total: 1,
    startDate: (2010 + i) + '-01-01', endDate: (2010 + i) + '-01-31', fullyUsedAt: (2010 + i) + '-01-02T05:00:00Z',
  }))
  showProfile({}, { ...client, package: { ...client.package, name: 'Current purchase' }, packageHistory: packageHistory.reverse() })
  click('Package')
  expect(screen.getByText('Past purchase 11')).toBeVisible()
  expect(screen.queryByText('Past purchase 0')).toBeNull()
  click('Next')
  expect(screen.getByText('Current purchase')).toBeVisible()
  const oldest = () => screen.getByText('Past purchase 0').closest('button')
  fireEvent.click(oldest())
  expect(oldest()).toHaveAttribute('aria-expanded', 'true')
  click('Previous')
  expect(screen.queryByText('Past purchase 0')).toBeNull()
  expect(screen.getByText('Past purchase 11')).toBeVisible()
  click('Next')
  expect(oldest()).toHaveAttribute('aria-expanded', 'true')
  fireEvent.click(oldest())
  expect(oldest()).toHaveAttribute('aria-expanded', 'false')
})

it('opens the linked past purchase on its own page and leaves Previous and Next usable', () => {
  const packageHistory = Array.from({ length: 12 }, (_, i) => ({
    id: 'past-' + i, name: 'Past purchase ' + i, used: 1, total: 1,
    startDate: (2010 + i) + '-01-01', endDate: (2010 + i) + '-01-31', fullyUsedAt: (2010 + i) + '-01-02T05:00:00Z',
  }))
  const source = { ...client, packageHistory, additionalPackages: [
    { ...client.package, id: 'future', name: 'Future inactive', status: 'inactive', startDate: '2027-01-01', endDate: '2027-04-01' },
  ] }
  const progress = packageId => <PackageProgress client={source} user={staff} today={today} packageId={packageId} />
  const view = render(progress('past-0'))
  expect(screen.getByLabelText('List pages')).toHaveTextContent('Page 2 of 2')
  expect(screen.getByText('Past purchase 0').closest('button')).toHaveAttribute('aria-expanded', 'true')
  click('Previous')
  expect(screen.getByText('Past purchase 11')).toBeVisible()
  click('Next')
  expect(screen.getByText('Past purchase 0').closest('button')).toHaveAttribute('aria-expanded', 'true')
  view.rerender(progress('past-11'))
  expect(screen.getByText('Past purchase 11').closest('button')).toHaveAttribute('aria-expanded', 'true')
  view.rerender(progress('future'))
  expect(screen.queryByText('Future inactive')).toBeNull()
  expect(screen.getByText('This package is unavailable.')).toBeVisible()
})
