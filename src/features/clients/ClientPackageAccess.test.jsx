import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { createCreationState } from '../../app/creationState.js'
import { ActionConfirmationProvider } from '../../components/ActionConfirmationProvider.jsx'
import { EditGuardProvider } from '../../components/EditGuardProvider.jsx'
import { useNotifications } from '../../components/NotificationProvider.jsx'
import { ApiError } from '../../services/apiClient.js'
import { clientCreationCommands } from '../../services/apiClientCreation.js'
import { directoryPackage } from '../../services/apiDirectory.js'
import { confirmReceipt } from '../../services/confirmReceipt.js'
import { directoryData, directoryId as id, onboardingPolicy } from '../../test/directory.js'
import { render } from '../../test/renderWithNotifications.jsx'
import ClientOnboardingForm from './ClientOnboardingForm.jsx'

beforeEach(() => Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() }))
afterEach(() => { cleanup(); delete HTMLElement.prototype.scrollIntoView })

const button = (name, scope = screen) => scope.getByRole('button', { name })
const click = name => fireEvent.click(button(name))
const enter = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const slot = { day: 'Monday', from: '10:00', to: '11:00' }

function Creation({ write, ...props }) {
  const { runAction } = useNotifications()
  return <ClientOnboardingForm {...props} onCreate={draft => runAction(() => write(draft), null)} />
}

async function startCreation() {
  const gate = Promise.withResolvers()
  const write = vi.fn(() => gate.promise)
  const onCreated = vi.fn()
  const user = { id: id(2), role: 'trainer', trainerId: id(1) }
  const props = { user, trainers: [], packages: directoryData().packages.map(directoryPackage), policy: onboardingPolicy,
    today: '2026-10-13', recovery: createCreationState(user.id), write, onCreated,
    previewMatches: vi.fn().mockResolvedValue([{ trainerId: id(1), trainerVersion: 1, trainerName: 'API Trainer', matches: 1, total: 1, schedule: [slot] }]) }
  const view = (allowed, checking) => <ActionConfirmationProvider><EditGuardProvider>
    <Creation {...props} packageAllowed={allowed} saveDisabled={checking} />
  </EditGuardProvider></ActionConfirmationProvider>
  const { rerender } = render(view(true))
  for (const [label, value] of [['name', 'New Client'], ['email', 'new@example.test'], ['birthday', '01011990'],
    ['gender', 'Female'], ['phone number', '91234567'], ['emergency contact name', 'Contact'], ['emergency contact phone number', '91234568']]) {
    enter('Client ' + label, value)
  }
  fireEvent.click(screen.getByRole('checkbox', { name: 'Add package now' }))
  click('Continue to Package Details')
  enter('Available from', '07062027')
  click('Continue to Client Availability')
  enter('Availability from', '09:00')
  enter('Availability to', '12:00')
  click('Monday')
  click('Add Time')
  click('Continue to Trainer Matching')
  await waitFor(() => expect(screen.getByLabelText('Matched trainer')).toHaveValue(user.trainerId))
  return { user, gate, write, onCreated, preview: props.previewMatches, grants: (allowed, checking = false) => rerender(view(allowed, checking)) }
}

it('returns a corrected name directly to review without losing or repeating the API match', async () => {
  const { preview, write } = await startCreation()
  click('Continue to Review & Confirm')
  click('Edit General Information')
  enter('Client name', '')
  click('Return to Review & Confirm')
  expect(screen.getByLabelText('Client name')).toHaveAttribute('aria-invalid', 'true')
  enter('Client name', 'Corrected Client')
  click('Return to Review & Confirm')
  const review = screen.getByLabelText('Form summary')
  expect(review).toHaveTextContent('Corrected Client')
  expect(review).toHaveTextContent('API Trainer')
  expect(review).toHaveTextContent('10:00–11:00')
  expect(button('Create Client')).toBeEnabled()
  expect(preview).toHaveBeenCalledOnce()
  expect(write).not.toHaveBeenCalled()
})

it('keeps contact details and removes the proposed purchase only after checking access before final review', async () => {
  const { grants, write } = await startCreation()
  grants(false, true)
  expect(button('Continue to Review & Confirm')).toBeDisabled()
  grants(false)
  expect(screen.getByLabelText('Client name')).toHaveValue('New Client')
  expect(screen.getByLabelText('Client email')).toHaveValue('new@example.test')
  expect(screen.queryByLabelText('Add package now')).toBeNull()
  expect(button('Create Client')).toBeEnabled()
  grants(true)
  expect(screen.getByLabelText('Add package now')).not.toBeChecked()
  expect(write).not.toHaveBeenCalled()
})

