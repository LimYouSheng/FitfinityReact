import SavingLabel from '../../components/SavingLabel.jsx'
import SaveRecoveryPanel from '../../components/SaveRecoveryPanel.jsx'
import { useRef, useState } from 'react'
import usePortalActions from '../../hooks/usePortalActions.js'

export default function ExerciseLibraryRecovery({ pending, services, onRecovered }) {
  const { runAction, reload } = usePortalActions()
  const locked = useRef(false)
  const [busy, setBusy] = useState(false)
  return <SaveRecoveryPanel title="Exercise Library"><p>{pending.draft.name}</p>
    <button data-action-size="recovery" disabled={busy} onClick={async () => {
      if (locked.current) return
      locked.current = true; setBusy(true)
      try {
        const saved = await runAction(() => services.exerciseLibraryService.save(pending), { message: 'Original exercise save confirmed.' })
        await reload()
        onRecovered(saved)
      } catch (error) {
        if (error.status >= 400 && error.status < 500) { try { await reload() } catch { /* Navigation recovers the failed read. */ } }
      } finally { locked.current = false; setBusy(false) }
    }} aria-label={busy ? 'Saving' : 'Save original request'} className="primary-button">{busy ? <SavingLabel /> : 'Save'}</button>
  </SaveRecoveryPanel>
}
