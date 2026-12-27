import { ASSESSMENT_FORMS } from '../../app/assessmentForms.js'
import { staleEdit } from '../../app/rejectedReview.js'
import { browserReportService } from '../../services/reportService.js'
import { assessmentCommands } from '../../services/apiAssessments.js'
import { ApiError } from '../../services/apiClient.js'
import { directoryId } from '../../test/directory.js'
import { assessmentRevision } from '../../test/assessmentApi.js'
import { File as NodeFile } from 'node:buffer'
import { afterEach, expect, it, vi } from 'vitest'
import { render } from '../../test/renderWithNotifications.jsx'
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { ActionConfirmationProvider } from '../../components/ActionConfirmationProvider.jsx'
import ClientAssessmentWorkspace from './ClientAssessmentWorkspace.jsx'

vi.mock('../../hooks/usePortalActions.js', () => ({ default: () => ({ runAction: operation => operation(), reload: vi.fn() }) }))
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })
const client = { id: 'client', version: 1, status: 'active', people: [{ id: 'person', version: 1, name: 'Client', birthday: '1990-01-01' }] }
const viewer = { name: 'Owner', role: 'owner' }
const records = { businessDate: '2026-10-13', people: client.people.map(person => ({ ...person, assessments: {} })), pending: null }

it('retains edited answers across directory and unrelated notes refreshes without another record load', async () => {
  const services = { readClientAssessments: vi.fn().mockResolvedValue(records), clientService: {} }
  const onEditChange = vi.fn()
  const view = value => <ActionConfirmationProvider><ClientAssessmentWorkspace client={value} viewer={viewer} services={services} generation={1} timeZone="Asia/Singapore" onEditChange={onEditChange} /></ActionConfirmationProvider>
  const { rerender } = render(view(client))
  fireEvent.click(await screen.findByRole('button', { name: 'Static Balance — Not filled', exact: true }))
  fireEvent.change(screen.getByRole('spinbutton', { name: 'Eyes open — trial 1 (seconds)', exact: true }), { target: { value: '7' } })
  rerender(view(structuredClone(client)))
  rerender(view({ ...client, notesAvailable: true, healthNotes: 'Arrived after the form opened', people: client.people.map(person => ({ ...person, healthNotes: 'Private coaching notes' })) }))
  expect(screen.getByRole('spinbutton', { name: 'Eyes open — trial 1 (seconds)', exact: true }).value).toBe('7')
  expect(services.readClientAssessments).toHaveBeenCalledTimes(1)
})

