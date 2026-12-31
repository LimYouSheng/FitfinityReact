import { searchKey } from '../../utils/validation.js'
import SearchInput from '../../components/SearchInput.jsx'
import SessionCoverHelp from '../../components/SessionCoverHelp.jsx'
import { isCoveredSession } from '../../app/sessionCover.js'
import useSessionLayout from './useSessionLayout.js'
import SessionClientBadge, { sessionClientLabel } from '../../components/SessionClientBadge.jsx'
import RecordLink from '../../components/RecordLink.jsx'
import { portalResourcePolicy } from '../../services/portalResourcePolicy.js'
import useResourcePage from '../../hooks/useResourcePage.js'
import { sessionPageQuery, sessionPageKey } from '../../services/apiPortalSessionPage.js'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import usePendingResource from '../../hooks/usePendingResource.js'
import RecordRow from '../../components/RecordRow.jsx'
import { managesOperations } from '../../app/permissions.js'
import SelectField from '../../components/SelectField.jsx'
import usePageState from '../../hooks/usePageState.js'
import { useCallback, useMemo } from 'react'
import RecordPanel from '../../components/RecordPanel.jsx'
import PaginationControls from '../../components/PaginationControls.jsx'
import { isOpenSession, needsScheduling, needsTrainer, sessionSequence, isSessionHistory, sortSessions, visibleSessionsForUser } from '../../app/sessionRules.js'
import { formatDate, weekday } from '../../utils/date.js'
import usePagination from '../../hooks/usePagination.js'
import DateFilterField from '../../components/DateFilterField.jsx'

function SessionFields({ session, client, trainer, phone }) {
  const open = isOpenSession(session)
  const date = open ? (phone ? 'Date & time not set' : 'Date/time not set') : formatDate(session.date)
  const day = open ? '' : weekday(session.date)
  const name = (
    <div className="session-client-name">
      <strong className="compact-primary">{client?.name ?? 'Unknown client'}{isCoveredSession(client, session) && <SessionCoverHelp />}</strong>
      <SessionClientBadge label={sessionClientLabel(client)} />
    </div>
  )
  const showTrainer = trainer != null
  const coach = needsTrainer(session) ? <span className="compact-secondary session-coach amber-word">Needs trainer</span> : showTrainer && <span className="compact-secondary session-coach">Trainer: {trainer}</span>

  if (phone) {
    const clock = <strong className={open ? 'session-time amber-word' : 'session-time'}>{open ? 'Open session' : `${session.from}–${session.to}`}</strong>
    const count = open
      ? `${session.packageTotal} ${session.packageTotal === 1 ? 'session' : 'sessions'}`
      : `${sessionSequence(session)}/${session.packageTotal}`
    return (
      <>
        <div className="session-client-cell">{name}{!showTrainer && clock}</div>
        <div className="session-date-cell">
          <span className="session-day">{day && `${day.slice(0, 3)}, `}<span className="compact-primary">{date}</span></span>
          {showTrainer && clock}
          {coach}
          <span className="compact-secondary session-number">{count}</span>
        </div>
      </>
    )
  }

  return (
    <>
      <div className="session-date-cell">
        <div className="session-date-line">
          <strong className="compact-primary">{date}</strong>
          <span className="compact-secondary session-number">{open ? <strong className="amber-word">Open session</strong> : sessionSequence(session)} / {session.packageTotal}</span>
        </div>
        <span className="compact-secondary">{open ? 'Schedule this open session' : <>{day}<span className="session-time">{session.from}–{session.to}</span></>}</span>
      </div>
      <div className="session-client-cell">{name}{coach}</div>
    </>
  )
}

