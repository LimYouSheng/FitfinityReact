import { ClientReview } from './useClientDecision.js'
import { createCreationState } from '../../app/creationState.js'
import { CreationReturn } from '../../hooks/useCreationReturn.js'
import { render } from '../../test/renderWithNotifications.jsx'
import { isPastPurchase } from '../../app/clientPackages.js'
import ReassignTrainerDialog from './ReassignTrainerDialog.jsx'
import { beforeEach, afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { seed } from '../../data/seed.js'
import { ActionConfirmationProvider } from '../../components/ActionConfirmationProvider.jsx'
import { EditGuardProvider } from '../../components/EditGuardProvider.jsx'
import { progressReportPdf } from './progressReportPdf.jsx'
import PackageProgress from './PackageProgress.jsx'
import { useState } from 'react'
import { PortalData } from '../../hooks/usePortalData.js'
import { PageState } from '../../hooks/usePageState.js'
import RenewPackageDialog from './RenewPackageDialog.jsx'
import ClientProfilePage from './ClientProfilePage.jsx'
import ClientProfileRoute from './ClientProfileRoute.jsx'
import ClientProfileTabs from './ClientProfileTabs.jsx'
import TrainerProfilePage from '../trainers/TrainerProfilePage.jsx'
import { GENDERS } from '../../app/contact.js'
import TrainerDeactivationDialog from '../trainers/TrainerDeactivationDialog.jsx'
import ClientOnboardingForm from './ClientOnboardingForm.jsx'

vi.mock('./progressReportPdf.jsx', () => ({ progressReportPdf: vi.fn() }))
beforeEach(() => { Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() }); vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })) })
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })
const Wrapper = ({ children }) => {
  const [values, setValues] = useState({})
  return <PageState.Provider value={{ values, setValue: (key, next, initial) => setValues(current => ({ ...current,
    [key]: typeof next === 'function' ? next(current[key] ?? initial) : next })) }}>
    <ActionConfirmationProvider><EditGuardProvider>{children}</EditGuardProvider></ActionConfirmationProvider>
  </PageState.Provider>
}
const owner = seed.users.find(item => item.role === 'owner')

it('deactivation offers only active unoccupied replacements and invalidates a choice when the calendar changes', () => {
  const trainers = seed.trainers.slice(0, 4).map((trainer, index) => ({ ...trainer, status: index === 3 ? 'inactive' : 'active', availability: {} }))
  const sessions = [
    { id: 'departing', clientId: 'c1', trainerId: 't1', date: '2027-06-07', from: '18:00', to: '19:00', status: 'planned' },
    { id: 'occupied', clientId: 'c2', trainerId: 't2', date: '2027-06-07', from: '18:30', to: '19:30', status: 'planned' },
  ]
  const props = { trainer: trainers[0], trainers, clients: seed.clients, sessions, deactivateOpen: true, setDeactivateOpen: vi.fn(), onDeactivate: vi.fn() }
  const { rerender } = render(<TrainerDeactivationDialog {...props} />, { wrapper: Wrapper })
  const select = screen.getByRole('combobox', { name: 'Reassign Amanda Lim' })
  expect(within(select).getAllByRole('option').map(option => option.value)).toEqual(['later', 't3'])
  fireEvent.change(select, { target: { value: 't3' } })
  expect(screen.getByRole('button', { name: 'Deactivate Trainer' })).toBeEnabled()
  rerender(<TrainerDeactivationDialog {...props} sessions={[...sessions, { ...sessions[1], id: 'new-booking', trainerId: 't3' }]} />)
  expect(select).toHaveValue('later')
  expect(select).toBeEnabled()
  expect(within(select).getAllByRole('option').map(option => option.textContent)).toEqual(['Assign Later'])
  expect(screen.getByRole('button', { name: 'Deactivate Trainer' })).toBeEnabled()
  expect(props.onDeactivate).not.toHaveBeenCalled()
})

it('deactivation filters against other pending replacement selections before saving', () => {
  const trainers = seed.trainers.slice(0, 3)
  const sessions = ['c1', 'c2'].map((clientId, index) => ({ id: `departing-${index}`, clientId, trainerId: 't1', date: '2027-06-07', from: '18:00', to: '19:00', status: 'planned' }))
  render(<TrainerDeactivationDialog trainer={trainers[0]} trainers={trainers} clients={seed.clients} sessions={sessions}
    deactivateOpen setDeactivateOpen={vi.fn()} onDeactivate={vi.fn()} />, { wrapper: Wrapper })
  const selects = screen.getAllByRole('combobox')
  fireEvent.change(selects[0], { target: { value: 't2' } })
  expect(within(selects[1]).getAllByRole('option').map(option => option.value)).toEqual(['later', 't3'])
  expect(screen.getByRole('button', { name: 'Deactivate Trainer' })).toBeDisabled()
  fireEvent.change(selects[1], { target: { value: 't3' } })
  expect(screen.getByRole('button', { name: 'Deactivate Trainer' })).toBeEnabled()
})

