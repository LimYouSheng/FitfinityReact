import { sameSessionInputs, sessionReviewFields } from './reviewSession.js'
import { rejectedReview } from '../../app/rejectedReview.js'
import { validText } from '../../utils/validation.js'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import useOpeningReview from '../../hooks/useOpeningReview.js'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import { automaticClientSummary } from './sessionSummary.js'
import SessionSummaryExport from './SessionSummaryExport.jsx'
import SessionNotes from './SessionNotes.jsx'
import SessionOverview from './SessionOverview.jsx'
import SessionChangeDialogs from './SessionChangeDialogs.jsx'
import useSessionSchedule from './useSessionSchedule.js'
import { adminAllows, canSchedule, managesOperations } from '../../app/permissions.js'
import { packageForRecord } from '../../app/clientPackages.js'
import SignaturePad from '../../components/SignaturePad.jsx'
import { validSignature } from '../../app/signature.js'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import ConfirmDialog from '../../components/ConfirmDialog.jsx'
import Panel from '../../components/Panel.jsx'
import { useEditGuard } from '../../components/EditGuardProvider.jsx'
import { sessionStatus, pendingSessionChanges, sessionActionError, sessionSigningError, sessionDurationMinutes } from '../../app/sessionRules.js'
import { businessClock } from '../../app/clock.js'
import SessionAcknowledgement from './SessionAcknowledgement.jsx'
import PreviousPlanDialog from './PreviousPlanDialog.jsx'
import ExercisePlanEditor from './ExercisePlanEditor.jsx'

const READ_CATALOG = Object.freeze([])

