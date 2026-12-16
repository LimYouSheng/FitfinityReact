import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor, act } from '@testing-library/react'
import { render } from '../../test/renderWithNotifications.jsx'
import { PortalData } from '../../hooks/usePortalData.js'
import { browserReportService } from '../../services/reportService.js'
import SessionSummaryExport from './SessionSummaryExport.jsx'
import { automaticClientSummary } from './sessionSummary.js'

it('keeps planned exercises out of a no-show summary and restores the attended summary on correction', () => {
  const session = { acknowledgement: { method: 'late_no_show' }, exercisePlan: [{ name: 'Squat', reps: '8' }] }
  const outcome = { durationMinutes: 60 }
  expect(automaticClientSummary(session, outcome)).toBe('Late / no-show. No exercises recorded as completed.')
  session.acknowledgement.method = 'signature'
  expect(automaticClientSummary(session, outcome)).toContain('Squat')
})

const pdf = new File(['%PDF-'], 'summary.pdf', { type: 'application/pdf' })
const clip = (text, type = 'video/mp4', expires = Date.now() + 60000) =>
  ({ blob: new Blob([text], { type }), expiresAt: new Date(expires).toISOString() })
const button = name => screen.getByRole('button', { name, exact: true })
const toggle = name => fireEvent.click(screen.getByLabelText(name))
const ready = async () => waitFor(() => expect(button('Share files')).toBeEnabled())
const contents = file => new Promise(resolve => {
  const reader = new FileReader()
  reader.onload = () => resolve(reader.result)
  reader.readAsText(file)
})

function setup(loadRecording = vi.fn(async id => clip(id)), role = 'trainer') {
  const session = { id: 's', version: 2, packageId: 'p', exercisePlan: ['Row', 'Squat', 'Curl'].map(name => ({ id: name, name, videoAttached: true })) }
  const service = { ...browserReportService, sessionFile: vi.fn(async () => pdf), download: vi.fn() }
  const services = { reportService: service, prepareReportSharing: vi.fn(async selection => ({ inputs: { summary: selection.includeSummary ? 'Reviewed' : '', videos: selection.videoIds } })) }
  const share = vi.fn(async () => {})
  Object.defineProperties(navigator, { share: { value: share, configurable: true }, canShare: { value: vi.fn(() => true), configurable: true } })
  const view = render(<PortalData.Provider value={{ services }}>
    <SessionSummaryExport session={session} client={{ id: 'c' }} displayedSummary="Summary" role={role}
      checkTrainingDate={() => true} loadRecording={role === 'admin' ? undefined : loadRecording} setSaving={vi.fn()} />
  </PortalData.Provider>)
  fireEvent.click(button('Export Summary'))
  return { ...view, share, service, services, loadRecording }
}
afterEach(() => { cleanup(); delete navigator.share; delete navigator.canShare; vi.restoreAllMocks() })

it.each(['owner', 'trainer'])('prepares the reviewed PDF and three recordings on open for %s, sharing only on tap', async role => {
  const { services, share, service, loadRecording } = setup(vi.fn(async id => clip(id, { Row: 'video/webm', Squat: 'video/quicktime', Curl: 'video/mp4' }[id])), role)
  expect(screen.getByRole('dialog')).toBeVisible()
  await ready()
  expect(services.prepareReportSharing).toHaveBeenCalledWith(expect.objectContaining({ background: true, videoIds: ['Row', 'Squat', 'Curl'] }))
  expect(service.sessionFile).toHaveBeenCalledWith({ summary: 'Reviewed', videos: ['Row', 'Squat', 'Curl'] })
  expect(loadRecording).toHaveBeenCalledTimes(3)
  expect(share).not.toHaveBeenCalled()
  fireEvent.click(button('Download ZIP'))
  await waitFor(() => expect(service.download).toHaveBeenCalledWith(expect.objectContaining({ name: 'summary.zip', type: 'application/zip' })))
  expect(await contents(service.download.mock.calls[0][0])).toContain('%PDF-')
  fireEvent.click(button('Share files'))
  expect(share).toHaveBeenCalledTimes(1)
  const { files } = share.mock.calls[0][0]
  expect(files[0]).toBe(pdf)
  expect(files.map(file => file.name.split('.').at(-1))).toEqual(['pdf', 'webm', 'mov', 'mp4'])
  expect(await Promise.all(files.map(contents))).toEqual(['%PDF-', 'Row', 'Squat', 'Curl'])
  expect(screen.queryByRole('dialog')).toBeNull()
})