it('onboarding excludes occupied trainers and rechecks the dropdown when booked dates refresh', () => {
  const packageDraft = { clientName: 'New purchase', clientId: 'c1', packageId: 'package-12', startDate: '2027-06-07', sessionsPerWeek: 1,
    clientPreferences: [{ id: 'client-preference-1', days: ['Monday'], from: '18:00', to: '19:00' }], genderPreference: 'No gender preference', trainerId: '' }
  const booked = { id: 'occupied', clientId: 'c2', trainerId: 't1', date: '2027-06-14', from: '18:30', to: '19:30', status: 'planned' }
  const props = { packageDraft, packages: seed.packages, trainers: seed.trainers.slice(0, 2), clients: seed.clients,
    sessions: [booked], policy: seed.settings, onCreate: vi.fn(), onCreated: vi.fn(), onCancel: vi.fn() }
  const { rerender } = render(<ClientOnboardingForm {...props} />, { wrapper: Wrapper })
  fireEvent.click(screen.getByRole('button', { name: 'Continue to Client Availability' }))
  fireEvent.click(screen.getByRole('button', { name: 'Continue to Trainer Matching' }))
  const select = screen.getByRole('combobox', { name: 'Matched trainer' })
  expect(within(select).getAllByRole('option').map(option => option.value)).toEqual(['', 't2'])
  expect(select).toHaveValue('t2')
  rerender(<ClientOnboardingForm {...props} sessions={[booked, { ...booked, id: 'new-booking', trainerId: 't2' }]} />)
  expect(select).toBeDisabled()
  expect(select).toHaveValue('')
  expect(screen.getByRole('button', { name: 'Continue to Review & Confirm' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Back to Client Availability' })).toBeEnabled()
  expect(screen.getByText(/No active trainer is free/)).toBeVisible()
  expect(props.onCreate).not.toHaveBeenCalled()
})

it('edits client details with creation controls, validates before saving and retains a failed draft', async () => {
  const onUpdate = vi.fn().mockRejectedValueOnce(new Error('Offline')).mockResolvedValueOnce()
  render(<ClientProfilePage client={seed.clients[0]} user={owner} trainer={seed.trainers[0]} trainers={seed.trainers}
    sessions={seed.sessions} policy={seed.settings} packages={seed.packages} today="2026-09-09" onUpdate={onUpdate} />, { wrapper: Wrapper })
  const general = within(screen.getByRole('heading', { name: 'General Information' }).closest('.panel'))
  fireEvent.click(general.getByRole('button', { name: 'Edit', exact: true }))
  expect(screen.getByRole('combobox', { name: 'Client type' })).toBeDisabled()
  expect(within(screen.getByRole('combobox', { name: 'Client gender' })).getAllByRole('option').map(item => item.value)).toEqual(['', ...GENDERS])
  expect(screen.getByRole('combobox', { name: 'Client phone country code' })).toHaveValue('+65')
  expect(screen.getByLabelText('Client birthday')).toHaveAttribute('type', 'text')
  expect(screen.getByRole('combobox', { name: 'Client emergency contact relationship' })).toBeVisible()
  fireEvent.change(screen.getByLabelText('Client name'), { target: { value: '' } })
  fireEvent.click(general.getByRole('button', { name: 'Save', exact: true }))
  expect(screen.getByLabelText('Client name')).toHaveFocus()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(onUpdate).not.toHaveBeenCalled()
  fireEvent.change(screen.getByLabelText('Client name'), { target: { value: 'Amanda Lee' } })
  fireEvent.change(screen.getByRole('combobox', { name: 'Client gender' }), { target: { value: 'Prefer not to say' } })
  fireEvent.change(screen.getByLabelText('Client phone number', { exact: true }), { target: { value: '81234567' } })
  fireEvent.click(general.getByRole('button', { name: 'Save', exact: true }))
  fireEvent.click(within(await screen.findByRole('dialog', { name: 'Save client information?' })).getByRole('button', { name: 'Confirm', description: 'Save Changes' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Offline')
  expect(screen.getByLabelText('Client name')).toHaveValue('Amanda Lee')
  fireEvent.click(general.getByRole('button', { name: 'Save', exact: true }))
  fireEvent.click(within(await screen.findByRole('dialog', { name: 'Save client information?' })).getByRole('button', { name: 'Confirm', description: 'Save Changes' }))
  await waitFor(() => expect(screen.queryByLabelText('Client name')).not.toBeInTheDocument())
  expect(onUpdate).toHaveBeenCalledTimes(2)
  expect(onUpdate.mock.calls[1][0]).toMatchObject({ people: [{ name: 'Amanda Lee', gender: 'Prefer not to say', phone: { countryCode: '+65', number: '81234567' } }] })
})

it('uses creation controls and validation for trainer profile details and decimal rates', async () => {
  const onUpdate = vi.fn().mockResolvedValue()
  render(<TrainerProfilePage trainer={seed.trainers[0]} viewer={owner} trainers={seed.trainers} clients={seed.clients}
    sessions={seed.sessions} policy={seed.settings} onUpdate={onUpdate} />, { wrapper: Wrapper })
  const general = within(screen.getByRole('heading', { name: 'General Information' }).closest('.panel'))
  fireEvent.click(general.getByRole('button', { name: 'Edit', exact: true }))
  expect(within(screen.getByRole('combobox', { name: 'Trainer gender' })).getAllByRole('option').map(item => item.value)).toEqual(['', ...GENDERS])
  expect(screen.getByLabelText('Qualification 1')).toHaveValue(seed.trainers[0].qualifications)
  fireEvent.click(general.getByRole('button', { name: 'Add qualification' }))
  expect(screen.getByLabelText('Qualification 2')).toHaveFocus()
  fireEvent.change(screen.getByLabelText('Qualification 2'), { target: { value: 'First aid' } })
  fireEvent.click(general.getByRole('button', { name: 'Add qualification' }))
  fireEvent.change(screen.getByLabelText('Qualification 3'), { target: { value: 'Sports nutrition' } })
  fireEvent.click(general.getByRole('button', { name: 'Remove qualification 2' }))
  expect(screen.getByLabelText('Qualification 2')).toHaveValue('Sports nutrition')
  expect(screen.queryByLabelText('Qualification 3')).toBeNull()
  expect(screen.getByLabelText('Trainer type')).toHaveAttribute('aria-autocomplete', 'list')
  expect(screen.getByLabelText('Trainer birthday')).toHaveAttribute('type', 'text')
  expect(screen.getByLabelText('Trainer phone country code')).toHaveValue('+65')
  fireEvent.change(screen.getByLabelText('Trainer gender'), { target: { value: '' } })
  fireEvent.click(general.getByRole('button', { name: 'Save', exact: true }))
  expect(screen.getByLabelText('Trainer gender')).toHaveFocus()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  fireEvent.change(screen.getByLabelText('Trainer gender'), { target: { value: 'Male' } })
  fireEvent.change(screen.getByLabelText('Trainer phone country code'), { target: { value: '+60' } })
  fireEvent.change(screen.getByLabelText('Trainer phone number'), { target: { value: '123456789' } })
  fireEvent.click(general.getByRole('button', { name: 'Save', exact: true }))
  fireEvent.click(within(await screen.findByRole('dialog', { name: 'Save trainer information?' })).getByRole('button', { name: 'Confirm', description: 'Save Changes' }))
  await waitFor(() => expect(onUpdate).toHaveBeenCalledWith(expect.objectContaining({ phone: '+60 123456789' })))
  await waitFor(() => expect(general.getByRole('button', { name: 'Edit', exact: true })).toBeEnabled())
  const rates = within(screen.getByRole('heading', { name: 'Training & Rates' }).closest('.panel'))
  fireEvent.click(rates.getByRole('button', { name: 'Edit', exact: true }))
  expect(screen.getByLabelText('Peak rate')).toHaveAttribute('step', '0.01')
  fireEvent.change(screen.getByLabelText('Peak rate'), { target: { value: '' } })
  fireEvent.click(rates.getByRole('button', { name: 'Save', exact: true }))
  expect(screen.getByRole('alert')).toHaveTextContent('non-negative peak rate')
  expect(onUpdate).toHaveBeenCalledTimes(1)
  fireEvent.change(screen.getByLabelText('Peak rate'), { target: { value: '80.25' } })
  fireEvent.click(rates.getByRole('button', { name: 'Save', exact: true }))
  fireEvent.click(within(await screen.findByRole('dialog', { name: 'Save trainer rates?' })).getByRole('button', { name: 'Confirm', description: 'Save Rates' }))
  await waitFor(() => expect(onUpdate).toHaveBeenCalledWith({ rates: { peak: 80.25, offPeak: seed.trainers[0].rates.offPeak } }, seed.trainers[0].version))
})

it('captures the API trainer profile version and closes before refresh while protecting login email', async () => {
  const onUpdate = vi.fn().mockResolvedValue()
  const onGeneralSaved = vi.fn(() => expect(screen.queryByLabelText('Trainer name')).not.toBeInTheDocument())
  const props = { viewer: owner, trainers: seed.trainers, clients: seed.clients, sessions: seed.sessions,
    policy: seed.settings, readOnly: true, generalReadOnly: false, onUpdate, onGeneralSaved }
  const { rerender } = render(<TrainerProfilePage {...props} trainer={{ ...seed.trainers[0], version: 7 }} />, { wrapper: Wrapper })
  const general = within(screen.getByRole('heading', { name: 'General Information' }).closest('.panel'))
  fireEvent.click(general.getByRole('button', { name: 'Edit', exact: true }))
  expect(screen.getByLabelText('Trainer email')).toHaveAttribute('readonly')
  fireEvent.change(screen.getByLabelText('Trainer name'), { target: { value: 'Reviewed name' } })
  fireEvent.change(screen.getByLabelText('Trainer phone number'), { target: { value: '' } })
  rerender(<TrainerProfilePage {...props} trainer={{ ...seed.trainers[0], version: 8 }} />)
  fireEvent.click(general.getByRole('button', { name: 'Save', exact: true }))
  fireEvent.click(within(await screen.findByRole('dialog', { name: 'Save trainer information?' })).getByRole('button', { name: 'Confirm', description: 'Save Changes' }))
  await waitFor(() => expect(onGeneralSaved).toHaveBeenCalledTimes(1))
  expect(onUpdate).toHaveBeenCalledWith(expect.objectContaining({ name: 'Reviewed name', phone: { countryCode: '+65', number: '' } }), 7)
  expect(onUpdate.mock.calls[0][0]).not.toHaveProperty('email')
})

it('shares only the selected package through the same PDF renderer while preserving compact charts', async () => {
  vi.mocked(progressReportPdf).mockResolvedValue(new Blob(['%PDF-1.4'], { type: 'application/pdf' }))
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:report')
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  const share = vi.fn().mockResolvedValue()
  vi.stubGlobal('navigator', { share, canShare: () => true })
  const source = { ...seed.clients[0], package: { ...seed.clients[0].package, id: 'new', used: 9 },
    packageHistory: [{ id: 'old', total: 12, used: 12, fullyUsedAt: '2026-04-01T09:00:00Z', startDate: '2026-01-01', endDate: '2026-04-01' }],
    strengthProgress: [{ id: 'row', name: 'Row', points: [
      { id: 'a', sessionId: 'a', date: '2026-03-01', load: 15, packageId: 'old' },
      { id: 'b', sessionId: 'b', date: '2026-09-01', load: 25, packageId: 'new' },
      { id: 'c', date: '2025-01-01', load: 5, packageId: null },
    ] }] }
  const sessions = [
    { id: 'a', clientId: source.id, packageId: 'old', date: '2026-03-01', status: 'completed', acknowledgement: { method: 'signature' }, exerciseResults: [{ id: 'row', name: 'Row', loadKg: 15, reps: 10, sets: 3 }] },
    ...['b', 'missing-2', 'missing-3', 'missing-4', 'no-show'].map(id => ({ id, clientId: source.id, packageId: 'new', status: 'completed', ...(id === 'no-show' ? { acknowledgement: { method: 'late_no_show' } } : {}) })),
    { id: 'planned', clientId: source.id, packageId: 'new', status: 'planned' },
    { id: 'cancelled', clientId: source.id, packageId: 'new', status: 'cancelled' },
  ]
  Object.assign(sessions.find(item => item.id === 'b'), { date: '2026-09-01', acknowledgement: { method: 'signature' }, exerciseResults: [{ id: 'row', name: 'Row', loadKg: 25, reps: 10, sets: 3 }] })
  source.strengthProgress[0].points[0].load = 999 // A stale aggregate must not change the report.
  const save = vi.fn().mockResolvedValue(), history = vi.fn().mockResolvedValue([])
  render(<PackageProgress client={source} sessions={sessions} today="2026-09-02" user={owner}
    onRecordAction={save} onLoadHistory={history} />)
  const current = document.querySelector('[data-package-id="new"]')
  expect(current).toHaveTextContent('5 / 12')
  expect(current.querySelector('.package-purchase-toggle')).toHaveAttribute('aria-expanded', 'true')
  expect(screen.getByRole('button', { name: 'Show Row progress chart' })).toHaveTextContent('25 kg')
  expect(screen.queryByLabelText('Package progress summary')).not.toBeInTheDocument()
  expect(screen.queryByText('Unassigned Historical Records')).not.toBeInTheDocument()
  const past = screen.getByRole('heading', { name: 'Past Progress' }).closest('.panel')
  const old = within(past).getByRole('button', { name: /01.01.2026/ })
  expect(old).toHaveAttribute('aria-expanded', 'false')
  fireEvent.click(old)
  expect(current.querySelector('.package-purchase-toggle')).toHaveAttribute('aria-expanded', 'false')
  expect(old).toHaveAttribute('aria-expanded', 'true')
  expect(screen.getByRole('button', { name: 'Show Row progress chart' })).toHaveTextContent('15 kg')
  expect(screen.queryByLabelText('Package progress summary')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /download|history/i })).not.toBeInTheDocument()
  expect(history).not.toHaveBeenCalled()
  const shareButton = screen.getByRole('button', { name: 'Share Progress Report PDF' })
  await waitFor(() => expect(shareButton).toBeEnabled())
  fireEvent.click(shareButton)
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1))
  expect(progressReportPdf.mock.calls.at(-1)[0].strengthProgress[0].points).toEqual([{ id: 'result-a-row', sessionId: 'a', packageId: 'old', date: '2026-03-01', load: 15, reps: 10, sets: 3 }])
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(share).toHaveBeenCalledTimes(1)
  expect(share.mock.calls[0][0].files[0]).toMatchObject({ type: 'application/pdf' })
  expect(save.mock.calls[0][0]).toMatchObject({ packageId: 'old', kind: 'pdf_share_opened' })
})

it('paginates past packages separately for both roles, excludes queued purchases and rejects an unavailable detail', () => {
  // Reproduce five History records: three current-purchase workouts and two past.
  const amanda = structuredClone(seed.clients[0])
  const completed = seed.sessions.filter(item => item.clientId === amanda.id && item.status === 'completed')
  const history = [...completed, ...['2026-08-03', '2026-08-10'].map((date, index) => ({ ...completed[0],
    id: `past-amanda-${index}`, packageId: amanda.packageHistory[0].id, date }))]
  amanda.strengthProgress = amanda.strengthProgress.map(exercise => ({ ...exercise, points: exercise.points.slice(-1) }))
  render(<ClientProfilePage client={amanda} user={owner} trainer={seed.trainers[0]} trainers={seed.trainers}
    sessions={history} policy={seed.settings} today="2026-09-09" />, { wrapper: Wrapper })
  fireEvent.click(screen.getByRole('button', { name: 'Session History', exact: true }))
  expect(within(screen.getByLabelText('Session History')).getAllByRole('article')).toHaveLength(5)
  expect(screen.getByLabelText('Session History')).not.toHaveTextContent('Package started')
  for (const row of within(screen.getByLabelText('Session History')).getAllByRole('article')) {
    const view = within(row).getByRole('button', { name: 'View', exact: true })
    expect(['Completed', 'Not completed']).toContain(view.previousElementSibling.textContent)
  }
  expect(screen.queryByLabelText('Session History summary')).not.toBeInTheDocument()
  cleanup()
  const progress = { client: amanda, sessions: history, packageId: amanda.package.id }
  const chart = render(<PackageProgress {...progress} user={owner} />)
  expect(screen.queryByLabelText('Package progress summary')).not.toBeInTheDocument()
  const rows = document.querySelectorAll('.strength-progress-row')
  expect(rows).toHaveLength(6)
  for (const row of rows) expect(row.children[3]).toHaveTextContent(/^3$/)
  expect(screen.getByRole('button', { name: 'Share Progress Report PDF' })).toBeInTheDocument()
  chart.rerender(<PackageProgress {...progress} user={{ role: 'trainer', trainerId: 'cover' }} />)
  expect(screen.queryByRole('button', { name: 'Share Progress Report PDF' })).not.toBeInTheDocument()
  expect(document.querySelectorAll('.strength-progress-row')).toHaveLength(6)
  cleanup()

  const source = { ...seed.clients[0], packageHistory: Array.from({ length: 11 }, (_, index) => ({
    id: `past-${index}`, total: 12, used: 12, fullyUsedAt: `20${10 + index}-04-01T12:00:00Z`, startDate: `20${10 + index}-01-01`, endDate: `20${10 + index}-04-01`,
  })), additionalPackages: [
    { id: 'queued', name: 'Future purchase', startDate: '2027-01-01', endDate: '2027-04-01' },
    { id: 'stopped', name: 'Stopped purchase', total: 12, status: 'inactive', startDate: '2026-05-01', endDate: '2026-08-01' },
  ] }
  for (const user of [owner, seed.users.find(item => item.role === 'trainer')]) {
    const props = { client: source, user, today: '2026-09-09' }
    const view = render(<PackageProgress {...props} />)
    const past = screen.getByRole('heading', { name: 'Past Progress' }).closest('.panel')
    const current = screen.getByRole('heading', { name: 'Progress' }).closest('.panel')
    expect(past.querySelectorAll('[data-package-id]')).toHaveLength(10)
    expect(current.querySelectorAll('[data-package-id]')).toHaveLength(2)
    expect(current).toHaveTextContent('Inactive')
    expect(screen.queryByText('Future purchase')).not.toBeInTheDocument()
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
    fireEvent.click(within(past).getByRole('button', { name: 'Next' }))
    expect(past.querySelectorAll('[data-package-id]')).toHaveLength(1)
    const oldest = past.querySelector('[data-package-id="past-0"] button')
    fireEvent.click(oldest)
    expect(oldest).toHaveAttribute('aria-expanded', 'true')
    fireEvent.click(oldest)
    expect(oldest).toHaveAttribute('aria-expanded', 'false')
    view.rerender(<PackageProgress {...props} packageId="removed" />)
    expect(screen.getByText('This package is unavailable.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Share Progress Report PDF' })).not.toBeInTheDocument()
    cleanup()
  }
})

it('moves a fully used package into Past Progress only after Singapore midnight', () => {
  const client = { id: 'test-client', package: { id: 'test', name: 'Final session', startDate: '2026-06-01', endDate: '2026-10-01', total: 1, used: 1 } }
  const props = { client, user: owner, packageCreditTransactions: [{ packageId: 'test', amount: -1, createdAt: '2026-09-01T16:30:00Z' }] }
  const view = render(<PackageProgress {...props} today="2026-09-02" />)
  const panel = name => screen.getByRole('heading', { name }).closest('.panel')
  expect(panel('Progress')).toHaveTextContent('Final session')
  expect(panel('Past Progress')).toHaveTextContent('No past progress.')
  view.rerender(<PackageProgress {...props} today="2026-09-03" />)
  expect(panel('Progress')).toHaveTextContent('No current progress.')
  expect(panel('Past Progress')).toHaveTextContent('Final session')
})

it('filters and paginates client history and upcoming sessions independently with inclusive dates', () => {
  const client = seed.clients[0]
  const sessions = ['history', 'upcoming'].flatMap(kind => Array.from({ length: 22 }, (_, index) => ({
    id: `${kind}-${index}`, clientId: client.id, trainerId: client.trainerId, packageId: client.package.id,
    date: `2026-${kind === 'history' ? '08' : '10'}-${String(index + 1).padStart(2, '0')}`, from: '18:00', to: '19:00',
    sessionNumber: index + 1, packageTotal: 24, status: kind === 'history' ? (index % 2 ? 'completed' : 'planned') : (index % 2 ? 'planned' : 'not_planned'),
  })))
  // A cancelled booking and its replacement share a time. The API breaks ties by ascending ID.
  sessions.push({ ...sessions[21], id: 'cancelled-original', sessionNumber: 23, status: 'cancelled' })
  render(<ClientProfilePage client={client} user={owner} trainer={seed.trainers[0]} trainers={seed.trainers}
    sessions={sessions} policy={seed.settings} today="2026-09-09" />, { wrapper: Wrapper })
  fireEvent.click(screen.getByRole('button', { name: 'Session History', exact: true }))
  const latest = within(screen.getByLabelText('Session History')).getAllByRole('article')
  expect(latest[0]).toHaveTextContent('Cancelled')
  expect(latest[1]).toHaveTextContent('Completed')
  const filters = screen.getByRole('button', { name: 'List filters' })
  expect(filters).toHaveAttribute('aria-expanded', 'false')
  expect(screen.getByLabelText('Session History from')).not.toBeVisible()
  fireEvent.click(filters)
  expect(screen.getByLabelText('Session History from')).toBeVisible()
  expect(screen.getByText('Start date')).toHaveClass('date-filter-hint')
  expect(screen.getByText('End date')).toHaveClass('date-filter-hint')
  expect(screen.getByLabelText('Session History from').closest('.date-filter-control')).not.toBeNull()
  fireEvent.change(screen.getByLabelText('Session History from'), { target: { value: '2026-08-05' } })
  fireEvent.change(screen.getByLabelText('Session History to'), { target: { value: '2026-08-18' } })
  expect(within(screen.getByLabelText('Session History')).getAllByRole('article')).toHaveLength(10)
  expect(screen.getByLabelText('Session History')).toHaveTextContent('18/08/2026')
  expect(within(screen.getByLabelText('Session History')).getAllByText('Completed', { exact: true })).toHaveLength(5)
  expect(within(screen.getByLabelText('Session History')).getAllByText('Not completed', { exact: true })).toHaveLength(5)
  expect(screen.getByLabelText('Session History')).not.toHaveTextContent('Package started')
  for (const row of within(screen.getByLabelText('Session History')).getAllByRole('article')) {
    const view = within(row).getByRole('button', { name: 'View', exact: true })
    expect(['Completed', 'Not completed']).toContain(view.previousElementSibling.textContent)
  }
  expect(screen.queryByLabelText('Session History summary')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Next' }))
  expect(within(screen.getByLabelText('Session History')).getAllByRole('article')).toHaveLength(4)
  expect(screen.getByLabelText('Session History')).toHaveTextContent('05/08/2026')
  fireEvent.click(screen.getByRole('button', { name: 'Upcoming Sessions', exact: true }))
  const upcomingFilters = screen.getByRole('button', { name: 'List filters' })
  if (upcomingFilters.getAttribute('aria-expanded') === 'false') fireEvent.click(upcomingFilters)
  expect(screen.getByLabelText('Upcoming Sessions from')).toBeVisible()
  expect(screen.getByText('Start date')).toHaveClass('date-filter-hint')
  expect(screen.getByText('End date')).toHaveClass('date-filter-hint')
  expect(screen.getByLabelText('Upcoming Sessions from')).toHaveValue('')
  expect(within(screen.getByLabelText('Upcoming Sessions')).getAllByText('Planned', { exact: true })).toHaveLength(5)
  expect(within(screen.getByLabelText('Upcoming Sessions')).getAllByText('Not planned', { exact: true })).toHaveLength(5)
  expect(screen.getByLabelText('Upcoming Sessions')).not.toHaveTextContent('Package started')
  for (const row of within(screen.getByLabelText('Upcoming Sessions')).getAllByRole('article')) {
    const view = within(row).getByRole('button', { name: 'View', exact: true })
    expect(['Planned', 'Not planned']).toContain(view.previousElementSibling.textContent)
  }
  expect(within(screen.getByLabelText('Upcoming Sessions')).getAllByRole('article')).toHaveLength(10)
  fireEvent.change(screen.getByLabelText('Upcoming Sessions from'), { target: { value: '2026-10-12' } })
  fireEvent.change(screen.getByLabelText('Upcoming Sessions to'), { target: { value: '2026-10-12' } })
  expect(within(screen.getByLabelText('Upcoming Sessions')).getAllByRole('article')).toHaveLength(1)
  fireEvent.click(screen.getByRole('button', { name: 'Session History', exact: true }))
  expect(screen.getByLabelText('Session History from')).toHaveValue('05/08/2026')
  expect(screen.getByLabelText('List pages')).toHaveTextContent('Page 2 of 2')
  fireEvent.change(screen.getByLabelText('Session History from'), { target: { value: '2026-08-18' } })
  expect(within(screen.getByLabelText('Session History')).getAllByRole('article')).toHaveLength(1)
})

it('shows each purchase with dates and status and expands only one package', () => {
  const exhausted = { total: 12, used: 12, status: 'active', fullyUsedAt: '2026-09-09T15:59:59Z' }
  expect(isPastPurchase(exhausted, '2026-09-09')).toBe(false)
  expect(isPastPurchase(exhausted, '2026-09-10')).toBe(true)
  expect(isPastPurchase({ ...exhausted, fullyUsedAt: '2026-09-09T16:00:00Z' }, '2026-09-10')).toBe(false)
  expect(isPastPurchase({ ...exhausted, used: 11, endDate: '2020-01-01' }, '2026-09-10')).toBe(false)
  expect(isPastPurchase({ ...exhausted, status: 'inactive' }, '2026-09-10')).toBe(false)
  expect(isPastPurchase({ ...exhausted, fullyUsedAt: null }, '2026-09-10')).toBe(false)
  const source = seed.clients[0]
  const extra = { ...source.package, id: 'additional', name: 'Extra purchase', status: 'active' }
  for (const additionalPackages of [undefined, [], [{ ...extra, status: 'inactive' }], [extra]]) {
    render(<ClientProfilePage client={{ ...source, additionalPackages }} user={owner} trainer={seed.trainers[0]}
      trainers={seed.trainers} sessions={seed.sessions} policy={seed.settings} packages={seed.packages} today="2026-09-09" />, { wrapper: Wrapper })
    fireEvent.click(screen.getByRole('button', { name: 'Package', exact: true }))
    expect(screen.getByRole('heading', { name: 'Packages', exact: true })).toBeInTheDocument()
    const toggles = screen.getAllByRole('button').filter(button => button.hasAttribute('aria-expanded') && button.classList.contains('package-purchase-toggle'))
    expect(toggles).toHaveLength(1 + (additionalPackages?.length ?? 0) + (source.packageHistory?.length ?? 0))
    expect(toggles[0]).toHaveAttribute('aria-expanded', 'true')
    if (additionalPackages?.length) {
      fireEvent.click(toggles[1])
      expect(toggles[1]).toHaveAttribute('aria-expanded', 'true')
      expect(toggles[0]).toHaveAttribute('aria-expanded', 'false')
      expect(toggles[1]).toHaveTextContent('Extra purchase')
      expect(toggles[1]).toHaveTextContent(additionalPackages[0].status === 'inactive' ? 'Inactive' : 'Active')
      expect(screen.getAllByRole('progressbar')).toHaveLength(1)
    }
    cleanup()
  }
})

it.each(['owner', 'trainer', 'read-only'])('package reactivation controls respect %s access and cancellation', async mode => {
  const client = structuredClone(seed.clients[0])
  client.package.status = 'inactive'; client.package.deactivationReason = 'package'
  const onReactivatePackage = vi.fn()
  render(<ClientProfilePage client={client} clients={[client]} user={mode === 'trainer' ? seed.users.find(item => item.role === 'trainer') : owner}
    readOnly={mode === 'read-only'} trainer={seed.trainers[0]} trainers={seed.trainers} sessions={[]} policy={seed.settings}
    packages={seed.packages} today="2026-09-09" onReactivatePackage={onReactivatePackage} />, { wrapper: Wrapper })
  fireEvent.click(screen.getByRole('button', { name: 'Package', exact: true }))
  const button = screen.queryByRole('button', { name: 'Reactivate Package', exact: true })
  if (mode !== 'owner') { expect(button).not.toBeInTheDocument(); return }
  fireEvent.click(button)
  const dialog = screen.getByRole('dialog', { name: 'Reactivate Package?', exact: true })
  expect(dialog).not.toHaveTextContent('cannot be undone')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel', exact: true }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(onReactivatePackage).not.toHaveBeenCalled()
})

it('prefills steps two to five, retains the saved schedule and submits once after review', async () => {
  const current = seed.clients[0]
  const client = { ...current, package: { ...current.package, sessionsPerWeek: 2 }, fixedWeeklySchedule: [
    ...current.fixedWeeklySchedule, { id: 'saved-short-slot', day: 'Tuesday', from: '18:00', to: '18:30' },
  ] }
  const onSave = vi.fn().mockResolvedValue(), onClose = vi.fn()
  render(<RenewPackageDialog client={client} trainers={seed.trainers} sessions={seed.sessions} packages={seed.packages}
    policy={seed.settings} today="2026-09-09" onSave={onSave} onClose={onClose} />, { wrapper: Wrapper })
  expect(screen.getByLabelText('Available from')).toHaveValue('14/09/2026')
  expect(screen.getByLabelText('Available from')).toHaveAttribute('min', '2026-09-10')
  fireEvent.change(screen.getByLabelText('Available from'), { target: { value: '2026-11-16' } })
  expect(screen.queryByLabelText('Client name')).not.toBeInTheDocument()
  expect(screen.queryByLabelText('Matched trainer')).not.toBeInTheDocument()
  fireEvent.change(screen.getByLabelText('PT Package'), { target: { value: 'package-24' } })
  fireEvent.click(screen.getByRole('button', { name: 'Continue to Client Availability' }))
  expect(screen.getByLabelText('Client availability blocks')).toHaveTextContent('Monday')
  expect(screen.getByLabelText('Session length (minutes)')).toHaveDisplayValue('')
  expect(screen.getByLabelText('Session length (minutes)')).toHaveAttribute('placeholder', 'Use saved lengths')
  fireEvent.click(screen.getByRole('button', { name: 'Continue to Trainer Matching' }))
  expect(screen.getByLabelText('Matched trainer')).toHaveValue(client.trainerId)
  expect(screen.getByLabelText('Fixed Weekly Schedule')).toHaveTextContent('18:00–19:00')
  expect(screen.getByLabelText('Fixed Weekly Schedule')).toHaveTextContent('18:00–18:30')
  fireEvent.click(screen.getByRole('button', { name: 'Continue to Review & Confirm' }))
  fireEvent.click(screen.getByRole('button', { name: 'Add Package', exact: true }))
  const confirm = await screen.findByRole('dialog', { name: `Add package for ${client.name}?` })
  expect(onSave).not.toHaveBeenCalled()
  expect(confirm).toHaveTextContent('24 sessions')
  fireEvent.click(within(confirm).getByRole('button', { name: 'Confirm', description: 'Add Package', exact: true }))
  await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1))
  expect(onSave.mock.calls[0][0]).toMatchObject({ packageId: 'package-24', packageVersion: 1,
    expectedPackageId: client.package.id, expectedSchedule: client.fixedWeeklySchedule, expectedTrainerId: client.trainerId, trainerId: client.trainerId, fixedWeeklySchedule: client.fixedWeeklySchedule })
  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
})

