import { rejectedReview } from '../../app/rejectedReview.js'
import { lifecycleFailure } from '../../app/lifecycleFailure.js'
import useOpeningReview from '../../hooks/useOpeningReview.js'
import { DeactivateMenuItem } from '../../components/LifecycleAction.jsx'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import { useEffect, useRef, useState } from 'react'
import { useEditGuard } from '../../components/EditGuardProvider.jsx'
import TrainerDeactivationDialog from './TrainerDeactivationDialog.jsx'

export default function ApiTrainerDeactivationButton({ trainer, workflow, disabled, saveDisabled, onEditing }) {
  const { activeEdit } = useEditGuard()
  const [draft, setDraft] = useState(null)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const locked = useRef(false), finishing = useRef(false)
  const opening = useOpeningReview(disabled, `${trainer.id}/${trainer.status}`)
  useEffect(() => {
    if (saved && !activeEdit && !finishing.current) {
      finishing.current = true
      void workflow.saved().catch(() => {})
    }
  }, [saved, activeEdit, workflow])
  if (saved) return null
  return <>

    <DeactivateMenuItem label="Deactivate Trainer" disabled={disabled || opening.pending || Boolean(draft)} onClick={async () => {
      if (locked.current) return
      locked.current = true; setError('')
      try {
        const reviewed = await opening.read(() => workflow.review())
        if (!reviewed) return
        setDraft(reviewed); onEditing(reviewed.reviewed.sessions.length > 0)
      } catch (failure) { setError(failure.message) }
      finally { locked.current = false }
    }} />
    {(opening.pending || draft) && <TrainerDeactivationDialog saveDisabled={saveDisabled} opening={opening} trainer={trainer} trainers={[]} clients={[]} sessions={[]}
      deactivateOpen reviewed={draft?.reviewed} initialReplacements={draft?.replacements} uncertain={draft?.uncertain}
      onPreview={workflow.preview}
      setDeactivateOpen={() => { setDraft(null); onEditing(false) }}
      onDeactivate={async (replacements, reviewed) => {
        try { await workflow.save({ reviewed, replacements, ...(draft?.uncertain && { retryOnly: true }) }); setSaved(true) }
        catch (failure) {
          if (rejectedReview(failure)) {
            setDraft(null)
            onEditing(false)
          } else setDraft(current => ({ ...current, reviewed, replacements, uncertain: lifecycleFailure(failure).uncertain }))
          throw failure
        }
      }} />}
    {error && <FailureFeedback error={error} />}
  </>
}
