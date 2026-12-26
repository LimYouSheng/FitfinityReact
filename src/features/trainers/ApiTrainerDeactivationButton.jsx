import { refusedEdit, rejectedReview, unsavedEdits } from '../../app/rejectedReview.js'
import { lifecycleFailure } from '../../app/lifecycleFailure.js'
import useOpeningReview from '../../hooks/useOpeningReview.js'
import { DeactivateMenuItem } from '../../components/LifecycleAction.jsx'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useEditGuard } from '../../components/EditGuardProvider.jsx'
import TrainerDeactivationDialog from './TrainerDeactivationDialog.jsx'

export default function ApiTrainerDeactivationButton({ trainer, workflow, allowed = true, disabled, saveDisabled, onEditing }) {
  const { activeEdit } = useEditGuard()
  const [draft, setDraft] = useState(null)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const locked = useRef(false), finishing = useRef(false)
  const opening = useOpeningReview(disabled || !allowed, `${trainer.id}/${trainer.status}`)
  const [submitting, setSubmitting] = useState(false)
  // A readable review keeps its replacements until the user leaves or the API
  // decides the reviewed request. Only a different record invalidates it.
  useLayoutEffect(() => {
    if (submitting || saved) return
    if (!allowed) setError('')
    if (!draft) return
    const current = trainer.id === draft.reviewed.id && trainer.version === draft.reviewed.version
    if (draft.uncertain || current) return
    setDraft(null)
    onEditing(false)
    if (allowed) setError(unsavedEdits('The trainer changed'))
  }, [allowed, trainer.id, trainer.version, draft, submitting, saved, onEditing])
  useEffect(() => {
    if (saved && !activeEdit && !finishing.current) {
      finishing.current = true
      void workflow.saved().catch(() => {})
    }
  }, [saved, activeEdit, workflow])
  if (saved || (!allowed && !draft)) return null
  return <>

    {allowed && <DeactivateMenuItem label="Deactivate Trainer" disabled={disabled || opening.pending || Boolean(draft)} onClick={async () => {
      if (locked.current) return
      locked.current = true; setError('')
      try {
        const reviewed = await opening.read(() => workflow.review())
        if (!reviewed) return
        setDraft(reviewed)
        onEditing(Boolean(reviewed.uncertain || Object.keys(reviewed.replacements ?? {}).length))
      } catch (failure) { setError(failure.message) }
      finally { locked.current = false }
    }} />}
    {(opening.pending || draft) && <TrainerDeactivationDialog replacementReadOnly={!allowed} onSelectionChange={onEditing} saveDisabled={saveDisabled} opening={opening} trainer={trainer} trainers={[]} clients={[]} sessions={[]}
      deactivateOpen reviewed={draft?.reviewed} initialReplacements={draft?.replacements} uncertain={draft?.uncertain}
      onPreview={workflow.preview}
      setDeactivateOpen={() => { setDraft(null); onEditing(false) }}
      onDeactivate={async (replacements, reviewed) => {
        setSubmitting(true)
        try { await workflow.save({ reviewed, replacements, ...(draft?.uncertain && { retryOnly: true }) }); setSaved(true) }
        catch (failure) {
          if (refusedEdit(failure) || rejectedReview(failure)) {
            setDraft(null)
            onEditing(false)
          } else setDraft(current => ({ ...current, reviewed, replacements, uncertain: lifecycleFailure(failure).uncertain }))
          throw failure
        } finally { setSubmitting(false) }
      }} />}
    {error && <FailureFeedback error={error} />}
  </>
}
