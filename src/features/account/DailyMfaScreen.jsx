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

export default function DailyMfaScreen({ state, name, services, onUnlocked, hasWorkspace = false }) {
  const [setup, setSetup] = useState(null)
  const [code, setCode] = useState('')
  const [operation, setOperation] = useState(null)
  const busy = operation !== null
  const [error, setError] = useState('')
  const [errorCode, setErrorCode] = useState('')
  const [copied, setCopied] = useState(false)
  const [confirmed, setConfirmed] = useState(false)
  const [uncertain, setUncertain] = useState(false)
  const [revision, setRevision] = useState(0)
  const request = useRef(null)
  const pending = useRef(false)
  const active = useRef(true)
  const keyField = useRef(null)
  const begin = services.beginDailyMfa
  useEffect(() => { active.current = true; return () => { active.current = false } }, [])
  useEffect(() => {
    if (state !== 'enroll') return
    let current = true
    setOperation('Preparing'); setError(''); setErrorCode(''); setSetup(null)
    begin().then(value => {
      if (!/^[A-Z2-7]{32}$/.test(value.secretCode) || !Number.isFinite(Date.parse(value.expiresAt))) throw new Error('Unable to verify authenticator setup.')
      if (current) setSetup(value)
    }).catch(failure => { if (current) { setError(failure.message); setErrorCode(failure.code) } })
      .finally(() => { if (current) setOperation(null) })
    return () => { current = false }
  }, [begin, state, revision])
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 1800)
    return () => clearTimeout(timer)
  }, [copied])
  const copy = async () => {
    setCopied(false)
    try {
      await navigator.clipboard.writeText(setup.secretCode)
      if (active.current) setCopied(true)
    } catch {
      if (active.current) { keyField.current?.select(); setError('Copy unavailable. Select and copy the setup key manually.') }
    }
  }
  const submit = async event => {
    event.preventDefault()
    if (pending.current || busy) return
    pending.current = true; setOperation('Verifying'); setError(''); setErrorCode('')
    try {
      if (!confirmed) {
        request.current ??= { code, requestId: crypto.randomUUID() }
        const result = await (state === 'enroll' ? services.confirmDailyMfa : services.verifyDailyMfa)(request.current)
        if (!Number.isFinite(Date.parse(result.verifiedAt))) throw new Error('Verification response was unreadable. Check the original attempt.')
        if (active.current) { setConfirmed(true); setUncertain(false); setCode(''); setSetup(null) }
      }
      const snapshot = await onUnlocked()
      if (active.current && snapshot?.dailyMfa && snapshot.dailyMfa.state !== 'ready') {
        // An idempotent receipt confirms the original attempt, not a new daily window.
        request.current = null
        setConfirmed(false); setUncertain(false); setCode('')
        setError('Verification is required again. Enter your current authenticator code.')
        if (snapshot.dailyMfa.state === 'enroll') setRevision(value => value + 1)
      }
    } catch (failure) {
      if (active.current) {
        const ambiguous = !failure.status || failure.status >= 500
        setUncertain(ambiguous)
        if (!ambiguous) request.current = null
        setError(authFeedback(failure, 'verification') || 'Unable to verify the code.'); setErrorCode(failure.code)
      }
    } finally { pending.current = false; if (active.current) setOperation(null) }
  }
  const signOut = async () => {
    if (pending.current) return
    pending.current = true; setOperation('Signing out'); setError('')
    try { await services.auth.signOut() }
    catch (failure) { if (active.current) { setError(failure.message); setOperation(null) } }
    finally { pending.current = false }
  }
  const locked = state === 'locked'
  const iconSignOut = locked && errorCode !== 'FRESH_MFA_REQUIRED'
  return <ModalPortal blocking><main className="daily-mfa-screen account-entry" role="dialog" aria-modal="true" aria-label={state === 'enroll' ? 'Set up daily authenticator' : 'Unlock your account'}>
    {confirmed && operation === 'Verifying' && !hasWorkspace
      ? <LoadingIndicator variant="page" label="Preparing your account…" />
      : <Panel className={locked ? 'auth-card daily-mfa-card verification-card' : 'auth-card daily-mfa-card'}>
      {iconSignOut && <button type="button" className="auth-back" aria-label={operation === 'Signing out' ? 'Signing out' : 'Sign out'} title="Sign out" disabled={busy} onClick={signOut}>
        {operation === 'Signing out' ? <BusyLabel /> : <ControlIcon name="signOut" />}
      </button>}
      <BrandLogo className="auth-logo" />
      {locked && <VerificationHeading name={name} />}
      {state === 'enroll' && setup && <div className="daily-mfa-setup"><label>Setup key<input ref={keyField} aria-label="Authenticator setup key" readOnly value={setup.secretCode} onClick={() => void copy()} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); void copy() } }} /></label><span role="status">{copied ? 'Copied ✓' : ''}</span></div>}
      <form autoComplete="off" className="account-form" onSubmit={submit}>
        {locked && !confirmed && <VerificationCode code={code} onChange={setCode} disabled={busy || uncertain} initialFocus />}
        {!locked && !confirmed && <label>Authenticator code<input autoComplete="off" data-modal-initial-focus inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required placeholder="6-digit code" value={code} disabled={busy || uncertain || state === 'enroll' && !setup} onChange={event => setCode(event.target.value)} /></label>}
        {error && <FailureFeedback error={error} />}
        {state === 'enroll' && !confirmed && (!setup || errorCode === 'MFA_SETUP_EXPIRED') && errorCode !== 'FRESH_MFA_REQUIRED'
          ? <button data-action-size="auth" type="button" className="primary-button" disabled={busy} onClick={() => { request.current = null; setCode(''); setUncertain(false); setRevision(value => value + 1) }}>{operation === 'Preparing' ? <BusyLabel>Preparing</BusyLabel> : 'Set Up Authenticator'}</button>
          : errorCode !== 'FRESH_MFA_REQUIRED' && <button data-action-size="auth" className="primary-button" disabled={busy} type="submit">{operation === 'Verifying' ? <BusyLabel>Verifying</BusyLabel> : confirmed ? 'Resume' : uncertain ? 'Check Attempt' : 'Verify'}</button>}
        {!iconSignOut && <button data-action-size="auth" className="secondary-button" type="button" disabled={busy} onClick={() => void signOut()}>{operation === 'Signing out' ? <BusyLabel>Signing out</BusyLabel> : errorCode === 'FRESH_MFA_REQUIRED' ? 'Sign in again' : 'Sign out'}</button>}
      </form>
      {locked && !confirmed && <VerificationHelp />}
    </Panel>}
  </main></ModalPortal>
}
