import { render } from '../../test/renderWithNotifications.jsx'
import { File as NodeFile } from 'node:buffer'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import AssessmentPdfExchange from './AssessmentPdfExchange.jsx'
import { ASSESSMENT_FORMS } from '../../app/assessmentForms.js'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })
const person = { id: 'person', version: 1, name: 'Synthetic Client' }
const original = new NodeFile(['%PDF-test'], '35_Static_Balance_Assessment_Form.pdf', { type: 'application/pdf' })
const preview = { expected: 'a'.repeat(64), rows: [{ filename: original.name, formId: 'balance', title: 'Static Balance', status: 'draft', changes: { eyes_open_1: 12 }, reason: 'Blank fields preserve existing answers.' }] }
const service = () => ({ recoverAssessmentPdfImport: vi.fn().mockResolvedValue({ pending: null }),
  reviewAssessmentPdfs: vi.fn().mockResolvedValue(preview), importAssessmentPdfs: vi.fn().mockResolvedValue({ saved: ['balance'] }),
  exportAssessmentPdfs: vi.fn().mockResolvedValue(ASSESSMENT_FORMS.map(form => ({ filename: form.source, content: btoa('%PDF-test') }))) })
const show = (services, onSaved = vi.fn()) => render(<AssessmentPdfExchange person={person} services={services} onSaved={onSaved} onEditChange={() => {}} timeZone="Asia/Singapore" />)

it('previews imported values and saves only after explicit confirmation', async () => {
  const services = service(), onSaved = vi.fn()
  show(services, onSaved)
  fireEvent.change(screen.getByLabelText('Import returned assessment PDFs'), { target: { files: [original] } })
  expect(await screen.findByRole('dialog')).toHaveTextContent('12')
  expect(services.importAssessmentPdfs).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Save Drafts and Retain PDFs' }))
  await waitFor(() => expect(onSaved).toHaveBeenCalledOnce())
  expect(services.importAssessmentPdfs.mock.calls[0][0]).toMatchObject({ personId: person.id, expected: preview.expected, files: [{ filename: original.name }] })
})

it('blocks completed-form replacement and retains the exact uncertain import for checking', async () => {
  const services = service()
  services.reviewAssessmentPdfs.mockResolvedValueOnce({ ...preview, rows: [{ ...preview.rows[0], status: 'blocked' }] })
  show(services)
  const choose = () => fireEvent.change(screen.getByLabelText('Import returned assessment PDFs'), { target: { files: [original] } })
  choose()
  expect(await screen.findByRole('button', { name: 'Save Drafts and Retain PDFs' })).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: 'Cancel', exact: true }))
  services.importAssessmentPdfs.mockRejectedValueOnce(new Error('Connection interrupted'))
  choose()
  fireEvent.click(await screen.findByRole('button', { name: 'Save Drafts and Retain PDFs' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Check Original Import' }))
  await waitFor(() => expect(services.importAssessmentPdfs).toHaveBeenCalledTimes(2))
  expect(services.importAssessmentPdfs.mock.calls[1][0]).toEqual(services.importAssessmentPdfs.mock.calls[0][0])
})

it('prepares all original filenames before a separate native-share gesture', async () => {
  vi.stubGlobal('File', NodeFile)
  const share = vi.fn().mockResolvedValue(undefined)
  vi.stubGlobal('navigator', { canShare: () => true, share })
  show(service())
  fireEvent.click(screen.getByRole('button', { name: 'Share All 11 Forms' }))
  const button = await screen.findByRole('button', { name: 'Share All 11 PDFs' })
  expect(share).not.toHaveBeenCalled()
  fireEvent.click(button)
  expect(share.mock.calls[0][0].files.map(file => file.name)).toEqual(ASSESSMENT_FORMS.map(form => form.source))
  expect(screen.getByRole('button', { name: 'Download All as ZIP' })).toBeEnabled()
})
