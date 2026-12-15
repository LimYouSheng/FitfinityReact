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
  expect(screen.getByRole('heading', { name: 'Clients' })).toBeVisible()
  expect(screen.getByLabelText('Search client')).not.toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'List filters' }))
  expect(screen.getByLabelText('Search client')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Next', exact: true })).toBeDisabled()
  await screen.findByText('Paged Client 1')
  expect(screen.getByText('Page 1 of 2')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Next', exact: true }))
  await screen.findByText('Paged Client 11')
  expect(screen.queryByText('Paged Client 1')).toBeNull()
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
