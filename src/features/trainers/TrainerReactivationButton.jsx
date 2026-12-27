import { unsavedEdits } from '../../app/rejectedReview.js'
import BusyLabel from '../../components/BusyLabel.jsx'
import useReviewLifetime from '../../hooks/useReviewLifetime.js'
import { useRef, useState } from 'react'
import { useActionConfirmation } from '../../components/ActionConfirmationProvider.jsx'

export default function TrainerReactivationButton({ trainer, recovery, disabled, available = true, authorityPending = false, onReview, onReactivate }) {
  const reviewKey = JSON.stringify([trainer.id, trainer.version, trainer.status, trainer.name, disabled])
  const confirmAction = useActionConfirmation(reviewKey, authorityPending, disabled ? undefined : {
    revision: trainer.version, message: unsavedEdits('The trainer changed'),
  })
  const working = useRef(false)
  const [busy, setBusy] = useState(false)
  const [uncertain, setUncertain] = useState(Boolean(recovery))
  const [saved, setSaved] = useState(false)
  const beginReview = useReviewLifetime(disabled, reviewKey)
  // Keep a readable confirmation mounted when only the menu grant changes.
  if (saved || (!available && !busy)) return null
  return <button type="button" className="profile-menu-reactivate" disabled={disabled || authorityPending || busy} onClick={async () => {
    if (working.current) return
    working.current = true
    const isCurrent = beginReview()
    let submitted = false
    try {
      const commit = async () => {
        if (!isCurrent()) return
        setBusy(true)
        const review = uncertain && recovery ? recovery : onReview ? await onReview() : null
        if (!isCurrent()) return
        submitted = true
        await onReactivate(review?.reviewed, ...(uncertain || review?.uncertain ? [true] : []))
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
      setUncertain(error.commandPending ?? ((uncertain || submitted) && (!error.status || error.status >= 500)))
    } finally {
      working.current = false
      setBusy(false)
    }
  }}>{busy && uncertain ? <BusyLabel>Checking Trainer</BusyLabel> : 'Reactivate Trainer'}</button>
}
