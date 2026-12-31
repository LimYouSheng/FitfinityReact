import { countUnit } from '../../utils/count.js'
import SessionCoverHelp from '../../components/SessionCoverHelp.jsx'
import { renewalSource } from '../../app/packageRenewal.js'
import { isCoveredSession } from '../../app/sessionCover.js'
import { useAnnounceRow, useCreatedList } from '../../hooks/useCreationReturn.js'
import { adminAllows } from '../../app/permissions.js'
import RecordPanel from '../../components/RecordPanel.jsx'
import RecordLink from '../../components/RecordLink.jsx'
import LifecycleAction from '../../components/LifecycleAction.jsx'
import useClientProgress from './useClientProgress.js'
import usePendingResource from '../../hooks/usePendingResource.js'
import { PortalData } from '../../hooks/usePortalData.js'
import useResourcePage from '../../hooks/useResourcePage.js'
import { sessionPageKey, sessionPageQuery } from '../../services/apiPortalSessionPage.js'
import { portalResourcePolicy } from '../../services/portalResourcePolicy.js'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import ControlIcon from '../../components/ControlIcon.jsx'
import RecordRow, { useHighlightedRow } from '../../components/RecordRow.jsx'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import ApiClientAssignmentButton from './ApiClientAssignmentButton.jsx'
import ReassignTrainerDialog from './ReassignTrainerDialog.jsx'
import ApiPackageActionButton from './ApiPackageActionButton.jsx'
import { managesOperations, canManageClientPackage } from '../../app/permissions.js'
import { isOpenSession, needsScheduling, needsTrainer, isSessionHistory, sessionSequence, sortSessions, sessionStatus } from '../../app/sessionRules.js'
import { weeklyFrequencyLabel } from '../../app/packages.js'
import PaginationControls from '../../components/PaginationControls.jsx'
import usePagination from '../../hooks/usePagination.js'
import usePageState from '../../hooks/usePageState.js'
import { formatDate, formatTimestamp, weekday } from '../../utils/date.js'
import { packageDayProgress } from '../../utils/date.js'
import { useContext, useEffect, useState } from 'react'
import PackageProgress from './PackageProgress.jsx'
import RenewPackageDialog from './RenewPackageDialog.jsx'
import ClientReactivationDialog from './ClientReactivationDialog.jsx'
import ApiClientReactivationButton from './ApiClientReactivationButton.jsx'
import { useEditGuard } from '../../components/EditGuardProvider.jsx'
import ConfirmDialog from '../../components/ConfirmDialog.jsx'
import StatusBadge from '../../components/StatusBadge.jsx'
import DateFilterField from '../../components/DateFilterField.jsx'
import { businessClock } from '../../app/clock.js'
import { deletionReviewText, deletablePackageSessions, packageTrainerName, clientPackages, packageDisplayStatus, groupPurchases, packageForRecord } from '../../app/clientPackages.js'

function PurchaseRow({ item, children }) {
  const highlight = useHighlightedRow(item.id)
  return <article {...highlight} className="package-purchase" data-package-id={item.id}>{children}</article>
}

