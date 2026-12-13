import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import RecordRow from '../../components/RecordRow.jsx'
import usePageState from '../../hooks/usePageState.js'
import { useRef, useState } from 'react'
import Panel from '../../components/Panel.jsx'
import StatusBadge from '../../components/StatusBadge.jsx'
import PaginationControls from '../../components/PaginationControls.jsx'
import usePagination from '../../hooks/usePagination.js'
import { useActionConfirmation } from '../../components/ActionConfirmationProvider.jsx'
import { useNotifications } from '../../components/NotificationProvider.jsx'
import { formatMoney } from '../../app/remuneration.js'
import { formatDate } from '../../utils/date.js'

const tones = { Approved: 'green', 'Pending approval': 'amber', 'Pending review': 'red', 'In progress': 'blue' }
const cycleLabel = cycle => { return `${formatDate(cycle.start)} – ${formatDate(cycle.end)}` }
function MoneyToggle({ hidden, onClick }) {
  return <button data-action-size="remuneration" type="button" className="secondary-button remuneration-money-toggle" aria-label={hidden ? 'Show remuneration amounts' : 'Hide remuneration amounts'} aria-pressed={hidden} onClick={onClick}>
    <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" />{hidden && <path d="m3 3 18 18" />}</svg>
    <span>{hidden ? 'Show' : 'Hide'}</span>
  </button>
}
function Totals({ records, money, loading = false, totals }) {
  const total = key => totals ? totals[key] : records.reduce((sum, record) => sum + record[key], 0)
  return <div className="remuneration-totals">
    <div><span>Completed sessions</span><strong>{loading ? <LoadingIndicator label="Loading completed sessions…" /> : total('sessions')}</strong></div>
    <div><span>Training hours</span><strong>{loading ? <LoadingIndicator label="Loading training hours…" /> : (total('minutes') / 60).toFixed(1)}</strong></div>
    <div><span>{(totals ? totals.anyReview : records.some(record => record.reviewCount)) ? 'Calculated amount so far' : 'Remuneration'}</span><strong>{loading ? <LoadingIndicator label="Loading remuneration amount…" /> : money(total('amountCents'))}</strong></div>
  </div>
}

function BreakdownHead({ trainer = false }) {
  const labels = trainer ? ['Name', 'Sessions', 'Remuneration', 'Status', 'View'] : ['Client', 'Date', 'Amount', 'View']
  return <div className={`compact-list-head remuneration-${trainer ? 'trainer' : 'session'}-grid`} role={trainer ? 'row' : undefined} aria-hidden={trainer ? undefined : true}>
    {labels.map(label => <span key={label} role={trainer ? 'columnheader' : undefined}>{label}</span>)}
  </div>
}

