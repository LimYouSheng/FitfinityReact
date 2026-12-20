import LifecycleAction from './LifecycleAction.jsx'
import Field from './OnboardingField.jsx'
import { DAYS } from '../app/availability.js'

// Native time controls may restrict opening to a small clock icon on desktop.
function openTimePicker(event) {
  if (!event.detail) return
  try { event.currentTarget.showPicker?.() }
  catch { /* The browser still provides native editing in restricted contexts. */ }
}

/** The single multi-day/time-block editor; the owning feature controls the draft. */
export default function AvailabilityEditor({
  blocks, selectedDays, from, to, error, listLabel,
  onToggleDay, onFrom, onTo, onAdd, onRemove,
}) {
  return (
    <div className="onboarding-availability">
      <Field label="Possible days" required group error={error}>
        <div className="onboarding-day-grid" aria-label="Possible days">
          {DAYS.map(day => (
            <button key={day} type="button" aria-label={day}
              aria-pressed={selectedDays.includes(day)}
              className={selectedDays.includes(day) ? 'selected' : ''}
              onClick={() => onToggleDay(day)}>{day.slice(0, 3)}</button>
          ))}
        </div>
      </Field>
      <div className="onboarding-time-row">
        <Field label="From" required><input autoComplete="off" aria-label="Availability from" type="time" onClick={openTimePicker} value={from} onChange={event => onFrom(event.target.value)} /></Field>
        <Field label="To" required><input autoComplete="off" aria-label="Availability to" type="time" onClick={openTimePicker} value={to} onChange={event => onTo(event.target.value)} /></Field>
        <button data-action-size="schedule" type="button" className="onboarding-button primary slot-plus" onClick={onAdd} aria-label="Add Time" title="Add Time">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M5 12h14M12 5v14" /></svg>
        </button>
      </div>
      {blocks.length > 0 ? (
        <div className="onboarding-preference-list" aria-label={listLabel}>
          {blocks.map(item => (
            <div className="onboarding-preference-row" key={item.id}>
              <div><strong>{item.days.join(', ')}</strong><span>{item.from}–{item.to}</span></div>
              <LifecycleAction label={`Remove ${item.days.join(', ')} ${item.from}–${item.to}`} onClick={() => onRemove(item.id)} />
            </div>
          ))}
        </div>
      ) : <p className="onboarding-hint">No availability blocks added yet.</p>}
    </div>
  )
}
