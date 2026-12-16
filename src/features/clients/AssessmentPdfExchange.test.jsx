import { render } from '../../test/renderWithNotifications.jsx'
import { File as NodeFile } from 'node:buffer'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import AssessmentPdfExchange from './AssessmentPdfExchange.jsx'
import { ASSESSMENT_FORMS } from '../../app/assessmentForms.js'

afterEach(() => { vi.useRealTimers(); cleanup(); vi.unstubAllGlobals() })
const person = { id: 'person', version: 1, name: 'Synthetic Client' }
const original = new NodeFile(['%PDF-test'], '35_Static_Balance_Assessment_Form.pdf', { type: 'application/pdf' })
const preview = { expected: 'a'.repeat(64), rows: [{ filename: original.name, formId: 'balance', title: 'Static Balance', status: 'replace', changes: { eyes_open_1: 12 }, reason: 'Replace all answers, including blanks.' }] }
const service = () => ({ recoverAssessmentPdfImport: vi.fn().mockResolvedValue({ pending: null }),
  reviewAssessmentPdfs: vi.fn().mockResolvedValue(preview), importAssessmentPdfs: vi.fn().mockResolvedValue({ saved: ['balance'] }),
  exportAssessmentPdfs: vi.fn().mockResolvedValue(ASSESSMENT_FORMS.map(form => ({ filename: form.source, content: btoa('%PDF-test') }))) })
const show = (services, onSaved = vi.fn()) => render(<AssessmentPdfExchange person={person} services={services} onSaved={onSaved} onEditChange={() => {}} timeZone="Asia/Singapore" />)

it('previews selected forms and saves only after explicit confirmation', async () => {
  const services = service(), onSaved = vi.fn()
  show(services, onSaved)
  const toolbar = screen.getByRole('group', { name: 'Assessment PDFs' })
  const importButton = screen.getByRole('button', { name: 'Import Forms' })
  expect(importButton.querySelector('svg')).toBeInTheDocument()
  fireEvent.change(screen.getByLabelText('Import returned assessment PDFs'), { target: { files: [original] } })
  expect(importButton).toHaveAttribute('aria-busy', 'true')
  expect(importButton.querySelector('.saving-spinner')).toBeInTheDocument()
  expect(toolbar.querySelectorAll('.saving-spinner')).toHaveLength(1)
  expect(screen.queryByText(/Preparing forms/)).not.toBeInTheDocument()
  const dialog = await screen.findByRole('dialog')
  expect(dialog).toHaveTextContent('Static Balance')
  expect(dialog).toHaveTextContent('Each PDF replaces all answers, including blanks, and saves the form as a draft.')
  expect(dialog).not.toHaveTextContent('12')
  expect(services.importAssessmentPdfs).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Import' }))
  await waitFor(() => expect(onSaved).toHaveBeenCalledOnce())
  expect(services.importAssessmentPdfs.mock.calls[0][0]).toMatchObject({ personId: person.id, expected: preview.expected, files: [{ filename: original.name }] })
})