it('keeps selections editable during preparation and ignores a late deselected recording', async () => {
  const pending = Promise.withResolvers()
  const { share, loadRecording } = setup(vi.fn(id => id === 'Row' ? pending.promise : clip(id)))
  await waitFor(() => expect(loadRecording).toHaveBeenCalledWith('Row', true))
  toggle('Include video for Row')
  await ready()
  await act(async () => pending.resolve(clip('late')))
  fireEvent.click(button('Share files'))
  expect(await Promise.all(share.mock.calls[0][0].files.map(contents))).toEqual(['%PDF-', 'Squat', 'Curl'])
  expect(loadRecording.mock.calls.filter(([id]) => id === 'Squat')).toHaveLength(1)
})

it('names a failed clip, keeps the choices and retries without a partial handoff', async () => {
  let failed = true
  const { share } = setup(vi.fn(async id => {
    if (id === 'Squat' && failed) throw new Error('Access denied.')
    return clip(id)
  }))
  expect(await screen.findByRole('alert')).toHaveTextContent(/Squat.*Access denied/)
  expect(screen.getByLabelText('Include video for Squat')).toBeChecked()
  expect(share).not.toHaveBeenCalled()
  failed = false
  fireEvent.click(button('Retry'))
  await ready()
  expect(screen.queryByRole('alert')).toBeNull()
})

it('blocks expired files at the moment of sharing and never silently substitutes a PDF', async () => {
  const now = Date.now()
  const { share } = setup(vi.fn(async id => clip(id, 'video/mp4', now + 30000)))
  await ready()
  vi.spyOn(Date, 'now').mockReturnValue(now + 31000)
  fireEvent.click(button('Share files'))
  expect(await screen.findByRole('alert')).toHaveTextContent(/expired/)
  expect(share).not.toHaveBeenCalled()
})

it('retains a single dialog on unsupported sharing, cancellation or transfer failure', async () => {
  const { share } = setup()
  await ready()
  navigator.canShare.mockReturnValueOnce(false)
  fireEvent.click(button('Share files'))
  expect(await screen.findByRole('alert')).toHaveTextContent(/cannot share.*together/)
  expect(share).not.toHaveBeenCalled()
  share.mockRejectedValueOnce(new DOMException('cancelled', 'AbortError')).mockRejectedValueOnce(new DOMException('transfer', 'DataError'))
  await act(async () => fireEvent.click(button('Share files')))
  expect(screen.queryByRole('alert')).toBeNull()
  fireEvent.click(button('Share files'))
  expect(await screen.findByRole('alert')).toHaveTextContent(/transfer.*files/)
  expect(screen.getAllByRole('dialog')).toHaveLength(1)
  expect(share).toHaveBeenCalledTimes(2)
})

it('closes immediately during preparation and never reuses closed dialog bytes', async () => {
  const pending = Promise.withResolvers()
  const { share, loadRecording } = setup(vi.fn(async () => pending.promise))
  await waitFor(() => expect(loadRecording).toHaveBeenCalled())
  fireEvent.click(button('Close dialog'))
  expect(screen.queryByRole('dialog')).toBeNull()
  loadRecording.mockImplementation(async id => clip(id))
  fireEvent.click(button('Export Summary'))
  await ready()
  await act(async () => pending.resolve(clip('old')))
  fireEvent.click(button('Share files'))
  expect(await Promise.all(share.mock.calls[0][0].files.map(contents))).toEqual(['%PDF-', 'Row', 'Squat', 'Curl'])
})

it('never requests approval on opening an Admin PDF and never attaches recordings to it', async () => {
  const { services, share } = setup(undefined, 'admin')
  await waitFor(() => expect(button('Share PDF')).toBeEnabled())
  expect(services.prepareReportSharing).not.toHaveBeenCalled()
  fireEvent.click(button('Share PDF'))
  await screen.findByText(/Report ready/)
  expect(share).not.toHaveBeenCalled()
  fireEvent.click(button('Share PDF'))
  expect(share).toHaveBeenCalledWith({ files: [pdf] })
})