it('retains the renewal draft after a service rejection and guards cancellation of unsaved changes', async () => {
  const client = seed.clients[0], onClose = vi.fn()
  render(<RenewPackageDialog client={client} trainers={seed.trainers} sessions={seed.sessions} packages={seed.packages}
    policy={seed.settings} today="2026-09-09" onSave={vi.fn().mockRejectedValue(new Error('The renewal conflicts with another session.'))} onClose={onClose} />, { wrapper: Wrapper })
  fireEvent.change(screen.getByLabelText('Available from'), { target: { value: '2026-11-23' } })
  fireEvent.click(screen.getByRole('button', { name: 'Continue to Client Availability' }))
  expect(screen.getByLabelText('Client availability blocks')).toHaveTextContent('Monday')
  fireEvent.click(screen.getByRole('button', { name: 'Continue to Trainer Matching' }))
  expect(screen.getByLabelText('Matched trainer')).toHaveValue(client.trainerId)
  expect(screen.getByLabelText('Fixed Weekly Schedule')).toHaveTextContent('18:00–19:00')
  fireEvent.click(screen.getByRole('button', { name: 'Continue to Review & Confirm' }))
  fireEvent.click(screen.getByRole('button', { name: 'Add Package', exact: true }))
  const confirm = await screen.findByRole('dialog', { name: `Add package for ${client.name}?` })
  fireEvent.click(within(confirm).getByRole('button', { name: 'Confirm', description: 'Add Package', exact: true }))
  await screen.findByText('The renewal conflicts with another session.')
  fireEvent.click(screen.getByRole('button', { name: 'Edit Package Details' }))
  expect(screen.getByLabelText('Available from')).toHaveValue('23/11/2026')
  fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }))
  const leave = await screen.findByRole('dialog', { name: 'Leave without saving?' })
  expect(onClose).not.toHaveBeenCalled()
  fireEvent.click(within(leave).getByRole('button', { name: 'Leave' }))
  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
})

it('gives both roles read-only inactive profiles and reserves reactivation for the owner', () => {
  for (const user of [owner, seed.users.find(item => item.role === 'trainer')]) {
    const client = { ...seed.clients[0], status: 'inactive' }
    render(<ClientProfilePage client={client} user={user} trainer={seed.trainers[0]} trainers={seed.trainers}
      sessions={seed.sessions} policy={seed.settings} packages={seed.packages} today="2026-09-09" />, { wrapper: Wrapper })
    expect(screen.queryByRole('button', { name: 'Edit', exact: true })).not.toBeInTheDocument()
    expect(screen.queryAllByRole('button', { name: 'Reactivate Client' })).toHaveLength(user.role === 'owner' ? 1 : 0)
    fireEvent.click(screen.getByRole('button', { name: 'Package', exact: true }))
    expect(screen.queryByRole('button', { name: 'Add Package' })).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Packages', exact: true })).toBeVisible()
    cleanup()
  }
})

