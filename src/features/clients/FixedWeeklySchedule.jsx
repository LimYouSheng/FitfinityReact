import BusyLabel from '../../components/BusyLabel.jsx'
import SavingLabel from '../../components/SavingLabel.jsx'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import useReviewLifetime from '../../hooks/useReviewLifetime.js'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import { useEffect, useState } from 'react'
import { useActionConfirmation } from '../../components/ActionConfirmationProvider.jsx'

function cloneSlots(slots) {
  return (slots ?? []).map(slot => ({ ...slot }))
}

export default function FixedWeeklySchedule({
  slots,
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
}) {
  const confirmAction = useActionConfirmation()
  const beginReview = useReviewLifetime(recordLoading || saveDisabled || !editable)
  const [draft, setDraft] = useState(() => cloneSlots(slots))
  const [saving, setSaving] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!editing) setDraft(cloneSlots(slots))
  }, [slots, editing])

  const begin = async () => {
    setError('')
    setDraft(cloneSlots(slots))
    setLoading(true)
    try {
      const reviewed = await onBeginEdit()
      if (reviewed?.slots) setDraft(cloneSlots(reviewed.slots))
    } catch (failure) { setError(failure.message) }
    finally { setLoading(false) }
  }

  const cancel = () => {
    setDraft(cloneSlots(slots))
    onEndEdit()
  }

  const save = async () => {
    if (saving || recordLoading || saveDisabled || !editable) return
    const isCurrent = beginReview()
    setError('')
    setSaving(true)
    try {
      const message = !uncertain && onReviewSave ? await onReviewSave(draft) : null
      const commit = async () => {
        if (!isCurrent()) return
        const result = await onSave(draft)

        if (result?.outcome === 'requested') {
          setDraft(cloneSlots(slots))
        }

        onEndEdit()
      }
      if (uncertain) await commit()
      else await confirmAction({
        title: 'Save fixed weekly schedule?',
        message: message ?? 'This will update the weekly times and all upcoming sessions, or send the change for owner approval when required.',
        confirmLabel: 'Save Schedule',
      }, commit)
    } catch (failure) {
      setError(failure.message)
    } finally {
      setSaving(false)
    }
  }

  const visibleSlots = recordLoading && draft.length === 0 ? [{ id: 'loading', day: 'Day' }] : draft

  return (
    <section className={`panel schedule-panel ${editing ? 'editing-section' : ''}`}>
      <div className="section-head">
        <h2>Fixed Weekly Schedule</h2>

        {editable && (!editing ? (
          <button data-action-size="edit" type="button" className="text-action" disabled={editDisabled || loading || recordLoading || saveDisabled} onClick={begin}>{loading ? <BusyLabel>Checking</BusyLabel> : 'Edit'}</button>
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

            <button data-action-size="form"
              type="button"
              className="text-action"
              disabled={saving || recordLoading || saveDisabled}
              onClick={save}
              aria-label={uncertain ? 'Check Schedule' : saving ? 'Saving' : 'Save'}
            >
              {saving ? <SavingLabel /> : uncertain ? 'Check' : 'Save'}
            </button>
          </div>
        ))}
      </div>

      {error && <FailureFeedback error={error} />}
      <div className="schedule-list">
        {visibleSlots.map((slot, index) => (
          <div className="schedule-row" key={slot.id}>
            <span>{slot.day}</span>

            {recordLoading ? <strong><LoadingIndicator label="Loading schedule times…" /></strong> : editing ? (
              <div className="time-fields">
                <input autoComplete="off"
                  aria-label={`${slot.day} from`}
                  type="time"
                  value={slot.from}
                  disabled={saving || uncertain}
                  onChange={event =>
                    setDraft(current =>
                      current.map((item, i) =>
                        i === index
                          ? { ...item, from: event.target.value }
                          : item
                      )
                    )
                  }
                />

                <input autoComplete="off"
                  aria-label={`${slot.day} to`}
                  type="time"
                  value={slot.to}
                  disabled={saving || uncertain}
                  onChange={event =>
                    setDraft(current =>
                      current.map((item, i) =>
                        i === index
                          ? { ...item, to: event.target.value }
                          : item
                      )
                    )
                  }
                />
              </div>
            ) : (
              <strong>{slot.from}–{slot.to}</strong>
            )}
          </div>
        ))}
      </div>
    </section>
  )
}
