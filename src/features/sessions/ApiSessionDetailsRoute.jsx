import { planNotification } from '../../app/actionNotifications.js'
import { submitReviewed, rejectedReview } from '../../app/rejectedReview.js'
import { useAccessNotice } from '../../components/NotificationProvider.jsx'
import { readAfterSave } from '../../services/readAfterSave.js'
import { changedSessionNotice, reviewSession, sameSessionInputs, sessionReviewFields } from './reviewSession.js'
import { completionNotice } from '../../app/sessionSignoffs.js'
import useReviewLifetime from '../../hooks/useReviewLifetime.js'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import SessionDetailsLoading from './SessionDetailsLoading.jsx'
import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react'
import usePortalData from '../../hooks/usePortalData.js'
import SessionDetailsPage from './SessionDetailsPage.jsx'
import { useEditGuard } from '../../components/EditGuardProvider.jsx'
import { ConfirmationRefreshing } from '../../hooks/useDialogReturn.js'
import { managesOperations } from '../../app/permissions.js'
import { canCoachBooking } from '../../app/sessionCover.js'
import { packageForRecord } from '../../app/clientPackages.js'

// Versions and booking times may change during a review; authority changes may not
// carry an old editor into the newly scoped record.
const recordScope = ({ session, client, trainer }) => JSON.stringify([session.id, session.clientId, session.trainerId, session.packageId, session.scheduleState, ['completed', 'cancelled'].includes(session.status) ? session.status : 'editable', client.status, trainer?.status, packageForRecord(client, session)?.trainerId, packageForRecord(client, session)?.status, packageForRecord(client, session)?.stage, session.acknowledgement?.id])
const sameSigningInputs = (before, after) =>
  before.client.name === after.client.name && before.trainer?.name === after.trainer?.name &&
  sameSessionInputs(before.session, after.session, ['exercisePlan', 'exerciseResults', 'outcome', 'clientSummary', 'signoffHistory'])
const uncertainSave = error => error.commandPending ?? (error.code !== 'INVALID_REQUEST' && !(error.status >= 400 && error.status < 500))
const scopeDenied = error => [401, 403, 404].includes(error.status) || ['SESSION_CHANGED', 'SESSION_EXPIRED', 'forbidden', 'unauthorized', 'not_found'].includes(error.code)

