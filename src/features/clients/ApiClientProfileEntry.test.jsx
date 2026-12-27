import { File as NodeFile } from 'node:buffer'
import useProfileReview from '../../hooks/useProfileReview.js'
import { renderHook } from '@testing-library/react'
import { useMessageAlerts } from '../../hooks/useMessageAlerts.js'
import { createPortalServices } from '../../services/portalService.js'
import { createApiPortalAdapter } from '../../services/apiPortalAdapter.js'
import { directoryData, portalContextData } from '../../test/directory.js'
import { authPolicy, failure, jsonResponse, sessionInfo } from '../../test/api.js'
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { render } from '../../test/renderWithNotifications.jsx'
import { PortalData } from '../../hooks/usePortalData.js'
import { ActionConfirmationProvider } from '../../components/ActionConfirmationProvider.jsx'
import { EditGuardProvider, useEditGuard } from '../../components/EditGuardProvider.jsx'
import ApiClientProfileEntry from './ApiClientProfileEntry.jsx'
import { seed } from '../../data/seed.js'

function EditState() {
  const { isolateEditor, activeEdit } = useEditGuard()
  return <output data-testid="edit-state">{isolateEditor ? 'isolated' : 'open'} {activeEdit ? 'changed' : 'clean'}</output>
}

afterEach(() => { cleanup(); vi.unstubAllGlobals() })
it.each([true, false])('renders actual Client fields before the selected record and respects progress authority %s', async coachingNotes => {
  const client = { ...seed.clients[0], version: 7, people: [{ ...seed.clients[0], id: 'client-person', version: 1 }] }
  let resolve
  const readDirectoryPage = vi.fn(() => new Promise(done => { resolve = done }))
  const readClientProgress = vi.fn().mockResolvedValue({ exercises: [], completedByPackage: { [client.package.id]: 3 } })
  const snapshot = { user: { id: 'owner', role: 'owner' }, sessionGeneration: 0, policy: seed.settings,
    data: { trainers: [], clients: [], sessions: [] }, capabilities: { readCaching: true, apiBackedWorkflows: true, clientPersonalWrites: true, sessionOutcomeWrites: true, clientNoteWrites: true } }
  const readClientNotes = vi.fn().mockResolvedValueOnce(client).mockImplementation(() => new Promise(() => {}))
  const services = { readDirectoryPage, readClientProgress, readClientNotes, clientService: {} }
  const profile = serverAt => <PortalData value={{ snapshot: { ...snapshot, serverAt }, services, refresh: vi.fn(), today: '2026-09-02' }}><ActionConfirmationProvider><EditGuardProvider><ApiClientProfileEntry subject={client.id} parts={['clients', client.id]} navigate={vi.fn()} openSession={vi.fn()} /></EditGuardProvider></ActionConfirmationProvider></PortalData>
  const { rerender } = render(profile('2026-09-02T08:00:00Z'))
  expect(screen.getByRole('heading', { name: 'General Information' })).toBeVisible()
  expect(document.querySelectorAll('.profile-info-grid .info-row')).toHaveLength(9)
  expect([...document.querySelectorAll('.profile-fields > .info-row > span:first-child')].map(el => el.textContent))
    .toEqual(['Name', 'Mobile Number', 'Email', 'Birthday', 'Gender', 'Gym membership', 'Start date', 'Emergency contact', 'Trainers'])
  expect(document.querySelectorAll('.profile-info-grid .resource-loading-bar')).toHaveLength(9)
  expect(document.querySelectorAll('.profile-card-statuses .green,.profile-card-statuses .amber')).toHaveLength(0)
  for (const button of screen.getAllByRole('button', { name: 'Edit', exact: true })) expect(button).toBeDisabled()
  const menu = document.querySelector('details.profile-menu')
  fireEvent.click(menu.querySelector('summary'))
  expect(menu.open).toBe(true)
  await act(async () => resolve({ items: [client], scope: { authority: 'a'.repeat(64), personalWrite: true, coachingNotes }, directory: { data: { trainers: seed.trainers } } }))
  expect(document.querySelector('details.profile-menu')).toBe(menu)
  expect(menu.open).toBe(true)
  fireEvent.click(menu.querySelector('summary'))
  expect(screen.getByRole('heading', { name: client.name })).toBeVisible()
  expect(document.querySelectorAll('.profile-info-grid .info-row')).toHaveLength(9)
  expect(document.querySelectorAll('.profile-info-grid .resource-loading-bar')).toHaveLength(0)
  expect(readDirectoryPage).toHaveBeenCalledExactlyOnceWith({ resource: 'clients', subject: client.id })
  expect(readClientProgress).not.toHaveBeenCalled()
  if (!coachingNotes) {
    expect(screen.queryByRole('button', { name: 'Progress', exact: true })).not.toBeInTheDocument()
    return
  }
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Progress', exact: true })))
  expect(readClientProgress).toHaveBeenCalledExactlyOnceWith({ id: client.id, includeCounts: true })
  expect(screen.getByText(`3 / ${client.package.total}`)).toBeVisible()

  // A confirmed purchase is in the directory before the independent notes refresh.
  fireEvent.click(screen.getByRole('button', { name: 'Package', exact: true }))
  expect(readClientNotes).toHaveBeenCalledOnce()
  const queued = { ...client.package, id: 'new-purchase', name: 'Next package', stage: 'queued', used: 0, startDate: '2026-11-15', endDate: '2027-02-12' }
  const next = { ...client, version: 8, additionalPackages: [queued] }
  readDirectoryPage.mockResolvedValue({ items: [next], scope: { authority: 'b'.repeat(64), personalWrite: true, coachingNotes }, directory: { data: { trainers: seed.trainers } } })
  await act(async () => rerender(profile('2026-09-02T08:10:00Z')))
  expect(readClientNotes).toHaveBeenLastCalledWith(next)
  expect(document.querySelector('[data-package-id="new-purchase"]')).toBeVisible()
  expect(document.querySelector(`[data-package-id="${client.package.id}"]`)).toBeVisible()
  expect(document.querySelector('details.profile-menu')).toBe(menu)

  // A new person on the same account must not inherit the open menu or a draft.
  fireEvent.click(menu.querySelector('summary'))
  const replacement = { ...next, people: [{ ...next.people[0], id: 'another-person' }] }
  readDirectoryPage.mockResolvedValue({ items: [replacement], scope: { authority: 'c'.repeat(64), personalWrite: true, coachingNotes } })
  await act(async () => rerender(profile('2026-09-02T08:20:00Z')))
  expect(menu).not.toBeInTheDocument()
  expect(document.querySelector('details.profile-menu').open).toBe(false)
})

