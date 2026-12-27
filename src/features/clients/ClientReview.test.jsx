import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react'
import { render } from '../../test/renderWithNotifications.jsx'
import { seed } from '../../data/seed.js'
import { assignmentReview } from '../../test/clientAssignment.js'
import { reactivationReview } from '../../test/clientLifecycleApi.js'
import { PortalData } from '../../hooks/usePortalData.js'
import { ActionConfirmationProvider } from '../../components/ActionConfirmationProvider.jsx'
import { EditGuardProvider } from '../../components/EditGuardProvider.jsx'
import ApiClientProfileEntry from './ApiClientProfileEntry.jsx'

afterEach(cleanup)
const button = (name, scope = screen) => scope.getByRole('button', { name })
const press = target => act(async () => { fireEvent.click(target) })

async function profile(action, inactive = false, admin = false) {
  const person = { id: 'person', version: 1, name: 'Client', birthday: '1990-01-01', gender: 'Other', email: '',
    phone: { countryCode: '+65', number: '91234567' }, emergencyContact: { name: '', relationship: '', countryCode: '+65', number: '' } }
  const trainerId = seed.trainers[0].id
  const purchase = { ...seed.clients[0].package, id: 'purchase', version: 1, name: 'Package', trainerId, used: 0,
    status: inactive ? 'inactive' : 'active', startDate: '2026-09-01', endDate: '2026-12-31' }
  const client = { ...seed.clients[0], ...person, id: 'client', trainerId, people: [person], status: action === 'Reactivate Client' ? 'inactive' : 'active',
    remarks: 'Old', package: inactive ? null : purchase, additionalPackages: [], packageHistory: inactive ? [purchase] : [] }
  const scope = { authority: 'a'.repeat(64), coachingNotes: true, personalWrite: true }
  const next = Promise.withResolvers()
  let checking = false
  const write = vi.fn(() => new Promise(() => {}))
  const review = { id: client.id, version: 1, name: client.name }
  const reactivate = async ({ packageId }) => ({ reviewed: reactivationReview({ ...review, packageId, purchaseIds: [purchase.id], rows: [] }), dates: {} })
  const services = {
    readDirectoryPage: vi.fn(async () => checking ? next.promise : { items: [client], scope }),
    readClientNotes: vi.fn(async row => ({ ...row, notesAvailable: true, healthNotes: row.version === 1 ? 'Old' : 'Updated notes' })),
    previewClientDeactivation: async () => ({ reviewed: { ...review, trainerId, purchases: [purchase] } }),
    previewClientReactivation: reactivate, previewPackageReactivation: reactivate,
    reviewPackageAction: async ({ operation }) => ({ reviewed: { operation, name: purchase.name, clientId: client.id, clientVersion: 1,
      purchaseId: purchase.id, purchaseVersion: 1, status: purchase.status, eligible: [{ id: 'session', version: 1 }] } }),
    previewClientAssignment: async () => ({ reviewed: { ...assignmentReview(), ...review, purchases: [purchase], sessions: [] } }),
    clientService: { update: write, deactivate: write, reactivate: write, deactivatePackage: write, reactivatePackage: write,
      deletePackageSessions: write, reassignTrainer: write },
  }
  const refresh = vi.fn(async () => ({}))
  const navigate = vi.fn()
  const view = (serverAt, approvalNeeded = {}) => {
    const user = admin ? { id: 'admin', role: 'admin', approvalNeeded } : { id: 'owner', role: 'owner' }
    const snapshot = { serverAt, user, sessionGeneration: 0, policy: seed.settings,
      data: { ...seed, clients: [], sessions: [] }, capabilities: { readCaching: true, apiBackedWorkflows: true,
        clientPersonalWrites: true, clientNoteWrites: true, clientDeactivationWrites: true, clientReactivationWrites: true,
        packageActionWrites: true, packageReactivationWrites: true, clientAssignmentWrites: true } }
    return <PortalData value={{ snapshot, services, refresh, today: '2026-10-13' }}><ActionConfirmationProvider><EditGuardProvider>
      <ApiClientProfileEntry subject={client.id} parts={['clients', client.id]} navigate={navigate} openSession={vi.fn()} />
    </EditGuardProvider></ActionConfirmationProvider></PortalData>
  }
  const { rerender } = render(view('2026-10-13T10:00:00Z'))
  await act(async () => {})
  expect(screen.getByRole('heading', { name: client.name })).toBeVisible()
  const check = async () => act(async () => { checking = true; rerender(view('2026-10-13T10:10:00Z')) })
  const resolve = (patch, nextScope = {}) => act(async () => next.resolve({ items: [{ ...client, ...patch }], scope: { ...scope, ...nextScope } }))
  const grants = permission => act(async () => rerender(view('2026-10-13T10:00:00Z', permission)))
  const deny = () => act(async () => next.reject(Object.assign(new Error('Access ended'), { status: 403, resourceDenied: true })))
  return { check, resolve, write, person, purchase, grants, refresh, navigate, deny }
}

