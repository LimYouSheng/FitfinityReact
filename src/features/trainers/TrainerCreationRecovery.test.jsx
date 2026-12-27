import { render } from '../../test/renderWithNotifications.jsx'
import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import AddTrainerPage from './AddTrainerPage.jsx'
import { createCreationState } from '../../app/creationState.js'
import { createApiPortalAdapter } from '../../services/apiPortalAdapter.js'
import { failure } from '../../test/api.js'
import { mockPolicy } from '../../data/mockPolicy.js'
import { ActionConfirmationProvider } from '../../components/ActionConfirmationProvider.jsx'
import { EditGuardProvider } from '../../components/EditGuardProvider.jsx'

vi.stubGlobal('scrollTo', vi.fn())
Element.prototype.scrollIntoView = vi.fn()
afterEach(cleanup)
const draft = { requestId: '00000000-0000-4000-8000-000000000040', name: 'New Trainer', email: 'new@example.test', phone: { countryCode: '+65', number: '91234567' }, birthday: '1990-01-01', gender: 'Female', trainerType: 'Personal Trainer', qualifications: '', publicProfile: 'Visible', rates: { peak: '80', offPeak: '55' }, availabilityBlocks: [{ id: 'trainer-block-1', days: ['Monday'], from: '18:00', to: '19:00' }], approvalNeeded: mockPolicy.approvalDefaults }
function workflow(formDraft = draft) {
  const recovery = createCreationState('owner')
  recovery.update({ form: { initialDraft: {}, draft: formDraft, stepIndex: 4, returningToReview: false, selectedDays: [], from: '18:00', to: '19:00', errors: {}, saving: false, created: null, submitted: null } })
  return recovery
}
function setup(recovery, onCreate, onCreated = vi.fn()) {
  return render(<ActionConfirmationProvider><EditGuardProvider><AddTrainerPage viewer={{ role: 'owner' }} trainers={[]} policy={mockPolicy} realAuthentication recovery={recovery} onCreate={onCreate} onCreated={onCreated} onCancel={() => {}} /></EditGuardProvider></ActionConfirmationProvider>)
}
async function confirm() {
  fireEvent.click(screen.getByRole('button', { name: 'Create Trainer', exact: true }))
  const dialog = await screen.findByRole('dialog')
  expect(within(dialog).getByText(/request a login invitation/)).toBeVisible()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm', description: 'Create Trainer', exact: true }))
}
it('explains Pending before creating a Trainer without availability', async () => {
  const onCreate = vi.fn()
  setup(workflow({ ...draft, availabilityBlocks: [] }), onCreate)
  fireEvent.click(screen.getByRole('button', { name: 'Create Trainer', exact: true }))
  const dialog = await screen.findByRole('dialog')
  expect(screen.getByText('Pending until first sign-in and availability')).toBeInTheDocument()
  expect(dialog.querySelectorAll('p')).toHaveLength(1)
  expect(dialog).toHaveTextContent('request a login invitation')
  expect(dialog).not.toHaveTextContent('approved availability')
  expect(onCreate).not.toHaveBeenCalled()
})

it('keeps a never-submitted Trainer invitation editable when verifying the sign-in fails', async () => {
  const fetchImpl = vi.fn(async () => failure('service_unavailable', 503))
  const adapter = createApiPortalAdapter({ fetchImpl })
  const recovery = workflow()
  setup(recovery, data => adapter.invoke({ service: 'trainerService', operation: 'create', input: { draft: data } }))
  await confirm()
  await screen.findByRole('alert')
  expect(fetchImpl).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/\/me$/), expect.objectContaining({ method: 'GET' }))
  expect(screen.getByRole('button', { name: /^Back to / })).toBeEnabled()
  expect(recovery.getSnapshot().form).toMatchObject({ submitted: null, draft })
})

it('retains the original uncertain submission through remount and explicitly checks it', async () => {
  const recovery = workflow(), onCreated = vi.fn()
  const onCreate = vi.fn().mockRejectedValueOnce(new Error('Connection lost')).mockResolvedValueOnce({ id: 'saved-trainer', invitation: 'unknown' })
  const first = setup(recovery, onCreate, onCreated)
  await confirm()
  await screen.findByText('Connection lost')
  expect(screen.getByRole('button', { name: 'Create Trainer' })).toBeEnabled()
  expect(screen.queryByRole('button', { name: /Check|Retry|Resume/ })).toBeNull()
  expect(screen.getByRole('button', { name: 'Edit General Information' })).toBeDisabled()
  first.unmount()
  setup(recovery, onCreate, onCreated)
  fireEvent.click(screen.getByRole('button', { name: 'Create Trainer' }))
  await waitFor(() => expect(onCreated).toHaveBeenCalledWith('saved-trainer', { id: 'saved-trainer', invitation: 'unknown' }))
  expect(onCreate.mock.calls).toEqual([[draft], [draft]])
  expect(recovery.getSnapshot().form.submitted).toBeNull()
})
it('cannot restore a retired login from a late successful creation', async () => {
  const recovery = workflow(), onCreated = vi.fn()
  let finish
  setup(recovery, () => new Promise(resolve => { finish = resolve }), onCreated)
  await confirm()
  await waitFor(() => expect(finish).toBeTypeOf('function'))
  await act(async () => { recovery.retire(); finish({ id: 'late', invitation: 'sent' }) })
  expect(recovery.getSnapshot()).toEqual({})
  expect(onCreated).not.toHaveBeenCalled()
})