it('lets the owner edit prefilled availability and trainer in the shared package wizard', async () => {
  const client = seed.clients[0], onSave = vi.fn().mockResolvedValue(client)
  render(<RenewPackageDialog client={client} trainers={seed.trainers} sessions={seed.sessions} packages={seed.packages}
    policy={seed.settings} today="2026-09-09" onSave={onSave} onClose={vi.fn()} />, { wrapper: Wrapper })
  fireEvent.change(screen.getByLabelText('Available from'), { target: { value: '2026-11-16' } })
  fireEvent.click(screen.getByRole('button', { name: 'Continue to Client Availability' }))
  expect(screen.getByLabelText('Session length (minutes)')).toHaveValue(60)
  expect(screen.queryByRole('button', { name: 'Reset Availability' })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Remove Monday 18:00–19:00' }))
  fireEvent.change(screen.getByLabelText('Session length (minutes)'), { target: { value: '45' } })
  const trainer = seed.trainers.find(item => item.id !== client.trainerId && item.status === 'active' && item.availability.Monday?.length)
  const [from, to] = trainer.availability.Monday[0]
  fireEvent.click(screen.getByRole('button', { name: 'Monday', exact: true }))
  fireEvent.change(screen.getByLabelText('Availability from'), { target: { value: from } })
  fireEvent.change(screen.getByLabelText('Availability to'), { target: { value: to } })
  fireEvent.click(screen.getByRole('button', { name: 'Add Time' }))
  fireEvent.click(screen.getByRole('button', { name: 'Continue to Trainer Matching' }))
  fireEvent.change(screen.getByLabelText('Matched trainer'), { target: { value: trainer.id } })
  fireEvent.click(screen.getByRole('button', { name: 'Continue to Review & Confirm' }))
  expect(screen.getByLabelText('Form summary')).toHaveTextContent(trainer.name)
  fireEvent.click(screen.getByRole('button', { name: 'Add Package', exact: true }))
  fireEvent.click(within(await screen.findByRole('dialog', { name: `Add package for ${client.name}?` })).getByRole('button', { name: 'Confirm', description: 'Add Package' }))
  await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1))
  expect(onSave.mock.calls[0][0]).toMatchObject({ trainerId: trainer.id,
    clientPreferences: [{ days: ['Monday'], from: '18:00', to: '21:00' }],
    fixedWeeklySchedule: [{ day: 'Monday', from: '18:00', to: '18:45' }] })
})

it('matches a replacement trainer to their own available time when the saved renewal slot is unavailable', async () => {
  const client = { ...seed.clients[0], genderPreference: 'No gender preference',
    clientPreferences: [{ id: 'window', days: ['Monday'], from: '18:00', to: '21:00' }] }
  const replacement = { ...seed.trainers[1], availability: { Monday: [['19:15', '21:00']] } }
  const trainers = [{ ...seed.trainers[0], availability: {} }, replacement]
  render(<RenewPackageDialog client={client} trainers={trainers} sessions={[]} packages={seed.packages}
    policy={seed.settings} today="2026-09-09" onSave={vi.fn()} onClose={vi.fn()} />, { wrapper: Wrapper })
  fireEvent.click(screen.getByRole('button', { name: 'Continue to Client Availability' }))
  fireEvent.click(screen.getByRole('button', { name: 'Continue to Trainer Matching' }))
  expect(screen.getByLabelText('Matched trainer')).toHaveValue(replacement.id)
  expect(screen.getByLabelText('Fixed Weekly Schedule')).toHaveTextContent('19:15–20:15')
  fireEvent.click(screen.getByRole('button', { name: 'Continue to Review & Confirm' }))
  expect(screen.getByLabelText('Form summary')).toHaveTextContent('19:15–20:15')
  expect(client.fixedWeeklySchedule[0]).toMatchObject({ day: 'Monday', from: '18:00', to: '19:00' })
})

it('offers a combined deactivation and Undo only while a session qualifies for deletion', async () => {
  const client = seed.clients[0]
  const onDeactivate = vi.fn().mockResolvedValue(client)
  const page = sessions => <ClientProfilePage client={client} user={owner} trainers={seed.trainers} sessions={sessions}
    policy={seed.settings} packages={seed.packages} today="2026-09-09" onDeactivatePackage={onDeactivate} />
  const session = { id: 'upcoming', packageId: client.package.id, clientId: client.id, date: '2099-09-09', from: '18:00', to: '19:00', status: 'planned' }
  const view = render(page([session]), { wrapper: Wrapper })
  fireEvent.click(screen.getByRole('button', { name: 'Package', exact: true }))
  fireEvent.click(screen.getByRole('button', { name: 'Deactivate Package' }))
  const dialog = screen.getByRole('dialog', { name: 'Deactivate Package?' })
  fireEvent.click(within(dialog).getByRole('checkbox', { name: /Delete upcoming sessions too/ }))
  view.rerender(page([]))
  expect(within(dialog).queryByRole('checkbox')).toBeNull()
  expect(dialog).not.toHaveTextContent('Undo')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Deactivate Package' }))
  await waitFor(() => expect(onDeactivate).toHaveBeenCalledExactlyOnceWith({ packageId: client.package.id, deleteUpcomingSessions: false }))
})

it('blocks an open deletion when its last upcoming session no longer qualifies', () => {
  const client = { ...seed.clients[0], package: { ...seed.clients[0].package, status: 'inactive' } }
  const onDelete = vi.fn()
  const page = sessions => <ClientProfilePage client={client} user={owner} trainers={seed.trainers} sessions={sessions}
    policy={seed.settings} packages={seed.packages} today="2026-09-09" onDeletePackageSessions={onDelete} />
  const session = { id: 'upcoming', packageId: client.package.id, clientId: client.id, date: '2099-09-09', from: '18:00', to: '19:00', status: 'planned' }
  const view = render(page([session]), { wrapper: Wrapper })
  fireEvent.click(screen.getByRole('button', { name: 'Package', exact: true }))
  fireEvent.click(screen.getByRole('button', { name: 'Delete Upcoming Sessions (1)' }))
  const dialog = screen.getByRole('dialog', { name: 'Delete Upcoming Package Sessions?' })
  const confirm = within(dialog).getByRole('button', { name: 'Delete Sessions' })
  expect(confirm).toBeEnabled()
  view.rerender(page([]))
  expect(confirm).toBeDisabled()
  expect(dialog).toHaveTextContent('No upcoming sessions are eligible')
  expect(dialog).not.toHaveTextContent('Undo')
  fireEvent.click(confirm)
  expect(onDelete).not.toHaveBeenCalled()
})

it('offers late session cleanup to the owner on an inactive client and shows its timestamped history', async () => {
  const client = { ...seed.clients[0], status: 'inactive', package: { ...seed.clients[0].package, status: 'inactive',
    deactivatedAt: '2026-09-09T04:00:00Z', deactivatedBy: owner,
    sessionDeletionHistory: [{ at: '2026-09-09T05:00:00Z', by: owner, sessionIds: ['removed'] }] } }
  const onDelete = vi.fn().mockResolvedValue(client)
  const sessions = [{ id: 'future', packageId: client.package.id, clientId: client.id, date: '2099-09-09', from: '18:00', to: '19:00', status: 'planned' }]
  for (const user of [owner, seed.users.find(item => item.role === 'trainer')]) {
    render(<ClientProfilePage client={client} user={user} trainer={seed.trainers[0]} trainers={seed.trainers}
      sessions={sessions} policy={seed.settings} packages={seed.packages} today="2026-09-09" onDeletePackageSessions={onDelete} />, { wrapper: Wrapper })
    fireEvent.click(screen.getByRole('button', { name: 'Package', exact: true }))
    expect(screen.getByText(/1 upcoming session deleted/)).toHaveTextContent(owner.name)
    if (user.role === 'owner') {
      fireEvent.click(screen.getByRole('button', { name: 'Delete Upcoming Sessions (1)' }))
      const dialog = screen.getByRole('dialog', { name: 'Delete Upcoming Package Sessions?' })
      expect(dialog).toHaveTextContent('Delete 1 unacknowledged upcoming session from')
      expect(onDelete).not.toHaveBeenCalled()
      fireEvent.click(within(dialog).getByRole('button', { name: 'Delete Sessions' }))
      await waitFor(() => expect(onDelete).toHaveBeenCalledWith({ packageId: client.package.id }))
    } else expect(screen.queryByRole('button', { name: /Delete Upcoming Sessions/ })).not.toBeInTheDocument()
    cleanup()
  }
})

it('prefills a legacy 24-session purchase and keeps unavailable templates unselected for explicit review', () => {
  const client = seed.clients.find(item => item.package.total === 24)
  const renderPackage = packages => render(<RenewPackageDialog client={client} trainers={seed.trainers} sessions={seed.sessions}
    packages={packages} policy={seed.settings} today="2026-09-09" onSave={vi.fn()} onClose={vi.fn()} />, { wrapper: Wrapper })
  renderPackage(seed.packages)
  expect(screen.getByLabelText('PT Package')).toHaveValue('package-24')
  expect(screen.getByLabelText('Weekly frequency')).toHaveValue(String(client.package.sessionsPerWeek))
  expect(screen.queryByLabelText('Trainer preference')).toBeNull()
  cleanup()
  renderPackage(seed.packages.filter(item => item.total !== 24))
  expect(screen.getByLabelText('PT Package')).toHaveValue('')
  fireEvent.click(screen.getByRole('button', { name: 'Continue to Client Availability' }))
  expect(screen.getByRole('alert')).toHaveTextContent('Choose an active PT package.')
})

it('reviews a permanent reassignment before saving the selected trainer and original assignment snapshot once', async () => {
  const client = seed.clients[0], onSave = vi.fn().mockResolvedValue(client), onClose = vi.fn()
  render(<ReassignTrainerDialog client={client} trainers={seed.trainers} sessions={seed.sessions} timeZone={seed.settings.timeZone}
    onSave={onSave} onClose={onClose} />, { wrapper: Wrapper })
  expect(screen.getByRole('button', { name: 'Review Reassignment' })).toBeDisabled()
  expect(screen.getByRole('option', { name: 'Priya Nair — Unavailable' })).toBeDisabled()
  expect(screen.getByText(/Priya Nair:.*Monday, 18:00–19:00/)).toBeVisible()
  fireEvent.change(screen.getByLabelText('New trainer'), { target: { value: 't2' } })
  fireEvent.click(screen.getByRole('button', { name: 'Review Reassignment' }))
  const confirm = await screen.findByRole('dialog', { name: 'Reassign trainer for Amanda Lim?' })
  expect(confirm).toHaveTextContent('selected package')
  expect(onSave).not.toHaveBeenCalled()
  fireEvent.click(within(confirm).getByRole('button', { name: 'Confirm', description: 'Reassign Trainer', exact: true }))
  await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1))
  expect(onSave.mock.calls[0][0]).toMatchObject({ trainerId: 't2', expected: { trainerId: 't1', fixedWeeklySchedule: client.fixedWeeklySchedule } })
  expect(onSave.mock.calls[0][0].requestId).toBeTruthy()
  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
})

it('keeps reassignment selection after cancelled confirmation and a failed save', async () => {
  const onSave = vi.fn().mockRejectedValue(new Error('The selected trainer has a booking conflict.')), onClose = vi.fn()
  render(<ReassignTrainerDialog client={seed.clients[0]} trainers={seed.trainers} sessions={seed.sessions} timeZone={seed.settings.timeZone}
    onSave={onSave} onClose={onClose} />, { wrapper: Wrapper })
  fireEvent.change(screen.getByLabelText('New trainer'), { target: { value: 't2' } })
  fireEvent.click(screen.getByRole('button', { name: 'Review Reassignment' }))
  let confirm = await screen.findByRole('dialog', { name: 'Reassign trainer for Amanda Lim?' })
  fireEvent.click(within(confirm).getByRole('button', { name: 'Cancel', exact: true }))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Review Reassignment' })).toBeEnabled())
  expect(onSave).not.toHaveBeenCalled()
  expect(screen.getByLabelText('New trainer')).toHaveValue('t2')
  fireEvent.click(screen.getByRole('button', { name: 'Review Reassignment' }))
  confirm = await screen.findByRole('dialog', { name: 'Reassign trainer for Amanda Lim?' })
  fireEvent.click(within(confirm).getByRole('button', { name: 'Confirm', description: 'Reassign Trainer', exact: true }))
  expect(await screen.findByRole('alert')).toHaveTextContent('booking conflict')
  expect(screen.getByLabelText('New trainer')).toHaveValue('t2')
  expect(onClose).not.toHaveBeenCalled()
})

