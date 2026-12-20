import { formArchive } from '../../utils/formPdfFiles.js'
import ControlIcon from '../../components/ControlIcon.jsx'
import { formatDate } from '../../utils/date.js'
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
  const [packing,setPacking]=useState(false)
  const [expanded,setExpanded]=useState(false)
  const [shareError, setShareError] = useState('')
  const recordedVideos = (session.exercisePlan ?? []).filter(item => item.videoAttached)
  const hasSummary = Boolean(displayedSummary.trim())
  const [selectedVideoIds, setSelectedVideoIds] = useState(() => recordedVideos.map(item => item.id))
  const [includeClientSummary, setIncludeClientSummary] = useState(hasSummary)
  const selectedVideos = recordedVideos.filter(item => selectedVideoIds.includes(item.id))
  const hasExportSelection = selectedVideos.length > 0 || (includeClientSummary && hasSummary)
  const reportService = useReportService()
  const portal = useContext(PortalData)
  const services = portal?.services
  const admin = role === 'admin'
  const attach = Boolean(loadRecording || services?.prepareReportSharing)
  const withVideos = attach && selectedVideos.length > 0
  const selection = {
    kind: 'session', targetId: session.id, purchaseId: session.packageId, includeSummary: includeClientSummary,
    videoIds: selectedVideos.map(item => item.id),
    ...(admin && withVideos && services?.prepareReportSharing && { recordingVersion: session.version }),
  }
  const prepare = useCallback(async ({ selection, input }) => {
    // Opening an Admin dialog can check access but must never submit a request.
    const reviewed = services?.prepareReportSharing && (!admin || selection.recordingVersion)
      ? await services.prepareReportSharing({ ...selection, background: true }) : null
    try {
      const pdf = await reportService.sessionFile(reviewed?.inputs ?? input)
      return { pdf, direct: !admin || reviewed?.directRecordingShare === true }
    }
    catch (error) { throw new Error('Could not prepare the session PDF. ' + error.message, { cause: error }) }
  }, [admin, services, reportService])
  const input = { client, session, summary: includeClientSummary ? displayedSummary : '', videos: selectedVideos }
  const report = usePreparedReport(prepare, { selection, input }, hasExportSelection)
  const sharing = useReportSharing(selection, input, reportService.sessionFile)
  const file = sharing.file ?? report.file?.pdf
  const demoBlocked = admin && !sharing.enabled && portal?.snapshot?.user?.approvalNeeded?.sessionPdfSharing
  const authorized = sharing.enabled ? !admin || Boolean(report.file?.direct || sharing.file) : !demoBlocked
  const includeFiles = withVideos && authorized
  const attachments = useSessionAttachments(includeFiles ? selectedVideos.map((item, i) => ({ ...item, number: i + 1 })) : [], loadRecording)
  const error = report.error || attachments.error
  const busy = saving || sharing.busy || packing
  const preparing = !error && (report.preparing || attachments.preparing)

  const exportSummary = async () => {
    if (busy || preparing || !checkTrainingDate() || !hasExportSelection) return
    if (error) {
      if (report.error) report.retry()
      if (attachments.error) attachments.retry()
      return
    }
    if (!file) return
    if (!authorized) return sharing.authorize(sharing.retry)
    if (withVideos && attachments.files.length !== selectedVideos.length) return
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

  const download = async () => {
    if (busy || preparing || error || !file || !checkTrainingDate()) return
    try {
      if (!includeFiles) { reportService.download(file);setShareError('');return }
      const clips = attachments.files
      if (expiredVideo(clips) || clips.length!==selectedVideos.length) throw Error('The selected videos are unavailable.')
      setPacking(true)
      const zip = await formArchive([file,...clips.map(v=>v.file)])
      if (expiredVideo(clips)) throw Error(expiredVideo(clips))
      reportService.download(new File([zip],file.name.slice(0,-4)+'.zip',{type:'application/zip'}))
      setShareError('')
    } catch (failure) { setShareError(failure.message) }
    finally {setPacking(false)}
  }

  return <ConfirmDialog
      open
      title="Export Summary"
      className="session-export" cancelDisabled={packing}
      busyLabel={saving ? 'Sharing' : sharing.busy ? 'Checking report' : null}
      preparingLabel={preparing ? 'Preparing' : null}
      confirmIcon={!error && !sharing.pending && <ControlIcon name="share" />}
      confirmLabel={error ? 'Retry' : sharing.pending ? 'Check Approval' : withVideos ? 'Share files' : 'Share PDF'}
      confirmDisabled={demoBlocked || busy || preparing || Boolean(dateError) || !hasExportSelection || (!file && !error)}
      cancelLabel={null}
      secondaryAction={<button type="button" className="secondary-button" disabled={busy || preparing || Boolean(error) || !file || !hasExportSelection || Boolean(dateError)} onClick={download}>{packing ? <span className="saving-spinner"/> : <ControlIcon name="import" />} {includeFiles ? "Download ZIP" : "Download PDF"}</button>}
      onCancel={close}
      onConfirm={exportSummary}
    >
      <div className="review-client"><strong>{client.name}</strong><span>{formatDate(session.date)} · {session.from}–{session.to}</span></div>
      {hasSummary && <div className="review-summary">
        <div className="summary-line">{recordedVideos.length ? <label className="export-video-option">
          <input autoComplete="off" type="checkbox" aria-label="Include Client-Facing Summary" checked={includeClientSummary}
            disabled={busy} onChange={event => { setIncludeClientSummary(event.target.checked); setShareError('') }} />
          <span><strong>Client summary</strong></span>
        </label> : <span>Client summary</span>}
        <button type="button" aria-label="Preview client summary" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}><ControlIcon name="chevron"/></button></div>
        {expanded && <div className="review-preview">{displayedSummary}</div>}
      </div>}
      {recordedVideos.length > 0 && <fieldset className="export-summary-section" disabled={busy} aria-label="Selected Videos">
        <legend><span>{attach ? 'Videos to share' : 'Video captions'}</span><small>{selectedVideos.length} selected</small></legend>
        <div className="export-video-list">
          {recordedVideos.map(item => {
            const [name] = exerciseVideoCaptionLines(item)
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
              <span><strong>{name}</strong></span>
            </label>
          })}
        </div>
      </fieldset>}
      {!hasExportSelection && <p className="muted" role="status">{hasSummary || recordedVideos.length
        ? 'Select something to include in the PDF.' : 'There is no summary or video to export yet.'}</p>}
      {demoBlocked && <p role="status">Owner approval is required. Use the staff portal to request it.</p>}
      {error && <FailureFeedback error={error} />}
      {sharing.message && (sharing.failed ? <FailureFeedback error={sharing.message} /> : <p role="status">{sharing.message}</p>)}
      {shareError && <FailureFeedback error={shareError} />}
    </ConfirmDialog>
}
