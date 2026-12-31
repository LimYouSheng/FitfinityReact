import SessionCoverHelp from '../../components/SessionCoverHelp.jsx'
import { isCoveredSession } from '../../app/sessionCover.js'
import { useState } from 'react'
import ListHeading, { ListCount } from '../../components/ListHeading.jsx'
import SessionClientBadge, { sessionClientLabel } from '../../components/SessionClientBadge.jsx'
import usePendingResource from '../../hooks/usePendingResource.js'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import ControlIcon from '../../components/ControlIcon.jsx'
import { managesOperations, staffRoleLabel } from '../../app/permissions.js'
import SelectField from '../../components/SelectField.jsx'
import Panel from '../../components/Panel.jsx'
import ModalPortal, { useBackdropDismiss } from '../../components/ModalPortal.jsx'
import StatusBadge from '../../components/StatusBadge.jsx'
import { calendarSelection, calendarDays, calendarPeriods, calendarSessions, shiftCalendarDate } from '../../app/calendar.js'
import { sessionStatus } from '../../app/sessionRules.js'
import { formatDate, formatDayMonth as shortDate, formatMonth, parseDateOnly, weekday } from '../../utils/date.js'

const longFormat = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
const summary = count => count + (count === 1 ? ' session' : ' sessions')
const countLabel = count => count === 1 ? 'session' : 'sessions'

function compactWeek(start, end) {
  const sameMonth = start.slice(0, 7) === end.slice(0, 7)
  const from = sameMonth ? Number(start.slice(8)) : shortDate(start)
  return `${from}–${shortDate(end)}`
}

function WeekRange({ start, end, label }) {
  return <>
    <span className="period-full">{label}</span>
    <span className="period-compact">{compactWeek(start, end)}{start.slice(0, 7) === end.slice(0, 7) && <span className="period-year"> {end.slice(0, 4)}</span>}</span>
  </>
}

function SessionIcon() {
  return <svg className="session-count-icon" aria-hidden="true" viewBox="0 0 24 24" fill="currentColor">
    <rect x="0" y="10" width="24" height="4" rx="1" />
    <rect x="2" y="6" width="3" height="12" rx="1" />
    <rect x="6" y="3" width="3.5" height="18" rx="1" />
    <rect x="14.5" y="3" width="3.5" height="18" rx="1" />
    <rect x="19" y="6" width="3" height="12" rx="1" />
  </svg>
}

