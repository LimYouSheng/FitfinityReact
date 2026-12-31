import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ActionConfirmationProvider } from './components/ActionConfirmationProvider.jsx'
import { EditGuardProvider } from './components/EditGuardProvider.jsx'
import { DEFAULT_PACKAGES } from './data/mockPackages.js'
import { mockPolicy } from './data/mockPolicy.js'
import { seed } from './data/seed.js'
import ClientPackageFields from './features/clients/ClientPackageFields.jsx'
import usePackageChoices from './features/clients/usePackageChoices.js'
import ContentManagementPage from './features/content/ContentManagementPage.jsx'
import PayCycleList from './features/remuneration/PayCycleList.jsx'
import PackagesPage from './features/setup/PackagesPage.jsx'
import AdminDirectory from './features/staff/AdminDirectory.jsx'
import TrainerAssignedClients from './features/trainers/TrainerAssignedClients.jsx'
import TrainersPage from './features/trainers/TrainersPage.jsx'
import useAppNavigation from './hooks/useAppNavigation.js'
import { PageState } from './hooks/usePageState.js'
import { PortalData } from './hooks/usePortalData.js'
import { directoryId } from './test/directory.js'
import { render } from './test/renderWithNotifications.jsx'

const owner = { id: 'owner', role: 'owner' }
const records = Array.from({ length: 21 }, (_, index) => ({
  id: directoryId(100 + index), name: 'Record ' + String(index + 1).padStart(2, '0'),
}))
const templates = records.map(row => ({ ...DEFAULT_PACKAGES[0], ...row }))

// Keep the real navigation state mounted across list, detail and Back. Only the
// service response is synthetic. No page button, page state or hook is mocked.
function ListRoute({ list }) {
  const { pageState, path, navigate } = useAppNavigation(owner.id)
  return <PageState.Provider value={pageState}>
    {path === 'list' ? list(navigate) : <h1>{path}</h1>}
  </PageState.Provider>
}

function showList(list, rows = records) {
  const read = vi.fn(async ({ page, subject }) => {
    if (subject) return { items: rows.filter(row => row.id === subject), total: 1, currentPage: 1, pageCount: 1 }
    return { items: rows.slice((page - 1) * 10, page * 10), currentPage: page, total: rows.length, pageCount: Math.ceil(rows.length / 10) }
  })
  const snapshot = { user: owner, capabilities: { readCaching: true }, serverAt: 'first', sessionGeneration: 0 }
  const services = { readDirectoryPage: read, readCataloguePage: read }
  render(<PortalData value={{ snapshot, services }}><ActionConfirmationProvider><EditGuardProvider>
    <ListRoute list={navigate => list(navigate, read)} />
  </EditGuardProvider></ActionConfirmationProvider></PortalData>)
  return read
}

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  history.replaceState(null, '', '/#/list')
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); history.replaceState(null, '', '/') })

async function checkPage(number, count = 3) {
  expect(await screen.findByText('Page ' + number + ' of ' + count)).toBeVisible()
  const nav = within(screen.getByRole('navigation', { name: 'List pages' }))
  expect(nav.getByRole('button', { name: 'Previous' }).disabled).toBe(number === 1)
  expect(nav.getByRole('button', { name: 'Next' }).disabled).toBe(number === count)
}

async function turn(direction, number, count) {
  const nav = within(screen.getByRole('navigation', { name: 'List pages' }))
  await act(async () => fireEvent.click(nav.getByRole('button', { name: direction })))
  await checkPage(number, count)
}

