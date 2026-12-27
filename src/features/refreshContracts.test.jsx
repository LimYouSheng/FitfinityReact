import ClientEditableText from './clients/ClientEditableText.jsx'
import { useLayoutEffect, useState } from 'react'
import ApiFixedWeeklySchedule from './clients/ApiFixedWeeklySchedule.jsx'
import { SCHEDULE_FIELDS } from '../app/constants.js'
import { clientProfileDraft } from '../app/clientOnboarding.js'
import { weeklyInput, weeklyReview } from '../test/clientWeeklySchedule.js'
import { weeklySlots } from '../services/apiClientWeeklySchedule.js'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, within, waitFor } from '@testing-library/react'
import { render } from '../test/renderWithNotifications.jsx'
import { seed } from '../data/seed.js'
import { ActionConfirmationProvider } from '../components/ActionConfirmationProvider.jsx'
import { EditGuardProvider } from '../components/EditGuardProvider.jsx'
import ClientGeneralInformation from './clients/ClientGeneralInformation.jsx'
import TrainerProfilePage from './trainers/TrainerProfilePage.jsx'
import TrainerProfileRoute from './trainers/TrainerProfileRoute.jsx'
import { PortalData } from '../hooks/usePortalData.js'
import { createConfiguredPortalServices } from '../services/defaultPortalServices.js'
import { mockDb } from '../services/mockDb.js'
import { mockAccountPassword } from '../data/mockPolicy.js'
import SessionNotes from './sessions/SessionNotes.jsx'
import ExerciseLibraryMedia from './exercises/ExerciseLibraryMedia.jsx'

const owner = seed.users.find(user => user.role === 'owner')
const Wrapper = ({ children }) => <ActionConfirmationProvider><EditGuardProvider>{children}</EditGuardProvider></ActionConfirmationProvider>
beforeEach(() => vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })))
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })
const general = () => within(screen.getByRole('heading', { name: 'General Information' }).closest('.panel'))

// An Edit click can arrive after the refreshed record renders but before passive effects run.
function ReopenEditor({ section, refreshed, immediate, workflow }) {
  const [editor, setEditor] = useState(null)
  useLayoutEffect(() => {
    if (refreshed && immediate) screen.getByRole('button', { name: 'Edit' }).click()
  }, [refreshed, immediate])
  if (section === 'Remarks') return <ClientEditableText title="Remarks" value={refreshed ? 'Stored' : ''} editable multiline
    editing={!!editor} onBeginEdit={() => setEditor('notes')} pendingNote={() => ({ draft: 'Retained', expectedVersion: 1 })} />
  if (section === 'Monday from') return <ApiFixedWeeklySchedule editable workflow={workflow} editing={!!editor} onEditing={setEditor}
    client={{ id: weeklyInput().id, version: 1, fixedWeeklySchedule: weeklySlots(weeklyReview()) }} />
  const client = { ...seed.clients[0], version: 1, email: 'saved@example.test' }
  const person = { ...clientProfileDraft(client, seed.settings).people[0], id: 'one', version: 1 }
  return <ClientGeneralInformation client={{ ...client, people: [person], notesAvailable: true }} policy={seed.settings} ownerEditable
    activeEditor={editor} setActiveEditor={setEditor} pendingDetails={() => ({
      people: [{ ...person, email: 'retained@example.test', expectedVersion: 1 }], remarks: '', expectedVersion: 1,
    })} />
}

for (const immediate of [true, false]) {
  it.each([['Client email', 'retained@example.test'], ['Remarks', 'Retained'], ['Monday from', '12:00']])(
    'reopens the pending %s ' + (immediate ? 'during refresh' : 'after refresh'), async (section, expected) => {
      const workflow = { pending: () => weeklyInput(), save: vi.fn().mockResolvedValue({}), saved: vi.fn().mockResolvedValue({}) }
      const props = { section, immediate, workflow }
      const { rerender } = render(<ReopenEditor {...props} />, { wrapper: Wrapper })
      rerender(<ReopenEditor {...props} refreshed />)
      if (!immediate) fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
      const input = screen.getByLabelText(section)
      expect(input).toBeDisabled()
      expect(input).toHaveValue(expected)
      if (section === 'Monday from') {
        fireEvent.click(screen.getByRole('button', { name: 'Save', exact: true }))
        await waitFor(() => expect(workflow.save).toHaveBeenCalledTimes(1))
        expect(workflow.save.mock.calls[0][0].slots).toEqual(weeklyInput().slots)
      }
    })
}