it.each(['General Information', 'Remarks', 'Health / Limitation Notes'])('compares the retained %s against the checked record before saving', async title => {
  const { check, resolve, write, person } = await profile(title)
  const section = within(screen.getByRole('heading', { name: title }).closest('section'))
  await press(button('Edit', section))
  const input = title === 'General Information' ? section.getByLabelText('Client name') : section.getByRole('textbox')
  fireEvent.change(input, { target: { value: 'Proposed' } })
  await press(button('Save', section))
  const confirm = button('Confirm')
  await check()
  expect(confirm).toBeDisabled()
  expect(button('Cancel', within(screen.getByRole('dialog')))).toBeEnabled()
  await resolve({ version: 2, name: 'Updated client', remarks: 'Updated remarks', people: [{ ...person, version: 2, name: 'Updated client' }] })
  expect(confirm).not.toBeInTheDocument()
  expect(screen.getByRole('alert')).toHaveTextContent('The client changed and your edits weren’t saved')
  expect(input).toHaveValue('Proposed')
  await press(button('Save', section))
  const dialog = screen.getByRole('dialog')
  expect(dialog).toHaveTextContent(title === 'General Information' ? 'Updated client' : title === 'Remarks' ? 'Updated remarks' : 'Updated notes')
  expect(dialog).toHaveTextContent('Your draft Proposed')
  expect(write).not.toHaveBeenCalled()
  await press(button('Confirm'))
  expect(write).toHaveBeenCalledOnce()
  expect(write.mock.calls[0][0].reviewed).toMatchObject({ expectedVersion: 2 })
  if (title === 'General Information') expect(write.mock.calls[0][0].reviewed.people).toEqual([{ id: person.id, expectedVersion: 2 }])
})

it.each(['General Information', 'Remarks', 'Health / Limitation Notes'])('keeps %s through editing-only loss and protects only changed input', async title => {
  const { grants, write } = await profile(title, false, true)
  const section = within(screen.getByRole('heading', { name: title }).closest('section'))
  const guarded = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }))
  await press(button('Edit', section))
  const field = title === 'General Information' ? section.getByLabelText('Client name') : section.getByRole('textbox')
  const start = field.value
  expect(button('Save', section)).toBeDisabled()
  expect(guarded()).toBe(false)
  fireEvent.change(field, { target: { value: 'New value' } })
  expect(guarded()).toBe(true)
  fireEvent.change(field, { target: { value: start } })
  expect(button('Save', section)).toBeDisabled()
  expect(guarded()).toBe(false)
  fireEvent.change(field, { target: { value: 'New value' } })
  await press(button('Save', section))
  await grants({ clientDetails: true })
  expect(button('Confirm')).toBeEnabled()
  await press(button('Cancel', within(screen.getByRole('dialog'))))
  expect(field).toHaveValue('New value')
  expect(field).toBeDisabled()
  expect(section.queryByRole('button', { name: 'Save' })).toBeNull()
  expect(guarded()).toBe(true)
  await grants({})
  expect(field).toHaveValue('New value')
  expect(field).toBeEnabled()
  await press(button('Cancel', section))
  expect(guarded()).toBe(false)
  expect(write).not.toHaveBeenCalled()
})

