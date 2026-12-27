import useSubmissionAccess from '../../hooks/useSubmissionAccess.js'
import SessionCoverHelp from '../../components/SessionCoverHelp.jsx'
import { ClientPendingGuidance } from '../../components/PendingGuidance.jsx'
import { clientActivity, lastAttendance, pendingIntake } from '../../app/clientActivity.js'
import { DeactivateMenuItem } from '../../components/LifecycleAction.jsx'
import ApiFixedWeeklySchedule from './ApiFixedWeeklySchedule.jsx'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import ApiClientReactivationButton from './ApiClientReactivationButton.jsx'
import ClientDeactivationButton from './ClientDeactivationButton.jsx'
import ClientAssessmentWorkspace from './ClientAssessmentWorkspace.jsx'
import ClientGeneralInformation from './ClientGeneralInformation.jsx'
import ClientEditableText from './ClientEditableText.jsx'
import ClientReactivationDialog from './ClientReactivationDialog.jsx'
import usePageState from '../../hooks/usePageState.js'
import { useCallback, useEffect, useLayoutEffect, useState } from 'react'
import Panel from '../../components/Panel.jsx'
import StatusBadge from '../../components/StatusBadge.jsx'
import ConfirmDialog from '../../components/ConfirmDialog.jsx'
import ProfileAvatar from '../../components/ProfileAvatar.jsx'
import ProfileNavigation from '../../components/ProfileNavigation.jsx'
import { useSectionEditGuard } from '../../components/EditGuardProvider.jsx'
import FixedWeeklySchedule from './FixedWeeklySchedule.jsx'
import ClientProfileTabs from './ClientProfileTabs.jsx'
import { adminAllows, canSchedule, canReadForms, coverOnly, managesOperations, canManageClientPackage, canEditClientCoachingNotes, canEditClientGeneral, ownsCurrentSchedule } from '../../app/permissions.js'

