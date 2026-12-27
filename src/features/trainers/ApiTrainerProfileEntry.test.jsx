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
import { trainerDeactivationReview } from '../../test/trainerDeactivation.js'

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

it.each(['before', 'during'])('retains a readable Trainer reactivation when the lifecycle grant is withdrawn %s submission', async phase => {
  const trainer = { ...seed.trainers[0], version: 7, status: 'inactive' }
  const snapshot = { sessionGeneration: 0, policy: seed.settings, data: { trainers: [], clients: [], sessions: [] },
    capabilities: { readCaching: true, apiBackedWorkflows: true, trainerReactivationWrites: true } }
  const response = Promise.withResolvers()
  const reviewed = { id: trainer.id, version: trainer.version, accountId: null, accountVersion: null }
  const services = {
    readDirectoryPage: vi.fn().mockResolvedValue({ items: [trainer], scope: { authority: 'a'.repeat(64) } }),
    previewTrainerReactivation: vi.fn().mockResolvedValue({ reviewed }),
    trainerService: { reactivate: vi.fn(() => response.promise) },
  }
  const refresh = vi.fn().mockResolvedValue(snapshot)
  const view = blocked => <PortalData value={{ snapshot: { ...snapshot, user: { id: 'admin', role: 'admin', approvalNeeded: { trainerLifecycle: blocked } } }, services, refresh }}>
    <ActionConfirmationProvider><EditGuardProvider><ApiTrainerProfileEntry subject={trainer.id} ownerMode /></EditGuardProvider></ActionConfirmationProvider>
  </PortalData>
  const { rerender } = render(view(false))
  await screen.findByRole('heading', { name: trainer.name })
  const menu = document.querySelector('.profile-menu')
  fireEvent.click(menu.querySelector('summary'))
  fireEvent.click(within(menu).getByRole('button', { name: 'Reactivate Trainer' }))
  const dialog = await screen.findByRole('dialog')
  const confirm = within(dialog).getByRole('button', { name: 'Confirm' })
  if (phase === 'before') {
    rerender(view(true))
    expect(screen.getByRole('dialog')).toBe(dialog)
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeEnabled()
    expect(document.querySelector('.profile-menu-reactivate')).toBeNull()
    expect(services.trainerService.reactivate).not.toHaveBeenCalled()
  }
  fireEvent.click(confirm)
  await waitFor(() => expect(services.trainerService.reactivate).toHaveBeenCalledExactlyOnceWith({ id: trainer.id, reviewed }))
  if (phase === 'during') rerender(view(true))
  expect(screen.getByRole('dialog')).toBe(dialog)
  expect(confirm).toBeDisabled()
  expect(dialog.querySelectorAll('.saving-spinner')).toHaveLength(1)
  await act(async () => response.reject(Object.assign(new Error('Editing disabled.'), { status: 403, code: 'forbidden', requestMethod: 'POST' })))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(document.querySelector('.profile-menu-reactivate')).toBeNull()
  expect(screen.getAllByRole('alert')).toHaveLength(1)
  expect(refresh).toHaveBeenCalledOnce()
  expect(services.trainerService.reactivate).toHaveBeenCalledOnce()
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
  const menu = document.querySelector('details.profile-menu')
  fireEvent.click(menu.querySelector('summary'))
  expect(menu.open).toBe(true)
  await act(async () => resolve({ items: [trainer], scope: { authority: 'a'.repeat(64), personalWrite: true, rates: true, ownAvailability: false }, directory: { data: { trainers: [trainer] } } }))
  expect(document.querySelector('details.profile-menu')).toBe(menu)
  expect(menu.open).toBe(true)
  fireEvent.click(menu.querySelector('summary'))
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
  expect(document.querySelectorAll('.profile-info-grid .resource-loading-bar')).toHaveLength(matches ? 0 : 9)
  expect(document.querySelector('.profile-identity-card .eyebrow')).toHaveTextContent(/^Profile$/)
  expect([...document.querySelectorAll('.profile-fields > .info-row > span:first-child')].map(el => el.textContent))
    .toEqual(['Name', 'Mobile Number', 'Email', 'Birthday', 'Gender', 'Role', 'Trainer type', 'Qualifications'])
  if (matches) expect(screen.getByRole('heading', { name: trainer.name })).toBeVisible()
})

