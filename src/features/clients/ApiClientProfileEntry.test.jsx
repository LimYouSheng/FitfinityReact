import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { render } from '../../test/renderWithNotifications.jsx'
import { PortalData } from '../../hooks/usePortalData.js'
import { ActionConfirmationProvider } from '../../components/ActionConfirmationProvider.jsx'
import { EditGuardProvider } from '../../components/EditGuardProvider.jsx'
import ApiClientProfileEntry from './ApiClientProfileEntry.jsx'
import { seed } from '../../data/seed.js'

afterEach(cleanup)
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
