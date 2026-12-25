import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { render } from '../../test/renderWithNotifications.jsx'
import { PortalData } from '../../hooks/usePortalData.js'
import { ActionConfirmationProvider } from '../../components/ActionConfirmationProvider.jsx'
import { EditGuardProvider } from '../../components/EditGuardProvider.jsx'
import ApiTrainerProfileEntry from './ApiTrainerProfileEntry.jsx'
import { seed } from '../../data/seed.js'
import { createConfiguredPortalServices } from '../../services/defaultPortalServices.js'
import { staff, sessionInfo, jsonResponse } from '../../test/api.js'
import { directoryData } from '../../test/directory.js'

afterEach(cleanup)

it('requires a new decision if a Trainer changed before the account review ran', async () => {
  const id = directoryData().trainers[0].id
  const identity = { ...sessionInfo(), readCaching: true }
  const writes = []
  let version = 1
  const fetchImpl = vi.fn(async (url, options) => {
    const path = new URL(url, 'https://api.example').pathname
    if (path === '/me') return jsonResponse(identity)
    if (path === '/api/staff/admins') return jsonResponse([])
    if (path === '/api/portal/directory') {
      const value = { ...directoryData(), clients: [], packages: [] }
      Object.assign(value.trainers[0], { version, status: 'inactive', name: version === 1 ? 'Original Trainer' : 'Updated Trainer' })
      return jsonResponse({ identity, resource: 'trainers', subject: id, page: 1, pageCount: 1, total: 1, query: '', status: 'all', kind: '', gender: '',
        trainer: null, trainerChoices: [], typeChoices: [], revision: String(version).repeat(64), unchanged: false, value,
        scope: { authority: 'a'.repeat(64), coachingNotes: false, personalWrite: true, personalNameWrite: true, ownAvailability: false, rates: true } })
    }
    if (path === `/api/trainers/${id}/reactivation`) {
      if (options.method === 'GET') {
        version = 2
        return jsonResponse({ id, version, accountId: null, accountVersion: null })
      }
      writes.push(JSON.parse(options.body))
      return jsonResponse({ id, version: 3, status: 'active' })
    }
    throw new Error(`Unexpected request ${path}`)
  })
  const services = createConfiguredPortalServices({ mode: 'api', baseUrl: 'https://api.example', fetchImpl }).forSession(0)
  await services.staffService.getAll()
  const snapshot = { user: staff, sessionGeneration: 0, serverAt: 'one', policy: seed.settings, data: { trainers: [], clients: [], sessions: [] },
    capabilities: { apiBackedWorkflows: true, readCaching: true, trainerReactivationWrites: true } }
  render(<PortalData value={{ snapshot, services, refresh: vi.fn().mockResolvedValue(snapshot) }}><ActionConfirmationProvider><EditGuardProvider>
    <ApiTrainerProfileEntry subject={id} ownerMode />
  </EditGuardProvider></ActionConfirmationProvider></PortalData>)
  await screen.findByRole('heading', { name: 'Original Trainer' })
  const reactivate = async name => {
    const menu = document.querySelector('.profile-menu')
    if (!menu.open) fireEvent.click(menu.querySelector('summary'))
    fireEvent.click(within(menu).getByRole('button', { name: 'Reactivate Trainer' }))
    const dialog = await screen.findByRole('dialog', { name: `Reactivate ${name}?` })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  }
  await reactivate('Original Trainer')
  expect(writes).toHaveLength(0)
  expect(await screen.findByRole('heading', { name: 'Updated Trainer' })).toBeVisible()
  await reactivate('Updated Trainer')
  expect(writes).toEqual([{ expectedVersion: 2, expectedAccountId: null, expectedAccountVersion: null }])
})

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