it.each([false, true])('retains the final review without starting a new purchase after access loss (confirmation open %s)', async open => {
  const { grants, write } = await startCreation()
  click('Continue to Review & Confirm')
  if (open) click('Create Client')
  grants(false)
  if (open) click('Cancel')
  expect(screen.getByText('Step 5 of 5')).toBeVisible()
  expect(screen.getByText(/10:00–11:00/)).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Create Client' })).toBeNull()
  grants(true)
  expect(button('Create Client')).toBeEnabled()
  expect(screen.getByText(/10:00–11:00/)).toBeVisible()
  expect(write).not.toHaveBeenCalled()
})

it.each([false, true])('lets the API decide the reviewed purchase when access changes (already submitted %s)', async submitted => {
  const { grants, write, gate, onCreated } = await startCreation()
  click('Continue to Review & Confirm')
  const create = button('Create Client')
  fireEvent.click(create)
  const dialog = within(screen.getByRole('dialog', { name: 'Create New Client?' }))
  if (!submitted) {
    grants(false, true)
    expect(button('Confirm', dialog)).toBeDisabled()
    grants(false)
    expect(button('Confirm', dialog)).toBeEnabled()
    expect(create).toBeDisabled()
  }
  expect(write).not.toHaveBeenCalled()
  fireEvent.click(button('Confirm', dialog))
  await waitFor(() => expect(write).toHaveBeenCalledOnce())
  if (submitted) grants(false)
  expect(create).toBeInTheDocument()
  expect(create).toBeDisabled()
  expect(button('Confirm', dialog)).toBeDisabled()
  expect(button('Cancel', dialog)).toBeDisabled()
  expect(document.querySelectorAll('.saving-spinner')).toHaveLength(1)
  expect(write.mock.calls[0][0]).toMatchObject({ packageId: id(5), packageVersion: 1, trainerId: id(1), trainerVersion: 1,
    fixedWeeklySchedule: [slot], startDate: '2027-06-07' })
  if (submitted) {
    const saved = { id: id(9) }
    await act(async () => gate.resolve(saved))
    expect(onCreated).toHaveBeenCalledExactlyOnceWith(saved.id, saved)
  } else {
    await act(async () => gate.reject(Object.assign(new Error('Package access changed.'), { status: 403, code: 'forbidden', requestMethod: 'POST' })))
    expect(onCreated).not.toHaveBeenCalled()
    expect(screen.getByText('Package access changed.')).toBeVisible()
    expect(screen.getByLabelText('Client name')).toHaveValue('New Client')
    expect(screen.queryByLabelText('Add package now')).toBeNull()
  }
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(write).toHaveBeenCalledOnce()
})

it('keeps the original purchase when a receipt read is denied and checks the same request on a deliberate press', async () => {
  const { user, grants, write, onCreated } = await startCreation()
  const saved = { id: id(9), purchaseId: id(10), version: 2 }
  const post = vi.fn().mockRejectedValue(Object.assign(new ApiError('NETWORK_ERROR', 'Reply lost.'), { requestMethod: 'POST' }))
  const get = vi.fn().mockRejectedValueOnce(Object.assign(new ApiError('forbidden', 'Receipt unavailable.', 403), { requestMethod: 'GET' }))
    .mockResolvedValueOnce(saved)
  const command = clientCreationCommands({ post, get, confirmReceipt }, async () => ({ user, sessionGeneration: 1 }))
  write.mockImplementation(draft => command.create({ draft }, 1))
  click('Continue to Review & Confirm')
  click('Create Client')
  grants(false)
  click('Confirm')
  await screen.findByText('Receipt unavailable.')
  expect(screen.getByText('Step 5 of 5')).toBeVisible()
  expect(screen.getByText(/10:00–11:00/)).toBeVisible()
  expect(get).toHaveBeenCalledOnce()
  expect(onCreated).not.toHaveBeenCalled()
  click('Create Client')
  await waitFor(() => expect(onCreated).toHaveBeenCalledExactlyOnceWith(saved.id, saved))
  expect(post).toHaveBeenCalledOnce()
  const receipt = '/api/client-creations/' + post.mock.calls[0][2].idempotencyKey
  expect(get.mock.calls.map(([path]) => path)).toEqual([receipt, receipt])
  expect(write.mock.calls[1]).toEqual(write.mock.calls[0])
})

it('keeps Back available to return to contact-only creation when the package grant is gone', async () => {
  const { grants, write } = await startCreation()
  click('Continue to Review & Confirm')
  grants(false)
  expect(screen.getByText('Step 5 of 5')).toBeVisible()
  click(/^Back to /)
  expect(screen.getByText('Step 1 of 1')).toBeVisible()
  expect(screen.getByLabelText('Client name')).toHaveValue('New Client')
  expect(screen.queryByLabelText('Add package now')).toBeNull()
  expect(button('Create Client')).toBeEnabled()
  expect(write).not.toHaveBeenCalled()
})
