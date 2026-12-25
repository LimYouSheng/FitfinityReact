import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { render } from '../../test/renderWithNotifications.jsx'
import { createCreationState } from '../../app/creationState.js'
import { ActionConfirmationProvider } from '../../components/ActionConfirmationProvider.jsx'
import { EditGuardProvider } from '../../components/EditGuardProvider.jsx'
import { seed } from '../../data/seed.js'
import { PortalData } from '../../hooks/usePortalData.js'
import { ApiError } from '../../services/apiClient.js'
import { clientRenewalCommands } from '../../services/apiClientRenewal.js'
import { directoryId as id } from '../../test/directory.js'
import RenewPackageDialog from './RenewPackageDialog.jsx'
import ClientOnboardingForm from './ClientOnboardingForm.jsx'

const owner = seed.users.find(item => item.role === 'owner')
const button = (name, root = screen) => root.getByRole('button', { name, exact: true })
const Wrapper = ({ children }) => <ActionConfirmationProvider><EditGuardProvider>{children}</EditGuardProvider></ActionConfirmationProvider>
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it.each([false, true])('keeps a contact-only creation confirmation open when catalogue arrives (populated %s)', async populated => {
  const catalogue = Promise.withResolvers()
  const readCataloguePage = vi.fn().mockReturnValue(catalogue.promise)
  const portal = { snapshot: { user: owner, serverAt: '2026-11-13T00:00:00Z', sessionGeneration: 1, capabilities: { readCaching: true } }, services: { readCataloguePage } }
  const onCreate = vi.fn().mockResolvedValue({ id: 'saved' })
  const recovery = createCreationState(owner.id)
  const props = { user: owner, packages: [], trainers: [], policy: seed.settings, today: '2026-11-13', recovery, previewMatches: vi.fn(), onCreate, onCreated: vi.fn() }
  render(<PortalData value={portal}><ClientOnboardingForm {...props} /></PortalData>, { wrapper: Wrapper })
  for (const [field, value] of [['name', 'New Client'], ['email', 'new@example.test'], ['birthday', '01011990'], ['gender', 'Female'],
    ['phone number', '91234567'], ['emergency contact name', 'Contact'], ['emergency contact phone number', '91234568']]) {
    fireEvent.change(screen.getByLabelText('Client ' + field), { target: { value } })
  }
  expect(readCataloguePage).toHaveBeenCalledOnce()
  fireEvent.click(button('Create Client'))
  const confirm = await screen.findByRole('dialog', { name: 'Create New Client?' })
  await act(async () => catalogue.resolve({ items: populated ? [seed.packages[0]] : [], currentPage: 1, pageCount: 1, total: populated ? 1 : 0 }))
  expect(onCreate).not.toHaveBeenCalled()
  expect(confirm).toBeInTheDocument()
  fireEvent.click(button('Confirm', within(confirm)))
  await waitFor(() => expect(onCreate).toHaveBeenCalledOnce())
  expect(onCreate.mock.calls[0][0]).toMatchObject({ pendingOnly: true, fixedWeeklySchedule: [] })
})

it.each([['preflight', 423], ['write', 423], ['preflight', 503]])('keeps the package review editable after %s returns %s', async (phase, status) => {
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() })
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
  const review = { id: id(20), version: 8, name: 'Client One', trainerId: id(1), genderPreference: 'No gender preference', expected: 'a'.repeat(64), minimumStartDate: '2027-06-07',
    package: { id: id(21), version: 2, templateId: id(4), total: 12, validityDays: 90, sessionsPerWeek: 1, startDate: '2027-03-01', endDate: '2027-05-29' },
    fixedWeeklySchedule: [{ id: id(22), day: 'Monday', from: '10:00', to: '11:00' }], clientPreferences: [{ days: ['Monday'], from: '09:00', to: '12:00' }] }
  const client = { ...seed.clients[0], ...review }
  const packages = [{ ...seed.packages[0], id: review.package.templateId, version: 2, total: 12, validityDays: 90 }]
  const workflow = { review: vi.fn().mockResolvedValue(review), preview: vi.fn().mockResolvedValue([
    { trainerName: 'Test coach', trainerId: id(1), trainerVersion: 3, matches: 1, total: 1, schedule: review.fixedWeeklySchedule },
  ]) }
  let locked = true
  const check = stage => {
    if (locked && stage === phase) throw new ApiError(status === 423 ? 'DAILY_MFA_REQUIRED' : 'service_unavailable', 'Verify your account.', status)
  }
  const result = Promise.withResolvers()
  const post = vi.fn(async () => { check('write'); return result.promise })
  const command = clientRenewalCommands({ post }, async () => { check('preflight'); return { user: owner, sessionGeneration: 1 } })
  const onSave = vi.fn((draft, retryOnly) => command.save({ id: review.id, draft, retryOnly }, 1))
  const onClose = vi.fn()
  render(<RenewPackageDialog client={client} trainers={[]} sessions={[]} packages={packages}
    renewalWorkflow={workflow} policy={seed.settings} today="2027-06-06" onSave={onSave} onClose={onClose} />, { wrapper: Wrapper })
  await waitFor(() => expect(screen.getByLabelText('Available from')).toBeEnabled())
  fireEvent.click(button('Continue to Client Availability'))
  fireEvent.click(button('Continue to Trainer Matching'))
  await waitFor(() => expect(button('Continue to Review & Confirm')).toBeEnabled())
  fireEvent.click(button('Continue to Review & Confirm'))
  const submit = async () => {
    fireEvent.click(button('Add Package'))
    const confirm = await screen.findByRole('dialog', { name: 'Add package for Client One?' })
    fireEvent.click(button('Confirm', within(confirm)))
    return confirm
  }
  await submit()
  await waitFor(() => expect(button('Add Package')).toBeEnabled())
  expect(onSave).toHaveBeenCalledOnce()
  expect(onClose).not.toHaveBeenCalled()
  expect(command.recovery.hasPending(1)).toBe(false)
  locked = false
  const confirmation = await submit()
  await waitFor(() => expect(onSave).toHaveBeenCalledTimes(2))
  expect(onSave.mock.calls[1]).toEqual(onSave.mock.calls[0])
  const confirm = button('Confirm', within(confirmation))
  expect(confirm).toBeDisabled()
  expect(confirm).toHaveAttribute('aria-busy', 'true')
  expect(confirm.querySelector('.saving-spinner')).toBeInTheDocument()
  expect(post).toHaveBeenCalledTimes(phase === 'write' ? 2 : 1)
  await act(async () => result.resolve({ id: review.id, purchaseId: id(90), version: 9 }))
  expect(onClose).toHaveBeenCalledOnce()
})