function TrainerBreakdown({ record, owner, hidden, money, onApprove, onOpenSession, apiApprovalRecovery }) {
  const confirm = useActionConfirmation()
  const { notify } = useNotifications()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [uncertain, setUncertain] = useState(null)
  const [approvalConfirmed, setApprovalConfirmed] = useState(null)
  const [conflictedRevision, setConflictedRevision] = useState(null)
  const operationPending = useRef(false)
  const pagination = usePagination(record.rows, `${record.cycle.key}/${record.trainerId}`, 'remuneration.sessionPage')
  const approved = record.status === 'Approved' || (approvalConfirmed !== null && approvalConfirmed === record.revision)

  const approve = async () => {
    if (operationPending.current || approvalConfirmed || conflictedRevision === record.revision) return
    if (hidden && !uncertain) {
      notify({ tone: 'info', message: 'Show amounts to review the total before approving.' })
      return
    }
    operationPending.current = true
    setBusy(true); setError('')
    try {
      const commit = async () => {
        const intent = uncertain ?? { cycle: record.cycle.key, trainerId: record.trainerId, revision: record.revision }
        await onApprove(intent.cycle, intent.trainerId, intent.revision)
        setApprovalConfirmed(intent.revision)
        setUncertain(null)
      }
      if (uncertain) await commit()
      else await confirm({ busyLabel: 'Approving',
        title: 'Approve trainer remuneration?',
        message: `Approve ${record.sessions} completed sessions for ${record.trainerName}, totalling ${money(record.amountCents)}. This stores the calculated breakdown and notifies the trainer.`,
        confirmLabel: 'Approve Remuneration',
      }, commit)
    } catch (failure) {
      if (failure.code === 'state_conflict' && failure.status === 409) setConflictedRevision(record.revision)
      setError(failure.message || 'Could not approve. Try again.')
      if (apiApprovalRecovery && (!failure.status || failure.status >= 500)) setUncertain(value => value ?? { cycle: record.cycle.key, trainerId: record.trainerId, revision: record.revision })
      else setUncertain(null)
    } finally { operationPending.current = false; setBusy(false) }
  }

  return <>
    <div className="remuneration-section-head"><h2>{record.trainerName}</h2><StatusBadge className="remuneration-status" tone={tones[approved ? 'Approved' : record.status]}>{approved ? 'Approved' : record.status}</StatusBadge></div>
    <Totals records={[record]} money={money} />
    {approvalConfirmed !== null && !approved && <p role="status">Approval confirmed. Waiting for the approved breakdown; the displayed review has changed.</p>}
    {record.changed && <p className="validation-copy" role="alert">Session records changed after approval. This page keeps the approved breakdown; the current records have {record.current.sessions} sessions. The changes need a separate owner review.</p>}
    {record.approvedAt && <p className="muted">Approved {formatDate(record.approvedAt.slice(0, 10))}.</p>}
    {!approved && record.closed && record.reviewCount > 0 && <p className="validation-copy" role="alert">{record.reviewCount} session(s) need attention before approval. Check session completion, dates and the trainer’s preset rates.</p>}
    <div className="compact-list remuneration-session-list" aria-label="Cycle session breakdown">
      <BreakdownHead />
      {pagination.items.map(row => <RecordRow as="article" className="compact-list-row remuneration-session remuneration-session-grid" key={row.sessionId} data-session-id={row.sessionId} onOpen={() => onOpenSession(row.sessionId)}>
        <strong className="remuneration-session-client">{row.clientName}</strong>
        <time className="remuneration-session-date" dateTime={row.date}>{formatDate(row.date)}</time>
        <strong className="remuneration-session-rate">{row.amountCents === null ? '—' : money(row.amountCents)}</strong>
        <button type="button" className="secondary-button compact-view action-icon" aria-label={`View Session · ${row.clientName} · ${formatDate(row.date)}`} onClick={() => onOpenSession(row.sessionId)}><span aria-hidden="true">→</span></button>
      </RecordRow>)}
      {!record.rows.length && <p className="empty">No sessions in this cycle.</p>}
    </div>
    <PaginationControls {...pagination} onPage={pagination.setPage} />
    {error && <FailureFeedback error={error} />}
    {owner && (!approved || uncertain) && <div className="remuneration-actions">
      <button data-action-size="remuneration" className="primary-button" type="button" disabled={busy || approvalConfirmed !== null || conflictedRevision === record.revision || (!uncertain && (!record.closed || !record.sessions || Boolean(record.reviewCount)))} onClick={approve} aria-label={uncertain ? 'Check original remuneration approval' : 'Approve Remuneration'}>{uncertain ? "Check" : "Approve"}</button>
    </div>}
  </>
}

function PayCycleList({ views, user, money, onNavigate, loading, remote }) {
  const pagination = usePagination(views, user.id, 'remuneration.cyclePage', remote)
  return <Panel>
    <div className="compact-list" aria-label="Pay cycles">
      <div className="compact-list-head remuneration-cycle-grid" aria-hidden="true"><span>Pay cycle</span><span>Completed</span><span>Remuneration</span><span>View</span></div>
      {pagination.items.map(view => <RecordRow as="article" className="compact-list-row remuneration-cycle-grid" key={view.key} data-cycle-key={view.key} onOpen={() => onNavigate(`remuneration/${view.key}`)}>
        <strong>{cycleLabel(view.cycle)}</strong>
        <span>{view.totals ? view.totals.sessions : view.trainers.reduce((total, record) => total + record.sessions, 0)}</span>
        <span>{money(view.totals ? view.totals.amountCents : view.trainers.reduce((total, record) => total + record.amountCents, 0))}</span>
        <div className="remuneration-cycle-actions">{view.isCurrent && <StatusBadge tone="blue">Current</StatusBadge>}<button type="button" className="secondary-button compact-view action-icon" aria-label={`View pay cycle ${view.key}`} onClick={() => onNavigate(`remuneration/${view.key}`)}><span aria-hidden="true">→</span></button></div>
      </RecordRow>)}
      {loading && !views.length && <article className="compact-list-row remuneration-cycle-grid">{['Pay cycle', 'Completed', 'Remuneration'].map(label => <span key={label}><LoadingIndicator label={`Loading ${label.toLowerCase()}…`} /></span>)}<button className="secondary-button compact-view action-icon" disabled aria-label="View pay cycle">→</button></article>}
      {!loading && !views.length && <p className="empty">No pay cycles available.</p>}
    </div>
    <PaginationControls {...pagination} onPage={pagination.setPage} />
  </Panel>
}

