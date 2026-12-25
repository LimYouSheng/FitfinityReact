import { validSessionDate } from '../app/sessionRules.js'
import { today } from '../app/clock.js'
import ControlIcon from './ControlIcon.jsx'
import { useId, useRef, useState } from 'react'
import { formatDate } from '../utils/date.js'
import FieldPopover from './FieldPopover.jsx'
import SelectField from './SelectField.jsx'
import useFieldActivation from '../hooks/useFieldActivation.js'

const iso = date => date.toISOString().slice(0, 10)
const months = Array.from({ length: 12 }, (_, month) => new Intl.DateTimeFormat('en-SG', { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2000, month, 1))))
const weekdays = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']

/** ISO values remain the form contract; the compact calendar replaces OS date-picker sheets. */
export default function DateField({ value = '', onChange, min, max, ...props }) {
  const ref = useRef(null)
  const openedWithKeyboard = useRef(false)
  const id = useId()
  const [open, setOpen] = useState(false)
  const [month, setMonth] = useState('')
  const lower = validSessionDate(min) ? min : undefined
  const upper = validSessionDate(max) ? max : undefined
  const show = event => {
    event.preventDefault()
    if (ref.current?.matches(':disabled')) return
    openedWithKeyboard.current = event.type === 'keydown'
    if (!openedWithKeyboard.current && document.activeElement?.matches('input,textarea')) document.activeElement.blur()
    const initial = validSessionDate(value) ? value : lower || today()
    const candidate = lower && initial < lower ? lower : upper && initial > upper ? upper : initial
    setMonth(candidate.slice(0, 7))
    setOpen(true)
  }
  const activation = useFieldActivation(show)
  const select = next => {
    onChange?.({ target: { value: next, name: props.name }, currentTarget: { value: next, name: props.name } })
    setOpen(false)
    if (openedWithKeyboard.current) ref.current?.focus({ preventScroll: true })
  }
  const [year, monthNumber] = (month || '2000-01').split('-').map(Number)
  const offset = new Date(Date.UTC(year, monthNumber - 1, 1)).getUTCDay()
  const days = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate()
  const minimumYear = lower ? Number(lower.slice(0, 4)) : Math.min(1900, year)
  const maximumYear = upper ? Number(upper.slice(0, 4)) : Math.max(new Date().getFullYear() + 10, year)
  const changeMonth = delta => setMonth(iso(new Date(Date.UTC(year, monthNumber - 1 + delta, 1))).slice(0, 7))
  return <span className="date-field">
    <input {...props} autoComplete="off" ref={ref} value={/^\d{4}-\d{2}-\d{2}$/.test(value) ? value.split('-').reverse().join('/') : value} type="text" inputMode="numeric" placeholder={props.placeholder ?? 'DD/MM/YYYY'}
      maxLength={10} pattern="[0-9]{2}/[0-9]{2}/[0-9]{4}" min={min} max={max} onChange={event => {
        const entered = event.target.value
        const digits = entered.replace(/[ /.-]/g, '')
        const next = /^\d{4}-\d{2}-\d{2}$/.test(entered) ? entered : /^\d{8}$/.test(digits) ? `${digits.slice(4)}-${digits.slice(2, 4)}-${digits.slice(0, 2)}` : entered
        onChange?.({ target: { value: next, name: props.name }, currentTarget: { value: next, name: props.name } })
      }}
      aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? id : undefined}
      {...activation}
      onKeyDown={event => { if (event.key === 'Enter' || event.key === 'ArrowDown') show(event) }} />
    {open && <FieldPopover anchorRef={ref} onClose={() => setOpen(false)}
      initialFocus={openedWithKeyboard.current ? '.date-calendar-grid>button:enabled' : '.date-calendar-actions button:last-child'}
      onKeyDown={event => {
        if (!/^\d$/.test(event.key) || event.altKey || event.ctrlKey || event.metaKey || event.target.closest('.field-popover:not(.date-calendar)')) return
        event.preventDefault()
        setOpen(false)
        ref.current.focus({ preventScroll: true })
        onChange?.({ target: { value: event.key, name: props.name }, currentTarget: { value: event.key, name: props.name } })
      }} width={310} fitContent role="dialog" id={id} aria-label={`${props['aria-label'] ?? 'Date'} calendar`} className="date-calendar">
      <div className="date-calendar-heading">
        <button type="button" aria-label="Previous month" onClick={() => changeMonth(-1)} disabled={Boolean(lower && month <= lower.slice(0, 7))} className="icon-button"><ControlIcon name="back" /></button>
        <SelectField aria-label="Calendar picker month" value={monthNumber} onChange={event => setMonth(`${year}-${String(event.target.value).padStart(2, '0')}`)}>
          {months.map((label, index) => <option key={label} value={index + 1}>{label}</option>)}
        </SelectField>
        <SelectField aria-label="Calendar picker year" value={year} onChange={event => setMonth(`${event.target.value}-${String(monthNumber).padStart(2, '0')}`)}>
          {Array.from({ length: Math.max(1, maximumYear - minimumYear + 1) }, (_, index) => <option key={minimumYear + index}>{minimumYear + index}</option>)}
        </SelectField>
        <button type="button" aria-label="Next month" onClick={() => changeMonth(1)} disabled={Boolean(upper && month >= upper.slice(0, 7))} className="icon-button"><ControlIcon name="next" /></button>
      </div>
      <div className="date-calendar-grid">
        {weekdays.map(day => <span key={day} aria-hidden="true">{day}</span>)}
        {Array.from({ length: offset }, (_, index) => <span key={`empty-${index}`} />)}
        {Array.from({ length: days }, (_, index) => {
          const date = `${month}-${String(index + 1).padStart(2, '0')}`
          return <button type="button" key={date} aria-label={formatDate(date)} aria-pressed={date === value}
            disabled={Boolean((lower && date < lower) || (upper && date > upper))} onClick={() => select(date)}>{index + 1}</button>
        })}
      </div>
      <div className="date-calendar-actions"><button type="button" onClick={() => select('')} className="secondary-button">Clear</button><button type="button" onClick={() => { setOpen(false); ref.current?.focus({ preventScroll: true }) }} className="secondary-button">Close</button></div>
    </FieldPopover>}
  </span>
}