it('keeps the Admin’s existing General review and input when Trainer editing is withdrawn', async () => {
  const trainer = { ...seed.trainers[0], version: 7 }
  const readDirectoryPage = vi.fn().mockResolvedValue({
    items: [trainer], scope: { authority: 'a'.repeat(64), personalWrite: true, rates: false, ownAvailability: false },
  })
  const update = vi.fn()
  const services = { readDirectoryPage, trainerService: { update } }
  const view = blocked => {
    const snapshot = { sessionGeneration: 0, serverAt: blocked ? 'second' : 'first', policy: seed.settings,
      user: { id: 'admin', role: 'admin', approvalNeeded: { trainerDetails: blocked, trainerCreation: blocked } },
      data: { trainers: [], clients: [], sessions: [] }, capabilities: { readCaching: true, apiBackedWorkflows: true, trainerPersonalWrites: true } }
    return <PortalData value={{ snapshot, services }}><ActionConfirmationProvider><EditGuardProvider>
      <ApiTrainerProfileEntry subject={trainer.id} ownerMode />
    </EditGuardProvider></ActionConfirmationProvider></PortalData>
  }
  const app = render(view(false))
  await screen.findByRole('heading', { name: trainer.name })
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
  fireEvent.change(screen.getByLabelText('Qualification 1'), { target: { value: 'Unsaved' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  const confirm = await screen.findByRole('button', { name: 'Confirm' })
  await act(async () => app.rerender(view(true)))
  expect(confirm).toBeEnabled()
  expect(screen.queryByText(/The trainer changed and your edits/)).toBeNull()
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))
  expect(screen.getByLabelText('Qualification 1')).toHaveValue('Unsaved')
  expect(screen.getByLabelText('Qualification 1')).toBeDisabled()
  expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
  expect(update).not.toHaveBeenCalled()
  await act(async () => app.rerender(view(false)))
  expect(screen.getByLabelText('Qualification 1')).toHaveValue('Unsaved')
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  fireEvent.click(screen.getByRole('button', { name: 'Permissions' }))
  expect(screen.getByRole('heading', { name: 'Permissions' })).toBeVisible()
})

it.each(['lost', 'unrelated', 'submitted'])('tracks a Trainer replacement review through an Admin permission change (%s)', async change => {
  const reviewed = trainerDeactivationReview()
  const trainer = { ...seed.trainers[0], id: reviewed.id, version: reviewed.version, name: reviewed.name }
  const response = Promise.withResolvers()
  const deactivate = vi.fn(() => response.promise)
  const navigate = vi.fn()
  const refresh = vi.fn().mockResolvedValue({})
  const services = {
    trainerService: { deactivate },
    reviewTrainerDeactivation: vi.fn().mockResolvedValue({ reviewed, replacements: {} }),
    previewTrainerDeactivation: vi.fn().mockResolvedValue(reviewed),
    readDirectoryPage: vi.fn().mockResolvedValue({
      items: [trainer], scope: { authority: 'a'.repeat(64), personalWrite: true, rates: false, ownAvailability: false },
    }),
  }
  const view = (serverAt, approvalNeeded = {}) => {
    const snapshot = {
      user: { id: 'admin', role: 'admin', approvalNeeded }, sessionGeneration: 0, serverAt, policy: seed.settings,
      data: { trainers: [], clients: [], sessions: [] },
      capabilities: { readCaching: true, apiBackedWorkflows: true, trainerPersonalWrites: true, trainerDeactivationWrites: true },
    }
    return <PortalData value={{ snapshot, services, refresh }}><ActionConfirmationProvider><EditGuardProvider>
      <ApiTrainerProfileEntry subject={trainer.id} ownerMode navigate={navigate} />
    </EditGuardProvider></ActionConfirmationProvider></PortalData>
  }
  const guard = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }))
  const { rerender } = render(view('first'))
  const open = () => screen.getByRole('button', { name: 'Deactivate Trainer' })
  fireEvent.click(await screen.findByRole('button', { name: 'Deactivate Trainer' }))
  const picker = await screen.findByLabelText('Reassign API Client')
  const replacement = reviewed.sessions[0].choices[0].id
  await act(async () => fireEvent.change(picker, { target: { value: replacement } }))
  expect(guard()).toBe(true)
  const dialog = screen.getByRole('dialog')
  const confirm = within(dialog).getByRole('button', { name: 'Deactivate Trainer' })
  expect(confirm).toBeEnabled()
  if (change === 'submitted') fireEvent.click(confirm)
  await act(async () => rerender(view('changed', change === 'unrelated' ? { content: true } : { trainerLifecycle: true })))
  if (change === 'submitted') {
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeDisabled()
    expect(dialog.querySelectorAll('.saving-spinner')).toHaveLength(1)
    await act(async () => response.resolve({}))
    expect(deactivate).toHaveBeenCalledOnce()
    expect(refresh).toHaveBeenCalledOnce()
    expect(navigate).toHaveBeenCalledOnce()
    expect(guard()).toBe(false)
    return
  }
  if (change === 'unrelated') {
    expect(screen.getByRole('dialog')).toBe(dialog)
    expect(picker).toHaveValue(replacement)
    expect(confirm).toBeEnabled()
    expect(guard()).toBe(true)
  } else {
    expect(screen.getByRole('dialog')).toBe(dialog)
    expect(picker).toHaveValue(replacement)
    expect(picker).toBeDisabled()
    expect(confirm).toBeEnabled()
    expect(guard()).toBe(true)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await act(async () => fireEvent.click(await screen.findByRole('button', { name: 'Leave' })))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(guard()).toBe(false)
    expect(screen.getByRole('button', { name: 'Edit' })).toBeEnabled()
    await act(async () => rerender(view('restored')))
    expect(open()).toBeEnabled()
    fireEvent.click(open())
    expect(await screen.findByLabelText('Reassign API Client')).toHaveValue('')
  }
  expect(deactivate).not.toHaveBeenCalled()
})

