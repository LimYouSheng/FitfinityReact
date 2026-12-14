import { clientIsActive } from '../../app/clientActivity.js'
import usePendingResource from '../../hooks/usePendingResource.js'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import ControlIcon from '../../components/ControlIcon.jsx'
import { managesOperations } from '../../app/permissions.js'
import SelectField from '../../components/SelectField.jsx'
import Panel from '../../components/Panel.jsx'
import ModalPortal from '../../components/ModalPortal.jsx'
import StatusBadge from '../../components/StatusBadge.jsx'
import { calendarSelection, calendarDays, calendarPeriods, calendarSessions, shiftCalendarDate } from '../../app/calendar.js'
import { sessionStatus } from '../../app/sessionRules.js'
import { formatDate, formatMonth, parseDateOnly, weekday } from '../../utils/date.js'

const shortFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const longFormat = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
const shortDate = day => shortFormat.format(parseDateOnly(day))
const summary = count => count + (count === 1 ? ' session' : ' sessions')
const countLabel = count => count === 1 ? 'session' : 'sessions'

function SessionIcon() {
  return <svg className="session-count-icon" aria-hidden="true" viewBox="0 0 24 24" fill="currentColor">
    <rect x="0" y="10" width="24" height="4" rx="1" />
    <rect x="2" y="6" width="3" height="12" rx="1" />
    <rect x="6" y="3" width="3.5" height="18" rx="1" />
    <rect x="14.5" y="3" width="3.5" height="18" rx="1" />
    <rect x="19" y="6" width="3" height="12" rx="1" />
  </svg>
}

function jumpToDay(day) {
  const target = document.getElementById(`agenda-${day}`)
  target?.focus({ preventScroll: true })
  target?.scrollIntoView({ block: 'start' })
}

function CalendarDay({ day, today, count, month, trainer, pending, onOpenDay, column }) {
  const current = day === today ? 'date' : undefined
  const date = <span className="calendar-day-head">
    <time dateTime={day}>{month ? Number(day.slice(-2)) : <>
      <span className="date-short">{weekday(day).slice(0, 3)} {shortDate(day)}</span>
      <span className="date-long">{longFormat.format(parseDateOnly(day))}</span>
    </>}</time>
    {current && <span className={month ? 'visually-hidden' : 'today-label'}>Today</span>}
  </span>
  return <section data-date={day} aria-current={current} style={column ? { gridColumnStart: column } : undefined}
    className={`calendar-day${day < today ? ' calendar-past' : ''}${current ? ' calendar-today' : ''}`}>
    {count && trainer ? <>
      {date}
      <button type="button" className="agenda-jump" aria-label={`Jump to ${day}, ${summary(count)}`}
        aria-controls={`agenda-${day}`} onClick={() => jumpToDay(day)}><span /></button>
    </> : count ? <button type="button" className="calendar-date" aria-label={`Show sessions for ${day}`}
      aria-description={summary(count)} aria-haspopup="dialog" aria-current={current} onClick={() => onOpenDay(day)}>
      {date}
      <span className="calendar-quantity">
        {month && <SessionIcon />}
        <strong>{count}</strong>
        <span className={`calendar-count-label${month ? ' visually-hidden' : ''}`}>{countLabel(count)}</span>
      </span>
      {!month && <ControlIcon name="next" />}
    </button> : <>
      {date}
      {pending ? <LoadingIndicator label="Loading session count…" /> : !month && <span className="calendar-zero">—</span>}
    </>}
  </section>
}