it.each([true, false])('API renewal keeps the reviewed trainer and exact saved slots while remote matching loads (client changed %s)', async changed => {
  const client = { ...seed.clients[0], version: 7 }
  const trainers = seed.trainers.map(t => ({ ...t, version: 1 }))
  const reviewed = { id: client.id, version: 7, name: client.name, trainerId: client.trainerId, genderPreference: client.genderPreference,
    expected: 'a'.repeat(64), minimumStartDate: '2026-11-15', package: client.package, fixedWeeklySchedule: client.fixedWeeklySchedule,
    clientPreferences: [{ days: ['Monday'], from: '17:00', to: '20:00' }] }
  const preview = vi.fn(async query => {
    expect(query.trainerId).toBe(client.trainerId)
    expect(query.fixedWeeklySchedule).toEqual([{ day: 'Monday', from: '18:00', to: '19:00' }])
    return [{ trainerId: client.trainerId, trainerVersion: 1, matches: 1, total: 1, schedule: [{ day: 'Monday', from: '18:00', to: '19:00' }] }]
  })
  const onSave = vi.fn().mockResolvedValue({ id: client.id }), onClose = vi.fn(), saved = vi.fn()
  const renewal = (checking, current = client) => <ClientReview value={current}><CreationReturn value={{ reveal: saved }}><RenewPackageDialog saveDisabled={checking} client={client} trainers={trainers} sessions={[]} packages={seed.packages} policy={seed.settings} today="2026-09-09"
    onSave={onSave} onClose={onClose} renewalWorkflow={{ review: async () => reviewed, preview }} /></CreationReturn></ClientReview>
  const { rerender } = render(renewal(false), { wrapper: Wrapper })
  await waitFor(() => expect(screen.getByLabelText('Available from')).toHaveValue('16/11/2026'))
  fireEvent.click(await screen.findByRole('button', { name: 'Continue to Client Availability' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Continue to Trainer Matching' }))
  await waitFor(() => expect(screen.getByLabelText('Matched trainer')).toHaveValue(client.trainerId))
  expect(screen.getByLabelText('Fixed Weekly Schedule')).toHaveTextContent('18:00–19:00')
  const repeated = Promise.withResolvers()
  preview.mockReturnValueOnce(repeated.promise)
  fireEvent.click(screen.getByRole('button', { name: 'Back to Client Availability' }))
  fireEvent.click(screen.getByRole('button', { name: 'Continue to Trainer Matching' }))
  expect(screen.getByText('Checking trainer availability…')).toBeInTheDocument()
  expect(screen.getByLabelText('Matched trainer')).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Continue to Review & Confirm' })).toBeDisabled()
  expect(onSave).not.toHaveBeenCalled()
  expect(preview.mock.calls[1]).toEqual(preview.mock.calls[0])
  await act(async () => repeated.resolve(await preview.mock.results[0].value))
  expect(screen.getByLabelText('Matched trainer')).toHaveValue(client.trainerId)
  fireEvent.click(await screen.findByRole('button', { name: 'Continue to Review & Confirm' }))
  await waitFor(() => expect(screen.queryByText('Checking trainer availability…')).not.toBeInTheDocument())
  expect(preview).toHaveBeenCalledTimes(2)
  fireEvent.click(await screen.findByRole('button', { name: 'Add Package', exact: true }))
  const confirm = await screen.findByRole('dialog', { name: `Add package for ${client.name}?` })
  const decision = within(confirm).getByRole('button', { name: 'Confirm', description: 'Add Package', exact: true })
  rerender(renewal(true))
  expect(confirm).toBeVisible()
  expect(decision).toBeDisabled()
  expect(within(confirm).getByRole('button', { name: 'Cancel' })).toBeEnabled()
  if (changed) {
    rerender(renewal(false, { ...client, version: 8 }))
    expect(onClose).toHaveBeenCalledOnce()
    expect(onSave).not.toHaveBeenCalled()
    return
  }
  rerender(renewal(false))
  expect(decision).toBeEnabled()
  expect(onSave).not.toHaveBeenCalled()
  fireEvent.click(decision)
  await waitFor(() => expect(saved).toHaveBeenCalledTimes(1))
  expect(onClose).toHaveBeenCalledTimes(1)
  expect(onSave.mock.calls[0][0]).toMatchObject({ renewalExpected: reviewed.expected, expectedVersion: 7, trainerId: client.trainerId,
    fixedWeeklySchedule: [{ day: 'Monday', from: '18:00', to: '19:00' }] })
})

it('API renewal review failures provide an explicit retry without opening a fabricated draft', async () => {
  const review = vi.fn().mockRejectedValue(new Error('Review service unavailable'))
  render(<RenewPackageDialog client={seed.clients[0]} trainers={seed.trainers} sessions={[]} packages={seed.packages} policy={seed.settings} today="2026-09-09"
    onSave={vi.fn()} onClose={vi.fn()} renewalWorkflow={{ review }} />, { wrapper: Wrapper })
  await screen.findByText('Loading available from…')
  await act(async () => {})
  expect(screen.queryByText('Waiting for content…')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /Retry/ })).not.toBeInTheDocument()
  expect(screen.getByLabelText('Available from')).toBeDisabled()
  expect(screen.getByLabelText('Available from')).toHaveValue('')
  window.dispatchEvent(new CustomEvent('fitfinity:navigation', { detail: { path: location.hash } }))
  await waitFor(() => expect(review).toHaveBeenCalledTimes(2))
})


it('API package reactivation retains its reviewed confirmation when background purchase versions change', async () => {
  const client = { ...structuredClone(seed.clients[0]), status: 'active', additionalPackages: [], packageHistory: [] }
  client.package = { ...client.package, id: 'retained-purchase', version: 1, status: 'inactive' }
  const reviewed = { id: client.id, name: client.name, version: 1, expected: 'a'.repeat(64), packageId: client.package.id, purchaseIds: [client.package.id], rows: [], packageError: null }
  const workflow = { review: vi.fn().mockResolvedValue({ reviewed, dates: {}, uncertain: false }), preview: vi.fn(), save: vi.fn().mockRejectedValue(Object.assign(new Error('Review changed'), { status: 409 })), saved: vi.fn() }
  const props = { tab: 'package', user: owner, client, clients: [client], trainers: seed.trainers, sessions: [], packages: seed.packages, policy: seed.settings, today: '2026-09-09', readOnly: true, packageReactivationWorkflow: () => workflow }
  const { rerender } = render(<ClientProfileTabs {...props} />, { wrapper: Wrapper })
  fireEvent.click(screen.getByRole('button', { name: 'Reactivate Package', exact: true }))
  await screen.findByRole('dialog', { name: 'Reactivate Package?' })
  rerender(<ClientProfileTabs {...props} client={{ ...client, version: 2, package: { ...client.package, version: 2 } }} />)
  const dialog = screen.getByRole('dialog', { name: 'Reactivate Package?' })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Reactivate Package', exact: true }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Review changed')
  expect(workflow.save).toHaveBeenCalledWith({ id: client.id, reviewed, dates: {} })
  expect(workflow.saved).not.toHaveBeenCalled()
})

it('remote onboarding preserves an explicit non-default trainer when matching settles', async () => {
  const trainers = seed.trainers.slice(0, 2).map(t => ({ ...t, version: 1 }))
  const packageDraft = { clientName: 'Selected trainer', clientId: 'c1', packageId: 'package-12',
    startDate: '2027-06-07', sessionsPerWeek: 1, genderPreference: 'No gender preference', trainerId: '',
    clientPreferences: [{ id: 'client-preference-1', days: ['Monday'], from: '18:00', to: '19:00' }] }
  const preview = vi.fn(async () => trainers.map(trainer => ({ trainerId: trainer.id, trainerVersion: 1,
    matches: 1, total: 1, schedule: [{ day: 'Monday', from: '18:00', to: '19:00' }] })))
  render(<ClientOnboardingForm user={owner} packageDraft={packageDraft} packages={seed.packages}
    trainers={trainers} policy={seed.settings} previewMatches={preview} onCreate={vi.fn()} onCancel={vi.fn()} />, { wrapper: Wrapper })
  fireEvent.click(screen.getByRole('button', { name: 'Continue to Client Availability' }))
  fireEvent.click(screen.getByRole('button', { name: 'Continue to Trainer Matching' }))
  const select = await screen.findByRole('combobox', { name: 'Matched trainer' })
  await waitFor(() => expect(within(select).getByRole('option', { name: trainers[1].name })).toBeInTheDocument())
  fireEvent.change(select, { target: { value: trainers[1].id } })
  await waitFor(() => expect(select).toHaveValue(trainers[1].id))
  fireEvent.click(screen.getByRole('button', { name: 'Continue to Review & Confirm' }))
  expect(await screen.findByRole('heading', { name: 'Review & Confirm', exact: true })).toBeVisible()
  expect(screen.getByText(trainers[1].name, { exact: true })).toBeVisible()
})


it('shows started additional purchases in progress without exposing future-purchase reports', () => {
  const client = { ...structuredClone(seed.clients[0]), additionalPackages: [
    { id: 'parallel', name: 'Concurrent package', total: 12, used: 0, status: 'active', startDate: '2020-01-01', endDate: '2099-12-31' },
    { id: 'future', name: 'Future package', total: 12, used: 0, status: 'active', startDate: '2099-01-01', endDate: '2099-12-31' },
  ] }
  const view = render(<PackageProgress client={client} user={owner} today="2026-09-09" />)
  const row = screen.getByText('Concurrent package').closest('article')
  expect(row).toHaveTextContent('Active')
  expect(screen.queryByText('Future package')).not.toBeInTheDocument()
  fireEvent.click(within(row).getByRole('button'))
  expect(row).toHaveTextContent('0 / 12')
  view.rerender(<PackageProgress client={client} user={owner} today="2026-09-09" packageId="future" />)
  expect(screen.getByText('This package is unavailable.')).toBeInTheDocument()
})