it('personal client edits retain client/person versions and close before refresh without enabling assignment', async () => {
  const save = vi.fn().mockResolvedValue({ version: 3 })
  const refreshed = vi.fn(() => expect(screen.queryByRole('button', { name: 'Save', exact: true })).not.toBeInTheDocument())
  const client = { ...seed.clients[0], version: 2, people: [{ ...seed.clients[0], id: 'person-one', version: 1 }] }
  function Profile({ value }) {
    const [activeEditor, setActiveEditor] = useState(null)
    return <ClientGeneralInformation client={value} policy={seed.settings} ownerEditable={false} personalEditable activeEditor={activeEditor} setActiveEditor={setActiveEditor} onUpdate={save} onSaved={refreshed} />
  }
  const { rerender } = render(<Profile value={client} />, { wrapper: Wrapper })
  expect(screen.queryByRole('button', { name: 'Reassign Trainer' })).not.toBeInTheDocument()
  fireEvent.click(general().getByRole('button', { name: 'Edit', exact: true }))
  fireEvent.change(screen.getByLabelText('Client name'), { target: { value: 'Reviewed Name' } })
  rerender(<Profile value={{ ...client, version: 9, people: [{ ...client.people[0], version: 8 }] }} />)
  fireEvent.click(general().getByRole('button', { name: 'Save', exact: true }))
  fireEvent.click(await screen.findByRole('button', { name: 'Confirm', description: 'Save Changes', exact: true }))
  await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({ people: [expect.objectContaining({ name: 'Reviewed Name' })] }), { expectedVersion: 2, people: [{ id: 'person-one', expectedVersion: 1 }] }))
  await waitFor(() => expect(refreshed).toHaveBeenCalledTimes(1))
})