export default function ApiSessionDetailsRoute({ selectedSession, navigate, openClient, onChangeSaved, verifiedDetail, verifiedRead, viewScope, readDetail }) {
  const { snapshot, services, today, refresh } = usePortalData()
  const { user, policy, sessionGeneration, serverAt, data } = snapshot
  const { activeEdit } = useEditGuard()
  const notify = useAccessNotice()
  const [acknowledgement, setAcknowledgement] = useState(null)
  // Restore only the current session's frozen command when its editor reopens.
  const retained = services.peekRecovery?.({ resource: 'session', sessionId: selectedSession.id })
  const [summary, setSummary] = useState(() => retained?.summary && { ...retained.summary, uncertain: true })
  const [outcome, setOutcome] = useState(() => retained?.outcome && { ...retained.outcome, payload: retained.outcome.outcome, uncertain: true })
  const [video, setVideo] = useState(null)
  const [plan, setPlan] = useState(() => retained?.plan && !retained.plan.copySource && { ...retained.plan, uncertain: true })
  const [booking, setBooking] = useState(() => {
    const original = managesOperations(user) && services.peekRecovery?.({ resource: 'booking', sessionId: selectedSession.id })
    return original?.sessionId === selectedSession.id
      ? { reviewed: original.reviewed, draft: original.patch, uncertain: true } : null
  })
  const [saved, setSaved] = useState(null)
  const [postponement, setPostponement] = useState(null), [postponementNotice, setPostponementNotice] = useState('')
  const [changeNotice, setChangeNotice] = useState('')
  const finishing = useRef(false)
  const [storedState, setState] = useState(null), [attempt, setAttempt] = useState(0)
  const [failedRefresh, setFailedRefresh] = useState(null)
  const refreshError = failedRefresh && 'Your changes were saved, but the latest session details are unavailable.'
  const lastRead = verifiedDetail ? verifiedRead : serverAt
  const rememberFailure = useEffectEvent(portal => setFailedRefresh({ read: lastRead, portal }))
  const editing = useRef(false)
  const staleReview = useRef(false)
  const conflictRead = useRef(null)
  const editorRead = useRef(false)
  // A refreshed record can replace the editor without firing its close effect.
  useEffect(() => { editing.current = Boolean(activeEdit); if (activeEdit) editorRead.current = false }, [activeEdit])
  const inlineEditorClosed = useCallback(() => {
    const alreadyRead = editorRead.current
    editorRead.current = false
    if (saved || (alreadyRead && !staleReview.current)) return
    editing.current = false
    // A cache hit can return the same parent object that arrived while editing.
    // Release the reviewed projection even when that reference does not change.
    const revalidate = staleReview.current
    staleReview.current = false
    if (readDetail) void readDetail(revalidate).then(() => setAttempt(n => n + 1)).catch(() => {})
    else setAttempt(n => n + 1)
  }, [saved, readDetail])
  const lifetime = useRef(null)
  const refreshedDetail = useRef(null)
  useEffect(() => { const token = {}; lifetime.current = token; return () => { if (lifetime.current === token) lifetime.current = null } }, [])
  const id = selectedSession.id, version = selectedSession.version
  const calendarClient = data.sessionClients?.find(client => client.id === selectedSession.clientId)
  const assignedClient = data.clients.find(client => client.id === selectedSession.clientId)
  const selectionScope = viewScope ? JSON.stringify([id, sessionGeneration, viewScope.authority]) : JSON.stringify([id, sessionGeneration, user.id, user.role, user.trainerId, selectedSession.clientId, selectedSession.trainerId, selectedSession.packageId, selectedSession.scheduleState, ['completed', 'cancelled'].includes(selectedSession.status) ? selectedSession.status : 'editable', packageForRecord(assignedClient, selectedSession)?.trainerId, assignedClient?.status, calendarClient?.status, calendarClient && packageForRecord(calendarClient, selectedSession)?.status, calendarClient && packageForRecord(calendarClient, selectedSession)?.stage])
  const state = storedState?.id === id && storedState.generation === sessionGeneration && storedState.selectionScope === selectionScope ? storedState : verifiedDetail ? { id, generation: sessionGeneration, selectionScope, value: verifiedDetail } : null
  useEffect(() => {
    if (!saved || activeEdit || finishing.current) return
    // A later authorized read can finish a committed save even when the device
    // never went offline. An error or retained pre-save record cannot unlock it.
    if (failedRefresh && (!lastRead || lastRead === failedRefresh.read)) return
    let portalPending = failedRefresh?.portal ?? Boolean(saved === 'portal' || saved.finish)
    finishing.current = true
    const token = lifetime.current
    // A committed command stays committed even if either subsequent read fails.
    void (async () => {
      try {
        // Signatures append detail history without changing calendar, client or credit state.
        const current = () => lifetime.current === token
        if (portalPending) {
          await readAfterSave(() => refresh(), current)
          portalPending = false
        }
        if (!current()) return
        const value = failedRefresh && verifiedDetail ? verifiedDetail : await readAfterSave(force => readDetail ? readDetail(force)
          : services.readSessionDetails({ id, ...(force && { revalidate: true }) }), current)
        if (lifetime.current !== token) return
        refreshedDetail.current = selectionScope
        if (saved.finish) {
          staleReview.current = false
          editorRead.current = true
          if (saved.messageId) onChangeSaved?.(saved.notice, saved.messageId)
          else if (saved.notice) onChangeSaved?.(saved.notice)
        }
        setState({ id, generation: sessionGeneration, selectionScope, value })
        setSaved(null); setBooking(null); setFailedRefresh(null)
      } catch {
        if (lifetime.current === token) rememberFailure(portalPending)
      } finally { finishing.current = false; saved.finish?.() }
    })()
  }, [saved, activeEdit, refresh, services, id, sessionGeneration, failedRefresh, selectionScope, readDetail, onChangeSaved, lastRead, verifiedDetail])
  useEffect(() => {
    if (finishing.current || saved) return
    if (refreshedDetail.current) { const matched = refreshedDetail.current === selectionScope; refreshedDetail.current = null; if (matched) return }
    let current = true
    // Keep same-session drafts mounted while refreshing; identity/generation checks below still hide stale scope.
    const reading = verifiedDetail ? Promise.resolve(verifiedDetail) : services.readSessionDetails({ id })
    reading.then(value => {
      if (current) setState(previous => {
        const hold = editing.current && previous?.id === id && previous.generation === sessionGeneration &&
          previous.selectionScope === selectionScope && previous.value && recordScope(previous.value) === recordScope(value)
        return { id, generation: sessionGeneration, selectionScope, value: hold ? previous.value : value, checked: hold ? value : null }
      })
    }).catch(error => { if (current) setState(previous => ({ id, generation: sessionGeneration, selectionScope, error, value: !scopeDenied(error) && previous?.id === id && previous.generation === sessionGeneration && previous.selectionScope === selectionScope ? previous.value : null })) })
    return () => { current = false }
  }, [id, version, sessionGeneration, serverAt, services, attempt, saved, selectionScope, verifiedDetail])
  const detailPending = !state || state.id !== id || state.generation !== sessionGeneration || state.selectionScope !== selectionScope
  const scope = state?.value ? selectionScope + recordScope(state.value) : null
  const beginSave = useReviewLifetime(!scope, scope)
  const detailError = refreshError || (!detailPending && state.error)
  if (detailPending || (state.error && !state.value)) return <>
    {detailError && <FailureFeedback error={detailError} onRecover={() => { setFailedRefresh(null); if (readDetail) void readDetail().catch(() => {}); else setAttempt(n => n + 1) }} reading retained />}
    <SessionDetailsLoading user={user} label={detailError ? 'Waiting for content…' : 'Loading session…'} />
  </>
  const { session, client, trainer } = state.value
  const fullClient = viewScope?.clientProfile ?? data.clients.some(c => c.id === client.id)
  const fullTrainer = trainer && (viewScope?.trainerProfile ?? data.trainers.some(t => t.id === trainer.id))
  const canOpenClient = fullClient || (!viewScope && session.trainerId === user.trainerId &&
    !['completed', 'cancelled'].includes(session.status) && client.status === 'active' &&
    [client.package, ...client.additionalPackages, ...client.packageHistory].some(p => p?.id === session.packageId && p.status === 'active'))

  const canCorrectOutcome = viewScope?.outcomeCorrection ?? (managesOperations(user) || canCoachBooking(user, client, session))
  // Concurrent reads share a refresh only for the same version and authority.
  const refreshConflict = async (preserveDraft = false) => {
    const current = beginSave()
    const key = JSON.stringify([scope, session.version])
    let pending = conflictRead.current
    if (pending?.key !== key) {
      pending = { key, read: readDetail ? readDetail(true) : services.readSessionDetails({ id, revalidate: true }) }
      conflictRead.current = pending
    }
    try {
      const value = await pending.read
      if (!current() || value.session.id !== id || value.session.version < session.version) return null
      if (preserveDraft && recordScope(value) === recordScope(state.value)) return value
      setState(previous => previous?.selectionScope === selectionScope && previous.value?.session.version > value.session.version
        ? previous : { id, generation: sessionGeneration, selectionScope, value })
      return value
    } catch (error) {
      if (current() && scopeDenied(error)) setState({ id, generation: sessionGeneration, selectionScope, error, value: null })
      throw error
    } finally {
      if (conflictRead.current === pending) conflictRead.current = null
    }
  }
  // A handoff can beat the socket wake, even between review and submit.
  // Confirm loss against the detail itself: one denied action or missing
  // recording need not mean a revoked booking. Never replay the operation.
  const checkAccess = async operation => {
    const current = beginSave()
    try { return await operation() }
    catch (error) {
      if (readDetail && user.role === 'trainer' && current() &&
          (error.status === 404 || error.code === 'forbidden')) {
        await refreshConflict(true).catch(() => {})
      }
      throw error
    }
  }
  const beginAcknowledgement = async (signing = false, signal) => {
    const review = expectedVersion => checkAccess(() => services.reviewSessionAcknowledgement({ id, expectedVersion, ...(signing ? { signing: true } : {}) }))
    let viewed, fresh
    try { viewed = await review(session.version) }
    catch (error) {
      if (error.code !== 'VERSION_CONFLICT' || signal?.aborted) throw error
      fresh = await refreshConflict()
      if (!fresh || signal?.aborted || recordScope(fresh) !== recordScope(state.value) ||
          ['date', 'from', 'to'].some(field => session[field] !== fresh.session[field])) return { closed: true }
      if (fresh.session.version === session.version) throw error
      viewed = await review(fresh.session.version)
    }
    if (signal?.aborted) return
    const clientSignature = signing && !viewed.uncertain && viewed.reviewed.signoffs.find(row => row.kind === 'client')
    if (clientSignature) {
      if (!fresh?.session.signoffHistory?.some(row => row.id === clientSignature.id)) await refreshConflict()
      return { closed: true }
    }
    // Participant names can change without advancing the booking version.
    // A detail used to retry a stale version predates the new signing evidence.
    // Verify the participants after the successful review in either path.
    if (!viewed.uncertain) fresh = await refreshConflict()
    if (signal?.aborted) return
    if (!viewed.uncertain && (!fresh || recordScope(fresh) !== recordScope(state.value))) return { closed: true }
    if (fresh && !viewed.uncertain && !sameSigningInputs(state.value, fresh)) {
      throw new Error('Review the updated session before signing because the details changed.')
    }
    setAcknowledgement(viewed)
    return { ...viewed.draft, signoffs: viewed.reviewed.signoffs }
  }
  // Ordinary edits keep their reviewed snapshot. Signature consent cannot
  // move to a different participant, training record or signature history.
  const checked = verifiedDetail ?? state.checked
  const displayChecked = () => setState({ ...state, value: checked, checked: null })
  const retireSigning = acknowledgement && !acknowledgement.uncertain && checked &&
    !sameSigningInputs(state.value, checked) ? () => {
      setAcknowledgement(null)
      displayChecked()
    } : undefined
  // Recording reviews bind the booking version even when a replacement
  // leaves the camera tick unchanged. Expiry can clear it without a version bump.
  const recording = video?.reviewed
  const retireVideo = recording && !video.uncertain && checked && checked.session !== session && (
    checked.session.version > recording.version ||
    (checked.session.version === recording.version &&
      checked.session.exercisePlan.find(item => item.id === recording.exerciseId)?.videoAttached !== Boolean(recording.media))
  ) ? () => {
    setVideo(null)
    editorRead.current = true
    displayChecked()
  } : undefined
  const loadVideo = async (exerciseId, forExport) => {
    const input = { sessionId: id, exerciseId }
    if (forExport !== true) return checkAccess(() => services.sessionService.loadVideo(input))
    try { return await checkAccess(() => services.sessionService.loadVideo({ ...input, forExport, expectedVersion: session.version })) }
    catch (error) {
      if (error.code !== 'VERSION_CONFLICT') throw error
      const fresh = await refreshConflict()
      // A new version retires the entire export and its prepared files. Never
      // substitute a replacement recording into an earlier sharing selection.
      if (!fresh || fresh.session.version === session.version) throw error
      throw new Error('The recording selection changed.', { cause: error })
    }
  }
  const submitSession = async (operation, preserveDraft = false) => {
    let replaced = false
    try {
      return await submitReviewed(() => checkAccess(operation), async () => {
        const latest = await refreshConflict(preserveDraft)
        replaced = latest && recordScope(latest) !== recordScope(state.value)
        if (latest && !preserveDraft) editorRead.current = true
        return latest
      }, 'session')
    } catch (error) {
      if (preserveDraft && error.status === 409) staleReview.current = true
      // A change in assignment or finality remounts the details and retires
      // the dialog's feedback owner along with the obsolete review.
      if (replaced) notify?.({ tone: 'error', message: error.message })
      throw error
    }
  }
  const saveSignoff = async signoff => {
    try {
      const result = await submitSession(() => services.sessionService.signoff({ sessionId: id, reviewed: acknowledgement.reviewed, signoff }))
      onChangeSaved?.('Client signature saved.')
      setSaved('signature')
      return result
    } catch (error) {
      setAcknowledgement(current => rejectedReview(error) ? null : ({ ...current, uncertain: uncertainSave(error) }))
      throw error
    }
  }
  const saveAcknowledgement = async draft => {
    try {
      const result = await submitSession(() => services.sessionService.acknowledge({ sessionId: id, reviewed: acknowledgement.reviewed, acknowledgement: draft }))
      onChangeSaved?.(acknowledgement?.uncertain ? 'Original session acknowledgement confirmed.' : completionNotice(draft.method, acknowledgement.reviewed.previousMethod))
      setSaved('portal')
      return result
    } catch (error) {
      setAcknowledgement(current => rejectedReview(error) ? null : ({ ...current, uncertain: uncertainSave(error) }))
      throw error
    }
  }
  // Bind each confirmation to the version visible to the editor. A review failure
  // happens before submission and must never turn into an uncertain write.
  const verified = async (previous, review) => {
    if (previous?.uncertain) return previous
    const current = beginSave()
    let result
    const refreshDraft = async () => {
      staleReview.current = true
      const next = await refreshConflict(true)
      return next && recordScope(next) === recordScope(state.value) ? next.session : null
    }
    try { result = await reviewSession({ session, review: input => checkAccess(() => review(input)), refresh: refreshDraft, current }) } catch (error) {
      if (current() && error.status === 409) staleReview.current = true
      throw error
    }
    if (!current()) throw new Error('This session is no longer open.')
    if (result.uncertain) throw new Error('Reopen this session to review your pending change.')
    return result
  }
  const saveSection = async (value, setValue, submit, notice) => {
    try {
      const result = await submitSession(submit, true)
      setValue(null)
      // Release the edit guard after the write but hold its inline button through
      // refresh. A read failure must never offer a second submission.
      await new Promise(finish => setSaved({ finish, notice, messageId: result?.messageId }))
      return result
    } catch (error) {
      setValue(uncertainSave(error) ? { ...value, uncertain: true } : null)
      throw error
    }
  }
  const saveSummary = async draft => {
    const view = await verified(summary, services.reviewSessionSummary)
    return saveSection({ ...view, summary: draft }, setSummary,
      () => services.sessionService.saveClientSummary({ sessionId: id, reviewed: view.reviewed, summary: draft, ...(view.uncertain && { retryOnly: true }) }),
      view.uncertain ? 'Original client summary confirmed.' : 'Client-facing summary saved.')
  }
  const saveOutcome = async draft => {
    const view = await verified(outcome, services.reviewSessionOutcome)
    // This editor changes comments only. Never turn prescribed values into measurements.
    const payload = view.uncertain ? view.payload : { ...draft, exerciseResults: view.reviewed.rows
      .filter(row => row.loadKg !== null)
      .map(({ id, name, loadKg, reps, sets }) => ({ id, name, loadKg, reps, sets })) }
    return saveSection({ ...view, payload }, setOutcome,
      () => services.sessionService.saveOutcome({ sessionId: id, reviewed: view.reviewed, outcome: payload, ...(view.uncertain && { retryOnly: true }) }),
      view.uncertain ? 'Original personal notes confirmed.' : 'Personal notes saved.')
  }
  const savePlan = async items => {
    const view = await verified(plan, services.reviewSessionPlan)
    return saveSection({ ...view, items }, setPlan,
      () => services.sessionService.saveExercisePlan({ sessionId: id, reviewed: view.reviewed, items, ...(view.uncertain && { retryOnly: true }) }),
      planNotification(view.reviewed.items ?? session.exercisePlan, items))
  }
  const previewPreviousPlan = async () => {
    const read = () => checkAccess(() => services.sessionService.previousPlanFor({ sessionId: id }))
    const viewed = await read()
    if (viewed.uncertain || viewed.target.version === session.version) return viewed
    // Opening and cancelling a copy must not move the inline draft onto a
    // newer plan. The user has not reviewed those changes.
    const latest = await refreshConflict(true)
    if (!latest || recordScope(latest) !== recordScope(state.value)) throw new Error('The session is no longer available for copying.')
    if (!sameSessionInputs(session, latest.session, sessionReviewFields(session, 'exercise'))) {
      staleReview.current = true
      throw new Error(changedSessionNotice)
    }
    const next = await read()
    if (next.target.version !== latest.session.version) throw new Error('Open Previous Plan again to review the changed plan.')
    return next
  }
  const copyPreviousPlan = async viewed => {
    const result = await submitSession(() => services.sessionService.copyPreviousPlan({ sessionId: id, reviewed: viewed.target, copySource: viewed.source, ...(viewed.uncertain && { retryOnly: true }) }))
    onChangeSaved?.(planNotification(viewed.target.items ?? session.exercisePlan, result?.items ?? [], { copied: true }))
    setSaved('portal')
    return result
  }
  const reviewRequest = kind => verified(null, input => services.reviewSessionChange({ ...input, kind }))
  const loadTrainers = () => managesOperations(user) ? verified(null, services.reviewSessionBooking) : reviewRequest('trainer')
  const retainedBooking = managesOperations(user) && booking?.reviewed.id === id ? booking : null
  const saveDetails = async (patch, choices) => {
    const view = choices && !retainedBooking ? choices : await verified(retainedBooking, services.reviewSessionBooking)
    return saveSection({ ...view, draft: patch }, setBooking,
      () => services.sessionService.updateDetails({ sessionId: id, reviewed: view.reviewed, patch, ...(view.uncertain && { retryOnly: true }) }), 'Session updated.')
  }
  const previewPostponement = async signal => {
    const viewed = await checkAccess(() => services.sessionService.previewPostponement({ sessionId: id, expectedVersion: session.version }))
    if (signal?.aborted) return
    setPostponement(viewed)
    return viewed
  }
  const postpone = async (expected, requestKey) => {
    const result = await submitSession(() => services.sessionService.postpone({ sessionId: id, expected, requestKey, reviewed: postponement.reviewed }))
    const message = postponement.uncertain && result.session?.version < session.version
      ? 'The earlier postponement was confirmed and the current booking is unchanged.'
      : result.outcome === 'requested' ? 'Postponement submitted for approval.' : 'Session postponed.'
    // The refreshed booking scope can remount this route; the shared notice survives it.
    if (onChangeSaved) onChangeSaved(message, result.messageId)
    else setPostponementNotice(message)
    setSaved('portal')
    return result
  }
  const requestChange = async (kind, patch, reviewed) => {
    const input = { sessionId: id, reviewed, ...(kind === 'time' ? { patch } : { replacementTrainerId: patch }) }
    const result = await submitSession(() => services.sessionService[kind === 'time' ? 'requestTimeChange' : 'requestTrainerChange'](input), true)
    const message = result.outcome === 'requested' ? 'Session change submitted for approval.' : 'Session updated.'
    if (onChangeSaved) onChangeSaved(message, result.messageId)
    else setChangeNotice(message)
    setSaved('portal')
    return result
  }
  const beginVideo = async (exerciseId, signal) => {
    const review = expectedVersion => checkAccess(() => services.reviewSessionMedia({ sessionId: id, exerciseId, expectedVersion }))
    let viewed, freshItem
    try {
      viewed = await review(session.version)
    } catch (error) {
      // Only retry a read on opening. Never replay a mutation or replace an upload.
      if (error.code !== 'VERSION_CONFLICT' || signal.aborted) throw error
      const value = await refreshConflict()
      if (signal.aborted || !value) return
      if (value.session.version <= session.version) throw error
      freshItem = value.session.exercisePlan.find(item => item.id === exerciseId)
      if (!freshItem || recordScope(value) !== recordScope(state.value)) return { closed: true }
      viewed = await review(value.session.version)
    }
    if (signal.aborted) return
    setVideo(viewed)
    return { item: freshItem, media: viewed.reviewed.media, candidate: viewed.candidate, remove: viewed.remove }
  }
  // The write receipt is durable. Keep the dialog open until its camera row is ready.
  // A failed read must never repeat an upload, removal or original-request recovery.
  const confirmMedia = async (receipt, current) => {
    if (!receipt || !current()) return receipt
    let value
    try {
      value = await readAfterSave(async force => {
        const latest = await (readDetail ? readDetail(true) : services.readSessionDetails({ id, ...(force && { revalidate: true }) }))
        const row = latest.session.exercisePlan.find(item => item.id === receipt.exerciseId)
        if (latest.session.id !== id || latest.session.version < receipt.version ||
            (latest.session.version === receipt.version && row?.videoAttached !== Boolean(receipt.media))) {
          throw new Error('Recording status is out of date.')
        }
        return latest
      }, current)
    } catch {
      if (current()) setVideo({ receipt, uncertain: true })
      throw new Error('Your change was saved, but the recording status is unavailable.')
    }
    if (!current()) return receipt
    const row = value.session.exercisePlan.find(item => item.id === receipt.exerciseId)
    if (row?.videoAttached !== Boolean(receipt.media)) onChangeSaved?.('Showing the latest session because the recording changed again.')
    staleReview.current = false
    editorRead.current = true
    editing.current = false
    setState({ id, generation: sessionGeneration, selectionScope, value })
    setVideo(null)
    return receipt
  }
  const changeVideo = async (exerciseId, upload) => {
    const current = beginSave()
    const input = { sessionId: id, exerciseId, reviewed: video.reviewed }
    let receipt
    try {
      receipt = await submitSession(() => upload ? services.sessionService.saveVideo({ ...input, ...upload })
        : services.sessionService.removeVideo(input))
    } catch (error) {
      // Session checks and file reads can fail before the service retains an upload.
      if (current()) setVideo(previous => rejectedReview(error) ? null : ({ ...previous, uncertain: Boolean(error.commandPending) }))
      throw error
    }
    return confirmMedia(receipt, current)
  }
  const recoverVideo = async exerciseId => {
    const current = beginSave()
    if (video?.receipt) return confirmMedia(video.receipt, current)
    let result
    try {
      result = await submitSession(() => services.resumeSessionMedia({ sessionId: id, exerciseId }))
    } catch (error) {
      if (current() && (error.code === 'SAVE_EXPIRED' || (!error.commandPending && error.status >= 400 && error.status < 500 && error.code !== 'MEDIA_MISSING'))) {
        setVideo(previous => rejectedReview(error) ? null : ({ ...previous, uncertain: false }))
      }
      throw error
    }
    return confirmMedia(result, current)
  }
  return <ConfirmationRefreshing value={Boolean(saved && !refreshError)}>
    <SessionDetailsPage checkedSession={checked?.session} onRetireVideo={retireVideo} onRetirePostponement={displayChecked}
      committed={Boolean(saved?.finish)} onInlineEditorClosed={inlineEditorClosed} key={recordScope(state.value)} videoWorkflows={Boolean(snapshot.capabilities?.sessionMediaWorkflows && !saved)} videoUncertain={Boolean(video?.uncertain)} onBeginVideo={beginVideo} onLoadVideo={loadVideo} onSaveVideo={(exerciseId, file, metadata) => changeVideo(exerciseId, { file, metadata })} onRemoveVideo={exerciseId => changeVideo(exerciseId)} onRecoverVideo={recoverVideo} summaryExportEnabled={Boolean(snapshot.capabilities?.sessionSummaryWrites && canCorrectOutcome && (managesOperations(user) || session.trainerId === user.trainerId) && !saved)} acknowledgementEditable={Boolean(snapshot.capabilities?.sessionAcknowledgementWrites && canCorrectOutcome && !saved)} acknowledgementUncertain={Boolean(acknowledgement?.uncertain)} onBeginAcknowledgement={beginAcknowledgement} onRetireSigning={retireSigning} onAcknowledge={saveAcknowledgement} onSaveSignoff={saveSignoff} summaryEditable={Boolean(snapshot.capabilities?.sessionSummaryWrites && canCorrectOutcome && !saved)} summaryRecovery={summary?.summary} onSaveClientSummary={saveSummary} outcomeEditable={Boolean(snapshot.capabilities?.sessionOutcomeWrites && canCorrectOutcome && !saved)} outcomeRecovery={outcome?.payload} onSaveOutcome={saveOutcome} onPreviewPreviousPlan={previewPreviousPlan} onCopyPreviousPlan={copyPreviousPlan} readOnly planEditable={Boolean(snapshot.capabilities?.sessionPlanWrites && !saved)} planRecovery={plan?.items} requestRecovery={retained?.change} onSavePlan={savePlan} requestEditable={Boolean(snapshot.capabilities?.sessionChangeWrites && !saved)} onBeginRequest={reviewRequest} onRequestTimeChange={(patch, reviewed) => requestChange('time', patch, reviewed)} onRequestTrainerChange={(id, reviewed) => requestChange('trainer', id, reviewed)} postponementEditable={Boolean(snapshot.capabilities?.sessionPostponementWrites && !saved)} onPreviewPostponement={previewPostponement} onPostpone={postpone} bookingEditable={Boolean(snapshot.capabilities?.sessionBookingWrites && !saved)} bookingUncertain={Boolean(retainedBooking)} bookingRecovery={retainedBooking?.draft} onLoadTrainers={loadTrainers} onSaveDetails={saveDetails} today={today} policy={policy} user={user} session={session} client={client} trainer={trainer}
    exerciseCatalog={data.exerciseLibrary}
    trainers={data.sessionTrainers ?? data.trainers} messages={data.messages ?? []}
    onOpenClient={canOpenClient ? () => openClient(client.id) : undefined}
    onOpenTrainer={fullTrainer ? () => navigate(managesOperations(user) ? `trainers/${trainer.id}` : 'my-profile') : undefined} />
    {state.error && <FailureFeedback error={state.error} onRecover={() => setAttempt(n => n + 1)} reading retained />}

    {refreshError && <FailureFeedback error={refreshError} />}
    {refreshError && <FailureFeedback error={refreshError} onRecover={() => setFailedRefresh(null)} reading retained />}
    {changeNotice && <p role="status">{changeNotice}</p>}
    {postponementNotice && <p role="status">{postponementNotice}</p>}

  </ConfirmationRefreshing>
}
