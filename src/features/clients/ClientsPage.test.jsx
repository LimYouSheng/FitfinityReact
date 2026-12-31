import TrainerAssignedClients from '../trainers/TrainerAssignedClients.jsx'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import ClientsPage from './ClientsPage.jsx'
import { createApiClient } from '../../services/apiClient.js'
import { createPortalReadState } from '../../services/portalReadState.js'
import { portalDirectory } from '../../services/apiPortalDirectory.js'
import { directoryData, directoryId } from '../../test/directory.js'
import { jsonResponse, sessionInfo, staff } from '../../test/api.js'

afterEach(cleanup)

it('loads and caches exact pages while keeping controls and value rows mounted', async () => {
  const fixture = directoryData()
  const clients = Array.from({ length: 11 }, (_, index) => ({ ...structuredClone(fixture.clients[0]), id: directoryId(100 + index), name: `Paged Client ${index + 1}`, purchases: [] }))
  const fetch = vi.fn(async raw => {
    const query = Object.fromEntries(new URL(raw).searchParams)
    const page = Number(query.page)
    return jsonResponse({ identity: sessionInfo(), resource: 'clients', subject: null, page, pageCount: 2, total: 11, query: query.query, status: query.status, kind: query.kind, gender: query.gender, trainer: null, trainerChoices: [], typeChoices: [], value: { ...fixture, clients: clients.slice((page - 1) * 10, page * 10), packages: [] } })
  })
  const http = createApiClient({ baseUrl: 'https://api.example', fetchImpl: fetch })
  http.acceptSession(sessionInfo())
  const read = portalDirectory(http, createPortalReadState(http.generation), () => 0)
  const readPage = query => read(query, 0)
  const open = vi.fn()
  render(<ClientsPage user={staff} clients={[]} trainers={[]} onOpen={open} readPage={readPage} />)
  // Empty slots shimmer on a first visit or an uncached page. A quiet
  // recheck of an already visible page keeps its authorized values instead.
  const shimmers = () => document.querySelectorAll('.client-compact-grid .resource-loading-bar')
  expect(shimmers()).toHaveLength(2)
  expect(screen.getByRole('heading', { name: 'Clients' })).toBeVisible()
  expect(screen.getByLabelText('Search client')).not.toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'List filters' }))
  expect(screen.getByLabelText('Search client')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Next', exact: true })).toBeDisabled()
  await screen.findByText('Paged Client 1')
  expect(shimmers()).toHaveLength(0)
  expect(screen.getByText('Page 1 of 2')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Next', exact: true }))
  expect(shimmers()).toHaveLength(2)
  await screen.findByText('Paged Client 11')
  expect(shimmers()).toHaveLength(0)
  expect(screen.queryByText('Paged Client 1')).toBeNull()
  fireEvent.click(screen.getByText('Paged Client 11'))
  expect(open).toHaveBeenCalledExactlyOnceWith(directoryId(110))
  fireEvent.click(screen.getByRole('button', { name: 'Previous', exact: true }))
  await screen.findByText('Paged Client 1')
  expect(fetch).toHaveBeenCalledTimes(2)
  fireEvent.click(screen.getByRole('button', { name: 'View Paged Client 1' }))
  expect(open).toHaveBeenCalledWith(directoryId(100))
})

it('never replaces a newer filter result with a late earlier query', async () => {
  let release
  const readPage = vi.fn().mockImplementationOnce(() => new Promise(resolve => { release = resolve })).mockResolvedValue({ items: [], currentPage: 1, pageCount: 1, total: 0, trainerChoices: [] })
  render(<ClientsPage user={staff} clients={[]} trainers={[]} onOpen={vi.fn()} readPage={readPage} />)
  fireEvent.change(screen.getByLabelText('Search client'), { target: { value: 'Newest' } })
  await waitFor(() => expect(readPage).toHaveBeenCalledTimes(2))
  await screen.findByText('No matching clients.')
  await act(async () => release({ items: [{ id: 'old', name: 'Retired result' }], currentPage: 1, pageCount: 1, total: 1 }))
  expect(screen.queryByText('Retired result')).toBeNull()
  expect(screen.getByText('No matching clients.')).toBeVisible()
})


