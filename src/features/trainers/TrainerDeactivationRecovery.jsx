import SavingLabel from '../../components/SavingLabel.jsx'
import SaveRecoveryPanel from '../../components/SaveRecoveryPanel.jsx'
import { useRef, useState } from 'react'
import usePortalActions from '../../hooks/usePortalActions.js'

export default function TrainerDeactivationRecovery({ pending, services }) {
  const { runAction, reload } = usePortalActions()
  const locked = useRef(false), [busy, setBusy] = useState(false)
  return <SaveRecoveryPanel title="Trainer Deactivation">
    <p className="assessment-answer"><strong>Trainer</strong><span>{pending.reviewed.name}</span></p>
    <button data-action-size="recovery" type="button" disabled={busy} onClick={async () => {
      if (locked.current) return
      locked.current = true; setBusy(true)
      try {
        await runAction(() => services.trainerService.deactivate({ id: pending.id, reviewed: pending.reviewed, replacements: pending.replacements }), { message: 'Trainer deactivation confirmed.' })
        await reload()
      } catch (error) { if (error.status >= 400 && error.status < 500) await reload() }
      finally { locked.current = false; setBusy(false) }
    }} aria-label={busy ? 'Saving' : 'Save original request'} className="primary-button">{busy ? <SavingLabel /> : 'Save'}</button>
  </SaveRecoveryPanel>
}
