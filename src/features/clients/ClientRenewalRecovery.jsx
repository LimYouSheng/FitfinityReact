import SavingLabel from '../../components/SavingLabel.jsx'
import SaveRecoveryPanel from '../../components/SaveRecoveryPanel.jsx'
import { formatDate } from '../../utils/date.js'
import { useRef, useState } from 'react'
import usePortalActions from '../../hooks/usePortalActions.js'

export default function ClientRenewalRecovery({ pending, services }) {
  const { runAction, reload } = usePortalActions()
  const locked = useRef(false)
  const [busy, setBusy] = useState(false)
  return <SaveRecoveryPanel title="Package Addition">
    <p>{pending.draft.packageName} · Available from {formatDate(pending.draft.startDate)}</p>
    <p className="assessment-answer"><strong>Client</strong><span>{pending.draft.clientName ?? 'This client'}</span></p>
    <button data-action-size="recovery" type="button" disabled={busy} onClick={async () => {
      if (locked.current) return
      locked.current = true; setBusy(true)
      try {
        await runAction(() => services.clientService.renewPackage(pending), { message: 'Package addition confirmed.' })
        await reload()
      } catch (error) {
        if (error.status >= 400 && error.status < 500) await reload()
      } finally { locked.current = false; setBusy(false) }
    }} aria-label={busy ? 'Saving' : 'Save original request'} className="primary-button">{busy ? <SavingLabel /> : 'Save'}</button>
  </SaveRecoveryPanel>
}