it('uses verified creation permission without requiring the own Trainer in a paged roster', () => {
  const add = vi.fn()
  const props = { user: { id: 'staff', role: 'trainer', trainerId: 'trainer' }, clients: [], trainers: [], onAdd: add }
  const view = render(<ClientsPage {...props} creationAllowed />)
  fireEvent.click(screen.getByRole('button', { name: 'Add Client' }))
  expect(add).toHaveBeenCalledTimes(1)
  view.rerender(<ClientsPage {...props} creationAllowed={false} />)
  expect(screen.queryByRole('button', { name: 'Add Client' })).toBeNull()
})

it.each(['active', 'inactive', 'pending'])('suggests only clients matching the %s filter and opens a matching result', status => {
  const clients = [
    { id: 'a', status: 'active', name: 'Annabella', type: 'Individual' },
    { id: 'b', status: 'inactive', name: 'Annamarie', type: 'Individual' },
    { id: 'c', status: 'active', intakePending: true, name: 'Annabel', type: 'Individual' },
  ]
  const onOpen = vi.fn()
  render(<ClientsPage user={staff} clients={clients} trainers={[]} onOpen={onOpen} />)
  fireEvent.click(screen.getByRole('button', { name: 'List filters' }))
  fireEvent.change(screen.getByLabelText('Filter clients by status'), { target: { value: status } })
  fireEvent.change(screen.getByLabelText('Search client'), { target: { value: 'Anna' } })
  const client = clients.find(row => (row.intakePending ? 'pending' : row.status) === status)
  const list = screen.getByRole('listbox', { name: 'Client search suggestions' })
  expect(list.querySelectorAll('[role=option]')).toHaveLength(1)
  fireEvent.click(screen.getByRole('option', { name: new RegExp(client.name) }))
  expect(screen.getByLabelText('Search client')).toHaveValue(client.name)
  fireEvent.click(screen.getByLabelText('View ' + client.name))
  expect(onOpen).toHaveBeenCalledExactlyOnceWith(client.id)
})

it('finds an assigned couple by the second email without including other assignments', () => {
  const first = { id: 'c1', status: 'active', type: 'Couple', name: 'Ana & Dan', trainerId: 'trainer',
    email: 'ana@example.test', people: [{ email: 'ana@example.test' }, { email: 'dan@example.test' }] }
  const onOpenClient = vi.fn()
  render(<TrainerAssignedClients trainer={{ id: 'trainer' }} clients={[first, { ...first, name: 'Other', id: 'c2', trainerId: 'other' }]}
    sessions={[]} weeklyFrequencies={[1, 2]} onOpenClient={onOpenClient} />)
  fireEvent.click(screen.getByRole('button', { name: 'List filters' }))
  fireEvent.change(screen.getByLabelText('Search assigned clients'), { target: { value: ' DAN@EXAMPLE.TEST ' } })
  expect(screen.queryByLabelText('View Other')).toBeNull()
  fireEvent.click(screen.getByLabelText('View Ana & Dan'))
  expect(onOpenClient).toHaveBeenCalledExactlyOnceWith('c1')
})

it('matches spaced names in the client list and suggestions without rewriting a selection', () => {
  const clients = ['Zoe Lee', 'Zoe  Lee'].map((name, index) => ({ id: String(index), status: 'active', name, type: 'Individual' }))
  render(<ClientsPage user={staff} clients={clients} trainers={[]} onOpen={vi.fn()} />)
  fireEvent.click(screen.getByRole('button', { name: 'List filters' }))
  const search = screen.getByLabelText('Search client')
  for (const value of ['zoe lee', ' Zoe   Lee ', 'Zoe\t Lee']) {
    fireEvent.change(search, { target: { value } })
    const list = screen.getByRole('listbox', { name: 'Client search suggestions' })
    expect([...list.querySelectorAll('strong')].map(row => row.textContent)).toEqual(['Zoe  Lee', 'Zoe Lee'])
    expect(screen.getAllByLabelText(/View Zoe/)).toHaveLength(2)
  }
  fireEvent.click(screen.getByRole('listbox', { name: 'Client search suggestions' }).querySelectorAll('button')[0])
  expect(search).toHaveValue('Zoe  Lee')
  expect(screen.getAllByLabelText(/View Zoe/)).toHaveLength(2)
})
