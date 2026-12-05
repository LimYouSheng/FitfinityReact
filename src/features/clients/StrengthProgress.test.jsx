import { render } from '../../test/renderWithNotifications.jsx'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import StrengthProgress from './StrengthProgress.jsx'
import { PageState } from '../../hooks/usePageState.js'
import { PortalData } from '../../hooks/usePortalData.js'
import { reportHistoryKey } from '../../services/apiPortalClientReads.js'
import { useMemo, useState } from 'react'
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
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:report')
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  const data = { ...client, strengthProgress: [...client.strengthProgress,
    { id: 'row', name: 'Seated Row', points: [{ id: 'row-1', date: '2026-09-01', load: 30 }] }] }
  const save = vi.fn().mockResolvedValue({})
  render(<StrengthProgress client={data} user={owner} onRecordAction={save} timeZone="Asia/Singapore" />)
  await waitFor(() => expect(screen.getByRole('button', { name: 'Download Progress Report PDF' })).toBeEnabled())
  fireEvent.click(screen.getByRole('button', { name: 'Download Progress Report PDF' }))
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1))
  expect(progressReportPdf).toHaveBeenCalledExactlyOnceWith(data, { timeZone: 'Asia/Singapore' })
  expect(screen.queryByRole('img')).not.toBeInTheDocument()
})

it('retries failed export history without starting a second download', async () => {
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:report')
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
  const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  const save = vi.fn().mockRejectedValueOnce(new Error('Offline')).mockResolvedValue({})
  render(<StrengthProgress client={client} user={owner} onRecordAction={save} />)
  await waitFor(() => expect(screen.getByRole('button', { name: 'Download Progress Report PDF' })).toBeEnabled())
  fireEvent.click(screen.getByRole('button', { name: 'Download Progress Report PDF' }))
  await screen.findByText('PDF export started, but its history could not be saved.')
  expect(screen.getByRole('button', { name: 'Download Progress Report PDF' })).toBeEnabled()
  fireEvent.click(screen.getByRole('button', { name: 'Download Progress Report PDF' }))
  await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
  expect(download).toHaveBeenCalledTimes(1)
  expect(progressReportPdf).toHaveBeenCalledTimes(1)
  expect(save.mock.calls[0][0].kind).toBe('pdf_export')
  expect(save).toHaveBeenCalledTimes(2)
  expect(save.mock.calls[1][0]).toEqual(save.mock.calls[0][0])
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

it('downloads the prepared PDF for manual attachment when native file sharing is unavailable', async () => {
  const share = nativeShare(vi.fn(), vi.fn(() => { throw new Error('Unsupported') }))
  const objectUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:report')
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
  const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  const save = vi.fn().mockResolvedValue({})
  render(<StrengthProgress client={client} user={owner} onRecordAction={save} />)
  fireEvent.click(await prepareShare())
  const button = screen.getByRole('button', { name: 'Download Progress Report PDF' })
  await screen.findByText('PDF sharing is unavailable in this browser. Use Download PDF to share the file manually.')
  expect(screen.getByRole('button', { name: 'Open PDF' })).toBeEnabled()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(save).not.toHaveBeenCalled()
  fireEvent.click(button)
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1))
  expect(objectUrl.mock.calls[0][0]).toMatchObject({ name: 'amanda-lim-progress-report.pdf', type: 'application/pdf', size: 8 })
  expect(download).toHaveBeenCalledTimes(1)
  expect(progressReportPdf).toHaveBeenCalledTimes(1)
  expect(save.mock.calls[0][0].kind).toBe('pdf_export')
  expect(share).not.toHaveBeenCalled()
})

it('rejects unsupported direct sharing without recording an event and keeps Download beside Share', async () => {
  const share = nativeShare(vi.fn(), vi.fn().mockReturnValue(false))
  const save = vi.fn()
  render(<StrengthProgress client={{ ...client, reportPackageId: 'purchase' }} user={owner} onRecordAction={save} />)
  const button = await prepareShare()
  for (let click = 0; click < 2; click += 1) {
    fireEvent.click(button)
    await screen.findByText('PDF sharing is unavailable in this browser. Use Download PDF to share the file manually.')
    await waitFor(() => expect(button).toBeEnabled())
  }
  expect(button.previousElementSibling).toBe(screen.getByRole('button', { name: 'Download Progress Report PDF' }))
  expect(share).not.toHaveBeenCalled()
  expect(save).not.toHaveBeenCalled()
  expect(progressReportPdf).toHaveBeenCalledTimes(1)
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.queryByText(/sent|delivered/i)).not.toBeInTheDocument()
})

