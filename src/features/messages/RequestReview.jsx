import BusyLabel from '../../components/BusyLabel.jsx'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import { DAYS } from '../../app/constants.js'
import { formatDate, weekday } from '../../utils/date.js'
import { useRef, useState } from 'react'
import { useActionConfirmation } from '../../components/ActionConfirmationProvider.jsx'

export default function RequestReview({ message, trainers, sessions, onResolve, onCancel }) {
  const confirm = useActionConfirmation(JSON.stringify([
    message.id, message.requestId, message.requestVersion, message.status, Boolean(onResolve), Boolean(onCancel),
  ]), false, {
    revision: JSON.stringify([message.requestVersion, message.status]),
    message: 'The request changed before you confirmed your decision.',
  })
  const [busy, setBusy] = useState(null)
  const [error, setError] = useState('')
  const [uncertain, setUncertain] = useState(null)
  const [settled, setSettled] = useState(false)
  const locked = useRef(false)
  const attempt = useRef(null)
  const retryOnly = useRef(false)
  const request = message.request
  const name = id => message.relatedLinks?.find(link => link.type === 'trainer' && link.id === id)?.label.replace(/^Trainer · /, '') ??
    trainers.find(trainer => trainer.id === id)?.name ?? 'Trainer unavailable'
  const stamp = value => value?.scheduleState === 'open' ? 'Open session · Date/time not set' : value ? `${weekday(value.date)}, ${formatDate(value.date)} · ${value.from}–${value.to}` : 'Session no longer available'
  const isAvailability = request.type === 'trainer_availability'
  const isWeekly = request.type === 'fixed_weekly_schedule'
  const isPostponement = request.type === 'session_postpone'
  const session = sessions.find(item => item.id === request.sessionId)
  const comparesTime = request.type === 'session_time'
  const comparesTrainer = request.type === 'session_trainer'
  const decide = async decision => {
    if (locked.current || (uncertain && uncertain !== decision)) return
    locked.current = true
    setBusy('confirming')
    setError('')
    try {
      const approved = decision === 'approved'
      const cancelled = decision === 'cancelled'
      const commit = async () => {
        setBusy(decision)
        const flags = retryOnly.current ? [{ retryOnly: true }] : []
        if (cancelled) { await onCancel(message.requestId ?? message.id, ...flags); setUncertain(null); if (message.requestVersion) setSettled(true) }
        else {
          if (message.requestVersion) {
            attempt.current ??= { id: message.id, version: message.requestVersion }
            await onResolve(attempt.current.id, decision, attempt.current.version, ...flags)
          } else await onResolve(message.id, decision)
          setUncertain(null)
          if (message.requestVersion) setSettled(true)
        }
      }
      if (uncertain === decision) await commit()
      else await confirm({ title: cancelled ? 'Cancel this request?' : approved ? 'Approve request?' : 'Reject request?',
        confirmLabel: cancelled ? 'Cancel Request' : approved ? 'Approve Request' : 'Reject Request',
        message: cancelled ? 'The owner will be notified.' : approved ? 'The change will apply and trainers will be notified.' : 'The requesting trainer will be notified.' }, commit)
    } catch (failure) {
      const rejected = failure.commandPending === false || (!failure.commandPending && failure.status >= 400 && failure.status < 500)
      retryOnly.current = Boolean(failure.commandPending)
      if (rejected) attempt.current = null
      setError(failure.message)
      if (message.requestVersion) setUncertain(rejected ? null : decision)
    }
    finally { locked.current = false; setBusy(null) }
  }
  const decisionButton = (decision, label, text) => (
    <button data-action-size="message" type="button" className={`onboarding-button ${decision === 'approved' ? 'request-approve' : 'request-reject'}`}
      disabled={Boolean(busy || (uncertain && uncertain !== decision))} onClick={() => decide(decision)} aria-label={label}>
      {busy === decision ? <BusyLabel>{text}</BusyLabel> : text}
    </button>
  )
  const sameDay = comparesTime && request.previous?.date && request.previous.date === request.next?.date
  const timeLabel = value => sameDay ? `${value.from}–${value.to}` : stamp(value)
  const labels = ['Current at request', 'Requested']
  return (
    <section className={`request-review${isAvailability ? ' availability-comparison' : ''}${comparesTime || comparesTrainer || isPostponement ? ' session-comparison' : ''}`} aria-label="Requested change">
      {(isAvailability || isWeekly) && <h3>{isAvailability ? 'Availability change' : 'Fixed weekly schedule change'}</h3>}
      {sameDay && !message.relatedLinks?.some(link => link.type === 'session' && link.label.includes(formatDate(request.previous.date))) &&
        session?.date !== request.previous.date && <p className="request-session-context">{formatDate(request.previous.date)}</p>}
      {comparesTrainer && (request.previous || session) && <p className="request-session-context">{stamp(request.previous ?? session)}</p>}
      <div className="request-comparison">
        {labels.map((label, index) => (
          <section key={label} className={index ? 'request-proposed' : 'request-original'} aria-label={label}>
            <h4>{index ? 'Requested' : 'Current'}</h4>
            <dl>
              {isAvailability ? DAYS.map(day => (
                <div key={day}>
                  <dt>{day}</dt>
                  <dd>{((index ? request.newAvailability : request.oldAvailability)?.[day] ?? []).map(([from, to]) => `${from}–${to}`).join(', ') || 'Unavailable'}</dd>
                </div>
              )) : isWeekly ? (index ? request.newSlots : request.oldSlots).map(slot => (
                <div key={slot.day}><dt>{slot.day}</dt><dd>{slot.from}–{slot.to}</dd></div>
              )) : isPostponement ? request.changes.map(change => <div key={change.sessionId}><dt>Session</dt><dd>{index && change.next.scheduleState === 'open' ? 'Open session · Date/time not set' : stamp(index ? change.next : change.before)}</dd></div>) : request.type === 'session_time' ? (
                <div><dt>Date & time</dt><dd>{timeLabel(index ? request.next : request.previous)}</dd></div>
              ) : (
                <div><dt>Trainer</dt><dd>{name(index ? request.replacementTrainerId : request.previousTrainerId)}</dd></div>
              )}
            </dl>
          </section>
        ))}
      </div>
      {isAvailability && <p className="request-effect">Availability controls future matching. Existing booked sessions keep their dates and times.</p>}
      {isWeekly && <p className="request-effect">Approval moves eligible future bookings on this schedule, including individually rescheduled sessions. Open, started, completed and cancelled sessions stay unchanged.</p>}
      {error && <FailureFeedback error={error} />}
      {!settled && message.status === 'pending' && (onResolve || onCancel) && <div className="request-decision-actions">
        {onCancel && decisionButton('cancelled', 'Cancel Request', 'Cancel Request')}
        {onResolve && <>
          {decisionButton('rejected', 'Reject Request', 'Reject')}
          {decisionButton('approved', 'Approve Request', 'Approve')}
        </>}
      </div>}
    </section>
  )
}
