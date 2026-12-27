import { ClientReview } from './useClientDecision.js'
import { render } from '../../test/renderWithNotifications.jsx'
import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { assessmentForm } from '../../app/assessmentForms.js'
import { ActionConfirmationProvider } from '../../components/ActionConfirmationProvider.jsx'
import { assessmentRecord } from '../../services/apiAssessmentRecords.js'
import { assessmentRevision } from '../../test/assessmentApi.js'
import { directoryId } from '../../test/directory.js'
import AssessmentRecordDialog from './AssessmentRecordDialog.jsx'

afterEach(cleanup)
const definition = assessmentForm('balance')
const person = { id: directoryId(3), version: 4, name: 'Current client', birthday: '1990-01-01' }
function show(props = {}) {
  const callbacks = { onSave: vi.fn().mockResolvedValue({}), onClose: vi.fn(), onSaved: vi.fn(), onEditChange: vi.fn(), ...props }
  const dialog = verifying => <ActionConfirmationProvider><AssessmentRecordDialog verifying={verifying} definition={definition} person={person}
    businessDate="2026-10-13" viewer={{ name: 'Current owner' }} timeZone="Asia/Singapore" editable services={{}} {...callbacks} /></ActionConfirmationProvider>
  const view = render(dialog(false))
  return { ...callbacks, verify: checking => view.rerender(dialog(checking)) }
}

it('explicitly saves an empty durable draft with the reviewed person', async () => {
  const actions = show()
  fireEvent.click(screen.getByRole('button', { name: 'Save as Draft', exact: true }))
  await waitFor(() => expect(actions.onSaved).toHaveBeenCalledTimes(1))
  expect(actions.onSave.mock.calls[0][0]).toMatchObject({ personId: person.id, expectedPersonVersion: 4, event: 'draft', formId: 'balance', record: { answers: {} } })
  expect(actions.onSave.mock.calls[0][0]).not.toHaveProperty('assessmentId')
})

it('requires a completion answer and preserves a measured zero', async () => {
  const actions = show()
  fireEvent.click(screen.getByRole('button', { name: 'Complete' }))
  expect(actions.onSave).not.toHaveBeenCalled()
  expect(screen.getByRole('alert').textContent).toContain('Record at least one answer')
  fireEvent.change(screen.getByLabelText('Eyes open — trial 1 (seconds)', { exact: true }), { target: { value: '0' } })
  fireEvent.click(screen.getByRole('button', { name: 'Complete' }))
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Confirm', description: 'Complete' })))
  await waitFor(() => expect(actions.onSaved).toHaveBeenCalledTimes(1))
  expect(actions.onSave.mock.calls[0][0]).toMatchObject({ event: 'completed', record: { answers: { eyes_open_1: 0 } } })
})