it('restores a loaded history page and retains its rows during refresh without a pagination reload loop', async () => {
  const entries = Array.from({ length: 12 }, (_, index) => ({ id: String(index), kind: 'pdf_export', at: '2026-09-02T04:00:00Z', by: { name: `Staff ${index}` } }))
  let finish
  const load = vi.fn().mockImplementation(() => new Promise(resolve => { finish = resolve }))
  const cachedKey = reportHistoryKey({ id: client.id, packageId: 'purchase' })
  const services = { peekRead: vi.fn(({ key }) => key === cachedKey ? { value: entries } : null) }
  function View({ purchase = 'purchase', revision = 0 }) {
    const readHistory = useMemo(() => () => load(revision), [revision])
    const [values, setValues] = useState({ 'client.c1.reportHistoryOpen': true,
      'client.c1.purchase.reportHistoryPage': { resetKey: 'c1.purchase', page: 2 } })
    return <PortalData value={{ services }}><PageState.Provider value={{ values, setValue: (key, value) => setValues(previous => ({ ...previous, [key]: value })) }}>
      <StrengthProgress client={{ ...client, reportPackageId: purchase }} user={owner} onLoadHistory={readHistory} />
    </PageState.Provider></PortalData>
  }
  const view = render(<View />)
  expect(screen.getByText('Staff 10')).toBeVisible()
  expect(screen.queryByText('Loading report action…')).not.toBeInTheDocument()
  await waitFor(() => expect(load).toHaveBeenCalledTimes(1))
  await act(async () => finish(entries))
  expect(screen.getByText('Staff 10')).toBeVisible()
  expect(screen.getByLabelText('List pages')).toHaveTextContent('Page 2')
  view.rerender(<View />)
  expect(load).toHaveBeenCalledTimes(1)
  await act(async () => window.dispatchEvent(new Event('focus')))
  expect(load).toHaveBeenCalledTimes(1)
  view.rerender(<View revision={1} />)
  await waitFor(() => expect(load).toHaveBeenCalledTimes(2))
  expect(screen.getByText('Staff 10')).toBeVisible()
  expect(screen.queryByText('Loading report action…')).not.toBeInTheDocument()
  await act(async () => finish(entries))
  expect(screen.getByLabelText('List pages')).toHaveTextContent('Page 2')
  expect(load).toHaveBeenCalledTimes(2)
  view.rerender(<View revision={2} />)
  await waitFor(() => expect(load).toHaveBeenCalledTimes(3))
  await act(async () => finish([]))
  expect(screen.getByText('No export or WhatsApp history yet.')).toBeVisible()
  view.rerender(<View revision={3} />)
  await waitFor(() => expect(load).toHaveBeenCalledTimes(4))
  expect(screen.queryByText('Loading report action…')).not.toBeInTheDocument()
  expect(screen.getByText('No export or WhatsApp history yet.')).toBeVisible()
  await act(async () => finish([]))
  view.rerender(<View purchase="another-purchase" />)
  await waitFor(() => expect(load).toHaveBeenCalledTimes(5))
  expect(screen.getByText('Loading report action…')).toBeInTheDocument()
  expect(screen.queryByText('No export or WhatsApp history yet.')).not.toBeInTheDocument()
  await act(async () => finish(entries.slice(0, 1)))
  expect(screen.getByText('Staff 0')).toBeVisible()
  load.mockRejectedValueOnce(Object.assign(new Error('History access withdrawn'), { status: 403 }))
  view.rerender(<View purchase="another-purchase" revision={4} />)
  await waitFor(() => expect(screen.queryByText('Staff 0')).not.toBeInTheDocument())
  expect(screen.getByText('Loading report action…')).toBeInTheDocument()
})