it.each([
  ['trainerDetails', 'General Information', 'Qualification 1'],
  ['trainerRates', 'Training & Rates', 'Peak rate'],
  ['trainerApprovals', 'Permissions', 'Manage Schedules'],
])('restores the reviewed %s after Cancel and scopes the next Save to the existing attempt', async (resource, title, field) => {
  const trainer = { ...seed.trainers[0], version: 7 }
  const snapshot = { user: { id: 'owner', role: 'owner' }, sessionGeneration: 0, policy: seed.settings,
    data: { trainers: [], clients: [], sessions: [] }, capabilities: { readCaching: true, apiBackedWorkflows: true, trainerPersonalWrites: true, trainerRateWrites: true, trainerApprovalWrites: true } }
  const profile = { items: [trainer], scope: { authority: 'a'.repeat(64), personalWrite: true, rates: true, ownAvailability: false } }
  const readDirectoryPage = vi.fn().mockResolvedValue(profile)
  const save = vi.fn().mockRejectedValueOnce(Object.assign(new Error('Lost reply'), { commandPending: true })).mockResolvedValue({ id: trainer.id, version: 8 })
  const peekRecovery = vi.fn(() => {
    const original = save.mock.calls[0]?.[0]
    if (!original) return null
    if (resource === 'trainerRates') return { ...original, rates: { peak: 6654, offPeak: trainer.rates.offPeak * 100 } }
    return original
  })
  const services = { readDirectoryPage, peekRecovery, trainerService: { update: save, updateAutonomy: save } }
  render(<PortalData value={{ snapshot, services, refresh: vi.fn().mockResolvedValue({}) }}><ActionConfirmationProvider><EditGuardProvider>
    <ApiTrainerProfileEntry subject={trainer.id} ownerMode navigate={vi.fn()} openClient={vi.fn()} />
  </EditGuardProvider></ActionConfirmationProvider></PortalData>)
  await screen.findByRole('heading', { name: trainer.name })
  if (resource === 'trainerApprovals') fireEvent.click(screen.getByRole('button', { name: 'Permissions' }))
  const section = within(screen.getByRole('heading', { name: title }).closest('section'))
  const press = name => fireEvent.click(section.getByRole('button', { name, exact: true }))
  const input = () => section.getByLabelText(field)
  const submit = async () => {
    press('Save')
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm', exact: true }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  }
  press('Edit')
  if (resource === 'trainerApprovals') fireEvent.click(input())
  else fireEvent.change(input(), { target: { value: resource === 'trainerDetails' ? 'Retained qualification' : '66.54' } })
  const value = () => resource === 'trainerApprovals' ? input().checked : input().value
  const original = value()
  await submit()
  expect(input()).toBeDisabled()
  press('Cancel')
  trainer.version = 9
  press('Edit')
  expect(peekRecovery).toHaveBeenLastCalledWith({ resource, id: trainer.id })
  expect(input()).toBeDisabled()
  expect(value()).toBe(original)
  expect(save).toHaveBeenCalledTimes(1)
  await submit()
  expect(save).toHaveBeenCalledTimes(2)
  expect(save.mock.calls[1][0]).toEqual({ ...save.mock.calls[0][0], expectedVersion: 7, retryOnly: true })
})

it.each(['General Information', 'Training & Rates', 'Permissions'])('reads a fresh Trainer version and requires review for %s conflicts', async section => {
  const trainer = { ...seed.trainers[0], version: 7 }
  const profile = { items: [trainer], scope: { authority: 'a'.repeat(64), personalWrite: true, rates: true, ownAvailability: false } }
  const changed = { ...trainer, version: 9, name: 'Other device', rates: { ...trainer.rates, peak: 43.99 },
    approvalNeeded: { ...trainer.approvalNeeded, managePackages: !trainer.approvalNeeded.managePackages } }
  const readDirectoryPage = vi.fn().mockResolvedValueOnce(profile).mockResolvedValue({ ...profile, items: [changed] })
  const update = vi.fn().mockRejectedValueOnce({ status: 409, code: 'state_conflict', message: 'Trainer changed.' })
    .mockImplementation(async input => ({ ...input, version: 10 }))
  const snapshot = { user: { id: 'owner', role: 'owner' }, sessionGeneration: 0, policy: seed.settings,
    data: { trainers: [], clients: [], sessions: [] }, capabilities: { readCaching: true, apiBackedWorkflows: true, trainerPersonalWrites: true, trainerRateWrites: true, trainerApprovalWrites: true } }
  const services = { readDirectoryPage, trainerService: { update, updateAutonomy: update } }
  render(<PortalData value={{ snapshot, services, refresh: vi.fn().mockResolvedValue(snapshot) }}><ActionConfirmationProvider><EditGuardProvider>
    <ApiTrainerProfileEntry subject={trainer.id} ownerMode />
  </EditGuardProvider></ActionConfirmationProvider></PortalData>)
  await screen.findByRole('heading', { name: trainer.name })
  if (section === 'Permissions') fireEvent.click(screen.getByRole('button', { name: section }))
  const panel = within(screen.getByRole('heading', { name: section }).closest('section'))
  fireEvent.click(panel.getByRole('button', { name: 'Edit' }))
  if (section === 'Permissions') fireEvent.click(panel.getByLabelText('Manage Schedules'))
  else if (section === 'Training & Rates') fireEvent.change(panel.getByLabelText('Peak rate'), { target: { value: '73.65' } })
  else fireEvent.change(panel.getByLabelText('Trainer name'), { target: { value: 'New trainer name' } })
  const save = () => fireEvent.click(panel.getByRole('button', { name: 'Save' }))
  save()
  fireEvent.click(await screen.findByRole('button', { name: 'Confirm' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(readDirectoryPage).toHaveBeenLastCalledWith({ resource: 'trainers', subject: trainer.id, revalidate: true })
  expect(update).toHaveBeenCalledOnce()
  save()
  const dialog = screen.getByRole('dialog')
  expect(dialog).toHaveTextContent(section === 'Permissions' ? 'Manage Schedules' : section === 'Training & Rates' ? '43.99' : changed.name)
  if (section === 'Permissions') expect(dialog).toHaveTextContent('Manage Client Packages')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }))
  await waitFor(() => expect(update).toHaveBeenCalledTimes(2))
  expect(update.mock.calls[0][0].expectedVersion).toBe(7)
  expect(update.mock.calls[1][0]).toEqual({ ...update.mock.calls[0][0], expectedVersion: 9 })
})
