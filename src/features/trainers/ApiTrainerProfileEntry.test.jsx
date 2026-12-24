import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { render } from '../../test/renderWithNotifications.jsx'
import { PortalData } from '../../hooks/usePortalData.js'
import { ActionConfirmationProvider } from '../../components/ActionConfirmationProvider.jsx'
import { EditGuardProvider } from '../../components/EditGuardProvider.jsx'
import ApiTrainerProfileEntry from './ApiTrainerProfileEntry.jsx'
import { seed } from '../../data/seed.js'

afterEach(cleanup)

it('serves the real trainer field structure before a cold direct profile resolves', async () => {
  const trainer = { ...seed.trainers[0], version: 7 }
  let resolve
  const readDirectoryPage = vi.fn(() => new Promise(done => { resolve = done }))
  const snapshot = { user: { id: 'owner', role: 'owner' }, sessionGeneration: 0, policy: seed.settings,
    data: { trainers: [], clients: [], sessions: [] }, capabilities: { readCaching: true, apiBackedWorkflows: true, trainerPersonalWrites: true, trainerRateWrites: true, trainerApprovalWrites: true } }
  render(<PortalData value={{ snapshot, services: { readDirectoryPage, trainerService: {} }, refresh: vi.fn() }}><ActionConfirmationProvider><EditGuardProvider><ApiTrainerProfileEntry subject={trainer.id} ownerMode navigate={vi.fn()} openClient={vi.fn()} /></EditGuardProvider></ActionConfirmationProvider></PortalData>)
  expect(document.querySelector('.profile-identity-card .eyebrow')).toHaveTextContent(/^Trainer$/)
  expect(screen.getByRole('heading', { name: 'General Information' })).toBeVisible()
  expect(document.querySelectorAll('.profile-info-grid .info-row')).toHaveLength(11)
  expect(screen.getByText('Role').parentElement).toHaveTextContent(/^RoleTrainer$/)
  expect(document.querySelectorAll('.profile-info-grid .resource-loading-bar')).toHaveLength(10)
  expect(document.querySelectorAll('.profile-card-statuses .green,.profile-card-statuses .amber')).toHaveLength(0)
  for (const button of screen.getAllByRole('button', { name: 'Edit', exact: true })) expect(button).toBeDisabled()
  await act(async () => resolve({ items: [trainer], scope: { authority: 'a'.repeat(64), personalWrite: true, rates: true, ownAvailability: false }, directory: { data: { trainers: [trainer] } } }))
  expect(screen.getByRole('heading', { name: trainer.name })).toBeVisible()
  expect(document.querySelectorAll('.profile-info-grid .info-row')).toHaveLength(11)
  expect(screen.getByText('Role').parentElement).toHaveTextContent(/^RoleTrainer$/)
  expect(document.querySelectorAll('.profile-info-grid .resource-loading-bar')).toHaveLength(0)
  expect(readDirectoryPage).toHaveBeenCalledExactlyOnceWith({ resource: 'trainers', subject: trainer.id })
})

it.each([true, false])('seeds the first self-profile render only with current grant evidence: %s', matches => {
  const trainer = { ...seed.trainers[0], version: 7 }
  const authority = 'a'.repeat(64)
  const readDirectoryPage = vi.fn(() => new Promise(() => {}))
  const snapshot = { user: { id: 'self', role: 'trainer', trainerId: trainer.id, selfProfileAuthority: matches ? authority : 'b'.repeat(64) }, sessionGeneration: 0, policy: seed.settings,
    data: { trainers: [], clients: [], sessions: [] }, capabilities: { readCaching: true, apiBackedWorkflows: true },
    accountReads: { trainerProfile: { items: [trainer], validatedAt: Date.now(), scope: { authority, personalWrite: true, rates: true, ownAvailability: true } } } }
  render(<PortalData value={{ snapshot, services: { readDirectoryPage, trainerService: {} }, refresh: vi.fn() }}><ActionConfirmationProvider><EditGuardProvider><ApiTrainerProfileEntry subject={trainer.id} navigate={vi.fn()} openClient={vi.fn()} /></EditGuardProvider></ActionConfirmationProvider></PortalData>)
  expect(document.querySelectorAll('.profile-info-grid .resource-loading-bar')).toHaveLength(matches ? 0 : 10)
  expect(document.querySelector('.profile-identity-card .eyebrow')).toHaveTextContent(/^Profile$/)
  expect([...document.querySelectorAll('.profile-fields > .info-row > span:first-child')].map(el => el.textContent))
    .toEqual(['Name', 'Mobile Number', 'Email', 'Birthday', 'Gender', 'Role', 'Trainer type', 'Qualifications', 'Public profile'])
  if (matches) expect(screen.getByRole('heading', { name: trainer.name })).toBeVisible()
})

it('shows verified permissions immediately and starts the next edit from the saved version', async () => {
  const trainer = { ...seed.trainers[0], version: 7, approvalNeeded: { ...seed.trainers[0].approvalNeeded, addClient: true } }
  const profile = { items: [trainer], scope: { authority: 'a'.repeat(64), personalWrite: true, rates: true, ownAvailability: false } }
  const readDirectoryPage = vi.fn().mockResolvedValueOnce(profile).mockImplementation(() => new Promise(() => {}))
  const updateAutonomy = vi.fn(async ({ id, expectedVersion, approvalNeeded }) => ({ id, version: expectedVersion + 1, approvalNeeded }))
  const snapshot = { user: { id: 'owner', role: 'owner' }, sessionGeneration: 0, policy: seed.settings, serverAt: 'first',
    data: { trainers: [], clients: [], sessions: [] }, capabilities: { readCaching: true, apiBackedWorkflows: true, trainerApprovalWrites: true } }
  const refresh = vi.fn(async () => ({}))
  const view = serverAt => <PortalData value={{ snapshot: { ...snapshot, serverAt }, services: { readDirectoryPage, trainerService: { updateAutonomy } }, refresh }}><ActionConfirmationProvider><EditGuardProvider><ApiTrainerProfileEntry subject={trainer.id} ownerMode navigate={vi.fn()} openClient={vi.fn()} /></EditGuardProvider></ActionConfirmationProvider></PortalData>
  const { rerender } = render(view('first'))
  await screen.findByRole('heading', { name: trainer.name })
  fireEvent.click(screen.getByRole('button', { name: 'Permissions' }))
  const section = within(screen.getByRole('heading', { name: 'Permissions' }).closest('section'))
  const grant = () => section.getByLabelText('Add and Edit Clients')
  expect(grant()).toBeChecked()
  for (const version of [7, 8]) {
    fireEvent.click(section.getByRole('button', { name: 'Edit' }))
    fireEvent.click(grant())
    fireEvent.click(section.getByRole('button', { name: 'Save' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm', description: 'Save Controls' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(updateAutonomy).toHaveBeenLastCalledWith(expect.objectContaining({ id: trainer.id, expectedVersion: version }))
    expect(grant().checked).toBe(version === 8)
    expect(screen.getByLabelText('Trainer status').textContent).toMatch(/^(Active|Pending|Inactive)$/)
    if (version === 7) rerender(view('second'))
  }
})
