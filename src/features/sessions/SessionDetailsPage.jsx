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
import { isOpenSession, sessionStatus, pendingSessionChanges, sessionActionError, sessionDurationMinutes } from '../../app/sessionRules.js'
import { businessClock } from '../../app/clock.js'
import { formatDate, formatTimestamp } from '../../utils/date.js'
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
  onBeginSummary,
  outcomeEditable = false,
  outcomeUncertain = false,
  onBeginOutcome,
  planUncertain = false,
  onBeginPlan,
  onPreviewPreviousPlan,
  onCopyPreviousPlan,
  bookingEditable = false,
  requestEditable = false,
  onBeginRequest,
  postponementEditable = false,
  bookingUncertain = false,
  onBeginDetails,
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
    onBeginRequest, onBeginDetails, onSaveDetails, onRequestTimeChange, onRequestTrainerChange, onPreviewPostponement, onPostpone })
  const { requestKind, setRequestKind } = schedule

  const editLabel = activeEditor === 'details'
    ? 'Session overview'
    : activeEditor === 'video' ? 'Session recording' : ['exercise', 'previous'].includes(activeEditor)
      ? 'Exercise plan'
      : activeEditor === 'outcome'
        ? 'Session outcome'
        : activeEditor === 'summary'
          ? 'Client-facing summary'
          : requestKind === 'time'
            ? 'Time-change request'
            : requestKind === 'trainer'
              ? 'Trainer-change request'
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
  const canAcknowledge = canSign && !signed
  const acknowledgementHistory = session.acknowledgementHistory?.length ? session.acknowledgementHistory : session.acknowledgement ? [session.acknowledgement] : []
  const replacementTrainers = trainers.filter(item => item.status !== 'inactive' && item.id !== session.trainerId)
  const dateError = sessionActionError(session, today)
  const checkTrainingDate = () => {
    const error = sessionActionError(session, businessClock(new Date(), policy?.timeZone).date)
    if (error) setDetailsError(error)
    return !error
  }


  const beginSigning = async (kind, complete = false) => {
    if (!checkTrainingDate()) return
    setSaving(true); setDetailsError('')
    try {
      const draft = await onBeginAcknowledgement?.(!complete)
      const signatures = draft?.signoffs ?? []
      const clientSignature = signatures.find(row => row.kind === 'client')
      setCurrentSignoffs(signatures)
      setSigningKind(draft?.kind ?? kind); setCompletionReview(draft?.kind ? false : complete)
      setSignature(draft?.signature ?? (complete ? clientSignature?.signature ?? [] : []))
      setSignerName(draft?.signerName ?? (complete ? clientSignature?.signerName ?? client.name : kind === 'trainer' ? user.name : client.name))
      setNote(draft?.note ?? '')
      setAcknowledgementMethod(draft?.method ?? 'signature')
    } catch (error) { setDetailsError(error.message) }
    finally { setSaving(false) }
  }

  const confirmAcknowledgement = async () => {
    if (!acknowledgementUncertain && (recordInactive || !checkTrainingDate())) return
    const method = acknowledgementMethod
    if (method === 'signature' && !validSignature(signature)) return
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
    const confirmed = acknowledgementUncertain || await confirmAction({
      title: 'Complete this session?',
      message: method === 'late_no_show'
        ? 'This records a late/no-show, completes the session and debits one package credit. It cannot be undone. You can later correct it to a client signature without another credit deduction.'
        : session.acknowledgement?.method === 'late_no_show'
          ? 'This will permanently save the client signature and record the correction with a timestamp. The original trainer acknowledgement remains in the log. No additional credit will be used.'
          : 'This permanently saves the client signature, completes the session and debits one package credit. It cannot be undone.',
      confirmLabel: 'Complete Session',
      detail: method === 'signature' ? <SignaturePreview strokes={signature} label="Review client signature" /> : null,
    })
    if (!confirmed) {
      setAcknowledgementMethod(method)
      return
    }

    setSaving(true)
    try {
      await onAcknowledge({ method, signerName, note, signature, ...(acknowledgementReversalId ? { reversalId: acknowledgementReversalId } : {}) })
      setAcknowledgementMethod(null)
      setNote('')
    } catch (failure) {
      setAcknowledgementMethod(method)
      setDetailsError(failure.message || 'Could not complete this action. Try again.')
    } finally {
      setSaving(false)
    }
  }

  const pendingChanges = pendingSessionChanges(messages, session.id)

  return (
    <>
      <SessionOverview requestEditable={!readOnly ? sessionEditable : requestEditable && !recordInactive && assignedTrainer && !['completed', 'cancelled'].includes(session.status)} session={session} client={client} trainer={trainer} trainers={trainers}
        purchased={purchased} clientInactive={clientInactive} packageInactive={packageInactive}
        status={status} pendingChanges={pendingChanges} isOwner={isOwner} sessionEditable={sessionEditable}
        postponementEditable={(isOwner || assignedTrainer) && (sessionEditable || postponementEditable) && !recordInactive && !['completed', 'cancelled'].includes(session.status)}
        bookingEditable={(sessionEditable || bookingEditable) && !recordInactive && !['completed', 'cancelled'].includes(session.status)} bookingUncertain={bookingUncertain}
        activeEditor={activeEditor} setActiveEditor={setActiveEditor} saving={saving}
        setDetailsError={setDetailsError} schedule={schedule} onOpenClient={onOpenClient} onOpenTrainer={onOpenTrainer} />

      {detailsError && !requestKind && !acknowledgementMethod && <p className="validation-copy editing-section" role="alert">{detailsError}</p>}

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
          onBeginVideo={onBeginVideo ? async exerciseId => { const media = await onBeginVideo(exerciseId); setActiveEditor('video'); return media } : undefined}
          onEndVideo={() => setActiveEditor(null)}
          onRecoverVideo={onRecoverVideo}
          onResumeVideo={onResumeVideo}
          uncertain={planUncertain}
          canViewVideo={(!readOnly || videoWorkflows) && (isOwner || assignedTrainer || (readOnly && session.readableByTrainerId === user.trainerId)) && (!activeEditor || activeEditor === 'video')}
          timeZone={policy.timeZone}
          editing={activeEditor === 'exercise'}
          onBeginEdit={async () => { const items = onBeginPlan ? await onBeginPlan() : undefined; setActiveEditor('exercise'); return items }}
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
        canEditSummary={canEditNotes || (readOnly && summaryEditable && !recordInactive && (isOwner || assignedTrainer))} summaryUncertain={summaryUncertain} onBeginSummary={onBeginSummary}
        canEditOutcome={canEditNotes || (readOnly && outcomeEditable && !recordInactive && (isOwner || assignedTrainer))} outcomeUncertain={outcomeUncertain} onBeginOutcome={onBeginOutcome}
        onSaveOutcome={onSaveOutcome} onSaveClientSummary={onSaveClientSummary} />

      <Panel className="top-gap session-acknowledgement-panel">
        <div className="section-head">
          <h2>Acknowledgement</h2>
          {signed && <button type="button" className="secondary-button small" onClick={() => setSignatureOpen(session.acknowledgement)}>View Client Signature</button>}
        </div>
        {Boolean(session.signoffHistory?.length) && <ol className="acknowledgement-history" aria-label="Session signature history">
          {session.signoffHistory.map(entry => <li key={entry.id}>
            <strong>{entry.kind === 'trainer' ? 'Trainer sign-off' : 'Client signature'}</strong>
            <span>{entry.signerName}</span>
            <time dateTime={entry.recordedAt}>{formatTimestamp(entry.recordedAt, policy.timeZone)}</time>
            <button type="button" className="text-action" onClick={() => setSignatureOpen(entry)}>View Signature</button>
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
            {entry.method === 'signature' && entry !== session.acknowledgement && session.acknowledgementReversals?.length > 0 && <button type="button" className="text-action" onClick={() => setSignatureOpen(entry)}>View recorded signature</button>}
          </li>)}
        </ol> : <p className="empty">Pending acknowledgement</p>}
      </Panel>

      {dateError && <p className="helper">{isOpenSession(session) ? 'Schedule this open session before completion, acknowledgement or WhatsApp.' : `Client signature and WhatsApp are available from ${formatDate(session.date)}.`}</p>}
      <div className={`session-primary-actions ${canAcknowledge ? '' : 'single-action'} ${acknowledgementMethod ? 'editing-section' : ''}`}>
        {canSign && (
          <button
            type="button"
            className="session-action-button session-acknowledge-button"
            disabled={Boolean(activeEditor || requestKind || dateError || saving)}
            title={dateError ?? undefined}
            onClick={() => beginSigning('client')}
          >
            {signed ? 'Sign Updated Session' : session.acknowledgement ? 'Correct to Client Signature' : 'Client Signature'}
          </button>
        )}

        {canSign && assignedTrainer && <button type="button" className="session-action-button session-acknowledge-button"
          disabled={Boolean(activeEditor || requestKind || dateError || saving)} onClick={() => beginSigning('trainer')}>Trainer Sign-off</button>}

        <SessionSummaryExport client={client} session={session} displayedSummary={displayedSummary}
          recordInactive={recordInactive || (readOnly && !summaryExportEnabled)} activeEditor={activeEditor} requestKind={requestKind}
          dateError={dateError} checkTrainingDate={checkTrainingDate} saving={saving} setSaving={setSaving} />
        {canAcknowledge && <button type="button" className="session-action-button session-acknowledge-button"
          disabled={Boolean(activeEditor || requestKind || dateError || saving)} onClick={() => beginSigning('client', true)}>Complete Session</button>}

      </div>

      <ConfirmDialog open={Boolean(signatureOpen)} title={signatureOpen?.kind === 'trainer' ? 'Trainer sign-off' : 'Client signature'} hideConfirm cancelLabel="Close" onCancel={() => setSignatureOpen(null)}>
        {signatureOpen?.signature && <SignaturePreview strokes={signatureOpen.signature} />}
        <p>{signatureOpen?.signerName}</p>
        <p>Signed on <time dateTime={signatureOpen?.recordedAt}>{formatTimestamp(signatureOpen?.recordedAt, policy.timeZone)}</time></p>
      </ConfirmDialog>

      <ConfirmDialog
        open={Boolean(acknowledgementMethod)}
        title={completionReview ? 'Review session completion' : signingKind === 'trainer' ? 'Trainer sign-off' : 'Client signature'}
        confirmLabel={saving ? 'Saving…' : acknowledgementUncertain ? 'Check original acknowledgement' : completionReview ? 'Complete Session' : 'Save Signature'}
        confirmDisabled={saving || (completionReview && !currentSignoffs.some(row => row.kind === 'trainer')) || (acknowledgementMethod === 'signature' && (!signerName.trim() || !validSignature(signature)))}
        cancelDisabled={saving || acknowledgementUncertain}
        onCancel={() => { if (!saving && !acknowledgementUncertain) setAcknowledgementMethod(null) }}
        onConfirm={confirmAcknowledgement}
      >
        {completionReview && <p>Trainer sign-off: {currentSignoffs.some(row => row.kind === 'trainer') ? 'Saved' : 'Pending'}</p>}
        {acknowledgementMethod === 'signature' ? (
          <>
            <label className="acknowledgement-field">
              {signingKind === 'trainer' ? 'Trainer name' : 'Client name'}
              <input disabled={saving || acknowledgementUncertain || completionReview || signingKind === 'trainer'} aria-label={signingKind === 'trainer' ? 'Trainer name' : 'Client name'} value={signerName} onChange={event => setSignerName(event.target.value)} />
            </label>
            <SignaturePad label={signingKind === 'trainer' ? 'Draw trainer signature' : 'Draw client signature'} strokes={signature} onChange={setSignature} disabled={saving || acknowledgementUncertain || completionReview} />
            {completionReview && !session.acknowledgement && <button type="button" disabled={saving || acknowledgementUncertain} className="secondary-button acknowledgement-method-switch" onClick={() => setAcknowledgementMethod('late_no_show')}>
              Record late / no-show instead
            </button>}
          </>
        ) : (
          <>
            <p>No client signature is required. This records that the client was over 15 minutes late or did not attend.</p>
            <button type="button" disabled={saving || acknowledgementUncertain} className="secondary-button acknowledgement-method-switch" onClick={() => setAcknowledgementMethod('signature')}>
              Use client signature instead
            </button>
          </>
        )}

        {completionReview && <label className="acknowledgement-field">
          Note (optional)
          <textarea disabled={saving || acknowledgementUncertain} aria-label="Acknowledgement note" rows="3" value={note} onChange={event => setNote(event.target.value)} />
        </label>}
        {detailsError && <p role="alert" className="validation-copy">{detailsError}</p>}
      </ConfirmDialog>

      <SessionChangeDialogs schedule={schedule} saving={saving} detailsError={detailsError}
        setDetailsError={setDetailsError} replacementTrainers={replacementTrainers} />
    </>
  )
}
