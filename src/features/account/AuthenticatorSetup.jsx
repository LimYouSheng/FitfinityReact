import { useEffect, useState } from 'react'

export default function AuthenticatorSetup({ secret }) {
  const [status, setStatus] = useState('')
  useEffect(() => {
    if (!status) return
    const timer = setTimeout(() => setStatus(''), 2500)
    return () => clearTimeout(timer)
  }, [status])
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(secret)
      setStatus('Copied ✓')
    } catch {
      setStatus('Select the key and copy it manually.')
    }
  }
  return <div className="auth-setup">
    <p>In Microsoft Authenticator, tap <strong>+</strong>, choose <strong>Other account</strong>, then tap <strong>Enter code manually</strong>.</p>
    <p><strong>Account name</strong> — Use any name you like.<br />
      <strong>Secret key</strong> — Tap the key below to copy it, then paste it into Authenticator.</p>
    <button type="button" className="setup-key" aria-label="Authenticator setup key" title="Copy setup key" onClick={copy}>
      <code>{secret}</code>
    </button>
    <p className="helper">
      <span style={{ visibility: status ? 'hidden' : 'visible' }}>Save the account, then enter the 6-digit code here.</span>
      <span role="status">{status}</span>
    </p>
  </div>
}
