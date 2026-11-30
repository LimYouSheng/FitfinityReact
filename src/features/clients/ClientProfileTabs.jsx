import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import ApiClientAssignmentButton from './ApiClientAssignmentButton.jsx'
import ReassignTrainerDialog from './ReassignTrainerDialog.jsx'
import ApiPackageActionButton from './ApiPackageActionButton.jsx'
import { managesOperations } from '../../app/permissions.js'
import { isOpenSession, isSessionHistory, sessionSequence, sortSessions, sessionStatus } from '../../app/sessionRules.js'
import { weeklyFrequencyLabel } from '../../app/packages.js'
import Panel from '../../components/Panel.jsx'
import PaginationControls from '../../components/PaginationControls.jsx'
import usePagination from '../../hooks/usePagination.js'
import usePageState from '../../hooks/usePageState.js'
import { formatDate, formatTimestamp, weekday } from '../../utils/date.js'
import { packageDayProgress } from '../../utils/date.js'
import { useEffect, useState } from 'react'
import PackageProgress from './PackageProgress.jsx'
import RenewPackageDialog from './RenewPackageDialog.jsx'
import ClientReactivationDialog from './ClientReactivationDialog.jsx'
import ApiClientReactivationButton from './ApiClientReactivationButton.jsx'
import { useEditGuard } from '../../components/EditGuardProvider.jsx'
import ConfirmDialog from '../../components/ConfirmDialog.jsx'
import StatusBadge from '../../components/StatusBadge.jsx'
import DateFilterField from '../../components/DateFilterField.jsx'
import { businessClock } from '../../app/clock.js'
import { deletablePackageSessions, pastClientPackages, packageForRecord } from '../../app/clientPackages.js'