it('shows verified permissions immediately and starts the next edit from the saved version', async () => {
  const trainer = { ...seed.trainers[0], version: 7, approvalNeeded: { ...seed.trainers[0].approvalNeeded, addClient: true } }
  const profile = { items: [trainer], scope: { authority: 'a'.repeat(64), personalWrite: true, rates: true, ownAvailability: false } }
  const check = Promise.withResolvers()
  const readDirectoryPage = vi.fn().mockResolvedValueOnce(profile).mockReturnValueOnce(check.promise)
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
    const confirm = await screen.findByRole('button', { name: 'Confirm', description: 'Save Controls' })
    if (version === 8) {
      expect(confirm).toBeDisabled()
      expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' })).toBeEnabled()
      fireEvent.click(confirm)
      // A delayed directory response from v7 cannot replace the confirmed v8 receipt.
      await act(async () => check.resolve(profile))
      expect(updateAutonomy).toHaveBeenCalledOnce()
      expect(confirm).toBeEnabled()
    }
    fireEvent.click(confirm)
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

it.each([
  ['General Information', false], ['Training & Rates', false], ['Permissions', false], ['Availability', false],
  ['General Information', true],
])('pauses the same %s decision until access returns (changed %s)', async (section, changed) => {
  const trainer = { ...seed.trainers[0], version: 7, approvalNeeded: { ...seed.trainers[0].approvalNeeded, availability: false } }
  const self = section === 'Availability'
  const profile = { items: [trainer], scope: { authority: 'a'.repeat(64), personalWrite: true, rates: true, ownAvailability: self } }
  const check = Promise.withResolvers()
  const readDirectoryPage = vi.fn().mockResolvedValueOnce(profile).mockReturnValueOnce(check.promise)
  const save = vi.fn(async ({ expectedVersion }) => ({ id: trainer.id, version: expectedVersion + 1 }))
  const services = { readDirectoryPage, trainerService: { update: save, updateAutonomy: save, saveAvailability: save } }
  const user = self ? { id: 'self', role: 'trainer', trainerId: trainer.id }
    : { id: 'admin', role: 'admin', dangerZone: { trainerGrants: true, trainerRates: true } }
  const snapshot = { user, sessionGeneration: 0, policy: seed.settings, data: { trainers: [], clients: [], sessions: [] },
    capabilities: { readCaching: true, apiBackedWorkflows: true, trainerPersonalWrites: true, trainerRateWrites: true, trainerApprovalWrites: true, trainerAvailabilityWrites: true } }
  const view = serverAt => <PortalData value={{ snapshot: { ...snapshot, serverAt }, services, refresh: async () => snapshot }}>
    <ActionConfirmationProvider><EditGuardProvider><ApiTrainerProfileEntry subject={trainer.id} /></EditGuardProvider></ActionConfirmationProvider>
  </PortalData>
  const { rerender } = render(view('before'))
  await screen.findByRole('heading', { name: trainer.name })
  if (self || section === 'Permissions') fireEvent.click(screen.getByRole('button', { name: section }))
  const panel = within(screen.getByRole('heading', { name: self ? 'Approved Availability' : section }).closest('section'))
  fireEvent.click(panel.getByRole('button', { name: 'Edit' }))
  if (section === 'Permissions') fireEvent.click(panel.getByLabelText('Manage Schedules'))
  if (self) {
    expect(panel.getByRole('button', { name: 'Save' })).toBeDisabled()
    fireEvent.click(panel.getAllByRole('button', { name: /^Remove / })[0])
  }
  if (section === 'General Information') fireEvent.change(panel.getByLabelText('Qualification 1'), { target: { value: 'New qualification' } })
  if (section === 'Training & Rates') fireEvent.change(panel.getByLabelText('Peak rate'), { target: { value: '73.65' } })
  fireEvent.click(panel.getByRole('button', { name: 'Save' }))
  const dialog = screen.getByRole('dialog')
  const confirm = within(dialog).getByRole('button', { name: 'Confirm' })
  rerender(view('return'))
  expect(screen.getByRole('dialog')).toBe(dialog)
  expect(confirm).toBeDisabled()
  expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeEnabled()
  fireEvent.click(confirm)
  const latest = changed ? { ...trainer, version: 9, qualifications: 'Current qualification' } : trainer
  await act(async () => check.resolve({ ...profile, items: [latest] }))
  if (changed) {
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('alert')).toHaveTextContent('The trainer changed and your edits weren’t saved — review the latest details before trying again.')
    expect(panel.getByLabelText('Qualification 1')).toHaveValue('New qualification')
    fireEvent.click(panel.getByRole('button', { name: 'Save' }))
    expect(screen.getByRole('dialog')).toHaveTextContent(/Saved Current qualification.*Your draft New qualification/)
  } else {
    expect(screen.getByRole('dialog')).toBe(dialog)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(confirm).toBeEnabled()
  }
  expect(save).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))
  await waitFor(() => expect(save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: trainer.id, expectedVersion: latest.version })))
  if (section === 'General Information') expect(save.mock.calls[0][0].patch.qualifications).toContain('New qualification')
})

