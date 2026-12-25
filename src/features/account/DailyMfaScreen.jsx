import { validVerificationCode } from '../../app/staffAuthentication.js'
import { authFeedback } from './authFeedback.js'
import { VerificationCode, VerificationHeading, VerificationHelp } from './Verification.jsx'
import ControlIcon from '../../components/ControlIcon.jsx'
import BusyLabel from '../../components/BusyLabel.jsx'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import { useEffect, useRef, useState } from 'react'
import BrandLogo from '../../components/BrandLogo.jsx'
import ModalPortal from '../../components/ModalPortal.jsx'
import Panel from '../../components/Panel.jsx'
import ConfirmDialog from '../../components/ConfirmDialog.jsx'

export default function DailyMfaScreen({ name, services, onUnlocked, hasWorkspace = false, unsaved = false }) {
  const [confirmExit, setConfirmExit] = useState(false)
  const [code, setCode] = useState('')
  const [operation, setOperation] = useState(null)
  const busy = operation !== null
  const [error, setError] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [uncertain, setUncertain] = useState(false)
  const request = useRef(null)
  const pending = useRef(false)
  const active = useRef(true)
  useEffect(() => { active.current = true; return () => { active.current = false } }, [])
  const submit = async event => {
    event.preventDefault()
    if (pending.current || busy) return
    if (!confirmed && !uncertain && !validVerificationCode(code)) { setError('Enter the six-digit authenticator code.'); return }
    pending.current = true; setOperation('Verifying'); setError('')
    try {
      if (!confirmed) {
        if (uncertain) {
          // A deliberate Verify can reuse the original attempt only while still locked.
          const current = await onUnlocked()
          if (!active.current || current?.dailyMfa?.state !== 'locked') return
        }
        request.current ??= { code, requestId: crypto.randomUUID() }
        const result = await services.verifyDailyMfa(request.current)
        if (result?.sessionReady !== true && !Number.isFinite(Date.parse(result?.verifiedAt))) throw new Error('We couldn’t confirm verification.')
        if (active.current) { setConfirmed(true); setUncertain(false); setCode('') }
      }
      const snapshot = await onUnlocked()
      if (active.current && snapshot?.dailyMfa && snapshot.dailyMfa.state !== 'ready') {
        // An idempotent receipt confirms the original attempt, not a new daily window.
        request.current = null
        setConfirmed(false); setUncertain(false); setCode('')
        setError('Verification is required again. Enter your current authenticator code.')
      }
    } catch (failure) {
      if (active.current) {
        const ambiguous = !failure.status || failure.status >= 500
        setUncertain(ambiguous)
        if (!ambiguous) request.current = null
        setError(authFeedback(failure, 'verification') || 'Unable to verify the code.')
      }
    } finally { pending.current = false; if (active.current) setOperation(null) }
  }
  const signOut = async () => {
    if (pending.current) return
    setConfirmExit(false)
    pending.current = true; setOperation('Signing out'); setError('')
    try { await services.auth.signOut() }
    catch (failure) { if (active.current) { setError(failure.message); setOperation(null) } }
    finally { pending.current = false }
  }
  return <ModalPortal blocking><main className="daily-mfa-screen account-entry" role="dialog" aria-modal="true" aria-label="Unlock your account">
    {confirmed && operation === 'Verifying' && !hasWorkspace
      ? <LoadingIndicator variant="page" label="Preparing your account…" />
      : <Panel className="auth-card daily-mfa-card verification-card">
      <button type="button" className="auth-back" aria-label={operation === 'Signing out' ? 'Signing out' : 'Sign out'} title="Sign out" disabled={busy} onClick={() => setConfirmExit(true)}>
        {operation === 'Signing out' ? <BusyLabel /> : <ControlIcon name="signOut" />}
      </button>
      <BrandLogo className="auth-logo" />
      <VerificationHeading name={name} />
      <form autoComplete="off" className="account-form" onSubmit={submit}>
        {!confirmed && <VerificationCode code={code} onChange={setCode} disabled={busy || uncertain} initialFocus />}
        {error && <FailureFeedback error={error} />}
        <button data-action-size="auth" className="primary-button" disabled={busy} type="submit">{operation === 'Verifying' ? <BusyLabel>Verifying</BusyLabel> : 'Verify'}</button>
      </form>
      {!confirmed && <VerificationHelp />}
    </Panel>}
    <ConfirmDialog blocking open={confirmExit} className="unlock-exit security-confirmation" danger title="Sign out?" confirmLabel="Sign Out"
      onCancel={() => setConfirmExit(false)} onConfirm={signOut}>
      <p>{unsaved ? 'Signing out will discard your unsaved changes.' : 'You’ll need to sign in again on this device.'}</p>
    </ConfirmDialog>
  </main></ModalPortal>
}
