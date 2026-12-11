import BusyLabel from '../../components/BusyLabel.jsx'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import { useEffect, useState } from 'react'
import EmailChangeFields from '../../components/EmailChangeFields.jsx'

export default function StaffEmailVerification({ auth, currentEmail, onCompleted, initialChange, messageId }) {
  const [change, setChange] = useState(initialChange ?? null)
  const [loading, setLoading] = useState(initialChange === undefined)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [code, setCode] = useState('')
  const [activeAction, setActiveAction] = useState(null)
  const busy = activeAction !== null
  const [uncertain, setUncertain] = useState(false)
  useEffect(() => {
    if (initialChange !== undefined && attempt === 0) { setChange(initialChange); setUncertain(['sending', 'verifying'].includes(initialChange?.state)); setLoading(false); return }
    let current = true
    setLoading(true)
    setError('')
    auth.pendingEmailChange(messageId ? { messageId } : {}).then(value => {
      if (!current) return
      setChange(messageId && messageId !== value?.id ? null : value)
      setUncertain(['sending', 'verifying'].includes(value?.state))
    })
      .catch(reason => { if (current) setError(reason.message) })
      .finally(() => { if (current) setLoading(false) })
    return () => { current = false }
  }, [auth, attempt, initialChange, messageId])
  const act = async operation => {
    if (busy || !change) return
    setActiveAction(operation); setError('')
    try {
      const value = await auth[operation]({ id: change.id, ...(operation === 'verifyEmailChange' ? { code } : {}) })
      setChange(value); setUncertain(false); setCode('')
      if (value.state === 'completed') await onCompleted()
    } catch (reason) {
      setError(reason.message)
      if (reason.code === 'EMAIL_CHANGE_SUPERSEDED') {
        setCode(''); setUncertain(false); setAttempt(value => value + 1)
      }
      if (!reason.status || reason.status >= 500 || reason.code === 'AUTH_BUSY') setUncertain(true)
      if (['SESSION_CHANGED', 'SESSION_EXPIRED'].includes(reason.code)) await onCompleted()
    } finally { setActiveAction(null) }
  }
  if (loading) return <LoadingIndicator label="Checking email verification…" />
  if (!change && error) return <FailureFeedback error={error} onRecover={() => setAttempt(value => value + 1)} reading />
  if (!change) return messageId ? <p role="status">This request is no longer active. Check Messages for the latest request.</p> : null
  return <section aria-label="Email verification" className={messageId ? 'message-email-verification' : undefined}>
    {!messageId && <h2>Verify your new email</h2>}
    <p>Requested address: <strong>{change.email}</strong></p>
    {!messageId && <EmailChangeFields currentEmail={currentEmail} email={change.email} label="Requested login email" verified={change.state === 'completed'} />}
    <p>Your current login and recovery email stays active until you verify this address.</p>
    {error && <FailureFeedback error={error} />}
    {uncertain && <p role="status">The last result is uncertain. Check its status before sending or verifying another code.</p>}
    {change.state === 'completed' ? <p role="status">Email verified. Sign in with your new email.</p> : <>
      <div className="inline-actions"><button data-action-size="email" type="button" className="secondary-button" disabled={busy || uncertain} onClick={() => act('sendEmailCode')} aria-label={change.state === 'requested' ? 'Send Verification Code' : 'Send New Code'}>{activeAction === 'sendEmailCode' ? <BusyLabel>Sending</BusyLabel> : change.state === 'requested' ? "Send Code" : 'Send New Code'}</button>
        <button data-action-size={messageId ? 'email' : 'recovery'} type="button" className="text-action" disabled={busy} onClick={() => act('reconcileEmailChange')} aria-label="Check Verification Status">{activeAction === 'reconcileEmailChange' ? <BusyLabel>Checking</BusyLabel> : 'Check Status'}</button></div>
      {change.state !== 'requested' && <form autoComplete="off" onSubmit={event => { event.preventDefault(); act('verifyEmailChange') }}>
        <label>Verification code<input autoComplete="off" aria-label="Email verification code" inputMode="numeric" pattern="[0-9]{6}" minLength={6} maxLength={6} required value={code} disabled={busy || uncertain} onChange={event => setCode(event.target.value)} /></label>
        <button data-action-size="email" type="submit" className="primary-button" disabled={busy || uncertain}>{activeAction === 'verifyEmailChange' ? <BusyLabel>Verifying</BusyLabel> : 'Verify New Email'}</button>
      </form>}
    </>}
  </section>
}