const trainerConflicts = ['General Information', 'Training & Rates', 'Permissions'].flatMap(section => [[section, false], [section, true]])
it.each(trainerConflicts)('reads the current Trainer after a %s rejection (status changed %s)', async (section, deactivated) => {
  const trainer = { ...seed.trainers[0], version: 7 }
  const profile = { items: [trainer], scope: { authority: 'a'.repeat(64), personalWrite: true, rates: true, ownAvailability: false } }
  const changed = { ...trainer, version: 9, status: deactivated ? 'inactive' : trainer.status, name: 'Other device', rates: { ...trainer.rates, peak: 43.99 },
    approvalNeeded: { ...trainer.approvalNeeded, managePackages: !trainer.approvalNeeded.managePackages } }
  const readDirectoryPage = vi.fn().mockResolvedValueOnce(profile).mockResolvedValue({ ...profile, items: [changed],
    scope: deactivated ? { ...profile.scope, authority: 'b'.repeat(64) } : profile.scope })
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
  if (deactivated) {
    expect(await screen.findByRole('heading', { name: changed.name })).toBeVisible()
    expect(screen.getByRole('alert')).toHaveTextContent('The trainer changed and your edits weren’t saved — review the latest details before trying again.')
    expect(readDirectoryPage).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
    return
  }
  save()
  const dialog = screen.getByRole('dialog')
  expect(dialog).toHaveTextContent(section === 'Permissions' ? 'Manage Schedules' : section === 'Training & Rates' ? '43.99' : changed.name)
  if (section === 'Permissions') expect(dialog).toHaveTextContent('Manage Client Packages')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }))
  await waitFor(() => expect(update).toHaveBeenCalledTimes(2))
  expect(update.mock.calls[0][0].expectedVersion).toBe(7)
  expect(update.mock.calls[1][0]).toEqual({ ...update.mock.calls[0][0], expectedVersion: 9 })
})