it('blocks past and current business dates before package trainer matching', async () => {
  const previewMatches = vi.fn()
  const packageDraft = { clientName: 'Date check', clientId: 'c1', packageId: seed.packages[0].id,
    startDate: '', sessionsPerWeek: 1, clientPreferences: [], trainerId: '' }
  render(<ClientOnboardingForm packageDraft={packageDraft} today="2026-11-29" packages={seed.packages}
    policy={seed.settings} trainers={seed.trainers} previewMatches={previewMatches}
    onCreate={vi.fn()} onCancel={vi.fn()} onCreated={vi.fn()} />, { wrapper: Wrapper })
  const input = screen.getByLabelText('Available from')
  expect(input).toHaveAttribute('min', '2026-11-30')
  fireEvent.keyDown(input, { key: 'ArrowDown' })
  const calendar = screen.getByRole('dialog', { name: 'Available from calendar' })
  expect(within(calendar).getByRole('button', { name: '29/11/2026' })).toBeDisabled()
  expect(within(calendar).getByRole('button', { name: '28/11/2026' })).toBeDisabled()
  expect(within(calendar).getByRole('button', { name: '30/11/2026' })).toBeEnabled()
  fireEvent.click(within(calendar).getByRole('button', { name: 'Close', exact: true }))
  fireEvent.change(input, { target: { value: '2026-11-29' } })
  fireEvent.click(screen.getByRole('button', { name: 'Continue to Client Availability' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Choose 2026-11-30 or later.')
  expect(previewMatches).not.toHaveBeenCalled()
})


async function packageDraftBeforeMidnight(stage, initialPortal = null) {
  const trainer = { ...seed.trainers[0], version: 1 }
  const props = { packageDraft: { clientName: 'Date check', clientId: 'c1', packageId: seed.packages[0].id,
    startDate: '2026-11-30', sessionsPerWeek: 1, trainerId: '', genderPreference: 'No gender preference',
    clientPreferences: [{ id: 'client-preference-1', days: ['Monday'], from: '18:00', to: '19:00' }] },
    packages: seed.packages, policy: seed.settings, trainers: [trainer], user: owner,
    previewMatches: vi.fn(async () => [{ trainerId: trainer.id, trainerVersion: 1, matches: 1, total: 1,
      schedule: [{ day: 'Monday', from: '18:00', to: '19:00' }] }]),
    onCreate: vi.fn(), onCancel: vi.fn(), onCreated: vi.fn() }
  const form = (today, portal) => <PortalData value={portal}><ClientOnboardingForm {...props} today={today} /></PortalData>
  const view = render(form('2026-11-29', initialPortal), { wrapper: Wrapper })
  await waitFor(() => expect(screen.getByRole('button', { name: 'Continue to Client Availability' })).toBeEnabled())
  fireEvent.click(screen.getByRole('button', { name: 'Continue to Client Availability' }))
  expect(screen.getByRole('heading', { name: 'Client Availability' })).toBeVisible()
  if (stage !== 'availability') {
    fireEvent.click(screen.getByRole('button', { name: 'Continue to Trainer Matching' }))
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Matched trainer' })).toHaveValue(trainer.id))
  }
  if (stage === 'review' || stage === 'confirmation') {
    fireEvent.click(screen.getByRole('button', { name: 'Continue to Review & Confirm' }))
    expect(await screen.findByRole('heading', { name: 'Review & Confirm' })).toBeVisible()
  }
  if (stage === 'confirmation') {
    fireEvent.click(screen.getByRole('button', { name: 'Add Package' }))
    await screen.findByRole('dialog', { name: 'Add package for Date check?' })
  }
  return { ...props, advance: (portal = initialPortal) => view.rerender(form('2026-11-30', portal)),
    refresh: portal => view.rerender(form('2026-11-29', portal)) }
}

it.each(['review', 'confirmation'])('recovers a failed Trainer match during %s without reopening a decision', async stage => {
  let selected = { ...seed.packages[0], version: 2 }
  const readCataloguePage = vi.fn(async () => ({ items: [selected], pageCount: 1, currentPage: 1, total: 1 }))
  const portal = serverAt => ({ snapshot: { user: owner, capabilities: { readCaching: true }, serverAt }, services: { readCataloguePage } })
  const { refresh, onCreate, previewMatches } = await packageDraftBeforeMidnight(stage, portal('initial'))
  const matches = previewMatches.mock.calls.length
  selected = { ...selected, name: 'Edited offer', total: 17, version: 3 }
  previewMatches.mockRejectedValueOnce(Object.assign(new Error('Matching unavailable'), { status: 503 }))
  await act(async () => refresh(portal('return')))
  expect(previewMatches).toHaveBeenCalledTimes(matches + 1)
  expect(screen.queryByRole('dialog')).toBeNull()
  const summary = screen.getByLabelText('Form summary')
  expect(summary).not.toHaveTextContent(seed.trainers[0].name)
  const add = screen.getByRole('button', { name: 'Add Package' })
  fireEvent.click(add)
  await screen.findByText('Matching unavailable')
  await act(async () => window.dispatchEvent(new Event('online')))
  expect(previewMatches).toHaveBeenCalledTimes(matches + 2)
  expect(summary).toHaveTextContent('Edited offer')
  expect(summary).toHaveTextContent(seed.trainers[0].name)
  expect(screen.queryByText('Matching unavailable')).toBeNull()
  expect(screen.queryByRole('dialog')).toBeNull()
  fireEvent.click(add)
  await screen.findByRole('dialog', { name: 'Add package for Date check?' })
  expect(onCreate).not.toHaveBeenCalled()
})

it.each(['list', 'detail', 'both'])('recovers failed template reads during confirmation without repeating a save (%s)', async failure => {
  const offPage = failure !== 'list'
  const selected = { ...seed.packages[0], version: 2 }
  const alternative = { ...selected, id: 'alternative' }
  let unavailable = false
  const readCataloguePage = vi.fn(async ({ subject }) => {
    if (unavailable && (failure === 'both' || Boolean(subject) === offPage)) throw Object.assign(new Error('Template unavailable'), { status: 503 })
    return { items: [offPage && !subject ? alternative : selected], pageCount: 1, currentPage: 1, total: 1 }
  })
  const portal = serverAt => ({ snapshot: { user: owner, capabilities: { readCaching: true }, serverAt }, services: { readCataloguePage } })
  const { refresh, onCreate, previewMatches } = await packageDraftBeforeMidnight('confirmation', portal('initial'))
  const decision = screen.getByRole('button', { name: 'Confirm' })
  const summary = screen.getByLabelText('Form summary').textContent
  const matches = previewMatches.mock.calls.length
  unavailable = true
  await act(async () => refresh(portal('return')))
  expect(decision).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Cancel' })).toBeEnabled()
  expect(screen.getByLabelText('Form summary').textContent).toBe(summary)
  const reads = readCataloguePage.mock.calls.length
  unavailable = false
  await act(async () => window.dispatchEvent(new Event('online')))
  expect(readCataloguePage).toHaveBeenCalledTimes(reads + (failure === 'both' ? 2 : 1))
  expect(screen.getByRole('button', { name: 'Confirm' })).toBe(decision)
  expect(decision).toBeEnabled()
  expect(screen.getByLabelText('Form summary').textContent).toBe(summary)
  expect(previewMatches).toHaveBeenCalledTimes(matches)
  expect(onCreate).not.toHaveBeenCalled()
})

it.each([false, true])('keeps Confirm paused while the selected template is rechecked (off page %s)', async offPage => {
  const selected = { ...seed.packages[0], version: 2 }
  const alternative = { ...selected, id: 'replacement' }
  const page = row => ({ items: [row], pageCount: 1, currentPage: 1, total: 1 })
  let returning
  const readCataloguePage = vi.fn(async ({ subject }) => {
    if (returning && Boolean(subject) === offPage) return returning.promise
    return page(offPage && !subject ? alternative : selected)
  })
  const portal = serverAt => ({ snapshot: { user: owner, capabilities: { readCaching: true }, serverAt }, services: { readCataloguePage } })
  const { refresh, onCreate, previewMatches } = await packageDraftBeforeMidnight('confirmation', portal('initial'))
  const decision = screen.getByRole('button', { name: 'Confirm' })
  const summary = screen.getByLabelText('Form summary').textContent
  const matches = previewMatches.mock.calls.length
  for (const stage of ['same', 'changed']) {
    returning = Promise.withResolvers()
    await act(async () => refresh(portal(stage)))
    expect(decision).toBeVisible()
    expect(decision).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeEnabled()
    expect(screen.getByLabelText('Form summary').textContent).toBe(summary)
    expect(screen.queryByRole('alert')).toBeNull()
    fireEvent.click(decision)
    expect(onCreate).not.toHaveBeenCalled()
    await act(async () => returning.resolve(page(stage === 'same' ? selected : { ...selected, name: 'Edited offer', total: 17, version: 3 })))
    if (stage === 'same') {
      expect(decision).toBeEnabled()
      expect(previewMatches).toHaveBeenCalledTimes(matches)
    }
  }
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByRole('alert')).toHaveTextContent('The package details changed')
  expect(screen.getByLabelText('Form summary')).toHaveTextContent('Edited offer')
  expect(onCreate).not.toHaveBeenCalled()
})

it('keeps the reviewed terms when a template leaves the page after another refresh', async () => {
  const original = { ...seed.packages[0], version: 2, total: 12 }
  const updated = { ...original, version: 3, total: 17 }
  const page = row => ({ items: [row], pageCount: 1, currentPage: 1, total: 1 })
  const detail = Promise.withResolvers()
  let visible = original
  const readCataloguePage = vi.fn(async ({ subject }) => subject && visible.id !== original.id ? detail.promise : page(visible))
  const portal = serverAt => ({ snapshot: { user: owner, capabilities: { readCaching: true }, serverAt }, services: { readCataloguePage } })
  const { refresh, onCreate, previewMatches } = await packageDraftBeforeMidnight('review', portal('initial'))
  visible = updated
  await act(async () => refresh(portal('updated')))
  fireEvent.click(screen.getByRole('button', { name: 'Add Package' }))
  const confirm = await screen.findByRole('button', { name: 'Confirm' })
  const review = screen.getByLabelText('Form summary')
  const terms = review.textContent
  expect(terms).toContain('17 sessions')
  const matches = previewMatches.mock.calls.length
  visible = { ...original, id: 'replacement' }
  await act(async () => refresh(portal('off-page')))
  expect(confirm).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Cancel' })).toBeEnabled()
  expect(review.textContent).toBe(terms)
  expect(previewMatches).toHaveBeenCalledTimes(matches)
  await act(async () => detail.resolve(page(updated)))
  expect(confirm).toBeEnabled()
  expect(review.textContent).toBe(terms)
  expect(previewMatches).toHaveBeenCalledTimes(matches)
  expect(onCreate).not.toHaveBeenCalled()
})

it.each(['active', 'inactive', 'failed', 'changed', 'unmatched', 'cancelled'])('rechecks an off-page template before confirming an open review (%s)', async result => {
  const selected = seed.packages[0]
  const alternative = { ...selected, id: 'replacement', name: 'Alternate template' }
  const page = row => ({ items: [row], pageCount: 1, currentPage: 1, total: 1 })
  let visible = selected, release, reject
  const detail = new Promise((resolve, fail) => { release = resolve; reject = fail })
  const readCataloguePage = vi.fn(async query => query.subject ? detail : page(visible))
  const portal = serverAt => ({ snapshot: { user: owner, capabilities: { readCaching: true }, serverAt }, services: { readCataloguePage } })
  const { refresh, onCreate, previewMatches } = await packageDraftBeforeMidnight('confirmation', portal('2026-11-29T14:00:00Z'))
  const review = screen.getByLabelText('Form summary')
  const original = review.textContent
  const matches = previewMatches.mock.calls.length
  const decision = screen.getByRole('button', { name: 'Confirm' })
  if (result === 'unmatched') previewMatches.mockResolvedValue([])
  visible = alternative
  refresh(portal('2026-11-29T14:01:00Z'))
  await screen.findByText('Checking selected package…')
  expect(screen.getByLabelText('Form summary')).toBe(review)
  expect(review.textContent).toBe(original)
  expect(review.parentElement.querySelector('.resource-loading')).toBeNull()
  expect(review.querySelector('button')).toBeDisabled()
  expect(decision).toBeVisible()
  expect(decision).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Cancel' })).toBeEnabled()
  await act(async () => {
    if (result === 'failed') reject(new Error('Package lookup failed'))
    else if (['changed', 'unmatched', 'cancelled'].includes(result)) {
      if (result === 'cancelled') fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
      release(page({ ...selected, version: 30, name: 'Edited offer', total: 17, validityDays: 107 }))
    } else release(page({ ...selected, status: result }))
  })
  if (result === 'active') {
    await waitFor(() => expect(decision).toBeEnabled())
    expect(previewMatches).toHaveBeenCalledTimes(matches)
    expect(decision).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.getByRole('button', { name: 'Add Package' })).toBeEnabled()
  } else if (['changed', 'unmatched', 'cancelled'].includes(result)) {
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.getByLabelText('Form summary')).toHaveTextContent('Edited offer')
    if (result !== 'cancelled') expect(screen.getByRole('alert')).toHaveTextContent('The package details changed and your edits weren’t saved')
    else expect(screen.queryByRole('alert')).toBeNull()
  } else {
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('alert')).toHaveTextContent('Choose an active PT package.')
    fireEvent.click(screen.getByRole('button', { name: 'Edit package' }))
    const field = screen.getByLabelText('PT Package')
    expect(field).toHaveValue(result === 'inactive' ? selected.id : '')
    fireEvent.change(field, { target: { value: alternative.id } })
    expect(field).toHaveValue(alternative.id)
  }
  expect(onCreate).not.toHaveBeenCalled()
})

it.each(['availability', 'matching', 'review', 'confirmation'])('returns an expired package date to its field from %s when the business date advances', async stage => {
  const { advance, previewMatches, onCreate } = await packageDraftBeforeMidnight(stage)
  advance()
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(screen.getByRole('alert')).toHaveTextContent('Choose 2026-12-01 or later.')
  expect(screen.queryByText(/No active trainer is free/)).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Edit date' }))
  expect(await screen.findByRole('heading', { name: 'Package Details' })).toBeVisible()
  expect(screen.getByRole('alert')).toHaveTextContent('Choose 2026-12-01 or later.')
  expect(screen.getByLabelText('Available from')).toHaveAttribute('min', '2026-12-01')
  expect(previewMatches).toHaveBeenCalledTimes(stage === 'availability' ? 0 : 1)
  expect(onCreate).not.toHaveBeenCalled()
})

it('keeps a submitted package unchanged for a receipt check across midnight with an unavailable catalogue', async () => {
  const { advance, onCreate, onCreated } = await packageDraftBeforeMidnight('confirmation')
  onCreate.mockRejectedValueOnce(new Error('Response lost')).mockResolvedValue({ id: 'c1' })
  fireEvent.click(screen.getByRole('button', { name: 'Confirm', description: 'Add Package' }))
  await screen.findByText('Response lost')
  const readCataloguePage = vi.fn().mockRejectedValue(new Error('Catalogue temporarily unavailable'))
  advance({ snapshot: { user: owner, capabilities: { readCaching: true } }, services: { readCataloguePage } })
  await waitFor(() => expect(readCataloguePage).toHaveBeenCalled())
  expect(onCreate).toHaveBeenCalledTimes(1)
  expect(screen.queryByRole('button', { name: 'Edit date' })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Add Package' }))
  await waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1))
  expect(onCreate).toHaveBeenCalledTimes(2)
  expect(onCreate.mock.calls[1][0]).toEqual(onCreate.mock.calls[0][0])
  expect(onCreate.mock.calls[1][0].startDate).toBe('2026-11-30')
  expect(onCreate.mock.calls[1][1]).toBe(true)
})

it.each([true, false])('keeps independent rights for a future purchase while covering a different purchase (API %s)', async apiBackedWorkflows => {
  const trainer = { ...seed.trainers[1], approvalNeeded: { managePackages: true, addClient: true, healthFormExchange: true, fixedWeeklySchedule: false } }
  const user = { id: trainer.userId, role: 'trainer', trainerId: trainer.id, healthFormExchange: true, canManageSchedules: true }
  const people = [{ id: 'person', version: 1, name: 'Test Client', birthday: '1990-01-01', assessments: {
    balance: { status: 'draft', revisionId: 'saved', answers: { eyes_open_1: 12 }, date: '2026-09-09' },
  } }]
  const client = { ...seed.clients[0], people: people.map(person => ({ ...person, assessments: {} })), temporaryCover: true, notesAvailable: true, remarks: 'Read only', version: 1 }
  client.package = { ...client.package, trainerName: 'Original Trainer' }
  client.additionalPackages = [{ ...client.package, id: 'future', name: 'Independent purchase', trainerId: trainer.id,
    startDate: '2099-01-01', endDate: '2099-06-01', used: 0, status: 'active' }]
  const data = { ...seed, clients: [client], trainers: [trainer], sessions: [] }
  const capabilities = { apiBackedWorkflows, clientPersonalWrites: true, clientNoteWrites: true, clientWeeklyScheduleWrites: true,
    clientAssignmentWrites: true, packageActionWrites: true, packageReactivationWrites: true, clientRenewalWrites: true,
    clientReactivationWrites: true, clientDeactivationWrites: true, clientAssessmentWorkflows: true, sessionOutcomeWrites: true,
    progressReportWrites: true, sessionReads: true }
  const snapshot = { user, policy: seed.settings, sessionGeneration: 1, data, capabilities }
  const services = { clientService: {}, exportAssessmentPdfs: vi.fn(), recoverAssessmentPdfImport: vi.fn().mockResolvedValue({}),
    readClientNotes: vi.fn().mockResolvedValue(client), readClientAssessments: vi.fn().mockResolvedValue({ businessDate: '2026-09-09', people, pending: null }) }
  render(<PortalData value={{ snapshot, services, today: '2026-09-09', refresh: vi.fn() }}>
    <ClientProfileRoute selectedClient={client} parts={['clients', client.id]} navigate={vi.fn()} openSession={vi.fn()} />
  </PortalData>, { wrapper: Wrapper })
  expect(await screen.findByText('Read only')).toBeVisible()
  expect(screen.getAllByRole('button', { name: /^Edit/i })).toHaveLength(1)
  expect(screen.queryByRole('button', { name: /Deactivate Client/ })).toBeNull()
  const tab = name => fireEvent.click(screen.getByRole('button', { name, exact: true }))
  tab('Package')
  expect(screen.getByRole('button', { name: 'Add Package' })).toBeEnabled()
  expect(screen.queryByRole('button', { name: /Deactivate Package/ })).toBeNull()
  tab(/Independent purchase/)
  expect(screen.getByRole('button', { name: /Deactivate Package/ })).toBeEnabled()
  tab('Health & Assessments')
  expect((await screen.findAllByRole('button', { name: /— Not filled$/ }))[0]).toBeEnabled()
})

