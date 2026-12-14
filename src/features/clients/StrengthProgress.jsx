import ControlIcon from '../../components/ControlIcon.jsx'
import BusyLabel from '../../components/BusyLabel.jsx'
import useReadRetention from '../../hooks/useReadRetention.js'
import { PortalData } from '../../hooks/usePortalData.js'
import { reportHistoryKey } from '../../services/apiPortalClientReads.js'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import ReportEmailButton from './ReportEmailButton.jsx'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import { managesOperations } from '../../app/permissions.js'
import usePageState from '../../hooks/usePageState.js'
import { useContext, useEffect, useId, useRef, useState } from 'react'
import Panel from '../../components/Panel.jsx'
import { PROGRESS_REPORT_ACTIONS } from '../../app/progress.js'
import PaginationControls from '../../components/PaginationControls.jsx'
import usePagination from '../../hooks/usePagination.js'
import { formatTimestamp } from '../../utils/date.js'
import { reportShareError } from '../../services/reportService.js'
import useReportService from '../../hooks/useReportService.js'
import usePreparedReport from '../../hooks/usePreparedReport.js'
import useReportSharing from '../../hooks/useReportSharing.js'

import StrengthProgressChart from './StrengthProgressChart.jsx'
import { progressNumber, progressSummary, progressChange } from './progressChart.js'

