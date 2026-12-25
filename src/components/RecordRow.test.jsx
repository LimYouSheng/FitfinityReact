import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import RecordRow from './RecordRow.jsx'
import ClientsPage from '../features/clients/ClientsPage.jsx'
import TrainersPage from '../features/trainers/TrainersPage.jsx'
import SessionsPage from '../features/sessions/SessionsPage.jsx'
import TrainerAssignedClients from '../features/trainers/TrainerAssignedClients.jsx'
import ClientProfileTabs from '../features/clients/ClientProfileTabs.jsx'
import { seed } from '../data/seed.js'

beforeEach(() => vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} })))
afterEach(() => { cleanup(); vi.unstubAllGlobals() })
const client = { ...seed.clients[0], status: 'active' }
const trainer = seed.trainers.find(person => person.id === client.trainerId)
const session = { ...seed.sessions.find(item => item.clientId === client.id), id: 'row-session', status: 'planned', date: '2026-12-02', acknowledgement: null }
const props = { user: seed.users.find(person => person.role === 'owner'), clients: [client], trainers: [trainer], sessions: [session], today: '2026-12-01' }

it.each(['clients', 'trainers', 'sessions', 'assigned', 'upcoming', 'history'])('%s opens once from record content, row space and its keyboard View button', async kind => {
  const onOpen = vi.fn(), user = userEvent.setup()
  const overlapping = { ...client, trainerId: 'old-default', additionalPackages: [{ ...client.package, id: 'second-purchase', trainerId: 'second-trainer', trainerName: 'Second Coach' }] }
  const content = kind === 'clients' ? <ClientsPage {...props} clients={[overlapping]} onOpen={onOpen} />
    : kind === 'trainers' ? <TrainersPage {...props} onOpen={onOpen} />
      : kind === 'sessions' ? <SessionsPage {...props} onOpen={onOpen} />
        : kind === 'assigned' ? <TrainerAssignedClients {...props} weeklyFrequencies={seed.settings.weeklyFrequencies} trainer={trainer} onOpenClient={onOpen} />
          : <ClientProfileTabs {...props} client={client} tab={kind} sessions={kind === 'history' ? [{ ...session, status: 'completed', date: '2026-11-30' }] : [session]} onOpenSession={onOpen} />
  const { container } = render(content)
  const row = container.querySelector('.selectable-record-row')
  expect(row).not.toBeNull()
  if (kind === 'clients') {
    expect(within(row).getByText(`${trainer.name}, Second Coach`)).toBeInTheDocument()
    const filter = container.querySelector('[aria-label="Filter clients by trainer"]')
    expect([...filter.options].map(option => option.value)).toEqual(['', trainer.id, 'second-trainer'])
    fireEvent.change(filter, { target: { value: 'second-trainer' } })
    expect(container.querySelector('.selectable-record-row')).toBe(row)
    const search = container.querySelector('input')
    fireEvent.change(search, { target: { value: 'Second Coach' } })
    expect(container.querySelector('.selectable-record-row')).toBe(row)
    fireEvent.change(search, { target: { value: '' } })
  }
  const id = kind === 'clients' || kind === 'assigned' ? client.id : kind === 'trainers' ? trainer.id : session.id
  await user.click(row.querySelector('strong'))
  expect(onOpen).toHaveBeenCalledExactlyOnceWith(id)
  onOpen.mockClear(); await user.click(row)
  expect(onOpen).toHaveBeenCalledExactlyOnceWith(id)
  onOpen.mockClear(); const view = within(row).getByRole('button', { name: /^View/ })
  await user.click(view)
  expect(onOpen).toHaveBeenCalledExactlyOnceWith(id)
  onOpen.mockClear(); view.focus(); await user.keyboard('{Enter}')
  expect(onOpen).toHaveBeenCalledExactlyOnceWith(id)
})

it('embedded controls and prevented clicks do not open the record', () => {
  const onOpen = vi.fn(), onAction = vi.fn()
  const { container } = render(<RecordRow onOpen={onOpen}>
    <label><input type="checkbox" />Select</label>
    <button onClick={onAction}><span>Action</span></button>
    <a href="#other">Related</a>
    <select aria-label="Choice"><option>One</option></select>
    <span onClick={event => event.preventDefault()}>Prevented</span>
  </RecordRow>)
  const row = container.firstChild
  for (const target of ['input', 'label', 'button span', 'a', 'select', ':scope > span']) fireEvent.click(row.querySelector(target))
  expect(onAction).toHaveBeenCalledOnce()
  expect(onOpen).not.toHaveBeenCalled()
})

it('lists an assigned client once without terms and filters only this Trainer’s packages', () => {
  const purchase = { ...client.package, trainerId: trainer.id, sessionsPerWeek: 7, status: 'active' }
  const shared = { ...client, package: { ...purchase, trainerId: 'other', sessionsPerWeek: 1 },
    additionalPackages: [purchase, { ...purchase, id: 'second', sessionsPerWeek: 3 }] }
  const { container } = render(<TrainerAssignedClients {...props} weeklyFrequencies={seed.settings.weeklyFrequencies}
    trainer={trainer} clients={[shared]} onOpenClient={vi.fn()} />)
  const rows = () => container.querySelectorAll('.selectable-record-row')
  expect(rows()).toHaveLength(1)
  expect(rows()[0]).toHaveTextContent(shared.type)
  expect(rows()[0]).not.toHaveTextContent(/sessions|weekly|packages/i)
  const filter = container.querySelector('[aria-label="Filter assigned clients by frequency"]')
  expect([...filter.options].map(item => item.value)).toEqual(['', '1', '2', '3', '4', '5', '6', '7'])
  for (const value of ['1', '3', '7', '']) {
    fireEvent.change(filter, { target: { value } })
    expect(rows()).toHaveLength(value === '1' ? 0 : 1)
  }
})