it('reviews refreshed Trainer permissions before saving the retained draft and closes before reload', async () => {
  const save = vi.fn().mockResolvedValue({ version: 10 })
  const reloaded = vi.fn(() => expect(screen.queryByRole('button', { name: 'Save', exact: true })).not.toBeInTheDocument())
  const props = { trainer: { ...seed.trainers[0], version: 1 }, viewer: owner, trainers: seed.trainers, clients: seed.clients, sessions: seed.sessions, policy: seed.settings, readOnly: true, autonomyReadOnly: false, onSaveAutonomy: save, onAutonomySaved: reloaded }
  const { rerender } = render(<TrainerProfilePage {...props} />, { wrapper: Wrapper })
  const section = () => within(screen.getByRole('heading', { name: 'Permissions' }).closest('.panel'))
  expect(general().queryByRole('button', { name: 'Edit', exact: true })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Permissions' }))
  fireEvent.click(section().getByRole('button', { name: 'Edit', exact: true }))
  fireEvent.click(section().getByRole('checkbox', { name: 'Manage Schedules' }))
  fireEvent.click(section().getByRole('button', { name: 'Save', exact: true }))
  const old = await screen.findByRole('button', { name: 'Confirm', description: 'Save Controls', exact: true })
  const next = { ...props.trainer.approvalNeeded, addClient: !props.trainer.approvalNeeded.addClient }
  rerender(<TrainerProfilePage {...props} trainer={{ ...props.trainer, version: 9, approvalNeeded: next }} />)
  expect(screen.queryByRole('dialog')).toBeNull()
  fireEvent.click(old)
  expect(section().getByRole('checkbox', { name: 'Manage Schedules' })).toBeChecked()
  fireEvent.click(section().getByRole('button', { name: 'Save', exact: true }))
  const comparison = screen.getByRole('dialog')
  expect(comparison).toHaveTextContent('Add and Edit Clients')
  expect(comparison).toHaveTextContent(next.addClient ? /Saved Yes.*Your draft No/ : /Saved No.*Your draft Yes/)
  expect(save).not.toHaveBeenCalled()
  fireEvent.click(within(comparison).getByRole('button', { name: 'Confirm', description: 'Save Controls', exact: true }))
  await waitFor(() => expect(save).toHaveBeenCalledExactlyOnceWith({ ...props.trainer.approvalNeeded, availability: false, sessionTime: false, fixedWeeklySchedule: false, trainerReassignment: false }, 9))
  await waitFor(() => expect(reloaded).toHaveBeenCalledTimes(1))
})

it('preserves an active client draft across snapshot and policy refreshes, then uses the latest saved record after Cancel', () => {
  function Client({ client, policy }) {
    const [activeEditor, setActiveEditor] = useState(null)
    const [activePerson, setActivePerson] = useState(0)
    return <ClientGeneralInformation client={client} activePerson={activePerson} setActivePerson={setActivePerson} policy={policy} ownerEditable activeEditor={activeEditor} setActiveEditor={setActiveEditor} />
  }
  const { rerender } = render(<Client client={seed.clients[0]} policy={seed.settings} />, { wrapper: Wrapper })
  fireEvent.click(general().getByRole('button', { name: 'Edit', exact: true }))
  fireEvent.change(screen.getByLabelText('Client name'), { target: { value: 'Unsaved client name' } })
  const refreshed = { ...seed.clients[0], email: 'refreshed@example.test' }
  rerender(<Client client={refreshed} policy={{ ...seed.settings }} />)
  expect(screen.getByLabelText('Client name')).toHaveValue('Unsaved client name')
  fireEvent.click(general().getByRole('button', { name: 'Cancel' }))
  fireEvent.click(general().getByRole('button', { name: 'Edit', exact: true }))
  expect(screen.getByLabelText('Client name')).toHaveValue(seed.clients[0].name)
  expect(screen.getByLabelText('Client email')).toHaveValue('refreshed@example.test')
  fireEvent.click(general().getByRole('button', { name: 'Cancel' }))
  expect(general().queryByRole('combobox', { name: 'Select client' })).toBeNull()
  const legacy = seed.clients.find(row => row.type === 'Couple' && !row.people)
  rerender(<Client client={legacy} policy={seed.settings} />)
  expect(general().getByText('Gender').parentElement.querySelector('strong')).toHaveTextContent('—')
  expect(general().queryByRole('combobox', { name: 'Select client' })).toBeNull()
  fireEvent.click(general().getByRole('button', { name: 'Edit', exact: true }))
  const selector = general().getByRole('combobox', { name: 'Select client' })
  fireEvent.change(selector, { target: { value: '1' } })
  expect(selector).toHaveDisplayValue('Client 2')
  expect(screen.getByLabelText('Client 2 name')).toHaveValue('')
})

it('preserves an active trainer draft across refresh and updates ordinary read-only fields after Cancel', () => {
  const props = { trainer: seed.trainers[0], viewer: owner, trainers: seed.trainers, clients: seed.clients, sessions: seed.sessions, policy: seed.settings }
  const { rerender } = render(<TrainerProfilePage {...props} />, { wrapper: Wrapper })
  fireEvent.click(general().getByRole('button', { name: 'Edit', exact: true }))
  fireEvent.change(screen.getByLabelText('Qualification 1'), { target: { value: 'Unsaved qualifications' } })
  rerender(<TrainerProfilePage {...props} trainer={{ ...props.trainer, qualifications: 'Refreshed qualifications' }} policy={{ ...seed.settings }} />)
  expect(screen.getByLabelText('Qualification 1')).toHaveValue('Unsaved qualifications')
  fireEvent.click(general().getByRole('button', { name: 'Cancel' }))
  fireEvent.click(general().getByRole('button', { name: 'Edit', exact: true }))
  expect(screen.getByLabelText('Qualification 1')).toHaveValue('Refreshed qualifications')
})

it('preserves session comments while editing and uses refreshed outcome data after Cancel', () => {
  function Notes({ outcome }) {
    const [activeEditor, setActiveEditor] = useState(null)
    const [saving, setSaving] = useState(false)
    const [, setDetailsError] = useState('')
    return <SessionNotes saving={saving} setSaving={setSaving} setDetailsError={setDetailsError} session={seed.sessions[0]} outcome={outcome} displayedSummary="Summary" canEditNotes activeEditor={activeEditor} setActiveEditor={setActiveEditor} />
  }
  const { rerender } = render(<Notes outcome={{ trainerComments: 'Original', durationMinutes: 60 }} />, { wrapper: Wrapper })
  const panel = () => within(screen.getByRole('heading', { name: 'Personal Notes' }).closest('.panel'))
  fireEvent.click(panel().getByRole('button', { name: 'Edit' }))
  fireEvent.change(screen.getByLabelText('Personal notes'), { target: { value: 'Unsaved comments' } })
  rerender(<Notes outcome={{ trainerComments: 'Refreshed', durationMinutes: 90 }} />)
  expect(screen.getByLabelText('Personal notes')).toHaveValue('Unsaved comments')
  fireEvent.click(panel().getByRole('button', { name: 'Cancel' }))
  fireEvent.click(panel().getByRole('button', { name: 'Edit' }))
  expect(screen.getByLabelText('Personal notes')).toHaveValue('Refreshed')
})

it('retains a loaded media preview across callback refreshes and uses the latest loader for a changed resource', async () => {
  const createUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValueOnce('blob:first').mockReturnValueOnce('blob:second')
  const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
  const first = vi.fn().mockResolvedValue(new Blob(['one'])), latest = vi.fn().mockResolvedValue(new Blob(['two']))
  const { rerender, unmount } = render(<ExerciseLibraryMedia media={{ id: 'one', type: 'image/png' }} onLoad={first} />)
  expect(await screen.findByRole('img')).toHaveAttribute('src', 'blob:first')
  rerender(<ExerciseLibraryMedia media={{ id: 'one', type: 'image/png' }} onLoad={latest} />)
  expect(latest).not.toHaveBeenCalled()
  expect(createUrl).toHaveBeenCalledTimes(1)
  rerender(<ExerciseLibraryMedia media={{ id: 'two', type: 'image/png' }} onLoad={latest} />)
  expect(await screen.findByRole('img')).toHaveAttribute('src', 'blob:second')
  expect(latest).toHaveBeenCalledWith('two')
  expect(first).toHaveBeenCalledTimes(1)
  expect(revoke).toHaveBeenCalledWith('blob:first')
  unmount()
  expect(revoke).toHaveBeenCalledWith('blob:second')
})


it('general notes retain the reviewed version and draft through refresh and close before reload', async () => {
  const save = vi.fn().mockResolvedValue({ version: 3 })
  const refreshed = vi.fn(() => expect(screen.queryByRole('button', { name: 'Save', exact: true })).not.toBeInTheDocument())
  function Notes({ version, value }) {
    const [editing, setEditing] = useState(false)
    return <ClientEditableText title="General notes" value={value} version={version} editable multiline editing={editing} onBeginEdit={() => setEditing(true)} onEndEdit={() => setEditing(false)} onSave={save} onSaved={refreshed} />
  }
  const { rerender } = render(<Notes version={2} value="Original" />, { wrapper: Wrapper })
  fireEvent.click(screen.getByRole('button', { name: 'Edit', exact: true }))
  fireEvent.change(screen.getByLabelText('General notes'), { target: { value: 'Draft' } })
  rerender(<Notes version={9} value="Other editor" />)
  expect(screen.getByLabelText('General notes')).toHaveValue('Draft')
  fireEvent.click(screen.getByRole('button', { name: 'Save', exact: true }))
  fireEvent.click(await screen.findByRole('button', { name: 'Confirm', description: 'Save Changes', exact: true }))
  await waitFor(() => expect(save).toHaveBeenCalledWith('Draft', { expectedVersion: 2 }))
  await waitFor(() => expect(refreshed).toHaveBeenCalledTimes(1))
})

it('preserves another demo edit to the Trainer rates until the Owner reviews it', async () => {
  const data = mockDb.reset()
  const trainer = data.trainers[0]
  const services = createConfiguredPortalServices({ mode: 'demo' })
  await services.auth.signIn({ identifier: owner.id, password: mockAccountPassword })
  const snapshot = { user: owner, data, policy: data.settings, capabilities: { demoControls: true } }
  const refresh = vi.fn(async () => ({ data: mockDb.read() }))
  const view = value => <PortalData value={{ snapshot, services, refresh }}><TrainerProfileRoute trainer={value} ownerMode /></PortalData>
  const app = render(view(trainer), { wrapper: Wrapper })
  const emailAction = () => screen.queryByRole('button', { name: 'Change Login Email' })
  expect(emailAction()).toBeNull()
  // The Oracle supplies managed email on this route independently of other API features.
  snapshot.capabilities = { ...snapshot.capabilities, trainerEmailWrites: true, trainerEmailVerification: true }
  app.rerender(view(trainer))
  expect(emailAction()).toBeEnabled()
  const panel = within(screen.getByRole('heading', { name: 'Training & Rates' }).closest('.panel'))
  fireEvent.click(panel.getByRole('button', { name: 'Edit' }))
  fireEvent.change(screen.getByLabelText('Peak rate'), { target: { value: '145' } })
  const concurrent = { ...trainer.rates, offPeak: 200 }
  const latest = await services.trainerService.update({ id: trainer.id, patch: { rates: concurrent } })
  app.rerender(view(latest))
  fireEvent.click(panel.getByRole('button', { name: 'Save' }))
  fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(mockDb.read().trainers[0].rates).toEqual(concurrent)
  expect(screen.getByLabelText('Peak rate')).toHaveValue(145)
  fireEvent.click(panel.getByRole('button', { name: 'Save' }))
  expect(screen.getByRole('dialog')).toHaveTextContent('200')
  fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(mockDb.read().trainers[0].rates).toEqual({ ...trainer.rates, peak: 145 })
  await services.auth.signOut()
})

it('reviews refreshed Trainer rates before saving the retained draft and closes before reload while general information stays locked', async () => {
  const save = vi.fn().mockResolvedValue({ version: 10 })
  const reload = vi.fn(() => expect(screen.queryByRole('button', { name: 'Save', exact: true })).not.toBeInTheDocument())
  const props = { trainer: { ...seed.trainers[0], version: 1 }, viewer: owner, trainers: seed.trainers, clients: seed.clients, sessions: seed.sessions, policy: seed.settings, readOnly: true, ratesReadOnly: false, onUpdate: save, onRatesSaved: reload }
  const { rerender } = render(<TrainerProfilePage {...props} />, { wrapper: Wrapper })
  const panel = within(screen.getByRole('heading', { name: 'Training & Rates' }).closest('.panel'))
  expect(general().queryByRole('button', { name: 'Edit', exact: true })).not.toBeInTheDocument()
  fireEvent.click(panel.getByRole('button', { name: 'Edit', exact: true }))
  fireEvent.change(screen.getByLabelText('Peak rate'), { target: { value: '65.43' } })
  fireEvent.click(panel.getByRole('button', { name: 'Save', exact: true }))
  const old = await screen.findByRole('button', { name: 'Confirm', description: 'Save Rates', exact: true })
  rerender(<TrainerProfilePage {...props} trainer={{ ...props.trainer, version: 9, rates: { ...props.trainer.rates, peak: 72.64 } }} />)
  expect(screen.queryByRole('dialog')).toBeNull()
  fireEvent.click(old)
  expect(screen.getByLabelText('Peak rate')).toHaveValue(65.43)
  fireEvent.click(panel.getByRole('button', { name: 'Save', exact: true }))
  const comparison = screen.getByRole('dialog')
  expect(comparison).toHaveTextContent('Peak rate')
  expect(comparison).toHaveTextContent(/Saved 72.64.*Your draft 65.43/)
  expect(save).not.toHaveBeenCalled()
  fireEvent.click(within(comparison).getByRole('button', { name: 'Confirm', description: 'Save Rates', exact: true }))
  await waitFor(() => expect(save).toHaveBeenCalledExactlyOnceWith({ rates: { offPeak: String(props.trainer.rates.offPeak), peak: '65.43' } }, 9))
  await waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
})

it('validates a changed demo Trainer login while retaining an existing legacy address for unrelated edits', async () => {
  const trainer = { ...seed.trainers[0], email: 'previous@old..example.test' }
  const onUpdate = vi.fn().mockResolvedValue()
  render(<TrainerProfilePage trainer={trainer} viewer={owner} trainers={seed.trainers} clients={seed.clients}
    sessions={seed.sessions} policy={seed.settings} onUpdate={onUpdate} />, { wrapper: Wrapper })
  fireEvent.click(general().getByRole('button', { name: 'Edit', exact: true }))
  const email = screen.getByLabelText('Trainer email')
  fireEvent.change(email, { target: { value: 'replacement@new..example.test' } })
  fireEvent.click(general().getByRole('button', { name: 'Save' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(email).toHaveFocus()
  expect(onUpdate).not.toHaveBeenCalled()
  fireEvent.change(email, { target: { value: trainer.email } })
  fireEvent.change(screen.getByLabelText('Trainer name'), { target: { value: 'Updated Trainer' } })
  fireEvent.click(general().getByRole('button', { name: 'Save' }))
  const dialog = await screen.findByRole('dialog', { name: 'Save trainer information?' })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }))
  await waitFor(() => expect(onUpdate).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ name: 'Updated Trainer', email: trainer.email })))
})

