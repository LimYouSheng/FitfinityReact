import { actionAvailable } from '../../hooks/useSubmissionAccess.js'
import { useClientDecision } from './useClientDecision.js'
import { useRef, useState } from 'react'
import ConfirmDialog from '../../components/ConfirmDialog.jsx'
import { DeactivateMenuItem } from '../../components/LifecycleAction.jsx'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import { lifecycleFailure } from '../../app/lifecycleFailure.js'
import useOpeningReview from '../../hooks/useOpeningReview.js'
import useReviewLifetime from '../../hooks/useReviewLifetime.js'

export default function ClientDeactivationButton({ allowed = true, clientName, recordId, disabled, saveDisabled = false, onReview, onDeactivate }) {
  const [draft, setDraft] = useState(null)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const locked = useRef(false)
  const beginReview = useReviewLifetime(disabled, recordId)
  const opening = useOpeningReview(disabled || !allowed, recordId)
  const available = actionAvailable(allowed, saving)
  useClientDecision(draft?.reviewed, saving || saved || draft?.uncertain, () => setDraft(null))
  const commit = async value => {
    if (locked.current || !value.current() || saveDisabled) return
    locked.current = true
    setSaving(true)
    try {
      if (value.uncertain) await onDeactivate(value.reviewed, true)
      else await onDeactivate(value.reviewed)
      setSaved(true)
    } catch (error) {
      const { uncertain, retryable } = lifecycleFailure(error)
      setDraft(uncertain || retryable ? { ...value, uncertain } : null)
    } finally { setSaving(false); locked.current = false }
  }
  const open = async () => {
    const current = beginReview()
    try {
      const result = await opening.read(() => onReview())
      if (!result || !current()) return
      setDraft({ ...result, current })
    } catch { /* The route reports the review failure. */ }
  }
  const count = draft?.reviewed.purchases.filter(p => p.status === 'active').length
  if (saved || (!available && !draft)) return null
  return <>
    {available && <DeactivateMenuItem label="Deactivate Client" disabled={disabled || opening.pending || Boolean(draft)} onClick={open} />}
    <ConfirmDialog open={opening.pending || Boolean(draft)} title={`Deactivate ${draft?.reviewed.name ?? clientName ?? 'Client'}?`}
      deactivation confirmLabel="Deactivate Client" busyLabel={saving && 'Deactivating'} confirmDisabled={!draft || disabled || saveDisabled}
      onCancel={() => { opening.cancel(); setDraft(null) }} onConfirm={() => commit(draft)}>
      {draft ? <p>
        {count ? `This also deactivates ${count} active package${count === 1 ? '' : 's'}` : 'There are no active packages'},
        {' '}and {draft.reviewed.trainerId ? 'sessions, credits and the assigned trainer’s viewing access' : 'sessions and credits'} stay unchanged.
      </p> : <LoadingIndicator label="Loading active purchased packages…" />}
    </ConfirmDialog>
  </>
}
