import ClientProfileTabs from './ClientProfileTabs.jsx'
import { progressReportCommands } from '../../services/apiProgressReports.js'
import { ApiError } from '../../services/apiClient.js'
import { directoryId } from '../../test/directory.js'
import { render } from '../../test/renderWithNotifications.jsx'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { PortalData } from '../../hooks/usePortalData.js'
import StrengthProgress from './StrengthProgress.jsx'
import PackageProgress from './PackageProgress.jsx'
import { progressReportPdf } from './progressReportPdf.jsx'

vi.mock('./progressReportPdf.jsx', () => ({ progressReportPdf: vi.fn() }))
beforeEach(() => { vi.mocked(progressReportPdf).mockReset().mockResolvedValue(new Blob(['%PDF-1.4'], { type: 'application/pdf' })) })

const client = { id: 'c1', name: 'Amanda Lim', phone: '+65 91234567', strengthProgress: [{ id: 'squat', name: 'Squat', points: [{ id: 'p1', date: '2026-09-01', load: 20, reps: 8, sets: 3 }] }] }
const owner = { id: 'u-owner', role: 'owner' }
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

function nativeShare(share = vi.fn().mockResolvedValue(), canShare = vi.fn().mockReturnValue(true)) {
  vi.stubGlobal('navigator', { share, canShare })
  return share
}

async function prepareShare() {
  const button = screen.getByRole('button', { name: 'Share Progress Report PDF' })
  await waitFor(() => expect(button).toBeEnabled())
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  return button
}

it('opens one exercise chart at a time from compact rows and refreshes its values without closing it', () => {
  const data = { ...client, strengthProgress: [...client.strengthProgress,
    { id: 'row', name: 'Seated Row', points: [{ id: 'row-1', date: '2026-09-01', load: 30 }] }] }
  const view = render(<StrengthProgress client={data} user={owner} />)
  expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
  expect(screen.queryByRole('img')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Show Squat progress chart', exact: true }))
  expect(screen.getByRole('img', { name: 'Squat load progress chart' })).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Show Seated Row progress chart', exact: true }))
  expect(screen.queryByRole('img', { name: 'Squat load progress chart' })).not.toBeInTheDocument()
  expect(screen.getAllByRole('img')).toHaveLength(1)
  const refreshed = structuredClone(data)
  refreshed.strengthProgress[1].points.push({ id: 'row-2', date: '2026-09-02', load: 35 })
  view.rerender(<StrengthProgress client={refreshed} user={owner} />)
  expect(screen.getByRole('button', { name: 'Hide Seated Row progress chart' })).toHaveTextContent('35 kg')
  expect(document.querySelector('.strength-chart-summary')).toHaveTextContent('Completed2')
  fireEvent.click(screen.getByRole('button', { name: 'Hide Seated Row progress chart', exact: true }))
  expect(screen.queryByRole('img')).not.toBeInTheDocument()
})

it('exports every exercise through the unchanged PDF renderer even when all charts are collapsed', async () => {
  nativeShare()
  const data = { ...client, strengthProgress: [...client.strengthProgress,
    { id: 'row', name: 'Seated Row', points: [{ id: 'row-1', date: '2026-09-01', load: 30 }] }] }
  const save = vi.fn().mockResolvedValue({})
  render(<StrengthProgress client={data} user={owner} onRecordAction={save} timeZone="Asia/Singapore" />)
  await waitFor(() => expect(screen.getByRole('button', { name: 'Share Progress Report PDF' })).toBeEnabled())
  fireEvent.click(screen.getByRole('button', { name: 'Share Progress Report PDF' }))
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1))
  expect(progressReportPdf).toHaveBeenCalledExactlyOnceWith(data, { timeZone: 'Asia/Singapore' })
  expect(screen.queryByRole('img')).not.toBeInTheDocument()
})

