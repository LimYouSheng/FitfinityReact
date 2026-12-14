import FailureFeedback from '../../components/FailureFeedback.jsx'
import PdfAction from '../../components/PdfAction.jsx'
import { useCallback, useContext, useState } from 'react'
import { PortalData } from '../../hooks/usePortalData.js'
import useSessionAttachments, { expiredVideo } from './useSessionAttachments.js'
import ConfirmDialog from '../../components/ConfirmDialog.jsx'
import { exerciseVideoCaptionLines } from './exerciseVideo.js'
import useReportService from '../../hooks/useReportService.js'
import usePreparedReport from '../../hooks/usePreparedReport.js'
import useReportSharing from '../../hooks/useReportSharing.js'
import { reportShareError } from '../../services/reportService.js'

export function SessionShareButton({ disabled = false, title = 'Export Summary', onClick }) {
  return <PdfAction label="Export Summary" title={title} disabled={disabled} onClick={onClick} />
}

export default function SessionSummaryExport(props) {
  const { recordInactive, activeEditor, requestKind, saving, dateError, checkTrainingDate, session, role } = props
  const scope = JSON.stringify([session.id, session.version, role, props.client.id])
  const [opened, setOpened] = useState(null)
  if (opened && (opened !== scope || recordInactive)) setOpened(null)
  return <>
    <SessionShareButton
      disabled={Boolean(recordInactive || activeEditor || requestKind || saving || dateError)}
      title={dateError ?? 'Export Summary'}
      onClick={() => { if (checkTrainingDate()) setOpened(scope) }}
    />
    {opened === scope && !recordInactive && <ExportDialog key={scope}
      {...props} close={() => setOpened(null)} />}
  </>
}

function ExportDialog({ client, session, displayedSummary, dateError, checkTrainingDate, saving, setSaving, close, role, loadRecording }) {
  const [shareError, setShareError] = useState('')
  const recordedVideos = (session.exercisePlan ?? []).filter(item => item.videoAttached)
  const hasSummary = Boolean(displayedSummary.trim())
  const [selectedVideoIds, setSelectedVideoIds] = useState(() => recordedVideos.map(item => item.id))
  const [includeClientSummary, setIncludeClientSummary] = useState(hasSummary)
  const selectedVideos = recordedVideos.filter(item => selectedVideoIds.includes(item.id))
  const hasExportSelection = selectedVideos.length > 0 || (includeClientSummary && hasSummary)
  const reportService = useReportService()
  const services = useContext(PortalData)?.services
  const direct = role === 'owner' || role === 'trainer'
  const selection = { kind: 'session', targetId: session.id, purchaseId: session.packageId, includeSummary: includeClientSummary, videoIds: selectedVideos.map(item => item.id) }
  const prepare = useCallback(async ({ selection, input }) => {
    // Only Owner/Trainer authorization is read-only. Admin approval always needs an explicit action.
    const reviewed = direct && services?.prepareReportSharing
      ? (await services.prepareReportSharing({ ...selection, background: true })).inputs : input
    try { return await reportService.sessionFile(reviewed) }
    catch (error) { throw new Error('Could not prepare the session PDF. ' + error.message, { cause: error }) }
  }, [direct, services, reportService])
  const input = { client, session, summary: includeClientSummary ? displayedSummary : '', videos: selectedVideos }
  const report = usePreparedReport(prepare, { selection, input }, hasExportSelection)
  const sharing = useReportSharing(selection, input, reportService.sessionFile)
  const file = sharing.file ?? report.file
  const attach = direct && Boolean(loadRecording || services?.prepareReportSharing)
  const attachments = useSessionAttachments(attach ? selectedVideos.map((item, i) => ({ ...item, number: i + 1 })) : [], loadRecording)
  const withVideos = attach && selectedVideos.length > 0
  const error = report.error || attachments.error
  const busy = saving || sharing.busy
  const preparing = !error && (report.preparing || attachments.preparing)

  const exportSummary = async () => {
    if (busy || preparing || !checkTrainingDate() || !hasExportSelection) return
    if (error) {
      if (report.error) report.retry()
      if (attachments.error) attachments.retry()
      return
    }
    if (!file) return
    if (!direct && sharing.enabled && !sharing.file) return sharing.authorize(sharing.retry)
    const expired = expiredVideo(attachments.files)
    if (expired) { setShareError(expired); return }
    setShareError('')
    setSaving(true)
    try {
      // Keep the native call in the tap handler, with no intervening await.
      if (withVideos) await reportService.shareFiles([file, ...attachments.files.map(item => item.file)])
      else await reportService.share(file)
      close()
    } catch (failure) {
      if (failure.name !== 'AbortError') setShareError(reportShareError(failure, withVideos ? 'files' : 'session'))
    } finally { setSaving(false) }
  }

  const download = () => {
    try { reportService.download(file); setShareError('') }
    catch (failure) { setShareError(failure.message) }
  }

  return <ConfirmDialog
      open
      title="Export Summary"
      className="session-export"
      busyLabel={saving ? 'Sharing' : sharing.busy ? 'Checking report' : null}
      preparingLabel={preparing ? 'Preparing' : null}
      confirmLabel={error ? 'Retry' : sharing.pending ? 'Check Approval' : withVideos ? 'Share files' : 'Share PDF'}
      confirmDisabled={busy || Boolean(dateError) || !hasExportSelection || (!file && !error)}
      cancelLabel={null}
      secondaryAction={<button type="button" className="secondary-button" disabled={busy || !file || !hasExportSelection || Boolean(dateError)} onClick={download}>Download PDF</button>}
      onCancel={close}
      onConfirm={exportSummary}
    >
      {hasSummary && <label className="export-video-option">
        <input autoComplete="off" type="checkbox" aria-label="Include Client-Facing Summary" checked={includeClientSummary}
          disabled={busy} onChange={event => { setIncludeClientSummary(event.target.checked); setShareError('') }} />
        <span><strong>Client summary</strong><small>{displayedSummary}</small></span>
      </label>}
      {recordedVideos.length > 0 && <fieldset className="export-summary-section" disabled={busy} aria-label="Selected Videos">
        <legend>{attach ? 'Videos to share' : 'Video captions'}</legend>
        <div className="export-video-list">
          {recordedVideos.map(item => {
            const [name, ...details] = exerciseVideoCaptionLines(item)
            return <label className="export-video-option" key={item.id}>
              <input autoComplete="off" type="checkbox" aria-label={`Include video for ${name}`}
                checked={selectedVideoIds.includes(item.id)}
                onChange={() => {
                  setShareError('')
                  setSelectedVideoIds(current => current.includes(item.id)
                    ? current.filter(id => id !== item.id)
                    : [...current, item.id])
                }}
              />
              <span><strong>{name}</strong>{details.length > 0 && <small>{details.join(' · ')}</small>}</span>
            </label>
          })}
        </div>
      </fieldset>}
      {!hasExportSelection && <p className="muted" role="status">{hasSummary || recordedVideos.length
        ? 'Select something to include in the PDF.' : 'There is no summary or video to export yet.'}</p>}
      {error && <FailureFeedback error={error} />}
      {sharing.message && (sharing.failed ? <FailureFeedback error={sharing.message} /> : <p role="status">{sharing.message}</p>)}
      {shareError && <FailureFeedback error={shareError} />}
    </ConfirmDialog>
}
