import { ClientPendingGuidance } from '../../components/PendingGuidance.jsx'
import { clientActivity, lastAttendance, pendingIntake } from '../../app/clientActivity.js'
import { DeactivateMenuItem } from '../../components/LifecycleAction.jsx'
import ApiFixedWeeklySchedule from './ApiFixedWeeklySchedule.jsx'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import ApiClientReactivationButton from './ApiClientReactivationButton.jsx'
import ClientDeactivationButton from './ClientDeactivationButton.jsx'
import ClientAssessmentWorkspace from './ClientAssessmentWorkspace.jsx'
import ClientAssessments from './ClientAssessments.jsx'
import ClientGeneralInformation from './ClientGeneralInformation.jsx'
import ClientEditableText from './ClientEditableText.jsx'
import { clientProfileDraft } from '../../app/clientOnboarding.js'
import ClientReactivationDialog from './ClientReactivationDialog.jsx'
import usePageState from '../../hooks/usePageState.js'
import { useCallback, useEffect, useState } from 'react'
import Panel from '../../components/Panel.jsx'
import StatusBadge from '../../components/StatusBadge.jsx'
import ConfirmDialog from '../../components/ConfirmDialog.jsx'
import ProfileAvatar from '../../components/ProfileAvatar.jsx'
import ProfileNavigation from '../../components/ProfileNavigation.jsx'
import { useEditGuard } from '../../components/EditGuardProvider.jsx'
import FixedWeeklySchedule from './FixedWeeklySchedule.jsx'
import ClientProfileTabs from './ClientProfileTabs.jsx'
import { managesOperations, canManageClientPackage, canEditClientCoachingNotes, canEditClientGeneral } from '../../app/permissions.js'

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
  onSaveAssessment,
  timeZone,
  onRecordProgressReport,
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
  const { guardNavigation, setActiveEdit } = useEditGuard()
  const [savedTab, setTab] = usePageState(`client.${client.id}.tab`, 'overview')
  const requestedTab = progressRoute ? 'progress' : savedTab
  const tab = (!sessionViewsAvailable && !['overview', 'package','assessments'].includes(requestedTab) && !(requestedTab === 'progress' && progressViewsAvailable)) || (!progressViewsAvailable && requestedTab === 'progress') ? 'overview' : requestedTab
  const [activeEditor, setActiveEditor] = useState(null)
  const onAssessmentEditChange = useCallback(editing => setActiveEditor(current => editing ? 'assessment' : current === 'assessment' ? null : current), [])
  const [assessmentPerson, setAssessmentPerson] = useState(0)
  const [deactivating, setDeactivating] = useState(false)
  const [deactivateOpen, setDeactivateOpen] = useState(false)

  useEffect(() => { setActiveEditor(null) }, [client.id, client.status])

  useEffect(() => {
    const label = ({ reactivation: 'Client reactivation', general: 'Client information', schedule: 'Fixed weekly schedule', health: 'Health notes', remarks: 'Client remarks', assessment: 'Client assessment' })[activeEditor] ?? null
    setActiveEdit(label)
    return () => setActiveEdit(null)
  }, [activeEditor, setActiveEdit])

  const selectTab = key => guardNavigation(() => {
    setActiveEditor(null)
    setTab(key)
    onSelectProfileTab?.(key)
  })
  const canAccessAssessments = assessmentsAvailable && (managesOperations(user) || canEditClientGeneral(user, client, trainers))
  const activity = clientActivity(client, today)
  const ownerEditable = !readOnly && managesOperations(user) && client.status !== 'inactive'
  const personalEditable = !personalReadOnly && canEditClientGeneral(user, client, trainers)
  useEffect(() => {
    if (!personalEditable && activeEditor === 'general') setActiveEditor(null)
  }, [personalEditable, activeEditor])
  const notesEditable = !notesReadOnly && canEditClientCoachingNotes(user, client)

  const assignedTrainerEditable =
    user.role === 'trainer' &&
    user.trainerId === client.trainerId &&
    client.status !== 'inactive'

  const scheduleEditable =
    !readOnly && client.status !== 'inactive' && (managesOperations(user) || assignedTrainerEditable)


  return (
    <>
      <div className="page-head profile-identity-card client-identity">
        <div className="profile-identity-main">
          <ProfileAvatar name={client.name} />

          <div>
            <span className="eyebrow">Client</span>
            <h1>{loading ? <LoadingIndicator label="Loading client name…" /> : client.name}</h1>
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
          canCompleteForms={canAccessAssessments} canAddPackage={!renewalReadOnly && canManageClientPackage(user, client, trainers)}
          tab={tab} onSelect={selectTab} />}
      </div>

      <ProfileNavigation
        items={[
            ['overview', 'Overview'],
            ...(canAccessAssessments ? [['assessments','Health & Assessments']] : []),
            ['package', 'Package'],
            ...(sessionViewsAvailable ? [['history', 'Session History'], ['upcoming', 'Upcoming Sessions']] : []),
            ...(progressViewsAvailable ? [['progress', 'Progress']] : []),
        ]}
        activeKey={tab}
        onSelect={selectTab}
      >

          {reactivationWorkflow && managesOperations(user) && client.status === 'inactive' && <ApiClientReactivationButton clientName={client.name} saveDisabled={loading || authorityPending} recordId={client.id} disabled={loading || Boolean(activeEditor)} workflow={reactivationWorkflow} onEditing={editing => { setActiveEditor(editing ? 'reactivation' : null); setActiveEdit(editing ? 'Client reactivation' : null) }} />}
          {onReviewDeactivation && managesOperations(user) && client.status !== 'inactive' && <ClientDeactivationButton recordId={client.id} clientName={client.name} disabled={loading || Boolean(activeEditor)} saveDisabled={authorityPending} onReview={onReviewDeactivation} onDeactivate={onDeactivate} />}
          {!onReviewDeactivation && !readOnly && managesOperations(user) && client.status !== 'inactive' && (
            <DeactivateMenuItem label="Deactivate Client" disabled={loading || authorityPending || Boolean(activeEditor)} onClick={() => setDeactivateOpen(true)} />
          )}

          {!readOnly && managesOperations(user) && client.status === 'inactive' && (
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

      {activeEditor === 'reactivation' && !readOnly && managesOperations(user) && client.status === 'inactive' &&
        <ClientReactivationDialog client={client} clients={clients} trainers={trainers} sessions={sessions}
          packageCreditTransactions={packageCreditTransactions} onSave={onReactivate} onClose={() => setActiveEditor(null)} />}

      {tab === 'overview' && <>
      <div className="profile-overview-stack">
        <ClientGeneralInformation membership={activity.membership} client={client} trainer={trainer} trainers={trainers} policy={policy}
          loading={loading} saveDisabled={authorityPending}
          ownerEditable={ownerEditable} personalEditable={personalEditable} contactOnly={user.role === 'trainer'} activeEditor={activeEditor} setActiveEditor={setActiveEditor} onUpdate={onUpdateGeneral ?? onUpdate} onSaved={onGeneralSaved} />

        {(client.package || loading) && (weeklyScheduleWorkflow ? <ApiFixedWeeklySchedule client={client} workflow={weeklyScheduleWorkflow} loading={loading} saveDisabled={authorityPending}
          editable={client.status !== 'inactive' && (managesOperations(user) || assignedTrainerEditable)}
          editing={activeEditor === 'schedule'} disabled={loading || Boolean(activeEditor)}
          onEditing={editing => setActiveEditor(editing ? 'schedule' : null)} /> : <FixedWeeklySchedule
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
        {(client.healthNotes || client.notesAvailable || notesPending) && <ClientEditableText
          title="Health / Limitation Notes"
          loading={notesPending}
          saveDisabled={loading || authorityPending}
          recoveryKey={`client/${client.id}/health`}
          value={client.healthNotes}
          editable={notesEditable}
          version={client.version}
          onSaved={onNotesSaved}
          multiline
          editing={activeEditor === 'health'}
          editDisabled={Boolean(activeEditor)}
          onBeginEdit={() => setActiveEditor('health')}
          onEndEdit={() => setActiveEditor(null)}
          onSave={(healthNotes, reviewed) => onUpdate({ healthNotes }, reviewed)}
        />}

        <ClientEditableText
          title="Remarks"
          loading={notesPending}
          saveDisabled={loading || authorityPending}
          recoveryKey={`client/${client.id}/remarks`}
          value={client.remarks}
          editable={notesEditable}
          version={client.version}
          onSaved={onNotesSaved}
          multiline
          editing={activeEditor === 'remarks'}
          editDisabled={Boolean(activeEditor)}
          onBeginEdit={() => setActiveEditor('remarks')}
          onEndEdit={() => setActiveEditor(null)}
          onSave={(remarks, reviewed) => onUpdate({ remarks }, reviewed)}
        />
      </div>
      </>}

      {tab === 'assessments' && <>
        {canAccessAssessments && <Panel className="detail-surface health-assessments">
          <div className="section-head"><h2>Health & Assessments</h2></div>
          {assessmentApi ? <ClientAssessmentWorkspace client={client} viewer={user} services={assessmentApi.services}
            loading={loading}
            generation={assessmentApi.generation} timeZone={timeZone} onEditChange={onAssessmentEditChange}
            saveDisabled={authorityPending} disabled={Boolean(activeEditor) && activeEditor !== 'assessment'} /> : <ClientAssessments loading={loading} people={clientProfileDraft(client, policy).people} activePerson={assessmentPerson}
            setActivePerson={setAssessmentPerson} readOnly fillUnfilled={(ownerEditable || personalEditable) && Boolean(onSaveAssessment)}
            disabled={Boolean(activeEditor) && activeEditor !== 'assessment'} assessor={user.name} timeZone={timeZone}
            onEditChange={onAssessmentEditChange}
            onSaveForm={(personIndex, formId, record) => {
              const person = clientProfileDraft(client, policy).people[personIndex]
              return onSaveAssessment({ personIndex, formId, record, expectedPerson: { name: person.name, birthday: person.birthday } })
            }} />}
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
          progressReportsAvailable={progressReportsAvailable}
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
        danger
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
