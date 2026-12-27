import { browserReportService } from '../../services/reportService.js'
import { ClientReview } from './useClientDecision.js'
import { assessmentPdfCommands } from '../../services/apiAssessmentPdfs.js'
import { ApiError } from '../../services/apiClient.js'
import { render } from '../../test/renderWithNotifications.jsx'
import { File as NodeFile } from 'node:buffer'
import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import AssessmentPdfExchange from './AssessmentPdfExchange.jsx'
import { ASSESSMENT_FORMS } from '../../app/assessmentForms.js'

afterEach(() => { vi.useRealTimers(); cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })
const person = { id: 'person', version: 1, name: 'Synthetic Client' }
const original = new NodeFile(['%PDF-test'], '35_Static_Balance_Assessment_Form.pdf', { type: 'application/pdf' })
const preview = { expected: 'a'.repeat(64), rows: [{ filename: original.name, formId: 'balance', title: 'Static Balance', status: 'replace', changes: { eyes_open_1: 12 }, reason: 'Replace all answers, including blanks.' }] }
const service = () => ({ recoverAssessmentPdfImport: vi.fn().mockResolvedValue({ pending: null }),
  reviewAssessmentPdfs: vi.fn().mockResolvedValue(preview), importAssessmentPdfs: vi.fn().mockResolvedValue({ saved: ['balance'] }),
  exportAssessmentPdfs: vi.fn().mockResolvedValue(ASSESSMENT_FORMS.map(form => ({ filename: form.source, content: btoa('%PDF-test') }))) })
const show = (services, onSaved = vi.fn()) => render(<AssessmentPdfExchange person={person} services={services} onSaved={onSaved} onEditChange={() => {}} timeZone="Asia/Singapore" />)

it('previews selected forms and saves only after explicit confirmation', async () => {
  const services = service(), onSaved = vi.fn()
  const view = show(services, onSaved)
  const toolbar = screen.getByRole('group', { name: 'Assessment PDFs' })
  const importButton = screen.getByRole('button', { name: 'Import Forms' })
  expect(importButton.querySelector('svg')).toBeInTheDocument()
  const picker = screen.getByLabelText('Import returned assessment PDFs')
  const open = vi.spyOn(picker, 'click').mockImplementationOnce(() => { throw new Error('Blocked') })
  fireEvent.click(importButton)
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not open the file picker')
  fireEvent.click(importButton)
  expect(open).toHaveBeenCalledTimes(2)
  view.rerender(<AssessmentPdfExchange person={person} services={services} onSaved={onSaved} verifying />)
  fireEvent.change(screen.getByLabelText('Import returned assessment PDFs'), { target: { files: [original] } })
  expect(importButton).toHaveAttribute('aria-busy', 'true')
  expect(importButton.querySelector('.saving-spinner')).toBeInTheDocument()
  expect(toolbar.querySelectorAll('.saving-spinner')).toHaveLength(1)
  expect(screen.queryByText(/Preparing forms/)).not.toBeInTheDocument()
  expect(services.reviewAssessmentPdfs).not.toHaveBeenCalled()
  view.rerender(<AssessmentPdfExchange person={person} services={services} onSaved={onSaved} />)
  const dialog = await screen.findByRole('dialog')
  expect(services.reviewAssessmentPdfs).toHaveBeenCalledOnce()
  const shade = dialog.closest('.modal-backdrop')
  fireEvent.pointerDown(shade, { isPrimary: true, button: 0 })
  fireEvent.mouseDown(shade)
  fireEvent.click(shade)
  expect(dialog).toBeVisible()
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
  await screen.findByText('Connection interrupted')
  expect(screen.getByRole('dialog')).toHaveTextContent('Static Balance')
  expect(services.importAssessmentPdfs).toHaveBeenCalledTimes(1)
  fireEvent.click(screen.getByRole('button', { name: 'Import' }))
  await waitFor(() => expect(services.importAssessmentPdfs).toHaveBeenCalledTimes(2))
  expect(services.importAssessmentPdfs.mock.calls[1][0]).toEqual({ ...services.importAssessmentPdfs.mock.calls[0][0], retryOnly: true })
})

