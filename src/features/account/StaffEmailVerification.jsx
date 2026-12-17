import { useRef, useState } from 'react'
import { useNotifications } from '../../components/NotificationProvider.jsx'
import BusyLabel from '../../components/BusyLabel.jsx'
import ControlIcon from '../../components/ControlIcon.jsx'

export function EmailPencil({ onClick, disabled, correction = false }) {
  return <button type="button" className="pencil-button profile-email-pencil" disabled={disabled} onClick={onClick} aria-label={correction ? 'Correct Pending Email' : 'Change Login Email'}><ControlIcon name="pencil" /></button>
}

/** A mounted form belongs to exactly one reservation. A lost response must never replay a write. */
export default function StaffEmailVerification({ auth, currentEmail, initialChange, onCompleted, onCorrect, onReplaced, onCancel, cancelling, disabled, managed = true, holderOnly = false, awaitingApproval = false }) {
  const [change, setChange] = useState(initialChange)
  const [code, setCode] = useState('')
  const [error, setError] = useState(null)
  const { notify } = useNotifications()
  const [active, setActive] = useState(null)
  const [interrupted, setInterrupted] = useState(change.state)
  const uncertain = ['sending', 'verifying'].includes(interrupted)
  const running = useRef(false)
  const busy = Boolean(active || disabled)
  const act = async operation => {
    if (running.current || disabled || (uncertain && operation !== 'reconcileEmailChange')) return
    running.current = true
    setActive(operation); setError(null)
    try {
      const value = await auth[operation]({ id: change.id, ...(operation === 'verifyEmailChange' ? { code } : {}) })
      setChange(value); setInterrupted(value.state); setCode('')
      if (value.state === 'completed') await onCompleted(value)
      else if (value.state === 'superseded') onReplaced()
      else if (operation === 'sendEmailCode') notify({ tone: 'success', message: !managed && change.state === 'requested' ? 'Verification code sent.' : 'New verification code sent.' })
    } catch (reason) {
      if (reason.code === 'EMAIL_CHANGE_SUPERSEDED') {
        setCode(''); onReplaced()
      } else if (['SESSION_CHANGED', 'SESSION_EXPIRED'].includes(reason.code)) await onCompleted()
      else {
        setError(reason)
        if (!reason.status || reason.status >= 500 || reason.code === 'AUTH_BUSY') setInterrupted(operation === 'sendEmailCode' ? 'sending' : 'verifying')
      }
    } finally { running.current = false; setActive(null) }
  }
  const expired = error?.code === 'EMAIL_CODE_EXPIRED'
  const invalid = error?.code === 'INVALID_CODE'
  const entry = !awaitingApproval && !uncertain && change.state !== 'requested'
  return <section className="profile-verification" aria-label="Email verification">
    {onCancel && <button type="button" className="secondary-button profile-email-action" data-action-size="form" disabled={busy || interrupted === 'verifying'} onClick={onCancel}>
      {cancelling ? <BusyLabel>Cancelling</BusyLabel> : awaitingApproval ? 'Close' : 'Cancel'}
    </button>}
    <div className="email-addresses">
      <div><span>Current email</span><div><strong>{currentEmail}</strong></div></div>
      <div><span>New email</span><div><strong>{change.email}</strong>
        {!awaitingApproval && !uncertain && onCorrect && <EmailPencil correction disabled={busy} onClick={() => onCorrect(change)} />}
      </div></div>
    </div>
    {awaitingApproval ? <p className="email-approval" role="status">Awaiting Owner approval</p> : holderOnly ? <p role="status">The Trainer must verify this address in My Profile.</p> :
      <form className="email-verification-form" autoComplete="off" onSubmit={event => { event.preventDefault(); if (entry && !expired) act('verifyEmailChange') }}>
        {entry && <label>Verification code<input autoComplete="off" aria-label="Email verification code" placeholder="6-digit code" inputMode="numeric" pattern="[0-9]{6}" minLength={6} maxLength={6} required value={code} disabled={busy} aria-invalid={invalid} onChange={event => { setCode(event.target.value); if (invalid) setError(null) }} /></label>}
        {managed && !entry && !uncertain && !error && <p role="alert">No code was sent. Check the address or resend the code.</p>}
        {error && <div role="alert" className="onboarding-field-error">{expired ? 'Verification code expired. Request a new code.' : error.message}</div>}
        {uncertain ? <>
          <p role="status">The last response was interrupted. Check the result before trying again.</p>
          <button data-action-size="recovery" type="button" className="secondary-button" disabled={busy} onClick={() => act('reconcileEmailChange')}>{active ? <BusyLabel>Checking</BusyLabel> : 'Check Result'}</button>
        </> : <div className="email-code-actions">
          <button data-action-size="email" className="secondary-button" type="button" disabled={busy} onClick={() => act('sendEmailCode')}>{active === 'sendEmailCode' ? <BusyLabel>Resending</BusyLabel> : !managed && !entry ? 'Send Code' : 'Resend Code'}</button>
          {entry && <button data-action-size="email" type="submit" className="primary-button" disabled={busy || expired}>{active === 'verifyEmailChange' ? <BusyLabel>Verifying</BusyLabel> : 'Verify Email'}</button>}
        </div>}
      </form>}
  </section>
}
