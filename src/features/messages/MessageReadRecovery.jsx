import { useRef, useState } from 'react'
import usePortalActions from '../../hooks/usePortalActions.js'

export default function MessageReadRecovery({ pending, services, renewal = false, cancellation = false, resolution = false }) {
  const { runAction, reload } = usePortalActions()
  const [busy, setBusy] = useState(false)
  const locked = useRef(false)
  return <section><h1>Messages</h1><p>{resolution ? 'A previous request decision needs checking before another decision can be made.' : cancellation ? 'A previous request cancellation needs checking before another request can be cancelled.' : renewal ? 'A previous renewal removal needs checking before another follow-up can be removed.' : 'A previous read-state change needs checking before another message can be changed.'}</p>
    <button disabled={busy} onClick={async () => {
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
    }} aria-label={busy ? 'Checking Message…' : resolution ? 'Check Request Decision' : cancellation ? 'Check Request Cancellation' : renewal ? 'Check Renewal Removal' : 'Check Message Read State'} className="secondary-button">{busy ? 'Checking Message…' : resolution ? "Check Decision" : cancellation ? "Check Cancellation" : renewal ? "Check Removal" : "Check Read State"}</button>
  </section>
}
