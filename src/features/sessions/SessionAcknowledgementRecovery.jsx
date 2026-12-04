import SavingLabel from '../../components/SavingLabel.jsx'
import SaveRecoveryPanel from '../../components/SaveRecoveryPanel.jsx'
import { useRef, useState } from 'react'
import usePortalActions from '../../hooks/usePortalActions.js'

export default function SessionAcknowledgementRecovery({ pending, services, signature = false }) {
  const { runAction, reload } = usePortalActions()
  const locked = useRef(false)
  const [busy, setBusy] = useState(false)
  const label = signature ? 'signature' : 'acknowledgement'
  return <SaveRecoveryPanel title={<>Session {label}</>}>
    <p>{signature ? pending.signoff.kind === 'trainer' ? 'Trainer sign-off' : 'Client signature' : pending.acknowledgement.method === 'signature' ? 'Client signature' : 'Late / no-show'}</p>
    <button data-action-size="recovery" disabled={busy} onClick={async () => {
      if (locked.current) return
      locked.current = true; setBusy(true)
      try {
        await runAction(() => services.sessionService[signature ? 'signoff' : 'acknowledge'](pending), { message: `Original session ${label} confirmed.` })
        await reload()
      } catch (error) {
        if (error.status >= 400 && error.status < 500) { try { await reload() } catch { /* Navigation recovers the failed read. */ } }
      } finally { locked.current = false; setBusy(false) }
    }} aria-label={busy ? 'Saving' : 'Save original request'} className="primary-button">{busy ? <SavingLabel /> : 'Save'}</button>
  </SaveRecoveryPanel>
}