function PackageTab({ recordLoading = false, saveDisabled = false, assignmentWorkflow, onReassignTrainer, readOnly = false, renewalReadOnly = readOnly, renewalWorkflow, packageActionWorkflow, packageReactivationWorkflow, client, clients, user, trainers, sessions, packages, policy, today, onRenewPackage, onDeactivatePackage, onReactivatePackage, onDeletePackageSessions, packageCreditTransactions = [] }) {
  const { activeEdit, setActiveEdit } = useEditGuard()
  const [assignmentPackage, setAssignmentPackage] = useState(null)
  useEffect(() => {
    if (!assignmentPackage) return
    setActiveEdit('Package Trainer reassignment')
    return () => setActiveEdit(null)
  }, [assignmentPackage, setActiveEdit])
  const [deletePackage, setDeletePackage] = useState(null)
  const [renewal, setRenewal] = useState(null)
  const [deactivateOpen, setDeactivateOpen] = useState(null)
  const [reactivateOpen, setReactivateOpen] = useState(null)
  const [deleteUpcoming, setDeleteUpcoming] = useState(false)
  const [submittedCount, setSubmittedCount] = useState(null)
  const deactivating = submittedCount !== null
  const [deactivationError, setDeactivationError] = useState('')
  const clock = businessClock(new Date(), policy.timeZone)
  const eligibleCount = purchased => deletablePackageSessions(client, purchased.id, sessions, packageCreditTransactions, clock).length
  // Keep the submitted count still while the updated profile is loading.
  const reviewing = deletePackage ?? deactivateOpen
  const deletionCount = submittedCount ?? (reviewing ? eligibleCount(reviewing) : 0)
  if (deleteUpcoming && !deletionCount) setDeleteUpcoming(false)
  const purchases = clientPackages(client)
  const renewalAvailable = !renewalReadOnly && canManageClientPackage(user, client, trainers) && client.status !== 'inactive'
  const renewOpen = renewal === 'saving' || renewal === 'review'
  const savePurchase = async (...args) => {
    setRenewal('saving')
    try { return await onRenewPackage(...args) }
    catch (error) { setRenewal('review'); throw error }
  }
  const { current, past } = groupPurchases(purchases, today, packageCreditTransactions)
  const arrival = useCreatedList('purchase')
  useAnnounceRow(arrival, current.some(row => row.id === arrival?.id), recordLoading || renewOpen)
  const pagination = usePagination(past, client.id, 'client.packageHistoryPage')
  // The user can open this tab before its first purchase arrives. An explicit
  // collapse (null) stays collapsed on subsequent reads.
  const [selection, setExpandedPackage] = useState()
  const expandedPackage = selection === undefined ? client.package?.id : selection

  const assignment = purchased => client.status !== 'inactive' && managesOperations(user) && purchased?.status !== 'inactive' && (
    assignmentWorkflow ? <ApiClientAssignmentButton allowed={adminAllows(user, 'trainerAssignment')} saveDisabled={saveDisabled} key={purchased.id} client={client} workflow={assignmentWorkflow(purchased.id)} timeZone={policy.timeZone} disabled={recordLoading || Boolean(activeEdit)} onEditing={editing => setActiveEdit(editing ? 'Package Trainer reassignment' : null)} />
      : !readOnly && adminAllows(user, 'trainerAssignment') && <button type="button" className="pencil-button" aria-label="Reassign Trainer" disabled={saveDisabled || Boolean(activeEdit)} onClick={() => setAssignmentPackage(purchased.id)}><ControlIcon name="pencil" /></button>
  )
  const renderPurchase = (item, pending = false) => {
        const canManage = canManageClientPackage(user, client, trainers, item, sessions)
        const showDeactivate = packageActionWorkflow ? !pending || canManage : !readOnly && canManage
        const expanded = pending ? item.id === 'pending-current' : expandedPackage === item.id
        const status = pending ? null : packageDisplayStatus(item, today)
        const usage = item.total ? Math.min(100, Math.max(0, item.used / item.total * 100)) : 0
        return <PurchaseRow key={item.id} item={item}>
          <button type="button" className="package-purchase-toggle" disabled={recordLoading || Boolean(activeEdit)} aria-expanded={expanded} aria-controls={`purchase-${item.id}`} onClick={() => setExpandedPackage(expanded ? null : item.id)}>
            <span className="package-purchase-title"><strong>{pending ? <LoadingIndicator label="Loading package name…" /> : item.name ?? `${item.total} Sessions`}</strong><StatusBadge tone={status === 'Active' ? 'green' : status === 'Upcoming' ? 'blue' : 'neutral'}>{pending ? <LoadingIndicator label="Loading package status…" /> : status}</StatusBadge></span>
            <span className="package-purchase-dates">{pending ? <LoadingIndicator label="Loading package dates…" /> : <><time dateTime={item.startDate}>{formatDate(item.startDate)}</time> – <time dateTime={item.endDate}>{formatDate(item.endDate)}</time></>}</span>
            <span className="package-purchase-chevron" aria-hidden="true">{expanded ? '⌃' : '⌄'}</span>
          </button>
          {expanded && <div id={`purchase-${item.id}`} className="package-purchase-body">
            <div className="purchase-details">
            <dl className="package-facts">
              <div className="package-fact-trainer"><dt>Trainer</dt><dd><strong>{pending ? <LoadingIndicator label="Loading package trainer…" /> : packageTrainerName(item, trainers, client.trainerId)}</strong>{!pending && assignment(item)}</dd></div>
              <div><dt>Validity</dt><dd>{pending ? <LoadingIndicator label="Loading validity…" /> : <>{packageDayProgress(item.startDate, item.validityDays, today)} / {item.validityDays}{` ${countUnit(item.validityDays, 'day')}`}</>}</dd></div>
              <div><dt>Frequency</dt><dd>{pending ? <LoadingIndicator label="Loading frequency…" /> : <>{weeklyFrequencyLabel(item.sessionsPerWeek, true)}</>}</dd></div>
              <div><dt>Start Date</dt><dd>{pending ? <LoadingIndicator label="Loading start date…" /> : <><time dateTime={item.startDate}>{formatDate(item.startDate)}</time></>}</dd></div>
              <div><dt>End Date</dt><dd>{pending ? <LoadingIndicator label="Loading end date…" /> : <><time dateTime={item.endDate}>{formatDate(item.endDate)}</time></>}</dd></div>
            </dl>
            {client.status !== 'inactive' && item.status !== 'inactive' && showDeactivate && (
              pending ? <LifecycleAction label="Deactivate Package" disabled />
                : packageActionWorkflow ? <ApiPackageActionButton allowed={canManage} purchase={item} saveDisabled={saveDisabled} recordId={item.id} operation="deactivate" disabled={recordLoading || Boolean(activeEdit)} workflow={packageActionWorkflow(item.id, 'deactivate')} />
                  : <LifecycleAction label="Deactivate Package" disabled={saveDisabled || Boolean(activeEdit)} onClick={() => { setDeleteUpcoming(false); setDeactivationError(''); setDeactivateOpen(item) }} />
            )}
            </div>
            <div className="client-package-progress" role="progressbar" aria-label="Sessions completed" aria-valuemin={0} aria-valuemax={item.total} aria-valuenow={pending ? undefined : item.used}>
              <span style={{ width: `${usage}%` }} /><strong>{pending ? <LoadingIndicator label="Loading sessions completed…" /> : <>{item.used} / {item.total}{` ${countUnit(item.total, 'session')} completed`}</>}</strong>
            </div>
            {item.status === 'inactive' && <div className="package-purchase-history">
              {item.deactivatedAt && <p>Deactivated <time dateTime={item.deactivatedAt}>{formatTimestamp(item.deactivatedAt, policy.timeZone)}</time> · {item.deactivatedBy?.name}</p>}
              {(item.sessionDeletionHistory ?? []).map(entry => <p key={entry.at}>{entry.sessionIds.length} upcoming session{entry.sessionIds.length === 1 ? '' : 's'} deleted · <time dateTime={entry.at}>{formatTimestamp(entry.at, policy.timeZone)}</time> · {entry.by.name}</p>)}
            </div>}
            {!pending && item.status === 'inactive' && <div className="package-footer-actions">
                {!readOnly && canManage && <button data-action-size="package" type="button" className="text-action" disabled={!eligibleCount(item)} onClick={() => { setDeactivationError(''); setDeletePackage(item) }} aria-label={`Delete Upcoming Sessions (${eligibleCount(item)})`}>Delete Sessions ({eligibleCount(item)})</button>}
                {!readOnly && canManage && client.status !== 'inactive' && <button data-action-size="package" type="button" className="secondary-button" onClick={() => setReactivateOpen(item.id)}>Reactivate Package</button>}
                {packageActionWorkflow && <ApiPackageActionButton allowed={canManage} purchase={item} saveDisabled={saveDisabled} recordId={item.id} operation="delete_sessions" disabled={recordLoading || Boolean(activeEdit)} workflow={packageActionWorkflow(item.id, 'delete_sessions')} />}
                {packageReactivationWorkflow && client.status !== 'inactive' && <ApiClientReactivationButton allowed={canManage} saveDisabled={saveDisabled} recordId={item.id} packageName={item.name ?? `${item.total} Sessions`} disabled={recordLoading || Boolean(activeEdit)} workflow={packageReactivationWorkflow(item.id)} onEditing={editing => setActiveEdit(editing ? 'Package reactivation' : null)} />}
            </div>}
          </div>}
        </PurchaseRow>
  }
  return (
    <div className="stack-gap">
      {assignmentPackage && <ReassignTrainerDialog client={client} purchaseId={assignmentPackage} trainers={trainers} sessions={sessions} packageCreditTransactions={packageCreditTransactions} timeZone={policy.timeZone} onSave={onReassignTrainer} onClose={() => setAssignmentPackage(null)} />}
      {renewOpen && <RenewPackageDialog editable={renewalAvailable || renewal === 'saving'} saveDisabled={saveDisabled} client={renewalWorkflow ? client : renewalSource(client, user)} clients={clients} trainers={managesOperations(user) ? trainers : trainers.filter(row => row.id === user.trainerId)} sessions={sessions} packages={packages} policy={policy} today={today} onSave={savePurchase} renewalWorkflow={renewalWorkflow} onClose={() => setRenewal(null)} />}
      {reactivateOpen && !readOnly && purchases.some(item => item.id === reactivateOpen && canManageClientPackage(user, client, trainers, item, sessions)) && client.status !== 'inactive' && <ClientReactivationDialog
        key={reactivateOpen} packageId={reactivateOpen} client={client} clients={clients} trainers={trainers} sessions={sessions}
        packageCreditTransactions={packageCreditTransactions} onSave={onReactivatePackage} onClose={() => setReactivateOpen(null)} />}
      {/* Adding a package and saving a row have independent permissions.
          A change to the Add button must never remount a submitted row. */}
      <RecordPanel keepDirectory as="h2" icon="packages" title="Packages" count={current.length} unit="package" pending={recordLoading}
        action={renewalAvailable && <LifecycleAction add label="Add Package" disabled={recordLoading || Boolean(activeEdit)} onClick={() => setRenewal('review')} />}>
        {current.map(item => renderPurchase(item))}
        {recordLoading && !purchases.length && renderPurchase({ id: 'pending-current' }, true)}
        {!recordLoading && !current.length && <p className="empty">No current packages.</p>}
      </RecordPanel>
      <RecordPanel as="h2" icon="packages" title="Past Packages" count={pagination.total} unit="package" pending={recordLoading}>
        {pagination.items.map(item => renderPurchase(item))}
        {recordLoading && !purchases.length && renderPurchase({ id: 'pending-past' }, true)}
        {!recordLoading && !past.length && <p className="empty">No past packages.</p>}
        <PaginationControls {...pagination} onPage={pagination.setPage} />
      </RecordPanel>
      <ConfirmDialog open={Boolean(deletePackage)} title="Delete Upcoming Package Sessions?" busyLabel={deactivating && 'Deleting'} confirmLabel={'Delete Sessions'} danger
        confirmDisabled={deactivating || !deletionCount} onCancel={() => { if (!deactivating) setDeletePackage(null) }} onConfirm={async () => {
          if (deactivating || !deletePackage || !deletionCount) return
          setSubmittedCount(deletionCount)
          try { await onDeletePackageSessions({ packageId: deletePackage.id }); setDeletePackage(null) }
          catch (error) { setDeactivationError(error.message || 'Session deletion failed.') }
          finally { setSubmittedCount(null) }
        }}>
        {deletePackage && <p>{deletionReviewText(deletionCount, deletePackage.name ?? `${deletePackage.total} Session${deletePackage.total === 1 ? '' : 's'}`)}</p>}
        {deactivationError && <FailureFeedback error={deactivationError} />}
      </ConfirmDialog>
      <ConfirmDialog open={Boolean(deactivateOpen)} title="Deactivate Package?" busyLabel={deactivating && 'Deactivating'} confirmLabel="Deactivate Package" deactivation
        confirmDisabled={deactivating} onCancel={() => { if (!deactivating) setDeactivateOpen(null) }} onConfirm={async () => {
          if (deactivating || !deactivateOpen) return
          setSubmittedCount(deletionCount)
          try { await onDeactivatePackage({ packageId: deactivateOpen.id, deleteUpcomingSessions: deleteUpcoming }); setDeactivateOpen(null) }
          catch (error) { setDeactivationError(error.message || 'Package deactivation failed.') }
          finally { setSubmittedCount(null) }
        }}>
        <p>{deactivateOpen?.name ?? `${deactivateOpen?.total} Sessions`} · {formatDate(deactivateOpen?.startDate)} – {formatDate(deactivateOpen?.endDate)}</p>
        {deletionCount > 0 && <label className="export-summary-option"><input autoComplete="off" type="checkbox" checked={deleteUpcoming} disabled={deactivating}
          onChange={event => setDeleteUpcoming(event.target.checked)} />Delete upcoming sessions too ({deletionCount} {deletionCount === 1 ? 'session' : 'sessions'}). Undo restores both within 24 hours.</label>}
        {deactivationError && <FailureFeedback error={deactivationError} />}
      </ConfirmDialog>
    </div>
  )
}

