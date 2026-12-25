import useOpeningReview from '../../hooks/useOpeningReview.js'
import { DeactivateMenuItem } from '../../components/LifecycleAction.jsx'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import { useEffect, useRef, useState } from 'react'
import { useEditGuard } from '../../components/EditGuardProvider.jsx'
import TrainerDeactivationDialog from './TrainerDeactivationDialog.jsx'

export default function ApiTrainerDeactivationButton({ trainer, workflow, disabled, saveDisabled, onEditing }) {
  const { activeEdit } = useEditGuard()
  const [draft, setDraft] = useState(null)
  const [busy, setBusy] = useState(false)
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

    <DeactivateMenuItem label={'Deactivate Trainer'} busy={busy} checking="Checking Trainer" disabled={disabled} onClick={async () => {
      if (locked.current) return
      locked.current = true; setBusy(true); setError('')
      try {
        const reviewed = await opening.read(() => workflow.review())
        if (!reviewed) return
        setDraft(reviewed); onEditing(true)
      } catch (failure) { setError(failure.message) }
      finally { locked.current = false; setBusy(false) }
    }} />
    {(opening.pending || draft) && <TrainerDeactivationDialog saveDisabled={saveDisabled} opening={opening} trainer={trainer} trainers={[]} clients={[]} sessions={[]}
      deactivateOpen reviewed={draft?.reviewed} initialReplacements={draft?.replacements} uncertain={draft?.uncertain}
      onPreview={workflow.preview}
      setDeactivateOpen={() => { setDraft(null); onEditing(false) }}
      onDeactivate={async (replacements, reviewed) => {
        try { await workflow.save({ reviewed, replacements }); setSaved(true) }
        catch (failure) {
          setDraft(current => ({ ...current, reviewed, replacements, uncertain: Boolean(failure.commandPending) || !(failure.status >= 400 && failure.status < 500) }))
          throw failure
        }
      }} />}
    {error && <FailureFeedback error={error} />}
  </>
}
