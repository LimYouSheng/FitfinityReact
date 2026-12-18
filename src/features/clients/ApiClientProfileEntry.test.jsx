import { useMessageAlerts } from '../../hooks/useMessageAlerts.js'
import { createPortalServices } from '../../services/portalService.js'
import { createApiPortalAdapter } from '../../services/apiPortalAdapter.js'
import { directoryData, portalContextData } from '../../test/directory.js'
import { authPolicy, jsonResponse, sessionInfo } from '../../test/api.js'
import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { render } from '../../test/renderWithNotifications.jsx'
import { PortalData } from '../../hooks/usePortalData.js'
import { ActionConfirmationProvider } from '../../components/ActionConfirmationProvider.jsx'
import { EditGuardProvider } from '../../components/EditGuardProvider.jsx'
import ApiClientProfileEntry from './ApiClientProfileEntry.jsx'
import { seed } from '../../data/seed.js'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })
it.each([true, false])('renders actual Client fields before the selected record and respects progress authority %s', async coachingNotes => {
  const client = { ...seed.clients[0], version: 7 }
  let resolve
  const readDirectoryPage = vi.fn(() => new Promise(done => { resolve = done }))
  const readClientProgress = vi.fn().mockResolvedValue({ exercises: [], completedByPackage: { [client.package.id]: 3 } })
  const snapshot = { user: { id: 'owner', role: 'owner' }, sessionGeneration: 0, policy: seed.settings,
    data: { trainers: [], clients: [], sessions: [] }, capabilities: { readCaching: true, apiBackedWorkflows: true, clientPersonalWrites: true, sessionOutcomeWrites: true } }
  render(<PortalData value={{ snapshot, services: { readDirectoryPage, readClientProgress, clientService: {} }, refresh: vi.fn() }}><ActionConfirmationProvider><EditGuardProvider><ApiClientProfileEntry subject={client.id} parts={['clients', client.id]} navigate={vi.fn()} openSession={vi.fn()} /></EditGuardProvider></ActionConfirmationProvider></PortalData>)
  expect(screen.getByRole('heading', { name: 'General Information' })).toBeVisible()
  expect(document.querySelectorAll('.profile-info-grid .info-row')).toHaveLength(9)
  expect([...document.querySelectorAll('.profile-fields > .info-row > span:first-child')].map(el => el.textContent))
    .toEqual(['Name', 'Mobile Number', 'Email', 'Birthday', 'Gender', 'Gym membership', 'Start date', 'Emergency contact', 'Trainers'])
  expect(document.querySelectorAll('.profile-info-grid .resource-loading-bar')).toHaveLength(9)
  expect(document.querySelectorAll('.profile-card-statuses .green,.profile-card-statuses .amber')).toHaveLength(0)
  for (const button of screen.getAllByRole('button', { name: 'Edit', exact: true })) expect(button).toBeDisabled()
  await act(async () => resolve({ items: [client], scope: { authority: 'a'.repeat(64), personalWrite: true, coachingNotes }, directory: { data: { trainers: seed.trainers } } }))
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