it('edits the completed form as a revision without clearing saved answers', async () => {
  const record = assessmentRecord(assessmentRevision({ client_name: 'Original client' }))
  const actions = show({ record })
  expect(screen.getAllByText('Original client').length).toBeGreaterThan(0)
  expect(screen.queryByRole('button', { name: 'Complete' })).toBeNull()
  expect(screen.getByText('Completed')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
  expect(screen.queryByRole('button', { name: 'Save as Draft' })).toBeNull()
  const answer = await screen.findByRole('spinbutton', { name: 'Eyes open — trial 1 (seconds)', exact: true })
  expect(answer.value).toBe('0')
  fireEvent.change(answer, { target: { value: '3' } })
  fireEvent.click(screen.getByRole('button', { name: 'Complete' }))
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Confirm', description: 'Complete' })))
  await waitFor(() => expect(actions.onSaved).toHaveBeenCalled())
  expect(actions.onSave.mock.calls[0][0]).toMatchObject({ assessmentId: record.assessmentId, expectedVersion: record.revision, event: 'correction', reason: expect.any(String), record: { answers: { eyes_open_1: 3 } } })
  expect(record.answers).toEqual({ eyes_open_1: 0 })
})

it('opens a retained draft immediately but blocks submission during scope revalidation', () => {
  const record = assessmentRecord(assessmentRevision({ revision: 1, previous_revision: null, status: 'draft', event: 'draft', answers: {} }))
  const actions = show({ record, saveDisabled: true })
  fireEvent.click(screen.getByRole('button', { name: 'Resume Draft' }))
  expect(screen.getByLabelText('Eyes open — trial 1 (seconds)', { exact: true })).toBeEnabled()
  expect(screen.getByRole('button', { name: 'Save as Draft' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Complete' })).toBeDisabled()
  expect(actions.onSave).not.toHaveBeenCalled()
})

it('resumes a saved draft on the same occasion and version', async () => {
  const record = assessmentRecord(assessmentRevision({ revision: 1, previous_revision: null, status: 'draft', event: 'draft', answers: {} }))
  const actions = show({ record })
  fireEvent.click(screen.getByRole('button', { name: 'Resume Draft' }))
  fireEvent.click(screen.getByRole('button', { name: 'Save as Draft', exact: true }))
  await waitFor(() => expect(actions.onSaved).toHaveBeenCalled())
  expect(actions.onSave.mock.calls[0][0]).toMatchObject({ assessmentId: record.assessmentId, expectedVersion: 1, event: 'draft' })
  expect(actions.onSave.mock.calls[0][0]).not.toHaveProperty('previousAssessmentId')
})

it('keeps inactive records readable without a resume or reassessment action', () => {
  show({ record: assessmentRecord(assessmentRevision()), editable: false })
  expect(screen.queryByRole('button', { name: 'View Assessment History' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Start Reassessment' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Complete' })).toBeNull()
})

it('freezes an uncertain draft and checks its original draft event and answers', async () => {
  const onSave = vi.fn().mockRejectedValueOnce(Object.assign(new Error('Unknown outcome'), { status: 503 })).mockResolvedValue({})
  const actions = show({ onSave })
  fireEvent.click(screen.getByRole('button', { name: 'Save as Draft', exact: true }))
  await screen.findByText('Unknown outcome')
  const check = screen.getByRole('button', { name: 'Save as Draft' })
  expect(check).toBeEnabled()
  expect(screen.queryByRole('spinbutton')).toBeNull()
  expect(screen.getByRole('button', { name: 'Complete' })).toBeDisabled()
  fireEvent.click(check)
  await waitFor(() => expect(actions.onSaved).toHaveBeenCalled())
  expect(onSave.mock.calls[1][0]).toEqual(onSave.mock.calls[0][0])
  expect(onSave.mock.calls[1][0].event).toBe('draft')
  expect(onSave.mock.calls[1][1]).toBe(true)
})

it('shows completion and field progress without a revision browser or new assessment action', () => {
  const record = assessmentRecord(assessmentRevision({ client_name: 'Original client' }))
  const services = { readAssessmentHistory: vi.fn() }
  show({ record, services })
  expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '17')
  expect(screen.getByText('Completed')).toBeVisible()
  expect(screen.queryByRole('button', { name: /History|Reassessment/ })).toBeNull()
  expect(services.readAssessmentHistory).not.toHaveBeenCalled()
  expect(screen.getByRole('button', { name: 'Edit' })).toBeEnabled()
})

it('retains assessment answers while authority revalidation blocks draft and completion saves', async () => {
  const onSave = vi.fn().mockResolvedValue({}), onClose = vi.fn(), onSaved = vi.fn(), onEditChange = vi.fn()
  const page = saveDisabled => <ActionConfirmationProvider><AssessmentRecordDialog definition={definition} person={person}
    businessDate="2026-10-13" viewer={{ name: 'Current owner' }} timeZone="Asia/Singapore" editable services={{}}
    saveDisabled={saveDisabled} onSave={onSave} onClose={onClose} onSaved={onSaved} onEditChange={onEditChange} /></ActionConfirmationProvider>
  const view = render(page(false))
  fireEvent.change(screen.getByLabelText('Eyes open — trial 1 (seconds)', { exact: true }), { target: { value: '7' } })
  view.rerender(page(true))
  expect(screen.getByRole('button', { name: 'Complete' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Save as Draft' })).toBeDisabled()
  expect(screen.getByLabelText('Eyes open — trial 1 (seconds)', { exact: true })).toHaveValue(7)
  fireEvent.click(screen.getByRole('button', { name: 'Complete' }))
  expect(onSave).not.toHaveBeenCalled()
  view.rerender(page(false))
  fireEvent.click(screen.getByRole('button', { name: 'Complete' }))
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Confirm', description: 'Complete' })))
  await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1))
  expect(onSave).toHaveBeenCalledTimes(1)
  expect(onSave.mock.calls[0][0]).toMatchObject({ expectedPersonVersion: 4, record: { answers: { eyes_open_1: 7 } } })
})

it('keeps the exact draft after cancelling completion and confirms it only once on rapid taps', async () => {
  const pending = Promise.withResolvers()
  const actions = show({ onSave: vi.fn(() => pending.promise) })
  const field = screen.getByLabelText('Eyes open — trial 1 (seconds)')
  fireEvent.change(field, { target: { value: '8' } })
  const complete = screen.getByRole('button', { name: 'Complete' })
  fireEvent.click(complete)
  const review = () => within(screen.getByRole('dialog', { name: 'Complete form?' }))
  expect(review().getByText('Mark Static Balance as complete for Current client?')).toBeVisible()
  expect(actions.onSave).not.toHaveBeenCalled()
  fireEvent.click(review().getByRole('button', { name: 'Cancel' }))
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Complete form?' })).toBeNull())
  expect(field).toHaveValue(8)
  expect(field).toBeEnabled()
  expect(actions.onSave).not.toHaveBeenCalled()
  fireEvent.click(complete)
  const confirm = review().getByRole('button', { name: 'Confirm' })
  await act(async () => { fireEvent.click(confirm); fireEvent.click(confirm) })
  expect(actions.onSave).toHaveBeenCalledOnce()
  expect(actions.onSaved).not.toHaveBeenCalled()
  expect(field).toBeInTheDocument()
  expect(field).toHaveValue(8)
  expect(complete).toHaveTextContent(/^Complete$/)
  expect(document.querySelectorAll('.saving-spinner')).toHaveLength(1)
  expect(confirm.querySelector('.saving-spinner')).toBeVisible()
  expect(confirm).toBeDisabled()
  await act(async () => pending.resolve({}))
  expect(actions.onSaved).toHaveBeenCalledOnce()
  expect(actions.onClose).toHaveBeenCalledOnce()
})

it('withdraws a pending completion when authority changes before confirmation', async () => {
  const onSave = vi.fn()
  const form = blocked => <ActionConfirmationProvider><AssessmentRecordDialog definition={definition}
    person={person} businessDate="2026-10-13" viewer={{ name: 'Owner' }} timeZone="Asia/Singapore" editable services={{}}
    saveDisabled={blocked} onEditChange={vi.fn()} onSave={onSave} /></ActionConfirmationProvider>
  const view = render(form(false))
  const field = screen.getByLabelText('Eyes open — trial 1 (seconds)')
  fireEvent.change(field, { target: { value: '3' } })
  fireEvent.click(screen.getByRole('button', { name: 'Complete' }))
  const decision = screen.getByRole('button', { name: 'Confirm' })
  view.rerender(form(true))
  await waitFor(() => expect(decision).not.toBeInTheDocument())
  expect(onSave).not.toHaveBeenCalled()
  expect(field).toHaveValue(3)
  expect(screen.getByRole('button', { name: 'Complete' })).toBeDisabled()
})

it('keeps the completed answers ready while the same client access is rechecked', async () => {
  const { verify, onSave } = show()
  fireEvent.change(screen.getByLabelText('Eyes open — trial 1 (seconds)', { exact: true }), { target: { value: '8' } })
  fireEvent.click(screen.getByRole('button', { name: 'Complete' }))
  const confirm = screen.getByRole('button', { name: 'Confirm', description: 'Complete' })
  verify(true)
  expect(confirm).toBeDisabled()
  expect(within(screen.getByRole('dialog', { name: 'Complete form?' })).getByRole('button', { name: 'Cancel' })).toBeEnabled()
  fireEvent.click(confirm)
  expect(onSave).not.toHaveBeenCalled()
  verify(false)
  expect(screen.getByRole('button', { name: 'Confirm', description: 'Complete' })).toBe(confirm)
  await act(async () => fireEvent.click(confirm))
  expect(onSave).toHaveBeenCalledTimes(1)
  expect(onSave.mock.calls[0][0].record.answers.eyes_open_1).toBe(8)
})

it.each([true, false])('pauses a decision to leave the worksheet while checking access (unconfirmed %s)', async pending => {
  const { verify, onClose, onSave } = show(pending
    ? { pending: { event: 'draft', record: { date: '2026-10-13', answers: { eyes_open_1: 7 } } } }
    : {})
  const answer = () => screen.getByLabelText('Eyes open — trial 1 (seconds)')
  if (!pending) fireEvent.change(answer(), { target: { value: '7' } })
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  const dialog = within(screen.getByRole('dialog', { name: pending ? 'Leave this form?' : 'Discard form changes?' }))
  const leave = dialog.getByRole('button', { name: pending ? 'Leave Form' : 'Discard Changes' })
  const cancel = dialog.getByRole('button', { name: 'Cancel' })
  verify(true)
  expect(leave).toBeDisabled()
  expect(cancel).toBeEnabled()
  verify(false)
  expect(leave).toBeVisible()
  expect(leave).toBeEnabled()
  await act(async () => fireEvent.click(cancel))
  if (pending) expect(answer()).toHaveTextContent('7')
  else expect(answer()).toHaveValue(7)
  expect(onSave).not.toHaveBeenCalled()
  expect(onClose).not.toHaveBeenCalled()
})

it('retires completion only when the selected person changes', async () => {
  const actions = { onEditChange: vi.fn(), onClose: vi.fn(), onSave: vi.fn() }
  const page = version => <ActionConfirmationProvider><ClientReview value={{ people: [{ ...person, version }, { id: 'other', version: 9 }] }}>
    <AssessmentRecordDialog definition={definition} person={person} businessDate="2026-10-13"
      viewer={{ name: 'Owner' }} timeZone="Asia/Singapore" editable services={{}} {...actions} />
  </ClientReview></ActionConfirmationProvider>
  const { rerender } = render(page(4))
  const field = screen.getByLabelText('Eyes open — trial 1 (seconds)')
  fireEvent.change(field, { target: { value: '12' } })
  fireEvent.click(screen.getByRole('button', { name: 'Complete' }))
  const confirm = screen.getByRole('button', { name: 'Confirm' })
  rerender(page(4))
  expect(confirm).toBeEnabled()
  expect(actions.onClose).not.toHaveBeenCalled()
  await act(async () => rerender(page(5)))
  expect(confirm).not.toBeInTheDocument()
  expect(actions.onClose).toHaveBeenCalledExactlyOnceWith()
  expect(actions.onSave).not.toHaveBeenCalled()
})
