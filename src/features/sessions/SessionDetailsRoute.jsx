import { useRef } from 'react'
import { completionNotice, currentSessionSignoffs, signingReview, summaryReview } from '../../app/sessionSignoffs.js'
import usePortalData from '../../hooks/usePortalData.js'
import usePortalActions from '../../hooks/usePortalActions.js'
import SessionDetailsPage from './SessionDetailsPage.jsx'
import { canCoachBooking, isTemporaryCover } from '../../app/sessionCover.js'
import { clientAssignedToTrainer } from '../../app/clientPackages.js'
import { managesOperations } from '../../app/permissions.js'
import { planNotification, scheduleNotification, withMessage } from '../../app/actionNotifications.js'

export default function SessionDetailsRoute({ selectedSession, navigate, openClient }) {
  const { snapshot, services, today } = usePortalData()
  const { runAction, reload } = usePortalActions()
  const { user, data: db, policy } = snapshot
  const { clients, trainers, exerciseLibrary: libraryExercises } = db
  const messages = db.messages ?? []
  const { sessionService } = services
  const signing = useRef(null)
  const summarySource = useRef(null)
  const sessionClient = clients.find(item => item.id === selectedSession.clientId)
  const readOnly = user.role === 'trainer' && !canCoachBooking(user, sessionClient, selectedSession)
  const profile = managesOperations(user) || clientAssignedToTrainer(sessionClient, user.trainerId) ||
    isTemporaryCover(user, sessionClient, db.sessions)
  const sessionTrainer = trainers.find(item => item.id === selectedSession.trainerId)
  return (
    <SessionDetailsPage
      key={`${selectedSession.id}/${readOnly}`}
      readOnly={readOnly}
      videoWorkflows={readOnly}
      today={today}
      policy={policy}
      user={user}
      session={readOnly ? { ...selectedSession, readableByTrainerId: user.trainerId } : selectedSession}
      messages={messages}
      exerciseCatalog={libraryExercises}
      client={sessionClient}
      trainer={sessionTrainer}
      trainers={trainers}
      onOpenClient={profile ? () => openClient(sessionClient.id) : undefined}
      onOpenTrainer={user.role === 'trainer' && selectedSession.trainerId !== user.trainerId ? undefined : () => navigate(managesOperations(user) ? `trainers/${sessionTrainer.id}` : 'my-profile')}
      onLoadVideo={async (exerciseId, forExport) => {
        const blob = await sessionService.loadVideo({ sessionId: selectedSession.id, exerciseId })
        if (!forExport) return blob
        return { blob, expiresAt: selectedSession.exercisePlan.find(item => item.id === exerciseId)?.video?.expiresAt }
      }}
      onSaveVideo={async (exerciseId, blob, metadata) => { const result = await runAction(() => sessionService.saveVideo({ sessionId: selectedSession.id, exerciseId, file: blob, metadata }), { message: 'Exercise video saved.' }); await reload(); return result }}
      onRemoveVideo={async exerciseId => { await runAction(() => sessionService.removeVideo({ sessionId: selectedSession.id, exerciseId }), { tone: 'warning', message: 'Exercise video removed.' }); await reload() }}
      onPreviewPreviousPlan={async () => {
        const items = await sessionService.previousPlanFor({ sessionId: selectedSession.id })
        return { source: items.length ? { items } : null }
      }}
      onCopyPreviousPlan={async preview => {
        await runAction(() => sessionService.copyPreviousPlan({
          sessionId: selectedSession.id, copySource: preview.source,
        }), planNotification(selectedSession.exercisePlan ?? [], preview.source.items))
        await reload()
      }}
      onSavePlan={async items => {
        await runAction(() => sessionService.saveExercisePlan({ sessionId: selectedSession.id, items }), planNotification(selectedSession.exercisePlan ?? [], items))
        await reload()
      }}
      onBeginAcknowledgement={async () => {
        signing.current = { expected: signingReview(selectedSession, sessionClient, sessionTrainer) }
        return { signoffs: currentSessionSignoffs(selectedSession) }
      }}
      onSaveSignoff={async signoff => {
        const result = await runAction(() => sessionService.signoff({ sessionId: selectedSession.id, signoff, reviewed: signing.current }), { message: 'Client signature saved.' })
        await reload()
        return result
      }}
      onAcknowledge={async acknowledgement => {
        await runAction(() => sessionService.acknowledge({ sessionId: selectedSession.id, acknowledgement, reviewed: signing.current }), { message: completionNotice(acknowledgement.method, selectedSession.acknowledgement?.method) })
        await reload()
      }}
      onSaveOutcome={async outcome => {
        await runAction(() => sessionService.saveOutcome({ sessionId: selectedSession.id, outcome }), { message: 'Personal notes saved.' })
        await reload()
      }}
      onBeginSummary={() => { summarySource.current = { expected: summaryReview(selectedSession) } }}
      onSaveClientSummary={async summary => {
        await runAction(() => sessionService.saveClientSummary({ sessionId: selectedSession.id, summary, reviewed: summarySource.current }), { message: 'Client summary saved.' })
        await reload()
      }}
      onSaveDetails={async patch => {
        await runAction(() => sessionService.updateDetails({ sessionId: selectedSession.id, patch }), result => withMessage({ message: 'Session updated.' }, result.messageId, navigate))
        await reload()
      }}
      onRequestTimeChange={async patch => {
        const result = await runAction(() => sessionService.requestTimeChange({ sessionId: selectedSession.id, patch }), result => withMessage(scheduleNotification('Session time', result), result.messageId, navigate))
        await reload()
        return result
      }}
      onPreviewPostponement={() => sessionService.previewPostponement({ sessionId: selectedSession.id })}
      onPostpone={async (expected, requestKey) => {
        const result = await runAction(() => sessionService.postpone({ sessionId: selectedSession.id, expected, requestKey }), result => withMessage({ message: result.outcome === 'requested' ? 'Postponement submitted for approval.' : 'Session postponed.' }, result.messageId, navigate))
        await reload()
        return result
      }}
      onRequestTrainerChange={async trainerId => {
        const result = await runAction(() => sessionService.requestTrainerChange({ sessionId: selectedSession.id, replacementTrainerId: trainerId }), result => withMessage(scheduleNotification('Trainer change', result), result.messageId, navigate))
        await reload()
        if (result.outcome === 'applied' && !clientAssignedToTrainer(sessionClient, user.trainerId)) navigate('sessions', { replace: true })
        return result
      }}
    />
  )
}