it('shows Share without an import-like download control and never starts a download', async () => {
  const share = nativeShare()
  const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  const save = vi.fn().mockResolvedValue({})
  render(<StrengthProgress client={client} user={owner} onRecordAction={save} />)
  expect(screen.queryByRole('button', { name: /download|open pdf/i })).not.toBeInTheDocument()
  fireEvent.click(await prepareShare())
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1))
  expect(save.mock.calls[0][0].kind).toBe('pdf_share_opened')
  expect(share).toHaveBeenCalledTimes(1)
  expect(download).not.toHaveBeenCalled()
  expect(screen.queryByRole('button', { name: /download|open pdf/i })).not.toBeInTheDocument()
})

it('shares the generated PDF file after an explicit click and does not log a cancelled share', async () => {
  const share = nativeShare(vi.fn().mockRejectedValueOnce(new DOMException('Cancelled', 'AbortError')).mockResolvedValue())
  const save = vi.fn().mockResolvedValue({})
  render(<StrengthProgress client={client} user={owner} onRecordAction={save} />)
  const button = await prepareShare()
  expect(share).not.toHaveBeenCalled()
  fireEvent.click(button)
  await waitFor(() => expect(button).toBeEnabled())
  expect(save).not.toHaveBeenCalled()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  fireEvent.click(button)
  expect(share).toHaveBeenCalledTimes(2)
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1))
  const file = share.mock.calls[0][0].files[0]
  expect(file).toBeInstanceOf(File)
  expect(file.name).toBe('amanda-lim-progress-report.pdf')
  expect(file.type).toBe('application/pdf')
  expect(file.size).toBe(8)
  expect(share.mock.calls[0][0]).toEqual({ files: [file] })
  expect(share.mock.calls[1][0].files[0]).toBe(file)
  expect(progressReportPdf).toHaveBeenCalledWith(client, { timeZone: undefined })
  expect(progressReportPdf).toHaveBeenCalledTimes(1)
  expect(save.mock.calls[0][0].kind).toBe('pdf_share_opened')
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(screen.queryByText(/sent|delivered/i)).not.toBeInTheDocument()
})

it('offers the PDF viewer if the device cannot check file sharing', async () => {
  const share = nativeShare(vi.fn(), vi.fn(() => { throw new Error('Unsupported') }))
  const objectUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:report')
  const open = vi.spyOn(window, 'open').mockReturnValue({ opener: null })
  const save = vi.fn()
  render(<StrengthProgress client={client} user={owner} onRecordAction={save} />)
  fireEvent.click(await prepareShare())
  fireEvent.click(await screen.findByRole('button', { name: 'Open PDF' }))
  expect(open).toHaveBeenCalledWith('blob:report', '_blank')
  expect(objectUrl.mock.calls[0][0]).toMatchObject({ name: 'amanda-lim-progress-report.pdf', type: 'application/pdf', size: 8 })
  expect(progressReportPdf).toHaveBeenCalledTimes(1)
  expect(share).not.toHaveBeenCalled()
  expect(save).not.toHaveBeenCalled()
})

it('rejects unsupported direct sharing without recording an event and offers the PDF viewer', async () => {
  const share = nativeShare(vi.fn(), vi.fn().mockReturnValue(false))
  const save = vi.fn()
  render(<StrengthProgress client={{ ...client, reportPackageId: 'purchase' }} user={owner} onRecordAction={save} />)
  const button = await prepareShare()
  for (let click = 0; click < 2; click += 1) {
    fireEvent.click(button)
    await screen.findByText('PDF sharing is unavailable in this browser. Open the PDF to save a copy.')
    await waitFor(() => expect(button).toBeEnabled())
  }
  expect(screen.getByRole('button', { name: 'Open PDF' })).toBeEnabled()
  expect(screen.queryByRole('button', { name: /download/i })).not.toBeInTheDocument()
  expect(share).not.toHaveBeenCalled()
  expect(save).not.toHaveBeenCalled()
  expect(progressReportPdf).toHaveBeenCalledTimes(1)
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.queryByText(/sent|delivered/i)).not.toBeInTheDocument()
})

