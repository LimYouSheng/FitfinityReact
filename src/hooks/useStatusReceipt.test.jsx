import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { ActionConfirmationProvider } from '../components/ActionConfirmationProvider.jsx'
import { EditGuardProvider } from '../components/EditGuardProvider.jsx'
import { ConfirmationChecking } from './useDialogReturn.js'
import { PortalData } from './usePortalData.js'
import { render } from '../test/renderWithNotifications.jsx'
import AdminManagementPage from '../features/staff/AdminManagementPage.jsx'

afterEach(cleanup)

const screens = [
  ['Admin', 'admins', { id: 'admin', role: 'admin', details: { name: 'Jamie Tan' }, approvalNeeded: {} }],
]

for (const action of ['Deactivate', 'Reactivate']) it.each(screens)(
  'unlocks %s only after confirming the interrupted ' + action + ' receipt', async (scenario, kind, entry) => {
    const label = scenario.split(' ')[0]
    const deactivating = action === 'Deactivate'
    const opposite = (deactivating ? 'Reactivate ' : 'Deactivate ') + label
    let record = { ...entry, version: 1, status: deactivating ? 'active' : 'inactive' }
    const submit = vi.fn().mockRejectedValue(Object.assign(new Error('Lost reply'), { commandPending: true }))
    const recoverProfileSaves = vi.fn().mockResolvedValueOnce({ recovered: false }).mockResolvedValue({ recovered: true })
    const services = { recoverProfileSaves, staffService: { getById: async () => record, update: submit } }
    const view = (serverAt, checking = false) => <PortalData value={{ services, snapshot: { serverAt } }}>
      <ActionConfirmationProvider><ConfirmationChecking value={checking}><EditGuardProvider>
        <AdminManagementPage selectedId={record.id} viewerRole="owner" services={services} />
      </EditGuardProvider></ConfirmationChecking></ActionConfirmationProvider>
    </PortalData>
    const { rerender } = render(view(1))
    const button = name => screen.queryByRole('button', { name })
    fireEvent.click(await screen.findByRole('button', { name: action + ' ' + label }))
    const dialog = within(await screen.findByRole('dialog'))
    fireEvent.click(dialog.getByRole('button', { name: deactivating ? action + ' ' + label : 'Confirm' }))
    await screen.findByText('Lost reply')
    expect(recoverProfileSaves).not.toHaveBeenCalled()
    record = { ...record, version: 2, status: deactivating ? 'inactive' : 'active' }
    await act(async () => rerender(view(2, true)))
    rerender(view(2))
    expect(recoverProfileSaves).toHaveBeenCalledOnce()
    expect(recoverProfileSaves).toHaveBeenCalledWith({ kind, statusChange: submit.mock.calls[0][0] })
    expect(button(opposite)?.disabled ?? true).toBe(true)
    await act(async () => rerender(view(3)))
    await waitFor(() => expect(button(opposite)).toBeEnabled())
    expect(screen.queryByText('Lost reply')).toBeNull()
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.click(button(opposite))
    expect(await screen.findByRole('dialog')).toHaveTextContent(opposite.split(' ')[0])
    expect(submit).toHaveBeenCalledOnce()
  })