it('keeps the same authorised Trainer draft when their own purchase starts during cover', async () => {
  const trainer = { ...seed.trainers[1], status: 'active', approvalNeeded: { addClient: true } }
  const user = { id: trainer.userId, name: trainer.name, role: 'trainer', trainerId: trainer.id }
  const person = { id: 'same-person', version: 1, name: 'Jamie', birthday: '1990-01-01', gender: 'Other',
    email: '', phone: { countryCode: '+65', number: '91234567' },
    emergencyContact: { name: '', relationship: '', countryCode: '+65', number: '' } }
  const client = { ...seed.clients[0], ...person, id: 'client', type: 'Individual', status: 'active', people: [person],
    additionalPackages: [{ ...seed.clients[0].package, id: 'own', status: 'active', trainerId: trainer.id,
      startDate: '2026-10-14', endDate: '2027-01-14', total: 12, used: 0 }] }
  const page = temporaryCover => ({
    items: [{ ...client, temporaryCover }],
    scope: { temporaryCover, authority: (temporaryCover ? 'a' : 'b').repeat(64), personalWrite: true, coachingNotes: true },
  })
  const initial = Promise.withResolvers()
  const services = { readDirectoryPage: vi.fn().mockReturnValueOnce(initial.promise).mockResolvedValue(page(false)),
    clientService: { update: vi.fn() } }
  const view = (serverAt, today) => {
    const snapshot = { user, serverAt, sessionGeneration: 0, policy: seed.settings,
      data: { trainers: [seed.trainers[0], trainer], clients: [], sessions: [] },
      capabilities: { readCaching: true, apiBackedWorkflows: true, clientPersonalWrites: true } }
    return <PortalData value={{ snapshot, services, refresh: vi.fn(), today }}><ActionConfirmationProvider><EditGuardProvider>
      <ApiClientProfileEntry subject={client.id} parts={['clients', client.id]} navigate={vi.fn()} openSession={vi.fn()} />
    </EditGuardProvider></ActionConfirmationProvider></PortalData>
  }
  const { rerender } = render(view('2026-10-13T15:59:00Z', '2026-10-13'))
  await act(async () => initial.resolve(page(true)))
  expect(screen.getByRole('heading', { name: 'Jamie' })).toBeVisible()
  const panel = within(screen.getByRole('heading', { name: 'General Information' }).closest('section'))
  const edit = panel.getByRole('button', { name: 'Edit' })
  expect(edit).toBeEnabled()
  fireEvent.click(edit)
  const name = screen.getByLabelText('Client name')
  fireEvent.change(name, { target: { value: 'Unsaved name' } })
  await act(async () => rerender(view('2026-10-13T16:01:00Z', '2026-10-14')))
  expect(services.readDirectoryPage).toHaveBeenCalledTimes(2)
  expect(screen.getByLabelText('Client name')).toBe(name)
  expect(name).toHaveValue('Unsaved name')
  expect(name).toBeEnabled()
  expect(services.clientService.update).not.toHaveBeenCalled()
})

