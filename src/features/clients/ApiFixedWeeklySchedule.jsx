import { useEffect, useRef, useState } from 'react'
import { useEditGuard } from '../../components/EditGuardProvider.jsx'
import FixedWeeklySchedule from './FixedWeeklySchedule.jsx'

export default function ApiFixedWeeklySchedule({ client, workflow, editable, editing, disabled, onEditing, loading = false, saveDisabled = false }) {
  const { activeEdit } = useEditGuard()
  const [draft, setDraft] = useState(null)
  const [saved, setSaved] = useState(false)
  const baseline = useRef(null)
  const finishing = useRef(false)
  useEffect(() => {
    if (saved && !activeEdit && !finishing.current) {
      finishing.current = true
      void workflow.saved().then(snapshot => {
        if (snapshot) { finishing.current = false; setSaved(false); setDraft(null) }
      }).catch(() => {})
    }
  }, [saved, activeEdit, workflow])
  return <FixedWeeklySchedule key={client.id} slots={client.fixedWeeklySchedule} editable={editable && !saved} recordLoading={loading} saveDisabled={saveDisabled}
    editing={editing} editDisabled={disabled} uncertain={draft?.uncertain}
    onBeginEdit={() => {
      baseline.current = { slots: client.fixedWeeklySchedule, review: workflow.review }
      setDraft(null)
      onEditing(true)
    }} onEndEdit={() => onEditing(false)}
    onReviewSave={async (slots, isCurrent) => {
      const current = await baseline.current.review()
      if (!isCurrent()) return
      if (current.uncertain) throw new Error('Check the original weekly schedule save before editing again.')
      const original = baseline.current.slots
      if (current.slots.length !== original.length || original.some(slot => !current.slots.some(row =>
        row.id === slot.id && row.day === slot.day && row.from === slot.from && row.to === slot.to))) {
        throw new Error('The weekly schedule changed. Review the latest times before saving.')
      }
      baseline.current.reviewed = current.reviewed
      const preview = await workflow.preview({ reviewed: current.reviewed, slots })
      return preview.outcome === 'requested' ? `Send these weekly times for owner approval. ${preview.updatedSessions} eligible upcoming sessions would change after approval; approved times remain unchanged now.` : `Update these weekly times and ${preview.updatedSessions} eligible upcoming sessions. Dates and purchased terms stay unchanged.`
    }} onSave={async slots => {
      try {
        const result = await workflow.save({ reviewed: baseline.current.reviewed, slots })
        setSaved(true)
        return result
      } catch (failure) {
        setDraft(current => ({ ...current, slots, uncertain: !(failure.status >= 400 && failure.status < 500) }))
        throw failure
      }
    }} />
}
