import { canManageRemuneration } from '../../app/permissions.js'
import RecordPanel from '../../components/RecordPanel.jsx'
import RecordLink from '../../components/RecordLink.jsx'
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
import { formatMoney, payReady } from '../../app/remuneration.js'
import { formatDate } from '../../utils/date.js'

import PayGroups, { PayStatus } from './PayGroups.jsx'
import ApproveAll from './ApproveAll.jsx'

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
    <div><span>Completed</span><strong>{loading ? <LoadingIndicator label="Loading completed sessions…" /> : <>{total('sessions')}{records.length > 0 && ` / ${records.reduce((sum, record) => sum + record.totalSessions, 0)}`}</>}</strong></div>
    <div><span>Hours</span><strong>{loading ? <LoadingIndicator label="Loading training hours…" /> : (total('minutes') / 60).toFixed(1)}</strong></div>
    <div><span>{(totals ? totals.anyReview : records.some(record => record.reviewCount)) ? 'Pay so far' : 'Total pay'}</span><strong>{loading ? <LoadingIndicator label="Loading remuneration amount…" /> : money(total('amountCents'))}</strong></div>
  </div>
}

function BreakdownHead({ trainer = false }) {
  const labels = trainer ? ['Trainer', 'Completed', 'Remuneration', 'Status', 'View'] : ['Client', 'Date', 'Status', 'Amount', 'View']
  return <div className={`compact-list-head remuneration-${trainer ? 'trainer' : 'session'}-grid`} role={trainer ? 'row' : undefined} aria-hidden={trainer ? undefined : true}>
    {labels.map(label => <span key={label} role={trainer ? 'columnheader' : undefined}>{label}</span>)}
  </div>
}

function SessionGroups({ record, scope, money, onOpenSession }) {
  return <>
    <PayGroups scope={scope} records={record.rows}>{items => <div className="compact-list remuneration-session-list" aria-label={scope ? "Current session breakdown" : "Cycle session breakdown"}>
      <BreakdownHead />
      {items.map(row => <RecordRow as="article" className="compact-list-row remuneration-session remuneration-session-grid" key={row.sessionId} data-session-id={row.sessionId} onOpen={() => onOpenSession(row.sessionId)}>
        <strong className="remuneration-session-client">{row.clientName}</strong>
        <time className="remuneration-session-date" dateTime={row.date}>{formatDate(row.date)}</time>
        <StatusBadge tone={row.status === 'completed' ? 'green' : 'amber'}>{row.status === 'completed' ? 'Completed' : 'Not completed'}</StatusBadge>
        <strong className="remuneration-session-rate">{row.amountCents === null ? '—' : money(row.amountCents)}</strong>
        <RecordLink className="compact-view" aria-label={`View Session · ${row.clientName} · ${formatDate(row.date)}`} onClick={() => onOpenSession(row.sessionId)} />
      </RecordRow>)}
    </div>}</PayGroups>
    {!record.rows.length && <p className="empty">No sessions in this cycle.</p>}
  </>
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
    <div className="remuneration-section-head"><div><span className="trainer-label">Trainer</span><h2>{record.trainerName}</h2></div><PayStatus record={record} approved={approved} /></div>
    <Totals records={[record]} money={money} />
    {approvalConfirmed !== null && !approved && <p role="status">Approval confirmed. Waiting for the approved breakdown; the displayed review has changed.</p>}
    {record.changed && <p className="validation-copy" role="alert">Session records changed after approval. The approved total stays fixed. Review the current records below.</p>}
    {record.approvedAt && <p className="muted">Approved {formatDate(record.approvedAt.slice(0, 10))}.</p>}
    {!approved && record.closed && record.reviewCount > 0 && <p className="validation-copy" role="alert">{record.reviewCount} session(s) need attention before approval. Check session completion, dates and the trainer’s preset rates.</p>}
    <SessionGroups record={record} money={money} onOpenSession={onOpenSession} />
    {record.changed && <section aria-label="Changes since approval">
      <h3>Current session records</h3>
      <Totals records={[record.current]} money={money} />
      <SessionGroups record={record.current} scope="current" money={money} onOpenSession={onOpenSession} />
    </section>}
    {error && <FailureFeedback error={error} />}
    {owner && (!approved || uncertain) && <div className="remuneration-actions">
      <button data-action-size="remuneration" className="primary-button" type="button" disabled={busy || approvalConfirmed !== null || conflictedRevision === record.revision || (!uncertain && !payReady(record))} onClick={approve} aria-label={uncertain ? 'Check original remuneration approval' : 'Approve Remuneration'}>{uncertain ? "Check" : "Approve"}</button>
    </div>}
  </>
}

function PayCycleList({ views, user, money, onNavigate, loading, remote }) {
  const pagination = usePagination(views, user.id, 'remuneration.cyclePage', remote)
  return <>
    <div className="compact-list" aria-label="Pay cycles">
      <div className="compact-list-head remuneration-cycle-grid" aria-hidden="true"><span>Pay cycle</span><span>Completed</span><span>Remuneration</span><span>View</span></div>
      {pagination.items.map(view => <RecordRow as="article" className="compact-list-row remuneration-cycle-grid" key={view.key} data-cycle-key={view.key} onOpen={() => onNavigate(`remuneration/${view.key}`)}>
        <strong>{cycleLabel(view.cycle)}</strong>
        <span data-label="Completed">{view.totals ? view.totals.sessions : view.trainers.reduce((total, record) => total + record.sessions, 0)}</span>
        <span data-label="Remuneration">{money(view.totals ? view.totals.amountCents : view.trainers.reduce((total, record) => total + record.amountCents, 0))}</span>
        <div className="remuneration-cycle-actions">{view.isCurrent ? <StatusBadge tone="blue">Current</StatusBadge> : <StatusBadge tone="neutral">Closed</StatusBadge>}<RecordLink className="compact-view" aria-label={`View pay cycle ${view.key}`} onClick={() => onNavigate(`remuneration/${view.key}`)} /></div>
      </RecordRow>)}
      {loading && !views.length && <article className="compact-list-row remuneration-cycle-grid">{['Pay cycle', 'Completed', 'Remuneration'].map(label => <span data-label={label} key={label}><LoadingIndicator label={`Loading ${label.toLowerCase()}…`} /></span>)}<RecordLink className="compact-view" disabled aria-label="View pay cycle" /></article>}
      {!loading && !views.length && <p className="empty">No pay cycles available.</p>}
    </div>
    <PaginationControls {...pagination} onPage={pagination.setPage} />
  </>
}

