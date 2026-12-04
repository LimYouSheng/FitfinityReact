import SavingLabel from '../../components/SavingLabel.jsx'
import SaveRecoveryPanel from '../../components/SaveRecoveryPanel.jsx'
import { useRef, useState } from 'react'
import usePortalActions from '../../hooks/usePortalActions.js'

export default function MessageReadRecovery({ pending, services, renewal = false, cancellation = false, resolution = false }) {
  const { runAction, reload } = usePortalActions()
  const [busy, setBusy] = useState(false)
  const locked = useRef(false)
  return <SaveRecoveryPanel title="Messages">
    <button data-action-size="recovery" disabled={busy} onClick={async () => {
      if (locked.current) return
      locked.current = true; setBusy(true)
      try {
        const operation = resolution ? 'resolve' : cancellation ? 'cancel' : renewal ? 'dismissRenewal' : pending.read ? 'markRead' : 'markUnread'
        const input = resolution ? { id: pending.id, expectedVersion: pending.expectedVersion, decision: pending.decision } : renewal ? { id: pending.id, expectedClientVersion: pending.expectedClientVersion } : { id: pending.id, expectedVersion: pending.expectedVersion }
        await runAction(() => ((cancellation || resolution) ? services.requestService : services.messageService)[operation](input), { message: resolution ? 'Request decision confirmed.' : cancellation ? 'Request cancellation confirmed.' : renewal ? 'Renewal removal checked.' : 'Message read state confirmed.' })
        await reload()
      } catch (error) {
        // A definitive cancellation rejection releases its pending command. Refresh the decision.
        if ((cancellation || resolution) && error.status >= 400 && error.status < 500) { try { await reload() } catch { /* Navigation recovers the failed read. */ } }
      }
      finally { locked.current = false; setBusy(false) }
    }} aria-label={busy ? 'Saving' : 'Save original request'} className="primary-button">{busy ? <SavingLabel /> : 'Save'}</button>
  </SaveRecoveryPanel>
}