it('retries a failed native share separately from its history without sharing or rendering twice', async () => {
  const share = nativeShare(vi.fn().mockRejectedValueOnce(new DOMException('Sharing is unavailable.', 'NotAllowedError')).mockResolvedValue())
  const save = vi.fn().mockRejectedValueOnce(new Error('Offline')).mockResolvedValue({})
  render(<StrengthProgress client={client} user={owner} onRecordAction={save} />)
  const button = await prepareShare()
  fireEvent.click(button)
  await screen.findByText('Your browser blocked file sharing. Open the PDF to save a copy.')
  expect(save).not.toHaveBeenCalled()
  fireEvent.click(button)
  await screen.findByText('PDF share opened, but its history could not be saved.')
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  fireEvent.click(screen.getByRole('button', { name: 'Share Progress Report PDF' }))
  await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
  expect(share).toHaveBeenCalledTimes(2)
  expect(progressReportPdf).toHaveBeenCalledTimes(1)
  expect(save).toHaveBeenCalledTimes(2)
  expect(save.mock.calls[1][0]).toEqual(save.mock.calls[0][0])
})

it('retries PDF preparation and ignores late renders after changing packages or leaving Progress', async () => {
  const share = nativeShare(), save = vi.fn()
  let finish
  vi.mocked(progressReportPdf).mockRejectedValueOnce(new Error('Could not render chart.')).mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  const view = render(<StrengthProgress client={client} user={owner} onRecordAction={save} />)
  await screen.findByText('Could not render chart.')
  fireEvent.click(screen.getByRole('button', { name: 'Share Progress Report PDF' }))
  await waitFor(() => expect(progressReportPdf).toHaveBeenCalledTimes(2))
  const preparationStatus = screen.getByRole('status')
  expect(preparationStatus).toHaveTextContent('Preparing PDF')
  view.rerender(<StrengthProgress client={{ ...client, reportPackageId: 'next' }} user={owner} onRecordAction={save} />)
  const button = await prepareShare()
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  expect(preparationStatus).not.toBeInTheDocument()
  await act(async () => finish(new Blob(['old PDF'], { type: 'application/pdf' })))
  fireEvent.click(button)
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1))
  expect(share.mock.calls[0][0].files[0].size).toBe(8)
  expect(save.mock.calls[0][0].packageId).toBe('next')
  let last
  vi.mocked(progressReportPdf).mockImplementationOnce(() => new Promise(resolve => { last = resolve }))
  view.rerender(<StrengthProgress client={{ ...client, reportPackageId: 'last' }} user={owner} onRecordAction={save} />)
  await waitFor(() => expect(progressReportPdf).toHaveBeenCalledTimes(4))
  view.unmount()
  await act(async () => last(new Blob(['late PDF'])))
  expect(share).toHaveBeenCalledTimes(1)
  expect(save).toHaveBeenCalledTimes(1)
})

it.each(['trainer', 'owner'])('keeps report history out of %s progress', role => {
  const load = vi.fn()
  const view = render(<StrengthProgress client={client} user={{ role }} onLoadHistory={load} />)
  for (const strengthProgress of [client.strengthProgress, []]) {
    view.rerender(<StrengthProgress client={{ ...client, strengthProgress }} user={{ role }} onLoadHistory={load} />)
    expect(screen.queryByRole('button', { name: /history/i })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Export/WhatsApp history')).not.toBeInTheDocument()
  }
  expect(load).not.toHaveBeenCalled()
})

it('does not log a failed PDF render and permits retrying the export', async () => {
  nativeShare()
  vi.mocked(progressReportPdf).mockRejectedValueOnce(new Error('The progress chart could not be rendered.'))
  const save = vi.fn()
  render(<StrengthProgress client={client} user={owner} onRecordAction={save} />)
  await screen.findByText('The progress chart could not be rendered.')
  expect(save).not.toHaveBeenCalled()
  expect(screen.getByRole('button', { name: 'Share Progress Report PDF' })).toBeEnabled()
  expect(screen.queryByRole('button', { name: /Retry/i })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Share Progress Report PDF' }))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Share Progress Report PDF' })).toBeEnabled())
  fireEvent.click(screen.getByRole('button', { name: 'Share Progress Report PDF' }))
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1))
})

