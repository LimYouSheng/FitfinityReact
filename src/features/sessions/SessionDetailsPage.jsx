import { clientIsActive } from '../../app/clientActivity.js'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import useOpeningReview from '../../hooks/useOpeningReview.js'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import { automaticClientSummary } from './sessionSummary.js'
import SessionSummaryExport from './SessionSummaryExport.jsx'
import SessionNotes from './SessionNotes.jsx'
import SessionOverview from './SessionOverview.jsx'
import SessionChangeDialogs from './SessionChangeDialogs.jsx'
import useSessionSchedule from './useSessionSchedule.js'
import { managesOperations } from '../../app/permissions.js'
import { packageForRecord } from '../../app/clientPackages.js'
import SignaturePad, { SignaturePreview } from '../../components/SignaturePad.jsx'
import { validSignature } from '../../app/signature.js'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import ConfirmDialog from '../../components/ConfirmDialog.jsx'
import Panel from '../../components/Panel.jsx'
import { useActionConfirmation } from '../../components/ActionConfirmationProvider.jsx'
import { useEditGuard } from '../../components/EditGuardProvider.jsx'
import { sessionStatus, pendingSessionChanges, sessionActionError, sessionSigningError, sessionDurationMinutes } from '../../app/sessionRules.js'
import { businessClock } from '../../app/clock.js'
import { formatTimestamp } from '../../utils/date.js'
import PreviousPlanDialog from './PreviousPlanDialog.jsx'
import ExercisePlanEditor from './ExercisePlanEditor.jsx'

const READ_DEFAULTS = Object.freeze({ reps: '', rounds: '', rest: '' })
const READ_CATALOG = Object.freeze([])