it.each([false, true])('saves only the five own-profile fields, independently of schedule permissions (conflict %s)', async conflict => {
  const trainer = { ...seed.trainers[0], version: 7, approvalNeeded: { availability: true } }
  const scope = { authority: 'a'.repeat(64), personalWrite: true, personalNameWrite: false, rates: true, ownAvailability: true }
  const readDirectoryPage = vi.fn().mockResolvedValueOnce({ items: [trainer], scope })
  const update = vi.fn().mockImplementation(async input => ({ id: trainer.id, version: input.expectedVersion + 1 }))
  if (conflict) {
    update.mockRejectedValueOnce({ status: 409, code: 'state_conflict', message: 'Trainer changed.' })
    readDirectoryPage.mockResolvedValue({ items: [{ ...trainer, version: 9, name: 'Renamed', publicProfile: 'Hidden', qualifications: 'Updated qualifications' }], scope })
  }
  const refresh = vi.fn().mockResolvedValue({})
  const snapshot = { user: { id: 'self', role: 'trainer', trainerId: trainer.id }, sessionGeneration: 0, policy: seed.settings,
    data: { trainers: [], clients: [], sessions: [] }, capabilities: { readCaching: true, apiBackedWorkflows: true, trainerPersonalWrites: true } }
  render(<PortalData value={{ snapshot, services: { readDirectoryPage, trainerService: { update } }, refresh }}>
    <ActionConfirmationProvider><EditGuardProvider><ApiTrainerProfileEntry subject={trainer.id} /></EditGuardProvider></ActionConfirmationProvider>
  </PortalData>)
  await screen.findByRole('heading', { name: trainer.name })
  expect(screen.queryByText('Public profile')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
  expect(screen.getByLabelText('Trainer name')).toBeDisabled()
  expect(screen.getByLabelText('Trainer email')).toBeDisabled()
  expect(screen.queryByLabelText('Trainer public profile')).not.toBeInTheDocument()
  fireEvent.change(screen.getByLabelText('Trainer phone number'), { target: { value: '93214567' } })
  fireEvent.change(screen.getByLabelText('Trainer gender'), { target: { value: 'Female' } })
  fireEvent.change(screen.getByLabelText('Trainer type'), { target: { value: 'Strength' } })
  fireEvent.change(screen.getByLabelText('Qualification 1'), { target: { value: 'ACE' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(update).not.toHaveBeenCalled()
  fireEvent.click(await screen.findByRole('button', { name: 'Confirm' }))
  const patch = { phone: { countryCode: '+65', number: '93214567' }, birthday: trainer.birthday, gender: 'Female', trainerType: 'Strength', qualifications: 'ACE' }
  await waitFor(() => expect(update).toHaveBeenCalledExactlyOnceWith({ id: trainer.id, expectedVersion: 7, patch }))
  if (conflict) {
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.getByLabelText('Qualification 1')).toHaveValue('ACE')
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('Updated qualifications')
    expect(dialog).not.toHaveTextContent(/Public profile|Renamed/)
    expect(update).toHaveBeenCalledOnce()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }))
    await waitFor(() => expect(update).toHaveBeenLastCalledWith({ id: trainer.id, expectedVersion: 9, patch }))
  }
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1))
})
