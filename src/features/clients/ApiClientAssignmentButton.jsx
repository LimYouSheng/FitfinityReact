import useClientReviewGuard from './useClientReviewGuard.js'
import useOpeningReview from '../../hooks/useOpeningReview.js'
import BusyLabel from '../../components/BusyLabel.jsx'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import ControlIcon from '../../components/ControlIcon.jsx'
import { useEffect, useRef, useState } from 'react'
import { useEditGuard } from '../../components/EditGuardProvider.jsx'
import ReassignTrainerDialog from './ReassignTrainerDialog.jsx'

export default function ApiClientAssignmentButton({ client, workflow, timeZone, disabled, saveDisabled = false, onEditing }) {
  const { activeEdit } = useEditGuard()
  const [draft, setDraft] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const submittedVersion = useRef(null)
  const locked = useRef(false), finishing = useRef(false)
  const opening = useOpeningReview(disabled, `${client.id}/${client.status}`)
  useClientReviewGuard(Boolean(draft) && !saved, onEditing)
  useEffect(() => {
    // An interrupted post-save read may be repaired by a later portal refresh.
    // Only release this guard when a newer server version proves the change.
    if (saved && finishing.current && submittedVersion.current != null && client.version > submittedVersion.current) {
      finishing.current = false
      setSaved(false)
      setDraft(null)
      return
    }
    if (saved && !activeEdit && !finishing.current) {
      submittedVersion.current = client.version
      finishing.current = true
      void workflow.saved().then(snapshot => {
        // A fresh directory permits another reassignment of this same client.
        // Failed refreshes retain the confirmed state until the portal recovers.
        if (snapshot) { finishing.current = false; setSaved(false) }
      }).catch(() => {})
    }
  }, [saved, activeEdit, workflow, client.version])
  if (saved) return null
  return <>

    <button type="button" className="pencil-button" aria-label={busy ? 'Checking Trainers' : 'Reassign Trainer'} disabled={disabled || busy} onClick={async () => {
      if (locked.current) return
      locked.current = true; setBusy(true); setError('')
      try {
        const reviewed = await opening.read(() => workflow.review())
        if (!reviewed) return
        setDraft(reviewed)
      } catch (failure) { setError(failure.message) }
      finally { locked.current = false; setBusy(false) }
    }}>{busy ? <BusyLabel /> : <ControlIcon name="pencil" />}</button>
    {(opening.pending || draft) && <ReassignTrainerDialog opening={opening} client={client} purchaseId={draft?.reviewed.purchases[0].id} trainers={[]} sessions={[]} timeZone={timeZone}
      saveDisabled={saveDisabled}
      reviewed={draft?.reviewed} initialTrainerId={draft?.trainerId} uncertain={draft?.uncertain}
      onSave={async value => {
        try { await workflow.save(draft.uncertain ? { ...value, retryOnly: true } : value); setSaved(true) }
        catch (failure) {
          setDraft(current => ({ ...current, trainerId: value.trainerId, uncertain: failure.commandPending ?? !(failure.status >= 400 && failure.status < 500) }))
          throw failure
        }
      }} onClose={() => setDraft(null)} />}
    {error && <FailureFeedback error={error} />}
  </>
}