export default function SessionDetailsPage({
  readOnly = false,
  acknowledgementEditable = false,
  acknowledgementUncertain = false,
  onBeginAcknowledgement,
  onSaveSignoff,
  planEditable = false,
  summaryEditable = false,
  summaryExportEnabled = false,
  summaryUncertain = false,
  outcomeEditable = false,
  outcomeUncertain = false,
  planUncertain = false,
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
  onBeginVideo,
  onRecoverVideo,
  onResumeVideo,
  onLoadVideo,
  onSaveVideo,
  onRemoveVideo,
  onAcknowledge,
  onSaveOutcome,
  onSaveClientSummary,
  onSaveDetails,
  onInlineEditorClosed,
  onRequestTimeChange,
  onRequestTrainerChange,
  onPreviewPostponement,
  onPostpone,
}) {
  const confirmAction = useActionConfirmation()
  const { setActiveEdit } = useEditGuard()
  const outcome = useMemo(() => ({
    trainerComments: '', ...session.outcome,
    durationMinutes: sessionDurationMinutes(session), exerciseResults: session.exerciseResults ?? [],
  }), [session])
  const displayedSummary = session.clientSummary || automaticClientSummary(session, outcome)

  const [activeEditor, setActiveEditor] = useState(null)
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
  const [signatureOpen, setSignatureOpen] = useState(null)
  const [saving, setSaving] = useState(false)
  const acknowledgementReversalId = session.acknowledgementReversals?.at(-1)?.operationId
  useEffect(() => { setSignature([]); setNote(''); setAcknowledgementMethod(null) }, [acknowledgementReversalId])


  const schedule = useSessionSchedule({ session, policy, setActiveEditor, setDetailsError, setSaving,
    onBeginRequest, onLoadTrainers, bookingRecovery, onSaveDetails, onRequestTimeChange, onRequestTrainerChange, onPreviewPostponement, onPostpone })
  const { requestKind, setRequestKind } = schedule

  const editLabel = activeEditor === 'details'
    ? 'Session overview'
    : activeEditor === 'video' ? 'Session recording' : ['exercise', 'previous'].includes(activeEditor)
      ? 'Exercise plan'
      : activeEditor === 'outcome'
        ? 'Session outcome'
        : activeEditor === 'summary'
          ? 'Client-facing summary'
          : requestKind === 'postpone' ? 'Postpone session' : acknowledgementMethod
            ? 'Session acknowledgement'
            : null

  useLayoutEffect(() => {
    setActiveEdit(editLabel)
    return () => setActiveEdit(null)
  }, [editLabel, setActiveEdit])

  useEffect(() => {
    if (client.status !== 'inactive' && packageForRecord(client, session)?.status !== 'inactive') return
    setActiveEditor(null); setRequestKind(null); setAcknowledgementMethod(null)
  }, [client, session, setRequestKind])

  const status = sessionStatus(session.status)
  const isOwner = managesOperations(user)
  const assignedTrainer = user.role === 'trainer' && user.trainerId === session.trainerId
  const clientInactive = client.status === 'inactive'
  const purchased = packageForRecord(client, session)
  const packageInactive = purchased?.status === 'inactive'
  const recordInactive = clientInactive || packageInactive
  const sessionEditable = !readOnly && !recordInactive && !['completed', 'cancelled'].includes(session.status)
  const canEditPlan = (isOwner || assignedTrainer) && (sessionEditable || (readOnly && planEditable && !recordInactive && !['completed', 'cancelled'].includes(session.status)))
  const canEditNotes = !readOnly && !recordInactive && (isOwner || assignedTrainer)
  const signed = session.acknowledgement?.method === 'signature'
  const canSign = (!readOnly || acknowledgementEditable) && !recordInactive && (isOwner || assignedTrainer) && session.status !== 'cancelled'
  const acknowledgementHistory = session.acknowledgementHistory?.length ? session.acknowledgementHistory : session.acknowledgement ? [session.acknowledgement] : []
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
    const complete = kind === 'trainer' && !signed
    if (!checkSigningTime()) return
    if (signing.pending) return
    setDetailsError(''); setSigningKind(kind); setCompletionReview(complete)
    setSignature([]); setNote(''); setCurrentSignoffs([])
    setSignerName(kind === 'trainer' ? user.name : client.name)
    try {
      const draft = onBeginAcknowledgement
        ? await signing.read(async signal => (await onBeginAcknowledgement(!complete, signal)) ?? {})
        : {}
      if (!draft) return
      const signatures = draft?.signoffs ?? []
      setCurrentSignoffs(signatures)
      setSigningKind(draft?.kind ?? kind); setCompletionReview(draft?.kind ? false : complete)
      setSignature(draft?.trainerSignature ?? draft?.signature ?? [])
      setSignerName(kind === 'trainer' ? user.name : draft?.signerName ?? client.name)
      setNote(draft?.note ?? '')
      setAcknowledgementMethod(draft?.method ?? 'signature')
    } catch (error) { setDetailsError(error.message) }
  }

  const confirmAcknowledgement = async () => {
    if (!acknowledgementUncertain && (recordInactive || !checkSigningTime())) return
    const method = acknowledgementMethod
    if (!validSignature(signature)) return
    const clientSignature = currentSignoffs.find(row => row.kind === 'client')
    if (completionReview && method === 'signature' && !clientSignature) return
    if (!completionReview) {
      setSaving(true)
      try {
        const result = await onSaveSignoff({ kind: signingKind, signerName, signature })
        setCurrentSignoffs(current => [...current.filter(row => row.kind !== signingKind), result])
        setAcknowledgementMethod(null)
      } catch (error) { setDetailsError(error.message) }
      finally { setSaving(false) }
      return
    }
    if (!acknowledgementUncertain) setAcknowledgementMethod(null)
    const commit = async () => {
      setSaving(true)
      try {
        await onAcknowledge({ method, signerName: clientSignature?.signerName, note, signature: clientSignature?.signature, trainerSignature: signature, ...(acknowledgementReversalId ? { reversalId: acknowledgementReversalId } : {}) })
        setAcknowledgementMethod(null)
        setNote('')
      } catch (failure) {
        setAcknowledgementMethod(method)
        setDetailsError(failure.message || 'Could not complete this action. Try again.')
      } finally {
        setSaving(false)
      }
    }
    const confirmed = acknowledgementUncertain || await confirmAction({
      title: 'Complete this session?',
      message: method === 'late_no_show'
        ? 'This records a late/no-show, completes the session and debits one package credit. It cannot be undone. You can later correct it to a client signature without another credit deduction.'
        : session.acknowledgement?.method === 'late_no_show'
          ? 'This will permanently save the client signature and record the correction with a timestamp. The original trainer acknowledgement remains in the log. No additional credit will be used.'
          : 'This permanently saves your trainer signature, completes the session and debits one package credit. It cannot be undone.',
      confirmLabel: 'Complete Session',
      detail: method === 'signature' ? <SignaturePreview strokes={clientSignature?.signature ?? []} label="Review client signature" /> : null,
    }, commit)
    if (acknowledgementUncertain) await commit()
    else if (!confirmed) setAcknowledgementMethod(method)
  }

  const pendingChanges = pendingSessionChanges(messages, session.id)

  return (
    <>
      <SessionOverview requestEditable={!readOnly ? sessionEditable : requestEditable && !recordInactive && assignedTrainer && !['completed', 'cancelled'].includes(session.status)} session={session} client={client} trainer={trainer} trainers={trainers}
        purchased={purchased} clientInactive={!clientIsActive(client)} packageInactive={packageInactive}
        status={status} pendingChanges={pendingChanges} isOwner={isOwner} sessionEditable={sessionEditable}
        postponementEditable={(isOwner || assignedTrainer) && (sessionEditable || postponementEditable) && !recordInactive && !['completed', 'cancelled'].includes(session.status)}
        bookingEditable={(sessionEditable || bookingEditable) && !recordInactive && !['completed', 'cancelled'].includes(session.status)} bookingUncertain={bookingUncertain}
        activeEditor={activeEditor} setActiveEditor={setActiveEditor} saving={saving}
        setDetailsError={setDetailsError} schedule={schedule} onOpenClient={onOpenClient} onOpenTrainer={onOpenTrainer}>
        <SessionSummaryExport role={user.role} loadRecording={user.role === 'owner' || assignedTrainer ? onLoadVideo : undefined} client={client} session={session} displayedSummary={displayedSummary}
          recordInactive={recordInactive || (readOnly && !summaryExportEnabled)} activeEditor={activeEditor} requestKind={requestKind}
          dateError={dateError} checkTrainingDate={checkTrainingDate} saving={saving} setSaving={setSaving} />
      </SessionOverview>

      {detailsError && !requestKind && !acknowledgementMethod && <FailureFeedback error={detailsError} />}

      <Panel className={`top-gap exercise-plan-panel ${activeEditor === 'exercise' ? 'editing-section' : ''}`}>
        <ExercisePlanEditor
          previousPlan={onPreviewPreviousPlan && (
            <PreviousPlanDialog available={canEditPlan && !activeEditor}
              onPreview={onPreviewPreviousPlan} onCopy={onCopyPreviousPlan}
              onBegin={() => setActiveEditor('previous')} onEnd={() => setActiveEditor(null)} />
          )}
          defaults={policy.exerciseDefaults ?? READ_DEFAULTS}
          catalog={exerciseCatalog ?? READ_CATALOG}
          items={session.exercisePlan ?? []}
          sessionId={session.id}
          canEdit={canEditPlan && (!activeEditor || activeEditor === 'exercise')}
          mediaEditable={(!readOnly || videoWorkflows) && !recordInactive && !['completed', 'cancelled'].includes(session.status) && (isOwner || assignedTrainer) && (!activeEditor || activeEditor === 'video')}
          videoUncertain={videoUncertain}
          onBeginVideo={onBeginVideo} onOpenVideo={() => setActiveEditor('video')}
          onEndVideo={() => setActiveEditor(null)}
          onRecoverVideo={onRecoverVideo}
          onResumeVideo={onResumeVideo}
          uncertain={planUncertain}
          canViewVideo={(!readOnly || videoWorkflows) && (isOwner || assignedTrainer || (readOnly && session.readableByTrainerId === user.trainerId)) && (!activeEditor || activeEditor === 'video')}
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

      <SessionNotes session={session} outcome={outcome} displayedSummary={displayedSummary}
        activeEditor={activeEditor} setActiveEditor={setActiveEditor} saving={saving} setSaving={setSaving}
        setDetailsError={setDetailsError} canEditNotes={canEditNotes}
        canEditSummary={canEditNotes || (readOnly && summaryEditable && !recordInactive && (isOwner || assignedTrainer))} summaryUncertain={summaryUncertain}
        canEditOutcome={canEditNotes || (readOnly && outcomeEditable && !recordInactive && (isOwner || assignedTrainer))} outcomeUncertain={outcomeUncertain}
        onSaveOutcome={onSaveOutcome} onSaveClientSummary={onSaveClientSummary} />

      <Panel className="top-gap session-acknowledgement-panel">
        <div className="section-head">
          <h2>Acknowledgement</h2>
          {signed && <button data-action-size="video" type="button" className="secondary-button small" onClick={() => setSignatureOpen(session.acknowledgement)} aria-label="View Client Signature">View Signature</button>}
        </div>
        {Boolean(session.signoffHistory?.length) && <ol className="acknowledgement-history" aria-label="Session signature history">
          {session.signoffHistory.map(entry => <li key={entry.id}>
            <strong>{entry.kind === 'trainer' ? 'Trainer sign-off' : 'Client signature'}</strong>
            <span>{entry.signerName}</span>
            <time dateTime={entry.recordedAt}>{formatTimestamp(entry.recordedAt, policy.timeZone)}</time>
            <button data-action-size="video" type="button" className="text-action" onClick={() => setSignatureOpen(entry)}>View Signature</button>
          </li>)}
        </ol>}
        {acknowledgementHistory.length ? <ol className="acknowledgement-history" aria-label="Acknowledgement history">
          {acknowledgementHistory.map((entry, index) => <li key={`${entry.recordedAt}-${index}`}>
            <strong>{entry.method === 'signature' ? index > 0 ? 'Corrected to client signature' : 'Client signature' : 'Trainer acknowledgement · Late / no-show'}</strong>
            {entry.signerName && <span>{entry.signerName}</span>}
            <time dateTime={entry.recordedAt}>{formatTimestamp(entry.recordedAt, policy.timeZone)}</time>
            {entry.recordedBy?.name && <span>Recorded by {entry.recordedBy.name}</span>}
            {entry.note && <p>{entry.note}</p>}
            {session.acknowledgementReversals?.filter(reversal => reversal.acknowledgement?.recordedAt === entry.recordedAt && reversal.acknowledgement?.method === entry.method).map(reversal => <span key={reversal.operationId}>Reversed · {formatTimestamp(reversal.at, policy.timeZone)}</span>)}
            {entry.method === 'signature' && entry !== session.acknowledgement && session.acknowledgementReversals?.length > 0 && <button data-action-size="video" type="button" className="text-action" onClick={() => setSignatureOpen(entry)} aria-label="View recorded signature">View Signature</button>}
          </li>)}
        </ol> : <p className="empty">Pending acknowledgement</p>}
        {signingError && <p className="helper">{signingError}</p>}
        <div className={`session-primary-actions ${acknowledgementMethod ? 'editing-section' : ''}`}>
          {canSign && (
            <button
              type="button"
              className="session-action-button session-acknowledge-button"
              disabled={Boolean(activeEditor || requestKind || signingError || saving)}
              title={signingError ?? undefined}
              onClick={() => beginSigning('client')}
            >
              Client Sign
            </button>
          )}

          {canSign && <button type="button" className="session-action-button session-acknowledge-button"
            title={assignedTrainer ? undefined : 'Only the assigned trainer can sign'} disabled={!assignedTrainer || Boolean(activeEditor || requestKind || signingError || saving)} onClick={() => beginSigning('trainer')}>Trainer Sign</button>}
        </div>
      </Panel>

      <ConfirmDialog open={Boolean(signatureOpen)} title={signatureOpen?.kind === 'trainer' ? 'Trainer signature' : 'Client signature'} hideConfirm cancelLabel="Close" onCancel={() => setSignatureOpen(null)}>
        {signatureOpen?.signature && <SignaturePreview strokes={signatureOpen.signature} label={signatureOpen.kind === 'trainer' ? 'Saved trainer signature' : 'Saved client signature'} />}
        <p>{signatureOpen?.signerName}</p>
        <p>Signed on <time dateTime={signatureOpen?.recordedAt}>{formatTimestamp(signatureOpen?.recordedAt, policy.timeZone)}</time></p>
      </ConfirmDialog>

      <ConfirmDialog
        open={signing.pending || Boolean(acknowledgementMethod)}
        title={signingKind === 'trainer' ? 'Trainer signature' : 'Client signature'}
        busyLabel={saving && 'Saving'} confirmLabel={acknowledgementUncertain ? 'Check original acknowledgement' : completionReview ? 'Confirm' : 'Save Signature'}
        confirmDisabled={signing.pending || saving || (completionReview && acknowledgementMethod === 'signature' && !currentSignoffs.some(row => row.kind === 'client')) || (!signerName.trim() || !validSignature(signature))}
        cancelDisabled={saving || acknowledgementUncertain}
        onCancel={() => { if (signing.pending) return signing.cancel(); if (!saving && !acknowledgementUncertain) setAcknowledgementMethod(null) }}
        onConfirm={confirmAcknowledgement}
      >
        {signing.pending && <LoadingIndicator label="Loading signature details…" />}
        {completionReview && !signing.pending && <>
          <p>{currentSignoffs.some(row => row.kind === 'client') ? 'Client signature saved. Confirming your signature will prompt you to complete this session.' : 'Save the client signature first, or select late / no-show below.'}</p>
          {!session.acknowledgement && <label className="acknowledgement-method-switch">
            <input autoComplete="off" type="checkbox" checked={acknowledgementMethod === 'late_no_show'} disabled={signing.pending || saving || acknowledgementUncertain}
              onChange={event => setAcknowledgementMethod(event.target.checked ? 'late_no_show' : 'signature')} />
            Record late / no-show instead
          </label>}
          {acknowledgementMethod === 'late_no_show' && <p>This records that the client was over 15 minutes late or did not attend. It is saved when you confirm completion.</p>}
        </>}
        <label className="acknowledgement-field">
          {signingKind === 'trainer' ? 'Trainer name' : 'Client name'}
          <input autoComplete="off" disabled={signing.pending || saving || acknowledgementUncertain || signingKind === 'trainer'} aria-label={signingKind === 'trainer' ? 'Trainer name' : 'Client name'} value={signerName} onChange={event => setSignerName(event.target.value)} />
        </label>
        <SignaturePad title={signingKind === 'trainer' ? 'Trainer signature' : 'Client signature'} label={signingKind === 'trainer' ? 'Draw trainer signature' : 'Draw client signature'} strokes={signature} onChange={setSignature} disabled={signing.pending || saving || acknowledgementUncertain} />
        {completionReview && <label className="acknowledgement-field">
          Note (optional)
          <textarea autoComplete="off" disabled={signing.pending || saving || acknowledgementUncertain} aria-label="Acknowledgement note" rows="3" value={note} onChange={event => setNote(event.target.value)} />
        </label>}
        {detailsError && <FailureFeedback error={detailsError} />}
      </ConfirmDialog>

      <SessionChangeDialogs schedule={schedule} saving={saving} detailsError={detailsError}
        setDetailsError={setDetailsError} />
    </>
  )
}
