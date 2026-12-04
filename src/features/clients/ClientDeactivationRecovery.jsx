import SavingLabel from '../../components/SavingLabel.jsx'
import SaveRecoveryPanel from '../../components/SaveRecoveryPanel.jsx'
import { useRef, useState } from 'react'
import usePortalActions from '../../hooks/usePortalActions.js'

export default function ClientDeactivationRecovery({ pending, services }) {
  const { runAction, reload } = usePortalActions()
  const locked = useRef(false)
  const [busy, setBusy] = useState(false)
  return <SaveRecoveryPanel title="Client Deactivation">
    <p className="assessment-answer"><strong>Client</strong><span>{pending.reviewed.name}</span></p>
    <button data-action-size="recovery" type="button" disabled={busy} onClick={async () => {
      if (locked.current) return
      locked.current = true; setBusy(true)
      try {
        await runAction(() => services.clientService.deactivate(pending), { message: 'Client deactivation confirmed.' })
        await reload()
      } catch { /* Keep the original review; the shared action banner reports the error. */ }
      finally { locked.current = false; setBusy(false) }
    }} aria-label={busy ? 'Saving' : 'Save original request'} className="primary-button">{busy ? <SavingLabel /> : 'Save'}</button>
  </SaveRecoveryPanel>
}
