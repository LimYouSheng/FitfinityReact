import BusyLabel from '../../components/BusyLabel.jsx'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import ControlIcon from '../../components/ControlIcon.jsx'
import { useEffect, useRef, useState } from 'react'
import StaffEmailVerification from '../account/StaffEmailVerification.jsx'
import { useEditGuard } from '../../components/EditGuardProvider.jsx'
import { useActionConfirmation } from '../../components/ActionConfirmationProvider.jsx'
import EmailChangeFields from '../../components/EmailChangeFields.jsx'

export default function OwnerEmailEditor({ auth, version, currentEmail, onCompleted, cachedChange }) {
  const [pending, setPending] = useState(cachedChange)
  const reviewedVersion = useRef(null)
  const [editing, setEditing] = useState(false)
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [revision, setRevision] = useState(0)
  const attempt = useRef(null)
  const confirm = useActionConfirmation()
  const { setActiveEdit } = useEditGuard()
  useEffect(() => {
    if (!editing) return
    setActiveEdit('Owner login email')
    return () => setActiveEdit(value => value === 'Owner login email' ? null : value)
  }, [editing, setActiveEdit])
  useEffect(() => {
    if (cachedChange !== undefined && revision === 0) { setPending(cachedChange); return }
    let current = true
    auth.pendingEmailChange().then(value => { if (current) setPending(value) }).catch(reason => { if (current) setError(reason.message) })
    return () => { current = false }
  }, [auth, revision, cachedChange])
  const submit = async event => {
    event.preventDefault()
    if (busy) return
    const input = attempt.current ?? { email: email.trim().toLowerCase(), expectedVersion: reviewedVersion.current }
    if (!attempt.current && !await confirm({ title: 'Change your login email?', message: 'Your current email stays active until you verify the new address. Verification signs you out of existing sessions.', confirmLabel: 'Request Verification' })) return
    attempt.current = input
    setBusy(true); setError('')
    try {
      setPending(await auth.requestOwnerEmailChange(input))
      attempt.current = null; setEditing(false)
    } catch (reason) {
      setError(reason.message)
      if (reason.status >= 400 && reason.status < 500) attempt.current = null
    } finally { setBusy(false) }
  }
  return <>
    {!editing && !pending && <strong>{currentEmail}</strong>}
    {error && pending !== undefined && <FailureFeedback error={error} />}
    {pending === undefined ? <><button type="button" className="pencil-button profile-email-pencil" disabled aria-label="Change Login Email"><ControlIcon name="pencil" /></button>{error && <FailureFeedback error={error} onRecover={() => { setError(''); setRevision(value => value + 1) }} reading retained />}</>
      : pending ? <StaffEmailVerification key={pending.id} auth={auth} initialChange={pending} currentEmail={currentEmail} onCompleted={onCompleted} />
        : editing ? <>
          <button data-action-size="form" type="button" className="secondary-button profile-email-action" disabled={busy || Boolean(attempt.current)} onClick={() => { setEmail(''); setError(''); setEditing(false) }}>Cancel</button>
          <form autoComplete="off" onSubmit={submit} className="stack-gap email-change-form">
          <EmailChangeFields currentEmail={currentEmail} email={email} label="New Owner login email" disabled={busy || Boolean(attempt.current)} onChange={event => setEmail(event.target.value)} action={<button className="primary-button email-verify-arrow" aria-label={attempt.current ? 'Check Original Request' : 'Request email verification'} title={attempt.current ? 'Check Original Request' : 'Request email verification'} disabled={busy} type="submit">{busy ? <BusyLabel /> : '→'}</button>} />
          <p className="helper">Request verification, then send a code to the new address. Your existing login stays active until verification succeeds.</p>

        </form></> : <button type="button" className="pencil-button profile-email-pencil" onClick={() => { reviewedVersion.current = version; setEditing(true) }} aria-label="Change Login Email"><ControlIcon name="pencil" /></button>}
  </>
}
