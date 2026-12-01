/** Shared email-change geometry; verification comes only from confirmed server state. */
export default function EmailChangeFields({ currentEmail, email, label, onChange, disabled = false, verified = false, action }) {
  return <div className={`email-change-fields${currentEmail === undefined ? ' single-email' : ''}${action ? ' has-action' : ''}`}>
    {currentEmail !== undefined && <div className="onboarding-field"><input autoComplete="off" aria-label="Current login email" type="email" value={currentEmail} readOnly disabled /></div>}
    <div className="onboarding-field email-change-input">
      <input autoComplete="off" aria-label={label} type="email" placeholder="Enter new email address" required={Boolean(onChange)} maxLength={320} value={email} readOnly={!onChange} disabled={disabled} onChange={onChange} />
      {verified && <svg className="email-verified-mark" role="img" aria-label="Email verified" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" /><path d="m7 12 3 3 7-7" /></svg>}
    </div>
    {action}
  </div>
}