it('keeps the original import through a temporary failure and closes confirmation when the command retires', async () => {
  const pending = { personId: person.id, expected: preview.expected, files: [{ filename: original.name, content: btoa('%PDF-test') }] }
  const check = { name: 'Import' }
  for (const [code, status] of [['forbidden', 403], ['state_conflict', 409], ['not_found', 404]]) {
    const services = service(), onSaved = vi.fn()
    services.recoverAssessmentPdfImport.mockResolvedValueOnce({ pending })
    services.importAssessmentPdfs.mockRejectedValueOnce(new Error('Temporarily offline'))
      .mockRejectedValueOnce(Object.assign(new Error('Check again later.'), { code: 'AUTH_BUSY', status: 409, assessmentImportPending: true }))
      .mockRejectedValueOnce(Object.assign(new Error('Review this form again.'), { code, status, assessmentImportPending: false }))
    const view = show(services, onSaved)
    await screen.findByText(/Open Import to check your unconfirmed files/)
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Import Forms' }))
    expect(screen.getByRole('dialog')).toHaveTextContent(original.name)
    expect(services.importAssessmentPdfs).not.toHaveBeenCalled()
    fireEvent.click(await screen.findByRole('button', check))
    await screen.findByText('Temporarily offline')
    fireEvent.click(screen.getByRole('button', check))
    await screen.findByText('Check again later.')
    fireEvent.click(screen.getByRole('button', check))
    await screen.findByText('Review this form again.')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', check)).not.toBeInTheDocument()
    expect(services.importAssessmentPdfs.mock.calls).toEqual(Array.from({ length: 3 }, () => [{ ...pending, retryOnly: true }]))
    expect(onSaved).not.toHaveBeenCalled()
    view.unmount()
  }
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
  expect(button.querySelector('.saving-spinner')).toBeInTheDocument()
  view.rerender(<AssessmentPdfExchange person={person} services={services} verifying />)
  expect(screen.getByRole('dialog')).toContainElement(button)
  expect(screen.getByRole('button', { name: 'Download All as ZIP' })).toBeDisabled()
  await waitFor(() => expect(button).not.toHaveTextContent('Sharing'))
  expect(button.querySelector('.saving-spinner')).toBeVisible()
  expect(button).toBeDisabled()
  view.rerender(<AssessmentPdfExchange person={person} services={services} />)
  expect(button.querySelector('.saving-spinner')).toBeNull()
  expect(share).toHaveBeenCalledOnce()
  expect(share.mock.calls[0][0].files.map(file => file.name)).toEqual(ASSESSMENT_FORMS.map(form => form.source))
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
  view.rerender(<AssessmentPdfExchange person={person} services={services} verifying />)
  fireEvent.click(action)
  expect(action).toHaveAttribute('aria-busy', 'true')
  expect(services.exportAssessmentPdfs).toHaveBeenCalledOnce()
  view.rerender(<AssessmentPdfExchange person={person} services={services} />)
  await screen.findByRole('button', { name: 'Download All as ZIP' })
  expect(services.exportAssessmentPdfs).toHaveBeenCalledTimes(2)
  view.rerender(<AssessmentPdfExchange person={person} services={services} disabled onEditChange={() => {}} />)
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(action).toBeDisabled()
  vi.useFakeTimers()
  view.rerender(<AssessmentPdfExchange person={person} services={services} verifying />)
  fireEvent.click(action)
  act(() => vi.advanceTimersByTime(10000))
  expect(screen.getByRole('alert')).toHaveTextContent('Could not verify access')
  expect(action).toBeEnabled()
  view.rerender(<AssessmentPdfExchange person={person} services={services} />)
  expect(services.exportAssessmentPdfs).toHaveBeenCalledTimes(2)
  view.unmount()
  window.dispatchEvent(new Event('online'))
  expect(services.exportAssessmentPdfs).toHaveBeenCalledTimes(2)
})

it('reuses one manifest after response loss and starts a different request after changing person', async () => {
  vi.stubGlobal('File', NodeFile)
  const services = service()
  services.exportAssessmentPdfs.mockRejectedValueOnce(new Error('Delivery interrupted'))
  const view = show(services)
  const share = () => fireEvent.click(screen.getByRole('button', { name: 'Share All 11 Forms' }))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Share All 11 Forms' })).toBeEnabled())
  share()
  await screen.findByText('Delivery interrupted')
  share()
  await screen.findByRole('button', { name: 'Download All as ZIP' })
  const calls = services.exportAssessmentPdfs.mock.calls
  expect(calls[0][0].requestId).toBeTruthy()
  expect(calls[1][0].requestId).toBe(calls[0][0].requestId)
  view.unmount()
  render(<AssessmentPdfExchange person={{ ...person, id: 'partner' }} services={services} onEditChange={() => {}} />)
  await waitFor(() => expect(screen.getByRole('button', { name: 'Share All 11 Forms' })).toBeEnabled())
  share()
  await screen.findByRole('button', { name: 'Download All as ZIP' })
  expect(calls[2][0].requestId).not.toBe(calls[0][0].requestId)
})

