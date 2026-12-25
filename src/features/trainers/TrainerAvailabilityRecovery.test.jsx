import { render } from '../../test/renderWithNotifications.jsx'
import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import TrainerAvailabilityEditor from './TrainerAvailabilityEditor.jsx'
import { ActionConfirmationProvider } from '../../components/ActionConfirmationProvider.jsx'
import { mockPolicy } from '../../data/mockPolicy.js'
import TrainerProfileRoute from './TrainerProfileRoute.jsx'

const actions = vi.hoisted(() => ({ runAction: vi.fn(fn => fn()), reload: vi.fn(), props: null, saveAvailability: vi.fn() }))
vi.mock('../../hooks/usePortalActions.js', () => ({ default: () => actions }))
vi.mock('../../hooks/usePortalData.js', async importOriginal => ({ ...await importOriginal(), default: () => ({ snapshot: { user: { role: 'trainer' }, data: { trainers: [], clients: [] }, policy: {}, capabilities: { apiBackedWorkflows: true, trainerAvailabilityWrites: true } }, services: { trainerService: { saveAvailability: actions.saveAvailability } } }) }))
vi.mock('./TrainerProfilePage.jsx', () => ({ default: props => { actions.props = props; return null } }))
afterEach(() => { cleanup(); vi.clearAllMocks(); actions.reload.mockReset(); actions.saveAvailability.mockReset() })
const pending = { id: 'trainer', expectedVersion: 4, blocks: [{ id: 'Monday-0', days: ['Monday'], from: '10:00', to: '11:00' }] }
function editor() {
  render(<TrainerProfileRoute trainer={{ id: 'trainer' }} />)
  render(<ActionConfirmationProvider><TrainerAvailabilityEditor policy={mockPolicy}
    availability={{ Monday: [['10:00', '11:00']] }} onSave={blocks => actions.props.onSaveAvailability(blocks, 4)} /></ActionConfirmationProvider>)
}
async function submit() {
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Confirm', description: 'Save Availability' })))
}
it('coalesces submissions while checking the reviewed availability in Confirm', async () => {
  let finish
  actions.saveAvailability.mockImplementation(() => new Promise(resolve => { finish = resolve }))
  editor()
  await submit()
  const confirm = screen.getByRole('button', { name: 'Confirm' })
  expect(confirm).toBeDisabled()
  expect(confirm.querySelector('.saving-spinner')).toHaveAttribute('aria-hidden', 'true')
  expect(document.querySelectorAll('.saving-spinner')).toHaveLength(1)
  fireEvent.click(confirm)
  expect(actions.saveAvailability).toHaveBeenCalledExactlyOnceWith(pending)
  await act(async () => finish({ outcome: 'requested' }))
  expect(screen.queryByRole('dialog')).toBeNull()
})
it.each([409, 503])('refreshes only a definitive rejection while preserving the reviewed availability for %i', async status => {
  actions.saveAvailability.mockRejectedValueOnce({ status, message: 'Unavailable', commandPending: status === 503 }).mockResolvedValue({ outcome: 'applied' })
  editor()
  await submit()
  expect(actions.reload).toHaveBeenCalledTimes(status === 409 ? 1 : 0)
  expect(screen.getByRole('alert')).toHaveTextContent('Unavailable')
  expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled()
  expect(screen.queryByRole('button', { name: /original request|Check|Retry|Resume/ })).toBeNull()
  expect(document.querySelector('.availability-editor-fields').disabled).toBe(status === 503)
  expect(actions.saveAvailability).toHaveBeenCalledExactlyOnceWith(pending)
  await submit()
  expect(actions.saveAvailability.mock.calls).toEqual([[pending], [pending]])
})

it.each(['NETWORK_ERROR', 'SAVE_UNCERTAIN'])('keeps the original failure without starting an unrelated refresh after %s', async code => {
  actions.saveAvailability.mockRejectedValue({ code })
  render(<TrainerProfileRoute trainer={{ id: 'trainer' }} />)
  await expect(actions.props.onSaveAvailability(pending.blocks, 4)).rejects.toMatchObject({ code })
  expect(actions.runAction).toHaveBeenCalledTimes(1)
  expect(actions.reload).not.toHaveBeenCalled()
})

it('restores the submitted availability block identities when the editor reopens', async () => {
  const onSave = vi.fn()
  render(<ActionConfirmationProvider><TrainerAvailabilityEditor policy={mockPolicy} availability={{}} recovery={pending} onSave={onSave} /></ActionConfirmationProvider>)
  expect(screen.getByRole('button', { name: 'Monday' })).toBeDisabled()
  expect(screen.getByLabelText('Proposed availability')).toHaveTextContent('10:00')
  expect(onSave).not.toHaveBeenCalled()
  await submit()
  expect(onSave).toHaveBeenCalledExactlyOnceWith(pending.blocks, true)
})