export default function ClientProfilePage({
  user,
  loading = false,
  authorityPending = false,
  readOnly = false,
  renewalReadOnly = readOnly,
  renewalWorkflow,
  packageReactivationWorkflow,
  packageActionWorkflow,
  onReviewDeactivation,
  reactivationWorkflow,
  personalReadOnly = readOnly,
  notesReadOnly = readOnly,
  notesPending = false,
  conflict,
  onNotesSaved,
  onUpdateGeneral,
  onGeneralSaved,
  assessmentsAvailable = true,
  assessmentApi,
  sessionViewsAvailable = true,
  progressViewsAvailable = sessionViewsAvailable,
  progressData,
  progressState,
  progressReportsAvailable = true,
  client,
  noteRecord = client,
  clients,
  trainer,
  trainers,
  sessions,
  today,
  onOpenSession,
  progressRoute = false,
  progressPackageId,
  onOpenProgressPackage,
  onSelectProfileTab,
  onUpdate,
  timeZone,
  onRecordProgressReport,
  pendingClientSave,
  onSaveFixedWeeklySchedule,
  onReassignTrainer,
  assignmentWorkflow,
  weeklyScheduleWorkflow,
  onDeactivate,
  onReactivate,
  packages,
  policy,
  onRenewPackage,
  onDeactivatePackage,
  onReactivatePackage,
  onDeletePackageSessions,
  packageCreditTransactions,
}) {
  const [savedTab, setTab] = usePageState(`client.${client.id}.tab`, 'overview')
  const requestedTab = progressRoute ? 'progress' : savedTab
  const canAccessAssessments = assessmentsAvailable && canReadForms(user, client, trainers)
  const tabs = [
    ['overview', 'Overview'],
    ...(canAccessAssessments ? [['assessments', 'Health & Assessments']] : []),
    ['package', 'Package'],
    ...(sessionViewsAvailable ? [['history', 'Session History'], ['upcoming', 'Upcoming Sessions']] : []),
    ...(progressViewsAvailable ? [['progress', 'Progress']] : []),
  ]
  const tab = tabs.some(([key]) => key === requestedTab) ? requestedTab : 'overview'
  const [activeEditor, setActiveEditor] = useState(null)
  const inline = ['general', 'schedule', 'health', 'remarks'].includes(activeEditor)
  const { guardNavigation, setActiveEdit } = useSectionEditGuard(inline)
  const [inlineDirty, setInlineDirty] = useState(false)
  const onAssessmentEditChange = useCallback(editing => setActiveEditor(current => editing ? 'assessment' : current === 'assessment' ? null : current), [])
  const [deactivating, setDeactivating] = useState(false)
  const [deactivateOpen, setDeactivateOpen] = useState(false)

  useEffect(() => { setActiveEditor(null) }, [client.id, client.status])

  useEffect(() => {
    const label = ({ reactivation: 'Client reactivation', general: 'Client information', schedule: 'Fixed weekly schedule', health: 'Health notes', remarks: 'Client remarks', assessment: 'Client assessment' })[activeEditor] ?? null
    setActiveEdit(!inline || inlineDirty ? label : null)
    return () => setActiveEdit(null)
  }, [activeEditor, inline, inlineDirty, setActiveEdit])

  const [activePerson, setActivePerson] = useState(0)
  const selectTab = (key, person = activePerson) => guardNavigation(() => {
    if (key === 'assessments') setActivePerson(person)
    setActiveEditor(null)
    setTab(key)
    onSelectProfileTab?.(key)
  })
  const activity = clientActivity(client, today)
  const ownerEditable = adminAllows(user, 'clientDetails') && !readOnly && managesOperations(user) && client.status !== 'inactive'
  const general = useSubmissionAccess(!personalReadOnly && canEditClientGeneral(user, client, trainers), [client.id, 'general'])
  const personalEditable = general.available
  const notes = useSubmissionAccess(adminAllows(user, 'clientDetails') && !notesReadOnly && canEditClientCoachingNotes(user, client), [client.id, activeEditor])
  const notesEditable = notes.available

  const pendingNote = field => {
    const pending = pendingClientSave?.('clientNotes', field)
    if (pending && Object.hasOwn(pending.patch, field)) return { draft: pending.patch[field], expectedVersion: pending.expectedVersion }
    return null
  }
  const schedule = useSubmissionAccess(Boolean(weeklyScheduleWorkflow || !readOnly) && canSchedule(user) &&
    client.status !== 'inactive' && (managesOperations(user) || ownsCurrentSchedule(user, client)), [client.id, client.package?.id])
  const scheduleEditable = schedule.available
  const lifecycleEditable = managesOperations(user) && adminAllows(user, 'clientLifecycle')
  // The API review owns its guard until the original request settles.
  const releaseReactivation = !reactivationWorkflow && !lifecycleEditable
  useLayoutEffect(() => {
    if ((['health', 'remarks'].includes(activeEditor) && notesReadOnly) ||
        (activeEditor === 'schedule' && !client.package) ||
        (activeEditor === 'assessment' && !canAccessAssessments) ||
        (activeEditor === 'reactivation' && releaseReactivation)) setActiveEditor(null)
  }, [activeEditor, notesReadOnly, client.package, canAccessAssessments, releaseReactivation])

  return (
    <>
      <div className="page-head profile-identity-card client-identity">
        <div className="profile-identity-main">
          <ProfileAvatar name={client.name} />

          <div>
            <span className="eyebrow">Client</span>
            <h1>{loading ? <LoadingIndicator label="Loading client name…" /> : client.name}{!loading && client.temporaryCover && <SessionCoverHelp profile />}</h1>
          </div>
        </div>

        <div className="profile-card-statuses" aria-label="Client status">
          <StatusBadge tone={loading ? 'neutral' : activity.pending ? 'amber' : activity.active ? 'green' : 'neutral'}>
            {loading ? <LoadingIndicator label="Loading client status…" /> : activity.pending ? 'Pending' : activity.active ? 'Active' : 'Inactive'}
          </StatusBadge>
          {!loading && activity.reason && <span className="client-status-reason">{activity.reason}</span>}
        </div>
        <div className="client-last-session">
          <span>Last session</span>
          <strong>{loading ? <LoadingIndicator label="Loading last session…" /> : lastAttendance(client, sessions)}</strong>
        </div>
        {!loading && activity.pending && <ClientPendingGuidance intake={pendingIntake(client)} couple={client.people?.length > 1}
          activePerson={activePerson} canReadForms={canAccessAssessments}
          canCompleteForms={!coverOnly(user, client) && canAccessAssessments && (user.role === 'owner' || user.healthFormExchange === true)} canAddPackage={!renewalReadOnly && canManageClientPackage(user, client, trainers)}
          tab={tab} onSelect={selectTab} />}
      </div>

      <ProfileNavigation
        loading={loading}
        items={tabs}
        activeKey={tab}
        onSelect={selectTab}
      >

          {reactivationWorkflow && client.status === 'inactive' && <ApiClientReactivationButton allowed={lifecycleEditable} clientName={client.name} saveDisabled={loading || authorityPending} recordId={client.id} disabled={loading || Boolean(activeEditor)} workflow={reactivationWorkflow} onEditing={editing => { setActiveEditor(editing ? 'reactivation' : null); setActiveEdit(editing ? 'Client reactivation' : null) }} />}
          {onReviewDeactivation && client.status !== 'inactive' && <ClientDeactivationButton allowed={lifecycleEditable} recordId={client.id} clientName={client.name} disabled={loading || Boolean(activeEditor)} saveDisabled={authorityPending} onReview={onReviewDeactivation} onDeactivate={onDeactivate} />}
          {!onReviewDeactivation && !readOnly && lifecycleEditable && client.status !== 'inactive' && (
            <DeactivateMenuItem label="Deactivate Client" disabled={loading || authorityPending || Boolean(activeEditor)} onClick={() => setDeactivateOpen(true)} />
          )}

          {!readOnly && lifecycleEditable && client.status === 'inactive' && (
            <button
              type="button"
              className="profile-menu-reactivate"
              disabled={Boolean(activeEditor)}
              onClick={() => setActiveEditor('reactivation')}
            >
              Reactivate Client
            </button>
          )}
      </ProfileNavigation>

      {activeEditor === 'reactivation' && !readOnly && lifecycleEditable && client.status === 'inactive' &&
        <ClientReactivationDialog client={client} clients={clients} trainers={trainers} sessions={sessions}
          packageCreditTransactions={packageCreditTransactions} onSave={onReactivate} onClose={() => setActiveEditor(null)} />}

      {tab === 'overview' && <>
      <div className="profile-overview-stack">
        <ClientGeneralInformation onDirtyChange={setInlineDirty} conflict={conflict} activePerson={activePerson} setActivePerson={setActivePerson} membership={activity.membership} client={client} trainer={trainer} trainers={trainers} policy={policy}
          loading={loading} saveDisabled={authorityPending}
          pendingDetails={() => pendingClientSave?.('clientDetails')} ownerEditable={ownerEditable} personalEditable={personalEditable} contactOnly={user.role === 'trainer'} activeEditor={activeEditor} setActiveEditor={setActiveEditor} onUpdate={(patch, review) => general.submit(() => (onUpdateGeneral ?? onUpdate)(patch, review))} onSaved={onGeneralSaved} />

        {(client.package || loading) && (weeklyScheduleWorkflow ? <ApiFixedWeeklySchedule onDirtyChange={setInlineDirty} client={client} workflow={{ ...weeklyScheduleWorkflow, save: input => schedule.submit(() => weeklyScheduleWorkflow.save(input)) }} loading={loading} saveDisabled={authorityPending}
          editable={scheduleEditable}
          editing={activeEditor === 'schedule'} disabled={loading || Boolean(activeEditor)}
          onEditing={editing => setActiveEditor(editing ? 'schedule' : null)} /> : <FixedWeeklySchedule onDirtyChange={setInlineDirty}
          slots={client.fixedWeeklySchedule}
          recordLoading={loading} saveDisabled={authorityPending}
          editable={scheduleEditable}
          editing={activeEditor === 'schedule'}
          editDisabled={Boolean(activeEditor)}
          onBeginEdit={() => setActiveEditor('schedule')}
          onEndEdit={() => setActiveEditor(null)}
          onSave={onSaveFixedWeeklySchedule}
        />)}
      </div>

      <div className="stack-gap">
        {(noteRecord.healthNotes || noteRecord.notesAvailable || notesPending) && <ClientEditableText
          title="Health / Limitation Notes" conflict={conflict} field="healthNotes"
          loading={notesPending}
          saveDisabled={loading || authorityPending}
          pendingNote={() => pendingNote('healthNotes')} recoveryKey={`client/${client.id}/health`}
          value={noteRecord.healthNotes}
          editable={notesEditable} onDirtyChange={setInlineDirty}
          version={noteRecord.version}
          onSaved={onNotesSaved}
          multiline
          editing={activeEditor === 'health'}
          editDisabled={Boolean(activeEditor)}
          onBeginEdit={() => setActiveEditor('health')}
          onEndEdit={() => setActiveEditor(null)}
          onSave={(healthNotes, reviewed) => notes.submit(() => onUpdate({ healthNotes }, reviewed))}
        />}

        <ClientEditableText
          title="Remarks" conflict={conflict} field="remarks"
          loading={notesPending}
          saveDisabled={loading || authorityPending}
          pendingNote={() => pendingNote('remarks')} recoveryKey={`client/${client.id}/remarks`}
          value={noteRecord.remarks}
          editable={notesEditable} onDirtyChange={setInlineDirty}
          version={noteRecord.version}
          onSaved={onNotesSaved}
          multiline
          editing={activeEditor === 'remarks'}
          editDisabled={Boolean(activeEditor)}
          onBeginEdit={() => setActiveEditor('remarks')}
          onEndEdit={() => setActiveEditor(null)}
          onSave={(remarks, reviewed) => notes.submit(() => onUpdate({ remarks }, reviewed))}
        />
      </div>
      </>}

      {tab === 'assessments' && <>
        {canAccessAssessments && <Panel className="detail-surface health-assessments">
          <div className="section-head"><h2>Health & Assessments</h2></div>
          <ClientAssessmentWorkspace activePerson={activePerson} setActivePerson={setActivePerson} client={client} viewer={user} services={assessmentApi.services}
            loading={loading}
            generation={assessmentApi.generation} revalidate={assessmentApi.revalidate} timeZone={timeZone} today={today} onEditChange={onAssessmentEditChange}
            saveDisabled={authorityPending} disabled={Boolean(activeEditor) && activeEditor !== 'assessment'} />
        </Panel>}
      </>}
      {tab !== 'overview' && tab !== 'assessments' && (
        <ClientProfileTabs
          recordLoading={loading}
          authorityPending={authorityPending}
          assignmentWorkflow={assignmentWorkflow}
          onReassignTrainer={onReassignTrainer}
          clients={clients}
          readOnly={readOnly}
          renewalReadOnly={renewalReadOnly}
          renewalWorkflow={renewalWorkflow}
          packageActionWorkflow={packageActionWorkflow}
          packageReactivationWorkflow={packageReactivationWorkflow}
          progressData={progressData}
          progressState={progressState}
          progressReportsAvailable={progressReportsAvailable && adminAllows(user, 'progressReportSharing')}
          progressPackageId={progressPackageId}
          onOpenProgressPackage={onOpenProgressPackage}
          packages={packages}
          policy={policy}
          onRenewPackage={onRenewPackage}
          onDeactivatePackage={onDeactivatePackage}
          onReactivatePackage={onReactivatePackage}
          onDeletePackageSessions={onDeletePackageSessions}
          packageCreditTransactions={packageCreditTransactions}
          tab={tab}
          user={user}
          timeZone={timeZone}
          onRecordProgressReport={onRecordProgressReport}
          client={client}
          sessions={sessions}
          today={today}
          trainers={trainers}
          onOpenSession={onOpenSession}
        />
      )}

      <ConfirmDialog
        open={deactivateOpen}
        title={`Deactivate ${client.name}?`}
        confirmLabel="Deactivate Client"
        cancelDisabled={deactivating}
        busyLabel={deactivating && 'Deactivating'}
        deactivation
        onCancel={() => setDeactivateOpen(false)}
        onConfirm={async () => {
          try {
            setDeactivating(true)
            await onDeactivate()
            setDeactivateOpen(false)
          } catch { /* Failure is shown in the action banner; keep the dialog open. */ }
          finally { setDeactivating(false) }
        }}
      >
        <p>
          The client will become inactive, move to the bottom of Clients,
          and remain visible to the assigned trainer. All packages are deactivated. Client information and sessions become read-only.
        </p>
      </ConfirmDialog>
    </>
  )
}