it.each(['intake', 'future purchase', 'notes pending', 'notes unavailable'])('retains a Trainer’s authorised worksheet while refreshing a profile with %s', async assignment => {
  const coachingNotes = assignment.startsWith('notes')
  const trainerId = seed.trainers[0].id
  const person = { id: 'person', version: 1, name: 'Client', birthday: '1990-01-01' }
  const client = { ...seed.clients[0], ...person, id: 'client', trainerId, people: [person], status: 'active',
    additionalPackages: [], packageHistory: [], intakePending: assignment === 'intake',
    package: assignment === 'intake' ? null : { ...seed.clients[0].package, trainerId, status: 'active', used: 0, total: 12, startDate: coachingNotes ? '2020-10-14' : '2036-10-14' } }
  const scope = { authority: 'a'.repeat(64), coachingNotes, personalWrite: false }
  const services = {
    readDirectoryPage: vi.fn().mockResolvedValueOnce({ items: [client], scope }).mockResolvedValue({ items: [{ ...client, version: 2, remarks: 'Changed elsewhere' }], scope }),
    clientService: { saveAssessment: vi.fn() },
    readClientNotes: assignment === 'notes pending' ? vi.fn(() => new Promise(() => {}))
      : vi.fn().mockRejectedValue(Object.assign(new Error('Unavailable'), { status: 503 })),
    readClientAssessments: vi.fn(async current => ({ businessDate: '2026-10-13', people: current.people.map(row => ({ ...row, assessments: {} })) })),
  }
  const view = (serverAt, healthFormExchange) => {
    const snapshot = { serverAt, sessionGeneration: 0, user: { id: 'user', role: 'trainer', trainerId, name: 'Trainer', healthFormExchange }, policy: seed.settings,
      data: { trainers: seed.trainers, clients: [], sessions: [], packages: [] },
      capabilities: { readCaching: true, apiBackedWorkflows: true, clientNoteWrites: true, clientAssessmentWorkflows: true } }
    return <PortalData value={{ snapshot, services, refresh: vi.fn(), today: '2026-10-13' }}><ActionConfirmationProvider><EditGuardProvider>
      <EditState />
      <ApiClientProfileEntry subject={client.id} parts={['clients', client.id]} navigate={vi.fn()} openSession={vi.fn()} />
    </EditGuardProvider></ActionConfirmationProvider></PortalData>
  }
  const { rerender } = render(view('2026-10-13T10:00:00Z', true))
  fireEvent.click(await screen.findByText('Health & Assessments'))
  fireEvent.click(await screen.findByRole('button', { name: 'Static Balance — Not filled' }))
  const trial = () => screen.queryByRole('spinbutton', { name: 'Eyes open — trial 1 (seconds)' })
  expect(screen.getByTestId('edit-state')).toHaveTextContent('isolated clean')
  fireEvent.change(trial(), { target: { value: '7' } })
  expect(screen.getByTestId('edit-state')).toHaveTextContent('isolated changed')
  await act(async () => rerender(view('2026-10-13T10:10:00Z', true)))
  expect(services.readDirectoryPage).toHaveBeenCalledTimes(2)
  expect(trial()).toHaveValue(7)
  expect(services.readClientAssessments).toHaveBeenCalledOnce()
  await act(async () => rerender(view('2026-10-13T10:10:00Z', false)))
  expect(trial()).toBeNull()
  expect(screen.getByLabelText('Eyes open — trial 1 (seconds)')).toHaveTextContent('7')
  expect(screen.queryByRole('button', { name: 'Complete' })).toBeNull()
  expect(services.readClientAssessments).toHaveBeenCalledOnce()
  if (coachingNotes) expect(services.readClientNotes).toHaveBeenCalled()
  else expect(services.readClientNotes).not.toHaveBeenCalled()
  expect(services.clientService.saveAssessment).not.toHaveBeenCalled()
})

