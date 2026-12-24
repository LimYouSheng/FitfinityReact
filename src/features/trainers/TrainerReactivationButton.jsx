import BusyLabel from '../../components/BusyLabel.jsx'
import useReviewLifetime from '../../hooks/useReviewLifetime.js'
import { useRef, useState } from 'react'
import { useActionConfirmation } from '../../components/ActionConfirmationProvider.jsx'

export default function TrainerReactivationButton({ trainer, disabled, onReview, onReactivate }) {
  const confirmAction = useActionConfirmation()
  const working = useRef(false)
  const [busy, setBusy] = useState(false)
  const [uncertain, setUncertain] = useState(false)
  const [saved, setSaved] = useState(false)
  const beginReview = useReviewLifetime(disabled, `${trainer.id}/${trainer.status}`)
  if (saved) return null
  return <button type="button" className="profile-menu-reactivate" disabled={disabled || busy} onClick={async () => {
    if (working.current) return
    working.current = true
    const isCurrent = beginReview()
    let submitted = false
    try {
      const commit = async () => {
        if (!isCurrent()) return
        setBusy(true)
        const review = onReview ? await onReview() : null
        if (!isCurrent()) return
        submitted = true
        await onReactivate(review?.reviewed)
        setUncertain(false)
        setSaved(true)
      }
      if (uncertain) await commit()
      else await confirmAction({ busyLabel: 'Reactivating',
        title: `Reactivate ${trainer.name}?`,
        message: `The trainer will return to active trainer lists and can be assigned to sessions again.${onReview ? ' A fresh sign-in is required; separately disabled sign-in identities remain disabled.' : ''}`,
        confirmLabel: 'Reactivate Trainer',
      }, commit)
    } catch (error) {
      // The route reports the failure. Unknown outcomes retain the original review in the adapter.
      setUncertain((uncertain || submitted) && !(error.status >= 400 && error.status < 500))
    } finally {
      working.current = false
      setBusy(false)
    }
  }}>{busy ? <BusyLabel>Checking Trainer</BusyLabel> : uncertain ? 'Check Reactivation' : 'Reactivate Trainer'}</button>
}