export default function SessionsPage({ user, sessions, clients, trainers, today, onOpen, readPage, revision }) {
  const phone = useSessionLayout('(max-width: 550px)')
  const showTrainer = managesOperations(user)
  const calendarPending = usePendingResource('calendar')
  const [query, setQuery] = usePageState('SessionsPage.query', '')
  const [period, setPeriod] = usePageState('SessionsPage.period', 'upcoming')
  const [statusFilter, setStatusFilter] = usePageState('SessionsPage.statusFilter', '')
  const [fromDate, setFromDate] = usePageState('SessionsPage.fromDate', '')
  const [toDate, setToDate] = usePageState('SessionsPage.toDate', '')

  const resetKey = `${user.id}|${query}|${period}|${statusFilter}|${fromDate}|${toDate}`
  const remote = useResourcePage({ query, period, status: statusFilter, start: fromDate, end: toDate }, resetKey, readPage, revision, sessionPageQuery, sessionPageKey, portalResourcePolicy.sessions.freshFor)
  const pending = remote ? remote.pending : calendarPending
  const pageClients = remote?.sessionClients ?? clients
  const pageTrainers = remote?.sessionTrainers ?? trainers
  const clientName = useCallback(id => pageClients.find(client => client.id === id)?.name ?? 'Unknown client', [pageClients])
  const trainerName = useCallback(id => id === null ? 'Needs trainer' : pageTrainers.find(trainer => trainer.id === id)?.name ?? 'Unknown trainer', [pageTrainers])

  const visible = useMemo(() => {
    const search = searchKey(query)

    return sortSessions(visibleSessionsForUser(user, sessions, clients), today, period).filter(session => {
      const history = isSessionHistory(session, today)
      if (period === 'upcoming' && history) return false
      if (period === 'history' && !history) return false
      if (statusFilter === 'not_completed') {
        if (!['planned', 'not_planned'].includes(session.status)) return false
      } else if (statusFilter && session.status !== statusFilter) return false
      if (!isOpenSession(session) && fromDate && session.date < fromDate) return false
      if (!isOpenSession(session) && toDate && session.date > toDate) return false

      if (
        search &&
        !searchKey(clientName(session.clientId)).includes(search) &&
        !searchKey(trainerName(session.trainerId)).includes(search)
      ) return false

      return true
    })
  }, [clients, clientName, fromDate, period, query, sessions, statusFilter, toDate, trainerName, user, today])

  const pagination = usePagination(
    visible,
    resetKey,
    'pagination',
    remote,
  )

  return (
    <>
      <RecordPanel filters={[query.trim() && 'Search', period !== 'upcoming' && (period === 'history' ? 'History' : 'All periods'), statusFilter && 'Status', fromDate && 'From', toDate && 'To'].filter(Boolean)} icon="calendar" title="Sessions" count={pagination.total} unit="session" pending={pending}>
        <div className="list-controls session-controls">
          <label className="filter-field session-search-field">
            <span className="filter-label">Search</span>
            <SearchInput autoComplete="off"
              aria-label="Search sessions" limit={100}
              value={query}
              onQuery={setQuery}
              placeholder={showTrainer ? 'Search client or trainer' : 'Search clients'}
            />
          </label>

          <label className="filter-field">
            <span className="filter-label">Period</span>
            <SelectField
              aria-label="Filter sessions by period"
              value={period}
              onChange={event => setPeriod(event.target.value)}
            >
              <option value="all">All periods</option>
              <option value="upcoming">Upcoming</option>
              <option value="history">History</option>
            </SelectField>
          </label>

          <label className="filter-field">
            <span className="filter-label">Status</span>
            <SelectField
              aria-label="Filter sessions by status"
              value={statusFilter}
              onChange={event => setStatusFilter(event.target.value)}
            >
              <option value="">All status</option>
              <option value="not_planned">Not planned</option>
              <option value="planned">Planned</option>
              <option value="not_completed">Not completed</option>
              <option value="completed">Completed</option>
            </SelectField>
          </label>

          <DateFilterField
            label="From"
            hint="Start date"
            ariaLabel="Sessions from date"
            value={fromDate}
            max={toDate}
            onChange={setFromDate}
          />

          <DateFilterField
            label="To"
            hint="End date"
            ariaLabel="Sessions to date"
            value={toDate}
            min={fromDate}
            onChange={setToDate}
          />
        </div>

        {remote?.error && <FailureFeedback error={remote.error} onRecover={remote.retry} reading retained />}
        <div className="compact-list session-compact-list" aria-label="Session list">
          <div className="compact-list-head session-compact-grid">
            <span>Date & time</span>
            <span>{showTrainer ? 'Client / Trainer' : 'Client'}</span>
            <span>View</span>
          </div>

          {pending && !pagination.items.length && <article className="compact-list-row session-compact-grid session-list-row"><div className="session-date-cell"><strong className="compact-primary"><LoadingIndicator label="Loading session date…" /></strong><span className="compact-secondary"><LoadingIndicator label="Loading session time…" /></span></div><div className="session-client-cell"><strong className="compact-primary"><LoadingIndicator label="Loading session client…" /></strong>{showTrainer && <span className="compact-secondary"><LoadingIndicator label="Loading session trainer…" /></span>}</div><div className="session-action-cell"><RecordLink className="compact-view session-view-button" disabled aria-label="View session" /></div></article>}
          {pagination.items.map(session => (
              <RecordRow as="article" className={`compact-list-row session-compact-grid session-list-row ${needsScheduling(session) ? 'open-session-row' : ''}`} key={session.id} onOpen={() => onOpen(session.id)}>
                <SessionFields session={session} phone={phone} client={pageClients.find(client => client.id === session.clientId)}
                  trainer={showTrainer || session.trainerId !== user.trainerId ? trainerName(session.trainerId) : null} />
                <div className="session-action-cell">
                  <RecordLink
                    className="compact-view session-view-button"
                    aria-label={`View session for ${clientName(session.clientId)} ${isOpenSession(session) ? 'with date/time not set' : `on ${formatDate(session.date)}`}`}
                    onClick={() => onOpen(session.id)} />
                </div>
              </RecordRow>
          ))}

          {!pending && !pagination.items.length && <div className="empty">No matching sessions.</div>}
        </div>

        <PaginationControls {...pagination} onPage={pagination.setPage} />
      </RecordPanel>
    </>
  )
}