it.each([
  {
    view: 'Admin', route: 'admins/', rows: records.map(({ id, name }) => ({ id, details: { name, email: id + '@example.test' }, status: 'active' })),
    list: (navigate, read) => <AdminDirectory records={[]} readPage={read} onNavigate={navigate} />,
  },
  {
    view: 'Trainers', route: 'trainers/', rows: records.map(row => ({ ...seed.trainers[0], ...row })),
    list: (navigate, read) => <TrainersPage trainers={[]} readPage={read} onOpen={id => navigate('trainers/' + id)} />,
  },
  {
    view: 'Assigned Clients', route: 'clients/', rows: records.map(row => ({ ...seed.clients[0], ...row })),
    list: navigate => <TrainerAssignedClients trainer={{ id: directoryId(1) }} clients={[]} sessions={[]}
      weeklyFrequencies={[1, 2]} onOpenClient={id => navigate('clients/' + id)} />,
  },
  {
    view: 'Package templates', route: 'packages/', rows: templates,
    list: (navigate, read) => <PackagesPage policy={mockPolicy} packages={[]} readPage={read} onNavigate={navigate} />,
  },
  {
    view: 'Content', route: 'content/', rows: records.map(({ id, name }) => ({ id, title: name, key: id, body: name, status: 'published' })),
    list: (navigate, read) => <ContentManagementPage entries={[]} readPage={read} onNavigate={navigate} />,
  },
])('$view opens the right last row, restores its page on Back and returns to page one', async ({ list, rows, route }) => {
  const read = showList(list, rows)
  await checkPage(1)
  expect(screen.getByText('Record 10')).toBeVisible()
  await turn('Next', 2)
  expect(screen.queryByText('Record 10')).toBeNull()
  expect(screen.getByText('Record 11')).toBeVisible()
  expect(screen.getByText('Record 20')).toBeVisible()
  await turn('Next', 3)
  expect(screen.queryByText('Record 20')).toBeNull()
  fireEvent.click(screen.getByText('Record 21'))
  expect(await screen.findByRole('heading', { name: route + records[20].id })).toBeVisible()
  await act(async () => history.back())
  await checkPage(3)
  expect(screen.getByText('Record 21')).toBeVisible()
  await turn('Previous', 2)
  expect(screen.getByText('Record 11')).toBeVisible()
  await turn('Previous', 1)
  expect(screen.getByText('Record 01')).toBeVisible()
  expect(read).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1 }))
})

it('opens a later pay cycle, goes back and filters from the last page', async () => {
  const views = Array.from({ length: 12 }, (_, i) => {
    const key = '2026-' + String(12 - i).padStart(2, '0')
    return { key, cycle: { start: key + '-01', end: key + '-28' }, isCurrent: !i }
  })
  showList(navigate => <PayCycleList user={owner} views={views} onNavigate={navigate} />)
  await checkPage(1, 2)
  await turn('Next', 2, 2)
  fireEvent.click(screen.getByLabelText('View pay cycle 2026-01'))
  expect(await screen.findByRole('heading', { name: 'remuneration/2026-01' })).toBeVisible()
  await act(async () => history.back())
  await checkPage(2, 2)
  await turn('Previous', 1, 2)
  expect(screen.getByLabelText('View pay cycle 2026-12')).toBeVisible()
  await turn('Next', 2, 2)
  fireEvent.change(screen.getByLabelText('Month'), { target: { value: '12' } })
  expect(screen.getByLabelText('View pay cycle 2026-12')).toBeVisible()
  expect(screen.queryByLabelText('View pay cycle 2026-01')).toBeNull()
  expect(screen.queryByLabelText('List pages')).toBeNull()
})

function PackagePicker() {
  const [draft, update] = useState({ packageId: '', startDate: '2027-01-01', sessionsPerWeek: 1 })
  const choices = usePackageChoices(draft.packageId, [])
  return <ClientPackageFields packages={choices.items} packageChoices={choices.remote} packagePending={choices.pending}
    policy={mockPolicy} draft={draft} onChange={patch => update({ ...draft, ...patch })} />
}

it('selects a PT package from the last page and retains it while browsing back to the first', async () => {
  const read = showList(() => <PackagePicker />, templates)
  const picker = () => screen.getByRole('combobox', { name: 'PT Package' })
  await screen.findByRole('option', { name: /Record 01/ })
  const user = userEvent.setup()
  await user.click(picker())
  await checkPage(1)
  const pending = Promise.withResolvers()
  read.mockImplementationOnce(() => pending.promise)
  const next = () => screen.getByRole('button', { name: 'Next' })
  await user.click(next())
  expect(picker()).toHaveAttribute('aria-expanded', 'true')
  expect(picker()).toHaveFocus()
  expect(next()).toBeDisabled()
  await user.click(next())
  expect(read).toHaveBeenCalledTimes(2)
  await act(async () => pending.resolve({ items: templates.slice(10, 20), currentPage: 2, pageCount: 3, total: 21 }))
  await checkPage(2)
  await user.click(next())
  await checkPage(3)
  const menu = within(screen.getByRole('listbox', { name: 'PT Package' }))
  await user.click(menu.getByRole('option', { name: /Record 21/ }))
  expect(picker()).toHaveValue(templates[20].id)
  expect(screen.queryByRole('listbox')).toBeNull()
  picker().focus()
  await user.keyboard('{Enter}{Tab}')
  expect(screen.getByRole('button', { name: 'Previous' })).toHaveFocus()
  await user.keyboard('{Enter}')
  await checkPage(2)
  expect(picker()).toHaveFocus()
  await turn('Previous', 1)
  expect(picker()).toHaveValue(templates[20].id)
  expect(read).toHaveBeenCalledWith(expect.objectContaining({ subject: templates[20].id }))
  fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: /Record 01/ }))
  expect(picker()).toHaveValue(templates[0].id)
})