export default function StrengthProgress({ loading = false, client, user, timeZone, onRecordAction, onLoadHistory, reportsAvailable = true }) {
  const exercises = client.strengthProgress ?? []
  const exerciseScope = `${client.id}.${client.reportPackageId ?? 'legacy'}`
  const exercisePages = usePagination(exercises, exerciseScope, `client.${exerciseScope}.exercisePage`)
  const [selectedId, setSelectedId] = usePageState(`StrengthProgress.${client.reportPackageId ?? 'unassigned'}.selectedId`, '')

  const owner = reportsAvailable && managesOperations(user)
  const [historyOpen, setHistoryOpen] = usePageState(`client.${client.id}.reportHistoryOpen`, false)
  useReadRetention(historyOpen ? [reportHistoryKey({ id: client.id, packageId: client.reportPackageId })] : [])
  // Empty results are loaded too; a different actor or purchase must load its own history.
  const historyScope = `${user.id}.${client.id}.${client.reportPackageId ?? 'legacy'}`
  const peekRead = useContext(PortalData)?.services?.peekRead
  const retainedHistory = owner && historyOpen && peekRead?.({ key: reportHistoryKey({ id: client.id, packageId: client.reportPackageId }) })
  const [historyResult, setHistoryResult] = useState(null)
  const historyState = historyResult?.scope === historyScope ? historyResult : { items: retainedHistory?.value ?? [], loading: !retainedHistory, loaded: Boolean(retainedHistory), error: '' }
  const [historyRevision, setHistoryRevision] = useState(0)
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState('')
  const [unsavedAction, setUnsavedAction] = useState(null)
  const reportService = useReportService()
  const report = usePreparedReport(reportService.progressFile, { client, timeZone }, !loading && reportsAvailable && exercises.length > 0)
  const sharing = useReportSharing({ kind: 'progress', targetId: client.id, purchaseId: client.reportPackageId, includeSummary: true, videoIds: [] }, { client, timeZone }, reportService.progressFile)
  const file = sharing.file ?? report.file
  const [shareFallback, setShareFallback] = useState(false)
  const acting = useRef(false)

  useEffect(() => {
    if (!owner || !historyOpen) return
    let current = true
    const retained = peekRead?.({ key: reportHistoryKey({ id: client.id, packageId: client.reportPackageId }) })
    setHistoryResult(previous => ({ ...(previous?.scope === historyScope ? previous : { items: retained?.value ?? [], loaded: Boolean(retained) }), scope: historyScope, loading: true, error: '' }))
    Promise.resolve().then(() => onLoadHistory(client.reportPackageId)).then(items => {
      if (current) setHistoryResult({ scope: historyScope, items, loading: false, loaded: true, error: '' })
    }).catch(error => {
      if (current) setHistoryResult(previous => ({ ...previous, ...(error.resourceDenied || [401, 403, 404].includes(error.status) ? { items: [], loaded: false } : {}), loading: false, error: error.message || 'Could not load report history.' }))
    })
    return () => { current = false }
  }, [owner, historyOpen, historyScope, client.id, client.reportPackageId, onLoadHistory, historyRevision, peekRead])

  const saveHistory = async action => {
    try {
      await onRecordAction(action)
      setUnsavedAction(null)
      setActionError('')
      setHistoryRevision(current => current + 1)
    } catch {
      setUnsavedAction(action)
      const activity = action.kind.endsWith('_opened') ? PROGRESS_REPORT_ACTIONS[action.kind] : `${PROGRESS_REPORT_ACTIONS[action.kind]} started`
      setActionError(`${activity}, but its history could not be saved.`)
    }
  }
  const recordAction = async (kind, launch) => {
    if (acting.current || unsavedAction) return
    acting.current = true
    setBusy(true)
    setActionError('')
    try {
      const action = { id: `report-${globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`}`, kind, ...(Object.hasOwn(client, 'reportPackageId') ? { packageId: client.reportPackageId } : {}) }
      // Invoke before awaiting so native file sharing retains user activation.
      await launch()
      await saveHistory(action)
      return true
    } catch (error) {
      if (error.name !== 'AbortError') setActionError(kind === 'pdf_share_opened' ? reportShareError(error) : error.message || 'The progress report could not be opened.')
      return false
    } finally { acting.current = false; setBusy(false) }
  }
  const retryHistory = async () => {
    if (acting.current || !unsavedAction) return
    acting.current = true; setBusy(true)
    try { await saveHistory(unsavedAction) }
    finally { acting.current = false; setBusy(false) }
  }
  const exportReport = () => {
    if (unsavedAction) return retryHistory()
    if (report.error) return report.retry()
    return recordAction('pdf_export', () => reportService.download(file))
  }
  const shareReport = () => {
    if (acting.current) return
    if (unsavedAction) return retryHistory()
    if (report.error) return report.retry()
    if (!file) return
    if (sharing.enabled && !sharing.file) return sharing.authorize(sharing.retry)
    setShareFallback(!reportService.canShare(file))
    return recordAction('pdf_share_opened', () => reportService.share(file))
  }
  const openReport = () => {
    try { reportService.open(file); setActionError('') }
    catch (error) { setActionError(error.message) }
  }

  const actionFeedback = actionError && <FailureFeedback error={actionError} />

  return (
    <div className="stack-gap strength-progress" aria-label="Strength progress">
      {owner && <Panel className="report-history-panel">
        <button data-action-size="report" type="button" className="secondary-button small" aria-expanded={historyOpen}
          aria-controls="progress-report-history" onClick={() => setHistoryOpen(open => !open)} aria-label={historyOpen ? 'Hide Export/WhatsApp History' : 'View Export/WhatsApp History'}>
          {historyOpen ? "Hide History" : "Share History"}
        </button>
        {historyOpen && <div id="progress-report-history" className="report-history" aria-label="Export/WhatsApp history">
          {!historyState.loaded && <><div className="report-history-head" aria-hidden="true"><span>Action</span><span>Date &amp; time</span><span>Staff</span></div><article className="report-history-row"><strong><LoadingIndicator label="Loading report action…" /></strong><span><LoadingIndicator label="Loading report date and time…" /></span><span><LoadingIndicator label="Loading report staff…" /></span></article></>}
          {historyState.error && <>
            <FailureFeedback error={historyState.error} onRecover={() => setHistoryRevision(value => value + 1)} reading retained />
          </>}
          {historyState.loaded &&
            <ReportHistoryRows clientId={client.id} packageId={client.reportPackageId} items={historyState.items} timeZone={timeZone} />}
        </div>}
      </Panel>}
      {actionFeedback}
      {sharing.message && (sharing.failed ? <FailureFeedback error={sharing.message} /> : <p role="status">{sharing.message}</p>)}
      {report.preparing && <LoadingIndicator label="Preparing PDF…" />}
      {report.error && <FailureFeedback error={report.error} />}
      {shareFallback && file && <div className="report-file-actions"><button data-action-size="report" type="button" className="secondary-button" disabled={busy || Boolean(unsavedAction)} onClick={openReport}>Open PDF</button></div>}
      {!loading && !exercises.length ? <Panel><div className="empty">No completed exercise loads yet.</div></Panel> : <Panel>
        <div className="strength-progress-head">
          <div className="strength-progress-title">
            <h2>Strength Progress</h2>
            <p>Completed exercise loads over time</p>
          </div>
          {reportsAvailable && <div className="strength-progress-actions">
            <ReportEmailButton key={`${client.id}:${client.reportPackageId}`} clientId={client.id} purchaseId={client.reportPackageId} disabled={busy || sharing.busy || (!file && !report.error)} />
            <button data-action-size="report"
              type="button"
              className="secondary-button strength-progress-export"
              aria-label="Download Progress Report PDF"
              disabled={busy || sharing.busy || (!file && !report.error)}
              onClick={exportReport}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 4v10m0 0 4-4m-4 4-4-4M5 17.5V20h14v-2.5" />
              </svg>
              <span>Download PDF</span>
            </button>
            <button data-action-size="report"
              type="button"
              className="secondary-button strength-progress-share"
              aria-label="Share Progress Report PDF"
              disabled={busy || sharing.busy || (!file && !report.error)}
              onClick={shareReport}
            >
              {sharing.busy ? <BusyLabel>Checking</BusyLabel> : <><svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 16V3m0 0-4 4m4-4 4 4M7 10H4v11h16V10h-3" />
              </svg>
              <span>{sharing.pending ? 'Check' : 'Share PDF'}</span></>}
            </button>
          </div>}
        </div>

        <div className="strength-progress-list" aria-label="Exercise progress">
          <div className="strength-progress-columns" aria-hidden="true">
            <span>Exercise</span><span>Latest</span><span>Change</span><span>Completed</span><span />
          </div>
          {loading && !exercisePages.items.length && <ExerciseProgressRow loading exercise={{ name: '', points: [] }} expanded={false} />}
          {exercisePages.items.map(exercise => <ExerciseProgressRow key={exercise.id} exercise={exercise} expanded={exercise.id === selectedId}
            onToggle={() => setSelectedId(current => current === exercise.id ? '' : exercise.id)} />)}
        </div>
        <PaginationControls {...exercisePages} onPage={exercisePages.setPage} />
      </Panel>}
    </div>
  )
}

function ReportHistoryRows({ clientId, packageId, items, timeZone }) {
  const scope = `${clientId}.${packageId ?? 'legacy'}`
  // Mount pagination only with loaded records, so an empty loading state cannot
  // clamp a saved page or feed navigation writes back into history loading.
  const pages = usePagination(items, scope, `client.${scope}.reportHistoryPage`)
  return <>
    <div className="report-history-head" aria-hidden="true"><span>Action</span><span>Date &amp; time</span><span>Staff</span></div>
    {pages.items.map(entry => <article className="report-history-row" key={entry.id}>
      <strong>{PROGRESS_REPORT_ACTIONS[entry.kind]}</strong>
      <time dateTime={entry.at}>{formatTimestamp(entry.at, timeZone)}</time>
      <span>{entry.by.name}</span>
    </article>)}
    {!items.length && <p className="empty">No export or WhatsApp history yet.</p>}
    <PaginationControls {...pages} onPage={pages.setPage} />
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
      <span>{loading ? <LoadingIndicator label="Loading completed count…" /> : exercise.points.length}</span>
      <ControlIcon name="next" className="strength-progress-chevron" />
    </button>
    <div className="strength-chart-panel" id={chartId} hidden={!expanded}>
      {expanded && <>
        <div className="strength-chart-summary">
          <div><span>{exercise.shortName ?? exercise.name}</span><strong>{progressNumber(summary.latest)} <small>kg</small></strong></div>
          <dl>
            <div><dt>Change</dt><dd>{progressChange(summary.change)} kg</dd></div>
            <div><dt>Completed</dt><dd>{exercise.points.length}</dd></div>
          </dl>
        </div>
        <StrengthProgressChart exercise={exercise} />
      </>}
    </div>
  </article>
}