it('keeps the real Progress structure on a cold deep link and supports historical-only packages', async () => {
  const original = seed.clients[0], purchased = { ...original.package, status: 'inactive' }
  const client = { ...original, package: null, additionalPackages: [], packageHistory: [purchased] }
  let resolve
  const readDirectoryPage = vi.fn(() => new Promise(done => { resolve = done }))
  const readClientProgress = vi.fn().mockResolvedValue({ exercises: [], completedByPackage: {} })
  const snapshot = { user: { id: 'owner', role: 'owner' }, sessionGeneration: 0, policy: seed.settings,
    data: { trainers: [], clients: [], sessions: [] }, capabilities: { readCaching: true, apiBackedWorkflows: true, sessionOutcomeWrites: true } }
  render(<PortalData value={{ snapshot, services: { readDirectoryPage, readClientProgress, clientService: {} }, refresh: vi.fn() }}><ActionConfirmationProvider><EditGuardProvider><ApiClientProfileEntry subject={client.id} parts={['clients', client.id, 'progress', purchased.id]} navigate={vi.fn()} openSession={vi.fn()} /></EditGuardProvider></ActionConfirmationProvider></PortalData>)
  expect(screen.getByText('Loading package name…')).toBeInTheDocument()
  expect(screen.queryByText('This package is unavailable.')).not.toBeInTheDocument()
  expect(document.querySelector('.strength-progress-item .resource-loading-bar')).not.toBeNull()
  await act(async () => resolve({ items: [client], scope: { authority: 'a'.repeat(64), personalWrite: true, coachingNotes: true }, directory: { data: { trainers: seed.trainers } } }))
  expect(screen.queryByText('Loading package name…')).not.toBeInTheDocument()
  expect(screen.queryByText('This package is unavailable.')).not.toBeInTheDocument()
})

it('refreshes the open Trainer profile view and retained client page after a remote save', async () => {
  const source = { ...directoryData(), packages: [] }
  const client = source.clients[0]
  const subject = client.id
  const identity = { ...sessionInfo(), readCaching: true, user: { ...sessionInfo().user, role: 'trainer', trainerId: source.trainers[0].id } }
  const scope = { authority: 'a'.repeat(64), personalWrite: false, personalNameWrite: false, coachingNotes: false, rates: false, ownAvailability: false }
  let socket, changed = false
  vi.stubGlobal('WebSocket', class {
    constructor() { socket = this }
    close() {}
  })
  const fetchImpl = vi.fn(async raw => {
    const url = new URL(raw)
    if (url.pathname === '/auth/policy') return jsonResponse(authPolicy)
    if (url.pathname === '/me') return jsonResponse(identity)
    if (url.pathname === '/api/portal/context') return jsonResponse(portalContextData(identity, source))
    if (url.pathname === '/api/portal/summary') return jsonResponse({ identity, unread: 0, renewalCount: 0, approvalCount: 0, renewals: [] })
    if (url.pathname === '/api/portal/socket') return jsonResponse({ url: 'wss://example.test/live', ticket: 'grant' })
    if (url.pathname === '/api/portal/alerts') return jsonResponse({ live: true, cursor: changed ? 'after' : 'before', messages: changed ? ['update'] : [], publicKey: null, bindings: [] })
    if (url.pathname === '/api/portal/directory') return jsonResponse({ identity, resource: 'clients', subject, revision: (changed ? 'b' : 'a').repeat(64), unchanged: false, scope,
      page: 1, pageCount: 1, total: 1, query: '', status: 'all', kind: '', gender: '', trainer: null, trainerChoices: [], typeChoices: [], value: source })
    throw new Error('Unexpected request ' + url.pathname)
  })
  const services = createPortalServices(createApiPortalAdapter({ baseUrl: 'https://api.example', fetchImpl }))
  const snapshot = await services.load({ resources: [], path: 'clients/' + subject })
  await services.setReadActivity({ visible: true, connected: true, ready: true })
  await services.readDirectoryPage({ resource: 'clients', subject })
  const refresh = vi.fn(async () => {})
  const navigate = vi.fn()
  function View() {
    useMessageAlerts({ services, identity: identity.user.id, enabled: true, navigate, refresh })
    return <ApiClientProfileEntry subject={subject} parts={['clients', subject]} navigate={navigate} openSession={vi.fn()} />
  }
  render(<PortalData value={{ snapshot, services, refresh }}><ActionConfirmationProvider><EditGuardProvider><View /></EditGuardProvider></ActionConfirmationProvider></PortalData>)
  expect(await screen.findByRole('heading', { name: 'API Client' })).toBeVisible()
  await act(async () => socket.onopen())
  changed = true
  client.name = 'Updated Client'
  client.people[0].name = client.name
  client.version++
  await act(async () => socket.onmessage({ data: 'messages' }))
  expect(await screen.findByRole('heading', { name: 'Updated Client' })).toBeVisible()
  expect(screen.getByRole('status')).toHaveTextContent('New message received.')
  expect(navigate).not.toHaveBeenCalled()
  expect(refresh).toHaveBeenCalledOnce()
  const count = fetchImpl.mock.calls.length
  const cached = await services.readDirectoryPage({ resource: 'clients', subject })
  expect(cached.items[0].name).toBe('Updated Client')
  expect(fetchImpl).toHaveBeenCalledTimes(count)
})