it('retries a failed native share separately from its history without sharing or rendering twice', async () => {
  const share = nativeShare(vi.fn().mockRejectedValueOnce(new DOMException('Sharing is unavailable.', 'NotAllowedError')).mockResolvedValue())
  const save = vi.fn().mockRejectedValueOnce(new Error('Offline')).mockResolvedValue({})
  render(<StrengthProgress client={client} user={owner} onRecordAction={save} />)
  const button = await prepareShare()
  fireEvent.click(button)
  await screen.findByText('Your browser blocked file sharing. Try Open PDF or Download PDF.')
  expect(save).not.toHaveBeenCalled()
  fireEvent.click(button)
  await screen.findByText('PDF share opened, but its history could not be saved.')
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  fireEvent.click(screen.getByRole('button', { name: 'Download Progress Report PDF' }))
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
  fireEvent.click(screen.getByRole('button', { name: 'Download Progress Report PDF' }))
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

it('lets only the owner view history, including when the client has no remaining progress points', async () => {
  const load = vi.fn().mockResolvedValue([{ id: 'one', kind: 'csv_export', at: '2026-09-02T04:00:00Z', by: { name: 'Marcus Tan' } }])
  const empty = { ...client, strengthProgress: [] }
  const view = render(<StrengthProgress client={empty} user={{ role: 'trainer' }} onLoadHistory={load} />)
  expect(screen.queryByRole('button', { name: 'View Export/WhatsApp History' })).not.toBeInTheDocument()
  expect(load).not.toHaveBeenCalled()
  view.rerender(<StrengthProgress client={empty} user={owner} timeZone="Asia/Singapore" onLoadHistory={load} />)
  fireEvent.click(screen.getByRole('button', { name: 'View Export/WhatsApp History' }))
  await screen.findByText('Marcus Tan')
  expect(document.querySelector('.report-history-row time')).toHaveTextContent('12:00')
})

it('retries loading history and shows every entry through pagination', async () => {
  const entries = Array.from({ length: 11 }, (_, index) => ({ id: String(index), kind: 'csv_export', at: '2026-09-02T04:00:00Z', by: { name: `Staff ${index}` } }))
  const load = vi.fn().mockRejectedValueOnce(new Error('History unavailable')).mockResolvedValue(entries)
  render(<StrengthProgress client={client} user={owner} onLoadHistory={load} />)
  fireEvent.click(screen.getByRole('button', { name: 'View Export/WhatsApp History' }))
  await screen.findByText('Loading report action…')
  await act(async () => {})
  expect(document.querySelectorAll('.report-history-row')).toHaveLength(1)
  expect(within(document.querySelector('.report-history-row')).getAllByRole('status')).toHaveLength(3)
  expect(screen.queryByText('Waiting for content…')).not.toBeInTheDocument()
  expect(load).toHaveBeenCalledTimes(1)
  window.dispatchEvent(new CustomEvent('fitfinity:navigation', { detail: { path: location.hash } }))
  await screen.findByText('Staff 0')
  expect(document.querySelectorAll('.report-history-row')).toHaveLength(10)
  fireEvent.click(screen.getByRole('button', { name: 'Next' }))
  expect(screen.getByText('Staff 10')).toBeVisible()
  expect(document.querySelectorAll('.report-history-row')).toHaveLength(1)
})

it('does not log a failed PDF render and permits retrying the export', async () => {
  vi.mocked(progressReportPdf).mockRejectedValueOnce(new Error('The progress chart could not be rendered.'))
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:report')
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  const save = vi.fn()
  render(<StrengthProgress client={client} user={owner} onRecordAction={save} />)
  await screen.findByText('The progress chart could not be rendered.')
  expect(save).not.toHaveBeenCalled()
  expect(screen.getByRole('button', { name: 'Download Progress Report PDF' })).toBeEnabled()
  expect(screen.queryByRole('button', { name: /Retry/i })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Download Progress Report PDF' }))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Download Progress Report PDF' })).toBeEnabled())
  fireEvent.click(screen.getByRole('button', { name: 'Download Progress Report PDF' }))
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

it('paginates exercises and report history independently while exporting every exercise from any page', async () => {
  const data = { ...client, reportPackageId: 'purchase', strengthProgress: Array.from({ length: 12 }, (_, index) => ({
    id: `exercise-${index}`, name: `Exercise ${index}`, points: [{ id: `point-${index}`, date: '2026-09-01', load: index + 1, packageId: 'purchase' }],
  })) }
  const entries = Array.from({ length: 12 }, (_, index) => ({ id: `entry-${index}`, kind: 'pdf_export', at: '2026-09-02T04:00:00Z', by: { name: `Staff ${index}` } }))
  const record = vi.fn().mockResolvedValue()
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:report')
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  render(<StrengthProgress client={data} user={owner} onRecordAction={record} onLoadHistory={vi.fn().mockResolvedValue(entries)} />)
  const exercises = screen.getByRole('heading', { name: 'Strength Progress' }).closest('section')
  expect(exercises.querySelectorAll('.strength-progress-item')).toHaveLength(10)
  fireEvent.click(within(exercises).getByRole('button', { name: 'Next' }))
  expect(exercises.querySelectorAll('.strength-progress-item')).toHaveLength(2)
  fireEvent.click(screen.getByRole('button', { name: 'Show Exercise 11 progress chart' }))
  fireEvent.click(screen.getByRole('button', { name: 'View Export/WhatsApp History' }))
  await screen.findByText('Staff 0')
  const history = screen.getByLabelText('Export/WhatsApp history')
  expect(history.querySelectorAll('article')).toHaveLength(10)
  fireEvent.click(within(history).getByRole('button', { name: 'Next' }))
  expect(history.querySelectorAll('article')).toHaveLength(2)
  expect(screen.getByRole('button', { name: 'Hide Exercise 11 progress chart' })).toHaveAttribute('aria-expanded', 'true')
  await waitFor(() => expect(screen.getByRole('button', { name: 'Download Progress Report PDF' })).toBeEnabled())
  fireEvent.click(screen.getByRole('button', { name: 'Download Progress Report PDF' }))
  await waitFor(() => expect(record).toHaveBeenCalledTimes(1))
  expect(progressReportPdf.mock.calls[0][0].strengthProgress).toEqual(data.strengthProgress)
  expect(within(exercises).getByLabelText('List pages')).toHaveTextContent('Page 2 of 2')
  expect(within(history).getByLabelText('List pages')).toHaveTextContent('Page 2 of 2')
})