export default function SessionDetailsPage({
  readOnly = false,
  committed = false,
  acknowledgementEditable = false,
  acknowledgementUncertain = false,
  onBeginAcknowledgement,
  onRetireSigning,
  checkedSession,
  onRetirePostponement,
  onSaveSignoff,
  planEditable = false,
  summaryEditable = false,
  summaryExportEnabled = false,
  summaryRecovery,
  outcomeEditable = false,
  outcomeRecovery,
  planRecovery,
  requestRecovery,
  onPreviewPreviousPlan,
  onCopyPreviousPlan,
  bookingEditable = false,
  requestEditable = false,
  onBeginRequest,
  postponementEditable = false,
  bookingUncertain = false,
  onLoadTrainers,
  bookingRecovery,
  policy,
  today = businessClock(new Date(), policy?.timeZone).date,
  user,
  session,
  messages = [],
  client,
  trainer,
  trainers,
  exerciseCatalog,
  onOpenClient,
  onOpenTrainer,
  onSavePlan,
  videoWorkflows = false,
  videoUncertain = false,
  onRetireVideo,
  onBeginVideo,
  onRecoverVideo,
  onLoadVideo,
  onSaveVideo,
  onRemoveVideo,
  onAcknowledge,
  onSaveOutcome,
  onBeginSummary,
  onSaveClientSummary,
  onSaveDetails,
  onInlineEditorClosed,
  onRequestTimeChange,
  onRequestTrainerChange,
  onPreviewPostponement,
  onPostpone,
}) {
  const completing = useRef(false)
  const outcome = useMemo(() => ({
    trainerComments: '', ...session.outcome,
    durationMinutes: sessionDurationMinutes(session), exerciseResults: session.exerciseResults ?? [],
  }), [session])
  const displayedSummary = session.clientSummary || automaticClientSummary(session, outcome)

  const [activeEditor, setActiveEditor] = useState(null)
  const { setActiveEdit } = useEditGuard(Boolean(activeEditor && activeEditor !== 'video'))
  const previousInlineEditor = useRef(null)
  useEffect(() => {
    // Dialog transitions also clear the navigation guard; only an inline editor
    // exit should refresh discarded drafts, never interrupt confirmation/recovery.
    const previous = previousInlineEditor.current
    previousInlineEditor.current = activeEditor
    if (previous && !activeEditor) onInlineEditorClosed?.()
  }, [activeEditor, onInlineEditorClosed])
  const [detailsError, setDetailsError] = useState('')
  const [acknowledgementMethod, setAcknowledgementMethod] = useState(null)
  const [signingKind, setSigningKind] = useState('client')
  const [completionReview, setCompletionReview] = useState(false)
  const [currentSignoffs, setCurrentSignoffs] = useState([])
  const [signerName, setSignerName] = useState(client.name)
  const [note, setNote] = useState('')
  const [signature, setSignature] = useState([])
  const [saving, setSaving] = useState(false)
  useLayoutEffect(() => {
    if (!acknowledgementMethod || saving || !onRetireSigning) return
    setSignature([]); setNote(''); setAcknowledgementMethod(null)
    setDetailsError('Review the updated session before signing because the details changed.')
    onRetireSigning()
  }, [acknowledgementMethod, saving, onRetireSigning])
  const acknowledgementReversalId = session.acknowledgementReversals?.at(-1)?.operationId
  useEffect(() => { setSignature([]); setNote(''); setAcknowledgementMethod(null) }, [acknowledgementReversalId])


  const changed = Boolean(checkedSession && checkedSession !== session && activeEditor &&
    (checkedSession.version !== session.version || !sameSessionInputs(session, checkedSession, sessionReviewFields(session, activeEditor))))
  const planChanged = activeEditor === 'exercise' && changed
  const schedule = useSessionSchedule({ session, checkedSession, onRetirePostponement,
    reviewChanged: activeEditor === 'details' && changed, policy, setActiveEditor, setDetailsError, setSaving,
    onBeginRequest, onLoadTrainers, bookingRecovery, requestRecovery, onSaveDetails, onRequestTimeChange, onRequestTrainerChange, onPreviewPostponement, onPostpone })
  const { requestKind, setRequestKind } = schedule

  const editLabel = activeEditor === 'details'
    ? 'Session overview'
    : activeEditor === 'video' ? 'Session recording' : ['exercise', 'previous'].includes(activeEditor)
      ? 'Exercise plan'
      : activeEditor === 'outcome'
        ? 'Personal Notes'
        : activeEditor === 'summary'
          ? 'Client-facing summary'
          : requestKind === 'postpone' ? 'Postpone session' : acknowledgementMethod
            ? 'Session acknowledgement'
            : null

  useLayoutEffect(() => {
    setActiveEdit(committed ? null : editLabel)
    return () => setActiveEdit(null)
  }, [committed, editLabel, setActiveEdit])

  useEffect(() => {
    if (client.status !== 'inactive' && packageForRecord(client, session)?.status !== 'inactive') return
    setActiveEditor(null); setRequestKind(null); setAcknowledgementMethod(null)
  }, [client, session, setRequestKind])

  const status = sessionStatus(session.status)
  const isOwner = managesOperations(user) && adminAllows(user, 'sessionContent')
  const scheduleAllowed = canSchedule(user) && (user.role !== 'trainer' || user.trainerId === session.trainerId)
  const assignedTrainer = user.role === 'trainer' && user.trainerId === session.trainerId
  // Session details can reflect a profile correction before the account header does.
  const trainerSignerName = assignedTrainer && trainer?.id === user.trainerId ? trainer.name : user.name
  const clientInactive = client.status === 'inactive'
  const purchased = packageForRecord(client, session)
  const packageInactive = purchased?.status === 'inactive'
  const recordInactive = clientInactive || packageInactive
  const sessionEditable = !readOnly && !recordInactive && !['completed', 'cancelled'].includes(session.status)
  const canEditPlan = (isOwner || assignedTrainer) && (sessionEditable || (readOnly && planEditable && !recordInactive && !['completed', 'cancelled'].includes(session.status)))
  const canEditNotes = !readOnly && !recordInactive && (isOwner || assignedTrainer)
  const correcting = session.acknowledgement?.method === 'late_no_show'
  const canSign = session.trainerId !== null && (!readOnly || acknowledgementEditable) && !recordInactive && (isOwner || assignedTrainer) && session.status !== 'cancelled'
  const dateError = sessionActionError(session, today)
  const [, updateClock] = useState(0)
  const signingError = sessionSigningError(session, businessClock(new Date(), policy?.timeZone))
  useEffect(() => {
    if (!signingError || !session.date || !session.from) return
    const timer = setTimeout(() => updateClock(n => n + 1), 60000 - Date.now() % 60000)
    return () => clearTimeout(timer)
  })
  const checkSigningTime = () => {
    const error = sessionSigningError(session, businessClock(new Date(), policy?.timeZone))
    if (error) setDetailsError(error)
    return !error
  }
  const checkTrainingDate = () => {
    const error = sessionActionError(session, businessClock(new Date(), policy?.timeZone).date)
    if (error) setDetailsError(error)
    return !error
  }


  const signing = useOpeningReview(!canSign, session.id)
  const beginSigning = async kind => {
    const complete = kind === 'trainer'
    if (!checkSigningTime()) return
    if (signing.pending) return
    setDetailsError(''); setSigningKind(kind); setCompletionReview(complete)
    setSignature([]); setNote(''); setCurrentSignoffs([])
    setSignerName(kind === 'trainer' ? trainerSignerName : client.name)
    try {
      const draft = onBeginAcknowledgement
        ? await signing.read(async signal => (await onBeginAcknowledgement(!complete && !correcting, signal)) ?? {})
        : {}
      if (!draft || draft.closed) return
      const signatures = draft?.signoffs ?? []
      if (kind === 'client' && !correcting && !draft.method && signatures.some(row => row.kind === 'client')) {
        return
      }
      setCurrentSignoffs(signatures)
      const draftKind = draft.kind ?? (draft.trainerSignature ? 'trainer' : kind)
      setSigningKind(draftKind)
      setCompletionReview(!draft.kind && draftKind === 'trainer')
      setSignature(draft?.trainerSignature ?? draft?.signature ?? [])
      setSignerName(draftKind === 'trainer' ? trainerSignerName : draft?.signerName ?? client.name)
      setNote(draft?.note ?? '')
      setAcknowledgementMethod(draft?.method ?? 'signature')
    } catch (error) { setDetailsError(error.message) }
  }

  const invalidSigner = !acknowledgementUncertain && !validText(signerName, 200, { required: true })
  const invalidNote = !acknowledgementUncertain && !validText(note, 10000, { multiline: true })
  const confirmAcknowledgement = async () => {
    if (!acknowledgementUncertain && (recordInactive || !checkSigningTime())) return
    const method = acknowledgementMethod
    if (!validSignature(signature)) return
    const clientSignature = currentSignoffs.find(row => row.kind === 'client')
    if (completionReview && method === 'signature' && !clientSignature) return
    if (!completionReview) {
      setSaving(true)
      try {
        if (correcting) {
          await onAcknowledge({ method: 'signature', signerName, signature, note,
            ...(acknowledgementReversalId ? { reversalId: acknowledgementReversalId } : {}) })
          setAcknowledgementMethod(null)
          return
        }
        const result = await onSaveSignoff({ kind: signingKind, signerName, signature })
        setCurrentSignoffs(current => [...current.filter(row => row.kind !== signingKind), result])
        setAcknowledgementMethod(null)
      } catch (error) {
        if (rejectedReview(error)) setAcknowledgementMethod(null)
        setDetailsError(error.message)
      } finally { setSaving(false) }
      return
    }
    if (completing.current || saving) return
    completing.current = true
    setSaving(true)
    setDetailsError('')
    try {
      await onAcknowledge({ method, signerName: clientSignature?.signerName, note, signature: clientSignature?.signature, trainerSignature: signature, ...(acknowledgementReversalId ? { reversalId: acknowledgementReversalId } : {}) })
      setAcknowledgementMethod(null)
      setNote('')
    } catch (failure) {
      if (rejectedReview(failure)) setAcknowledgementMethod(null)
      setDetailsError(failure.message || 'Could not complete this action.')
    } finally {
      completing.current = false
      setSaving(false)
    }
  }

  const pendingChanges = pendingSessionChanges(messages, session.id)

  return (
    <>
      <SessionOverview scheduleAllowed={scheduleAllowed} requestEditable={scheduleAllowed && (!readOnly ? sessionEditable : requestEditable && !recordInactive && assignedTrainer && !['completed', 'cancelled'].includes(session.status))} session={session} client={client} trainer={trainer} trainers={trainers}
        purchased={purchased} packageInactive={packageInactive}
        status={status} pendingChanges={pendingChanges} isOwner={isOwner} sessionEditable={scheduleAllowed && sessionEditable}
        postponementEditable={scheduleAllowed && (isOwner || assignedTrainer) && (sessionEditable || postponementEditable) && !recordInactive && !['completed', 'cancelled'].includes(session.status)}
        bookingEditable={scheduleAllowed && (sessionEditable || bookingEditable) && !recordInactive && !['completed', 'cancelled'].includes(session.status)} bookingUncertain={bookingUncertain}
        activeEditor={activeEditor} setActiveEditor={setActiveEditor} saving={saving}
        setDetailsError={setDetailsError} schedule={schedule} onOpenClient={onOpenClient} onOpenTrainer={onOpenTrainer}>
        {(managesOperations(user) || assignedTrainer) && adminAllows(user, 'sessionPdfSharing') && <SessionSummaryExport role={user.role} loadRecording={isOwner || assignedTrainer ? onLoadVideo : undefined} client={client} session={session} displayedSummary={displayedSummary}
          recordInactive={recordInactive || (readOnly && !summaryExportEnabled)} activeEditor={activeEditor} requestKind={requestKind}
          dateError={dateError} checkTrainingDate={checkTrainingDate} saving={saving} setSaving={setSaving} />}
      </SessionOverview>

      {detailsError && !requestKind && !acknowledgementMethod && <FailureFeedback error={detailsError} />}

      <Panel className={`top-gap session-section exercise-plan-panel ${activeEditor === 'exercise' ? 'editing-section' : ''}`}>
        <ExercisePlanEditor reviewChanged={planChanged}
          previousPlan={onPreviewPreviousPlan && (
            <PreviousPlanDialog reviewChanged={planChanged} available={canEditPlan && !planRecovery && activeEditor === 'exercise'}
              onPreview={onPreviewPreviousPlan} onCopy={onCopyPreviousPlan}
              onCopied={() => setActiveEditor(null)} />
          )}
          catalog={exerciseCatalog ?? READ_CATALOG}
          items={session.exercisePlan ?? []}
          sessionId={session.id}
          canEdit={canEditPlan && (!activeEditor || activeEditor === 'exercise')}
          mediaEditable={(!readOnly || videoWorkflows) && !recordInactive && !['completed', 'cancelled'].includes(session.status) && (isOwner || assignedTrainer) && (!activeEditor || activeEditor === 'video')}
          videoUncertain={videoUncertain}
          onRetireVideo={onRetireVideo}
          onBeginVideo={onBeginVideo} onOpenVideo={() => setActiveEditor('video')}
          onEndVideo={() => setActiveEditor(null)}
          onRecoverVideo={onRecoverVideo}
          recovery={planRecovery}
          canViewVideo={(!readOnly || videoWorkflows) && (managesOperations(user) || assignedTrainer || (readOnly && session.readableByTrainerId === user.trainerId)) && (!activeEditor || activeEditor === 'video')}
          timeZone={policy.timeZone}
          editing={activeEditor === 'exercise'}
          onBeginEdit={() => setActiveEditor('exercise')}
          onEndEdit={() => setActiveEditor(null)}
          onSave={onSavePlan}
          onLoadVideo={onLoadVideo}
          onSaveVideo={onSaveVideo}
          onRemoveVideo={onRemoveVideo}
        />
      </Panel>

      <SessionNotes reviewChanged={changed && ['summary', 'outcome'].includes(activeEditor)} outcome={outcome} displayedSummary={displayedSummary}
        activeEditor={activeEditor} setActiveEditor={setActiveEditor} saving={saving} setSaving={setSaving}
        setDetailsError={setDetailsError} canEditNotes={canEditNotes}
        canEditSummary={canEditNotes || (readOnly && summaryEditable && !recordInactive && (isOwner || assignedTrainer))} summaryRecovery={summaryRecovery}
        canEditOutcome={canEditNotes || (readOnly && outcomeEditable && !recordInactive && (isOwner || assignedTrainer))} outcomeRecovery={outcomeRecovery}
        onSaveOutcome={onSaveOutcome} onBeginSummary={onBeginSummary} onSaveClientSummary={onSaveClientSummary} />

      <SessionAcknowledgement session={session} client={client} trainer={trainer} timeZone={policy?.timeZone}
        canSign={canSign} assignedTrainer={assignedTrainer} signingError={signingError}
        busy={activeEditor || requestKind || signing.pending || saving} beginSigning={beginSigning} />

      <ConfirmDialog explicitClose
        open={signing.pending || Boolean(acknowledgementMethod)}
        title={signingKind === 'trainer' ? 'Trainer signature' : 'Client signature'}
        busyLabel={saving && 'Saving'} confirmLabel={completionReview ? 'Complete Session' : 'Save Signature'}
        confirmDisabled={signing.pending || saving || (completionReview && acknowledgementMethod === 'signature' && !currentSignoffs.some(row => row.kind === 'client')) || invalidSigner || invalidNote || !validSignature(signature)}
        onCancel={() => {
          if (signing.pending) return signing.cancel()
          if (!saving) { setDetailsError(''); setAcknowledgementMethod(null) }
        }}
        onConfirm={confirmAcknowledgement}
      >
        {signing.pending && <LoadingIndicator variant="spinner" label="Loading signature details…" />}
        {completionReview && !signing.pending && <>
          <p>{currentSignoffs.some(row => row.kind === 'client') ? 'Completing this session saves your signature and deducts one package credit.' : 'Save the client signature first, or select late / no-show below.'}</p>
          {!session.acknowledgement && !currentSignoffs.some(row => row.kind === 'client') && <label className="acknowledgement-method-switch">
            <input autoComplete="off" type="checkbox" checked={acknowledgementMethod === 'late_no_show'} disabled={signing.pending || saving || acknowledgementUncertain}
              onChange={event => setAcknowledgementMethod(event.target.checked ? 'late_no_show' : 'signature')} />
            Record late / no-show instead
          </label>}
          {acknowledgementMethod === 'late_no_show' && <p>Completing a late / no-show session deducts one package credit.</p>}
        </>}
        <label className="acknowledgement-field">
          {signingKind === 'trainer' ? 'Trainer name' : 'Client name'}
          <input autoComplete="off" disabled={signing.pending || saving || acknowledgementUncertain || signingKind === 'trainer'} aria-label={signingKind === 'trainer' ? 'Trainer name' : 'Client name'} aria-invalid={invalidSigner} value={signerName} onChange={event => setSignerName(event.target.value)} />
          {invalidSigner && <small className="validation-copy" role="alert">Enter a signer name of up to 200 characters.</small>}
        </label>
        <SignaturePad title={signingKind === 'trainer' ? 'Trainer signature' : 'Client signature'} label={signingKind === 'trainer' ? 'Draw trainer signature' : 'Draw client signature'} strokes={signature} onChange={setSignature} disabled={signing.pending || saving || acknowledgementUncertain} />
        {completionReview && <label className="acknowledgement-field">
          Note (optional)
          <textarea autoComplete="off" disabled={signing.pending || saving || acknowledgementUncertain} aria-label="Acknowledgement note" rows="3" aria-invalid={invalidNote} value={note} onChange={event => setNote(event.target.value)} />
          {invalidNote && <small className="validation-copy" role="alert">Enter a note of up to 10,000 characters.</small>}
        </label>}
        {detailsError && <FailureFeedback error={detailsError} />}
      </ConfirmDialog>

      <SessionChangeDialogs schedule={schedule} saving={saving} detailsError={detailsError}
        setDetailsError={setDetailsError} />
    </>
  )
}