it('conceals a withdrawn profile and exits to Clients without prompting to keep a forbidden draft', async () => {
  const { check, deny, write, navigate } = await profile('Remarks', false, true)
  const section = within(screen.getByRole('heading', { name: 'Remarks' }).closest('section'))
  await press(button('Edit', section))
  fireEvent.change(section.getByRole('textbox'), { target: { value: 'Private note' } })
  await press(button('Save', section))
  await check()
  expect(button('Confirm')).toBeDisabled()
  await deny()
  expect(screen.queryByDisplayValue('Private note')).toBeNull()
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(navigate).toHaveBeenCalledExactlyOnceWith('clients', { replace: true })
  expect(write).not.toHaveBeenCalled()
})

it('retains the original client edit after a second purchase is deactivated', async () => {
  const { check, resolve, write, purchase } = await profile('Remarks', false, true)
  const section = within(screen.getByRole('heading', { name: 'Remarks' }).closest('section'))
  await press(button('Edit', section))
  fireEvent.change(section.getByRole('textbox'), { target: { value: 'Keep me' } })
  await check()
  await resolve({ version: 2, packageHistory: [{ ...purchase, id: 'other', status: 'inactive' }] }, { authority: 'b'.repeat(64) })
  expect(section.getByRole('textbox')).toHaveValue('Keep me')
  await press(button('Save', section))
  await press(button('Confirm'))
  expect(write.mock.calls[0][0].reviewed.expectedVersion).toBe(1)
})

it.each(['cancel', 'unchanged', 'submitted'])('keeps the client change notice out of a %s review', async mode => {
  const { check, resolve, write } = await profile('Remarks')
  const section = within(screen.getByRole('heading', { name: 'Remarks' }).closest('section'))
  await press(button('Edit', section))
  fireEvent.change(section.getByRole('textbox'), { target: { value: 'My note' } })
  await press(button('Save', section))
  const dialog = screen.getByRole('dialog')
  if (mode === 'submitted') await press(button('Confirm'))
  await check()
  if (mode === 'cancel') await press(button('Cancel', within(dialog)))
  await resolve(mode === 'unchanged' ? {} : { version: 2, remarks: 'Another note' })
  expect(screen.queryByRole('alert')).toBeNull()
  expect(write).toHaveBeenCalledTimes(mode === 'submitted' ? 1 : 0)
  if (mode === 'unchanged') expect(button('Confirm')).toBeEnabled()
  if (mode === 'cancel') expect(dialog).not.toBeInTheDocument()
  if (mode === 'submitted') expect(dialog.querySelectorAll('.saving-spinner')).toHaveLength(1)
})

const actions = ['Deactivate Client', 'Reactivate Client', 'Deactivate Package', 'Reactivate Package', 'Delete Upcoming Sessions', 'Reassign Trainer']
async function openAction(action, admin = false) {
  const inactive = ['Reactivate Package', 'Delete Upcoming Sessions', 'Reactivate Client'].includes(action)
  const view = await profile(action, inactive, admin)
  if (!action.endsWith('Client')) {
    await press(button('Package'))
    if (inactive) await press(document.querySelector('.package-purchase-toggle'))
  }
  return { ...view, ...await reviewAction(action) }
}

async function reviewAction(action) {
  await press(button(action))
  if (action === 'Reassign Trainer') {
    fireEvent.change(screen.getByLabelText('New trainer'), { target: { value: assignmentReview().choices[0].id } })
    await press(button('Review Reassignment'))
  }
  const dialog = screen.getAllByRole('dialog').at(-1)
  const label = action === 'Reassign Trainer' ? 'Confirm' : action === 'Delete Upcoming Sessions' ? 'Delete Sessions' : action
  return { dialog, label }
}