function TrainerList({ view, user, money, onNavigate, remote }) {
  const records = view.trainers
  const pagination = usePagination(records, `${user.id}/${view.key}`, 'remuneration.trainerPage', remote)
  return <>
    <Totals records={records} money={money} totals={view.totals} />
    <div className="compact-list remuneration-table" role="table" aria-label="Trainer remuneration">
      <BreakdownHead trainer />
      {pagination.items.map(record => <RecordRow className="compact-list-row remuneration-trainer-grid remuneration-trainer-row" role="row" key={record.trainerId} onOpen={() => onNavigate(`remuneration/${view.key}/${record.trainerId}`)}>
        <strong role="cell">{record.trainerName}</strong><span role="cell" data-label="Sessions">{record.sessions}</span><span role="cell" data-label="Remuneration">{money(record.amountCents)}{record.reviewCount > 0 && <small>Partial</small>}</span><span role="cell" data-label="Status"><StatusBadge className="remuneration-status" tone={tones[record.status]}>{record.status}</StatusBadge>{record.changed && <small>Review changes</small>}</span><span role="cell"><button type="button" className="secondary-button compact-view action-icon" aria-label={`View remuneration for ${record.trainerName}`} onClick={() => onNavigate(`remuneration/${view.key}/${record.trainerId}`)}><span aria-hidden="true">→</span></button></span>
      </RecordRow>)}
    </div>
    {!records.length && <p className="empty">No trainer remuneration in this cycle.</p>}
    <PaginationControls {...pagination} onPage={pagination.setPage} />
  </>
}

export default function RemunerationPage({ user, views, policy, cycleKey, trainerId, onNavigate, onApprove, onOpenSession, apiApprovalRecovery = false, loading = false, loadingTotals = null, remote }) {
  const [hidden, setHidden] = usePageState('RemunerationPage.hidden', true)
  const money = cents => hidden ? '••••' : formatMoney(cents, policy)
  const owner = user.role === 'owner'
  const view = views.find(view => view.key === cycleKey)
  const selectedId = owner ? trainerId : user.trainerId
  const selected = view?.trainers.find(record => record.trainerId === selectedId)
  const inaccessible = (cycleKey && !view) || (trainerId && !owner && trainerId !== user.trainerId) || (view && selectedId && !selected)
  return <div className="remuneration-page">
    <div className="page-head"><div><span className="eyebrow">Monthly pay cycles</span><h1>Remuneration</h1></div><MoneyToggle hidden={hidden} onClick={() => setHidden(value => !value)} /></div>
    {loading && cycleKey ? <>
      <div className="remuneration-toolbar"><LoadingIndicator label="Loading pay cycle dates…" /></div>
      <Panel>{selectedId && <div className="remuneration-section-head"><h2><LoadingIndicator label="Loading trainer name…" /></h2><StatusBadge className="remuneration-status"><LoadingIndicator label="Loading remuneration status…" /></StatusBadge></div>}<Totals records={[]} money={money} loading={!loadingTotals} totals={loadingTotals} /><div className={`compact-list ${selectedId ? 'remuneration-session-list' : 'remuneration-table'}`}>
        <BreakdownHead trainer={!selectedId} />{selectedId ? <article className="compact-list-row remuneration-session remuneration-session-grid">
          <strong className="remuneration-session-client"><LoadingIndicator label="Loading client…" /></strong>
          <span className="remuneration-session-date"><LoadingIndicator label="Loading date…" /></span>
          <strong className="remuneration-session-rate"><LoadingIndicator label="Loading amount…" /></strong>
          <button className="secondary-button compact-view action-icon" disabled aria-label="View session">→</button>
        </article> : <div className="compact-list-row remuneration-trainer-grid remuneration-trainer-row" role="row">
          <strong role="cell"><LoadingIndicator label="Loading trainer name…" /></strong>
          {['Sessions', 'Remuneration', 'Status'].map(label => <span role="cell" data-label={label} key={label}>{label === 'Status' ? <StatusBadge className="remuneration-status"><LoadingIndicator label="Loading remuneration status…" /></StatusBadge> : <LoadingIndicator label={`Loading ${label.toLowerCase()}…`} />}</span>)}
          <span role="cell"><button className="secondary-button compact-view action-icon" disabled aria-label="View remuneration">→</button></span>
        </div>}
      </div></Panel>
    </> : inaccessible && !loading ? <Panel><p>This remuneration record is unavailable for your account.</p><button data-action-size="remuneration" className="secondary-button" onClick={() => onNavigate('remuneration')} aria-label="Back to Remuneration">Back</button></Panel>
      : !cycleKey ? <PayCycleList loading={loading} views={views} user={user} money={money} onNavigate={onNavigate} remote={remote} />
        : <>
          <div className="remuneration-toolbar"><p className="remuneration-cycle-caption">{cycleLabel(view.cycle)}</p>{view.isCurrent && <StatusBadge tone="blue">Current</StatusBadge>}</div>
          <Panel>{selected ? <TrainerBreakdown key={`${view.key}/${selected.trainerId}`} record={selected} apiApprovalRecovery={apiApprovalRecovery} owner={owner} hidden={hidden} money={money} onApprove={onApprove} onOpenSession={onOpenSession} />
            : <TrainerList view={view} user={user} money={money} onNavigate={onNavigate} remote={remote} />}</Panel>
        </>}
  </div>
}
