import { unavailableReview, unsavedEdits } from '../../app/rejectedReview.js'
import { validStaffEmail } from '../../app/contact.js'
import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { PortalData } from '../../hooks/usePortalData.js'
import { useConfirmationCheck } from '../../hooks/useDialogReturn.js'
import { useAccountCheck } from '../../hooks/useReadRetention.js'
import useReviewLifetime from '../../hooks/useReviewLifetime.js'
import BusyLabel from '../../components/BusyLabel.jsx'
import ConfirmDialog from '../../components/ConfirmDialog.jsx'
import EmailChangeFields from '../../components/EmailChangeFields.jsx'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import StaffEmailVerification, { EmailPencil } from './StaffEmailVerification.jsx'

const interruptedRead = reason => reason && (reason.code === 'READ_SUPERSEDED' || reason.code === 'NETWORK_ERROR' || reason.status >= 500)

/** Managers and account holders review the same address pair. The server owns send and approval. */
export default function ProfileEmailEditor({
  trainer, auth, onRequest, onCompleted, onStaleProfile, onEdit, onClose, editing, disabled, recordLoading = false, saveDisabled = false,
  editable = true, onDirtyChange, accountRole, self = false, canCorrect = false, cachedChange, requiresApproval = false, managed = true,
}) {
  // Background checks pause submission. Only leaving this account retires the review.
  const beginReview = useReviewLifetime(false, trainer.id)
  const services = useContext(PortalData)?.services
  const peek = services?.peekRead
  const managedAdmin = !self && accountRole === 'Admin'
  const key = managedAdmin ? null : self ? 'ownEmail' : `details/trainers/${trainer.id}/email-change`
  const { check, pending: checkingChange, setChecked } = useAccountCheck(key, cachedChange !== undefined)
  const cached = key && !recordLoading && peek?.({ key })
  const [pending, setPending] = useState(() => cached ? cached.value : cachedChange)
  const [loading, setLoading] = useState(() => !cached && cachedChange === undefined)
  const [readError, setReadError] = useState(null)
  const [rejectedVersion, setRejectedVersion] = useState(null)
  const [checkingProfile, setCheckingProfile] = useState(false)
  // Bypass only the account snapshot that prompted this retry. A later
  // checked reservation can settle the review without hiding its fields.
  const [retryFor, setRetryFor] = useState(null)
  if (retryFor && retryFor.snapshot !== cachedChange) setRetryFor(null)
  const [initialEmail, setInitialEmail] = useState('')
  const [email, setEmail] = useState('')
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const [confirmation, setConfirmation] = useState(null)
  const decision = JSON.stringify([accountRole, trainer.id, trainer.version, trainer.email, trainer.status, pending?.id, pending?.state])
  const confirming = confirmation !== null
  const stale = confirming && !busy && confirmation !== decision
  const [uncertain, setUncertain] = useState(false)
  const [correcting, setCorrecting] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const review = useRef(null)
  const active = useRef(false)
  useLayoutEffect(() => {
    // A correction belongs to the address that was visible when it began.
    // Show a replacement or in-flight request before any action can target it.
    const replaced = correcting && !uncertain && !busy && !loading && !readError &&
      (review.current?.supersedes !== pending?.id || ['sending', 'verifying'].includes(pending?.state))
    if ((!stale && !replaced) || active.current) return
    setConfirmation(null)
    review.current.needsReview = true
    if (replaced || review.current.supersedes !== pending?.id) setCorrecting(false)
    setError(unsavedEdits('The profile changed', 'review the current email before continuing'))
  }, [stale, pending?.id, pending?.state, correcting, uncertain, busy, loading, readError])
  useLayoutEffect(() => {
    if (!editable) {
      // The old read was retired. It can no longer release the editor.
      setLoading(false)
      setReadError(null)
      return
    }
    if (recordLoading) return
    if (!retryFor && cachedChange !== undefined) {
      // A bound account snapshot can overtake the editor's first status request.
      setPending(cachedChange)
      setLoading(false)
      setReadError(null)
      setSubmitted(false)
      return
    }
    let current = true
    setReadError(null)
    setLoading(Boolean(retryFor) || !key || !peek?.({ key }))
    const read = fresh => managedAdmin ? auth.pendingManagedAdminEmailChange({ id: trainer.id })
      : self ? auth.pendingEmailChange({ fresh }) : auth.pendingTrainerEmailChange({ id: trainer.id, ...(fresh ? { fresh } : {}) })
    read(Boolean(retryFor || check)).catch(reason => {
      if (current && interruptedRead(reason)) return read(true)
      throw reason
    }).then(value => {
      if (!current) return
      setChecked(check)
      if (!active.current) { setPending(value); setSubmitted(false) }
    }).catch(reason => { if (current) setReadError(reason) })
      .finally(() => { if (current) setLoading(false) })
    return () => { current = false }
  }, [auth, trainer.id, retryFor, recordLoading, editable, peek, key, self, cachedChange, managedAdmin, check, setChecked])
  const retry = () => { setReadError(null); setLoading(true); setPending(null); setRetryFor({ snapshot: cachedChange }) }
  const begin = change => {
    if (readError) retry()
    const resource = managedAdmin ? 'adminEmail' : accountRole === 'Owner' ? 'ownerEmail' : accountRole === 'Admin' ? 'personalAdminEmail' : 'trainerEmail'
    const original = services?.peekRecovery?.({ resource, id: trainer.id })
    setRejectedVersion(null)
    setCorrecting(Boolean(change || original?.supersedes))
    review.current = { version: original?.expectedVersion ?? trainer.version, supersedes: original?.supersedes ?? change?.id, isCurrent: beginReview() }
    setInitialEmail(change?.email ?? '')
    setError(null); setEmail(original?.email ?? change?.email ?? ''); setUncertain(Boolean(original)); onEdit()
  }
  const refreshRejectedProfile = async () => {
    const proposal = review.current
    proposal.needsProfile = true
    setCheckingProfile(true)
    try {
      const latest = await onStaleProfile?.()
      proposal.needsProfile = latest === null
    } catch { /* A later Send can recheck the profile, never submit the rejected version. */ }
    finally {
      setCheckingProfile(false)
      if (proposal === review.current && proposal.isCurrent()) {
        setError(proposal.needsProfile ? unavailableReview('profile') : unsavedEdits('The profile changed', 'review the current email before continuing'))
      }
    }
  }
  // A rejected address stays in its original form until both fresh reads finish.
  const reviewing = checkingProfile || (rejectedVersion != null && (loading || interruptedRead(readError)))
  const checkingAccess = useConfirmationCheck(editing && !busy && !confirming)
  // Once editing access is withdrawn, the reservation read is no longer
  // available. Only an already open confirmation may still reach the API.
  const paused = checkingAccess || saveDisabled || recordLoading ||
    (editable ? checkingChange || loading || Boolean(readError) : !confirming)
  const reviewAddress = event => {
    event.preventDefault()
    if (!editable || active.current || paused || reviewing) return
    if (uncertain) return submit()
    if (!validStaffEmail(email)) { setError(new Error('Enter a valid email address.')); return }
    if (review.current?.needsProfile || (rejectedVersion != null && trainer.version <= rejectedVersion)) return refreshRejectedProfile()
    if (!review.current || review.current.needsReview) {
      setRejectedVersion(null)
      review.current = { version: trainer.version, supersedes: correcting ? pending?.id : undefined, isCurrent: beginReview() }
    }
    setConfirmation(decision)
  }
  const submit = async () => {
    if (active.current || stale || !review.current?.isCurrent() || paused) return
    active.current = true
    setBusy(true); setError(null)
    const { version, supersedes } = review.current
    const address = email.trim().toLowerCase()
    try {
      const value = await onRequest({ email: address, ...(supersedes ? { supersedes } : {}) }, version, ...(uncertain ? [true] : []))
      if (!review.current.isCurrent()) return
      setPending(value); setUncertain(false); setCorrecting(false); setSubmitted(false)
      if (value.state === 'completed' || value.state === 'superseded') {
        close()
        if (value.state === 'superseded') retry()
        // The receipt establishes the outcome even if the subsequent read fails.
        const refresh = value.state === 'completed' ? onCompleted : onStaleProfile
        try { await refresh?.() } catch { retry() }
      }
    } catch (reason) {
      if (!review.current.isCurrent()) return
      if (['state_conflict', 'EMAIL_CHANGE_PENDING', 'EMAIL_CHANGE_SUPERSEDED'].includes(reason.code)) {
        // Re-read the authorised reservation only. Never resend or correct a different request.
        setConfirmation(null)
        review.current.needsReview = true
        setUncertain(false); setCorrecting(false)
        retry()
        if (reason.code === 'state_conflict') {
          setRejectedVersion(version)
          await refreshRejectedProfile()
        } else setError(reason.code === 'EMAIL_CHANGE_PENDING' ? reason.message : 'Review the current email before continuing.')
      } else if (reason.code === 'APPROVAL_PENDING') {
        setSubmitted(true); setPending({ email: address, state: 'requested' }); setUncertain(false); setCorrecting(false)
      } else {
        setError(reason.message); setUncertain(reason.commandPending ?? (!reason.status || reason.status >= 500))
      }
    } finally { active.current = false; setBusy(false); setConfirmation(null) }
  }
  const currentEmail = pending?.state === 'completed' ? pending.email : trainer.email
  const waiting = pending && !['completed', 'superseded'].includes(pending.state) && pending.email !== currentEmail
  const dirty = editing && (uncertain || ((!waiting || correcting) && email !== initialEmail))
  useEffect(() => {
    onDirtyChange?.(dirty)
    return () => onDirtyChange?.(false)
  }, [dirty, onDirtyChange])
  const close = () => { setCorrecting(false); setError(null); onClose() }
  const cancel = async () => {
    if (!editable || !waiting || !pending.id) { close(); return }
    if (active.current || paused) return
    active.current = true
    setBusy(true); setError(null)
    try {
      await auth.cancelEmailChange({ id: pending.id })
      setPending(null); setSubmitted(false); close()
    } catch (reason) {
      if (reason.code === 'EMAIL_CHANGE_SUPERSEDED') { close(); retry() }
      else setError(reason.message)
    } finally { active.current = false; setBusy(false) }
  }
  if (!editing) return <>
    <strong>{recordLoading ? <LoadingIndicator label="Loading email…" /> : currentEmail}</strong>
    <EmailPencil disabled={disabled || recordLoading || trainer.status === 'inactive'} onClick={() => begin()} />
  </>
  const cancelButton = <button data-action-size="form" type="button" className="secondary-button profile-email-action" disabled={busy || checkingProfile || loading || uncertain || (waiting && editable && paused)} onClick={cancel}>{busy && !reviewing && !confirming && !uncertain ? <BusyLabel>Cancelling</BusyLabel> : 'Cancel'}</button>
  // Cancelling a returning review must reveal the same email fields, even
  // if its status request is still outstanding or failed.
  const retainEditor = confirming || (checkingChange && pending !== undefined)
  if (!retainEditor && (recordLoading || (!reviewing && (loading || readError)))) return <>
    <div><span>Current email</span><strong>{currentEmail}</strong></div>
    {(recordLoading || checkingProfile || loading) && <div>Email change<LoadingIndicator label="Loading email change…" /></div>}
    <button type="button" className="secondary-button" onClick={close}>Close</button>
    {readError && <FailureFeedback error={readError} onRecover={retry} reading retained />}
  </>
  if (!editable && waiting && !correcting && !reviewing) return <>{cancelButton}</>
  if (waiting && !correcting && !reviewing) return <>
    <StaffEmailVerification key={pending.id ?? pending.email} auth={auth} disabled={paused || busy} currentEmail={currentEmail} initialChange={pending} managed={managed} holderOnly={!managed && !self} awaitingApproval={submitted}
      onReplaced={() => { close(); retry() }} onCorrect={canCorrect ? begin : undefined} onCancel={cancel} cancelling={busy}
      onCompleted={async value => { if (value) setPending(value); close(); await onCompleted?.() }}
    />
    {error && <FailureFeedback error={error} />}
  </>
  return <>
    <form autoComplete="off" className="email-change-form" onSubmit={reviewAddress} noValidate>
      <div><span>Current email</span><strong>{trainer.email}</strong></div>
      <div><div className="mail-label"><span>New email</span>{cancelButton}</div><EmailChangeFields label={accountRole ? `New ${accountRole} login email` : 'New trainer login email'} email={email} disabled={!editable || busy || reviewing || uncertain} onChange={event => { setEmail(event.target.value); setError(null) }} action={
        editable && <button className="secondary-button email-verify-arrow" aria-label={requiresApproval ? 'Request approval' : 'Send code'} disabled={busy || reviewing || paused} type="submit">{busy && !reviewing && !confirming ? <BusyLabel /> : <svg width="21" height="21" strokeWidth="1.8" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" viewBox="0 0 24 24"><path d="M4 12h16m-7-7 7 7-7 7"/></svg>}</button>
      } /></div>
      {!confirming && readError && <FailureFeedback error={readError} onRecover={retry} reading retained />}
      {error && !loading && !checkingProfile && <FailureFeedback error={readError ? unavailableReview('profile') : error} />}
    </form>
    <ConfirmDialog open={confirming && !stale} title={requiresApproval ? 'Request approval?' : 'Change login email?'} confirmLabel={requiresApproval ? 'Submit' : 'Confirm'} busyLabel={busy ? (requiresApproval ? 'Submitting' : 'Sending') : null} cancelDisabled={busy} confirmDisabled={paused} onCancel={() => setConfirmation(null)} onConfirm={submit}>
      {!managed ? <p>The Trainer must request and verify the code in My Profile. {requiresApproval && 'Owner approval is required first.'}</p> : <p>{requiresApproval ? 'The Owner must approve this change before a code is sent to ' : 'A verification code will be sent to '}<strong>{email.trim().toLowerCase()}</strong>.</p>}
      {!requiresApproval && <p>{self ? 'After verification, sign in again with your new email.' : `The ${accountRole ?? 'Trainer'}’s current email stays active until verification.`}</p>}
    </ConfirmDialog>
  </>
}