it('refreshes a clean profile review once, stops on changed authority and never retries business conflicts', async () => {
  const record = { id: 'client', version: 7, status: 'active' }
  const snapshot = { sessionGeneration: 1, user: { id: 'owner' } }
  const revalidate = vi.fn().mockResolvedValue({ ...record, version: 8 })
  const wrapper = ({ children }) => <PortalData value={{ snapshot }}>{children}</PortalData>
  const { result } = renderHook(() => useProfileReview('clients', record, revalidate), { wrapper })
  const changed = { code: 'VERSION_CONFLICT', status: 409 }
  const review = vi.fn().mockRejectedValueOnce(changed).mockResolvedValue('ready')
  await expect(result.current(review)).resolves.toBe('ready')
  expect(review.mock.calls).toEqual([[7], [8]])
  expect(revalidate).toHaveBeenCalledOnce()
  review.mockRejectedValueOnce({ code: 'state_conflict', status: 409 })
  await expect(result.current(review)).rejects.toHaveProperty('code', 'state_conflict')
  expect(revalidate).toHaveBeenCalledOnce()
  revalidate.mockResolvedValueOnce(null)
  review.mockRejectedValueOnce(changed)
  await expect(result.current(review)).rejects.toThrow('no longer available')
  expect(review).toHaveBeenCalledTimes(4)
  review.mockRejectedValue(changed)
  await expect(result.current(review)).rejects.toThrow('changed again')
  expect(review).toHaveBeenCalledTimes(6)
})

