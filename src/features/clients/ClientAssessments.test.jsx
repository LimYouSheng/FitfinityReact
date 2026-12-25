import { render } from '../../test/renderWithNotifications.jsx'
import { useState } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, within, waitFor } from '@testing-library/react'
import { ActionConfirmationProvider } from '../../components/ActionConfirmationProvider.jsx'
import AssessmentRecordDialog from './AssessmentRecordDialog.jsx'
import ClientAssessments, { AssessmentDialog } from './ClientAssessments.jsx'
import { businessClock } from '../../app/clock.js'
import { saveAssessment } from '../../app/assessmentForms.js'

afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks() })
function Harness({ readOnly = false, initial }) {
  const [people, setPeople] = useState(initial ?? [
    { name: 'Alpha', birthday: '1990-01-02', assessments: {} }, { name: 'Beta', birthday: '1992-03-04', assessments: {} },
  ])
  const [activePerson, setActivePerson] = useState(0)
  return <ActionConfirmationProvider><ClientAssessments people={people} activePerson={activePerson} setActivePerson={setActivePerson}
    canOpenForm={(_person, _form, record) => !readOnly || Boolean(record)}
    renderForm={props => <AssessmentDialog {...props} readOnly={readOnly} assessor="Signed-in Owner" timeZone="Asia/Singapore"
      onSave={record => setPeople(people.map(person => person === props.person
        ? { ...person, assessments: { ...person.assessments, [props.definition.id]: record } } : person))} />} /></ActionConfirmationProvider>
}
const card = name => within(document.querySelector('.assessment-grid')).getByRole('button', { name, exact: true })
const actions = () => within(document.querySelector('.assessment-dialog .modal-actions'))
const open = () => fireEvent.click(card('Static Balance — Not filled'))
const fill = () => fireEvent.change(screen.getByLabelText('Eyes open — trial 1 (seconds)'), { target: { value: '0' } })

it('starts with eleven grey cards, confirms completion before turning green, restores focus and reopens exact answers', async () => {
  render(<Harness />)
  expect(within(document.querySelector('.assessment-grid')).getAllByRole('button', { name: /— Not filled$/ })).toHaveLength(11)
  // fireEvent.click leaves focus unchanged, matching touch browsers that do not focus a tapped button.
  expect(card('Static Balance — Not filled')).not.toHaveFocus(); open(); fill()
  expect(screen.getAllByRole('spinbutton')).toHaveLength(6)
  expect(document.querySelector('.assessment-paper-scroll')).toBeVisible()
  expect(screen.queryByRole('link', { name: /Open original PDF/ })).toBeNull()
  fireEvent.click(actions().getByRole('button', { name: 'Complete', exact: true }))
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Confirm', description: 'Complete' })))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  const saved = card('Static Balance — Filled')
  expect(saved).toHaveClass('is-filled'); expect(saved).toHaveFocus()
  expect(screen.getByText('1 of 11 filled')).toBeVisible()
  fireEvent.click(saved)
  expect(screen.getByLabelText('Eyes open — trial 1 (seconds)')).toHaveValue(0)
  expect(screen.getByLabelText('Eyes closed — trial 1 (seconds)')).toHaveValue(null)
  fireEvent.click(actions().getByRole('button', { name: 'Cancel', exact: true }))
  fireEvent.click(card('Lifestyle & Health History — Not filled'))
  const health = within(screen.getByRole('dialog', { name: 'Lifestyle & Health History' }))
  const metadata = within(document.querySelector('.assessment-metadata'))
  expect(metadata.getByText('Alpha')).toBeVisible()
  expect(metadata.queryByText('02/01/1990')).toBeNull()
  expect(metadata.getByText('Assessment date')).toBeVisible()
  fireEvent.click(health.getByLabelText('Asthma', { exact: true }))
  const yes = health.getByLabelText('Alcohol use? — Yes')
  const no = health.getByLabelText('Alcohol use? — No')
  fireEvent.click(yes)
  expect(yes).toBeChecked()
  fireEvent.click(no)
  expect(yes).not.toBeChecked()
  expect(no).toBeChecked()
  fireEvent.click(no)
  expect(no).not.toBeChecked()
  fireEvent.click(no)
  // Editing a different page must preserve this page's answers and focused control.
  const otherConditions = health.getByLabelText('Other conditions')
  otherConditions.focus()
  fireEvent.change(otherConditions, { target: { value: 'Owner notes' } })
  expect(otherConditions).toHaveFocus()
  expect(health.getByLabelText('Asthma', { exact: true })).toBeChecked()
  fireEvent.click(actions().getByRole('button', { name: 'Complete', exact: true }))
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Confirm', description: 'Complete' })))
  fireEvent.click(card('Lifestyle & Health History — Filled'))
  expect(screen.getByLabelText('Asthma', { exact: true })).toBeChecked()
  expect(screen.getByLabelText('Alcohol use? — No')).toBeChecked()
  expect(screen.getByLabelText('Other conditions')).toHaveValue('Owner notes')
})

