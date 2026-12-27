import { ClientFileActivity, ClientReview } from './useClientDecision.js'
import { profileCommand, refreshedScope, refusedEdit, rejectedReview, submitReviewed, unsavedEdits } from '../../app/rejectedReview.js'
import { clientPackages } from '../../app/purchaseLookup.js'
import { useCreationReturn } from '../../hooks/useCreationReturn.js'
import useReviewLifetime from '../../hooks/useReviewLifetime.js'
import { readAfterSave } from '../../services/readAfterSave.js'
import useConflictReview from '../../hooks/useConflictReview.js'
import useProfileReview from '../../hooks/useProfileReview.js'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import { canReadClientCoachingNotes, coverOnly } from '../../app/permissions.js'
import useClientNotes from './useClientNotes.js'
import usePortalData from '../../hooks/usePortalData.js'
import usePortalActions from '../../hooks/usePortalActions.js'
import { useCallback, useState } from 'react'
import { useEditGuard } from '../../components/EditGuardProvider.jsx'
import ClientProfilePage from './ClientProfilePage.jsx'
import { activePackages } from '../../app/packages.js'
import { visibleSessionsForUser } from '../../app/sessionRules.js'
import { scheduleNotification } from '../../app/actionNotifications.js'

// A second purchase can change the directory’s authority hash without
// replacing the people or the fields visible to this editor. Only use that
// read for a new comparison after the original save has been refused.
function sameClientView(previous, next) {
  const visible = page => {
    const client = page?.items?.[0]
    return JSON.stringify([client?.id, client?.status, client?.people?.map(person => person.id),
      page?.scope?.temporaryCover, page?.scope?.coachingNotes, page?.scope?.personalWrite])
  }
  return Boolean(previous?.items?.[0] && next?.items?.[0] && visible(previous) === visible(next))
}