it.each(['quiet assignment wake', 'denied health read'])('withholds a temporary profile on Back and closes it after a %s', async trigger => {
  const source = { ...directoryData(), packages: [], clientAssessmentWorkflows: true }
  const client = source.clients[0], subject = client.id
  const own = source.trainers[0]
  client.trainer_id = client.purchases[0].trainer_id = client.purchases[0].purchased_trainer_id = '00000000-0000-4000-8000-000000000099'
  const identity = { ...sessionInfo(), readCaching: true, user: { ...sessionInfo().user, role: 'trainer', trainerId: own.id } }
  const scope = { temporaryCover: true, authority: 'b'.repeat(64), coachingNotes: true, ownAvailability: false, personalWrite: false, personalNameWrite: false, rates: false }
  const profile = { identity, scope, resource: 'clients', subject, revision: 'a'.repeat(64), unchanged: false, page: 1, pageCount: 1, total: 1, query: '', status: 'all', kind: '', gender: '', trainer: null, trainerChoices: [], typeChoices: [], value: source }
  const back = Promise.withResolvers()
  const directory = vi.fn().mockResolvedValueOnce(jsonResponse(profile)).mockReturnValueOnce(back.promise).mockResolvedValue(failure('not_found', 404))
  const fetchImpl = vi.fn(async raw => {
    const url = new URL(raw)
    if (url.pathname === '/auth/policy') return jsonResponse(authPolicy)
    if (url.pathname === '/me') return jsonResponse(identity)
    if (url.pathname === '/api/portal/context') return jsonResponse(portalContextData(identity, source))
    if (url.pathname === '/api/portal/directory') return directory()
    if (url.pathname === `/api/clients/${subject}/assessment-records`) return failure('not_found', 404)
    if (url.pathname === '/api/portal/summary') return jsonResponse({ identity, unread: 0, renewalCount: 0, approvalCount: 0, renewals: [] })
    if (url.pathname === '/api/portal/alerts') return jsonResponse({ live: true, cursor: 'after', messages: [], publicKey: null, bindings: [] })
    throw new Error('Unexpected request ' + url.pathname)
  })
  const services = createPortalServices(createApiPortalAdapter({ baseUrl: 'https://api.example', fetchImpl }))
  const snapshot = await services.load({ resources: [], path: 'clients/' + subject })
  expect(snapshot.capabilities.clientAssessmentWorkflows).toBe(true)
  expect(snapshot.capabilities.clientCreation).toBeFalsy()
  const ready = await services.readDirectoryPage({ resource: 'clients', subject })
  const navigate = vi.fn()
  const page = () => render(<PortalData value={{ snapshot, services, refresh: vi.fn() }}><ActionConfirmationProvider><EditGuardProvider><ApiClientProfileEntry subject={subject} parts={['clients', subject]} navigate={navigate} openSession={vi.fn()} /></EditGuardProvider></ActionConfirmationProvider></PortalData>)
  const previous = page()
  await act(async () => {})
  expect(screen.queryByText(client.name)).not.toBeInTheDocument()
  expect(directory).toHaveBeenCalledTimes(2)
  await act(async () => back.resolve(jsonResponse({ ...profile, value: null, unchanged: true })))
  expect(screen.getByRole('heading', { name: client.name })).toBeVisible()
  await act(async () => {
    if (trigger === 'denied health read') {
      await expect(services.readClientAssessments(ready.items[0])).rejects.toMatchObject({ status: 404 })
    } else await services.readMessageAlerts({ cursor: 'before', recheckAssignments: true })
  })
  expect(screen.getByText('This client is unavailable for your account.')).toBeVisible()
  expect(screen.queryByText(client.name)).not.toBeInTheDocument()
  expect(directory).toHaveBeenCalledTimes(3)
  expect(navigate).toHaveBeenCalledExactlyOnceWith('sessions', { replace: true })
  previous.unmount()
  navigate.mockClear()
  page()
  expect(await screen.findByText('This client is unavailable for your account.')).toBeVisible()
  expect(navigate).not.toHaveBeenCalled()
})