it('blocks completion on a missing paper page and retains the answer through retry', () => {
  render(<Harness />)
  open()
  fill()
  const complete = actions().getByRole('button', { name: 'Complete', exact: true })
  const page = document.querySelector('.assessment-paper-art')
  vi.useFakeTimers()
  fireEvent.error(page)
  expect(complete).toBeDisabled()
  expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull()
  act(() => vi.advanceTimersByTime(0))
  const retry = document.querySelector('.assessment-paper-art')
  expect(retry.src).toBe(page.src + '?retry=1')
  expect(complete).toBeDisabled()
  fireEvent.load(retry)
  expect(screen.getByLabelText('Eyes open — trial 1 (seconds)')).toHaveValue(0)
  expect(complete).toBeEnabled()
})

it('bounds automatic page checks and reports a stalled page once without losing answers', () => {
  render(<Harness />)
  open()
  fill()
  vi.useFakeTimers()
  const image = () => document.querySelector('.assessment-paper-art')
  for (const delay of [0, 500, 1500]) {
    fireEvent.error(image())
    act(() => vi.advanceTimersByTime(delay))
    expect(screen.queryByRole('alert')).toBeNull()
  }
  expect(image().src).toMatch(/retry=3$/)
  act(() => vi.advanceTimersByTime(8000))
  expect(screen.getByRole('alert')).toHaveTextContent('Page 1 couldn’t load')
  expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull()
  expect(actions().getByRole('button', { name: 'Complete', exact: true })).toBeDisabled()
  fireEvent.load(image())
  expect(screen.queryByRole('alert')).toBeNull()
  expect(screen.getByLabelText('Eyes open — trial 1 (seconds)')).toHaveValue(0)
})

it('locks prefilled headers, blocks blank balance Save and allows an explicitly saved unchecked hurdle checklist', async () => {
  render(<Harness />); open()
  const details = document.querySelector('.assessment-metadata')
  for (const value of ['Alpha', businessClock().date.split('-').reverse().join('/')]) expect(within(details).getByText(value)).toBeVisible()
  expect(details.querySelectorAll('input, textarea, select, [contenteditable]')).toHaveLength(0)
  fireEvent.click(actions().getByRole('button', { name: 'Complete', exact: true }))
  expect(screen.getByRole('alert')).toHaveTextContent('at least one answer')
  expect(screen.getByRole('dialog', { name: 'Static Balance' })).toBeVisible()
  fireEvent.click(actions().getByRole('button', { name: 'Cancel', exact: true }))
  fireEvent.click(card('Hurdle Step Screen — Not filled'))
  const dialog = document.querySelector('.assessment-dialog')
  expect(dialog.querySelectorAll('input[type="checkbox"]')).toHaveLength(6)
  expect(dialog.querySelector('textarea, input:not([type="checkbox"]), details')).toBeNull()
  expect(within(dialog).queryByText('Additional observations')).not.toBeInTheDocument()
  expect([...dialog.querySelectorAll('input')].every(input => !input.checked)).toBe(true)
  fireEvent.click(actions().getByRole('button', { name: 'Complete', exact: true }))
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Confirm', description: 'Complete' })))
  expect(card('Hurdle Step Screen — Filled')).toHaveFocus()
  fireEvent.click(card('Hurdle Step Screen — Filled'))
  expect([...document.querySelectorAll('.assessment-dialog input')].every(input => !input.checked)).toBe(true)
})

it('keeps couple records and their prefilled identities independent', async () => {
  render(<Harness />); open(); fill(); fireEvent.click(actions().getByRole('button', { name: 'Complete', exact: true }))
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Confirm', description: 'Complete' })))
  const person = screen.getByRole('combobox', { name: 'Select client' })
  expect(person).toHaveDisplayValue('Alpha')
  fireEvent.change(person, { target: { value: '1' } })
  expect(person).toHaveDisplayValue('Beta')
  expect(screen.getAllByRole('button', { name: /— Not filled$/ })).toHaveLength(11)
  open()
  expect(within(document.querySelector('.assessment-metadata')).getByText('Beta')).toBeVisible()
  expect(within(document.querySelector('.assessment-metadata')).queryByText('04/03/1992')).toBeNull()
  expect(screen.getByLabelText('Eyes open — trial 1 (seconds)')).toHaveValue(null)
  fireEvent.click(actions().getByRole('button', { name: 'Cancel', exact: true }))
  fireEvent.change(person, { target: { value: '0' } })
  expect(card('Static Balance — Filled')).toBeVisible()
})

