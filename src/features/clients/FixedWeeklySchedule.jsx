import { useClientConfirmation } from './useClientDecision.js'
import { openingHoursError } from '../../app/openingHours.js'
import { availabilityBlockError } from '../../app/availability.js'
import SelectField from '../../components/SelectField.jsx'
import { DAYS } from '../../app/constants.js'
import SavingLabel from '../../components/SavingLabel.jsx'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import useReviewLifetime from '../../hooks/useReviewLifetime.js'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import { hasChanges } from '../../app/edits.js'
import { useEffect, useState } from 'react'

function cloneSlots(slots) {
  return (slots ?? []).map(slot => ({ ...slot }))
}

export default function FixedWeeklySchedule({
  slots,
  onDirtyChange,
  editable,
  editing,
  editDisabled,
  onBeginEdit,
  onEndEdit,
  onSave,
  onReviewSave,
  uncertain = false,
  recordLoading = false,
  saveDisabled = false,
  reviewKey, onRetired,
}) {
  const confirmAction = useClientConfirmation(null, reviewKey, editing, recordLoading || saveDisabled, onRetired)
  // A delayed preview must never open after a permission check starts.
  // Once displayed, the same decision may pause and resume with unchanged access.
  const beginReview = useReviewLifetime(recordLoading || saveDisabled || !editable)
  const beginDecision = useReviewLifetime(!editing)
  const [initial, setInitial] = useState(() => cloneSlots(slots))
  const [draft, setDraft] = useState(() => cloneSlots(slots))
  const changed = uncertain || hasChanges(initial, draft)
  useEffect(() => {
    if (!editing) return
    onDirtyChange?.(changed)
    return () => onDirtyChange?.(false)
  }, [editing, changed, onDirtyChange])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const begin = () => {
    setError('')
    setInitial(cloneSlots(slots))
    setDraft(cloneSlots(onBeginEdit() ?? slots))
  }

  const cancel = () => {
    setDraft(cloneSlots(slots))
    onEndEdit()
  }

  const update = (index, field, value) => {
    setError('')
    setDraft(current => current.map((slot, i) => i === index ? { ...slot, [field]: value } : slot))
  }

  const save = async () => {
    if (!changed || saving || recordLoading || saveDisabled || !editable) return
    if (new Set(draft.map(slot => slot.day)).size !== draft.length) return setError('Choose a different day for each session.')
    if (!draft.length || draft.some(slot => availabilityBlockError({ days: [slot.day], from: slot.from, to: slot.to }))) return setError('Choose an end time after the start time.')
    if (!uncertain) {
      for (const [index, slot] of draft.entries()) {
        if (!hasChanges(initial[index], slot)) continue
        const error = openingHoursError(slot.day, slot.from, slot.to)
        if (error) return setError(error)
      }
    }
    let isCurrent = beginReview()
    setError('')
    setSaving(Boolean(!uncertain && onReviewSave))
    try {
      const review = !uncertain && onReviewSave ? await onReviewSave(draft, isCurrent) : null
      if (!isCurrent()) return
      setSaving(false)
      isCurrent = beginDecision()
      const commit = async () => {
        if (!isCurrent()) return
        setSaving(true)
        const result = await onSave(draft)

        if (result?.outcome === 'requested') {
          setDraft(cloneSlots(slots))
        }

        onEndEdit()
      }
      if (uncertain) await commit()
      else await confirmAction({
        title: 'Save fixed weekly schedule?',
        detail: review?.detail,
        comparisonRevision: review?.comparisonRevision,
        message: review?.message ?? 'Apply the new weekly schedule to all upcoming bookings, including manually changed dates and times?',
        confirmLabel: 'Save Schedule',
      }, commit)
    } catch (failure) {
      if (isCurrent()) setError(failure.message)
    } finally {
      setSaving(false)
    }
  }

  const currentSlots = editing ? draft : slots ?? []
  const visibleSlots = recordLoading && currentSlots.length === 0 ? [{ id: 'loading', day: 'Day' }] : currentSlots

  return (
    <section className={`panel profile-section schedule-panel ${editing ? 'editing-section' : ''}`}>
      <div className="section-head">
        <h2>Fixed Weekly Schedule</h2>

        {(editable || editing) && (!editing ? (
          <button data-action-size="edit" type="button" className="text-action" disabled={editDisabled || recordLoading} onClick={begin}>Edit</button>
        ) : (
          <div className="inline-actions">
            <button data-action-size="form"
              type="button"
              className="text-action muted-action"
              disabled={saving}
              onClick={cancel}
            >
              Cancel
            </button>

            {editable && <button data-action-size="form"
              type="button"
              className="text-action"
              disabled={!changed || saving || recordLoading || saveDisabled}
              onClick={save}
              aria-busy={saving} aria-label={saving ? 'Saving' : 'Save'}
            >
              {saving ? <SavingLabel /> : 'Save'}
            </button>}
          </div>
        ))}
      </div>

      {error && <FailureFeedback error={error} />}
      <div className="schedule-list">
        {visibleSlots.map((slot, index) => (
          <div className="schedule-row" key={slot.id}>
            {editing && !recordLoading ? <>
              <label>Day
                <SelectField aria-label={`Training day ${index + 1}`} value={slot.day}
                  disabled={!editable || saving || uncertain} onChange={event => update(index, 'day', event.target.value)}>
                  {DAYS.map(day => <option key={day} value={day}>{day}</option>)}
                </SelectField>
              </label>
              {['from', 'to'].map(field => (
                <label key={field}>{field === 'from' ? 'From' : 'To'}
                  <input autoComplete="off" type="time" aria-label={`${slot.day} ${field}`}
                    value={slot[field]} disabled={!editable || saving || uncertain}
                    onChange={event => update(index, field, event.target.value)} />
                </label>
              ))}
            </> : <>
              <span>{slot.day}</span>
              {recordLoading ? <strong><LoadingIndicator label="Loading schedule times…" /></strong> : (
                <strong>{slot.from}–{slot.to}</strong>
              )}
            </>}
          </div>
        ))}
      </div>
    </section>
  )
}