function PackageTab({ assignmentWorkflow, onReassignTrainer, readOnly = false, renewalReadOnly = readOnly, renewalWorkflow, packageActionWorkflow, packageReactivationWorkflow, client, clients, user, trainers, sessions, packages, policy, today, onRenewPackage, onDeactivatePackage, onReactivatePackage, onDeletePackageSessions, packageCreditTransactions = [] }) {
  const { activeEdit, setActiveEdit } = useEditGuard()
  const [assignmentPackage, setAssignmentPackage] = useState(null)
  useEffect(() => {
    if (!assignmentPackage) return
    setActiveEdit('Package Trainer reassignment')
    return () => setActiveEdit(null)
  }, [assignmentPackage, setActiveEdit])
  const [deletePackage, setDeletePackage] = useState(null)
  const [renewOpen, setRenewOpen] = useState(false)
  const [deactivateOpen, setDeactivateOpen] = useState(null)
  const [reactivateOpen, setReactivateOpen] = useState(null)
  const [deleteUpcoming, setDeleteUpcoming] = useState(false)
  const [deactivating, setDeactivating] = useState(false)
  const [deactivationError, setDeactivationError] = useState('')
  const clock = businessClock(new Date(), policy.timeZone)
  const eligibleCount = purchased => deletablePackageSessions(client, purchased.id, sessions, packageCreditTransactions, clock).length
  const remaining = Math.max(0, (client.package?.total ?? 0) - (client.package?.used ?? 0))
  const usage = (client.package?.total ?? 0) ? Math.round(((client.package?.used ?? 0) / (client.package?.total ?? 0)) * 100) : 0
  const history = pastClientPackages(client)
  const additional = (client.additionalPackages ?? []).filter(item => item.status !== 'inactive')
  const pagination = usePagination(history, client.id, 'client.packageHistoryPage')
  const elapsedDays = packageDayProgress(client.package?.startDate, client.package?.validityDays, today)

  const assignment = purchased => client.status !== 'inactive' && managesOperations(user) && purchased?.status !== 'inactive' && (
    assignmentWorkflow ? <ApiClientAssignmentButton key={purchased.id} client={client} workflow={assignmentWorkflow(purchased.id)} timeZone={policy.timeZone} disabled={Boolean(activeEdit)} onEditing={editing => setActiveEdit(editing ? 'Package Trainer reassignment' : null)} />
      : !readOnly && <button type="button" className="text-action" disabled={Boolean(activeEdit)} onClick={() => setAssignmentPackage(purchased.id)}>Reassign Trainer</button>
  )
  const trainerName = purchased => trainers.find(person => person.id === (purchased?.trainerId ?? client.trainerId))?.name ?? '—'
  return (
    <div className="stack-gap">
      {assignmentPackage && <ReassignTrainerDialog client={client} purchaseId={assignmentPackage} trainers={trainers} sessions={sessions} packageCreditTransactions={packageCreditTransactions} timeZone={policy.timeZone} onSave={onReassignTrainer} onClose={() => setAssignmentPackage(null)} />}
      {renewOpen && !renewalReadOnly && managesOperations(user) && client.status !== 'inactive' && <RenewPackageDialog client={client} clients={clients} trainers={trainers} sessions={sessions} packages={packages} policy={policy} today={today} onSave={onRenewPackage} renewalWorkflow={renewalWorkflow} onClose={() => setRenewOpen(false)} />}
      {reactivateOpen && !readOnly && managesOperations(user) && client.status !== 'inactive' && <ClientReactivationDialog
        key={reactivateOpen} packageId={reactivateOpen} client={client} clients={clients} trainers={trainers} sessions={sessions}
        packageCreditTransactions={packageCreditTransactions} onSave={onReactivatePackage} onClose={() => setReactivateOpen(null)} />}
      <Panel>
        <div className="section-head package-section-head"><div><h2>Current Package</h2>{client.package && client.package.status !== 'inactive' && client.package.name && <p>{client.package.name}</p>}</div>
          {(!readOnly || !renewalReadOnly) && managesOperations(user) && client.status !== 'inactive' && <div className="package-actions">
            {!renewalReadOnly && <button type="button" className="secondary-button" onClick={() => setRenewOpen(true)}>Add Package</button>}
          </div>}
        </div>
        {!client.package || client.package.status === 'inactive' ? <p className="empty">No active current package.</p> : <>
        <div className="package-trainer-assignment"><p>Trainer: <strong>{trainerName(client.package)}</strong></p>{assignment(client.package)}</div>
        <div className="client-package-grid">
          <div><span>Total sessions</span><strong>{(client.package?.total ?? 0)}</strong></div>
          <div><span>Completed</span><strong>{(client.package?.used ?? 0)}</strong></div>
          <div><span>Remaining</span><strong>{remaining}</strong></div>
          <div><span>Frequency</span><strong>{weeklyFrequencyLabel(client.package.sessionsPerWeek, true)}</strong></div>
        </div>
        <div className="client-package-progress" aria-label={`${usage}% package used`}>
          <span style={{ width: `${usage}%` }} />
        </div>
        <p className="helper">Free gym package: <strong>{client.package.freeGym ? 'Included' : 'Not included'}</strong></p>
        <p className="helper">{formatDate(client.package?.startDate)} – {formatDate(client.package.endDate)} · {elapsedDays} / {client.package?.validityDays} days</p>
        <div className="package-footer-actions">
        {packageActionWorkflow && client.status !== 'inactive' && <ApiPackageActionButton recordId={client.package.id} operation="deactivate" disabled={Boolean(activeEdit)} workflow={packageActionWorkflow(client.package.id, 'deactivate')} />}
            {!readOnly && client.package && client.package.status !== 'inactive' && <button type="button" className="danger-button" onClick={() => { setDeleteUpcoming(false); setDeactivationError(''); setDeactivateOpen(client.package) }}>Deactivate Package</button>}
        </div>
        </>}
      </Panel>

      {additional.length > 0 && <Panel>
        <div className="section-head"><h2>Additional Packages</h2></div>
        <div className="client-record-list" aria-label="Additional packages">
          {additional.map(item => <article className="client-record-row" key={item.id}>
            <div><strong>{item.name ?? `${item.total} Sessions`}</strong><div className="package-trainer-assignment"><span>Trainer: {trainerName(item)}</span>{assignment(item)}</div>
              <span>{formatDate(item.startDate)} – {formatDate(item.endDate)}</span>
              <span>{weeklyFrequencyLabel(item.sessionsPerWeek, true)}</span>
              <span>{item.used} / {item.total} used</span>
            </div>
            {packageActionWorkflow && client.status !== 'inactive' && <ApiPackageActionButton recordId={item.id} operation="deactivate" disabled={Boolean(activeEdit)} workflow={packageActionWorkflow(item.id, 'deactivate')} />}
            {!readOnly && managesOperations(user) && client.status !== 'inactive' && <button type="button" className="secondary-button" onClick={() => {
              setDeleteUpcoming(false); setDeactivationError(''); setDeactivateOpen(item)
            }}>Deactivate Package</button>}
          </article>)}
        </div>
      </Panel>}
      <Panel>
        <div className="section-head"><h2>Past Packages</h2></div>
        <div className="client-record-list">
          {pagination.items.map(item => (
            <article className="client-record-row" key={item.id}>
              <div><strong>{item.name ?? `${item.total}-session package`}</strong><span>Trainer: {trainerName(item)}</span><span>{formatDate(item.startDate)} – {formatDate(item.endDate)}</span>
                {item.status === 'inactive' && <><StatusBadge tone="amber">Inactive</StatusBadge>
                  {item.deactivatedAt && <span>Deactivated <time dateTime={item.deactivatedAt}>{formatTimestamp(item.deactivatedAt, policy.timeZone)}</time> · {item.deactivatedBy?.name}</span>}
                  {(item.sessionDeletionHistory ?? []).map(entry => <span key={entry.at}>
                    {entry.sessionIds.length} upcoming sessions deleted · <time dateTime={entry.at}>{formatTimestamp(entry.at, policy.timeZone)}</time> · {entry.by.name}
                  </span>)}
                  {!readOnly && managesOperations(user) && <button type="button" className="text-action" disabled={!eligibleCount(item)} onClick={() => { setDeactivationError(''); setDeletePackage(item) }} aria-label={`Delete Upcoming Sessions (${eligibleCount(item)})`}>Delete Sessions ({eligibleCount(item)})</button>}
            {!readOnly && managesOperations(user) && client.status !== 'inactive' && <button type="button" className="secondary-button" onClick={() => setReactivateOpen(item.id)}>Reactivate Package</button>}
                  {packageActionWorkflow && <ApiPackageActionButton recordId={item.id} operation="delete_sessions" disabled={Boolean(activeEdit)} workflow={packageActionWorkflow(item.id, 'delete_sessions')} />}
                  {packageReactivationWorkflow && managesOperations(user) && client.status !== 'inactive' && <ApiClientReactivationButton recordId={item.id} key={item.id} packageName={item.name ?? `${item.total} Sessions`} disabled={Boolean(activeEdit)} workflow={packageReactivationWorkflow(item.id)} onEditing={editing => setActiveEdit(editing ? 'Package reactivation' : null)} />}
                </>}
              </div>
              <span>{item.used} / {item.total} used</span>
            </article>
          ))}
          {!history.length && <div className="empty">No past packages.</div>}
        </div>
        <PaginationControls {...pagination} onPage={pagination.setPage} />
      </Panel>
      <ConfirmDialog open={Boolean(deletePackage)} title="Delete Upcoming Package Sessions?" confirmLabel={deactivating ? 'Deleting…' : 'Delete Sessions'} danger
        confirmDisabled={deactivating} onCancel={() => { if (!deactivating) setDeletePackage(null) }} onConfirm={async () => {
          if (deactivating || !deletePackage) return
          setDeactivating(true)
          try { await onDeletePackageSessions({ packageId: deletePackage.id }); setDeletePackage(null) }
          catch (error) { setDeactivationError(error.message || 'Session deletion failed.') }
          finally { setDeactivating(false) }
        }}>
        {deletePackage && <p>Delete {eligibleCount(deletePackage)} unacknowledged upcoming sessions from {deletePackage.name ?? `${deletePackage.total} Sessions`}? Undo is available in Messages for 24 hours.</p>}
        {deactivationError && <p role="alert">{deactivationError}</p>}
      </ConfirmDialog>
      <ConfirmDialog open={Boolean(deactivateOpen)} title="Deactivate Package?" confirmLabel={deactivating ? 'Deactivating…' : 'Deactivate Package'} danger
        confirmDisabled={deactivating} onCancel={() => { if (!deactivating) setDeactivateOpen(null) }} onConfirm={async () => {
          if (deactivating || !deactivateOpen) return
          setDeactivating(true)
          try { await onDeactivatePackage({ packageId: deactivateOpen.id, deleteUpcomingSessions: deleteUpcoming }); setDeactivateOpen(null) }
          catch (error) { setDeactivationError(error.message || 'Package deactivation failed.') }
          finally { setDeactivating(false) }
        }}>
        <p>{deactivateOpen?.name ?? `${deactivateOpen?.total} Sessions`} · {formatDate(deactivateOpen?.startDate)} – {formatDate(deactivateOpen?.endDate)}</p>
        <label className="export-summary-option"><input autoComplete="off" type="checkbox" checked={deleteUpcoming} disabled={deactivating}
          onChange={event => setDeleteUpcoming(event.target.checked)} />Delete unacknowledged upcoming sessions</label>
        {deactivationError && <p role="alert">{deactivationError}</p>}
      </ConfirmDialog>
    </div>
  )
}