it('keeps confirmed form statuses during import refresh and retires private forms on login change', async () => {
  let resolve
  const pending = new Promise(done => { resolve = done })
  let refresh
  const afterImport = new Promise(done => { refresh = done })
  let refreshSingle
  const afterSingle = new Promise(done => { refreshSingle = done })
  const services = {
    readClientAssessments: vi.fn().mockResolvedValueOnce(records).mockReturnValueOnce(afterImport)
      .mockReturnValueOnce(afterSingle).mockReturnValueOnce(pending),
    clientService: {}, exportAssessmentPdfs: vi.fn(), recoverAssessmentPdfImport: vi.fn().mockResolvedValue({ pending: null }),
    reviewAssessmentPdfs: vi.fn().mockResolvedValue({ expected: 'a'.repeat(64), rows: [{ formId: 'balance', title: 'Static Balance', status: 'replace' }] }),
    importAssessmentPdfs: vi.fn().mockResolvedValue({ saved: ['balance'] }),
  }
  const onEditChange = vi.fn()
  const view = generation => <ActionConfirmationProvider><ClientAssessmentWorkspace client={client} viewer={viewer} services={services} generation={generation} timeZone="Asia/Singapore" onEditChange={onEditChange} /></ActionConfirmationProvider>
  const { rerender } = render(view(1))
  const balance = await screen.findByRole('button', { name: 'Static Balance — Not filled' })
  const file = new NodeFile(['%PDF-test'], '35_Static_Balance_Assessment_Form.pdf', { type: 'application/pdf' })
  fireEvent.change(screen.getByLabelText('Import returned assessment PDFs'), { target: { files: [file] } })
  fireEvent.click(await screen.findByRole('button', { name: 'Import', exact: true }))
  await waitFor(() => expect(services.readClientAssessments).toHaveBeenCalledTimes(2))
  expect(services.importAssessmentPdfs).toHaveBeenCalledOnce()
  expect(balance).toBeInTheDocument()
  expect(balance).toBeDisabled()
  expect(screen.getByText('0 of 11 filled')).toBeVisible()
  expect(screen.queryByText('Loading filled assessment count…')).toBeNull()
  const review = screen.getByRole('dialog')
  expect(review.querySelectorAll('.saving-spinner')).toHaveLength(1)
  expect(review.querySelector('.saving-spinner')).toBeVisible()
  const saving = review.querySelector('.saving-spinner').closest('button')
  expect(saving).toBeDisabled()
  fireEvent.click(saving)
  expect(services.importAssessmentPdfs).toHaveBeenCalledOnce()
  expect(document.querySelector('.assessment-grid .resource-loading')).toBeNull()
  const imported = { ...records, people: [{ ...records.people[0], assessments: {
    balance: { status: 'draft', revisionId: 'imported', answers: { eyes_open_1: 12 }, date: records.businessDate },
  } }] }
  await act(async () => refresh(imported))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByRole('button', { name: 'Static Balance — Draft' })).toBe(balance)
  expect(balance).toBeEnabled()
  fireEvent.click(balance)
  const form = screen.getByRole('dialog', { name: 'Static Balance' })
  fireEvent.change(form.querySelector('input[type=file]'), { target: { files: [file] } })
  fireEvent.click(await screen.findByRole('button', { name: 'Import', exact: true }))
  await waitFor(() => expect(services.readClientAssessments).toHaveBeenCalledTimes(3))
  expect(form).toBeInTheDocument()
  expect(screen.getByRole('dialog', { name: 'Import forms · Client' }).querySelector('.saving-spinner')).toBeVisible()
  expect(document.querySelector('.client-assessments .resource-loading')).toBeNull()
  const revised = structuredClone(imported)
  revised.people[0].assessments.balance.revisionId = 'replaced'
  revised.people[0].assessments.balance.answers.eyes_open_1 = 18
  await act(async () => refreshSingle(revised))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(services.importAssessmentPdfs).toHaveBeenCalledTimes(2)
  fireEvent.click(balance)
  expect(screen.getByRole('dialog', { name: 'Static Balance' })).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Resume Draft' }))
  expect(screen.getByRole('spinbutton', { name: 'Eyes open — trial 1 (seconds)' })).toHaveValue(18)
  rerender(view(2))
  expect(screen.getByText('Loading filled assessment count…')).toBeInTheDocument()
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByRole('button', { name: 'Static Balance — Loading', exact: true })).toBeDisabled()
  expect(screen.getAllByRole('status').length).toBeGreaterThan(1)
  await act(async () => resolve(records))
  expect(screen.queryByRole('dialog')).toBeNull()
})

it.each(['admin', 'trainer'])('keeps saved health forms readable for a %s after revocation without offering any changes', async role => {
  const balance = { status: 'filled', revisionId: 'rev', clientName: 'Client', clientBirthday: '1990-01-01',
    date: '2026-10-13', assessor: 'Owner', answers: { eyes_open_1: 12 } }
  const services = { readClientAssessments: vi.fn().mockResolvedValue({ ...records,
    people: records.people.map(person => ({ ...person, assessments: { balance } })) }),
    recoverAssessmentPdfImport: vi.fn().mockResolvedValue(null), exportAssessmentPdfs: vi.fn().mockResolvedValue([]), clientService: { saveAssessment: vi.fn() } }
  const onEditChange = vi.fn()
  const view = allowed => <ActionConfirmationProvider><ClientAssessmentWorkspace client={client}
    viewer={{ role, name: 'Staff', healthFormExchange: allowed }}
    services={services} generation={1} timeZone="Asia/Singapore" onEditChange={onEditChange} /></ActionConfirmationProvider>
  const { rerender } = render(view(false))
  fireEvent.click(await screen.findByRole('button', { name: 'Static Balance — Filled' }))
  expect(screen.getByRole('dialog')).toBeVisible()
  const controls = () => screen.queryAllByRole('button', { name: /edit|save|complete|resume|import|export/i })
  expect(controls()).toHaveLength(0)
  expect(services.exportAssessmentPdfs).not.toHaveBeenCalled()
  rerender(view(true))
  fireEvent.click(screen.getByRole('button', { name: /edit/i }))
  expect(screen.getByRole('spinbutton', { name: 'Eyes open — trial 1 (seconds)' })).toHaveValue(12)
  rerender(view(false))
  expect(controls()).toHaveLength(0)
  expect(services.clientService.saveAssessment).not.toHaveBeenCalled()
})

