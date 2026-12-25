import { useEffect, useRef, useState } from 'react'
import { useEditGuard } from '../../components/EditGuardProvider.jsx'
import FixedWeeklySchedule from './FixedWeeklySchedule.jsx'

export default function ApiFixedWeeklySchedule({ client, workflow, editable, editing, disabled, onEditing, loading = false, saveDisabled = false }) {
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
  return <FixedWeeklySchedule key={client.id} slots={client.fixedWeeklySchedule} editable={editable && !saved} recordLoading={loading} saveDisabled={saveDisabled}
    editing={editing} editDisabled={disabled} uncertain={draft?.uncertain}
    onBeginEdit={() => {
      const pending = workflow.pending?.()
      baseline.current = { slots: client.fixedWeeklySchedule, review: workflow.review, reviewed: pending?.reviewed }
      setDraft(pending ? { slots: pending.slots, uncertain: true } : null)
      onEditing(true)
      return pending?.slots
    }} onEndEdit={() => onEditing(false)}
    onReviewSave={async (slots, isCurrent) => {
      const current = await baseline.current.review()
      if (!isCurrent()) return
      if (current.uncertain) throw new Error('Reopen Edit to check your unconfirmed schedule.')
      const original = baseline.current.slots
      if (current.slots.length !== original.length || original.some(slot => !current.slots.some(row =>
        row.id === slot.id && row.day === slot.day && row.from === slot.from && row.to === slot.to))) {
        throw new Error('The weekly schedule changed. Review the latest times before saving.')
      }
      baseline.current.reviewed = current.reviewed
      const preview = await workflow.preview({ reviewed: current.reviewed, slots })
      const count = preview.updatedSessions
      const affected = `${count} eligible upcoming session${count === 1 ? '' : 's'}, including manual changes`
      return preview.outcome === 'requested' ? `Send the new weekly schedule for owner approval to update ${affected}?` : `Apply the new weekly schedule to ${affected}?`
    }} onSave={async slots => {
      try {
        const result = await workflow.save({ reviewed: baseline.current.reviewed, slots, ...(draft?.uncertain && { retryOnly: true }) })
        setSaved(true)
        return result
      } catch (failure) {
        setDraft(current => ({ ...current, slots, uncertain: failure.commandPending ?? !(failure.status >= 400 && failure.status < 500) }))
        throw failure
      }
    }} />
}
