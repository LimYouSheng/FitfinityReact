import ControlIcon from '../../components/ControlIcon.jsx'
import PdfAction from '../../components/PdfAction.jsx'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import usePageState from '../../hooks/usePageState.js'
import { useContext, useEffect, useId, useRef, useState } from 'react'
import { PortalData } from '../../hooks/usePortalData.js'
import PaginationControls from '../../components/PaginationControls.jsx'
import usePagination from '../../hooks/usePagination.js'
import { reportShareError } from '../../services/reportService.js'
import useReportService from '../../hooks/useReportService.js'
import usePreparedReport from '../../hooks/usePreparedReport.js'
import useReportSharing from '../../hooks/useReportSharing.js'
import { countUnit } from '../../utils/count.js'

import StrengthProgressChart from './StrengthProgressChart.jsx'
import { progressNumber, progressSummary, progressChange } from './progressChart.js'

// A native share can outlive its route. Guard the interval before the audit
// command has an ID in the session, including its first receipt lookup.
const activeShares = new WeakSet()

export default function StrengthProgress({ progressPending = false, loading = false, authorityPending = false, client, completed, total, timeZone, onRecordAction, reportsAvailable = true }) {
  const exercises = client.strengthProgress ?? []
  const exerciseScope = `${client.id}.${client.reportPackageId ?? 'legacy'}`
  const exercisePages = usePagination(exercises, exerciseScope, `client.${exerciseScope}.exercisePage`, null, null, loading)
  const [selectedId, setSelectedId] = usePageState(`StrengthProgress.${client.reportPackageId ?? 'unassigned'}.selectedId`, '')

  // Only the report controls own a prepared file. Changing the user,
  // purchase or sharing grant discards it without remounting the chart.
  const snapshot = useContext(PortalData)?.snapshot
  const reportKey = JSON.stringify([snapshot?.sessionGeneration, snapshot?.user?.id, exerciseScope, reportsAvailable])
  return (
    <div className="stack-gap strength-progress" aria-label="Strength progress">
      <ProgressTools key={reportKey} progressPending={progressPending} client={client} reportsAvailable={reportsAvailable} loading={loading}
        authorityPending={authorityPending} completed={completed} total={total} timeZone={timeZone} onRecordAction={onRecordAction} />
      {!loading && !exercises.length ? <div className="empty">No completed exercise loads yet.</div> : <>
        <div className="strength-progress-list" aria-label="Exercise progress">
          <div className="strength-progress-columns" aria-hidden="true">
            <span>Exercise</span><span>Latest</span><span>Change</span><span>Sessions</span><span />
          </div>
          {loading && !exercisePages.items.length && <ExerciseProgressRow loading exercise={{ name: '', points: [] }} expanded={false} />}
          {exercisePages.items.map(exercise => <ExerciseProgressRow key={exercise.id} exercise={exercise} expanded={exercise.id === selectedId}
            onToggle={() => setSelectedId(current => current === exercise.id ? '' : exercise.id)} />)}
        </div>
        <PaginationControls {...exercisePages} onPage={exercisePages.setPage} />
        </>}

    </div>
  )
}