function SessionsTab({ title, history = false, client, sessions, trainers, emptyCopy, onOpenSession }) {
  const scope = `client.${client.id}.${title}`
  const [fromDate, setFromDate] = usePageState(`${scope}.from`, '')
  const [toDate, setToDate] = usePageState(`${scope}.to`, '')
  const filtered = sessions.filter(session => isOpenSession(session) || (!fromDate || session.date >= fromDate) && (!toDate || session.date <= toDate))
  const pagination = usePagination(filtered, `${client.id}|${title}|${fromDate}|${toDate}`, `${scope}.page`)
  const trainerName = id => trainers.find(item => item.id === id)?.name ?? 'Unknown trainer'

  return (
    <Panel>
      <div className="section-head"><h2>{title}</h2></div>
      <div className="session-date-filters" aria-label={`${title} date filters`}>
        <DateFilterField label="From" hint="Select start date" ariaLabel={`${title} from`} value={fromDate} max={toDate} onChange={setFromDate} />
        <DateFilterField label="To" hint="Select end date" ariaLabel={`${title} to`} value={toDate} min={fromDate} onChange={setToDate} />
      </div>
      <div className="client-record-list" aria-label={title}>
        {pagination.items.map(session => {
          const status = session.status === 'cancelled' ? { label: 'Cancelled', tone: 'red' }
            : history && session.status !== 'completed' ? { label: 'Not completed', tone: 'amber' } : sessionStatus(session.status)
          return <article className={`client-record-row ${isOpenSession(session) ? 'open-session-row' : ''}`} key={session.id}>
            <div>
              <strong>{isOpenSession(session) ? 'Date/time not set' : `${weekday(session.date)}, ${formatDate(session.date)} · ${session.from}–${session.to}`}</strong>
              <span>{trainerName(session.trainerId)} · {sessionSequence(session)} / {packageForRecord(client, session)?.total ?? '—'}</span>
              {session.acknowledgement?.method === 'late_no_show' && <span>Late/no-show</span>}
            </div>
            <div className="client-session-actions">
              <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
              <button type="button" className="secondary-button small action-icon" onClick={() => onOpenSession(session.id)} aria-label="View"><span aria-hidden="true">→</span></button>
            </div>
          </article>
        })}
        {!filtered.length && <div className="empty">{fromDate || toDate ? 'No sessions in this date range.' : emptyCopy}</div>}
      </div>
      <PaginationControls {...pagination} onPage={pagination.setPage} />
    </Panel>
  )
}