export default function DashboardPage({ user, sessions, clients, trainers, today, state, onState, onOpenSession, onAddClient, onAddTrainer, renewals, selectedDay, onOpenDay, onCloseDay }) {
  const pending = usePendingResource('calendar')
  const { mode, date } = calendarSelection(state, today)
  const trainer = user.role === 'trainer'
  const month = mode === 'month'
  const dates = calendarDays(date, mode)
  const monthStartColumn = mode === 'month' ? (parseDateOnly(dates[0]).getUTCDay() + 6) % 7 + 1 : undefined
  const records = calendarSessions(sessions, dates)
  const dayRecords = selectedDay ? calendarSessions(sessions, [selectedDay]) : []
  const periods = calendarPeriods(date, mode, today)
  const periodValue = mode === 'month' ? `${date.slice(0, 7)}-01` : date
  const rangeLabel = mode === 'month' ? formatMonth(periodValue) : `${formatDate(dates[0])} – ${formatDate(dates.at(-1))}`
  const change = patch => onState({ ...state, date, ...patch })
  const shifted = amount => shiftCalendarDate(date, mode === 'month' ? amount : amount * 7, mode === 'month' ? 'month' : 'day')
  const allowed = value => value.slice(0, 4) === today.slice(0, 4)
  const move = amount => {
    const next = shifted(amount)
    if (allowed(next)) change({ date: next })
  }
  const byDate = new Map()
  for (const record of records) {
    if (!byDate.has(record.date)) byDate.set(record.date, [])
    byDate.get(record.date).push(record)
  }
  const names = new Map(trainers.map(item => [item.id, item.name]))
  const dayGroups = managesOperations(user) ? [...new Set(dayRecords.map(session => session.trainerId))].map(id => ({
    id, name: names.get(id) ?? 'Trainer unavailable', sessions: dayRecords.filter(session => session.trainerId === id),
  })) : []
  const clientById = new Map(clients.map(client => [client.id, client]))
  const event = session => {
    if (!session) return <button type="button" className="calendar-event" disabled aria-label="Loading session"><strong><LoadingIndicator label="Loading time…" /></strong><span className="calendar-event-client"><LoadingIndicator label="Loading client…" /></span><StatusBadge className="calendar-event-status"><LoadingIndicator label="Loading status…" /></StatusBadge><ControlIcon name="next" /></button>
    const clientRecord = clientById.get(session.clientId)
    const client = clientRecord?.name ?? 'Client unavailable'
    const status = sessionStatus(session.status)
    return <button type="button" className="calendar-event" key={session.id} aria-label={`${session.from}–${session.to}, ${client}, ${status.label}`} onClick={() => onOpenSession(session.id)}>
      <strong>{session.from}–{session.to}</strong>
      <span className="calendar-event-client">{client}{clientRecord && !clientIsActive(clientRecord) && <small className="inline-inactive">Client inactive</small>}</span>
      <StatusBadge tone={status.tone} className="calendar-event-status">{status.label}</StatusBadge>
      <ControlIcon name="next" />
    </button>
  }
  return (
    <>
      <div className="page-head dashboard-page-head">
        <div>
          <span className="eyebrow">Operations</span>
          <h1>{user.role === 'owner' ? 'Owner Dashboard' : user.role === 'admin' ? 'Admin Dashboard' : 'Trainer Dashboard'}</h1>
        </div>
        {managesOperations(user) && (
          <div className="dashboard-quick-actions">
            <button data-action-size="creation" type="button" className="onboarding-button primary" onClick={onAddClient}>Add Client</button>
            <button data-action-size="creation" type="button" className="onboarding-button primary" onClick={onAddTrainer}>Add Trainer</button>
          </div>
        )}
      </div>

      <div className="dashboard-sections">
        {renewals}
        <Panel className={trainer ? 'trainer-calendar' : 'staff-calendar'}>
          <div className="calendar-controls">
            <div className="section-head calendar-header">
              <h2>Calendar</h2>
              <div className="calendar-modes" aria-label="Calendar view">
                <button data-action-size="form" type="button" aria-pressed={mode === 'week'} onClick={() => change({ mode: 'week' })} className="secondary-button">Weekly</button>
                <button data-action-size="form" type="button" aria-pressed={mode === 'month'} onClick={() => change({ mode: 'month' })} className="secondary-button">Monthly</button>
              </div>
            </div>

            <div className="calendar-toolbar">
              <button data-action-size="form" type="button" className="secondary-button action-icon" aria-label="Previous calendar period" disabled={!allowed(shifted(-1))} onClick={() => move(-1)}><ControlIcon name="back" /></button>
              <SelectField className="calendar-range" aria-label={mode === 'month' ? 'Calendar month' : 'Calendar week'} value={periodValue} onChange={event => change({ date: event.target.value })}>
                {!periods.some(period => period.value === periodValue) && <option hidden value={periodValue}>{rangeLabel}</option>}
                {periods.map(period => <option key={period.value} value={period.value}>{period.label}</option>)}
              </SelectField>
              <button data-action-size="form" type="button" className="secondary-button action-icon" aria-label="Next calendar period" disabled={!allowed(shifted(1))} onClick={() => move(1)}><ControlIcon name="next" /></button>
            </div>
          </div>
          {(!trainer || month) && <div className="calendar-summary">
            {pending && !records.length ? <LoadingIndicator label="Loading session total…" />
              : <span><strong>{records.length}</strong> {countLabel(records.length)} this {mode}</span>}
            {trainer ? <span className="today-label">Today, {shortDate(today)}</span>
              : month && <span className="calendar-key"><SessionIcon /> Sessions</span>}
          </div>}
          {(!trainer || month) && <div className={`calendar-grid calendar-${mode}`} aria-label={month ? 'Monthly calendar' : 'Weekly calendar'}>
            {month ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(label =>
              <span key={label} className="month-weekday">{label}</span>)
              : <div className="calendar-columns" aria-hidden="true"><span>Date</span><span>Sessions</span></div>}
            {dates.map((day, index) => <CalendarDay key={day} day={day} today={today} month={month} trainer={trainer}
              column={index === 0 ? monthStartColumn : undefined} count={byDate.get(day)?.length ?? 0} pending={pending} onOpenDay={onOpenDay} />)}
          </div>}
          {trainer && <div className="trainer-agenda" aria-label={month ? 'Monthly appointments' : 'Weekly calendar'}>
            {Array.from(byDate, ([day, sessions]) => <section key={day} data-agenda-date={day} aria-current={day === today ? 'date' : undefined}>
              <button type="button" className="calendar-agenda-date" id={`agenda-${day}`} aria-current={day === today ? 'date' : undefined} aria-label={`Show sessions for ${day}`}
                aria-haspopup="dialog" onClick={() => onOpenDay(day)}>
                <time dateTime={day} className={day === today ? 'today-label' : undefined}>
                  {day === today ? 'Today' : weekday(day).slice(0, 3)}, {shortDate(day)}
                </time>
                {month && <span>{summary(sessions.length)}</span>}
              </button>
              {sessions.map(event)}
            </section>)}
            {pending ? event(null) : !records.length && <p className="empty">No sessions this {mode}.</p>}
          </div>}
        </Panel>
      </div>
      {selectedDay && <ModalPortal>
        <div className="modal-backdrop" role="presentation" onClick={onCloseDay}>
          <section className="modal-card calendar-day-dialog" role="dialog" aria-modal="true" aria-label="Calendar sessions"
            onClick={event => event.stopPropagation()} onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); onCloseDay() } }}>
            <div className="modal-head">
              <div>
                <h2>{weekday(selectedDay)}, {formatDate(selectedDay)}</h2>
                {!pending && <span className="calendar-day-total">{summary(dayRecords.length)}
                  {managesOperations(user) && ` · ${dayGroups.length} ${dayGroups.length === 1 ? 'trainer' : 'trainers'}`}</span>}
              </div>
              <button type="button" className="icon-button" aria-label="Close calendar sessions" onClick={onCloseDay}><ControlIcon name="close" /></button>
            </div>
            <div className="modal-body calendar-day-list">
              {managesOperations(user) ? dayGroups.map(group => <section className="calendar-trainer-group" key={group.id} aria-label={`${group.name} sessions`}>
                <div className="calendar-group-title"><h3>{group.name}</h3><span>{summary(group.sessions.length)}</span></div>
                {group.sessions.map(event)}
              </section>) : dayRecords.map(event)}
              {pending ? event(null) : !dayRecords.length && <p className="empty">No sessions for this day.</p>}
            </div>
          </section>
        </div>
      </ModalPortal>}
    </>
  )
}