it('keeps the interrupted Trainer rate when Edit lands during a profile refresh', async () => {
  const save = vi.fn().mockResolvedValue({ version: 2 })
  const pending = { expectedVersion: 1, rates: { peak: 6654, offPeak: 4500 } }
  const rates = () => within(screen.getByRole('heading', { name: 'Training & Rates' }).closest('.panel'))
  function Profile({ refreshed }) {
    useLayoutEffect(() => {
      if (refreshed) rates().getByRole('button', { name: 'Edit' }).click()
    }, [refreshed])
    return <TrainerProfilePage trainer={{ ...seed.trainers[0], version: 1, rates: { peak: 65.43, offPeak: 45 } }}
      viewer={owner} trainers={seed.trainers} clients={seed.clients} sessions={seed.sessions} policy={seed.settings}
      readOnly ratesReadOnly={false} pendingTrainerSave={kind => kind === 'trainerRates' ? pending : null} onUpdate={save} />
  }
  const view = render(<Profile refreshed={false} />, { wrapper: Wrapper })
  view.rerender(<Profile refreshed />)
  expect(screen.getByLabelText('Peak rate')).toBeDisabled()
  expect(screen.getByLabelText('Peak rate')).toHaveValue(66.54)
  fireEvent.click(rates().getByRole('button', { name: 'Save', exact: true }))
  fireEvent.click(await screen.findByRole('button', { name: 'Confirm', description: 'Save Rates' }))
  await waitFor(() => expect(save).toHaveBeenCalledExactlyOnceWith({ rates: { peak: '66.54', offPeak: '45' } }, 1, true))
})

