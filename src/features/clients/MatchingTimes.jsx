import { offsetTime } from '../../app/availability.js'
import Field from '../../components/OnboardingField.jsx'
import SelectField from '../../components/SelectField.jsx'

export default function MatchingTimes({ choice, duration, onChange }) {
  const { groups, options, weekdays, schedule } = choice
  if (!groups) return <div className="onboarding-schedule-preview" aria-label="Fixed Weekly Schedule">
    <strong>Fixed Weekly Schedule</strong>
    {schedule.map(slot => <div key={slot.id}><span>{slot.day}</span><b>{slot.from}–{slot.to}</b></div>)}
  </div>
  const single = weekdays.length === 1
  const change = (index, window, start) => {
    const slots = options.map((o, i) => i === index ? { ...window, start } : { ...o.window, start: o.from })
    onChange({ days: slots.map(s => s.day).join(), slots })
  }
  return <section className="matching-times">
    <header><strong>Matching times</strong><span>{duration} min · {weekdays.length} per week</span></header>
    {!single && groups.length > 1 && <label className="onboarding-field">Weekly days
      <SelectField aria-label="Weekly days" value={weekdays.join()} onChange={e => onChange({ days: e.target.value, slots: [] })}>
        {groups.map(group => {
          const days = [...new Set(group.map(w => w.day))]
          return <option key={days.join()} value={days.join()}>{days.join(' & ')}</option>
        })}
      </SelectField>
    </label>}
    {options.map(({ windows, index, window, from, to, valid }, i) => {
      const last = offsetTime(window.to, -duration)
      const prefix = single ? '' : window.day + ' '
      const hint = window.day + ' · ' + (last === window.from
        ? `Only ${last} fits` : `Start between ${window.from} and ${last}`)
      return <section key={i} className="matching-day">
        <fieldset aria-label={prefix + 'Matching windows'}>
          {windows.map((w, j) => <label key={w.day + w.from + w.to}>
            <input type="radio" name={'window-' + i} checked={index === j} onChange={() => change(i, w, w.from)} />
            {w.day}<strong>{w.from}–{w.to}</strong>
          </label>)}
        </fieldset>
        <section className="matching-inputs">
          <Field label="Start time" error={valid ? undefined : hint}>
            <input type="time" autoComplete="off" aria-label={prefix + 'Start time'}
              min={window.from} max={last} value={from} onChange={e => change(i, window, e.target.value)} />
          </Field>
          <Field label="End time"><input type="time" autoComplete="off" readOnly aria-label={prefix + 'End time'} value={valid ? to : ''} /></Field>
        </section>
        {valid && <p className="onboarding-hint">{hint}</p>}
      </section>
    })}
    <div className="visually-hidden" aria-label="Fixed Weekly Schedule" aria-live="polite">
      {schedule.map(slot => <div key={slot.id}>{slot.day} {slot.from}–{slot.to}</div>)}
    </div>
  </section>
}
