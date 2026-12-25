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
  const apiMode = snapshot.capabilities?.apiBackedWorkflows === true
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
        save: input => runAction(() => trainerService.deactivate({ id: trainer.id, ...input }), { tone: 'warning', message: 'Account deactivated.' }),
        saved: async () => { const result = await reload(); if (result) navigate('trainers', { replace: true }); return result },
      } : undefined}
      availabilityReadOnly={apiMode && !snapshot.capabilities?.trainerAvailabilityWrites}
      onAvailabilitySaved={reload}
      reactivationReadOnly={apiMode && !(snapshot.capabilities?.trainerReactivationWrites && services.previewTrainerReactivation)}
      onReviewReactivation={apiMode ? () => runAction(() => reviewProfile(expectedVersion => services.previewTrainerReactivation({ id: trainer.id, expectedVersion }))) : undefined}
      pendingTrainerSave={resource => services.peekRecovery?.({ resource, id: trainer.id })}
      generalReadOnly={apiMode && !snapshot.capabilities?.trainerPersonalWrites}
      onGeneralSaved={reload}
      ratesReadOnly={apiMode && !snapshot.capabilities?.trainerRateWrites}
      emailVerification={snapshot.capabilities?.trainerEmailWrites && (user.role === 'trainer' ? user.trainerId === trainer.id : ['owner', 'admin'].includes(user.role)) ? {
        auth: services.auth, self: user.role === 'trainer', onCompleted: reload,
        requiresApproval: snapshot.capabilities.trainerEmailApproval, managed: snapshot.capabilities.trainerEmailVerification === true,
        cachedChange: user.role === 'trainer' ? snapshot.accountReads?.emailChange : undefined, canCorrect: snapshot.capabilities?.trainerEmailCorrections === true, onRequest: (patch, expectedVersion, retryOnly) => trainerService.update({ id: trainer.id, patch, expectedVersion, ...(retryOnly && { retryOnly }) }) } : undefined}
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
      onSaveAvailability={async (blocks, expectedVersion, retryOnly) => {
        try {
          return await runAction(() => trainerService.saveAvailability({ id: trainer.id, blocks, ...(retryOnly && { retryOnly }), ...(apiMode ? { expectedVersion } : {}) }), result => scheduleNotification('Availability', result))
        } catch (error) {
          // The command already checked its receipt. A general refresh cannot
          // establish which draft was saved and must not perform another poll.
          if (apiMode && !error.commandPending && error.status === 409) await reload()
          throw error
        }
      }}
      onSaveAutonomy={async (settings, expectedVersion, retryOnly) => {
        const result = await runAction(() => trainerService.updateAutonomy({ id: trainer.id, approvalNeeded: settings, ...(retryOnly && { retryOnly: true }), ...(expectedVersion === undefined ? {} : { expectedVersion }) }), { message: 'Permissions updated.' })
        if (apiMode && result?.id === trainer.id && result.version === expectedVersion + 1 && result.approvalNeeded) onPermissionsSaved?.(result)
        return result
      }}
      onUpdate={async (patch, expectedVersion, retryOnly) => {
        await runAction(() => trainerService.update({ id: trainer.id, patch, ...(retryOnly && { retryOnly: true }), ...(apiMode ? { expectedVersion } : {}) }), { message: Object.hasOwn(patch, 'rates') ? 'Trainer rates updated.' : 'Trainer details saved.' })
      }}
      onDeactivate={ownerMode ? async replacements => {
        await runAction(() => trainerService.deactivate({ id: trainer.id, replacements }), { tone: 'warning', message: 'Account deactivated.' })
        await reload()
        navigate('trainers', { replace: true })
      } : undefined}
      onReactivate={ownerMode ? async (reviewed, retryOnly) => {
        await runAction(() => trainerService.reactivate({ id: trainer.id, ...(retryOnly && { retryOnly }), ...(apiMode ? { reviewed } : {}) }), { message: 'Account reactivated.' })
        await reload()
      } : undefined}
    />
  )
}