it('opens only the active partner’s pending PDFs and ignores another person’s late receipt', async () => {
  const services = service()
  const firstRead = Promise.withResolvers()
  const second = { ...person, id: 'partner', name: 'Partner' }
  const pending = { personId: second.id, expected: preview.expected, files: [{ filename: original.name, content: btoa('%PDF-second') }] }
  services.recoverAssessmentPdfImport.mockReturnValueOnce(firstRead.promise).mockResolvedValueOnce({ pending })
  const onSaved = vi.fn(), onRecovered = vi.fn()
  const exchange = selected => <AssessmentPdfExchange key={selected.id} person={selected} services={services} onSaved={onSaved} onRecovered={onRecovered} />
  const view = render(exchange(person))
  view.rerender(exchange(second))
  await screen.findByText(/Open Import to check/)
  await act(async () => firstRead.resolve({ recovered: { input: { personId: person.id }, result: { importId: 'first' } } }))
  expect(onRecovered).not.toHaveBeenCalled()
  expect(services.recoverAssessmentPdfImport.mock.calls).toEqual([[{ personId: person.id }], [{ personId: second.id }]])
  fireEvent.click(screen.getByRole('button', { name: 'Import Forms' }))
  expect(screen.getByRole('dialog', { name: 'Import forms · Partner' })).toHaveTextContent(original.name)
  expect(services.importAssessmentPdfs).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Import' }))
  await waitFor(() => expect(onSaved).toHaveBeenCalledOnce())
  expect(services.importAssessmentPdfs).toHaveBeenCalledExactlyOnceWith({ ...pending, retryOnly: true })
})

it('keeps duplicate, renamed and non-PDF files out of review and import', async () => {
  const services = service()
  show(services)
  const pick = files => fireEvent.change(screen.getByLabelText('Import returned assessment PDFs'), { target: { files } })
  pick([original, original])
  expect(await screen.findByRole('alert')).toHaveTextContent('once')
  pick([new NodeFile(['not a PDF'], original.name)])
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('valid PDF content'))
  pick([new NodeFile(['%PDF-1.7'], 'wrong.pdf')])
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('original filename'))
  expect(services.reviewAssessmentPdfs).not.toHaveBeenCalled()
  expect(services.importAssessmentPdfs).not.toHaveBeenCalled()
})

it('does not reopen unrelated files as pending after a receipt outage and same-person import conflict', async () => {
  const subject = { ...person, id: '11111111-2222-4333-8444-555555555555' }
  const originalInput = { personId: subject.id, expected: 'b'.repeat(64),
    files: [{ filename: ASSESSMENT_FORMS[0].source, content: btoa('%PDF-first') }] }
  const http = {
    get: vi.fn().mockRejectedValue(new ApiError('unavailable', 'Could not check the original import.', 503)),
    post: vi.fn().mockRejectedValueOnce(new ApiError('NETWORK_ERROR', 'Lost response')).mockResolvedValue(preview),
  }
  const session = async () => ({ user: { role: 'owner' }, sessionGeneration: 1 })
  const commands = assessmentPdfCommands(http, session, session)
  await expect(commands.import(originalInput, 1)).rejects.toMatchObject({ assessmentImportPending: true })
  const services = { recoverAssessmentPdfImport: ({ personId }) => commands.recover(1, personId),
    reviewAssessmentPdfs: input => commands.review(input, 1), importAssessmentPdfs: input => commands.import(input, 1) }
  const saved = vi.fn()
  render(<AssessmentPdfExchange person={subject} definition={ASSESSMENT_FORMS.find(form => form.id === 'balance')}
    services={services} onSaved={saved} />)
  await screen.findByText('Could not check the original import.')
  const picker = screen.getByLabelText('Import returned assessment PDFs')
  const open = vi.spyOn(picker, 'click')
  const action = screen.getByRole('button', { name: 'Import this form' })
  fireEvent.click(action)
  fireEvent.change(picker, { target: { files: [original] } })
  fireEvent.click(await screen.findByRole('button', { name: 'Import', exact: true }))
  await screen.findByText(/Return to the original entry/)
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  fireEvent.click(action)
  expect(open).toHaveBeenCalledTimes(2)
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(http.post).toHaveBeenCalledTimes(2)
  expect(http.post.mock.calls[1][0]).toMatch(/\/review$/)
  expect(saved).not.toHaveBeenCalled()
})

