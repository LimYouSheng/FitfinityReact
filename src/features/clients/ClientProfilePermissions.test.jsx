import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { render } from '../../test/renderWithNotifications.jsx'
import { PortalData } from '../../hooks/usePortalData.js'
import { ActionConfirmationProvider } from '../../components/ActionConfirmationProvider.jsx'
import { EditGuardProvider, useEditGuard } from '../../components/EditGuardProvider.jsx'
import { assignmentReview } from '../../test/clientAssignment.js'
import { reactivationReview } from '../../test/clientLifecycleApi.js'
import { weeklyInput } from '../../test/clientWeeklySchedule.js'
import { directoryId } from '../../test/directory.js'
import { seed } from '../../data/seed.js'
import ApiClientProfileEntry from './ApiClientProfileEntry.jsx'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })
function EditStatus() {
  return <output data-testid="active-edit">{useEditGuard().activeEdit ?? ''}</output>
}
const guard = () => screen.getByTestId('active-edit').textContent
const admin = { id: directoryId(1), role: 'admin' }

async function profile({ inactivePurchase = false, inactive = false } = {}) {
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
  const person = { id: directoryId(107), version: 1, name: 'Client Seven', birthday: '1990-01-01', gender: 'Other',
    phone: { countryCode: '+65', number: '91234567' }, email: '', emergencyContact: { name: '', relationship: '', countryCode: '+65', number: '' } }
  const original = seed.clients[0]
  const client = { ...original, ...person, id: directoryId(7), people: [person], status: inactive ? 'inactive' : 'active',
    notesAvailable: true, healthNotes: 'Stored notes', remarks: 'Stored remarks', fixedWeeklySchedule: weeklyInput().slots,
    package: { ...original.package, id: directoryId(9), startDate: '2026-01-01', endDate: '2027-01-01', used: 1, total: 12,
      status: inactivePurchase ? 'inactive' : 'active' }, additionalPackages: [], packageHistory: [] }
  const snapshot = { user: admin, sessionGeneration: 0, serverAt: '2026-12-25T09:00:00Z', policy: seed.settings,
    data: { ...seed, clients: [], sessions: [] }, capabilities: {
      readCaching: true, apiBackedWorkflows: true, clientPersonalWrites: true, clientNoteWrites: true,
      clientWeeklyScheduleWrites: true, clientAssignmentWrites: true, clientRenewalWrites: true,
      clientReactivationWrites: true, packageReactivationWrites: true,
    } }
  const review = { reviewed: reactivationReview({ rows: [] }), dates: {}, uncertain: false }
  const services = {
    clientService: { update: vi.fn(), saveFixedWeeklySchedule: vi.fn(), reassignTrainer: vi.fn() },
    peekRecovery: vi.fn(),
    readClientNotes: vi.fn().mockResolvedValue(client),
    readDirectoryPage: vi.fn().mockResolvedValue({ items: [client], scope: { authority: 'a'.repeat(64), personalWrite: true, coachingNotes: true }, directory: { data: { trainers: seed.trainers } } }),
    previewClientAssignment: vi.fn().mockResolvedValue({ reviewed: assignmentReview(), uncertain: false }),
    previewClientReactivation: vi.fn().mockResolvedValue(review),
    previewPackageReactivation: vi.fn().mockResolvedValue(review),
    reviewClientRenewal: vi.fn(() => new Promise(() => {})),
    reviewClientWeeklySchedule: vi.fn().mockResolvedValue({ slots: client.fixedWeeklySchedule, reviewed: { ...weeklyInput().reviewed, version: client.version, purchaseId: client.package.id, purchaseVersion: client.package.version } }),
    previewClientWeeklySchedule: vi.fn().mockResolvedValue({ updatedSessions: 1 }),
  }
  const refresh = vi.fn().mockResolvedValue(snapshot)
  const drafts = new Map()
  const draftRecovery = { get: key => drafts.get(key), set: (key, value) => drafts.set(key, value), remove: key => drafts.delete(key) }
  const view = (approvalNeeded, serverAt = snapshot.serverAt) => <PortalData value={{ snapshot: { ...snapshot, serverAt, user: { ...admin, approvalNeeded } }, services, refresh, today: '2026-12-25', draftRecovery }}>
    <ActionConfirmationProvider><EditGuardProvider>
      <EditStatus />
      <ApiClientProfileEntry subject={client.id} parts={['clients', client.id]} navigate={vi.fn()} openSession={vi.fn()} />
    </EditGuardProvider></ActionConfirmationProvider>
  </PortalData>
  const { rerender } = render(view({}))
  await screen.findByText('Stored remarks')
  return { client, services, drafts, refresh, permissions: (rules, serverAt) => rerender(view(rules, serverAt)) }
}