it('opens the prepared PDF synchronously for the browser viewer and reports blocked pop-ups without claiming a share', async () => {
  nativeShare(vi.fn(), vi.fn().mockReturnValue(false))
  const objectUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:prepared-pdf')
  const popup = { opener: window }
  const open = vi.spyOn(window, 'open').mockReturnValueOnce(null).mockReturnValueOnce(popup)
  const save = vi.fn()
  render(<StrengthProgress client={client} user={owner} onRecordAction={save} />)
  fireEvent.click(await prepareShare())
  const button = await screen.findByRole('button', { name: 'Open PDF' })
  await waitFor(() => expect(button).toBeEnabled())
  fireEvent.click(button)
  expect(open).toHaveBeenCalledWith('blob:prepared-pdf', '_blank')
  expect(screen.getByRole('alert')).toHaveTextContent('PDF window was blocked')
  fireEvent.click(button)
  expect(open).toHaveBeenCalledTimes(2)
  expect(popup.opener).toBeNull()
  expect(objectUrl.mock.calls[1][0]).toBe(objectUrl.mock.calls[0][0])
  expect(progressReportPdf).toHaveBeenCalledTimes(1)
  expect(save).not.toHaveBeenCalled()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

it('paginates exercises while exporting every exercise from any page', async () => {
  nativeShare()
  const data = { ...client, reportPackageId: 'purchase', strengthProgress: Array.from({ length: 12 }, (_, index) => ({
    id: `exercise-${index}`, name: `Exercise ${index}`, points: [{ id: `point-${index}`, date: '2026-09-01', load: index + 1, packageId: 'purchase' }],
  })) }
  const record = vi.fn().mockResolvedValue()
  render(<StrengthProgress client={data} user={owner} onRecordAction={record} />)
  const exercises = screen.getByLabelText('Strength progress')
  expect(exercises.querySelectorAll('.strength-progress-item')).toHaveLength(10)
  fireEvent.click(within(exercises).getByRole('button', { name: 'Next' }))
  expect(exercises.querySelectorAll('.strength-progress-item')).toHaveLength(2)
  fireEvent.click(screen.getByRole('button', { name: 'Show Exercise 11 progress chart' }))
  expect(screen.getByRole('button', { name: 'Hide Exercise 11 progress chart' })).toHaveAttribute('aria-expanded', 'true')
  await waitFor(() => expect(screen.getByRole('button', { name: 'Share Progress Report PDF' })).toBeEnabled())
  fireEvent.click(screen.getByRole('button', { name: 'Share Progress Report PDF' }))
  await waitFor(() => expect(record).toHaveBeenCalledTimes(1))
  expect(progressReportPdf.mock.calls[0][0].strengthProgress).toEqual(data.strengthProgress)
  expect(within(exercises).getByLabelText('List pages')).toHaveTextContent('Page 2 of 2')
})

it('requires an explicit tap after approval and never offers the unapproved PDF as a fallback', async () => {
  const share = nativeShare()
  const save = vi.fn().mockResolvedValue()
  const services = {
    prepareReportSharing: vi.fn()
      .mockRejectedValueOnce(Object.assign(new Error(), { code: 'APPROVAL_PENDING' }))
      .mockResolvedValue({ inputs: { client, timeZone: 'Asia/Singapore' } }),
    sendReportEmail: vi.fn(),
  }
  render(<PortalData.Provider value={{ services }}>
    <StrengthProgress client={client} onRecordAction={save} timeZone="Asia/Singapore" />
  </PortalData.Provider>)
  const button = await prepareShare()
  expect(screen.queryByRole('button', { name: /email/i })).not.toBeInTheDocument()
  expect(button.closest('.strength-progress-actions').querySelectorAll('button')).toHaveLength(1)
  fireEvent.click(button)
  expect(await screen.findByText(/Waiting for Owner approval/)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /Open PDF|Download/i })).toBeNull()
  fireEvent.click(button)
  expect(await screen.findByText(/Tap Share again/)).toBeInTheDocument()
  expect(share).not.toHaveBeenCalled()
  fireEvent.click(button)
  expect(share).toHaveBeenCalledWith({ files: [expect.objectContaining({ type: 'application/pdf' })] })
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1))
  expect(screen.queryByText(/Tap Share again/)).toBeNull()
  expect(services.sendReportEmail).not.toHaveBeenCalled()
})

