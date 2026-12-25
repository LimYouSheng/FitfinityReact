import { validStaffEmail } from '../../app/contact.js'
import { useContext, useEffect, useRef, useState } from 'react'
import { PortalData } from '../../hooks/usePortalData.js'
import useReviewLifetime from '../../hooks/useReviewLifetime.js'
import BusyLabel from '../../components/BusyLabel.jsx'
import ConfirmDialog from '../../components/ConfirmDialog.jsx'
import EmailChangeFields from '../../components/EmailChangeFields.jsx'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import StaffEmailVerification, { EmailPencil } from './StaffEmailVerification.jsx'

/** Managers and account holders review the same address pair. The server owns send and approval. */
export default function ProfileEmailEditor({
  trainer, auth, onRequest, onCompleted, onStaleProfile, onEdit, onClose, editing, disabled, recordLoading = false, saveDisabled = false,
  accountRole, self = false, canCorrect = false, cachedChange, requiresApproval = false, managed = true,
}) {
  // Background checks pause submission. Only leaving this account retires the review.
  const beginReview = useReviewLifetime(false, trainer.id)
  const services = useContext(PortalData)?.services
  const peek = services?.peekRead
  const managedAdmin = !self && accountRole === 'Admin'
  const key = managedAdmin ? null : self ? 'ownEmail' : `details/trainers/${trainer.id}/email-change`
  const cached = key && !recordLoading && peek?.({ key })
  const [pending, setPending] = useState(() => cached ? cached.value : cachedChange)
  const [loading, setLoading] = useState(() => !cached && cachedChange === undefined)
  const [readError, setReadError] = useState(null)
  const [revision, setRevision] = useState(0)
  const [email, setEmail] = useState('')
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [uncertain, setUncertain] = useState(false)
  const [correcting, setCorrecting] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const review = useRef(null)
  const active = useRef(false)
  useEffect(() => {
    if (recordLoading) return
    if (!revision && cachedChange !== undefined) {
      // A bound account snapshot can overtake the editor's first status request.
      setPending(cachedChange)
      setLoading(false)
      setReadError(null)
      setSubmitted(false)
      return
    }
    let current = true
    setReadError(null)
    setLoading(Boolean(revision) || !key || !peek?.({ key }))
    const read = fresh => managedAdmin ? auth.pendingManagedAdminEmailChange({ id: trainer.id })
      : self ? auth.pendingEmailChange({ fresh }) : auth.pendingTrainerEmailChange({ id: trainer.id, ...(fresh ? { fresh } : {}) })
    read(Boolean(revision)).catch(reason => {
      if (current && (reason.code === 'READ_SUPERSEDED' || reason.code === 'NETWORK_ERROR' || reason.status >= 500)) return read(true)
      throw reason
    }).then(value => { if (current) { setPending(value); setSubmitted(false) } })
      .catch(reason => { if (current) setReadError(reason.message) })
      .finally(() => { if (current) setLoading(false) })
    return () => { current = false }
  }, [auth, trainer.id, revision, recordLoading, peek, key, self, cachedChange, managedAdmin])
  const retry = () => { setReadError(null); setLoading(true); setPending(null); setRevision(value => value + 1) }
  const begin = change => {
    if (readError) retry()
    const resource = managedAdmin ? 'adminEmail' : accountRole === 'Owner' ? 'ownerEmail' : accountRole === 'Admin' ? 'personalAdminEmail' : 'trainerEmail'
    const original = services?.peekRecovery?.({ resource, id: trainer.id })
    setCorrecting(Boolean(change || original?.supersedes))
    review.current = { version: original?.expectedVersion ?? trainer.version, supersedes: original?.supersedes ?? change?.id, isCurrent: beginReview() }
    setError(null); setEmail(original?.email ?? change?.email ?? ''); setUncertain(Boolean(original)); onEdit()
  }
  const reviewAddress = event => {
    event.preventDefault()
    if (active.current || saveDisabled || recordLoading) return
    if (uncertain) return submit()
    if (!validStaffEmail(email)) { setError(new Error('Enter a valid email address.')); return }
    if (review.current.needsReview) {
      review.current = { version: trainer.version, supersedes: correcting ? pending?.id : undefined, isCurrent: beginReview() }
    }
    setConfirming(true)
  }
  const submit = async () => {
    if (active.current || !review.current?.isCurrent() || saveDisabled || recordLoading) return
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
        review.current.needsReview = true
        setUncertain(false); setCorrecting(false)
        setError(reason.code === 'EMAIL_CHANGE_PENDING' ? reason.message : 'The profile changed. Review the current email before continuing.')
        retry()
        if (reason.code === 'state_conflict') {
          try { await onStaleProfile?.() }
          catch { setError('The latest profile is unavailable. Check your connection and try again.') }
        }
      } else if (reason.code === 'APPROVAL_PENDING') {
        setSubmitted(true); setPending({ email: address, state: 'requested' }); setUncertain(false); setCorrecting(false)
      } else {
        setError(reason.message); setUncertain(reason.commandPending ?? (!reason.status || reason.status >= 500))
      }
    } finally { active.current = false; setBusy(false); setConfirming(false) }
  }
  const currentEmail = pending?.state === 'completed' ? pending.email : trainer.email
  const waiting = pending && !['completed', 'superseded'].includes(pending.state) && pending.email !== currentEmail
  const close = () => { setCorrecting(false); setError(null); onClose() }
  const cancel = async () => {
    if (!waiting || !pending.id) { close(); return }
    if (active.current || saveDisabled || recordLoading) return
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
  const cancelButton = <button data-action-size="form" type="button" className="secondary-button profile-email-action" disabled={busy || uncertain || (waiting && saveDisabled)} onClick={cancel}>{busy && !confirming && !uncertain ? <BusyLabel>Cancelling</BusyLabel> : 'Cancel'}</button>
  if (recordLoading || loading || readError) return <>
    <div><span>Current email</span><strong>{currentEmail}</strong></div>
    {(recordLoading || loading) && <div>Email change<LoadingIndicator label="Loading email change…" /></div>}
    <button type="button" className="secondary-button" onClick={close}>Close</button>
    {readError && <FailureFeedback error={readError} onRecover={retry} reading retained />}
  </>
  if (waiting && !correcting) return <>
    <StaffEmailVerification key={pending.id ?? pending.email} auth={auth} disabled={saveDisabled || busy} currentEmail={currentEmail} initialChange={pending} managed={managed} holderOnly={!managed && !self} awaitingApproval={submitted}
      onReplaced={() => { close(); retry() }} onCorrect={canCorrect ? begin : undefined} onCancel={cancel} cancelling={busy}
      onCompleted={async value => { if (value) setPending(value); close(); await onCompleted?.() }}
    />
    {error && <FailureFeedback error={error} />}
  </>
  return <>
    <form autoComplete="off" className="email-change-form" onSubmit={reviewAddress} noValidate>
      <div><span>Current email</span><strong>{trainer.email}</strong></div>
      <div><div className="mail-label"><span>New email</span>{cancelButton}</div><EmailChangeFields label={accountRole ? `New ${accountRole} login email` : 'New trainer login email'} email={email} disabled={busy || uncertain} onChange={event => { setEmail(event.target.value); setError(null) }} action={
        <button className="secondary-button email-verify-arrow" aria-label={requiresApproval ? 'Request approval' : 'Send code'} disabled={busy || saveDisabled || recordLoading} type="submit">{busy && !confirming ? <BusyLabel /> : <svg width="21" height="21" strokeWidth="1.8" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" viewBox="0 0 24 24"><path d="M4 12h16m-7-7 7 7-7 7"/></svg>}</button>
      } /></div>
      {error && <FailureFeedback error={error} />}
    </form>
    <ConfirmDialog open={confirming} title={requiresApproval ? 'Request approval?' : 'Change login email?'} confirmLabel={requiresApproval ? 'Submit' : 'Confirm'} busyLabel={busy ? (requiresApproval ? 'Submitting' : 'Sending') : null} cancelDisabled={busy} confirmDisabled={saveDisabled} onCancel={() => setConfirming(false)} onConfirm={submit}>
      {!managed ? <p>The Trainer must request and verify the code in My Profile. {requiresApproval && 'Owner approval is required first.'}</p> : <p>{requiresApproval ? 'The Owner must approve this change before a code is sent to ' : 'A verification code will be sent to '}<strong>{email.trim().toLowerCase()}</strong>.</p>}
      {!requiresApproval && <p>{self ? 'After verification, sign in again with your new email.' : `The ${accountRole ?? 'Trainer'}’s current email stays active until verification.`}</p>}
    </ConfirmDialog>
  </>
}