it.each([true, false])('keeps the temporary cover profile view-only even with all Trainer grants (API %s)', async apiBackedWorkflows => {
  const trainer = { ...seed.trainers[1], approvalNeeded: { managePackages: true, addClient: true, healthFormExchange: true, fixedWeeklySchedule: false } }
  const user = { id: trainer.userId, role: 'trainer', trainerId: trainer.id, healthFormExchange: true, canManageSchedules: true }
  const people = [{ id: 'person', version: 1, name: 'Test Client', birthday: '1990-01-01', assessments: {
    balance: { status: 'draft', revisionId: 'saved', answers: { eyes_open_1: 12 }, date: '2026-09-09' },
  } }]
  const client = { ...seed.clients[0], people: people.map(person => ({ ...person, assessments: {} })), temporaryCover: true, notesAvailable: true, remarks: 'Read only', version: 1 }
  client.package = { ...client.package, trainerName: 'Original Trainer' }
  const data = { ...seed, clients: [client], trainers: [trainer] }
  const capabilities = { apiBackedWorkflows, clientPersonalWrites: true, clientNoteWrites: true, clientWeeklyScheduleWrites: true,
    clientAssignmentWrites: true, packageActionWrites: true, packageReactivationWrites: true, clientRenewalWrites: true,
    clientReactivationWrites: true, clientDeactivationWrites: true, clientAssessmentWorkflows: true, sessionOutcomeWrites: true,
    progressReportWrites: true, sessionReads: true }
  const snapshot = { user, policy: seed.settings, sessionGeneration: 1, data, capabilities }
  const services = { clientService: {}, exportAssessmentPdfs: vi.fn(), previewClientDeactivation: vi.fn(), readClientNotes: vi.fn().mockResolvedValue(client),
    readClientProgress: vi.fn().mockResolvedValue({ exercises: [], completedByPackage: { [client.package.id]: 3 } }),
    readClientAssessments: vi.fn().mockResolvedValue({ businessDate: '2026-09-09', people, pending: null }) }
  render(<PortalData value={{ snapshot, services, today: '2026-09-09', refresh: vi.fn() }}>
    <ClientProfileRoute selectedClient={client} parts={['clients', client.id]} navigate={vi.fn()} openSession={vi.fn()} />
  </PortalData>, { wrapper: Wrapper })
  const viewOnly = () => expect(screen.queryAllByRole('button', { name: /^(edit|save|add package|deactivate|reactivate|delete|reassign|share|import|export|complete |resume draft|send report)/i, hidden: true })).toHaveLength(0)
  const tab = name => fireEvent.click(screen.getByRole('button', { name, exact: true }))
  expect(await screen.findByText('Read only')).toBeVisible()
  viewOnly()
  tab('Package')
  expect(screen.getByText('Original Trainer')).toBeVisible()
  expect(screen.getByRole('progressbar', { name: 'Sessions completed' })).toBeVisible()
  viewOnly()
  tab('Health & Assessments')
  const balance = await screen.findByRole('button', { name: 'Static Balance — Draft' })
  expect(screen.getAllByRole('button', { name: /— Not filled$/ })[0]).toBeDisabled()
  viewOnly()
  fireEvent.click(balance)
  const form = screen.getByRole('dialog', { name: 'Static Balance' })
  expect(form.querySelector('input[type=file]')).toBeNull()
  viewOnly()
  fireEvent.click(within(form).getByRole('button', { name: 'Close dialog', exact: true }))
  tab('Progress')
  await waitFor(() => expect(document.querySelector('.package-purchase-toggle')).toBeEnabled())
  viewOnly()
  expect(services.previewClientDeactivation).not.toHaveBeenCalled()
})

