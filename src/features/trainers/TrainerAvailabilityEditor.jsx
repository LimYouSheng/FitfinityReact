import BusyLabel from '../../components/BusyLabel.jsx'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import { useRef, useState } from 'react'
import AvailabilityEditor from '../../components/AvailabilityEditor.jsx'
import { useActionConfirmation } from '../../components/ActionConfirmationProvider.jsx'
import { availabilityBlockError } from '../../app/availability.js'
import { availabilityBlocks, validateAvailability } from '../../app/scheduleChanges.js'
import useReviewLifetime from '../../hooks/useReviewLifetime.js'

export default function TrainerAvailabilityEditor({ policy, availability, recovery, onSave, onCancel, saveDisabled = false }) {
  const confirm = useActionConfirmation()
  const beginReview = useReviewLifetime(saveDisabled)
  const [blocks, setBlocks] = useState(() => recovery?.blocks ?? availabilityBlocks(availability))
  const [days, setDays] = useState([])
  const [from, setFrom] = useState(policy.availability.from)
  const [to, setTo] = useState(policy.availability.to)
  const [error, setError] = useState('')
  const [pending, setPending] = useState(Boolean(recovery))
  const [busy, setBusy] = useState(false)
  const locked = useRef(false)
  const reset = () => { setBlocks([]); setDays([]); setFrom(policy.availability.from); setTo(policy.availability.to); setError('') }
  const save = async () => {
    if (locked.current || saveDisabled) return
    const isCurrent = beginReview()
    locked.current = true
    setError('')
    try {
      if (days.length) throw new Error('Add the selected days with Add Time, or deselect them before saving.')
      validateAvailability(blocks)
      await confirm({ busyLabel: 'Saving', title: 'Save availability?',
        message: `${blocks.length ? 'Save these availability blocks' : 'Set every day to unavailable'} without changing existing bookings?`,
        confirmLabel: 'Save Availability' }, async () => {
        if (!isCurrent()) return
        setBusy(true)
        await onSave(blocks, pending)
      })
    } catch (failure) { setPending(Boolean(failure.commandPending)); setError(failure.message) }
    finally { locked.current = false; setBusy(false) }
  }
  return <>
    <div className="section-head">
      <h2>Edit Availability</h2>
      <div className="exercise-edit-actions">
        <button data-action-size="schedule" type="button" className="secondary-button" disabled={busy} onClick={onCancel}>Cancel</button>
        <button data-action-size="schedule" type="button" className="primary-button" disabled={busy || saveDisabled} onClick={save} aria-busy={busy}>{busy ? <BusyLabel>Save</BusyLabel> : 'Save'}</button>
      </div>
    </div>
    <fieldset className="availability-editor-fields" disabled={busy || pending}>
      <AvailabilityEditor blocks={blocks} selectedDays={days} from={from} to={to} error={error} listLabel="Proposed availability"
        onToggleDay={day => setDays(current => current.includes(day) ? current.filter(item => item !== day) : [...current, day])}
        onFrom={setFrom} onTo={setTo} onReset={reset}
        onRemove={id => setBlocks(current => current.filter(item => item.id !== id))}
        onAdd={() => {
          const block = { id: `availability-${Date.now()}-${Math.random().toString(36).slice(2)}`, days, from, to }
          const problem = availabilityBlockError(block, blocks, true)
          setError(problem)
          if (!problem) { setBlocks(current => [...current, block]); setDays([]) }
        }} />
    </fieldset>
    {error && <FailureFeedback error={error} />}
  </>
}