it('resumes a pending history entry after remount with one busy action and no second native share', async () => {
  const share = nativeShare()
  const pending = { id: 'report-original', kind: 'pdf_share_opened', packageId: 'first' }
  const peekRecovery = vi.fn().mockReturnValue(pending)
  const deferred = Promise.withResolvers()
  const save = vi.fn(() => deferred.promise)
  render(<PortalData value={{ services: { peekRecovery }, snapshot: { user: owner } }}>
    <StrengthProgress client={{ ...client, reportPackageId: 'first' }} user={owner} onRecordAction={save} />
  </PortalData>)
  const button = await prepareShare()
  expect(peekRecovery).toHaveBeenCalledWith({ resource: 'progressReport', id: client.id, packageId: 'first' })
  expect(save).not.toHaveBeenCalled()
  fireEvent.click(button)
  expect(button).toBeDisabled()
  expect(button.querySelector('.saving-spinner')).toBeVisible()
  fireEvent.click(button)
  expect(save).toHaveBeenCalledExactlyOnceWith(pending, { retryOnly: true })
  await act(async () => deferred.resolve({}))
  expect(share).not.toHaveBeenCalled()
})

it('guards an active native share but lets another purchase finish during a receipt outage', async () => {
  const opening = Promise.withResolvers()
  const share = nativeShare(vi.fn().mockReturnValueOnce(opening.promise).mockResolvedValue(undefined))
  let pending
  const services = { peekRecovery: ({ resource, packageId }) => resource === 'progressReportPending' ? pending?.packageId === packageId : pending }
  const save = vi.fn().mockImplementationOnce(async action => {
    pending = action
    throw new Error('Connection lost')
  }).mockImplementation(async action => { if (action.id === pending?.id) pending = null })
  const view = id => <PortalData value={{ services, snapshot: { user: owner } }}>
    <StrengthProgress key={id} client={{ ...client, reportPackageId: id }} user={owner} onRecordAction={save} />
  </PortalData>
  const { rerender } = render(view('first'))
  fireEvent.click(await prepareShare())
  expect(share).toHaveBeenCalledOnce()
  rerender(view('second'))
  fireEvent.click(await prepareShare())
  await screen.findByText(/still being shared/)
  expect(share).toHaveBeenCalledOnce()
  await act(async () => opening.resolve())
  expect(save).toHaveBeenCalledOnce()
  const original = pending
  fireEvent.click(await prepareShare())
  await waitFor(() => expect(save).toHaveBeenCalledTimes(2))
  expect(share).toHaveBeenCalledTimes(2)
  expect(save.mock.calls[1][0].packageId).toBe('second')
  expect(pending).toEqual(original)
  rerender(view('first'))
  fireEvent.click(await prepareShare())
  await waitFor(() => expect(save).toHaveBeenCalledTimes(3))
  expect(save.mock.calls[2]).toEqual([original, { retryOnly: true }])
  expect(share).toHaveBeenCalledTimes(2)
  expect(pending).toBeNull()
})

it('clears a lost history response on an exact passive receipt without a second tap', async () => {
  const share = nativeShare()
  const save = vi.fn().mockRejectedValue(new Error('Lost reply'))
  const view = receipt => <PortalData value={{ snapshot: { user: owner }, services: {
    peekRecovery: ({ resource, id, action }) => resource === 'progressReportConfirmed' && id === client.id && action.id === receipt,
  } }}>
    <StrengthProgress client={{ ...client, reportPackageId: 'first' }} user={owner} onRecordAction={save} />
  </PortalData>
  const { rerender } = render(view(null))
  fireEvent.click(await prepareShare())
  await screen.findByText(/history could not be saved/)
  rerender(view('other'))
  expect(screen.getByRole('alert')).toHaveTextContent('history could not be saved')
  rerender(view(save.mock.calls[0][0].id))
  await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
  expect(save).toHaveBeenCalledTimes(1)
  expect(share).toHaveBeenCalledTimes(1)
})