const begin = name => {
  const panel = within(screen.getByRole('heading', { name }).closest('.panel'))
  fireEvent.click(panel.getByRole('button', { name: 'Edit' }))
  return panel
}

it.each([
  ['Health / Limitation Notes', 'Health / Limitation Notes', 'clientDetails'],
  ['Remarks', 'Remarks', 'clientDetails'],
  ['General Information', 'Client name', 'clientDetails'],
  ['Fixed Weekly Schedule', 'Monday from', 'sessionScheduling'],
])('preserves the %s draft and already-open review after an Admin editing grant change', async (title, label, grant) => {
  const { services, drafts, permissions } = await profile()
  const panel = begin(title)
  const input = screen.getByLabelText(label)
  fireEvent.change(input, { target: { value: label === 'Monday from' ? '11:00' : 'Proposed value' } })
  fireEvent.click(panel.getByRole('button', { name: 'Save' }))
  const dialog = await screen.findByRole('dialog')
  permissions({ clientLifecycle: true })
  expect(screen.getByRole('dialog')).toBe(dialog)
  expect(input).toBeInTheDocument()
  permissions({ [grant]: true })
  expect(screen.getByRole('dialog')).toBe(dialog)
  expect(within(dialog).getByRole('button', { name: 'Confirm' })).toBeEnabled()
  await act(async () => fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' })))
  expect(input).toBeDisabled()
  expect(guard()).not.toBe('')
  expect(panel.queryByRole('button', { name: 'Save' })).toBeNull()
  expect(drafts.size).toBe(0)
  permissions({})
  expect(input).toHaveValue(label === 'Monday from' ? '11:00' : 'Proposed value')
  expect(panel.getByRole('button', { name: 'Save' })).toBeEnabled()
  fireEvent.click(panel.getByRole('button', { name: 'Cancel' }))
  expect(guard()).toBe('')
  expect(panel.getByRole('button', { name: 'Edit' })).toBeEnabled()
  expect(services.clientService.update).not.toHaveBeenCalled()
  expect(services.clientService.saveFixedWeeklySchedule).not.toHaveBeenCalled()
})

it('reopens the matching original field and version when both notes have uncertain saves', async () => {
  const { services } = await profile()
  const id = directoryId(7)
  const values = { healthNotes: 'Unconfirmed health notes', remarks: 'Unconfirmed remarks' }
  services.peekRecovery.mockImplementation(({ field }) => ({ id, expectedVersion: 8, patch: { [field]: values[field] } }))
  for (const [label, field] of [['Health / Limitation Notes', 'healthNotes'], ['Remarks', 'remarks']]) {
    const panel = begin(label)
    expect(services.peekRecovery).toHaveBeenLastCalledWith({ resource: 'clientNotes', id, field })
    expect(screen.getByLabelText(label)).toHaveValue(values[field])
    expect(screen.getByLabelText(label)).toBeDisabled()
    fireEvent.click(panel.getByRole('button', { name: 'Save' }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Confirm' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(services.clientService.update).toHaveBeenLastCalledWith({ id, patch: { [field]: values[field] }, reviewed: { expectedVersion: 8, retryOnly: true } })
  }
  expect(services.clientService.update).toHaveBeenCalledTimes(2)
})

it('ignores a late weekly schedule preview after revocation and regrant', async () => {
  const { services, permissions } = await profile()
  const preview = Promise.withResolvers()
  services.previewClientWeeklySchedule.mockReturnValueOnce(preview.promise)
  const panel = begin('Fixed Weekly Schedule')
  fireEvent.change(screen.getByLabelText('Monday from'), { target: { value: '11:00' } })
  fireEvent.click(panel.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(services.previewClientWeeklySchedule).toHaveBeenCalledOnce())
  permissions({ sessionScheduling: true })
  permissions({})
  await act(async () => preview.resolve({ updatedSessions: 1 }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(guard()).not.toBe('')
  expect(screen.getByLabelText('Monday from')).toHaveValue('11:00')
  expect(panel.getByRole('button', { name: 'Save' })).toBeEnabled()
  expect(services.clientService.saveFixedWeeklySchedule).not.toHaveBeenCalled()
})

it.each([true, false])('keeps a dispatched save locked and retains readable notes after rejection (accepted %s)', async accepted => {
  const { services, drafts, permissions, refresh } = await profile()
  const pending = Promise.withResolvers()
  services.clientService.update.mockReturnValueOnce(pending.promise)
  const panel = begin('Remarks')
  fireEvent.change(screen.getByLabelText('Remarks'), { target: { value: 'Pending edit' } })
  fireEvent.click(panel.getByRole('button', { name: 'Save' }))
  const dialog = await screen.findByRole('dialog')
  const confirm = within(dialog).getByRole('button', { name: 'Confirm' })
  fireEvent.click(confirm)
  await waitFor(() => expect(services.clientService.update).toHaveBeenCalledOnce())
  permissions({ clientDetails: true })
  expect(screen.getByRole('dialog')).toBe(dialog)
  expect(confirm).toBeDisabled()
  expect(confirm).toHaveAttribute('aria-busy', 'true')
  expect(screen.getByDisplayValue('Pending edit')).toBeDisabled()
  expect(dialog.querySelectorAll('.saving-spinner')).toHaveLength(1)
  await act(async () => {
    if (accepted) pending.resolve({ id: directoryId(7), version: 2 })
    else pending.reject(Object.assign(new Error('Editing disabled.'), { status: 403, code: 'forbidden' }))
  })
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(services.clientService.update).toHaveBeenCalledOnce()
  expect(drafts.size).toBe(0)
  if (accepted) expect(guard()).toBe('')
  else {
    expect(screen.getByDisplayValue('Pending edit')).toBeDisabled()
    expect(guard()).not.toBe('')
    expect(screen.getAllByRole('alert')).toHaveLength(1)
    expect(refresh).toHaveBeenCalledOnce()
  }
  permissions({})
  if (!accepted) {
    expect(screen.getByDisplayValue('Pending edit')).toBeEnabled()
    fireEvent.click(panel.getByRole('button', { name: 'Cancel' }))
  }
  expect(screen.queryByDisplayValue('Pending edit')).toBeNull()
  expect(panel.getByRole('button', { name: 'Edit' })).toBeEnabled()
})

it.each([
  ['Reassign Trainer', 'trainerAssignment'],
  ['Reactivate Package', 'clientPackages'],
  ['Add Package', 'clientPackages'],
  ['Reactivate Client', 'clientLifecycle'],
])('keeps the existing %s review and guard on editing-only loss without creating another review', async (action, grant) => {
  const { permissions, services } = await profile({ inactive: action === 'Reactivate Client', inactivePurchase: action === 'Reactivate Package' })
  if (action !== 'Reactivate Client') fireEvent.click(screen.getByRole('button', { name: 'Package', exact: true }))
  fireEvent.click(await screen.findByRole('button', { name: action, exact: true }))
  const dialog = await screen.findByRole('dialog')
  if (action === 'Add Package') await waitFor(() => expect(services.reviewClientRenewal).toHaveBeenCalledOnce())
  else await waitFor(() => expect(guard()).not.toBe(''))
  permissions({ assessments: true })
  expect(screen.getByRole('dialog')).toBe(dialog)
  const initialGuard = guard()
  permissions({ [grant]: true })
  expect(screen.getByRole('dialog')).toBe(dialog)
  expect(guard()).toBe(initialGuard)
  permissions({})
  expect(screen.getByRole('dialog')).toBe(dialog)
  expect(guard()).toBe(initialGuard)
  expect(services.clientService.reassignTrainer).not.toHaveBeenCalled()
  expect(services.reviewClientRenewal).toHaveBeenCalledTimes(action === 'Add Package' ? 1 : 0)
})

it.each([
  ['Health / Limitation Notes', 'Health / Limitation Notes', 'update'],
  ['Remarks', 'Remarks', 'update'],
  ['General Information', 'Client name', 'update'],
  ['Fixed Weekly Schedule', 'Monday from', 'saveFixedWeeklySchedule'],
  ['Reassign Trainer', 'New trainer', 'reassignTrainer'],
])('keeps the original %s review usable after an unchanged permission refresh', async (title, label, operation) => {
  const { services, permissions } = await profile()
  if (operation === 'reassignTrainer') {
    fireEvent.click(screen.getByRole('button', { name: 'Package', exact: true }))
    fireEvent.click(await screen.findByRole('button', { name: title }))
    fireEvent.change(await screen.findByLabelText(label), { target: { value: assignmentReview().choices[0].id } })
    fireEvent.click(screen.getByRole('button', { name: 'Review Reassignment' }))
  } else {
    const panel = begin(title)
    fireEvent.change(screen.getByLabelText(label), { target: { value: label === 'Monday from' ? '11:00' : 'Proposed value' } })
    fireEvent.click(panel.getByRole('button', { name: 'Save' }))
  }
  const confirm = await screen.findByRole('button', { name: 'Confirm' })
  const dialog = confirm.closest('[role="dialog"]')
  const current = await services.readDirectoryPage.mock.results[0].value
  const refreshed = Promise.withResolvers()
  services.readDirectoryPage.mockReturnValueOnce(refreshed.promise)
  permissions({}, '2026-12-25T09:01:00Z')
  expect(confirm).toBeDisabled()
  expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeEnabled()
  fireEvent.click(confirm)
  expect(services.clientService[operation]).not.toHaveBeenCalled()
  await act(async () => refreshed.resolve(current))
  expect(confirm).toBeEnabled()
  expect(screen.getByRole('button', { name: 'Confirm' })).toBe(confirm)
  await act(async () => fireEvent.click(confirm))
  expect(services.clientService[operation]).toHaveBeenCalledOnce()
  const [payload] = services.clientService[operation].mock.calls[0]
  if (operation === 'reassignTrainer') expect(payload.draft.trainerId).toBe(assignmentReview().choices[0].id)
  else if (operation === 'saveFixedWeeklySchedule') expect(payload.slots[0].from).toBe('11:00')
  else expect(JSON.stringify(payload.patch)).toContain('Proposed value')
  expect(dialog).not.toBeInTheDocument()
})

it.each([
  ['Remarks', 'Remarks', 'remarks'],
  ['Health / Limitation Notes', 'Health / Limitation Notes', 'healthNotes'],
  ['General Information', 'Client name', 'name'],
])('retains the rejected %s draft and confirms it against newly authorized versions', async (title, label, field) => {
  const { client, services } = await profile()
  const panel = begin(title)
  const fresh = { ...client, version: 2, [field]: 'New saved value',
    people: client.people.map(person => ({ ...person, version: 2, ...(field === 'name' && { name: 'New saved value' }) })) }
  const page = await services.readDirectoryPage.mock.results[0].value
  services.readDirectoryPage.mockResolvedValue({ ...page, items: [fresh] })
  services.readClientNotes.mockResolvedValue(fresh)
  const failed = Object.assign(new Error('Client details changed.'), { code: 'state_conflict', status: 409, commandPending: false })
  services.clientService.update.mockRejectedValueOnce(failed).mockResolvedValue({ id: client.id, version: 3 })
  fireEvent.change(panel.getByLabelText(label), { target: { value: 'Proposed value' } })
  const decide = async () => {
    fireEvent.click(panel.getByRole('button', { name: 'Save' }))
    return screen.findByRole('dialog')
  }
  fireEvent.click(within(await decide()).getByRole('button', { name: 'Confirm' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(screen.getByRole('alert')).toHaveTextContent('The client changed and your edits weren’t saved — review the latest details before trying again.')
  expect(panel.getByLabelText(label)).toHaveValue('Proposed value')
  expect(services.clientService.update).toHaveBeenCalledOnce()
  expect(services.clientService.update.mock.calls[0][0].reviewed.expectedVersion).toBe(1)
  const dialog = await decide()
  expect(dialog).toHaveTextContent('New saved value')
  expect(dialog).toHaveTextContent('Proposed value')
  expect(services.clientService.update).toHaveBeenCalledOnce()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }))
  await waitFor(() => expect(services.clientService.update).toHaveBeenCalledTimes(2))
  const { patch, reviewed } = services.clientService.update.mock.calls[1][0]
  expect(reviewed.expectedVersion).toBe(2)
  if (field === 'name') {
    expect(reviewed.people).toEqual([{ id: client.people[0].id, expectedVersion: 2 }])
    expect(patch.people[0].name).toBe('Proposed value')
  } else expect(patch[field]).toBe('Proposed value')
})