it('keeps the remarks editor and entered draft when pending assessment controls mount', async () => {
  let resolveAssessments
  const pending = new Promise(resolve => { resolveAssessments = resolve })
  const people = [seed.clients[0].name, 'Sam'].map((name, index) => ({
    id: 'person-' + index, version: 1, name, birthday: '1990-01-01', assessments: {},
  }))
  const client = { ...seed.clients[0], type: 'Couple', notesAvailable: true, version: 3, people, intakePending: true, intakeRemaining: [0, 1] }
  const services = { readClientAssessments: vi.fn(() => pending), exportAssessmentPdfs: vi.fn().mockRejectedValue(new Error('Export unavailable')),
    recoverAssessmentPdfImport: vi.fn().mockResolvedValue({ pending: null }) }
  render(<PortalData.Provider value={{ refresh: vi.fn() }}><ClientProfilePage client={client} user={owner}
    trainer={seed.trainers[0]} trainers={seed.trainers} sessions={seed.sessions} policy={seed.settings}
    packages={seed.packages} today="2026-09-09" timeZone="Asia/Singapore"
    assessmentApi={{ services, generation: 1 }} /></PortalData.Provider>, { wrapper: Wrapper })
  const remarks = within(screen.getByRole('heading', { name: 'Remarks', exact: true }).closest('.panel'))
  fireEvent.click(remarks.getByRole('button', { name: 'Edit', exact: true }))
  fireEvent.change(remarks.getByRole('textbox', { name: 'Remarks' }), { target: { value: 'Keep this draft while assessments finish' } })
  await act(async () => resolveAssessments({ businessDate: '2026-09-09', people, pending: null }))
  expect(remarks.getByRole('textbox', { name: 'Remarks' })).toHaveValue('Keep this draft while assessments finish')
  expect(remarks.getByRole('button', { name: 'Save', exact: true })).toBeEnabled()
  expect(screen.queryByRole('button', { name: 'Share All 11 Forms' })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Health & Assessments' })).toBeVisible()
  const shortcut = screen.getByRole('button', { name: 'Complete 1 health form for Sam' })
  fireEvent.click(shortcut)
  fireEvent.click(screen.getByRole('button', { name: 'Stay' }))
  expect(remarks.getByRole('textbox', { name: 'Remarks' })).toHaveValue('Keep this draft while assessments finish')
  fireEvent.click(remarks.getByRole('button', { name: 'Cancel' }))
  fireEvent.click(shortcut)
  await waitFor(() => expect(screen.getByRole('button', { name: 'Static Balance — Not filled' })).toBeEnabled())
  const selector = screen.getByRole('combobox', { name: 'Select client' })
  expect(selector).toHaveDisplayValue('Sam')
  fireEvent.change(selector, { target: { value: '0' } })
  expect(selector).toHaveDisplayValue(people[0].name)
  fireEvent.click(screen.getByRole('button', { name: 'Complete 1 health form for Sam' }))
  expect(selector).toHaveDisplayValue('Sam')
  fireEvent.click(screen.getByRole('button', { name: 'Share All 11 Forms' }))
  await waitFor(() => expect(services.exportAssessmentPdfs).toHaveBeenCalledWith({ personId: people[1].id, version: people[1].version, requestId: expect.stringMatching(/^[a-f0-9-]{36}$/) }))
  expect(services.readClientAssessments).toHaveBeenCalledTimes(1)
})

it('keeps package facts visible while unknown and distinguishes loaded empty packages', () => {
  const props = { tab: 'package', user: owner, trainers: seed.trainers, clients: seed.clients, sessions: [], packages: seed.packages, policy: seed.settings, today: '2026-09-02', timeZone: 'Asia/Singapore' }
  const empty = { id: 'cold-client', people: [] }
  const view = render(<Wrapper><ClientProfileTabs {...props} client={empty} recordLoading /></Wrapper>)
  for (const label of ['Trainer', 'Validity', 'Frequency', 'Start Date', 'End Date']) expect(screen.getByText(label, { exact: true })).toBeVisible()
  expect(screen.queryByText('No current packages.')).not.toBeInTheDocument()
  expect(screen.queryByText('No past packages.')).not.toBeInTheDocument()
  expect(screen.getByRole('progressbar', { name: 'Sessions completed' })).not.toHaveAttribute('aria-valuenow')
  expect(screen.queryByText(/gym membership/i)).not.toBeInTheDocument()
  expect(view.container.querySelectorAll('.package-facts .resource-loading-bar')).toHaveLength(5)
  expect(view.container.querySelectorAll('.status-badge.green,.status-badge.blue')).toHaveLength(0)
  expect(screen.getByRole('button', { name: 'Add Package' })).toBeDisabled()
  const bin = screen.getByRole('button', { name: 'Deactivate Package' })
  expect(bin).toBeVisible()
  expect(bin).toBeDisabled()
  view.rerender(<Wrapper><ClientProfileTabs {...props} client={empty} /></Wrapper>)
  expect(screen.queryByRole('button', { name: 'Deactivate Package' })).toBeNull()
  expect(screen.getByText('No current packages.')).toBeVisible()
  expect(screen.getByText('No past packages.')).toBeVisible()
  expect(view.container.querySelector('.resource-loading')).toBeNull()
})

it.each(['forms', 'package'])('removes each completed requirement without replacing the client header, %s first', first => {
  const client = seed.clients[0]
  const profile = (hasPackage, remaining) => <ClientProfilePage client={{
    ...client, package: hasPackage ? client.package : null, additionalPackages: [], packageHistory: [],
    intakePending: !hasPackage || remaining > 0, intakeRemaining: [remaining], people: [{ ...client }],
  }} user={owner} trainer={seed.trainers[0]} trainers={seed.trainers} sessions={seed.sessions}
    policy={seed.settings} packages={seed.packages} today="2026-09-09" />
  const { rerender } = render(profile(false, 2), { wrapper: Wrapper })
  const heading = screen.getByRole('heading', { level: 1, name: client.name })
  const requirements = screen.getByRole('list', { name: 'Pending client requirements' })
  expect(within(requirements).getAllByRole('listitem')).toHaveLength(2)
  rerender(profile(first === 'package', first === 'forms' ? 0 : 1))
  expect(within(requirements).getAllByRole('listitem')).toHaveLength(1)
  expect(requirements).toHaveTextContent(first === 'package' ? 'Complete 1 health form' : 'Add a package')
  rerender(profile(true, 0))
  expect(screen.queryByRole('list', { name: 'Pending client requirements' })).toBeNull()
  expect(screen.getByLabelText('Client status')).toHaveTextContent('Active')
  expect(heading).toBeVisible()
})

it('retains the trainer header when a first saved slot clears the Pending area', () => {
  const trainer = seed.trainers[0]
  const view = pending => <TrainerProfilePage trainer={{ ...trainer, awaitingAvailability: pending, availabilityPendingApproval: pending }}
    viewer={owner} trainers={seed.trainers} clients={seed.clients} sessions={seed.sessions} policy={seed.settings} />
  const { rerender } = render(view(true), { wrapper: Wrapper })
  const heading = screen.getByRole('heading', { level: 1, name: trainer.name })
  const guidance = screen.getByRole('list', { name: 'Pending trainer requirements' })
  fireEvent.click(within(guidance).getByRole('button', { name: 'Enable Manage Schedules so the Trainer can add availability' }))
  expect(screen.getByRole('heading', { name: 'Permissions' })).toBeVisible()
  expect(within(guidance).queryByRole('button')).toBeNull()
  rerender(view(false))
  expect(screen.queryByRole('list', { name: 'Pending trainer requirements' })).toBeNull()
  expect(screen.getByLabelText('Trainer status')).toHaveTextContent('Active')
  expect(heading).toBeVisible()
})

it('returns to contact-only creation when the package grant is withdrawn', () => {
  const props = { user: { id: 'u', role: 'trainer', trainerId: 't1' }, policy: seed.settings, today: '2026-11-13',
    packages: seed.packages, trainers: [], onCreate: vi.fn(), onCreated: vi.fn(), onCancel: vi.fn() }
  const view = render(<ClientOnboardingForm {...props} packageAllowed />, { wrapper: Wrapper })
  fireEvent.change(screen.getByLabelText('Client name'), { target: { value: 'Retained Contact' } })
  fireEvent.click(screen.getByRole('checkbox', { name: 'Add package now' }))
  view.rerender(<ClientOnboardingForm {...props} packageAllowed={false} saveDisabled />)
  expect(screen.getByRole('button', { name: 'Continue to Package Details' })).toBeDisabled()
  view.rerender(<ClientOnboardingForm {...props} packageAllowed={false} />)
  expect(screen.queryByRole('checkbox', { name: 'Add package now' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Create Client' })).toBeEnabled()
  expect(screen.getByLabelText('Client name')).toHaveValue('Retained Contact')
  expect(props.onCreate).not.toHaveBeenCalled()
})

it('reopens the retained purchase with its original schedule and a single Add Package action', async () => {
  const client = seed.clients[0]
  const pending = { requestId: 'retained', clientId: client.id, clientName: client.name, packageId: seed.packages[0].id,
    people: [], packageDefinition: seed.packages[0], packageName: 'Original package', trainerName: 'Original trainer',
    startDate: '2026-11-30', sessionsPerWeek: 1, trainerId: 'retained-trainer', genderPreference: 'No gender preference',
    clientPreferences: [{ id: 'client-preference-1', days: ['Monday'], from: '18:00', to: '19:00' }],
    fixedWeeklySchedule: [{ day: 'Monday', from: '18:00', to: '19:00' }] }
  const renewalWorkflow = { review: vi.fn().mockResolvedValue({ pending }), preview: vi.fn() }
  const deferred = Promise.withResolvers()
  const onSave = vi.fn(() => deferred.promise)
  const onClose = vi.fn()
  render(<RenewPackageDialog client={client} renewalWorkflow={renewalWorkflow} packages={seed.packages} sessions={[]} trainers={seed.trainers}
    today="2026-12-01" policy={seed.settings} onSave={onSave} onClose={onClose} />, { wrapper: Wrapper })
  await screen.findByText('Original trainer')
  expect(renewalWorkflow.preview).not.toHaveBeenCalled()
  expect(onSave).not.toHaveBeenCalled()
  const button = screen.getByRole('button', { name: 'Add Package' })
  fireEvent.click(button)
  expect(button).toBeDisabled()
  expect(button.querySelector('.saving-spinner')).toBeVisible()
  fireEvent.click(button)
  expect(onSave).toHaveBeenCalledExactlyOnceWith(pending, true)
  await act(async () => deferred.resolve({ id: client.id, purchaseId: 'purchase' }))
  expect(onClose).toHaveBeenCalledTimes(1)
})

it('restores only the same client and person’s reviewed information while a save is unresolved', async () => {
  const person = { id: 'one', name: 'Test Client', birthday: '1990-01-02', phone: { countryCode: '+65', number: '91234567' }, gender: 'Female', email: 'old@example.test',
    emergencyContact: { name: 'Test Contact', countryCode: '+65', number: '91234568', relationship: 'Friend' } }
  const client = { ...seed.clients[0], people: [{ ...person, version: 3 }], version: 7 }
  const pending = { id: client.id, expectedVersion: 5, people: [{ ...person, expectedVersion: 2, email: 'retained@example.test' }], remarks: 'Retained' }
  const update = vi.fn().mockResolvedValue({})
  render(<ClientProfilePage client={client} user={owner} trainer={seed.trainers[0]} trainers={seed.trainers}
    pendingClientSave={resource => resource === 'clientDetails' ? pending : null} onUpdateGeneral={update}
    sessions={[]} policy={seed.settings} today="2026-09-09" />, { wrapper: Wrapper })
  const general = within(screen.getByRole('heading', { name: 'General Information' }).closest('.panel'))
  fireEvent.click(general.getByRole('button', { name: 'Edit' }))
  expect(general.getByLabelText('Client email')).toHaveValue('retained@example.test')
  expect(general.getByLabelText('Client email')).toBeDisabled()
  expect(update).not.toHaveBeenCalled()
  fireEvent.click(general.getByRole('button', { name: 'Save' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Confirm' }))
  await waitFor(() => expect(update).toHaveBeenCalledExactlyOnceWith({ people: pending.people, remarks: 'Retained' },
    { expectedVersion: 5, people: [{ id: 'one', expectedVersion: 2 }], retryOnly: true }))
})

function contactCreation(onCreate) {
  const recovery = createCreationState(owner.id)
  const props = { user: owner, packages: seed.packages, trainers: [], policy: seed.settings, today: '2026-11-13',
    recovery, previewMatches: vi.fn(), onCreate, onCreated: vi.fn() }
  const form = disabled => <ClientOnboardingForm {...props} saveDisabled={disabled} />
  const view = render(form(false), { wrapper: Wrapper })
  fireEvent.change(screen.getByLabelText('Client name'), { target: { value: 'New Client' } })
  const current = recovery.getSnapshot().form
  const person = { ...current.draft.people[0], email: 'new@example.test', birthday: '1990-01-01', gender: 'Female',
    phone: { countryCode: '+65', number: '91234567' },
    emergencyContact: { name: 'Contact', relationship: 'Friend', countryCode: '+65', number: '91234568' } }
  act(() => recovery.update({ form: { ...current, draft: { ...current.draft, people: [person, current.draft.people[1]] } } }))
  return { recovery, onCreated: props.onCreated, verify: disabled => view.rerender(form(disabled)) }
}

it.each([true, false])('pauses the original creation decision until verification ends or the user cancels (cancel %s)', async cancel => {
  const onCreate = vi.fn().mockResolvedValue({ id: 'created' })
  const { verify } = contactCreation(onCreate)
  fireEvent.click(screen.getByRole('button', { name: 'Create Client' }))
  const dialog = await screen.findByRole('dialog', { name: 'Create New Client?' })
  const confirm = within(dialog).getByRole('button', { name: 'Confirm' })
  const dismiss = within(dialog).getByRole('button', { name: 'Cancel' })
  verify(true)
  expect(dialog).toBeVisible()
  expect(confirm).toBeDisabled()
  expect(dismiss).toBeEnabled()
  if (cancel) fireEvent.click(dismiss)
  await act(async () => verify(false))
  expect(onCreate).not.toHaveBeenCalled()
  if (cancel) {
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByLabelText('Client name')).toHaveValue('New Client')
  } else {
    expect(confirm).toBeVisible()
    expect(confirm).toBeEnabled()
    fireEvent.click(confirm)
    await waitFor(() => expect(onCreate).toHaveBeenCalledOnce())
    expect(onCreate.mock.calls[0][0].people[0].name).toBe('New Client')
  }
})

it('preserves a confirmed creation across preflight verification and submits only on the original action', async () => {
  const onCreate = vi.fn().mockRejectedValueOnce(Object.assign(new Error('Verify your account.'), { status: 423, code: 'DAILY_MFA_REQUIRED' }))
    .mockResolvedValueOnce({ id: 'created' })
  const { recovery, onCreated, verify } = contactCreation(onCreate)
  fireEvent.click(screen.getByRole('button', { name: 'Create Client' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Confirm' }))
  await waitFor(() => expect(recovery.getSnapshot().form.saving).toBe(false))
  expect(recovery.getSnapshot().form.submitted).toEqual(onCreate.mock.calls[0][0])
  verify(true)
  verify(false)
  expect(onCreate).toHaveBeenCalledOnce()
  expect(screen.getByLabelText('Client name')).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: 'Create Client' }))
  await waitFor(() => expect(onCreated).toHaveBeenCalledOnce())
  expect(onCreate).toHaveBeenCalledTimes(2)
  expect(onCreate.mock.calls[1][0]).toEqual(onCreate.mock.calls[0][0])
})

it('unlocks an unsent client draft after a failed access read and confirms the revised proposal', async () => {
  const failure = Object.assign(new Error('Service unavailable.'), { status: 503, commandPending: false })
  const onCreate = vi.fn().mockRejectedValueOnce(failure)
  const { recovery } = contactCreation(onCreate)
  fireEvent.click(screen.getByRole('button', { name: 'Create Client' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Confirm' }))
  await waitFor(() => expect(recovery.getSnapshot().form.saving).toBe(false))
  expect(recovery.getSnapshot().form.submitted).toBeNull()
  const field = screen.getByLabelText('Client name')
  expect(field).toBeEnabled()
  expect(field).toHaveValue('New Client')
  fireEvent.change(field, { target: { value: 'Updated Client' } })
  fireEvent.click(screen.getByRole('button', { name: 'Create Client' }))
  expect(await screen.findByRole('dialog', { name: 'Create Updated Client?' })).toBeVisible()
  expect(onCreate).toHaveBeenCalledOnce()
})

it('shows an available profile tab if a previous visit selected forms before the last credit was used', () => {
  const source = seed.clients[0]
  const client = { ...source, package: { ...source.package, trainerId: source.trainerId, used: source.package.total },
    additionalPackages: [], packageHistory: [] }
  const user = { role: 'trainer', trainerId: source.trainerId }
  const values = { [`client.${client.id}.tab`]: 'assessments' }
  render(<PageState value={{ values }}><ClientProfilePage client={client} user={user} sessions={[]}
    trainers={seed.trainers} policy={seed.settings} today="2026-11-13" /></PageState>, { wrapper: Wrapper })
  expect(screen.queryByRole('button', { name: 'Health & Assessments' })).toBeNull()
  expect(screen.getByRole('heading', { name: 'General Information' })).toBeVisible()
})

it.each([true, false])('checks the current purchase when the Trainer also covers a different booking (API %s)', apiBackedWorkflows => {
  const trainer = seed.trainers[0]
  const user = { role: 'trainer', trainerId: trainer.id, canManageSchedules: true }
  const original = seed.clients[0]
  const client = { ...original, trainerId: trainer.id, temporaryCover: true,
    package: { ...original.package, trainerId: trainer.id, status: 'active', startDate: '2099-01-01', used: 0 },
    additionalPackages: [{ ...original.package, id: 'other', trainerId: 'another' }] }
  const capabilities = { apiBackedWorkflows, clientWeeklyScheduleWrites: true }
  const view = selectedClient => <PortalData value={{ snapshot: { user, policy: seed.settings, data: seed, capabilities },
    today: '2026-12-25', services: { clientService: {} } }}>
    <ClientProfileRoute selectedClient={selectedClient} parts={['clients', client.id]} />
  </PortalData>
  const { rerender } = render(view(client), { wrapper: Wrapper })
  const panel = () => within(screen.getByRole('heading', { name: 'Fixed Weekly Schedule' }).closest('.panel'))
  expect(panel().getByRole('button', { name: 'Edit' })).toBeEnabled()
  rerender(view({ ...client, temporaryCover: false, package: { ...client.package, status: 'inactive' } }))
  expect(panel().queryByRole('button', { name: 'Edit' })).toBeNull()
})

it.each([false, true])('keeps the open Add Package review after permission loss without submitting automatically (submitted %s)', async submitted => {
  const client = { ...seed.clients[0], version: 7 }
  const trainers = seed.trainers.map(row => ({ ...row, version: 1 }))
  const renewalWorkflow = {
    review: async () => ({ ...client, expected: 'a'.repeat(64), minimumStartDate: '2026-11-15',
      clientPreferences: [{ days: ['Monday'], from: '17:00', to: '20:00' }] }),
    preview: async () => [{ trainerId: client.trainerId, trainerVersion: 1, matches: 1, total: 1, schedule: [{ day: 'Monday', from: '18:00', to: '19:00' }] }],
  }
  const gate = Promise.withResolvers(), write = vi.fn(() => gate.promise), reveal = vi.fn()
  const page = restricted => <CreationReturn value={{ reveal }}><ClientProfileTabs tab="package" client={client}
    user={{ id: 'a', role: 'admin', approvalNeeded: { clientPackages: restricted } }} trainers={trainers}
    readOnly renewalReadOnly={false} sessions={[]} packages={seed.packages} today="2026-09-09" policy={seed.settings}
    renewalWorkflow={renewalWorkflow} onRenewPackage={write} /></CreationReturn>
  const { rerender } = render(page(false), { wrapper: Wrapper })
  const click = async (name, scope = screen) => fireEvent.click(await scope.findByRole('button', { name, exact: true }))
  await click('Add Package')
  await waitFor(() => expect(screen.getByLabelText('Available from')).toHaveValue('16/11/2026'))
  await click('Continue to Client Availability')
  await click('Continue to Trainer Matching')
  await waitFor(() => expect(screen.getByLabelText('Matched trainer')).toHaveValue(client.trainerId))
  await click('Continue to Review & Confirm')
  await click('Add Package', within(screen.getByRole('dialog')))
  const confirm = await screen.findByRole('dialog', { name: 'Add package for ' + client.name + '?' })
  if (submitted) {
    await click('Confirm', within(confirm))
    await waitFor(() => expect(write).toHaveBeenCalledOnce())
  }
  rerender(page(true))
  if (submitted) {
    expect(within(confirm).getByRole('button', { name: 'Cancel' })).toBeDisabled()
    expect(document.querySelectorAll('.saving-spinner')).toHaveLength(1)
    await act(async () => gate.resolve({ id: client.id, purchaseId: 'purchase' }))
  } else {
    expect(confirm).toBeVisible()
    expect(within(confirm).getByRole('button', { name: 'Confirm' })).toBeEnabled()
    await click('Cancel', within(confirm))
    expect(screen.queryByRole('button', { name: 'Add Package' })).toBeNull()
    expect(screen.getByRole('dialog')).toBeVisible()
    rerender(page(false))
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Add Package' })).toBeEnabled()
  }
  if (submitted) expect(screen.queryByRole('dialog')).toBeNull()
  expect(write).toHaveBeenCalledTimes(submitted ? 1 : 0)
  expect(reveal).toHaveBeenCalledTimes(submitted ? 1 : 0)
})