it.each([
  ['preflight', 503], ['write', 503], ['preflight', 423], ['write', 423],
])('reopens after a failed %s (%s) and confirms the audit without reopening the system share sheet', async (stage, status) => {
  const interrupted = () => status === 423
    ? new ApiError('DAILY_MFA_REQUIRED', 'Verify your authenticator.', 423)
    : new ApiError('service_unavailable', 'Unavailable', 503)
  const share = nativeShare()
  const id = directoryId(7)
  const packageId = directoryId(4)
  let offline = true
  const post = vi.fn(async (_path, body, { idempotencyKey }) => {
    if (offline) throw interrupted()
    return { id: idempotencyKey, clientId: id, packageId: body.purchaseId, kind: body.kind,
      at: new Date().toISOString(), by: { id: directoryId(1), name: 'Owner' } }
  })
  const history = progressReportCommands({
    get: async () => { throw new ApiError('not_found', 'No receipt', 404) }, post,
  }, async () => {
    if (offline && stage === 'preflight') throw interrupted()
    return { user: owner, sessionGeneration: 0 }
  })
  const services = { peekRecovery: ({ resource }) => resource === 'progressReportPending'
    ? Boolean(history.pendingInput(0)) : history.pendingInput(0)?.action }
  const record = vi.fn((action, options) => history.record({ id, action, ...options }, 0))
  const view = key => <PortalData value={{ services, snapshot: { user: owner } }}>
    <StrengthProgress key={key} client={{ ...client, id, reportPackageId: packageId }} user={owner} onRecordAction={record} />
  </PortalData>
  const { rerender } = render(view('initial'))
  fireEvent.click(await prepareShare())
  await screen.findByText(/PDF share opened, but its history could not be saved/)
  expect(post).toHaveBeenCalledTimes(stage === 'write' ? 1 : 0)
  expect(history.pendingInput(0)?.action.id).toBe(record.mock.calls[0][0].id)
  expect(history.pendingInput(1)).toBeNull()
  rerender(view('reopened'))
  offline = false
  fireEvent.click(await prepareShare())
  await waitFor(() => expect(record).toHaveBeenCalledTimes(2))
  expect(share).toHaveBeenCalledOnce()
  expect(post.mock.calls.at(-1)[2].idempotencyKey).toBe(record.mock.calls[0][0].id.replace('report-', ''))
  expect(history.pendingInput(0)).toBeNull()
})

it('keeps Progress sharing busy through a corrected name until the original check settles', async () => {
  const original = Promise.withResolvers()
  const corrected = { ...client, name: 'Amanda Lee' }
  const share = nativeShare()
  const services = { prepareReportSharing: vi.fn().mockReturnValueOnce(original.promise)
    .mockResolvedValue({ inputs: { client: corrected } }) }
  const view = record => <PortalData value={{ services, snapshot: { user: owner } }}>
    <StrengthProgress client={record} completed={1} total={2} />
  </PortalData>
  const { rerender } = render(view(client))
  const action = await prepareShare()
  fireEvent.click(action)
  const preparing = Promise.withResolvers()
  vi.mocked(progressReportPdf).mockReturnValueOnce(preparing.promise)
  await act(async () => rerender(view(corrected)))
  expect(action).toHaveAttribute('aria-busy', 'true')
  expect(screen.queryByText('Preparing PDF…')).toBeNull()
  await act(async () => preparing.resolve(new Blob(['%PDF-1.4'])))
  expect(action).toBeDisabled()
  expect(action).toHaveAttribute('aria-busy', 'true')
  await act(async () => original.resolve({ inputs: { client } }))
  expect(action).toBeEnabled()
  expect(screen.queryByText(/Tap Share again/)).toBeNull()
  expect(services.prepareReportSharing).toHaveBeenCalledOnce()
  fireEvent.click(action)
  await screen.findByText(/Tap Share again/)
  expect(services.prepareReportSharing).toHaveBeenCalledTimes(2)
  expect(share).not.toHaveBeenCalled()
})

