import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import useOpeningReview from '../../hooks/useOpeningReview.js'
import LifecycleAction from '../../components/LifecycleAction.jsx'
import BusyLabel from '../../components/BusyLabel.jsx'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import { useRef, useState } from 'react'
import ConfirmDialog from '../../components/ConfirmDialog.jsx'
import { useEditGuard } from '../../components/EditGuardProvider.jsx'

// Freeze the original review on response loss; recovery reads its receipt without a new write.
export default function ApiPackageActionButton({ workflow, operation, disabled, saveDisabled = false, recordId }) {
  const { setActiveEdit, guardNavigation } = useEditGuard()
  const opening = useOpeningReview(disabled, `${recordId}/${operation}`)
  const locked = useRef(false)
  const [draft, setDraft] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const label = operation === 'deactivate' ? 'Deactivate Package' : 'Delete Upcoming Sessions'
  const close = () => { setDraft(null); setActiveEdit(null) }
  const open = async () => {
    if (locked.current || disabled) return
    locked.current = true; setBusy(true); setError('')
    try {
      const reviewed = await opening.read(() => workflow.review())
      if (!reviewed) return
      setDraft(reviewed); setActiveEdit(label)
    } catch (failure) { setError(failure.message) }
    finally { locked.current = false; setBusy(false) }
  }
  const save = async () => {
    if (locked.current || saveDisabled) return
    locked.current = true; setBusy(true); setError('')
    try {
      if (draft.uncertain) {
        const recovered = await workflow.reconcile()
        if (!recovered) { setError('The original request has no confirmed result yet. Check again.'); return }
      } else {
        const { reviewed, deleteUpcomingSessions } = draft
        await workflow.save({ reviewed, deleteUpcomingSessions })
      }
      close()
      try { await workflow.saved() }
      catch { setError('Package updated. Reopen the client to see the latest details. Do not repeat the change.') }
    } catch (failure) {
      setError(failure.message)
      setDraft(current => ({ ...current, uncertain: !(failure.status >= 400 && failure.status < 500) }))
    } finally { locked.current = false; setBusy(false) }
  }
  return <>

    {operation === 'deactivate'
      ? <LifecycleAction label={label} disabled={disabled || busy} busy={busy && !draft} onClick={open} />
      : <button data-action-size="package" type="button" className="danger-button" aria-label={label} disabled={disabled || busy} onClick={open}>{busy && !draft ? <BusyLabel /> : 'Delete Sessions'}</button>}
    {!draft && error && <FailureFeedback error={error} />}
    {(opening.pending || draft) && <ConfirmDialog open title={`${label}?`} danger busyLabel={busy && !opening.pending && 'Checking'} confirmLabel={draft?.uncertain ? 'Check Original Request' : operation === 'deactivate' ? 'Deactivate Package' : 'Delete Sessions'} confirmDisabled={!draft || busy || saveDisabled} onConfirm={save} onCancel={() => { if (opening.pending) opening.cancel(); else if (!busy) guardNavigation(close) }}>
      {draft ? <p>{draft.reviewed.name}: {draft.reviewed.eligible.length} eligible upcoming sessions.</p>
        : <div>Eligible upcoming sessions<LoadingIndicator label="Loading affected sessions…" /></div>}
      <p>Completed sessions, credits and purchased terms are retained.</p>
      {operation === 'deactivate' ? <label><input autoComplete="off" type="checkbox" checked={draft?.deleteUpcomingSessions ?? false} disabled={!draft || busy || draft.uncertain} onChange={event => setDraft(current => ({ ...current, deleteUpcomingSessions: event.target.checked }))} /> Delete upcoming sessions too (24-hour Undo restores both)</label>
        : <p>The package stays inactive. Deletion can be undone in Messages within 24 hours while the original sessions remain eligible.</p>}
      {error && <FailureFeedback error={error} />}
    </ConfirmDialog>}
  </>
}