it.each(actions)(
  'withdraws %s after a new client version arrives', async action => {
    const { check, resolve, write, dialog, label } = await openAction(action)
    await check()
    expect(button(label, within(dialog))).toBeDisabled()
    expect(button('Cancel', within(dialog))).toBeEnabled()
    await resolve({ version: 3 })
    expect(screen.getByRole('alert')).toHaveTextContent('The client changed and your edits weren’t saved')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(write).not.toHaveBeenCalled()
  })

it.each([false, true])('checks purchased versions without interrupting submitted deactivation (%s)', async submitted => {
  const { check, resolve, write, purchase } = await profile('Deactivate Client')
  await press(button('Deactivate Client'))
  const dialog = screen.getByRole('dialog')
  if (submitted) await press(button('Deactivate Client', within(dialog)))
  await check()
  await resolve({ package: { ...purchase, version: 2 } })
  expect(write).toHaveBeenCalledTimes(submitted ? 1 : 0)
  if (submitted) {
    expect(button('Cancel', within(dialog))).toBeDisabled()
    expect(dialog.querySelectorAll('.saving-spinner')).toHaveLength(1)
  } else expect(dialog).not.toBeInTheDocument()
})

it.each(actions)('lets the API refuse an existing %s confirmation once after permission loss', async action => {
  const permission = action.endsWith('Client') ? 'clientLifecycle' : action === 'Reassign Trainer' ? 'trainerAssignment' : 'clientPackages'
  const { grants, write, refresh, navigate, dialog, label } = await openAction(action, true)
  await grants({ [permission]: true })
  write.mockRejectedValueOnce(Object.assign(new Error('Editing disabled.'), {
    status: 403, code: 'forbidden', requestMethod: 'POST', commandPending: false,
  }))
  await press(button(label, within(dialog)))
  expect(write).toHaveBeenCalledOnce()
  expect(refresh).toHaveBeenCalledOnce()
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getAllByRole('alert')).toHaveLength(1)
  expect(screen.getByRole('alert')).toHaveTextContent('Editing disabled.')
  expect(navigate).not.toHaveBeenCalled()
})

it.each(actions)('retains an existing %s decision and submitted result when editing rights alone change', async action => {
  const permission = action.endsWith('Client') ? 'clientLifecycle' : action === 'Reassign Trainer' ? 'trainerAssignment' : 'clientPackages'
  const { grants, write, refresh, navigate, dialog, label } = await openAction(action, true)
  await grants({ content: true })
  expect(dialog).toBeVisible()
  await grants({ [permission]: true })
  expect(dialog).toBeVisible()
  expect(button('Cancel', within(dialog))).toBeEnabled()
  expect(button(label, within(dialog))).toBeEnabled()
  expect(write).not.toHaveBeenCalled()
  await grants({})
  expect(dialog).toBeVisible()
  const current = dialog
  const pending = Promise.withResolvers()
  write.mockReturnValueOnce(pending.promise)
  const confirm = button(label, within(current))
  await press(confirm)
  const guarded = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }))
  const originalGuard = guarded()
  await grants({ [permission]: true })
  expect(guarded()).toBe(originalGuard)
  expect(current.querySelectorAll('.saving-spinner')).toHaveLength(1)
  expect(button('Cancel', within(current))).toBeDisabled()
  expect(confirm).toBeInTheDocument()
  expect(confirm).toBeDisabled()
  await act(async () => pending.resolve({}))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(guarded()).toBe(false)
  expect(write).toHaveBeenCalledOnce()
  expect(refresh).toHaveBeenCalledOnce()
  expect(navigate).toHaveBeenCalledTimes(action.endsWith('Client') ? 1 : 0)
})