export default function ClientProfileTabs({ assignmentWorkflow, onReassignTrainer, readOnly = false, renewalReadOnly = readOnly, renewalWorkflow, packageActionWorkflow, packageReactivationWorkflow, progressData, progressState, progressReportsAvailable = true, progressPackageId, onOpenProgressPackage, tab, user, client, clients, sessions, trainers, today, onOpenSession, timeZone, onRecordProgressReport, onLoadProgressReportHistory, packages, policy, onRenewPackage, onDeactivatePackage, onReactivatePackage, onDeletePackageSessions, packageCreditTransactions = [] }) {
  const clientSessions = sessions.filter(session => session.clientId === client.id && (managesOperations(user) || session.trainerId === user.trainerId))
  const history = clientSessions
    .filter(session => isSessionHistory(session, today))
    .sort((a, b) => `${b.date}T${b.from}`.localeCompare(`${a.date}T${a.from}`))
  const upcoming = sortSessions(clientSessions.filter(session => !isSessionHistory(session, today)), today)

  if (tab === 'package') return <PackageTab assignmentWorkflow={assignmentWorkflow} onReassignTrainer={onReassignTrainer} clients={clients} readOnly={readOnly} renewalReadOnly={renewalReadOnly} renewalWorkflow={renewalWorkflow} packageActionWorkflow={packageActionWorkflow} packageReactivationWorkflow={packageReactivationWorkflow} client={client} today={today} user={user} trainers={trainers} sessions={sessions} packages={packages} policy={policy} onRenewPackage={onRenewPackage} onDeactivatePackage={onDeactivatePackage} onReactivatePackage={onReactivatePackage} onDeletePackageSessions={onDeletePackageSessions} packageCreditTransactions={packageCreditTransactions} />
  if (tab === 'history') return <SessionsTab title="Session History" history client={client} sessions={history} trainers={trainers} emptyCopy="No session history." onOpenSession={onOpenSession} />
  if (tab === 'upcoming') return <SessionsTab title="Upcoming Sessions" client={client} sessions={upcoming} trainers={trainers} emptyCopy="No upcoming sessions." onOpenSession={onOpenSession} />
  if (tab === 'progress' && progressState?.error) return <section role="alert"><p>{progressState.error.message}</p><button type="button" onClick={progressState.retry} aria-label="Retry client progress" className="secondary-button">Retry Progress</button></section>
  if (tab === 'progress' && progressState?.loading) return <LoadingIndicator label="Loading client progress…" />
  if (tab === 'progress') return <PackageProgress progressData={progressData} reportsAvailable={progressReportsAvailable} packageId={progressPackageId} onOpenPackage={onOpenProgressPackage} client={client} sessions={sessions} user={user} timeZone={timeZone} onRecordAction={onRecordProgressReport} onLoadHistory={onLoadProgressReportHistory} />
  return null
}
