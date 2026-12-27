import { useCheckedClient } from './useClientDecision.js'
import { useEffect, useRef, useState } from 'react'
import { rejectedReview, unsavedEdits } from '../../app/rejectedReview.js'
import ConflictReview from '../../components/ConflictReview.jsx'
import { useEditGuard } from '../../components/EditGuardProvider.jsx'
import FixedWeeklySchedule from './FixedWeeklySchedule.jsx'

const scheduleKey = (version, purchaseId, purchaseVersion) => JSON.stringify([version, purchaseId, purchaseVersion])
const describe = slot => `${slot.day} · ${slot.from}–${slot.to}`

export default function ApiFixedWeeklySchedule({ onDirtyChange, client, workflow, editable, editing, disabled, onEditing, loading = false, saveDisabled = false }) {
  const checked = useCheckedClient()
  const { activeEdit } = useEditGuard()
  const [draft, setDraft] = useState(null)
  const [saved, setSaved] = useState(false)
  const submittedVersion = useRef(null)
  const baseline = useRef(null)
  const finishing = useRef(false)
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
        if (snapshot) { finishing.current = false; setSaved(false); setDraft(null) }
      }).catch(() => {})
    }
  }, [saved, activeEdit, workflow, client.version])
  return <FixedWeeklySchedule onDirtyChange={onDirtyChange} onRetired={() => { baseline.current.changed = true }}
    reviewKey={scheduleKey(checked?.version, checked?.package?.id, checked?.package?.version)} key={client.id} slots={client.fixedWeeklySchedule} editable={editable && !saved} recordLoading={loading} saveDisabled={saveDisabled}
    editing={editing} editDisabled={disabled} uncertain={draft?.uncertain}
    onBeginEdit={() => {
      const pending = workflow.pending?.()
      baseline.current = { slots: client.fixedWeeklySchedule, reviewed: pending?.reviewed,
        version: client.version, purchaseId: client.package?.id, purchaseVersion: client.package?.version }
      setDraft(pending ? { slots: pending.slots, uncertain: true } : null)
      onEditing(true)
      return pending?.slots
    }} onEndEdit={() => onEditing(false)}
    onReviewSave={async (slots, isCurrent) => {
      const current = await workflow.review()
      if (!isCurrent()) return
      if (current.uncertain) throw new Error('Reopen Edit to check your unconfirmed schedule.')
      const { version, purchaseId, purchaseVersion, slots: original } = baseline.current
      const review = current.reviewed
      if (purchaseId && purchaseId !== review.purchaseId) {
        throw new Error(unsavedEdits('The package changed', 'reopen Edit to review the new schedule'))
      }
      const changed = version !== review.version || (purchaseVersion != null && purchaseVersion !== review.purchaseVersion)
      const saved = new Map(current.slots.map(slot => [slot.id, slot]))
      if (saved.size !== slots.length || slots.some(slot => !saved.has(slot.id))) {
        throw new Error(unsavedEdits('The weekly schedule changed', 'reopen Edit to review the new slots'))
      }
      if ((changed || original.some(slot => describe(saved.get(slot.id)) !== describe(slot))) && !baseline.current.changed) {
        // Stop the first stale preview. A later deliberate Save presents both
        // the authoritative times and the original proposal before writing.
        baseline.current.changed = true
        throw new Error(unsavedEdits('The weekly schedule changed', 'review the latest times before saving'))
      }
      baseline.current.reviewed = current.reviewed
      const preview = await workflow.preview({ reviewed: current.reviewed, slots }).catch(error => {
        if (isCurrent() && rejectedReview(error)) baseline.current.changed = true
        throw error
      })
      const count = preview.updatedSessions
      const affected = `${count} eligible upcoming session${count === 1 ? '' : 's'}, including manual changes`
      return {
        comparisonRevision: baseline.current.changed
          ? scheduleKey(review.version, review.purchaseId, review.purchaseVersion) : undefined,
        message: preview.outcome === 'requested' ? `Send the new weekly schedule for owner approval to update ${affected}?` : `Apply the new weekly schedule to ${affected}?`,
        detail: baseline.current.changed && <ConflictReview fields={slots.map((slot, index) =>
          [`Session ${index + 1}`, describe(saved.get(slot.id)), describe(slot)])} />,
      }
    }} onSave={async slots => {
      try {
        const result = await workflow.save({ reviewed: baseline.current.reviewed, slots, ...(draft?.uncertain && { retryOnly: true }) })
        setSaved(true)
        return result
      } catch (failure) {
        if (rejectedReview(failure)) baseline.current.changed = true
        setDraft(current => ({ ...current, slots, uncertain: failure.commandPending ?? !(failure.status >= 400 && failure.status < 500) }))
        throw failure
      }
    }} />
}
