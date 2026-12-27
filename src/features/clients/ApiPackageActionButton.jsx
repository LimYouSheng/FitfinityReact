import { actionAvailable } from '../../hooks/useSubmissionAccess.js'
import { useClientDecision } from './useClientDecision.js'
import { deletionReviewText } from '../../app/clientPackages.js'
import { refusedEdit, rejectedReview } from '../../app/rejectedReview.js'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import useOpeningReview from '../../hooks/useOpeningReview.js'
import LifecycleAction from '../../components/LifecycleAction.jsx'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import { useLayoutEffect, useRef, useState } from 'react'
import { useEditGuard } from '../../components/EditGuardProvider.jsx'
import { useNotifications } from '../../components/NotificationProvider.jsx'
import ConfirmDialog from '../../components/ConfirmDialog.jsx'
import { formatDate } from '../../utils/date.js'

// Freeze the original review on response loss; recovery reads its receipt without a new write.
export default function ApiPackageActionButton({ allowed = true, workflow, operation, disabled, saveDisabled = false, recordId, purchase }) {
  const { runAction } = useNotifications()
  const opening = useOpeningReview(disabled || !allowed, `${recordId}/${operation}`)
  const locked = useRef(false)
  const [draft, setDraft] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const label = operation === 'deactivate' ? 'Deactivate Package' : 'Delete Upcoming Sessions'
  const { setActiveEdit } = useEditGuard()
  const available = actionAvailable(allowed, busy && draft)
  useClientDecision(draft?.reviewed, busy || draft?.uncertain, () => { setDraft(null); setError('') })
  const reviewing = Boolean(draft)
  // An ordinary directory refresh can move the purchase to history before its
  // receipt arrives. Keep this review mounted while still allowing access revocation.
  useLayoutEffect(() => {
    if (!reviewing) return
    setActiveEdit(label)
    return () => setActiveEdit(current => current === label ? null : current)
  }, [reviewing, label, setActiveEdit])
  const close = () => setDraft(null)
  const open = async () => {
    if (locked.current || disabled) return
    locked.current = true; setBusy(true); setError('')
    try {
      const reviewed = await opening.read(() => workflow.review())
      if (!reviewed) return
      setDraft(reviewed)
    } catch (failure) { setError(failure.message) }
    finally { locked.current = false; setBusy(false) }
  }
  const emptyDeletion = operation === 'delete_sessions' && draft?.reviewed.eligible.length === 0
  const save = async () => {
    if (locked.current || saveDisabled || emptyDeletion) return
    locked.current = true; setBusy(true); setError('')
    try {
      const { reviewed, deleteUpcomingSessions } = draft
      // A conflicting write refreshes the directory and may immediately remove this action.
      await runAction(async () => {
        try { await workflow.save({ reviewed, deleteUpcomingSessions, ...(draft.uncertain && { retryOnly: true }) }) }
        catch (failure) {
          if (!failure.packageActionPending) throw failure
          throw Object.assign(new Error('We couldn’t confirm this change.', { cause: failure }), { packageActionPending: true })
        }
      })
      close()
      try { await workflow.saved() }
      catch { setError('The package was updated, but its latest details couldn’t load.') }
    } catch (failure) {
      if (refusedEdit(failure) || rejectedReview(failure)) {
        close()
        return
      }
      setDraft(current => ({
        ...current,
        uncertain: failure.packageActionPending ?? (current.uncertain || !(failure.status >= 400 && failure.status < 500)),
      }))
    } finally { locked.current = false; setBusy(false) }
  }
  if (!available && !draft) return null
  return <>

    {available && (operation === 'deactivate'
      ? <LifecycleAction label={label} disabled={disabled || busy || Boolean(draft)} onClick={open} />
      : <button data-action-size="package" type="button" className="danger-button" aria-label={label} disabled={disabled || busy || Boolean(draft)} onClick={open}>Delete Sessions</button>)}
    {!draft && error && <FailureFeedback error={error} />}
    {(opening.pending || draft) && <ConfirmDialog open title={`${label}?`} deactivation={operation === 'deactivate'} danger={operation === 'delete_sessions'} busyLabel={busy && !opening.pending && (operation === 'deactivate' ? 'Deactivating' : 'Deleting')} confirmLabel={operation === 'deactivate' ? 'Deactivate Package' : 'Delete Sessions'} confirmDisabled={!draft || busy || saveDisabled || emptyDeletion} onConfirm={save} onCancel={() => { if (opening.pending) opening.cancel(); else if (!busy) close() }}>
      {!draft ? <div>Eligible upcoming sessions<LoadingIndicator label="Loading affected sessions…" /></div>
        : operation === 'deactivate' ? <>
          <p>{draft.reviewed.name}{purchase && <> · {formatDate(purchase.startDate)} – {formatDate(purchase.endDate)}</>}</p>
          {draft.reviewed.eligible.length > 0 && <label className="export-summary-option"><input autoComplete="off" type="checkbox" checked={draft.deleteUpcomingSessions} disabled={!available || busy || draft.uncertain}
            onChange={event => setDraft(current => ({ ...current, deleteUpcomingSessions: event.target.checked }))} />Delete upcoming sessions too ({draft.reviewed.eligible.length} {draft.reviewed.eligible.length === 1 ? 'session' : 'sessions'}). Undo restores both within 24 hours.</label>}
        </> : <p>{deletionReviewText(draft.reviewed.eligible.length, draft.reviewed.name)}</p>}
      {error && <FailureFeedback error={error} />}
    </ConfirmDialog>}
  </>
}