it('offers the original form save only for the right partner', async () => {
  const people = [...records.people, { ...records.people[0], id: 'partner', name: 'Partner' }]
  const pending = { id: client.id, assessment: { personId: people[0].id, expectedPersonVersion: 1, formId: 'balance', event: 'draft', record: { answers: { eyes_open_1: 9 } } } }
  const services = { readClientAssessments: vi.fn().mockResolvedValue({ ...records, people, pending }),
    clientService: { saveAssessment: vi.fn() } }
  const show = activePerson => <ActionConfirmationProvider><ClientAssessmentWorkspace client={{ ...client, people }} viewer={viewer} generation={1}
    services={services} activePerson={activePerson} setActivePerson={vi.fn()} onEditChange={vi.fn()} /></ActionConfirmationProvider>
  const view = render(show(1))
  expect(await screen.findByRole('button', { name: 'Static Balance — Not filled' })).toBeEnabled()
  expect(screen.queryByText(/save for Client/)).toBeNull()
  view.rerender(show(0))
  expect(await screen.findByText(/Open Static Balance to check the unconfirmed save for Client/)).toBeVisible()
  expect(screen.queryByRole('button', { name: /check.*save/i })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Static Balance — Not filled' }))
  expect(screen.getByLabelText('Eyes open — trial 1 (seconds)')).toHaveTextContent('9')
  expect(screen.getByRole('button', { name: 'Complete' })).toBeDisabled()
  expect(services.clientService.saveAssessment).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Save as Draft' }))
  await waitFor(() => expect(services.clientService.saveAssessment).toHaveBeenCalledExactlyOnceWith({ ...pending, retryOnly: true }))
})

it('refreshes a late confirmed import after the newer open assessment draft closes', async () => {
  const receipt = Promise.withResolvers()
  const imported = structuredClone(records)
  imported.people[0].assessments.balance = { status: 'draft', revisionId: 'imported', answers: { eyes_open_1: 12 }, date: records.businessDate }
  const services = {
    readClientAssessments: vi.fn().mockResolvedValueOnce(records).mockResolvedValue(imported),
    exportAssessmentPdfs: vi.fn(), importAssessmentPdfs: vi.fn(),
    recoverAssessmentPdfImport: vi.fn().mockReturnValueOnce(receipt.promise).mockResolvedValue({ pending: null }),
  }
  render(<ActionConfirmationProvider><ClientAssessmentWorkspace client={client} viewer={viewer} services={services}
    generation={1} timeZone="Asia/Singapore" onEditChange={vi.fn()} /></ActionConfirmationProvider>)
  fireEvent.click(await screen.findByRole('button', { name: 'Static Balance — Not filled' }))
  const field = screen.getByRole('spinbutton', { name: 'Eyes open — trial 1 (seconds)' })
  fireEvent.change(field, { target: { value: '7' } })
  await act(async () => receipt.resolve({ recovered: { input: { personId: 'person' }, result: { importId: 'original' } } }))
  expect(services.readClientAssessments).toHaveBeenCalledOnce()
  expect(field).toHaveValue(7)
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Discard Changes' }))
  expect(await screen.findByRole('button', { name: 'Static Balance — Draft' })).toBeEnabled()
  expect(services.readClientAssessments).toHaveBeenCalledTimes(2)
  expect(services.importAssessmentPdfs).not.toHaveBeenCalled()
  expect(services.exportAssessmentPdfs).not.toHaveBeenCalled()
})

it('ignores a confirmed import for another client', async () => {
  const services = {
    readClientAssessments: vi.fn().mockResolvedValue(records), exportAssessmentPdfs: vi.fn(),
    recoverAssessmentPdfImport: vi.fn().mockResolvedValue({ recovered: { input: { personId: 'other' }, result: { importId: 'other-import' } } }),
  }
  render(<ClientAssessmentWorkspace client={client} viewer={viewer} services={services} generation={1} timeZone="Asia/Singapore" onEditChange={vi.fn()} />)
  await screen.findByRole('button', { name: 'Static Balance — Not filled' })
  expect(services.recoverAssessmentPdfImport).toHaveBeenCalledOnce()
  expect(services.readClientAssessments).toHaveBeenCalledOnce()
})

it('resumes the selected partner’s own draft when both saves are interrupted', async () => {
  const people = [...records.people, { ...records.people[0], id: 'partner', name: 'Partner' }]
  const pendingForms = people.map((person, index) => ({ id: client.id, assessment: { personId: person.id,
    expectedPersonVersion: 1, formId: 'balance', event: 'draft', record: { answers: { eyes_open_1: index + 3 } } } }))
  const services = { readClientAssessments: vi.fn().mockResolvedValue({ ...records, people, pending: pendingForms[0], pendingForms }),
    clientService: { saveAssessment: vi.fn() } }
  render(<ActionConfirmationProvider><ClientAssessmentWorkspace client={{ ...client, people }} viewer={viewer}
    services={services} activePerson={1} generation={1} setActivePerson={vi.fn()} onEditChange={vi.fn()} /></ActionConfirmationProvider>)
  await screen.findByText(/unconfirmed save for Partner/)
  fireEvent.click(screen.getByRole('button', { name: 'Static Balance — Not filled' }))
  expect(screen.getByLabelText('Eyes open — trial 1 (seconds)')).toHaveTextContent('4')
  fireEvent.click(screen.getByRole('button', { name: 'Save as Draft' }))
  await waitFor(() => expect(services.clientService.saveAssessment).toHaveBeenCalledExactlyOnceWith({ ...pendingForms[1], retryOnly: true }))
})

it.each(['Complete', 'Save as Draft'])('keeps an editable answer and requires a real discard if %s fails before POST', async label => {
  const subject = { ...client, id: directoryId(7), people: [{ ...client.people[0], id: directoryId(3) }] }
  const check = vi.fn().mockRejectedValueOnce(new ApiError('unavailable', 'Unable to verify access.', 503))
    .mockResolvedValue({ user: viewer, sessionGeneration: 1 })
  const saved = assessmentRevision({ answers: { eyes_open_1: 42 },
    ...(label === 'Complete' ? {} : { revision: 1, previous_revision: null, event: 'draft', status: 'draft' }) })
  const post = vi.fn().mockResolvedValue(saved)
  const commands = assessmentCommands({ post }, check)
  const services = { readClientAssessments: vi.fn().mockResolvedValue({ ...records, people: subject.people }),
    clientService: { saveAssessment: vi.fn(input => commands.save(input, 1)) } }
  render(<ActionConfirmationProvider><ClientAssessmentWorkspace client={subject} viewer={viewer} services={services}
    generation={1} timeZone="Asia/Singapore" onEditChange={vi.fn()} /></ActionConfirmationProvider>)
  fireEvent.click(await screen.findByRole('button', { name: 'Static Balance — Not filled' }))
  const field = () => screen.getByLabelText('Eyes open — trial 1 (seconds)')
  fireEvent.change(field(), { target: { value: '42' } })
  fireEvent.click(screen.getByRole('button', { name: label }))
  if (label === 'Complete') fireEvent.click(screen.getByRole('button', { name: 'Confirm', description: 'Complete' }))
  await screen.findByText('Unable to verify access.')
  expect(post).not.toHaveBeenCalled()
  expect(commands.hasPending(subject.id, 1)).toBe(false)
  expect(field()).toHaveValue(42)
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  const discard = await screen.findByRole('dialog', { name: 'Discard form changes?' })
  await act(async () => fireEvent.click(within(discard).getByRole('button', { name: 'Cancel' })))
  expect(field()).toHaveValue(42)
  fireEvent.click(screen.getByRole('button', { name: label }))
  if (label === 'Complete') fireEvent.click(screen.getByRole('button', { name: 'Confirm', description: 'Complete' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(post).toHaveBeenCalledTimes(1)
  expect(post.mock.calls[0][1]).toMatchObject({ answers: saved.answers, event: saved.event })
})

it('keeps the worksheet under one busy confirmation until the updated assessment grid is ready', async () => {
  const refresh = Promise.withResolvers()
  const saveAssessment = vi.fn().mockResolvedValue({})
  const services = {
    readClientAssessments: vi.fn().mockResolvedValueOnce(records).mockReturnValueOnce(refresh.promise),
    clientService: { saveAssessment },
  }
  render(<ActionConfirmationProvider><ClientAssessmentWorkspace client={client} viewer={viewer} services={services}
    generation={1} timeZone="Asia/Singapore" onEditChange={vi.fn()} /></ActionConfirmationProvider>)
  const card = await screen.findByRole('button', { name: 'Static Balance — Not filled' })
  const grid = card.closest('.assessment-grid')
  fireEvent.click(card)
  const field = screen.getByLabelText('Eyes open — trial 1 (seconds)')
  fireEvent.change(field, { target: { value: '11' } })
  const complete = screen.getByRole('button', { name: 'Complete' })
  fireEvent.click(complete)
  const confirm = screen.getByRole('button', { name: 'Confirm', description: 'Complete' })
  await act(async () => fireEvent.click(confirm))
  expect(saveAssessment).toHaveBeenCalledOnce()
  expect(services.readClientAssessments).toHaveBeenCalledTimes(2)
  expect(field).toHaveValue(11)
  expect(complete).toHaveTextContent(/^Complete$/)
  expect(confirm).toBeDisabled()
  expect(confirm.querySelector('.saving-spinner')).toBeVisible()
  expect(document.querySelectorAll('.saving-spinner')).toHaveLength(1)
  expect(document.querySelector('.notification-banner,.resource-loading,.loading-indicator')).toBeNull()
  const saved = { status: 'filled', answers: { eyes_open_1: 11 }, revisionId: 'balance-1' }
  await act(async () => refresh.resolve({ ...records, people: [{ ...client.people[0], assessments: { balance: saved } }] }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByText('Assessment saved.')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Static Balance — Filled' })).toBe(card)
  expect(grid).toBeInTheDocument()
  expect(document.querySelector('.saving-spinner,.resource-loading,.loading-indicator')).toBeNull()
  expect(saveAssessment).toHaveBeenCalledOnce()
})

function observeForms() {
  const visible = new Set()
  vi.stubGlobal('IntersectionObserver', class {
    constructor(callback) { this.fire = () => callback([{ isIntersecting: true }]) }
    observe() { visible.add(this.fire) }
    disconnect() { visible.delete(this.fire) }
  })
  return visible
}

it.each(['completion', 'import'])('waits for an explicit export after a saved %s when the card refresh fails', async operation => {
  vi.stubGlobal('File', NodeFile)
  const visible = observeForms()
  const complete = operation === 'completion'
  const balance = { status: complete ? 'filled' : 'draft', revisionId: 'saved', answers: { eyes_open_1: 11 }, date: records.businessDate }
  const services = {
    readClientAssessments: vi.fn().mockResolvedValueOnce(records).mockRejectedValueOnce(new ApiError('NETWORK_ERROR', 'Offline'))
      .mockResolvedValue({ ...records, people: [{ ...client.people[0], assessments: { balance } }] }),
    clientService: { saveAssessment: vi.fn().mockResolvedValue({}) },
    recoverAssessmentPdfImport: vi.fn().mockResolvedValue({ pending: null }),
    reviewAssessmentPdfs: vi.fn().mockResolvedValue({ expected: 'a'.repeat(64), rows: [{ formId: 'balance', title: 'Static Balance', status: 'replace' }] }),
    importAssessmentPdfs: vi.fn().mockResolvedValue({ saved: ['balance'] }),
    exportAssessmentPdfs: vi.fn().mockResolvedValue(ASSESSMENT_FORMS.map(form => ({ filename: form.source, content: btoa('%PDF-test') }))),
  }
  render(<ActionConfirmationProvider><ClientAssessmentWorkspace client={client} viewer={viewer}
    services={services} generation={1} timeZone="Asia/Singapore" onEditChange={vi.fn()} /></ActionConfirmationProvider>)
  await waitFor(() => expect(visible.size).toBe(1))
  if (complete) {
    fireEvent.click(screen.getByRole('button', { name: 'Static Balance — Not filled' }))
    fireEvent.change(screen.getByLabelText('Eyes open — trial 1 (seconds)'), { target: { value: '11' } })
    fireEvent.click(screen.getByRole('button', { name: 'Complete' }))
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Confirm', description: 'Complete' })))
  } else {
    const file = new NodeFile(['%PDF-test'], '35_Static_Balance_Assessment_Form.pdf', { type: 'application/pdf' })
    fireEvent.change(screen.getByLabelText('Import returned assessment PDFs'), { target: { files: [file] } })
    const save = await screen.findByRole('button', { name: 'Import', exact: true })
    await act(async () => fireEvent.click(save))
  }
  expect(services.readClientAssessments).toHaveBeenCalledTimes(2)
  await act(async () => window.dispatchEvent(new Event('online')))
  expect(screen.getByRole('button', { name: complete ? 'Static Balance — Filled' : 'Static Balance — Draft' })).toBeEnabled()
  expect(complete ? services.clientService.saveAssessment : services.importAssessmentPdfs).toHaveBeenCalledOnce()
  vi.useFakeTimers()
  try {
    for (const show of visible) show()
    await act(async () => vi.advanceTimersByTimeAsync(500))
    expect(services.exportAssessmentPdfs).not.toHaveBeenCalled()
  } finally { vi.useRealTimers() }
  fireEvent.click(screen.getByRole('button', { name: 'Share All 11 Forms' }))
  await screen.findByRole('button', { name: 'Download All as ZIP' })
  expect(services.exportAssessmentPdfs).toHaveBeenCalledOnce()
})

it.each(['remarks', 'revision', 'partner', 'access', 'login'])('scopes interrupted preparation across a %s change', async change => {
  const visible = observeForms()
  const partner = { ...records.people[0], id: 'partner', name: 'Other client' }
  const people = change === 'partner' ? [...records.people, partner] : records.people
  const profile = { ...client, people }
  const services = {
    readClientAssessments: vi.fn().mockResolvedValue({ ...records, people }),
    recoverAssessmentPdfImport: vi.fn().mockResolvedValue({ pending: null }),
    exportAssessmentPdfs: vi.fn().mockRejectedValue(new ApiError('NETWORK_ERROR', 'Interrupted')),
  }
  const page = (updated = false, allowed = true) => <ActionConfirmationProvider><ClientAssessmentWorkspace
    viewer={{ id: 'admin', role: 'admin', healthFormExchange: allowed }} services={services}
    generation={updated && change === 'login' ? 2 : 1} activePerson={updated && change === 'partner' ? 1 : 0}
    client={updated ? { ...profile, version: 2, remarks: 'New notes' } : profile} onEditChange={vi.fn()} />
  </ActionConfirmationProvider>
  const expose = async (newPreparation = true) => {
    await screen.findByRole('button', { name: 'Share All 11 Forms' })
    // A failed preparation keeps its key and does not install a second warm-up observer.
    await waitFor(() => expect(visible.size).toBe(newPreparation ? 1 : 0))
    vi.useFakeTimers()
    try {
      for (const show of visible) show()
      await act(async () => vi.advanceTimersByTimeAsync(500))
    } finally { vi.useRealTimers() }
  }
  const view = render(page())
  await expose()
  expect(services.exportAssessmentPdfs).toHaveBeenCalledOnce()
  if (change === 'access') {
    view.rerender(page(false, false))
    expect(screen.queryByRole('button', { name: 'Share All 11 Forms' })).toBeNull()
  }
  if (change === 'revision') {
    const balance = { status: 'draft', revisionId: 'changed', date: records.businessDate, answers: {} }
    services.readClientAssessments.mockResolvedValue({ ...records, people: [{ ...people[0], assessments: { balance } }] })
  }
  view.rerender(page(true))
  await expose(change !== 'remarks')
  if (change === 'remarks') {
    expect(services.exportAssessmentPdfs).toHaveBeenCalledOnce()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Share All 11 Forms' })))
  }
  expect(services.exportAssessmentPdfs).toHaveBeenCalledTimes(2)
  const [[original], [next]] = services.exportAssessmentPdfs.mock.calls
  expect(next.personId).toBe(change === 'partner' ? partner.id : original.personId)
  expect(next.requestId === original.requestId).toBe(change === 'remarks')
})

it('reuses the current archive when exporting one worksheet after Share All, until import selection', async () => {
  vi.stubGlobal('File', NodeFile)
  const download = vi.spyOn(browserReportService, 'download').mockImplementation(() => {})
  const services = {
    readClientAssessments: vi.fn().mockResolvedValue(records),
    recoverAssessmentPdfImport: vi.fn().mockResolvedValue({ pending: null }),
    exportAssessmentPdfs: vi.fn().mockResolvedValue(ASSESSMENT_FORMS.map(form => ({ filename: form.source, content: btoa('%PDF-test') }))),
  }
  const page = profile => <ActionConfirmationProvider><ClientAssessmentWorkspace client={profile} viewer={viewer}
    services={services} generation={1} onEditChange={vi.fn()} /></ActionConfirmationProvider>
  const view = render(page(client))
  fireEvent.click(await screen.findByRole('button', { name: 'Share All 11 Forms' }))
  await screen.findByRole('button', { name: 'Download All as ZIP' })
  fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }))
  view.rerender(page({ ...client, version: 2, remarks: 'Unrelated profile change' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Static Balance — Not filled' }))
  fireEvent.click(screen.getByRole('button', { name: 'Export this form' }))
  await waitFor(() => expect(download).toHaveBeenCalledOnce())
  expect(download.mock.calls[0][0].name).toBe('35_Static_Balance_Assessment_Form.pdf')
  expect(services.exportAssessmentPdfs).toHaveBeenCalledOnce()
  fireEvent.click(screen.getByRole('button', { name: 'Import this form' }))
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  fireEvent.click(screen.getByRole('button', { name: 'Share All 11 Forms' }))
  await screen.findByRole('button', { name: 'Download All as ZIP' })
  expect(services.exportAssessmentPdfs).toHaveBeenCalledTimes(2)
})

it('shows the submitted name and current business date before confirming a correction', async () => {
  const balance = { status: 'filled', assessor: 'Owner', assessmentId: 'one', revision: 1, revisionId: 'initial',
    date: '2025-01-01', clientName: 'Submitted Name', clientBirthday: '1990-01-03', answers: { eyes_open_1: 12 } }
  const services = { readClientAssessments: vi.fn().mockResolvedValue({ ...records,
    people: records.people.map(person => ({ ...person, assessments: { balance } })) }), clientService: { saveAssessment: vi.fn() } }
  render(<ActionConfirmationProvider><ClientAssessmentWorkspace client={client} viewer={viewer}
    services={services} generation={1} onEditChange={vi.fn()} /></ActionConfirmationProvider>)
  fireEvent.click(await screen.findByRole('button', { name: 'Static Balance — Filled' }))
  expect(screen.getByRole('group', { name: 'Form details' })).toHaveTextContent('01/01/2025')
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
  const details = screen.getByRole('group', { name: 'Form details' })
  expect(details).toHaveTextContent('Submitted Name')
  expect(details).toHaveTextContent('13/10/2026')
  expect(screen.getByRole('spinbutton', { name: 'Eyes open — trial 1 (seconds)' })).toHaveValue(12)
  fireEvent.click(screen.getByRole('button', { name: 'Complete' }))
  expect(await screen.findByRole('dialog', { name: 'Complete form?' })).toHaveTextContent('Submitted Name')
  expect(services.clientService.saveAssessment).not.toHaveBeenCalled()
})

it.each(['new form', 'correction'])('advances the business date on a %s without replacing answers or changing the saved record', async mode => {
  const balance = { status: 'filled', assessor: 'Owner', assessmentId: 'one', revision: 1, revisionId: 'initial',
    date: '2025-01-01', clientName: 'Submitted Name', clientBirthday: '1990-01-03', answers: { eyes_open_1: 12 } }
  const correcting = mode === 'correction'
  const services = { readClientAssessments: vi.fn().mockResolvedValue({ ...records,
    people: records.people.map(person => ({ ...person, assessments: correcting ? { balance } : {} })) }),
    clientService: { saveAssessment: vi.fn() } }
  const view = today => <ActionConfirmationProvider><ClientAssessmentWorkspace client={client} viewer={viewer}
    today={today} services={services} generation={1} onEditChange={vi.fn()} /></ActionConfirmationProvider>
  const { rerender } = render(view(records.businessDate))
  fireEvent.click(await screen.findByRole('button', { name: correcting ? 'Static Balance — Filled' : 'Static Balance — Not filled' }))
  const details = () => screen.getByRole('group', { name: 'Form details' })
  if (correcting) {
    rerender(view('2026-10-14'))
    expect(details()).toHaveTextContent('01/01/2025')
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    expect(details()).toHaveTextContent('14/10/2026')
    expect(details()).toHaveTextContent('Submitted Name')
  }
  const seconds = () => screen.getByRole('spinbutton', { name: 'Eyes open — trial 1 (seconds)' })
  fireEvent.change(seconds(), { target: { value: '17' } })
  rerender(view(correcting ? '2026-10-15' : '2026-10-14'))
  expect(details()).toHaveTextContent(correcting ? '15/10/2026' : '14/10/2026')
  expect(seconds()).toHaveValue(17)
  expect(services.readClientAssessments).toHaveBeenCalledOnce()
  expect(services.clientService.saveAssessment).not.toHaveBeenCalled()
})

it.each([
  ['API', 'state_conflict', 'Complete'],
  ['API', 'assessment_exists', 'Complete'],
  ['API', 'assessment_exists', 'Save as Draft'],
  ['demo', 'STALE_DEMO_RECORD', 'Complete'],
])('retires a rejected %s health form after %s on %s and opens the fresh record', async (mode, code, action) => {
  const failure = mode === 'API' ? new ApiError(code, 'Changed', 409) : staleEdit('Client details changed')
  const saveAssessment = vi.fn().mockRejectedValue(failure)
  const draft = { status: 'draft', clientName: 'Client', clientBirthday: '1990-01-01', revision: 2,
    revisionId: 'new', answers: { eyes_open_1: 19 }, date: records.businessDate }
  const services = { readClientAssessments: vi.fn().mockResolvedValueOnce(records).mockResolvedValueOnce({
    ...records, people: [{ ...records.people[0], assessments: { balance: draft } }],
  }), clientService: { saveAssessment } }
  const revalidate = mode === 'API' ? vi.fn().mockResolvedValue(client) : undefined
  const view = value => <ActionConfirmationProvider><ClientAssessmentWorkspace client={value} viewer={viewer} revalidate={revalidate}
    services={services} generation={1} onEditChange={vi.fn()} /></ActionConfirmationProvider>
  const { rerender } = render(view(client))
  // Demo refreshes the portal snapshot on rejection. Its person identity is
  // unchanged when only the answers were updated by another editor.
  if (mode === 'demo') saveAssessment.mockImplementationOnce(async () => {
    rerender(view({ ...client, people: [{ ...client.people[0], assessments: { balance: draft } }] }))
    throw failure
  })
  fireEvent.click(await screen.findByRole('button', { name: 'Static Balance — Not filled' }))
  fireEvent.change(screen.getByRole('spinbutton', { name: 'Eyes open — trial 1 (seconds)' }), { target: { value: '11' } })
  fireEvent.click(screen.getByRole('button', { name: action }))
  if (action === 'Complete') fireEvent.click(await screen.findByRole('button', { name: 'Confirm' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(screen.getByRole('alert')).toHaveTextContent(mode === 'API'
    ? 'The health form changed and your edits weren’t saved — review the latest details before trying again.'
    : failure.message)
  expect(saveAssessment).toHaveBeenCalledOnce()
  if (revalidate) expect(revalidate).toHaveBeenCalledOnce()
  expect(services.readClientAssessments).toHaveBeenCalledTimes(2)
  expect(services.readClientAssessments).toHaveBeenLastCalledWith(expect.objectContaining({ id: client.id, revalidate: true }))
  fireEvent.click(screen.getByRole('button', { name: 'Static Balance — Draft' }))
  fireEvent.click(screen.getByRole('button', { name: 'Resume Draft' }))
  expect(screen.getByRole('spinbutton', { name: 'Eyes open — trial 1 (seconds)' })).toHaveValue(19)
  expect(saveAssessment).toHaveBeenCalledOnce()
})

it.each(['idle', 'draft', 'complete', 'import'])('losing Manage Health Forms during %s preserves the entered answers and current decision', async mode => {
  const gate = Promise.withResolvers()
  const save = vi.fn(() => gate.promise)
  const services = {
    readClientAssessments: vi.fn().mockResolvedValue(records), clientService: { saveAssessment: save },
    ...(mode === 'import' && {
      exportAssessmentPdfs: vi.fn(), recoverAssessmentPdfImport: vi.fn().mockResolvedValue({ pending: null }),
      reviewAssessmentPdfs: vi.fn().mockResolvedValue({ expected: 'a'.repeat(64), rows: [{ formId: 'balance', title: 'Static Balance', status: 'replace' }] }),
      importAssessmentPdfs: save,
    }),
  }
  const onEditChange = vi.fn()
  const view = healthFormExchange => <ActionConfirmationProvider><ClientAssessmentWorkspace client={client}
    viewer={{ id: 'a', name: 'Admin', role: 'admin', healthFormExchange }} services={services} generation={1}
    timeZone="Asia/Singapore" onEditChange={onEditChange} /></ActionConfirmationProvider>
  const { rerender } = render(view(true))
  const button = name => screen.getByRole('button', { name, exact: true })
  const card = await screen.findByRole('button', { name: 'Static Balance — Not filled' })
  if (mode === 'import') {
    const file = new NodeFile(['%PDF-test'], '35_Static_Balance_Assessment_Form.pdf', { type: 'application/pdf' })
    fireEvent.change(screen.getByLabelText('Import returned assessment PDFs'), { target: { files: [file] } })
    fireEvent.click(await screen.findByRole('button', { name: 'Import', exact: true }))
  } else {
    fireEvent.click(card)
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Eyes open — trial 1 (seconds)' }), { target: { value: '32' } })
    fireEvent.click(button(mode === 'draft' ? 'Save as Draft' : 'Complete'))
    if (mode === 'complete') await act(async () => fireEvent.click(button('Confirm')))
  }
  rerender(view(false))
  if (mode !== 'idle') {
    expect(document.querySelectorAll('.saving-spinner')).toHaveLength(1)
    expect(save).toHaveBeenCalledOnce()
    await act(async () => gate.resolve({}))
    expect(services.readClientAssessments).toHaveBeenCalledTimes(2)
  } else {
    expect(save).not.toHaveBeenCalled()
    expect(button('Confirm')).toBeEnabled()
    await act(async () => fireEvent.click(within(screen.getByRole('dialog', { name: 'Complete form?' })).getByRole('button', { name: 'Cancel' })))
    expect(screen.getByLabelText('Eyes open — trial 1 (seconds)')).toHaveTextContent('32')
    expect(screen.queryByRole('button', { name: 'Complete' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Save as Draft' })).toBeNull()
    rerender(view(true))
    expect(screen.getByRole('spinbutton', { name: 'Eyes open — trial 1 (seconds)' })).toHaveValue(32)
    fireEvent.click(button('Cancel'))
    fireEvent.click(await screen.findByRole('button', { name: 'Discard Changes' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    rerender(view(false))
  }
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(button('Static Balance — Not filled')).toBeDisabled()
  rerender(view(true))
  expect(button('Static Balance — Not filled')).toBeEnabled()
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(save).toHaveBeenCalledTimes(mode === 'idle' ? 0 : 1)
})