it('Escape keeps the form open and explicit cancellation protects changes until discarded', async () => {
  render(<Harness />); open(); fill()
  fireEvent.keyDown(screen.getByLabelText('Eyes open — trial 1 (seconds)'), { key: 'Escape' })
  expect(screen.queryByRole('dialog', { name: 'Discard form changes?' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Cancel', exact: true }))
  let dialog = screen.getByRole('dialog', { name: 'Discard form changes?' })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Discard form changes?' })).not.toBeInTheDocument())
  expect(screen.getByLabelText('Eyes open — trial 1 (seconds)')).toHaveValue(0)
  fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }))
  dialog = screen.getByRole('dialog', { name: 'Discard form changes?' })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Discard Changes' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(card('Static Balance — Not filled')).toHaveFocus()
})

it('displays saved answers and original headers on profiles without introducing a reassessment edit action', () => {
  const balance = saveAssessment('balance', { date: '2026-09-01', assessor: 'Original Assessor', answers: { eyes_open_1: 0, notes: 'Earlier narrative retained' } })
  render(<Harness readOnly initial={[{ name: 'Alpha', assessments: { balance } }]} />)
  expect(card('Single-Leg Assessment — Not filled')).toBeDisabled()
  fireEvent.click(card('Static Balance — Filled'))
  expect(screen.getByText('0')).toBeVisible()
  expect(within(document.querySelector('.assessment-metadata')).getByText('01/09/2026')).toBeVisible()
  expect(screen.queryByText('Original Assessor')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Complete', exact: true })).not.toBeInTheDocument()
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  expect(screen.queryByText('Earlier narrative retained')).not.toBeInTheDocument()
  expect(balance.answers.notes).toBe('Earlier narrative retained')
})


it('profile Save awaits persistence, retains a failed draft and opens completed forms read-only', async () => {
  let reject, resolve
  const persist = vi.fn().mockImplementationOnce(() => new Promise((_, fail) => { reject = fail }))
    .mockImplementationOnce(() => new Promise(done => { resolve = done }))
  const onEdit = vi.fn()
  function Profile() {
    const [people, setPeople] = useState([{ name: 'Alpha', birthday: '1990-01-02', assessments: {} }])
    return <ActionConfirmationProvider><ClientAssessments people={people} activePerson={0} setActivePerson={() => {}}
      canOpenForm={() => true} renderForm={context => <AssessmentRecordDialog {...context}
        businessDate="2026-09-01" viewer={{ name: 'Owner', role: 'owner' }} services={{}} editable
        onEditChange={onEdit} onSaved={() => {}} onSave={async ({ formId, record }) => {
          await persist(0, formId, record)
          setPeople([{ ...people[0], assessments: { [formId]: { ...record, clientName: 'Alpha' } } }])
        }} />} /></ActionConfirmationProvider>
  }
  render(<Profile />); open(); fill()
  expect(onEdit).toHaveBeenLastCalledWith(true)
  expect(screen.queryByText(/until you select Create Client/)).not.toBeInTheDocument()
  fireEvent.click(actions().getByRole('button', { name: 'Complete', exact: true }))
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Confirm', description: 'Complete' })))
  const decision = within(screen.getByRole('dialog', { name: 'Complete form?' }))
  expect(decision.getByRole('button', { name: 'Confirm' })).toBeDisabled()
  expect(decision.getByRole('button', { name: 'Cancel' })).toBeDisabled()
  expect(decision.getByRole('button', { name: 'Close dialog' })).toBeDisabled()
  expect(decision.getByRole('button', { name: 'Confirm' }).querySelector('.saving-spinner')).toBeVisible()
  expect(document.querySelectorAll('.saving-spinner')).toHaveLength(1)
  expect(document.querySelector('.assessment-dialog .modal-actions')).toHaveTextContent('Complete')
  expect(document.querySelector('.assessment-dialog input[type=number]')).toHaveValue(0)
  fireEvent.click(decision.getByRole('button', { name: 'Cancel' }))
  expect(document.querySelector('.assessment-dialog')).toBeVisible()
  await act(async () => reject(Object.assign(new Error('Storage unavailable'), { status: 409 })))
  expect(screen.getByRole('alert')).toHaveTextContent('Storage unavailable')
  expect(onEdit).toHaveBeenLastCalledWith(true)
  expect(screen.getByLabelText('Eyes open — trial 1 (seconds)')).toHaveValue(0)
  fireEvent.click(actions().getByRole('button', { name: 'Complete', exact: true }))
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Confirm', description: 'Complete' })))
  // Flush both the modal removal and the edit guard's passive cleanup.
  await act(async () => resolve())
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(card('Static Balance — Filled')).toHaveFocus()
  expect(onEdit).toHaveBeenLastCalledWith(false)
  fireEvent.click(card('Static Balance — Filled'))
  expect(screen.queryByRole('spinbutton')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Complete', exact: true })).not.toBeInTheDocument()
  expect(screen.getByLabelText('Eyes open — trial 1 (seconds)')).toHaveTextContent('0')
  expect(persist).toHaveBeenCalledTimes(2)
})
