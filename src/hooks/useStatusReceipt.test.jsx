import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { ActionConfirmationProvider } from '../components/ActionConfirmationProvider.jsx'
import { EditGuardProvider } from '../components/EditGuardProvider.jsx'
import { ConfirmationChecking } from './useDialogReturn.js'
import { PortalData } from './usePortalData.js'
import { render } from '../test/renderWithNotifications.jsx'
import { mockPolicy } from '../data/mockPolicy.js'
import { DEFAULT_EXERCISES } from '../data/mockExercises.js'
import { DEFAULT_PACKAGES } from '../data/mockPackages.js'
import AdminManagementPage from '../features/staff/AdminManagementPage.jsx'
import ExerciseLibraryPage from '../features/exercises/ExerciseLibraryPage.jsx'
import PackagesPage from '../features/setup/PackagesPage.jsx'

afterEach(cleanup)

const screens = [
  ['Admin', 'admins', { id: 'admin', role: 'admin', details: { name: 'Jamie Tan' }, approvalNeeded: {} }],
  ['Package', 'packages', DEFAULT_PACKAGES[0]],
  ['Exercise', 'exercises', DEFAULT_EXERCISES[0]],
  ['Package after reopening', 'packages', DEFAULT_PACKAGES[0], true],
  ['Exercise after reopening', 'exercises', DEFAULT_EXERCISES[0], true],
]

for (const action of ['Deactivate', 'Reactivate']) it.each(screens)(
  'unlocks %s only after confirming the interrupted ' + action + ' receipt', async (scenario, kind, entry, reopen = false) => {
    const label = scenario.split(' ')[0]
    const deactivating = action === 'Deactivate'
    const opposite = (deactivating ? 'Reactivate ' : 'Deactivate ') + label
    let record = { ...entry, version: 1, status: deactivating ? 'active' : 'inactive' }
    const submit = vi.fn().mockRejectedValue(Object.assign(new Error('Lost reply'), { commandPending: true }))
    const recoverProfileSaves = vi.fn().mockResolvedValueOnce({ recovered: false }).mockResolvedValue({ recovered: true })
    const services = { recoverProfileSaves, staffService: { getById: async () => record, update: submit } }
    const view = (serverAt, checking = false) => <PortalData value={{ services, snapshot: { serverAt }, recheckId: serverAt }}>
      <ActionConfirmationProvider><ConfirmationChecking value={checking}><EditGuardProvider>
        {kind === 'admins' ? <AdminManagementPage selectedId={record.id} viewerRole="owner" services={services} />
          : kind === 'packages' ? <PackagesPage selectedId={record.id} packages={[record]} policy={mockPolicy} onSave={submit} retained={submit.mock.calls[0]?.[0]} />
            : <ExerciseLibraryPage apiRecovery user={{ role: 'owner' }} detailId={record.id} exercises={[record]}
              retained={submit.mock.calls[0]?.[0]} categories={mockPolicy.exerciseCategories} onSave={submit} />}
      </EditGuardProvider></ConfirmationChecking></ActionConfirmationProvider>
    </PortalData>
    const { rerender } = render(view(1))
    const button = name => screen.queryByRole('button', { name })
    fireEvent.click(await screen.findByRole('button', { name: action + ' ' + label }))
    const dialog = within(await screen.findByRole('dialog'))
    fireEvent.click(dialog.getByRole('button', { name: deactivating ? action + ' ' + label : 'Confirm' }))
    await screen.findByText('Lost reply')
    expect(recoverProfileSaves).not.toHaveBeenCalled()
    if (reopen) rerender(null)
    record = { ...record, version: 2, status: deactivating ? 'inactive' : 'active' }
    await act(async () => rerender(view(2, true)))
    rerender(view(2))
    expect(recoverProfileSaves).toHaveBeenCalledOnce()
    expect(recoverProfileSaves).toHaveBeenCalledWith({ kind, statusChange: submit.mock.calls[0][0] })
    expect(button(opposite)?.disabled ?? true).toBe(true)
    if (kind !== 'admins') {
      expect(button('Edit ' + label)).toBeDisabled()
      fireEvent.click(button('Edit ' + label))
      expect(button('Save ' + label)).toBeNull()
      expect(submit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ statusOnly: true }))
      record = { ...record, version: 3, name: 'Current name' }
    }
    await act(async () => rerender(view(3)))
    await waitFor(() => expect(button(opposite)).toBeEnabled())
    if (kind !== 'admins') {
      expect(screen.getByRole('heading', { name: 'Current name' })).toBeVisible()
      expect(button('Edit ' + label)).toBeEnabled()
    }
    expect(screen.queryByText('Lost reply')).toBeNull()
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.click(button(opposite))
    expect(await screen.findByRole('dialog')).toHaveTextContent(opposite.split(' ')[0])
    expect(submit).toHaveBeenCalledOnce()
  })

it.each(['active', 'inactive'])('keeps an interrupted details edit distinct when reopening a now %s package', async status => {
  const record = { ...DEFAULT_PACKAGES[0], version: 3, name: 'Current terms', status }
  const retained = { id: record.id, expectedVersion: 1, draft: {
    name: 'Original terms', status: 'active', total: 12, validityDays: 90,
  } }
  const submit = vi.fn()
  const recoverProfileSaves = vi.fn().mockResolvedValueOnce({ recovered: false }).mockResolvedValue({ recovered: true })
  const view = serverAt => <PortalData value={{ services: { recoverProfileSaves }, snapshot: { serverAt } }}>
    <ActionConfirmationProvider><EditGuardProvider>
      <PackagesPage selectedId={record.id} retained={retained} packages={[record]} policy={mockPolicy} onSave={submit} />
    </EditGuardProvider></ActionConfirmationProvider>
  </PortalData>
  const { rerender } = render(view(1))
  const edit = () => fireEvent.click(screen.getByRole('button', { name: 'Edit Package' }))
  await waitFor(() => expect(recoverProfileSaves).toHaveBeenCalledOnce())
  const action = status === 'active' ? 'Deactivate Package' : 'Reactivate Package'
  expect(screen.getByRole('button', { name: action })).toBeDisabled()
  edit()
  expect(screen.getByLabelText('Package name')).toHaveValue('Original terms')
  expect(screen.getByLabelText('Package name')).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  await act(async () => rerender(view(2)))
  expect(screen.getByRole('button', { name: action })).toBeEnabled()
  edit()
  expect(screen.getByLabelText('Package name')).toHaveValue('Current terms')
  expect(screen.getByLabelText('Package name')).toBeEnabled()
  expect(submit).not.toHaveBeenCalled()
})
