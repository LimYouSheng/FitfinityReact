import { DeactivateMenuItem } from '../../components/LifecycleAction.jsx'
import useReviewLifetime from '../../hooks/useReviewLifetime.js'
import { useRef, useState } from 'react'
import { useActionConfirmation } from '../../components/ActionConfirmationProvider.jsx'

export default function ClientDeactivationButton({ disabled, onReview, onDeactivate }) {
  const confirm = useActionConfirmation()
  const locked = useRef(false)
  const [busy, setBusy] = useState(false)
  const [uncertain, setUncertain] = useState(false)
  const [saved, setSaved] = useState(false)
  const beginReview = useReviewLifetime(disabled)
  if (saved) return null
  return <DeactivateMenuItem label={uncertain ? 'Check Deactivation' : 'Deactivate Client'} busy={busy} checking="Checking Client" disabled={disabled} onClick={async () => {
    if (locked.current) return
    locked.current = true; setBusy(true)
    const isCurrent = beginReview()
    let submitted = false
    try {
      const { reviewed, uncertain: pending } = await onReview()
      if (!isCurrent()) return
      const commit = async () => {
        if (!isCurrent()) return
        submitted = true
        await onDeactivate(reviewed)
        setSaved(true); setUncertain(false)
      }
      if (pending) await commit()
      else await confirm({ busyLabel: 'Deactivating', title: `Deactivate ${reviewed.name}?`, danger: true, confirmLabel: 'Deactivate Client',
        message: `The client will become inactive and remain visible to the assigned trainer. ${reviewed.purchases.filter(p => p.status === 'active').length} active purchased packages will be deactivated. Retained sessions and credits stay unchanged.` }, commit)
    } catch (error) { setUncertain(submitted && !(error.status >= 400 && error.status < 500)) }
    finally { locked.current = false; setBusy(false) }
  }} />
}
