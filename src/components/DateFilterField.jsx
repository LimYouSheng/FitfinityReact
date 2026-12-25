import { useEffect, useState } from 'react'
import { validSessionDate } from '../app/sessionRules.js'
import DateField from './DateField.jsx'
import { formatDate } from '../utils/date.js'

function allowed(date, min, max) {
  return !date || (validSessionDate(date) && (!min || date >= min) && (!max || date <= max))
}

export default function DateFilterField({
  label,
  hint,
  ariaLabel,
  value,
  min,
  max,
  onChange,
}) {
  // Never put partial input, impossible dates or reversed ranges into paged reads.
  const [entry, setEntry] = useState(null)
  const typed = entry?.base === value ? entry.text : null
  // Correcting the opposite bound also commits a previously reversed date.
  const invalid = typed !== null && !allowed(typed, min, max)
  useEffect(() => {
    if (typed !== null && !invalid) onChange(typed)
  }, [invalid, onChange, typed])
  if (entry && entry.base !== value) setEntry(null)
  const update = next => {
    if (!allowed(next, min, max)) {
      setEntry({ base: value, text: next })
      return
    }
    setEntry(null)
    onChange(next)
  }
  const hasValue = Boolean(typed ?? value)
  return (
    <label className="filter-field">
      <span className="filter-label">{label}</span>
      <span className={`date-filter-control ${hasValue ? 'has-value' : ''}`}>
        <span className="date-filter-display" aria-hidden="true">
          <span className={hasValue ? 'date-filter-value' : 'date-filter-hint'}>
            {typed !== null ? (/^\d{4}-\d{2}-\d{2}$/.test(typed) ? typed.split('-').reverse().join('/') : typed) : value ? formatDate(value) : hint}
          </span>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6 3.5v3M18 3.5v3M4.5 9h15M5 5.5h14a1 1 0 0 1 1 1V20H4V6.5a1 1 0 0 1 1-1Z" />
          </svg>
        </span>
        <DateField
          aria-label={ariaLabel}
          value={typed ?? value}
          aria-invalid={invalid}
          min={min || undefined}
          max={max || undefined}
          onChange={event => update(event.target.value)}
        />
      </span>
      {invalid && <small role="alert">Enter a valid date within the range.</small>}
    </label>
  )
}