function PayCell({ label, children }) {
  return <span role="cell" data-label={label}><span className="pay-value">{children}</span></span>
}

function TrainerList({ view, money, onNavigate, hidden, onApproveAll, readDetail }) {
  const records = view.trainers.filter(record => record.totalSessions > 0)
  return <>
    <Totals records={records} money={money} totals={view.totals} />
    <PayGroups records={records} trainers>{items => <div className="compact-list remuneration-table" role="table" aria-label="Trainer remuneration">
      <BreakdownHead trainer />
      {items.map(record => <RecordRow className="compact-list-row remuneration-trainer-grid remuneration-trainer-row" role="row" key={record.trainerId} onOpen={() => onNavigate(`remuneration/${view.key}/${record.trainerId}`)}>
        <strong role="cell">{record.trainerName}</strong>
        <PayCell label="Completed">{record.sessions} / {record.totalSessions}</PayCell>
        <PayCell label="Remuneration">{money(record.amountCents)}</PayCell>
        <PayCell label="Status">
          <PayStatus record={record} />
          {record.changed && <small>Review changes</small>}
        </PayCell>
        <span role="cell"><RecordLink className="compact-view" aria-label={`View remuneration for ${record.trainerName}`} onClick={() => onNavigate(`remuneration/${view.key}/${record.trainerId}`)} /></span>
      </RecordRow>)}
    </div>}</PayGroups>
    {!records.length && <p className="empty">No trainer remuneration in this cycle.</p>}
    <ApproveAll view={{ ...view, trainers: records }} label={cycleLabel(view.cycle)} money={money} hidden={hidden} onApproveAll={onApproveAll} readDetail={readDetail} />
  </>
}

export default function RemunerationPage({ user, views, policy, cycleKey, trainerId, onNavigate, onApprove, onApproveAll, readDetail, onOpenSession, apiApprovalRecovery = false, loading = false, loadingTotals = null, remote }) {
  const [hidden, setHidden] = usePageState('RemunerationPage.hidden', true)
  const money = cents => hidden ? '••••' : formatMoney(cents, policy)
  const owner = canManageRemuneration(user)
  const view = views.find(view => view.key === cycleKey)
  const selectedId = owner ? trainerId : user.trainerId
  const selected = view?.trainers.find(record => record.trainerId === selectedId)
  const inaccessible = (cycleKey && !view) || (trainerId && !owner && trainerId !== user.trainerId) || (view && selectedId && !selected)
  const count = !cycleKey ? (remote ? remote.total : views.length)
    : selectedId ? selected?.rows.length : view?.trainers.filter(record => record.totalSessions > 0).length
  const unit = !cycleKey ? 'cycle' : selectedId ? 'session' : 'trainer'
  return <div className="remuneration-page">
    <RecordPanel accessory={<MoneyToggle hidden={hidden} onClick={() => setHidden(value => !value)} />} icon="pay" title="Remuneration" count={inaccessible ? undefined : count} unit={unit} pending={loading}>
      <div className="remuneration-toolbar">
        {!cycleKey ? <span className="pay-period-label">Monthly pay cycles</span> : (loading ? <LoadingIndicator label="Loading pay cycle dates…" /> : view && !inaccessible && <>
          <p className="remuneration-cycle-caption">{cycleLabel(view.cycle)}</p>
          {view.isCurrent ? <StatusBadge tone="blue">Current</StatusBadge> : <StatusBadge tone="neutral">Closed</StatusBadge>}
        </>)}

      </div>
      {loading && cycleKey ? <>
        {selectedId && <div className="remuneration-section-head"><div><span className="trainer-label">Trainer</span><h2><LoadingIndicator label="Loading trainer name…" /></h2></div><StatusBadge className="remuneration-status"><LoadingIndicator label="Loading remuneration status…" /></StatusBadge></div>}
        <Totals records={[]} money={money} loading={!loadingTotals} totals={loadingTotals} />
        <PayGroups loading trainers={!selectedId} />
      </> : inaccessible && !loading ? <Panel><p>This remuneration record is unavailable for your account.</p><button data-action-size="remuneration" className="secondary-button" onClick={() => onNavigate('remuneration')} aria-label="Back to Remuneration">Back</button></Panel>
        : !cycleKey ? <PayCycleList loading={loading} views={views} user={user} money={money} onNavigate={onNavigate} remote={remote} />
          : selected ? <TrainerBreakdown key={`${view.key}/${selected.trainerId}`} record={selected} apiApprovalRecovery={apiApprovalRecovery} owner={owner} hidden={hidden} money={money} onApprove={onApprove} onOpenSession={onOpenSession} />
              : <TrainerList key={view.key} view={view} money={money} onNavigate={onNavigate} hidden={hidden} onApproveAll={onApproveAll} readDetail={readDetail} />}
    </RecordPanel>
  </div>
}
