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
    trainerId="trainer" reviewedVersion={4} readCurrent={actions.props.onStaleProfile}
    availability={{ Monday: [['10:00', '11:00']], Tuesday: [['09:00', '10:00']] }} onSave={(blocks, retry, version) => actions.props.onSaveAvailability(blocks, version, retry)} /></ActionConfirmationProvider>)
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: /^Remove Tuesday/ }))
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
  actions.reload.mockResolvedValue({ data: { trainers: [{ id: 'trainer', version: 7, availability: { Thursday: [['14:00', '16:00']] } }] } })
  editor()
  await submit()
  expect(actions.reload).toHaveBeenCalledTimes(status === 409 ? 1 : 0)
  expect(screen.getByRole('alert')).toHaveTextContent(status === 409
    ? 'The availability changed and your edits weren’t saved — review the latest details before trying again.'
    : 'Unavailable')
  expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled()
  expect(screen.queryByRole('button', { name: /original request|Check|Retry|Resume/ })).toBeNull()
  expect(document.querySelector('.availability-editor-fields').disabled).toBe(status === 503)
  expect(document.querySelector('.availability-editor-fields .onboarding-field-error')).toBeNull()
  expect(actions.saveAvailability).toHaveBeenCalledExactlyOnceWith(pending)
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  const dialog = screen.getByRole('dialog')
  if (status === 409) {
    for (const text of ['Monday', '10:00', 'Thursday', '14:00', 'Your draft', 'Saved']) expect(dialog).toHaveTextContent(text)
  } else expect(dialog).not.toHaveTextContent('Thursday')
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Confirm' })))
  expect(actions.saveAvailability.mock.calls).toEqual([[pending], [status === 409 ? { ...pending, expectedVersion: 7 } : { ...pending, retryOnly: true }]])
})

it('uses Save only to refresh after a failed version read and keeps the proposed blocks mounted', async () => {
  actions.saveAvailability.mockRejectedValueOnce({ status: 409, code: 'state_conflict', message: 'Unavailable' }).mockResolvedValue({ outcome: 'applied' })
  actions.reload.mockResolvedValueOnce(null).mockResolvedValueOnce(null)
    .mockResolvedValue({ data: { trainers: [{ id: 'trainer', version: 6, availability: {} }] } })
  editor()
  const original = screen.getByLabelText('Proposed availability')
  await submit()
  expect(screen.getByRole('alert')).toHaveTextContent('Your edits weren’t saved and the latest availability details couldn’t be loaded — try again later.')
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save' })))
  expect(actions.reload).toHaveBeenCalledTimes(3)
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(actions.saveAvailability).toHaveBeenCalledOnce()
  expect(screen.getByLabelText('Proposed availability')).toBe(original)
  await submit()
  expect(actions.saveAvailability).toHaveBeenLastCalledWith({ ...pending, expectedVersion: 6 })
})

it.each(['NETWORK_ERROR', 'SAVE_UNCERTAIN'])('keeps the original failure without starting an unrelated refresh after %s', async code => {
  actions.saveAvailability.mockRejectedValue({ code })
  render(<TrainerProfileRoute trainer={{ id: 'trainer' }} />)
  await expect(actions.props.onSaveAvailability(pending.blocks, 4)).rejects.toMatchObject({ code })
  expect(actions.runAction).toHaveBeenCalledTimes(1)
  expect(actions.reload).not.toHaveBeenCalled()
})

it('compares a newer Trainer schedule before saving the original availability proposal', async () => {
  const onSave = vi.fn()
  const view = (currentVersion, times) => <ActionConfirmationProvider><TrainerAvailabilityEditor policy={mockPolicy}
    trainerId="trainer" reviewedVersion={4} currentVersion={currentVersion} availability={{ Monday: [times], Tuesday: [['09:00', '10:00']] }} onSave={onSave} /></ActionConfirmationProvider>
  const { rerender } = render(view(4, ['10:00', '11:00']))
  fireEvent.click(screen.getByRole('button', { name: /^Remove Tuesday/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(screen.getByRole('dialog')).toBeVisible()
  await act(async () => rerender(view(5, ['08:00', '09:00'])))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByRole('alert')).toHaveTextContent('The trainer changed and your edits weren’t saved')
  expect(screen.getByLabelText('Proposed availability')).toHaveTextContent('10:00')
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(screen.getByRole('dialog')).toHaveTextContent(/Saved 08:00–09:00.*Your draft 10:00–11:00/)
  expect(onSave).not.toHaveBeenCalled()
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Confirm' })))
  expect(onSave).toHaveBeenCalledExactlyOnceWith(pending.blocks, false, 5)
})

it('restores the submitted availability block identities when the editor reopens', async () => {
  const onSave = vi.fn()
  render(<ActionConfirmationProvider><TrainerAvailabilityEditor policy={mockPolicy} availability={{}} reviewedVersion={pending.expectedVersion} recovery={pending} onSave={onSave} /></ActionConfirmationProvider>)
  expect(screen.getByRole('button', { name: 'Monday' })).toBeDisabled()
  expect(screen.getByLabelText('Proposed availability')).toHaveTextContent('10:00')
  expect(onSave).not.toHaveBeenCalled()
  await submit()
  expect(onSave).toHaveBeenCalledExactlyOnceWith(pending.blocks, true, pending.expectedVersion)
})
