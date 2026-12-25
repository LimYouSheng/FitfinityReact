import { render } from '../../test/renderWithNotifications.jsx'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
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
  render(<ActionConfirmationProvider><AssessmentRecordDialog definition={definition} person={person}
    businessDate="2026-10-13" viewer={{ name: 'Current owner' }} timeZone="Asia/Singapore" editable services={{}} {...callbacks} /></ActionConfirmationProvider>)
  return callbacks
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
  await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1))
  expect(onSave).toHaveBeenCalledTimes(1)
  expect(onSave.mock.calls[0][0]).toMatchObject({ expectedPersonVersion: 4, record: { answers: { eyes_open_1: 7 } } })
})
