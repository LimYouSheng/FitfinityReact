import { validLoginEmail, validCurrentPassword, validNewPassword, validRecoveryCode, validVerificationCode } from '../../app/staffAuthentication.js'
import AuthenticatorSetup from './AuthenticatorSetup.jsx'
import { authFeedback } from './authFeedback.js'
import InstallApp from './InstallApp.jsx'
import { VerificationCode, VerificationHeading, VerificationHelp } from './Verification.jsx'
import { useNotifications } from '../../components/NotificationProvider.jsx'
import BusyLabel from '../../components/BusyLabel.jsx'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import { readPendingMfa, rememberPendingMfa } from '../../app/pendingMfa.js'
import BrandLogo from '../../components/BrandLogo.jsx'
import ControlIcon from '../../components/ControlIcon.jsx'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import SelectField from '../../components/SelectField.jsx'
import { useEffect, useRef, useState } from 'react'
import Panel from '../../components/Panel.jsx'

export default function SignInPage({ accounts = [], demoPassword, policy, authNotice = '', onSignIn, onChallenge, onForgotPassword, onResetPassword, onAuthenticated, onPasswordEntry }) {
  const { notify, dismissOwned } = useNotifications()
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [challenge, setChallenge] = useState(() => onChallenge && !authNotice ? readPendingMfa() : null)
  const [stage, setStage] = useState(challenge ? 'challenge' : 'password')
  const [code, setCode] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [notice, setNotice] = useState(() => typeof authNotice === 'string' && authNotice ? { tone: 'warning', message: authNotice } : authNotice || null)
  useEffect(() => {
    if (!notice) return
    const id = notify(notice)
    return () => dismissOwned(id)
  }, [notice, notify, dismissOwned])
  const pending = useRef(false)
  const active = useRef(true)
  const heading = useRef(null)
  const real = Boolean(onChallenge)
  useEffect(() => { active.current = true; return () => { active.current = false } }, [])
  useEffect(() => {
    if (!busy && stage === 'password') onPasswordEntry?.()
  }, [stage, busy, onPasswordEntry])
  useEffect(() => { if (!busy && stage !== 'password') heading.current?.focus() }, [stage, challenge?.challenge, busy])
  const reset = () => { rememberPendingMfa(null); setStage('password'); setChallenge(null); setPassword(''); setNewPassword(''); setConfirmation(''); setCode(''); setError(''); setNotice(null) }
  useEffect(() => {
    if (!challenge?.expiresAt) return
    const remaining = new Date(challenge.expiresAt).getTime() - Date.now()
    const expire = () => { reset(); setError('The sign-in step expired. Start again.') }
    const check = () => { if (!document.hidden && Date.now() >= Date.parse(challenge.expiresAt)) expire() }
    const timer = setTimeout(expire, Math.max(0, remaining))
    document.addEventListener('visibilitychange', check)
    window.addEventListener('pageshow', check)
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', check); window.removeEventListener('pageshow', check) }
  }, [challenge?.expiresAt])
  const needsNewPassword = stage === 'reset' || challenge?.challenge === 'NEW_PASSWORD_REQUIRED'
  const passwordHelp = `Use ${policy?.minimumLength ?? 15}–${policy?.maximumLength ?? 128} characters without spaces or other whitespace.`
  const accept = async result => {
    setPassword(''); setNewPassword(''); setConfirmation(''); setCode('')
    rememberPendingMfa(result)
    if (result?.challenge) { setChallenge(result); setStage('challenge') }
    else { setChallenge(null); setStage('authenticated'); await onAuthenticated?.() }
  }
  const submit = async event => {
    event.preventDefault()
    if (pending.current) return
    setNotice(null)
    if (challenge && Date.now() >= Date.parse(challenge.expiresAt)) {
      reset(); setError('The sign-in step expired. Start again.'); return
    }
    if (real && (stage === 'password' || stage === 'forgot') && !validLoginEmail(identifier)) { setError('Enter a valid email address.'); return }
    if (stage === 'password' && !validCurrentPassword(password)) { setError('Enter your password using up to 256 characters.'); return }
    if (stage === 'challenge' && !needsNewPassword && !validVerificationCode(code)) { setError('Enter the six-digit authenticator code.'); return }
    if (stage === 'reset' && !validRecoveryCode(code)) { setError('Enter the recovery code from your email.'); return }
    if (needsNewPassword) {
      if (!validNewPassword(newPassword, policy)) { setError(passwordHelp); return }
      if (newPassword !== confirmation) { setError('The new passwords do not match.'); return }
    }
    pending.current = true
    setBusy(true); setError('')
    try {
      if (stage === 'authenticated') {
        await onAuthenticated?.()
      } else if (stage === 'forgot') {
        const result = await onForgotPassword({ identifier })
        if (active.current) { setNotice({ tone: 'info', message: result.message }); setStage('reset'); setPassword('') }
      } else if (stage === 'reset') {
        await onResetPassword({ code, newPassword })
        if (active.current) {
          reset()
          notify({ tone: 'success', message: 'Password reset. Sign in with your new password.' })
        }
      } else {
        const result = stage === 'challenge'
          ? await onChallenge(needsNewPassword ? { newPassword } : { code })
          : await onSignIn({ identifier, password })
        if (active.current && real) await accept(result)
      }
    } catch (failure) {
      if (active.current) {
        if (['SESSION_EXPIRED', 'SESSION_RECHECK', 'API_RESPONSE'].includes(failure.code)) reset()
        setError(authFeedback(failure, stage === 'challenge' && !needsNewPassword ? 'verification' : stage) || 'Unable to sign in. Try again.')
      }
    } finally { pending.current = false; if (active.current) setBusy(false) }
  }
  const verifying = stage === 'challenge' && challenge?.challenge === 'SOFTWARE_TOKEN_MFA'
  const title = stage === 'authenticated' ? 'Loading your account' : stage === 'forgot' ? 'Reset password' : stage === 'reset' ? 'Enter recovery code' : needsNewPassword ? 'Choose a new password' : challenge?.challenge === 'MFA_SETUP' ? 'Set up your authenticator' : 'Sign in'
  const button = stage === 'authenticated' ? 'Continue' : stage === 'forgot' ? 'Send recovery code' : stage === 'reset' ? 'Reset Password' : stage === 'challenge' ? needsNewPassword ? 'Continue' : 'Verify' : 'Sign In'
  if (busy && (stage === 'authenticated' || stage === 'challenge' && !needsNewPassword && !verifying)) return <main className="account-loading"><LoadingIndicator variant="page" label="Verifying your account…" /></main>
  return <main className="account-entry"><Panel className={`auth-card${verifying ? ' verification-card' : ''}${real && stage !== 'password' ? ' auth-card-with-back' : ''}`}>
    {real && stage !== 'password' && <button type="button" className="auth-back" aria-label="Back to sign in" title="Back to sign in" disabled={busy} onClick={reset}><ControlIcon name="back" /></button>}
    <BrandLogo className="auth-logo" />
    {verifying ? <VerificationHeading headingRef={heading} /> : <h1 ref={heading} tabIndex={-1}>{title}</h1>}
    {demoPassword && <p className="helper">Demo password: <strong>{demoPassword}</strong></p>}
    {challenge?.challenge === 'MFA_SETUP' && !challenge.secretCode && <p className="helper">Enter the code from the account you added to your authenticator. If you still need the setup key, go back to sign in.</p>}
    {challenge?.challenge === 'MFA_SETUP' && challenge.secretCode && <AuthenticatorSetup secret={challenge.secretCode} />}
    <form autoComplete="off" onSubmit={submit} className="account-form" noValidate={real && (stage === 'password' || stage === 'forgot')}>
      <fieldset disabled={busy}>
        {['password', 'forgot'].includes(stage) && <label>{real ? 'Email' : 'Account'}{accounts.length ? <SelectField aria-label="Account" required value={identifier} onChange={event => setIdentifier(event.target.value)}><option value="">Choose account</option>{accounts.map(account => <option key={account.id} value={account.id}>{account.name}</option>)}</SelectField> : <input autoComplete="off" aria-label={real ? 'Email' : 'Account'} type={real ? 'email' : 'text'} placeholder={real ? 'Enter your email' : 'Enter your account'} autoCapitalize="none" spellCheck={false} required value={identifier} onChange={event => setIdentifier(event.target.value)} />}</label>}
        {stage === 'password' && <label>Password<input autoComplete="off" aria-label="Password" placeholder="Enter your password" type="password" required value={password} onChange={event => setPassword(event.target.value)} /></label>}
        {needsNewPassword && <><p className="helper">{passwordHelp}</p><label>New password<input autoComplete="off" type="password" required value={newPassword} onChange={event => setNewPassword(event.target.value)} /></label><label>Confirm new password<input autoComplete="off" type="password" required value={confirmation} onChange={event => setConfirmation(event.target.value)} /></label></>}
        {verifying && <VerificationCode code={code} onChange={setCode} />}
        {(stage === 'reset' || challenge?.challenge === 'MFA_SETUP') && <label>{stage === 'reset' ? 'Recovery code' : 'Authentication code'}<input autoComplete="off" aria-label={stage === 'reset' ? 'Recovery code' : 'Authenticator code'} placeholder={stage === 'reset' ? 'Recovery code from email' : '6-digit code from authenticator app'} inputMode="numeric" required pattern={stage === 'reset' ? undefined : '[0-9]{6}'} value={code} onChange={event => setCode(event.target.value)} /></label>}
      </fieldset>
      {error && <FailureFeedback error={error} />}
      <button data-action-size="auth" type="submit" className="primary-button auth-submit" disabled={busy}>{busy ? <BusyLabel>{verifying ? 'Verifying' : 'Please wait'}</BusyLabel> : button}</button>
      {real && stage === 'password' && <button data-action-size="auth" type="button" className="text-action auth-forgot" disabled={busy} onClick={() => { reset(); setStage('forgot') }}>Forgot password?</button>}
      {stage === 'password' && <InstallApp disabled={busy} />}
    </form>
    {verifying && <VerificationHelp />}
  </Panel></main>
}