it.each([
  ['General Information', true], ['Remarks', true], ['Health / Limitation Notes', true],
  ['Complete', true], ['Save as Draft', true], ['Import', true],
  ['General Information', false], ['Complete', false], ['Import', false],
])('distinguishes a new client scope from an unavailable profile after rejected %s (refreshed %s)', async (action, refreshed) => {
  const person = { id: 'person', version: 1, name: 'Jamie', birthday: '1990-01-01', gender: 'Other',
    email: '', phone: { countryCode: '+65', number: '91234567' },
    emergencyContact: { name: '', relationship: '', countryCode: '+65', number: '' } }
  const client = { ...seed.clients[0], ...person, id: 'client', type: 'Individual', status: 'active',
    people: [person], notesAvailable: true, healthNotes: '', remarks: 'Old' }
  const next = { ...client, version: 2, people: [{ ...person, version: 2 }],
    additionalPackages: [{ ...client.package, id: 'renewal', stage: 'queued' }] }
  const profile = (row, authority) => ({ items: [row], scope: { authority: authority.repeat(64), personalWrite: true, coachingNotes: true } })
  const readDirectoryPage = vi.fn().mockResolvedValueOnce(profile(client, 'a'))
  if (refreshed) readDirectoryPage.mockResolvedValue(profile(next, 'b'))
  else readDirectoryPage.mockRejectedValue(Object.assign(new Error('Offline'), { status: 503 }))
  const save = vi.fn().mockRejectedValue(Object.assign(new Error('Changed'), { status: 409, code: 'VERSION_CONFLICT' }))
  const services = {
    readDirectoryPage, readClientNotes: async row => row, clientService: { update: save, saveAssessment: save },
    readClientAssessments: vi.fn(async row => ({ businessDate: '2026-10-13', people: row.people.map(item => ({ ...item, assessments: {} })) })),
    exportAssessmentPdfs: vi.fn(), recoverAssessmentPdfImport: async () => ({ pending: null }),
    reviewAssessmentPdfs: async () => ({ expected: 'a'.repeat(64), rows: [{ formId: 'balance', title: 'Static Balance', status: 'replace' }] }),
    importAssessmentPdfs: save,
  }
  const snapshot = { user: { id: 'owner', role: 'owner', name: 'Owner' }, sessionGeneration: 0, policy: seed.settings,
    data: { trainers: seed.trainers, clients: [], sessions: [] }, capabilities: { readCaching: true, apiBackedWorkflows: true,
      clientPersonalWrites: true, clientNoteWrites: true, clientAssessmentWorkflows: true } }
  render(<PortalData value={{ snapshot, services, refresh: vi.fn().mockResolvedValue(snapshot), today: '2026-10-13' }}><ActionConfirmationProvider><EditGuardProvider>
    <ApiClientProfileEntry subject={client.id} parts={['clients', client.id]} navigate={vi.fn()} openSession={vi.fn()} />
  </EditGuardProvider></ActionConfirmationProvider></PortalData>)
  await screen.findByRole('heading', { name: 'Jamie' })
  const assessment = ['Import', 'Complete', 'Save as Draft'].includes(action)
  if (assessment) {
    fireEvent.click(screen.getByText('Health & Assessments'))
    const balance = await screen.findByRole('button', { name: 'Static Balance — Not filled' })
    if (action === 'Import') {
      const file = new NodeFile(['%PDF-test'], '35_Static_Balance_Assessment_Form.pdf', { type: 'application/pdf' })
      fireEvent.change(screen.getByLabelText('Import returned assessment PDFs'), { target: { files: [file] } })
    } else {
      fireEvent.click(balance)
      fireEvent.change(screen.getByLabelText('Eyes open — trial 1 (seconds)'), { target: { value: '12' } })
    }
    fireEvent.click(await screen.findByRole('button', { name: action }))
  } else {
    const panel = within(screen.getByRole('heading', { name: action }).closest('section'))
    const edit = panel.getByRole('button', { name: 'Edit' })
    await waitFor(() => expect(edit).toBeEnabled())
    fireEvent.click(edit)
    const field = action === 'General Information' ? panel.getByLabelText('Client name') : panel.getByRole('textbox')
    fireEvent.change(field, { target: { value: 'My changes' } })
    fireEvent.click(panel.getByRole('button', { name: 'Save' }))
  }
  if (!['Import', 'Save as Draft'].includes(action)) fireEvent.click(await screen.findByRole('button', { name: 'Confirm' }))
  expect(await screen.findByRole('alert')).toHaveTextContent(refreshed ? /changed and your edits weren’t saved/ : /couldn’t be loaded/)
  expect(save).toHaveBeenCalledOnce()
  expect(screen.queryByRole('dialog')).toBeNull()
  if (refreshed) {
    expect(readDirectoryPage).toHaveBeenCalledTimes(2)
    if (assessment) expect(screen.queryByDisplayValue('My changes')).toBeNull()
    else {
      expect(screen.getByDisplayValue('My changes')).toBeVisible()
      expect(save.mock.calls[0][0].reviewed.expectedVersion).toBe(1)
      const panel = within(screen.getByRole('heading', { name: action }).closest('section'))
      await act(async () => fireEvent.click(panel.getByRole('button', { name: 'Save' })))
      expect(screen.getByRole('dialog')).toHaveTextContent('Your draft My changes')
      expect(save).toHaveBeenCalledOnce()
      save.mockResolvedValueOnce({})
      await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Confirm' })))
      expect(save.mock.calls[1][0].reviewed.expectedVersion).toBe(2)
    }
  }
  expect(services.readClientAssessments).not.toHaveBeenCalledWith(expect.objectContaining({ revalidate: true }))
})

