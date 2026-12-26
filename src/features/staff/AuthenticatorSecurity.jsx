import { useContext, useEffect, useEffectEvent, useId, useRef, useState } from 'react'
import { ConfirmationChecking } from '../../hooks/useDialogReturn.js'
import { createUuid } from '../../utils/uuid.js'
import ConfirmDialog from '../../components/ConfirmDialog.jsx'
import ControlIcon from '../../components/ControlIcon.jsx'
import StatusBadge from '../../components/StatusBadge.jsx'
import Panel from '../../components/Panel.jsx'
import { useNotifications } from '../../components/NotificationProvider.jsx'
import { VerificationCode } from '../account/Verification.jsx'

const statuses = {
  available: ['green', 'Authenticator registered', 'This staff member has set up their authenticator.'],
  checking: ['neutral', 'Checking status'],
  setup_pending: ['amber', 'Setup pending', 'The staff member must set up their authenticator at next sign-in.'],
  unavailable: ['neutral', 'Reset unavailable'],
  unconfirmed: ['red', 'Reset unconfirmed', 'Reset unconfirmed. Contact support before trying again.'],
  offline: ['neutral', 'Status unavailable'],
}

export default function AuthenticatorSecurity({ demo, actorRole, role, profileId, name, email, onReset, onStaleProfile, readStatus, disabled, authorityPending = false }) {
  const checking = useContext(ConfirmationChecking) || authorityPending
  const { notify } = useNotifications()
  const form = useId()
  const [review, setReview] = useState(null)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState(readStatus ? 'checking' : 'unavailable')
  const badge = statuses[status] ?? statuses.unavailable
  const canRead = Boolean(readStatus)
  const read = useEffectEvent(() => readStatus({ role, profileId }))
  const submitting = useRef(false)
  const active = useRef(true)
  useEffect(() => { active.current = true; return () => { active.current = false } }, [])
  // Never infer completion from elapsed time. Re-read on entry, return to
  // the app and while the member is setting up their new authenticator.
  const pending = status === 'setup_pending'
  const icon = status === 'available' ? 'authenticator'
    : pending || status === 'checking' ? 'authenticatorPending' : 'authenticatorAlert'
  useEffect(() => {
    if (!canRead || disabled || busy || review) return
    let current = true, reading = false
    async function check() {
      if (reading || document.hidden) return
      reading = true
      try {
        const value = await read()
        if (current) setStatus(value)
      } catch {
        if (current && !pending) setStatus('offline')
      } finally { reading = false }
    }
    if (status === 'checking') void check()
    const timer = pending && !demo ? setInterval(check, 30000) : null
    document.addEventListener('visibilitychange', check)
    window.addEventListener('focus', check)
    window.addEventListener('online', check)
    return () => {
      current = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('focus', check)
      window.removeEventListener('online', check)
    }
  }, [role, profileId, disabled, busy, review, status, pending, demo, canRead])
  const close = () => {
    if (submitting.current) return
    setReview(null); setCode(''); setError('')
  }
  const stale = disabled || !onReset || status !== 'available' || review?.role !== role || review?.email !== email || review?.profileId !== profileId || review?.name !== name
  useEffect(() => {
    if (!review || !stale || busy || submitting.current) return
    setReview(null)
    setCode('')
    setError('')
    notify({ tone: 'info', message: 'Staff details changed — check the current email before starting a new reset.' })
  }, [review, stale, busy, notify])
  const submit = async event => {
    event.preventDefault()
    if (submitting.current || checking || stale || !review || !/^\d{6}$/.test(code)) return
    submitting.current = true
    setBusy(true); setError(''); setCode('')
    try {
      const result = await onReset({ role, profileId, email, code, requestId: review.requestId })
      if (!active.current) return
      if (!Number.isFinite(Date.parse(result?.completedAt))) throw new Error()
      setReview(null)
      setStatus('setup_pending')
      notify({ tone: 'success', message: result.simulated ? 'Demo reset complete. No account was changed.' : 'Authenticator reset. Setup required at next sign-in.' })
    } catch (failure) {
      if (!active.current) return
      if (failure.code === 'STALE_PROFILE') {
        // The code was issued for the previous identity. Never reuse it.
        setReview(null)
        setStatus('checking')
        try {
          const latest = await onStaleProfile?.()
          if (!active.current || latest === null) return
          notify({ tone: 'error', message: latest?.status === 'inactive'
            ? 'The authenticator wasn’t reset because this staff account is inactive.'
            : 'The authenticator wasn’t reset — check the current staff email before trying again.' })
        } catch (reason) {
          if (!active.current) return
          setStatus('offline')
          if (!reason.resourceDenied && ![401, 403, 404].includes(reason.status)) {
            notify({ tone: 'error', message: 'The authenticator wasn’t reset and the latest staff details couldn’t be loaded — try again later.' })
          }
        }
      } else if (failure.code === 'RESET_NOT_SENT' || failure.code === 'RESET_UNAVAILABLE') {
        setError(failure.message)
      } else if (failure.code === 'RESET_REVIEW_REQUIRED' || !failure.status || failure.status >= 500) {
        setStatus('unconfirmed')
        notify({ tone: 'error', message: statuses.unconfirmed[2] })
        setReview(null)
      } else {
        setError(failure.code === 'INVALID_CODE' ? 'Enter a new code from your own Authenticator.' : failure.message)
      }
    } finally {
      submitting.current = false
      if (active.current) setBusy(false)
    }
  }
  return <Panel className="detail-surface">
    <div className="section-head">
      <h2>Authenticator</h2>
      <button className="security-status" type="button" aria-label={badge[1]} title={badge[2] || badge[1]}
        onClick={() => notify({ tone: status === 'unconfirmed' ? 'error' : 'info', message: badge[2] || badge[1] })}>
        <StatusBadge tone={badge[0]}>
          <ControlIcon name={icon} />
        </StatusBadge>
      </button>
    </div>
    <button className="primary-button security-reset" data-action-size="form" type="button" disabled={disabled || authorityPending || !email || !onReset || busy || status !== 'available'}
      onClick={() => setReview({ role, profileId, name, email, requestId: createUuid() })}>
      <ControlIcon name="reset" />Reset
    </button>
    <ConfirmDialog open={Boolean(review)} title="Reset Authenticator?" confirmForm={form} confirmLabel="Reset" danger className="security-confirmation"
      busyTextOnly busyLabel={busy ? 'Resetting…' : undefined} confirmDisabled={checking || stale || !/^\d{6}$/.test(code)} onCancel={close}>
      <form className="account-form" autoComplete="off" id={form} onSubmit={submit}>
        <p>Verify <strong>{review?.name}’s</strong> identity before resetting their authenticator and signing them out on all devices.</p>
        <VerificationCode label={actorRole === 'admin' ? 'Your authenticator code' : 'Owner authenticator code'} hint={demo ? 'Demo code 123456' : 'Use a fresh 6-digit code from your own Authenticator.'} code={code} onChange={setCode} disabled={busy || stale} initialFocus />
        {error && <p role="alert">{error}</p>}
      </form>
    </ConfirmDialog>
  </Panel>
}