it('blocks voided-form replacement and retains the exact uncertain import for checking', async () => {
  const services = service()
  services.reviewAssessmentPdfs.mockResolvedValueOnce({ ...preview, rows: [{ ...preview.rows[0], status: 'blocked' }] })
  show(services)
  const choose = () => fireEvent.change(screen.getByLabelText('Import returned assessment PDFs'), { target: { files: [original] } })
  choose()
  expect(await screen.findByRole('button', { name: 'Import' })).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: 'Cancel', exact: true }))
  services.importAssessmentPdfs.mockRejectedValueOnce(new Error('Connection interrupted'))
  choose()
  fireEvent.click(await screen.findByRole('button', { name: 'Import' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Check Original Import' }))
  await waitFor(() => expect(services.importAssessmentPdfs).toHaveBeenCalledTimes(2))
  expect(services.importAssessmentPdfs.mock.calls[1][0]).toEqual(services.importAssessmentPdfs.mock.calls[0][0])
})

it('prepares all original filenames before a separate native-share gesture', async () => {
  vi.stubGlobal('File', NodeFile)
  const share = vi.fn().mockResolvedValue(undefined)
  vi.stubGlobal('navigator', { canShare: () => true, share })
  const services = service()
  services.readOriginalAssessmentPdfs = vi.fn().mockResolvedValue({ items: [], offset: 0, hasMore: false })
  let observe
  vi.stubGlobal('IntersectionObserver', class {
    constructor(callback) { observe = visible => callback([{ isIntersecting: visible }]) }
    observe() {}
    disconnect() {}
  })
  const view = show(services)
  const toolbar = screen.getByRole('group', { name: 'Assessment PDFs' })
  expect(toolbar.querySelectorAll('button')).toHaveLength(2)
  expect(screen.queryByRole('button', { name: /PDF History/ })).not.toBeInTheDocument()
  expect(services.readOriginalAssessmentPdfs).not.toHaveBeenCalled()
  const action = screen.getByRole('button', { name: 'Share All 11 Forms' })
  expect(action.querySelector('svg')).toBeInTheDocument()
  await waitFor(() => expect(observe).toBeDefined())
  vi.useFakeTimers()
  observe(true)
  vi.advanceTimersByTime(490)
  observe(false)
  vi.advanceTimersByTime(600)
  expect(services.exportAssessmentPdfs).not.toHaveBeenCalled()
  // A form can cover the toolbar while it still intersects the viewport.
  observe(true)
  toolbar.setAttribute('inert', '')
  vi.advanceTimersByTime(600)
  expect(services.exportAssessmentPdfs).not.toHaveBeenCalled()
  toolbar.removeAttribute('inert')
  navigator.onLine = false
  observe(true)
  vi.advanceTimersByTime(600)
  expect(services.exportAssessmentPdfs).not.toHaveBeenCalled()
  navigator.onLine = true
  window.dispatchEvent(new Event('online'))
  vi.advanceTimersByTime(500)
  vi.useRealTimers()
  expect(services.exportAssessmentPdfs).toHaveBeenCalledOnce()
  fireEvent.click(action)
  expect(services.exportAssessmentPdfs).toHaveBeenCalledOnce()
  expect(action.querySelector('.saving-spinner')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Import Forms' })).toBeDisabled()
  const button = await screen.findByRole('button', { name: 'Share All 11 PDFs' })
  expect(share).not.toHaveBeenCalled()
  fireEvent.click(button)
  expect(share.mock.calls[0][0].files.map(file => file.name)).toEqual(ASSESSMENT_FORMS.map(form => form.source))
  expect(button.querySelector('.saving-spinner')).toBeInTheDocument()
  await waitFor(() => expect(screen.getByRole('button', { name: 'Download All as ZIP' })).toBeEnabled())
  expect(screen.queryByRole('button', { name: 'Close', exact: true })).not.toBeInTheDocument()
  expect(screen.getByRole('dialog')).toHaveTextContent('Fill in the PDFs digitally and return them with the original filenames.')
  const close = () => fireEvent.click(screen.getByRole('button', { name: 'Close dialog', exact: true }))
  close()
  fireEvent.click(action)
  await screen.findByRole('button', { name: 'Download All as ZIP' })
  expect(services.exportAssessmentPdfs).toHaveBeenCalledOnce()
  close()
  fireEvent.click(screen.getByRole('button', { name: 'Import Forms' }))
  window.dispatchEvent(new Event('online'))
  expect(services.exportAssessmentPdfs).toHaveBeenCalledOnce()
  fireEvent.click(action)
  await screen.findByRole('button', { name: 'Download All as ZIP' })
  expect(services.exportAssessmentPdfs).toHaveBeenCalledTimes(2)
  view.rerender(<AssessmentPdfExchange person={person} services={services} disabled onEditChange={() => {}} />)
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(action).toBeDisabled()
  view.unmount()
  window.dispatchEvent(new Event('online'))
  expect(services.exportAssessmentPdfs).toHaveBeenCalledTimes(2)
})
