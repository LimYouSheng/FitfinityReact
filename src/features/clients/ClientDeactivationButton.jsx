import { useRef, useState } from 'react'
import ConfirmDialog from '../../components/ConfirmDialog.jsx'
import { DeactivateMenuItem } from '../../components/LifecycleAction.jsx'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import { lifecycleFailure } from '../../app/lifecycleFailure.js'
import useOpeningReview from '../../hooks/useOpeningReview.js'
import useReviewLifetime from '../../hooks/useReviewLifetime.js'

export default function ClientDeactivationButton({ clientName, recordId, disabled, saveDisabled = false, onReview, onDeactivate }) {
  const [draft, setDraft] = useState(null)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const locked = useRef(false)
  const beginReview = useReviewLifetime(disabled, recordId)
  const opening = useOpeningReview(disabled, recordId)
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
  const count=draft?.reviewed.purchases.filter(p=>p.status==='active').length
  if (saved) return null
  return <>
    <DeactivateMenuItem label="Deactivate Client" busy={opening.pending || saving}
      checking="Checking Client" disabled={disabled || Boolean(draft)} onClick={open} />
    <ConfirmDialog open={opening.pending || Boolean(draft)} title={`Deactivate ${draft?.reviewed.name ?? clientName ?? 'Client'}?`}
      danger confirmLabel="Deactivate Client" busyLabel={saving && 'Deactivating'} confirmDisabled={!draft || disabled || saveDisabled}
      onCancel={() => { opening.cancel(); setDraft(null) }} onConfirm={() => commit(draft)}>
      <p>{draft ? (count ? `This will deactivate ${count} active package${count===1?'':'s'}. ` : 'There are no active packages. ') : <LoadingIndicator label="Loading active purchased packages…" />}Sessions and credits stay unchanged.{draft?.reviewed.trainerId && ' The assigned trainer can still view this client.'}</p>
    </ConfirmDialog>
  </>
}