it.each([
  [true, 'The health forms changed and your edits weren’t saved — review the latest forms before importing again.'],
  [false, 'Your edits weren’t saved and the latest health form details couldn’t be loaded — try again later.'],
])('closes a rejected import after refreshing forms without submitting twice (available %s)', async (available, message) => {
  const services = service(), onRejected = vi.fn(), onSaved = vi.fn()
  const gate = Promise.withResolvers()
  onRejected.mockReturnValue(gate.promise)
  services.importAssessmentPdfs.mockRejectedValueOnce(Object.assign(new Error('Changed'), { status: 409, code: 'state_conflict' }))
  render(<AssessmentPdfExchange person={person} services={services} onRejected={onRejected} onSaved={onSaved} />)
  fireEvent.change(screen.getByLabelText('Import returned assessment PDFs'), { target: { files: [original] } })
  fireEvent.click(await screen.findByRole('button', { name: 'Import' }))
  await waitFor(() => expect(onRejected).toHaveBeenCalledOnce())
  expect(screen.queryByRole('alert')).toBeNull()
  await act(async () => { if (available) gate.resolve({ people: [person] }); else gate.reject(new Error('offline')) })
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByRole('alert')).toHaveTextContent(message)
  expect(onSaved).not.toHaveBeenCalled()
  expect(services.importAssessmentPdfs).toHaveBeenCalledOnce()
})

it('withdraws a pending PDF import when the reviewed person changes', async () => {
  const services = service()
  const page = version => <ClientReview value={{ people: [{ ...person, version }] }}>
    <AssessmentPdfExchange person={person} services={services} />
  </ClientReview>
  const { rerender } = render(page(1))
  fireEvent.change(screen.getByLabelText('Import returned assessment PDFs'), { target: { files: [original] } })
  const dialog = await screen.findByRole('dialog')
  rerender(page(2))
  expect(dialog).not.toBeInTheDocument()
  expect(services.importAssessmentPdfs).not.toHaveBeenCalled()
})

it.each(['download', 'selection', 'preview'])('retires the single worksheet %s if the person changes during preparation', async stage => {
  vi.stubGlobal('File', NodeFile)
  const services = service()
  const gate = Promise.withResolvers()
  const file = new NodeFile(['%PDF-test'], original.name, { type: 'application/pdf' })
  const download = vi.spyOn(browserReportService, 'download').mockImplementation(() => {})
  const read = vi.fn(() => gate.promise)
  if (stage === 'download') services.exportAssessmentPdfs.mockReturnValueOnce(gate.promise)
  if (stage === 'selection') vi.spyOn(file, 'slice').mockReturnValue({ arrayBuffer: read })
  if (stage === 'preview') services.reviewAssessmentPdfs.mockReturnValueOnce(gate.promise)
  const page = version => <ClientReview value={{ people: [{ ...person, version }] }}>
    <AssessmentPdfExchange person={person} definition={ASSESSMENT_FORMS.find(form => form.source === original.name)} services={services} />
  </ClientReview>
  const { rerender } = render(page(1))
  if (stage === 'download') fireEvent.click(screen.getByRole('button', { name: 'Export this form' }))
  else fireEvent.change(screen.getByLabelText('Import returned assessment PDFs'), { target: { files: [file] } })
  await waitFor(() => expect(stage === 'download' ? services.exportAssessmentPdfs : stage === 'preview' ? services.reviewAssessmentPdfs : read).toHaveBeenCalledOnce())
  await act(async () => rerender(page(2)))
  const response = stage === 'download' ? [{ filename: file.name, content: btoa('%PDF-test') }] : stage === 'preview' ? preview : await file.arrayBuffer()
  await act(async () => gate.resolve(response))
  expect(screen.getByRole('alert')).toHaveTextContent('The client changed')
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(services.reviewAssessmentPdfs).toHaveBeenCalledTimes(stage === 'preview' ? 1 : 0)
  expect(services.importAssessmentPdfs).not.toHaveBeenCalled()
  expect(download).not.toHaveBeenCalled()
})
