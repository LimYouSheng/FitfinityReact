import SavingLabel from '../../components/SavingLabel.jsx'
import SaveRecoveryPanel from '../../components/SaveRecoveryPanel.jsx'
import { useRef, useState } from 'react'
import usePortalActions from '../../hooks/usePortalActions.js'

export default function SessionChangeRecovery({ pending, services }) {
  const { runAction, reload } = usePortalActions()
  const locked = useRef(false)
  const [busy, setBusy] = useState(false)
  return <SaveRecoveryPanel title="Session change">
    <button data-action-size="recovery" disabled={busy} onClick={async () => {
      if (locked.current) return
      locked.current = true; setBusy(true)
      try {
        const input = { sessionId: pending.sessionId, reviewed: pending.reviewed, ...(pending.kind === 'time' ? { patch: pending.patch } : { replacementTrainerId: pending.patch.replacementTrainerId }) }
        await runAction(() => services.sessionService[pending.kind === 'time' ? 'requestTimeChange' : 'requestTrainerChange'](input), { message: 'Original session change confirmed.' })
        await reload()
      } catch (error) {
        if (error.status >= 400 && error.status < 500) { try { await reload() } catch { /* Navigation recovers the failed read. */ } }
      } finally { locked.current = false; setBusy(false) }
    }} aria-label={busy ? 'Saving' : 'Save original request'} className="primary-button">{busy ? <SavingLabel /> : 'Save'}</button>
  </SaveRecoveryPanel>
}