export default function ClientProfileRoute({ revalidate, selectedClient, parts, navigate, openSession, loading = false, authorityPending = false, progressAuthorized = true }) {
  const { snapshot, services, today } = usePortalData()
  const { runAction, reload, refreshConfirmed } = usePortalActions()
  const { user, data: db, policy } = snapshot
  const { trainers } = db
  const sessions = db.sessions ?? []
  const reviewProfile = useProfileReview('clients', selectedClient, revalidate)
  const apiMode = snapshot.capabilities?.apiBackedWorkflows === true
  const { clientService } = services
  const creationReturn = useCreationReturn()
  const beginPurchase = useReviewLifetime(false, selectedClient.id)
  const submitClient = (save, describe) => submitReviewed(() => profileCommand(save, reload), revalidate ? () => revalidate({ afterRejection: true }) : reload, 'client', describe)
  const saveDetails = (patch, reviewed) => runAction(() => profileCommand(() => clientService.update({
    id: selectedClient.id, patch, ...(apiMode ? { reviewed } : {}),
  }), reload), { message: 'Client details saved.' }, { inlineReview: true })
  const covering = selectedClient.temporaryCover === true
  const onlyCover = coverOnly(user, selectedClient)
  const purchaseWrites = apiMode && !onlyCover
  // A future package does not grant coaching or reporting rights yet.
  const apiWrites = apiMode && !covering
  const { activeEdit } = useEditGuard()
  const [fileTasks, setFileTasks] = useState(0)
  const notes = useClientNotes(selectedClient, Boolean(!loading && snapshot.capabilities?.clientNoteWrites && canReadClientCoachingNotes(user, selectedClient)), clientService, snapshot.sessionGeneration, services.readClientNotes, Boolean(activeEdit || fileTasks), revalidate)
  const conflict = useConflictReview('client', selectedClient.id, async () => {
    const fresh = revalidate ? await revalidate({ afterRejection: true, sameView: sameClientView }) : (await reload())?.data.clients.find(row => row.id === selectedClient.id)
    if (fresh === refreshedScope) return refreshedScope
    if (!fresh || fresh.id !== selectedClient.id || fresh.status !== selectedClient.status ||
      fresh.people?.length !== selectedClient.people?.length ||
      fresh.people?.some((person, index) => person.id !== selectedClient.people[index].id)) return null
    // An active editor deliberately holds its original coaching notes. Read
    // the matching revision separately for the next confirmation.
    return notes.client?.notesAvailable && services.readClientNotes ? services.readClientNotes(fresh) : fresh
  })
  const previewRenewal = useCallback(draft => services.previewClientRenewalMatches({ id: selectedClient.id, draft }), [services, selectedClient.id])
  const reviewRenewal = useCallback(() => runAction(() => reviewProfile(expectedVersion => services.reviewClientRenewal({ id: selectedClient.id, expectedVersion }))), [services, selectedClient.id, reviewProfile, runAction])
  return (<ClientReview value={apiMode ? selectedClient : null}><ClientFileActivity value={setFileTasks}>
    {notes.error && <FailureFeedback error={notes.error} onRecover={notes.retry} reading retained />}
    <ClientProfilePage
      key={revalidate ? selectedClient.id : JSON.stringify([selectedClient.id, covering])}
      loading={loading}
      authorityPending={authorityPending}
      readOnly={apiMode || onlyCover}
      weeklyScheduleWorkflow={purchaseWrites && snapshot.capabilities?.clientWeeklyScheduleWrites ? {
        pending: () => services.peekRecovery?.({ resource: 'weeklySchedule', id: selectedClient.id }),
        review: () => runAction(() => reviewProfile(expectedVersion => services.reviewClientWeeklySchedule({ id: selectedClient.id, expectedVersion }))),
        preview: input => runAction(() => submitClient(() => services.previewClientWeeklySchedule({ id: selectedClient.id, ...input }))),
        save: input => runAction(() => submitClient(() => clientService.saveFixedWeeklySchedule({ id: selectedClient.id, ...input })), result => scheduleNotification('Fixed weekly schedule', result)),
        saved: refreshConfirmed,
      } : undefined}
      assignmentWorkflow={apiWrites && snapshot.capabilities?.clientAssignmentWrites ? packageId => ({
        review: () => runAction(() => reviewProfile(expectedVersion => services.previewClientAssignment({ id: selectedClient.id, expectedVersion, packageId }))),
        save: draft => runAction(() => submitClient(() => clientService.reassignTrainer({ id: selectedClient.id, draft }), latest => {
          if (latest.id !== selectedClient.id) return
          const previous = draft.reviewed?.current
          const purchase = clientPackages(latest).find(item => item.id === packageId)
          if (previous?.name && purchase?.trainerName && purchase.trainerId && purchase.trainerId !== previous.id) {
            return unsavedEdits(`The package trainer changed from ${previous.name} to ${purchase.trainerName}`)
          }
        }), { message: 'Package trainer reassigned.' }),
        saved: refreshConfirmed,
      }) : undefined}
      packageActionWorkflow={purchaseWrites && snapshot.capabilities?.packageActionWrites ? (packageId, operation) => ({
        review: () => services.reviewPackageAction({ id: selectedClient.id, packageId, operation }),
        save: input => submitClient(() => clientService[operation === 'deactivate' ? 'deactivatePackage' : 'deletePackageSessions']({ id: selectedClient.id, options: { packageId, ...input } })),
        saved: () => runAction(refreshConfirmed, {
          tone: 'warning', message: operation === 'deactivate' ? 'Package deactivated.' : 'Upcoming sessions deleted.',
        }),
      }) : undefined}
      packageReactivationWorkflow={purchaseWrites && snapshot.capabilities?.packageReactivationWrites ? packageId => ({
        review: () => runAction(() => reviewProfile(expectedVersion => services.previewPackageReactivation({ id: selectedClient.id, packageId, expectedVersion }))),
        preview: input => runAction(() => services.previewPackageReactivationDates({ ...input, packageId })),
        save: input => runAction(() => submitClient(() => clientService.reactivatePackage({ id: selectedClient.id, options: { packageId, reviewed: input.reviewed, dates: input.dates, ...(input.retryOnly && { retryOnly: true }) } })), { message: 'Package reactivated.' }),
        saved: reload,
      }) : undefined}
      renewalReadOnly={onlyCover || (apiMode && !snapshot.capabilities?.clientRenewalWrites)}
      renewalWorkflow={purchaseWrites && snapshot.capabilities?.clientRenewalWrites ? { review: reviewRenewal, preview: previewRenewal } : undefined}
      reactivationWorkflow={apiWrites && snapshot.capabilities?.clientReactivationWrites ? {
        review: () => runAction(() => reviewProfile(expectedVersion => services.previewClientReactivation({ id: selectedClient.id, expectedVersion }))),
        preview: input => runAction(() => services.previewClientReactivationDates(input)),
        save: input => runAction(() => submitClient(() => clientService.reactivate(input)), { message: 'Client reactivated.' }),
        saved: async () => { navigate('clients', { replace: true, preserveNotification: true }); await reload() },
      } : undefined}
      onReviewDeactivation={apiWrites && snapshot.capabilities?.clientDeactivationWrites && services.previewClientDeactivation ? () => runAction(() => reviewProfile(expectedVersion => services.previewClientDeactivation({ id: selectedClient.id, expectedVersion }))) : undefined}
      pendingClientSave={(resource, field) => services.peekRecovery?.({ resource, id: selectedClient.id, ...(field && { field }) })}
      conflict={conflict}
      notesReadOnly={covering || (apiMode && !snapshot.capabilities?.clientNoteWrites)}
      onNotesSaved={reload}
      personalReadOnly={onlyCover || (apiMode && !snapshot.capabilities?.clientPersonalWrites)}
      onGeneralSaved={reload}
      onUpdateGeneral={saveDetails}
      assessmentsAvailable={Boolean(snapshot.capabilities?.clientAssessmentWorkflows)}
      assessmentApi={{ services, generation: snapshot.sessionGeneration, revalidate }}
      progressViewsAvailable={!apiMode || Boolean(snapshot.capabilities?.sessionOutcomeWrites && progressAuthorized)}
      progressReportsAvailable={!covering && (!apiMode || Boolean(snapshot.capabilities?.progressReportWrites))}
      sessionViewsAvailable={!apiMode || Boolean(snapshot.capabilities?.sessionReads)}
      progressRoute={parts[2] === 'progress'}
      progressPackageId={parts[2] === 'progress' ? parts[3] : undefined}
      onOpenProgressPackage={id => {
        const path = `clients/${selectedClient.id}/progress`
        navigate(id ? `${path}/${id}` : path, { preserveView: true })
      }}
      onSelectProfileTab={tab => {
        if (parts[2] === 'progress') navigate(`clients/${selectedClient.id}${tab === 'progress' ? '/progress' : ''}`, { replace: true, preserveView: true })
      }}
      packages={activePackages(db)}
      policy={policy}
      packageCreditTransactions={db.packageCreditTransactions}
      onDeletePackageSessions={async options => {
        const updated = await runAction(() => clientService.deletePackageSessions({ id: selectedClient.id, options }), { tone: 'warning', message: 'Upcoming sessions deleted.' })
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
      onRenewPackage={async (draft, retryOnly) => {
        const current = beginPurchase()
        let renewed
        try {
          renewed = await runAction(() => submitClient(() => clientService.renewPackage({ id: selectedClient.id, draft, ...(retryOnly && { retryOnly: true }) })), null)
        } catch (error) {
          // A receipt endpoint failure can retain its own status code. The
          // original command has already checked it within its time budget.
          if (!apiMode || refusedEdit(error) || rejectedReview(error) || error.commandPending !== undefined || error.code === 'SAVE_UNCERTAIN') throw error
          const recovered = (await reload())?.clientRenewalRecovered
          if (recovered?.input.id !== selectedClient.id || recovered.input.draft.requestId !== draft.requestId) throw error
          renewed = recovered.result
        }
        if (!revalidate) {
          await refreshConfirmed()
          return renewed
        }
        // The portal snapshot does not contain the mounted profile. Adding a
        // purchase changes its authority key and can retire the dialog itself.
        // Publish the destination with that profile, before the dialog unmounts.
        await readAfterSave(() => revalidate(), current).catch(() => null)
        if (current()) creationReturn?.reveal('purchase', { id: renewed.purchaseId })
        return { ...renewed, presented: true }
      }}
      user={user}
      // Retained coaching notes can belong to an earlier profile revision.
      // Only the notes panels should wait for that separate read.
      client={notes.directory}
      noteRecord={notes.client ?? notes.directory}
      notesPending={loading || !notes.client}
      clients={db.clients}
      trainer={trainers.find(item => item.id === selectedClient.trainerId)}
      trainers={trainers}
      sessions={visibleSessionsForUser(user, sessions, db.clients)}
      today={today}
      onOpenSession={openSession}
      onUpdate={saveDetails}
      timeZone={policy.timeZone}
      onRecordProgressReport={async (action, { retryOnly } = {}) => {
        const saved = await clientService.recordProgressReportAction({ id: selectedClient.id, action, ...(apiMode && retryOnly && { retryOnly }) })
        await reload()
        return saved
      }}
      onReassignTrainer={async draft => {
        const result = await runAction(() => clientService.reassignTrainer({ id: selectedClient.id, draft }), { message: 'Package trainer reassigned.' })
        await reload()
        return result
      }}
      onSaveFixedWeeklySchedule={async slots => {
        const result = await runAction(() => clientService.saveFixedWeeklySchedule({ id: selectedClient.id, slots }), result => scheduleNotification('Fixed weekly schedule', result))
        await reload()
        return result
      }}
      onDeactivate={async (reviewed, retryOnly) => {
        await runAction(() => submitClient(() => clientService.deactivate({ id: selectedClient.id, ...(apiMode ? { reviewed } : {}), ...(retryOnly && { retryOnly: true }) })), { tone: 'warning', message: 'Client deactivated.' })
        navigate('clients', { replace: true, preserveNotification: true })
        await reload()
      }}
      onReactivate={async ({ dates, expected }) => {
        try {
          await runAction(() => clientService.reactivate({ id: selectedClient.id, dates, expected }), { message: 'Client reactivated.' })
        } finally { await reload() }
      }}
    />
  </ClientFileActivity></ClientReview>)
}
