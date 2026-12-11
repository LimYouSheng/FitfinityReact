import BusyLabel from '../../components/BusyLabel.jsx'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import ControlIcon from '../../components/ControlIcon.jsx'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import { useContext, useEffect, useRef, useState } from 'react'
import { PortalData } from '../../hooks/usePortalData.js'
import { useActionConfirmation } from '../../components/ActionConfirmationProvider.jsx'
import EmailChangeFields from '../../components/EmailChangeFields.jsx'
import useReviewLifetime from '../../hooks/useReviewLifetime.js'

export default function TrainerEmailEditor({ trainer, auth, onRequest, canCorrect = false, editing, disabled, onEdit, onClose, recordLoading = false, saveDisabled = false }) {
  const confirm = useActionConfirmation()
  const beginReview = useReviewLifetime(saveDisabled || recordLoading, trainer.id)
  const peekRead = useContext(PortalData)?.services?.peekRead
  const retained = !recordLoading && peekRead?.({ key: `details/trainers/${trainer.id}/email-change` })
  const [pending, setPending] = useState(() => retained?.value ?? null)
  const [loading, setLoading] = useState(() => !retained)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [uncertain, setUncertain] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const version = useRef(null)
  const correction = useRef(null)
  useEffect(() => {
    if (recordLoading) return
    let current = true
    setLoading(!peekRead?.({ key: `details/trainers/${trainer.id}/email-change` }))
    setError('')
    setSubmitted(false)
    auth.pendingTrainerEmailChange({ id: trainer.id }).then(value => { if (current) setPending(value) })
      .catch(reason => { if (current) setError(reason.message) })
      .finally(() => { if (current) setLoading(false) })
    return () => { current = false }
  }, [auth, trainer.id, attempt, recordLoading, peekRead])
  const submit = async event => {
    event.preventDefault()
    if (busy || saveDisabled || recordLoading) return
    const isCurrent = beginReview()
    if (!uncertain && !await confirm({ title: correction.current ? 'Correct the pending email?' : 'Request an email change?', message: 'The trainer must open Messages and request a code for the new address. The current login and recovery email stays active until verification.', confirmLabel: 'Request Verification' })) return
    if (!isCurrent()) return
    setBusy(true); setError('')
    try {
      const value = await onRequest({ email, ...(correction.current ? { supersedes: correction.current } : {}) }, version.current)
      setPending(value); setUncertain(false)
      onClose()
    } catch (reason) {
      if (reason.code === 'APPROVAL_PENDING') {
        setSubmitted(true); setUncertain(false); onClose()
      } else { setError(reason.message); setUncertain(!reason.status || reason.status >= 500) }
    }
    finally { setBusy(false) }
  }
  if (recordLoading) return <><strong><LoadingIndicator label="Loading trainer email…" /></strong><button type="button" className="pencil-button profile-email-pencil" disabled aria-label="Change Login Email"><ControlIcon name="pencil" /></button></>
  if (loading || (error && !editing)) return <><strong>{trainer.email}</strong><button type="button" className="pencil-button profile-email-pencil" disabled aria-label="Change Login Email"><ControlIcon name="pencil" /></button>{error && <FailureFeedback error={error} onRecover={() => setAttempt(value => value + 1)} reading retained />}</>
  if (submitted) return <p role="status">Submitted for Owner approval. The current email is still active. Review the request in Messages.</p>
  const activePending = pending && !['completed', 'superseded'].includes(pending.state) && trainer.email !== pending.email
  const verified = pending && (pending.state === 'completed' || trainer.email === pending.email)
  const begin = () => { version.current = trainer.version; correction.current = activePending ? pending.id : null; setEmail(activePending ? pending.email : ''); onEdit() }
  if (verified && !editing) return <>
    <EmailChangeFields email={pending.email} label="Verified login email" verified />
    <button type="button" className="pencil-button profile-email-pencil" disabled={disabled || trainer.status === 'inactive'} onClick={begin} aria-label="Change Login Email"><ControlIcon name="pencil" /></button>
  </>
  if (activePending && !editing) return <div>
    <EmailChangeFields currentEmail={trainer.email} email={pending.email} label="Requested login email" />
    <p role="status">Awaiting the trainer’s verification of {pending.email}. The current email is still active.</p>
    {canCorrect && ['requested', 'pending'].includes(pending.state)
      ? <button data-action-size="email" type="button" className="text-action" disabled={disabled || trainer.status === 'inactive'} onClick={begin} aria-label="Correct Pending Email">Correct Email</button>
      : canCorrect && <p className="helper">The trainer must check the pending verification in Messages before this address can be corrected.</p>}
  </div>
  return editing ? <>
    <button data-action-size="form" type="button" className="secondary-button profile-email-action" disabled={busy || uncertain} onClick={onClose}>Cancel</button>
    <form autoComplete="off" onSubmit={submit} className="stack-gap email-change-form">
    <EmailChangeFields currentEmail={trainer.email} email={email} label="New trainer login email" disabled={busy || uncertain} onChange={event => setEmail(event.target.value)} action={<button className="primary-button email-verify-arrow" aria-label={uncertain ? 'Check Original Request' : 'Request email verification'} title={uncertain ? 'Check Original Request' : 'Request email verification'} disabled={busy || saveDisabled || recordLoading} type="submit">{busy ? <BusyLabel /> : '→'}</button>} />
    <p className="helper">The trainer confirms the new address in Messages before login or recovery changes.</p>
    {error && <FailureFeedback error={error} />}

  </form></> : <><strong>{trainer.email}</strong><button type="button" className="pencil-button profile-email-pencil" disabled={disabled || trainer.status === 'inactive'} onClick={begin} aria-label="Change Login Email"><ControlIcon name="pencil" /></button></>
}
