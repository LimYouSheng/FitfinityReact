import { profileCommand, submitReviewed } from '../../app/rejectedReview.js'
import useProfileReview from '../../hooks/useProfileReview.js'
import usePortalData from '../../hooks/usePortalData.js'
import usePortalActions from '../../hooks/usePortalActions.js'
import TrainerProfilePage from './TrainerProfilePage.jsx'
import { scheduleNotification } from '../../app/actionNotifications.js'

export default function TrainerProfileRoute({ revalidate, trainer, onPermissionsSaved, ownerMode, navigate, openClient, loading = false, authorityPending = false }) {
  const { snapshot, services } = usePortalData()
  const { runAction, reload } = usePortalActions()
  const { user, data: db, policy } = snapshot
  const { trainers, clients } = db
  const sessions = db.sessions ?? []
  const reviewProfile = useProfileReview('trainers', trainer, revalidate)
  const submitTrainer = save => submitReviewed(() => profileCommand(save, reload), revalidate ? () => revalidate({ afterRejection: true }) : reload, 'trainer')
  const apiMode = snapshot.capabilities?.apiBackedWorkflows === true
  const emailEnabled = snapshot.capabilities?.trainerEmailWrites === true
  const { trainerService } = services
  return (
    <TrainerProfilePage
      key={trainer.id}
      demo={snapshot.capabilities?.demoControls}
      readAuthenticatorStatus={services.authenticatorStatus}
      onResetAuthenticator={services.resetAuthenticator} onStaleProfile={revalidate ?? (async () => (await reload())?.data?.trainers?.find(value => value.id === trainer.id))}
      loading={loading}
      authorityPending={authorityPending}
      readOnly={apiMode}
      deactivationWorkflow={apiMode && snapshot.capabilities?.trainerDeactivationWrites ? {
        review: () => runAction(() => reviewProfile(expectedVersion => services.reviewTrainerDeactivation({ id: trainer.id, expectedVersion }))),
        preview: input => runAction(() => services.previewTrainerDeactivation({ id: trainer.id, ...input })),
        save: input => runAction(() => submitTrainer(() => trainerService.deactivate({ id: trainer.id, ...input })), { tone: 'warning', message: 'Trainer deactivated.' }),
        saved: async () => { const result = await reload(); if (result) navigate('trainers', { replace: true, preserveNotification: true }); return result },
      } : undefined}
      availabilityReadOnly={apiMode && !snapshot.capabilities?.trainerAvailabilityWrites}
      onAvailabilitySaved={reload}
      reactivationReadOnly={apiMode && !(snapshot.capabilities?.trainerReactivationWrites && services.previewTrainerReactivation)}
      onReviewReactivation={apiMode ? () => runAction(() => reviewProfile(expectedVersion => {
        // The Owner has already confirmed the displayed profile. A newer record needs its own decision.
        if (expectedVersion !== trainer.version) throw new Error('Review the updated Trainer details before reactivating.')
        return services.previewTrainerReactivation({ id: trainer.id, expectedVersion })
      })) : undefined}
      pendingTrainerSave={resource => services.peekRecovery?.({ resource, id: trainer.id })}
      generalReadOnly={apiMode && !snapshot.capabilities?.trainerPersonalWrites}
      onGeneralSaved={reload}
      ratesReadOnly={apiMode && !snapshot.capabilities?.trainerRateWrites}
      emailVerification={(apiMode || emailEnabled) && (user.role === 'trainer' ? user.trainerId === trainer.id : ['owner', 'admin'].includes(user.role)) ? {
        enabled: emailEnabled,
        auth: services.auth, self: user.role === 'trainer', onCompleted: reload,
        requiresApproval: snapshot.capabilities.trainerEmailApproval, managed: snapshot.capabilities.trainerEmailVerification === true,
        cachedChange: user.role === 'trainer' ? snapshot.accountReads?.emailChange : undefined, canCorrect: snapshot.capabilities?.trainerEmailCorrections === true, onRequest: (patch, expectedVersion, retryOnly) => profileCommand(() => trainerService.update({ id: trainer.id, patch, expectedVersion, ...(retryOnly && { retryOnly }) }), reload) } : undefined}
      onRatesSaved={reload}
      autonomyReadOnly={apiMode && !snapshot.capabilities?.trainerApprovalWrites}
      onAutonomySaved={reload}
        policy={policy}
      viewer={user}
      trainer={trainer}
      trainers={trainers}
      clients={clients}
      sessions={sessions}
      onOpenClient={openClient}
      onSaveAvailability={(blocks, expectedVersion, retryOnly) => runAction(() => profileCommand(() => trainerService.saveAvailability({
        id: trainer.id, blocks, ...(retryOnly && { retryOnly }), ...(expectedVersion === undefined ? {} : { expectedVersion }),
      }), reload), result => scheduleNotification('Availability', result), { inlineReview: true })}
      onSaveAutonomy={async (settings, expectedVersion, retryOnly) => {
        const result = await runAction(() => profileCommand(() => trainerService.updateAutonomy({ id: trainer.id, approvalNeeded: settings, ...(retryOnly && { retryOnly: true }), ...(expectedVersion === undefined ? {} : { expectedVersion }) }), reload), { message: 'Permissions updated.' }, { inlineReview: true })
        if (apiMode && result?.id === trainer.id && result.version === expectedVersion + 1 && result.approvalNeeded) onPermissionsSaved?.(result)
        return result
      }}
      onUpdate={async (patch, expectedVersion, retryOnly) => {
        await runAction(() => profileCommand(() => trainerService.update({ id: trainer.id, patch, ...(retryOnly && { retryOnly: true }), ...(expectedVersion === undefined ? {} : { expectedVersion }) }), reload), { message: Object.hasOwn(patch, 'rates') ? 'Trainer rates updated.' : 'Trainer details saved.' }, { inlineReview: true })
      }}
      onDeactivate={ownerMode ? async replacements => {
        await runAction(() => trainerService.deactivate({ id: trainer.id, replacements }), { tone: 'warning', message: 'Account deactivated.' })
        await reload()
        navigate('trainers', { replace: true })
      } : undefined}
      onReactivate={ownerMode ? async (reviewed, retryOnly) => {
        await runAction(() => submitTrainer(() => trainerService.reactivate({ id: trainer.id, ...(retryOnly && { retryOnly }), ...(apiMode ? { reviewed } : {}) })), { message: 'Account reactivated.' })
        await reload()
      } : undefined}
    />
  )
}