it.each([
  ['Import Forms', 'remarks'], ['Import this form', 'remarks'], ['Share All 11 Forms', 'remarks'],
  ['Import Forms', 'person'], ['Import this form', 'person'], ['Share All 11 Forms', 'person'],
  ['Import Forms', 'access'],
])('keeps %s bound to the verified person when a return changes %s', async (operation, change) => {
  vi.stubGlobal('File', NodeFile)
  const person = { id: 'person', version: 1, name: 'Jamie', birthday: '1990-01-01' }
  const client = { ...seed.clients[0], ...person, id: 'client', people: [person], status: 'active', notesAvailable: true }
  const scope = { authority: 'a'.repeat(64), coachingNotes: true, personalWrite: true }
  const file = new NodeFile(['%PDF-test'], '35_Static_Balance_Assessment_Form.pdf', { type: 'application/pdf' })
  const slice = vi.spyOn(file, 'slice')
  const gate = Promise.withResolvers()
  const balance = { status: 'filled', revisionId: 'balance-1', answers: { eyes_open_1: 11 },
    clientName: person.name, clientBirthday: person.birthday, date: '2026-10-13' }
  const services = {
    readDirectoryPage: vi.fn().mockResolvedValueOnce({ items: [client], scope }).mockReturnValue(gate.promise),
    readClientNotes: async row => row, clientService: {},
    readClientAssessments: vi.fn(async row => ({ businessDate: '2026-10-13', people: row.people.map(item => ({ ...item, assessments: { balance } })) })),
    recoverAssessmentPdfImport: async () => ({ pending: null }),
    exportAssessmentPdfs: vi.fn().mockResolvedValue([{ filename: file.name, content: btoa('%PDF-test') }]),
    reviewAssessmentPdfs: vi.fn().mockResolvedValue({ expected: 'a'.repeat(64), rows: [{ formId: 'balance', title: 'Static Balance', status: 'replace' }] }),
    importAssessmentPdfs: vi.fn(),
  }
  const snapshot = { user: { id: 'owner', role: 'owner', name: 'Owner' }, sessionGeneration: 0, policy: seed.settings,
    data: { trainers: seed.trainers, clients: [], sessions: [] }, capabilities: { readCaching: true, apiBackedWorkflows: true,
      clientPersonalWrites: true, clientNoteWrites: true, clientAssessmentWorkflows: true } }
  const view = (serverAt, permitted = true) => <PortalData value={{ snapshot: { ...snapshot, serverAt,
    user: { id: 'admin', role: 'admin', name: 'Admin', healthFormExchange: permitted } }, services, today: '2026-10-13' }}>
    <ActionConfirmationProvider><EditGuardProvider>
      <ApiClientProfileEntry subject={client.id} parts={['clients', client.id]} navigate={vi.fn()} openSession={vi.fn()} />
    </EditGuardProvider></ActionConfirmationProvider>
  </PortalData>
  const { rerender } = render(view('2026-10-13T10:00:00Z'))
  await screen.findByRole('heading', { name: 'Jamie' })
  fireEvent.click(screen.getByText('Health & Assessments'))
  const open = await screen.findByRole('button', { name: 'Static Balance — Filled' })
  if (operation === 'Import this form') fireEvent.click(open)
  const share = operation === 'Share All 11 Forms'
  const action = screen.getByRole('button', { name: operation })
  if (!share) fireEvent.click(action)
  await act(async () => rerender(view('2026-10-13T10:10:00Z')))
  if (share) fireEvent.click(action)
  else fireEvent.change(screen.getAllByLabelText('Import returned assessment PDFs').at(-1), { target: { files: [file] } })
  expect(action).toHaveAttribute('aria-busy', 'true')
  expect(slice).not.toHaveBeenCalled()
  expect(services.exportAssessmentPdfs).not.toHaveBeenCalled()
  expect(services.reviewAssessmentPdfs).not.toHaveBeenCalled()
  if (change === 'access') await act(async () => rerender(view('2026-10-13T10:10:00Z', false)))
  const latest = change === 'person' ? { ...person, name: 'Updated', version: 2 } : person
  await act(async () => gate.resolve({
    items: [{ ...client, version: 2, remarks: 'Changed', name: latest.name, people: [latest] }],
    scope: change === 'access' ? { ...scope, authority: 'b'.repeat(64) } : scope,
  }))
  if (change === 'remarks') {
    expect(await screen.findByRole('dialog', { name: share ? 'Share forms · Jamie' : 'Import forms · Jamie' })).toBeVisible()
    expect(services.readClientAssessments).toHaveBeenCalledOnce()
  } else {
    expect(screen.queryByRole('dialog', { name: /forms ·/ })).toBeNull()
    expect(screen.queryAllByRole('alert')).toHaveLength(change === 'person' ? 1 : 0)
  }
  expect(slice).toHaveBeenCalledTimes(change === 'remarks' && !share ? 1 : 0)
  expect(services.reviewAssessmentPdfs).toHaveBeenCalledTimes(change === 'remarks' && !share ? 1 : 0)
  expect(services.exportAssessmentPdfs).toHaveBeenCalledTimes(change === 'remarks' && share ? 1 : 0)
  expect(services.importAssessmentPdfs).not.toHaveBeenCalled()
})