it('finishes a launched report once after the only exercise is removed, without preparing a new PDF', async () => {
  const share = nativeShare()
  const pending = { id: 'report-original', kind: 'pdf_share_opened', packageId: 'first' }
  const services = { peekRecovery: () => pending }
  const save = vi.fn().mockResolvedValue({})
  render(<PortalData value={{ services, snapshot: { user: owner } }}>
    <StrengthProgress client={{ ...client, reportPackageId: 'first', strengthProgress: [] }} onRecordAction={save} />
  </PortalData>)
  fireEvent.click(await prepareShare())
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Share Progress Report PDF' })).toBeNull())
  expect(save).toHaveBeenCalledExactlyOnceWith(pending, { retryOnly: true })
  expect(share).not.toHaveBeenCalled()
  expect(progressReportPdf).not.toHaveBeenCalled()
})

it.each(['notes', 'name', 'client version', 'purchase version', 'measurements'])(
  'keeps Open PDF feedback with its authorized file after a change to %s', async change => {
    const purchase = { id: 'purchase', version: 1, name: 'Current', total: 4, used: 1, status: 'active',
      startDate: '2026-09-01', endDate: '2026-09-30' }
    const profile = { ...client, version: 1, package: purchase }
    const data = [{ id: 'row', name: 'Row', points: [{ id: 'result', packageId: purchase.id,
      date: '2026-09-02', load: 10, reps: 2, sets: 1 }] }]
    const reportService = { progressFile: vi.fn(async () => ({})), canShare: () => false, open: vi.fn() }
    const services = { reportService, prepareReportSharing: vi.fn()
      .mockResolvedValueOnce({ inputs: { client: profile } }).mockRejectedValueOnce(Error('Report check failed.')) }
    const record = vi.fn()
    const view = (details, progress = data) => <PortalData value={{ services, snapshot: { user: owner } }}>
      <PackageProgress client={details} user={owner} today="2026-09-05" progressData={progress} onRecordAction={record} />
    </PortalData>
    const { rerender } = render(view(profile))
    const share = await prepareShare()
    fireEvent.click(share)
    await screen.findByText(/Tap Share again/)
    fireEvent.click(share)
    const open = await screen.findByRole('button', { name: 'Open PDF' })
    const approved = await reportService.progressFile.mock.results.at(-1).value
    if (change === 'notes') {
      rerender(view({ ...profile, notesAvailable: true, remarks: 'Now loaded' }))
      expect(screen.getByRole('button', { name: 'Open PDF' })).toBe(open)
      fireEvent.click(open)
      expect(reportService.open).toHaveBeenCalledExactlyOnceWith(approved)
      expect(services.prepareReportSharing).toHaveBeenCalledOnce()
      expect(reportService.progressFile).toHaveBeenCalledTimes(2)
    } else {
      const next = { ...profile }
      if (change === 'name') next.name = 'Another name'
      if (change === 'client version') next.version++
      if (change === 'purchase version') next.package = { ...purchase, version: 2 }
      const progress = structuredClone(data)
      if (change === 'measurements') progress[0].points[0].load = 15
      rerender(view(next, progress))
      expect(open).not.toBeInTheDocument()
      expect(screen.queryByText(/Open the PDF/)).toBeNull()
      expect(services.prepareReportSharing).toHaveBeenCalledOnce()
      fireEvent.click(await prepareShare())
      expect(await screen.findByText('Report check failed.')).toBeVisible()
      expect(reportService.open).not.toHaveBeenCalled()
    }
    expect(record).not.toHaveBeenCalled()
  },
)

