import { useId } from 'react'

export function VerificationHeading({ name, headingRef }) {
  return <>
    {name && <h2 className="welcome-back">Welcome Back, {name}</h2>}
    <h1 ref={headingRef} tabIndex={-1}>Multi-factor authentication</h1>
  </>
}

export function VerificationCode({ code, onChange, disabled, initialFocus, hint, label = 'Authenticator code' }) {
  const id = useId()
  return <div className="verification-code">
    <label htmlFor={id}>{label}</label>
    <p id={id + '-hint'}>{hint || 'Enter the 6-digit code from your authenticator app.'}</p>
    <input id={id} aria-describedby={id + '-hint'} autoComplete="off" inputMode="numeric"
      data-modal-initial-focus={initialFocus || undefined} maxLength={6} pattern="[0-9]{6}" required
      placeholder="6-digit code" value={code} disabled={disabled} onChange={event => onChange(event.target.value)} />
  </div>
}

export function VerificationHelp() {
  return <p className="verification-help">Can’t get a code? Contact the Owner or support.</p>
}