function CalendarDay({ day, today, count, month, pending, onOpenDay, column }) {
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
    {count ? <button type="button" className="calendar-date" aria-label={`Show sessions for ${day}`}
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

export function DashboardGreeting({ name }) {
  const displayName = name?.trim()
  return <h1>Welcome back{displayName && <>, <br /><span className="welcome-name">{displayName}</span></>}</h1>
}

export default function DashboardPage({ user, showCalendar = true, sessions, clients, trainers, today, state, onState, onOpenSession, onAddClient, onAddTrainer, renewals, selectedDay, onOpenDay, onCloseDay }) {
  const [filtersOpen, setFiltersOpen] = useState(false)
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
  const selectedWeek = state?.date === date ? `${compactWeek(dates[0], dates.at(-1))} ${dates.at(-1).slice(0, 4)}` : ''
  const filterLabel = month ? rangeLabel : selectedWeek
  const change = patch => onState({ mode, date, ...patch })
  const selectPeriod = event => {
    const value = event.target.value
    if (value) change({ date: value })
    else onState({ mode: 'week' })
  }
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
  const trainerCount = new Set(dayRecords.map(row => row.trainerId).filter(Boolean)).size
  const names = new Map(trainers.map(item => [item.id, item.name]))
  const dayGroups = managesOperations(user) ? [...new Set(dayRecords.map(session => session.trainerId))].map(id => ({
    id, name: id === null ? 'Needs trainer' : names.get(id) ?? 'Trainer unavailable', sessions: dayRecords.filter(session => session.trainerId === id),
  })) : []
  const clientById = new Map(clients.map(client => [client.id, client]))
  const event = session => {
    if (!session) return <button type="button" className="calendar-event" disabled aria-label="Loading session"><strong><LoadingIndicator label="Loading time…" /></strong><span className="calendar-event-client"><LoadingIndicator label="Loading client…" /></span><StatusBadge className="calendar-event-status"><LoadingIndicator label="Loading status…" /></StatusBadge><ControlIcon name="next" /></button>
    const clientRecord = clientById.get(session.clientId)
    const client = clientRecord?.name ?? 'Client unavailable'
    const label = sessionClientLabel(clientRecord)
    const status = sessionStatus(session.status)
    const cover = isCoveredSession(clientRecord, session)
    const Row = cover ? 'div' : 'button'
    const action = { type: 'button', 'aria-label': `${session.from}–${session.to}, ${client}${label ? ', ' + label : ''}, ${status.label}`, onClick: () => onOpenSession(session.id) }
    return <Row className="calendar-event" key={session.id} {...(cover ? {} : action)}>
      {cover && <button className="cover-open" {...action} />}
      <strong>{session.from}–{session.to}</strong>
      <span className="calendar-event-client">{cover ? <span>{client}<SessionCoverHelp /></span> : client}<SessionClientBadge label={label} /></span>
      <StatusBadge tone={status.tone} className="calendar-event-status">{status.label}</StatusBadge>
      <ControlIcon name="next" />
    </Row>
  }
  const dismissDay = useBackdropDismiss(onCloseDay)
  return (
    <>
      <div className="page-head dashboard-page-head" role="group" aria-label={`${staffRoleLabel(user)} Dashboard`}>
        <DashboardGreeting name={user.name} />
        {(onAddClient || onAddTrainer) && (
          <div className="dashboard-quick-actions">
            {onAddClient && <button data-action-size="creation" type="button" className="onboarding-button primary" onClick={onAddClient} aria-label="Add Client"><span className="new-object">Client<svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M3 10H17M10 3V17"/></svg></span></button>}
            {onAddTrainer && <button data-action-size="creation" type="button" className="onboarding-button primary" onClick={onAddTrainer} aria-label="Add Trainer"><span className="new-object">Trainer<svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M3 10H17M10 3V17"/></svg></span></button>}
          </div>
        )}
      </div>

      <div className="dashboard-sections">
        {renewals}
        {showCalendar && <Panel className={`list-panel ${trainer ? 'trainer-calendar' : 'staff-calendar'}`}>
          <ListHeading className="calendar-header" title="Calendar" icon="calendar">
            <ListCount count={records.length} unit="session" label={`Sessions this ${mode}`} pending={pending && !records.length} />
            <button type="button" className="filter-toggle" aria-label="Calendar filters" aria-description={filterLabel || undefined}
              aria-expanded={filtersOpen} aria-controls="calendar-controls" onClick={() => setFiltersOpen(open => !open)}>
              {filterLabel && <span>{filterLabel}</span>}
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true"><path d="M2 7h4m5 0h11M2 17h11m5 0h4"/><circle cx="8.5" cy="7" r="2.5"/><circle cx="15.5" cy="17" r="2.5"/></svg>
            </button>
          </ListHeading>
          <div id="calendar-controls" hidden={!filtersOpen} className="calendar-controls">
            <div className="calendar-toolbar">
              <button data-action-size="form" type="button" className="secondary-button action-icon" aria-label="Previous calendar period" disabled={!allowed(shifted(-1))} onClick={() => move(-1)}><ControlIcon name="back" /></button>
              <SelectField className="calendar-range" displayValue={month ? rangeLabel : <WeekRange start={dates[0]} end={dates.at(-1)} label={rangeLabel} />} aria-label={mode === 'month' ? 'Calendar month' : 'Calendar week'} value={periodValue} onChange={selectPeriod}>
                {filterLabel && <option value="">Reset to today</option>}
                {!periods.some(period => period.value === periodValue) && <option hidden value={periodValue}>{rangeLabel}</option>}
                {periods.map(period => <option key={period.value} value={period.value}>{period.label}</option>)}
              </SelectField>
              <button data-action-size="form" type="button" className="secondary-button action-icon" aria-label="Next calendar period" disabled={!allowed(shifted(1))} onClick={() => move(1)}><ControlIcon name="next" /></button>
            </div>
            <div className="calendar-modes" aria-label="Calendar view">
              <button data-action-size="form" type="button" aria-pressed={mode === 'week'} onClick={() => month && change({ mode: 'week' })} className="secondary-button">Weekly</button>
              <button data-action-size="form" type="button" aria-pressed={mode === 'month'} onClick={() => !month && change({ mode: 'month' })} className="secondary-button">Monthly</button>
            </div>
          </div>
          {(!trainer || month) && <div className={`calendar-grid calendar-${mode}`} aria-label={month ? 'Monthly calendar' : 'Weekly calendar'}>
            {month && ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(label =>
              <span key={label} className="month-weekday">{label}</span>)}
            {dates.map((day, index) => <CalendarDay key={day} day={day} today={today} month={month}
              column={index === 0 ? monthStartColumn : undefined} count={byDate.get(day)?.length ?? 0} pending={pending} onOpenDay={onOpenDay} />)}
          </div>}
          {trainer && !month && <div className="trainer-agenda" aria-label="Weekly calendar">
            {Array.from(byDate, ([day, sessions]) => <section key={day} data-agenda-date={day} aria-current={day === today ? 'date' : undefined}>
              <button type="button" className="calendar-agenda-date" id={`agenda-${day}`} aria-current={day === today ? 'date' : undefined} aria-label={`Show sessions for ${day}`}
                aria-haspopup="dialog" onClick={() => onOpenDay(day)}>
                <time dateTime={day} className={day === today ? 'today-label' : undefined}>
                  {day === today ? 'Today' : weekday(day).slice(0, 3)}, {shortDate(day)}
                </time>
              </button>
              {sessions.map(event)}
            </section>)}
            {pending ? event(null) : !records.length && <p className="empty">No sessions this {mode}.</p>}
          </div>}
        </Panel>}
      </div>
      {showCalendar && selectedDay && <ModalPortal>
        <div className="modal-backdrop" role="presentation" {...dismissDay}>
          <section className="modal-card calendar-day-dialog" role="dialog" aria-modal="true" aria-label="Calendar sessions"
            onClick={event => event.stopPropagation()} onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); onCloseDay() } }}>
            <div className="modal-head">
              <div>
                <h2>{weekday(selectedDay)}, {formatDate(selectedDay)}</h2>
                {!pending && <span className="calendar-day-total">{summary(dayRecords.length)}
                  {managesOperations(user) && ` · ${trainerCount} ${trainerCount === 1 ? 'trainer' : 'trainers'}`}</span>}
              </div>
              <button type="button" className="icon-button" aria-label="Close calendar sessions" onClick={onCloseDay}><ControlIcon name="close" /></button>
            </div>
            <div className="modal-body calendar-day-list">
              {managesOperations(user) ? dayGroups.map(group => <section className="calendar-trainer-group" key={group.id ?? 'unassigned'} aria-label={`${group.name} sessions`}>
                <div className="calendar-group-title"><h3 className={group.id === null ? 'amber-word' : undefined}>{group.name}</h3><span>{summary(group.sessions.length)}</span></div>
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