it('keeps a confirmed approval proposal separate from a created Trainer and prevents resubmission', async () => {
  const recovery = workflow(), onCreated = vi.fn()
  const onCreate = vi.fn().mockRejectedValue(Object.assign(new Error('Submitted'), { code: 'APPROVAL_PENDING', status: 409 }))
  const first = setup(recovery, onCreate, onCreated)
  await confirm()
  expect(await screen.findByRole('status')).toHaveTextContent('No Trainer account has been created yet')
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Create Trainer', exact: true })).not.toBeInTheDocument())
  first.unmount()
  setup(recovery, onCreate, onCreated)
  expect(screen.getByRole('heading', { name: 'Trainer request submitted' })).toBeVisible()
  expect(onCreate).toHaveBeenCalledTimes(1)
  expect(onCreated).not.toHaveBeenCalled()
})

it('does not submit a late confirmation after the Trainer workflow has been reset', async () => {
  const recovery = workflow(), onCreate = vi.fn()
  setup(recovery, onCreate)
  fireEvent.click(screen.getByRole('button', { name: 'Create Trainer' }))
  const accept = await screen.findByRole('button', { name: 'Confirm', description: 'Create Trainer' })
  await act(async () => recovery.reset())
  expect(screen.queryByRole('dialog')).toBeNull()
  await act(async () => fireEvent.click(accept))
  expect(onCreate).not.toHaveBeenCalled()
  expect(recovery.getSnapshot()).toEqual({})
})

it('keeps the submitted invitation in its original confirmation when rate access is withdrawn', async () => {
  let finish
  const recovery = workflow(), onCreate = vi.fn(() => new Promise(resolve => { finish = resolve }))
  const onCreated = vi.fn()
  const form = trainerRates => <ActionConfirmationProvider><EditGuardProvider>
    <AddTrainerPage viewer={{ role: 'admin', dangerZone: { trainerRates } }} trainers={[]} policy={mockPolicy}
      realAuthentication recovery={recovery} onCreate={onCreate} onCreated={onCreated} onCancel={() => {}} />
  </EditGuardProvider></ActionConfirmationProvider>
  const { rerender } = render(form(true))
  await confirm()
  await waitFor(() => expect(onCreate).toHaveBeenCalledOnce())
  const dialog = screen.getByRole('dialog')
  rerender(form(false))
  expect(screen.getByRole('dialog')).toBe(dialog)
  expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeDisabled()
  expect(dialog.querySelectorAll('.saving-spinner')).toHaveLength(1)
  expect(document.querySelectorAll('.saving-spinner')).toHaveLength(1)
  expect(recovery.getSnapshot().form.draft).not.toHaveProperty('rates')
  await act(async () => finish({ id: 'created' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(onCreated).toHaveBeenCalledOnce()
  expect(onCreate).toHaveBeenCalledOnce()
})

it.each([false, true])('removes withdrawn rates across regrant while preserving contacts (submitted: %s)', async submitted => {
  const original = { ...draft, rates: { peak: '495', offPeak: '352' } }
  const recovery = workflow(original), onCreate = vi.fn().mockRejectedValue(new Error('Interrupted'))
  const state = () => recovery.getSnapshot().form
  recovery.update({ form: { ...state(), initialDraft: original, submitted: submitted ? original : null } })
  const form = rateAccess => <ActionConfirmationProvider><EditGuardProvider>
    <AddTrainerPage viewer={{ role: 'admin', dangerZone: { trainerRates: rateAccess } }} trainers={[]} policy={mockPolicy}
      realAuthentication recovery={recovery} onCreate={onCreate} onCancel={() => {}} />
  </EditGuardProvider></ActionConfirmationProvider>
  const view = render(form(true))
  expect(screen.getByRole('button', { name: 'Create Trainer' })).toBeEnabled()
  if (!submitted) {
    fireEvent.click(screen.getByRole('button', { name: 'Create Trainer' }))
    expect(await screen.findByRole('dialog')).toBeVisible()
  }
  view.rerender(form(false))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(state().draft).not.toHaveProperty('rates')
  expect(state().initialDraft).not.toHaveProperty('rates')
  expect(state().draft.email).toBe(original.email)
  expect(JSON.stringify(state())).not.toContain('495')
  view.rerender(form(true))
  expect(JSON.stringify(state())).not.toContain('495')
  expect(onCreate).not.toHaveBeenCalled()
  if (submitted) {
    const receipt = { requestId: original.requestId, receiptOnly: true }
    expect(state().submitted).toEqual(receipt)
    onCreate.mockRejectedValueOnce(Object.assign(new Error('Verify your account.'), { status: 423, code: 'DAILY_MFA_REQUIRED' }))
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Create Trainer' })))
    expect(onCreate).toHaveBeenCalledExactlyOnceWith(receipt)
    expect(state().submitted).toEqual(receipt)
    expect(screen.getByRole('button', { name: 'Edit General Information' })).toBeDisabled()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Create Trainer' })))
    expect(onCreate.mock.calls).toEqual([[receipt], [receipt]])
    expect(state().draft).not.toHaveProperty('rates')
  } else {
    expect(state().draft.rates).toEqual(draft.rates)
    expect(screen.getByLabelText('Trainer email')).toHaveValue(original.email)
    expect(screen.queryByRole('button', { name: 'Create Trainer' })).toBeNull()
  }
})