function ProgressTools({ progressPending, client, reportsAvailable, loading, authorityPending, completed, total, timeZone, onRecordAction }) {
  const exercises = client.strengthProgress ?? []
  const checking = loading || authorityPending
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState('')
  const portal = useContext(PortalData)
  const services = portal?.services
  const pendingHere = () => {
    const pending = services?.peekRecovery?.({ resource: 'progressReport', id: client.id, packageId: client.reportPackageId })
    return pending?.packageId === client.reportPackageId ? pending ?? null : null
  }
  const [unsavedAction, setUnsavedAction] = useState(pendingHere)
  // Focus can recover history while sharing is disabled for a permission check.
  // Missing pending input alone cannot prove that this device action succeeded.
  const confirmed = unsavedAction && services?.peekRecovery?.({
    resource: 'progressReportConfirmed', id: client.id, action: unsavedAction,
  }) === true
  useEffect(() => {
    if (confirmed && !busy) {
      setUnsavedAction(null)
      setActionError('')
    }
  }, [confirmed, busy])
  const reportService = useReportService()
  const report = usePreparedReport(reportService.progressFile, { client, timeZone }, !loading && reportsAvailable && exercises.length > 0)
  // A Trainer's progress rows can be withheld during a return check. Keep
  // only the review tied to the last measurements. The chart and the device
  // action still wait for current data, and any real change retires the file.
  const [measurements, setMeasurements] = useState(client.strengthProgress)
  if (!progressPending && measurements !== client.strengthProgress) setMeasurements(client.strengthProgress)
  const reviewedClient = progressPending ? { ...client, strengthProgress: measurements } : client
  const sharing = useReportSharing({ kind: 'progress', targetId: client.id, purchaseId: client.reportPackageId, includeSummary: true, videoIds: [] }, { client: reviewedClient, timeZone }, reportService.progressFile)
  const file = sharing.file ?? report.file
  // Open PDF and its instructions belong only to the file the browser could not share.
  // Retire them together without clearing an outstanding history receipt.
  const [viewer, setViewer] = useState(null)
  const shareFallback = viewer && viewer.file === (sharing.enabled ? sharing.file : file)
  if (viewer && !shareFallback) setViewer(null)
  const acting = useRef(false)

  const saveHistory = async (action, retryOnly = false) => {
    try {
      if (retryOnly) await onRecordAction(action, { retryOnly })
      else await onRecordAction(action)
      setUnsavedAction(null)
      setActionError('')
    } catch (error) {
      const rejected = error.status >= 400 && error.status < 500 && ![423, 429].includes(error.status)
      setUnsavedAction(rejected ? null : action)
      setActionError('PDF share opened, but its history could not be saved.')
    }
  }
  const shareReport = async () => {
    if (acting.current || checking || !reportsAvailable) return
    if (activeShares.has(services)) {
      setActionError('A progress report is still being shared.')
      return
    }
    const pending = pendingHere()
    if (!pending && !unsavedAction && services?.peekRecovery?.({ resource: 'progressReportPending', id: client.id, packageId: client.reportPackageId }) === true) {
      setActionError('Verify your session to confirm this report’s history.')
      return
    }
    const previous = pending ?? unsavedAction
    if (!previous) {
      if (report.error) return report.retry()
      if (!file) return
      if (sharing.enabled && !sharing.file) return sharing.authorize(sharing.retry)
    }
    acting.current = true
    if (services) activeShares.add(services)
    setBusy(true)
    setActionError('')
    try {
      if (previous) {
        await saveHistory(previous, true)
        return
      }
      setViewer(null)
      if (!reportService.canShare(file)) {
        setViewer({ file, message: 'PDF sharing is unavailable in this browser. Open the PDF to save a copy.' })
        return
      }
      const action = {
        id: `report-${globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`}`,
        kind: 'pdf_share_opened',
        ...(Object.hasOwn(client, 'reportPackageId') ? { packageId: client.reportPackageId } : {}),
      }
      // Keep native sharing in the click handler so the browser retains user activation.
      await reportService.share(file)
      sharing.reset()
      await saveHistory(action)
    } catch (error) {
      if (error.name !== 'AbortError') {
        setViewer({ file, message: reportShareError(error, 'progress') })
      }
    } finally {
      activeShares.delete(services)
      acting.current = false
      setBusy(false)
    }
  }
  const openReport = () => {
    if (checking || !reportsAvailable || !shareFallback) return
    setActionError('')
    try { reportService.open(file); setViewer({ file }) }
    catch (error) { setViewer({ file, message: error.message }) }
  }

  const feedback = actionError || viewer?.message
  const sharingBusy = sharing.busy || busy

  return <>
      {feedback && <FailureFeedback error={feedback} />}
      {!checking && sharing.message && !shareFallback && !busy && (sharing.failed ? <FailureFeedback error={sharing.message} /> : <p role="status">{sharing.message}</p>)}
      {report.preparing && !sharingBusy && <LoadingIndicator variant="spinner" label="Preparing PDF…" />}
      {report.error && <FailureFeedback error={report.error} />}
      {reportsAvailable && shareFallback && <div className="report-file-actions"><button data-action-size="report" type="button" className="secondary-button" disabled={checking || busy || Boolean(unsavedAction)} onClick={openReport}>Open PDF</button></div>}
      <div className="progress-tools">
        <div><strong>{loading ? <LoadingIndicator label="Loading completed sessions…" /> : `${completed} / ${total}`}</strong>{` ${countUnit(total, 'session')} completed`}</div>
        {reportsAvailable && (exercises.length > 0 || unsavedAction) && <div className="strength-progress-actions">
          <PdfAction label="Share Progress Report PDF" busy={sharingBusy} disabled={checking || (!unsavedAction && !file && !report.error)} onClick={shareReport} />
        </div>}
      </div>
  </>
}

function ExerciseProgressRow({ exercise, expanded, onToggle, loading = false }) {
  const chartId = useId()
  const summary = progressSummary(exercise)
  return <article className="strength-progress-item">
    <button type="button" className="strength-progress-row" aria-expanded={expanded} aria-controls={chartId}
      disabled={loading} aria-label={loading ? 'Loading exercise progress' : `${expanded ? 'Hide' : 'Show'} ${exercise.name} progress chart`} onClick={onToggle}>
      <strong className="strength-progress-name">{loading ? <LoadingIndicator label="Loading exercise…" /> : exercise.name}</strong>
      <span>{loading ? <LoadingIndicator label="Loading latest weight…" /> : <>{progressNumber(summary.latest)} <small>kg</small></>}</span>
      <em className={summary.change < 0 ? 'negative' : undefined}>{loading ? <LoadingIndicator label="Loading weight change…" /> : <>{progressChange(summary.change)} <small>kg</small></>}</em>
      <span>{loading ? <LoadingIndicator label="Loading completed count…" /> : summary.sessions}</span>
      <ControlIcon name="next" className="strength-progress-chevron" />
    </button>
    <div className="strength-chart-panel" id={chartId} hidden={!expanded}>
      {expanded && <>
        <div className="strength-chart-summary">
          <div><span>{exercise.shortName ?? exercise.name}</span><strong>{progressNumber(summary.latest)} <small>kg</small></strong></div>
          <dl>
            <div><dt>Change</dt><dd>{progressChange(summary.change)} kg</dd></div>
            <div><dt>Completed</dt><dd>{summary.sessions}</dd></div>
          </dl>
        </div>
        <StrengthProgressChart exercise={exercise} />
      </>}
    </div>
  </article>
}