function SessionsTab({ title, history = false, client, sessions, trainers, emptyCopy, onOpenSession }) {
  const calendarPending = usePendingResource('calendar')
  const portal = useContext(PortalData)
  const scope = `client.${client.id}.${title}`
  const [fromDate, setFromDate] = usePageState(`${scope}.from`, '')
  const [toDate, setToDate] = usePageState(`${scope}.to`, '')
  const query = { client: client.id, period: history ? 'history' : 'upcoming', start: fromDate, end: toDate }
  const pageKey = `${scope}.page`
  const resetKey = JSON.stringify(query)
  const remote = useResourcePage(query, resetKey, portal?.snapshot.capabilities?.readCaching ? portal.services.readSessionPage : undefined,
    portal?.snapshot.serverAt, sessionPageQuery, sessionPageKey, portalResourcePolicy.sessions.freshFor, false, null, pageKey)
  const loading = remote ? remote.pending || Boolean(remote.error && !remote.items.length) : calendarPending
  const filtered = sessions.filter(session => isOpenSession(session) || (!fromDate || session.date >= fromDate) && (!toDate || session.date <= toDate))
  const pagination = usePagination(filtered, resetKey, pageKey, remote, null, loading)
  const trainerName = id => (remote?.sessionTrainers ?? remote?.trainers ?? trainers).find(item => item.id === id)?.name ?? 'Unknown trainer'

  return (
    <RecordPanel filters={[fromDate && 'From', toDate && 'To'].filter(Boolean)} as="h2" icon="calendar" title={title} count={pagination.total} unit="session" pending={loading}>
      {remote?.error && <FailureFeedback error={remote.error} onRecover={remote.retry} reading retained />}
      <div className="session-date-filters" aria-label={`${title} date filters`}>
        <DateFilterField label="From" hint="Start date" ariaLabel={`${title} from`} value={fromDate} max={toDate} onChange={setFromDate} />
        <DateFilterField label="To" hint="End date" ariaLabel={`${title} to`} value={toDate} min={fromDate} onChange={setToDate} />
      </div>
      <div className="client-record-list client-session-list" aria-label={title}>
        {pagination.items.map(session => {
          const status = history && !['completed', 'cancelled'].includes(session.status) ? { label: 'Not completed', tone: 'amber' } : sessionStatus(session.status)
          return <RecordRow as="article" className={`client-record-row ${needsScheduling(session) ? 'open-session-row' : ''}`} key={session.id} onOpen={() => onOpenSession(session.id)}>
            <div>
              <strong>{isOpenSession(session) ? 'Date/time not set' : <>{weekday(session.date)}, {formatDate(session.date)}<span className="session-time">{session.from}–{session.to}</span></>}</strong>
              <span>{needsTrainer(session) ? <strong className="amber-word">Needs trainer</strong> : trainerName(session.trainerId)}{isCoveredSession(client, session) && <SessionCoverHelp />} · <span className="session-number">{isOpenSession(session) ? <strong className="amber-word">Open session</strong> : sessionSequence(session)} / {packageForRecord(client, session)?.total ?? '—'}</span></span>
              {(session.lateNoShow || session.acknowledgement?.method === 'late_no_show') && <span className="session-attendance">Late/no-show</span>}
            </div>
            <div className="client-session-actions">
              <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
              <RecordLink onClick={() => onOpenSession(session.id)} aria-label="View" />
            </div>
          </RecordRow>
        })}
        {loading && !pagination.items.length && <article className="client-record-row"><div><strong><LoadingIndicator label="Loading session date and time…" /></strong><span><LoadingIndicator label="Loading trainer and session number…" /></span></div><div className="client-session-actions"><StatusBadge><LoadingIndicator label="Loading session status…" /></StatusBadge><RecordLink disabled aria-label="View session" /></div></article>}
        {!loading && !pagination.items.length && <div className="empty">{fromDate || toDate ? 'No sessions in this date range.' : emptyCopy}</div>}
      </div>
      <PaginationControls {...pagination} onPage={pagination.setPage} />
    </RecordPanel>
  )
}

