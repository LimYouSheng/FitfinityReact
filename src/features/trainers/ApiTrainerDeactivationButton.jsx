import BusyLabel from '../../components/BusyLabel.jsx'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import useReviewLifetime from '../../hooks/useReviewLifetime.js'
import { useEffect, useRef, useState } from 'react'
import { useEditGuard } from '../../components/EditGuardProvider.jsx'
import TrainerDeactivationDialog from './TrainerDeactivationDialog.jsx'

export default function ApiTrainerDeactivationButton({ trainer, workflow, disabled, onEditing }) {
  const { activeEdit } = useEditGuard()
  const [draft, setDraft] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const locked = useRef(false), finishing = useRef(false)
  const beginReview = useReviewLifetime(disabled, `${trainer.id}/${trainer.status}`)
  useEffect(() => {
    if (saved && !activeEdit && !finishing.current) {
      finishing.current = true
      void workflow.saved().catch(() => {})
    }
  }, [saved, activeEdit, workflow])
  if (saved) return null
  return <>
    <button type="button" className="profile-menu-danger" disabled={disabled || busy} onClick={async () => {
      if (locked.current) return
      const isCurrent = beginReview()
      locked.current = true; setBusy(true); setError('')
      try {
        const reviewed = await workflow.review()
        if (!isCurrent()) return
        setDraft(reviewed); onEditing(true)
      } catch (failure) { if (isCurrent()) setError(failure.message) }
      finally { locked.current = false; setBusy(false) }
    }}>{busy ? <BusyLabel>Checking Trainer</BusyLabel> : 'Deactivate Trainer'}</button>
    {draft && <TrainerDeactivationDialog trainer={trainer} trainers={[]} clients={[]} sessions={[]}
      deactivateOpen reviewed={draft.reviewed} initialReplacements={draft.replacements} uncertain={draft.uncertain}
      onPreview={workflow.preview}
      setDeactivateOpen={() => { setDraft(null); onEditing(false) }}
      onDeactivate={async (replacements, reviewed) => {
        try { await workflow.save({ reviewed, replacements }); setSaved(true) }
        catch (failure) {
          setDraft(current => ({ ...current, reviewed, replacements, uncertain: !(failure.status >= 400 && failure.status < 500) }))
          throw failure
        }
      }} />}
    {error && <FailureFeedback error={error} />}
  </>
}
