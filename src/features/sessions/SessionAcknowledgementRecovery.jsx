import { useRef, useState } from 'react'
import usePortalActions from '../../hooks/usePortalActions.js'

export default function SessionAcknowledgementRecovery({ pending, services, signature = false }) {
  const { runAction, reload } = usePortalActions()
  const locked = useRef(false)
  const [busy, setBusy] = useState(false)
  const label = signature ? 'signature' : 'acknowledgement'
  return <section><h1>Session {label}</h1><p>Check the original {label} save before making another change.</p>
    <p>{signature ? pending.signoff.kind === 'trainer' ? 'Trainer sign-off' : 'Client signature' : pending.acknowledgement.method === 'signature' ? 'Client signature' : 'Late / no-show'}</p>
    <button disabled={busy} onClick={async () => {
      if (locked.current) return
      locked.current = true; setBusy(true)
      try {
        await runAction(() => services.sessionService[signature ? 'signoff' : 'acknowledge'](pending), { message: `Original session ${label} confirmed.` })
        await reload()
      } catch (error) {
        if (error.status >= 400 && error.status < 500) { try { await reload() } catch { /* Navigation recovers the failed read. */ } }
      } finally { locked.current = false; setBusy(false) }
    }} className="secondary-button">{busy ? 'Checking…' : `Check original ${label}`}</button>
  </section>
}