it('withholds prepared report actions during verification and clears them after permission loss', async () => {
  const reportService = { progressFile: vi.fn().mockResolvedValue({}), canShare: () => false, open: vi.fn() }
  const services = { reportService, prepareReportSharing: vi.fn().mockResolvedValue({ inputs: { client } }) }
  const view = props => <PortalData value={{ services, snapshot: { user: { id: 'admin', role: 'admin' } } }}>
    <StrengthProgress client={client} {...props} />
  </PortalData>
  const { rerender } = render(view({}))
  const share = await prepareShare()
  fireEvent.click(share)
  await screen.findByText(/Tap Share again/)
  fireEvent.click(share)
  const fallback = await screen.findByRole('button', { name: 'Open PDF' })
  expect(fallback).toBeEnabled()
  for (const [priorOpens, checking] of [{ loading: true }, { authorityPending: true }].entries()) {
    rerender(view(checking))
    expect(screen.getByRole('button', { name: 'Share Progress Report PDF' })).toBe(share)
    expect(screen.getByRole('button', { name: 'Open PDF' })).toBe(fallback)
    expect(share).toBeDisabled()
    expect(fallback).toBeDisabled()
    fireEvent.click(fallback)
    expect(reportService.open).toHaveBeenCalledTimes(priorOpens)
    rerender(view({}))
    expect(fallback).toBeEnabled()
    fireEvent.click(fallback)
  }
  expect(reportService.open).toHaveBeenCalledTimes(2)
  expect(services.prepareReportSharing).toHaveBeenCalledOnce()
  rerender(view({ reportsAvailable: false }))
  expect(screen.queryByRole('button', { name: /Share Progress|Open PDF/ })).toBeNull()
  expect(screen.queryByText(/Tap Share again|Open the PDF/)).toBeNull()
  rerender(view({}))
  fireEvent.click(await prepareShare())
  await screen.findByText(/Tap Share again/)
  expect(services.prepareReportSharing).toHaveBeenCalledTimes(2)
  expect(screen.queryByRole('button', { name: 'Open PDF' })).toBeNull()
})

it.each(['unchanged', 'changed', 'late'])('keeps a Trainer PDF review through a temporary progress read only for identical measurements (%s)', async result => {
  const user = { id: 'staff', role: 'trainer', trainerId: 'trainer' }
  const purchase = { id: 'purchase', trainerId: user.trainerId, version: 1, name: 'Current', total: 4,
    used: 1, status: 'active', startDate: '2026-09-01', endDate: '2026-09-30' }
  const profile = { id: 'c1', version: 1, name: 'Amanda', package: purchase }
  const data = load => ({ exercises: [{ id: 'row', name: 'Row', points: [{ id: 'result', packageId: purchase.id,
    date: '2026-09-02', load, reps: 2, sets: 1 }] }], completedByPackage: { purchase: 1 } })
  const refresh = Promise.withResolvers(), approval = Promise.withResolvers()
  const services = { readClientProgress: vi.fn().mockResolvedValueOnce(data(10)).mockReturnValue(refresh.promise),
    prepareReportSharing: vi.fn().mockReturnValue(approval.promise) }
  const share = nativeShare(), record = vi.fn()
  const capabilities = { apiBackedWorkflows: true, sessionOutcomeWrites: true }
  const view = serverAt => <PortalData value={{ services, snapshot: { user, sessionGeneration: 3, capabilities, serverAt } }}>
    <ClientProfileTabs tab="progress" client={profile} user={user} today="2026-09-05" sessions={[]} onRecordProgressReport={record} />
  </PortalData>
  const { rerender } = render(view(1))
  await screen.findByText('Row')
  fireEvent.click(await prepareShare())
  expect(services.prepareReportSharing).toHaveBeenCalledOnce()
  rerender(view(2))
  await screen.findByText('Loading completed sessions…')
  const finish = () => act(async () => approval.resolve({ inputs: { client: profile } }))
  if (result === 'late') await finish()
  expect(screen.queryByText(/Tap Share again/)).toBeNull()
  await act(async () => refresh.resolve(data(result === 'changed' ? 15 : 10)))
  await screen.findByText('Row')
  if (result !== 'late') await finish()
  expect(services.prepareReportSharing).toHaveBeenCalledOnce()
  expect(share).not.toHaveBeenCalled()
  expect(record).not.toHaveBeenCalled()
  if (result === 'changed') {
    expect(screen.queryByText(/Tap Share again/)).toBeNull()
    return
  }
  expect(await screen.findByText(/Tap Share again/)).toBeVisible()
  fireEvent.click(await prepareShare())
  await waitFor(() => expect(record).toHaveBeenCalledOnce())
  expect(share).toHaveBeenCalledOnce()
})