it.each(['Personal Notes', 'Client-Facing Summary'])('keeps the interrupted %s when Edit lands during a session refresh', title => {
  function Notes({ refreshed }) {
    const [editor, setEditor] = useState(null)
    useLayoutEffect(() => {
      if (refreshed) within(screen.getByRole('heading', { name: title }).closest('.panel')).getByRole('button', { name: 'Edit' }).click()
    }, [refreshed])
    return <SessionNotes outcome={{ trainerComments: 'Saved' }} displayedSummary="Saved"
      canEditNotes setDetailsError={vi.fn()} activeEditor={editor} setActiveEditor={setEditor}
      outcomeRecovery={{ trainerComments: 'Interrupted' }} summaryRecovery="Interrupted" />
  }
  const view = render(<Notes refreshed={false} />, { wrapper: Wrapper })
  view.rerender(<Notes refreshed />)
  expect(screen.getByRole('textbox')).toBeDisabled()
  expect(screen.getByRole('textbox')).toHaveValue('Interrupted')
})

it.each(['General Information', 'Permissions'])('keeps the interrupted Trainer %s values on immediate Edit', title => {
  function Profile({ refreshed }) {
    useLayoutEffect(() => {
      if (refreshed) within(screen.getByRole('heading', { name: title }).closest('.panel')).getByRole('button', { name: 'Edit' }).click()
    }, [refreshed])
    const permissions = blocked => ({
      ...seed.trainers[0].approvalNeeded, ...Object.fromEntries(SCHEDULE_FIELDS.map(field => [field, blocked])),
    })
    const trainer = { ...seed.trainers[0], version: 1, approvalNeeded: permissions(true) }
    return <TrainerProfilePage trainer={trainer} viewer={owner} trainers={seed.trainers} clients={seed.clients}
      sessions={seed.sessions} policy={seed.settings} pendingTrainerSave={() => ({
        expectedVersion: 1, patch: { name: 'Interrupted Trainer' },
        approvalNeeded: permissions(false),
      })} />
  }
  const view = render(<Profile refreshed={false} />, { wrapper: Wrapper })
  if (title === 'Permissions') fireEvent.click(screen.getByRole('button', { name: title }))
  const grant = () => screen.getByLabelText('Manage Schedules')
  if (title === 'Permissions') expect(grant()).not.toBeChecked()
  view.rerender(<Profile refreshed />)
  if (title === 'Permissions') {
    expect(grant()).toBeDisabled()
    expect(grant()).toBeChecked()
  } else {
    expect(screen.getByLabelText('Trainer name')).toBeDisabled()
    expect(screen.getByLabelText('Trainer name')).toHaveValue('Interrupted Trainer')
  }
})