export default function ClientProfileTabs({ recordLoading = false, authorityPending = false, assignmentWorkflow, onReassignTrainer, readOnly = false, renewalReadOnly = readOnly, renewalWorkflow, packageActionWorkflow, packageReactivationWorkflow, progressData, progressState, progressReportsAvailable = true, progressPackageId, onOpenProgressPackage, tab, user, client, clients, sessions, trainers, today, onOpenSession, timeZone, onRecordProgressReport, packages, policy, onRenewPackage, onDeactivatePackage, onReactivatePackage, onDeletePackageSessions, packageCreditTransactions = [] }) {
  const portal = useContext(PortalData)
  const cachedProgress = useClientProgress(client.id, Boolean(tab === 'progress' && !recordLoading && portal?.snapshot?.capabilities?.apiBackedWorkflows && portal.snapshot.capabilities.sessionOutcomeWrites), portal?.services, portal?.snapshot?.sessionGeneration, portal?.snapshot?.serverAt)
  const progress = progressState ?? cachedProgress
  const clientSessions = sessions.filter(session => session.clientId === client.id && (managesOperations(user) || session.trainerId === user.trainerId || packageForRecord(client, session)?.trainerId === user.trainerId))
  const history = sortSessions(clientSessions.filter(session => isSessionHistory(session, today)), today, 'history')
  const upcoming = sortSessions(clientSessions.filter(session => !isSessionHistory(session, today)), today)

  if (tab === 'package') return <PackageTab recordLoading={recordLoading} saveDisabled={recordLoading || authorityPending} assignmentWorkflow={assignmentWorkflow} onReassignTrainer={onReassignTrainer} clients={clients} readOnly={readOnly} renewalReadOnly={renewalReadOnly} renewalWorkflow={renewalWorkflow} packageActionWorkflow={packageActionWorkflow} packageReactivationWorkflow={packageReactivationWorkflow} client={client} today={today} user={user} trainers={trainers} sessions={sessions} packages={packages} policy={policy} onRenewPackage={onRenewPackage} onDeactivatePackage={onDeactivatePackage} onReactivatePackage={onReactivatePackage} onDeletePackageSessions={onDeletePackageSessions} packageCreditTransactions={packageCreditTransactions} />
  if (tab === 'history') return <SessionsTab title="Session History" history client={client} sessions={history} trainers={trainers} emptyCopy="No session history." onOpenSession={onOpenSession} />
  if (tab === 'upcoming') return <SessionsTab title="Upcoming Sessions" client={client} sessions={upcoming} trainers={trainers} emptyCopy="No upcoming sessions." onOpenSession={onOpenSession} />
  if (tab === 'progress') return <>{progress?.error && <FailureFeedback error={progress.error} onRecover={() => progress.retry()} reading retained />}<PackageProgress today={today} authorityPending={authorityPending} packageCreditTransactions={packageCreditTransactions} loading={recordLoading || Boolean(progress?.loading || progress?.error)} progressPending={Boolean(progress?.loading && !recordLoading && !progress.error)} progressData={progressData ?? progress.exercises} completedByPackage={progress.completedByPackage} reportsAvailable={progressReportsAvailable} packageId={progressPackageId} onOpenPackage={onOpenProgressPackage} client={client} sessions={sessions} user={user} timeZone={timeZone} onRecordAction={onRecordProgressReport} /></>
  return null
}
