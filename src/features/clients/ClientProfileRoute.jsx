import FailureFeedback from '../../components/FailureFeedback.jsx'
import { canReadClientCoachingNotes } from '../../app/permissions.js'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import useClientProgress from './useClientProgress.js'
import useClientNotes from './useClientNotes.js'
import usePortalData from '../../hooks/usePortalData.js'
import usePortalActions from '../../hooks/usePortalActions.js'
import { useCallback } from 'react'
import { useEditGuard } from '../../components/EditGuardProvider.jsx'
import ClientProfilePage from './ClientProfilePage.jsx'
import { activePackages } from '../../app/packages.js'
import { visibleSessionsForUser } from '../../app/sessionRules.js'
import { scheduleNotification } from '../../app/actionNotifications.js'

export default function ClientProfileRoute({ selectedClient, parts, navigate, openSession }) {
  const { snapshot, services, today } = usePortalData()
  const { runAction, reload } = usePortalActions()
  const { user, data: db, policy } = snapshot
  const { trainers } = db
  const sessions = db.sessions ?? []
  const apiMode = snapshot.capabilities?.apiBackedWorkflows === true
  const { clientService } = services
  const { activeEdit } = useEditGuard()
  const notes = useClientNotes(selectedClient, Boolean(snapshot.capabilities?.clientNoteWrites && canReadClientCoachingNotes(user, selectedClient)), clientService, snapshot.sessionGeneration, services.readClientNotes, Boolean(activeEdit))
  const progress = useClientProgress(selectedClient.id, Boolean(apiMode && snapshot.capabilities?.sessionOutcomeWrites), services, snapshot.sessionGeneration, snapshot.serverAt)
  const progressClientId = selectedClient.id
  const previewRenewal = useCallback(draft => services.previewClientRenewalMatches({ id: selectedClient.id, draft }), [services, selectedClient.id])
  const reviewRenewal = useCallback(() => runAction(() => services.reviewClientRenewal({ id: selectedClient.id, expectedVersion: selectedClient.version })), [services, selectedClient.id, selectedClient.version, runAction])
  const loadProgressReportHistory = useCallback(packageId =>
    clientService.progressReportHistory({ id: progressClientId, packageId }), [clientService, progressClientId])
  if (!notes.client) return <>
    {notes.error && <FailureFeedback error={notes.error} onRecover={notes.retry} reading retained />}
    <LoadingIndicator label="Loading client notes…" sections={[
      { title: 'General Information', fields: ['Client name', 'Mobile number', 'Email', 'Birthday', 'Gender'] },
      { title: 'General Notes', fields: ['Notes'] },
      { title: 'Health Assessments', fields: ['Assessments'] },
    ]} />
  </>
  return (<>
    {notes.error && <FailureFeedback error={notes.error} onRecover={notes.retry} reading retained />}
    <ClientProfilePage
      key={selectedClient.id}
      readOnly={apiMode}
      weeklyScheduleWorkflow={apiMode && snapshot.capabilities?.clientWeeklyScheduleWrites ? {
        review: () => runAction(() => services.reviewClientWeeklySchedule({ id: selectedClient.id, expectedVersion: selectedClient.version })),
        preview: input => runAction(() => services.previewClientWeeklySchedule({ id: selectedClient.id, ...input })),
        save: input => runAction(() => clientService.saveFixedWeeklySchedule({ id: selectedClient.id, ...input }), result => scheduleNotification('Fixed weekly schedule', result)),
        saved: reload,
      } : undefined}
      assignmentWorkflow={apiMode && snapshot.capabilities?.clientAssignmentWrites ? packageId => ({
        review: () => runAction(() => services.previewClientAssignment({ id: selectedClient.id, expectedVersion: selectedClient.version, packageId })),
        save: draft => runAction(() => clientService.reassignTrainer({ id: selectedClient.id, draft }), { message: 'Package Trainer permanently reassigned.' }),
        saved: reload,
      }) : undefined}
      packageActionWorkflow={apiMode && snapshot.capabilities?.packageActionWrites ? (packageId, operation) => ({
        review: () => services.reviewPackageAction({ id: selectedClient.id, packageId, operation }),
        save: input => clientService[operation === 'deactivate' ? 'deactivatePackage' : 'deletePackageSessions']({ id: selectedClient.id, options: { packageId, ...input } }),
        reconcile: () => services.reconcilePackageAction({}),
        saved: reload,
      }) : undefined}
      packageReactivationWorkflow={apiMode && snapshot.capabilities?.packageReactivationWrites ? packageId => ({
        review: () => runAction(() => services.previewPackageReactivation({ id: selectedClient.id, packageId, expectedVersion: selectedClient.version })),
        preview: input => runAction(() => services.previewPackageReactivationDates({ ...input, packageId })),
        save: input => runAction(() => clientService.reactivatePackage({ id: selectedClient.id, options: { packageId, reviewed: input.reviewed, dates: input.dates } }), { message: 'Package reactivated.' }),
        saved: reload,
      }) : undefined}
      renewalReadOnly={apiMode && !snapshot.capabilities?.clientRenewalWrites}
      renewalWorkflow={apiMode && snapshot.capabilities?.clientRenewalWrites ? { review: reviewRenewal, preview: previewRenewal, saved: reload } : undefined}
      reactivationWorkflow={apiMode && snapshot.capabilities?.clientReactivationWrites ? {
        review: () => runAction(() => services.previewClientReactivation({ id: selectedClient.id, expectedVersion: selectedClient.version })),
        preview: input => runAction(() => services.previewClientReactivationDates(input)),
        save: input => runAction(() => clientService.reactivate(input), { message: 'Client reactivated.' }),
        saved: async () => { navigate('clients', { replace: true }); await reload() },
      } : undefined}
      onReviewDeactivation={apiMode && snapshot.capabilities?.clientDeactivationWrites && services.previewClientDeactivation ? () => runAction(() => services.previewClientDeactivation({ id: selectedClient.id, expectedVersion: selectedClient.version })) : undefined}
      notesReadOnly={apiMode && !snapshot.capabilities?.clientNoteWrites}
      onNotesSaved={reload}
      personalReadOnly={apiMode && !snapshot.capabilities?.clientPersonalWrites}
      onGeneralSaved={reload}
      onUpdateGeneral={async (patch, reviewed) => runAction(() => clientService.update({
        id: selectedClient.id, patch, ...(apiMode ? { reviewed } : {}),
      }), { message: 'Client details saved.' })}
      assessmentsAvailable={!apiMode || Boolean(snapshot.capabilities?.clientAssessmentWorkflows)}
      assessmentApi={apiMode && snapshot.capabilities?.clientAssessmentWorkflows ? { services, generation: snapshot.sessionGeneration } : undefined}
      progressViewsAvailable={!apiMode || Boolean(snapshot.capabilities?.sessionOutcomeWrites)}
      progressData={progress.exercises}
      progressState={progress}
      progressReportsAvailable={!apiMode || Boolean(snapshot.capabilities?.progressReportWrites)}
      sessionViewsAvailable={!apiMode || Boolean(snapshot.capabilities?.sessionReads)}
      progressRoute={parts[2] === 'progress'}
      progressPackageId={parts[2] === 'progress' ? parts[3] : undefined}
      onOpenProgressPackage={id => navigate(`clients/${selectedClient.id}/progress/${id}`, { preserveView: true })}
      onSelectProfileTab={tab => {
        if (parts[2] === 'progress') navigate(`clients/${selectedClient.id}${tab === 'progress' ? '/progress' : ''}`, { replace: true, preserveView: true })
      }}
      packages={activePackages(db)}
      policy={policy}
      packageCreditTransactions={db.packageCreditTransactions}
      onDeletePackageSessions={async options => {
        const updated = await runAction(() => clientService.deletePackageSessions({ id: selectedClient.id, options }), { tone: 'warning', message: 'Upcoming package sessions deleted.' })
        await reload()
        return updated
      }}
      onDeactivatePackage={async options => {
        const updated = await runAction(() => clientService.deactivatePackage({ id: selectedClient.id, options }), { tone: 'warning', message: 'Package deactivated.' })
        await reload()
        return updated
      }}
      onReactivatePackage={async options => {
        const updated = await runAction(() => clientService.reactivatePackage({ id: selectedClient.id, options }), { message: 'Package reactivated.' })
        await reload()
        return updated
      }}
      onRenewPackage={async draft => {
        try {
          const renewed = await runAction(() => clientService.renewPackage({ id: selectedClient.id, draft }), { message: 'Package added.' })
          if (!apiMode) await reload()
          return renewed
        } catch (error) {
          if (apiMode) {
            const refreshed = await reload()
            const recovered = refreshed?.clientRenewalRecovered
            if (error.code !== 'SAVE_UNCERTAIN' && recovered?.input.id === selectedClient.id && recovered.input.draft.requestId === draft.requestId) return runAction(async () => recovered.result, { message: 'Package added.' })
          }
          throw error
        }
      }}
      user={user}
      client={notes.client}
      clients={db.clients}
      trainer={trainers.find(item => item.id === selectedClient.trainerId)}
      trainers={trainers}
      sessions={visibleSessionsForUser(user, sessions)}
      today={today}
      onOpenSession={openSession}
      onUpdate={async (patch, reviewed) => {
        await runAction(() => clientService.update({ id: selectedClient.id, patch, ...(apiMode ? { reviewed } : {}) }), { message: 'Client details saved.' })
      }}
      onSaveAssessment={async options => {
        const saved = await runAction(() => clientService.saveAssessment({ id: selectedClient.id, assessment: options }), { message: 'Assessment saved.' })
        await reload()
        return saved
      }}
      timeZone={policy.timeZone}
      onRecordProgressReport={async action => {
        const saved = await clientService.recordProgressReportAction({ id: selectedClient.id, action })
        await reload()
        return saved
      }}
      onLoadProgressReportHistory={loadProgressReportHistory}
      onReassignTrainer={async draft => {
        const result = await runAction(() => clientService.reassignTrainer({ id: selectedClient.id, draft }), { message: 'Package Trainer permanently reassigned.' })
        await reload()
        return result
      }}
      onSaveFixedWeeklySchedule={async slots => {
        const result = await runAction(() => clientService.saveFixedWeeklySchedule({ id: selectedClient.id, slots }), result => scheduleNotification('Fixed weekly schedule', result))
        await reload()
        return result
      }}
      onDeactivate={async reviewed => {
        await runAction(() => clientService.deactivate({ id: selectedClient.id, ...(apiMode ? { reviewed } : {}) }), { tone: 'warning', message: 'Client deactivated.' })
        navigate('clients', { replace: true })
        await reload()
      }}
      onReactivate={async ({ dates, expected }) => {
        try {
          await runAction(() => clientService.reactivate({ id: selectedClient.id, dates, expected }), { message: 'Client reactivated.' })
        } finally { await reload() }
      }}
    />
  </>)
}
