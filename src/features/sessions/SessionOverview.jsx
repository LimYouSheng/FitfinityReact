import { useSyncExternalStore } from 'react'
import SessionClientBadge, { sessionClientLabel } from '../../components/SessionClientBadge.jsx'
import { clientPending } from '../../app/clientActivity.js'
import { trainerPending } from '../../app/status.js'
import RecordLink from '../../components/RecordLink.jsx'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import SavingLabel from '../../components/SavingLabel.jsx'
import { isOpenSession, sessionSequence } from '../../app/sessionRules.js'
import Panel from '../../components/Panel.jsx'
import DateField from '../../components/DateField.jsx'
import SelectField from '../../components/SelectField.jsx'
import StatusBadge from '../../components/StatusBadge.jsx'
import { hasSessionAcknowledgement } from '../../app/signature.js'
import { formatDate, weekday } from '../../utils/date.js'

const headerLayout = '(min-width: 820px) and (orientation: landscape), (min-width: 1100px)'
const hasHeaderSpace = () => window.matchMedia(headerLayout).matches
function watchHeaderLayout(update) {
  const media = window.matchMedia(headerLayout)
  media.addEventListener('change', update)
  return () => media.removeEventListener('change', update)
}

export default function SessionOverview({ scheduleAllowed = true, loading = false, children, session, client, trainer, trainers, purchased, packageInactive, status, pendingChanges, isOwner, sessionEditable, requestEditable = sessionEditable, bookingEditable = sessionEditable, postponementEditable = sessionEditable, bookingUncertain = false, activeEditor, setActiveEditor, saving, setDetailsError, schedule, onOpenClient, onOpenTrainer }) {
  const { detailsDraft, setDetailsDraft, requestKind, timeChangeError, saveDetails } = schedule

  const pendingClient = !loading && clientPending(client)
  const pendingTrainer = !loading && (trainer.onboardingPending || trainerPending(trainer))
  const pendingPeople = pendingClient && pendingTrainer ? 'Client & trainer' : pendingClient ? 'Client' : pendingTrainer ? 'Trainer' : ''
  const inHeader = useSyncExternalStore(watchHeaderLayout, hasHeaderSpace, () => false)
  const onboarding = pendingPeople && <StatusBadge tone="amber">{pendingPeople} pending</StatusBadge>
  const options = schedule.eligible ?? trainers
  const uncertain = isOwner ? bookingUncertain : schedule.requestUncertain
  const timeDisabled = saving || uncertain || (!isOwner && (schedule.trainerChanged || Boolean(timeChangeError)))
  const updateField = field => event => {
    const value = event.target.value
    setDetailsError('')
    setDetailsDraft(current => ({ ...current, [field]: value }))
  }
  const postponementError = isOpenSession(session) ? 'This session is already open.' : !purchased || purchased.id !== client.package?.id ? 'Postpone is available only for the current package.' : timeChangeError

  return (
    <Panel className={`session-section session-overview-panel ${isOwner ? 'owner' : 'trainer'} ${activeEditor === 'details' || requestKind ? 'editing-section' : ''}`}>
      <div className="section-head">
        <h2>Session Overview</h2>
        <div className={`session-status-groups ${pendingChanges.length ? 'has-pending' : ''}`}>
          <div className="session-overview-statuses" aria-label="Session status summary">
            <StatusBadge tone={loading ? 'neutral' : status.tone}>{loading ? <LoadingIndicator label="Loading session status…" /> : status.label}</StatusBadge>
            {loading ? <StatusBadge><LoadingIndicator label="Loading acknowledgement status…" /></StatusBadge> : session.status === 'completed'
              ? (session.acknowledgement?.method === 'late_no_show' && <StatusBadge tone="amber">No-show</StatusBadge>)
              : <StatusBadge tone={hasSessionAcknowledgement(session) ? 'green' : 'amber'}>{hasSessionAcknowledgement(session) ? 'Acknowledged' : 'Not acknowledged'}</StatusBadge>}
          </div>
          {inHeader && onboarding}
          {pendingChanges.length > 0 && <div className="session-pending-statuses" aria-label="Pending session approvals">
            {pendingChanges.map(change => <StatusBadge key={change.kind} tone="amber">{change.label}</StatusBadge>)}
          </div>}
        </div>
        {/* Keep any pending share approval available if the booking edit is cancelled. */}
        <div className="session-share-postpone" hidden={activeEditor === 'details'}>
          {children}
          {scheduleAllowed && <button data-action-size="section" type="button" className="secondary-button small session-postpone" title={postponementError || undefined} disabled={saving || !postponementEditable || Boolean(activeEditor) || Boolean(requestKind) || Boolean(postponementError) || pendingChanges.length > 0} onClick={schedule.openPostponement}>Postpone</button>}
        </div>
        {scheduleAllowed && <div className="session-detail-actions">
          {activeEditor === 'details' ? (
            <div className="inline-actions">
              <button data-action-size="form" type="button" className="text-action muted-action" disabled={saving || uncertain || Boolean(requestKind)} onClick={() => {
                schedule.cancelChoices()
                setDetailsDraft({ date: session.date ?? '', from: session.from ?? '', to: session.to ?? '', trainerId: session.trainerId })
                setDetailsError('')
                setActiveEditor(null)
              }}>Cancel</button>
              <button data-action-size="form" type="button" className="text-action"
                disabled={saving || (!isOwner && !uncertain && !schedule.requestValid)}
                onClick={isOwner ? saveDetails : schedule.submitRequest}
                aria-label={saving ? 'Saving' : uncertain ? (isOwner ? 'Check original save' : 'Check original change') : 'Save'}>
                {saving ? <SavingLabel /> : uncertain ? 'Check' : 'Save'}
              </button>
            </div>
          ) : (
            <button data-action-size="edit" type="button" className="text-action" disabled={saving || !(isOwner ? bookingEditable : requestEditable) || Boolean(activeEditor || requestKind)}
              onClick={isOwner ? schedule.beginDetails : schedule.beginRequest}>Edit</button>
          )}
        </div>}
      </div>

      {!inHeader && onboarding && <div className="session-onboarding-status">{onboarding}</div>}
      <div className="session-overview-grid">
        <div className="session-overview-item">
          <span className="session-fact-label">Client</span>
          <div className="session-overview-value">
            <strong>{loading ? <LoadingIndicator label="Loading client…" /> : client.name}</strong>
            {!loading && <SessionClientBadge label={sessionClientLabel(client)} />}
            {activeEditor !== 'details' && <RecordLink aria-label="View Client" disabled={!onOpenClient} onClick={onOpenClient} />}
          </div>
        </div>

        <div className="session-overview-item">
          <span className="session-fact-label">Trainer</span>
          <div className="session-overview-value">
            {activeEditor === 'details' ? (
              <SelectField onOpen={schedule.loadTrainers} aria-label={isOwner ? 'Session trainer' : 'Requested replacement trainer'}
                disabled={saving || uncertain || (!isOwner && schedule.timeChanged)} value={detailsDraft.trainerId} onChange={updateField('trainerId')}>
                {!options.some(item => item.id === trainer.id) && <option value={trainer.id}>{trainer.name}</option>}
                {schedule.loadingTrainers && <option disabled value="">Loading trainers…</option>}
                {options.filter(item => item.status !== 'inactive').map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
              </SelectField>
            ) : <strong>{loading ? <LoadingIndicator label="Loading trainer…" /> : trainer.name}</strong>}
            {activeEditor !== 'details' && <RecordLink aria-label="View Trainer" disabled={!onOpenTrainer} onClick={onOpenTrainer} />}
          </div>
        </div>

        <div className="session-overview-item">
          <span className="session-fact-label">Date & time</span>
          {activeEditor === 'details' ? (
            <div className="session-schedule-fields">
              <label>Date<DateField aria-label={isOwner ? 'Session date' : 'Requested session date'} disabled={timeDisabled}
                min={isOwner ? undefined : schedule.clock.date} value={detailsDraft.date} onChange={updateField('date')} /></label>
              <label>From<input autoComplete="off" aria-label={isOwner ? 'Session start time' : 'Requested start time'} type="time" disabled={timeDisabled}
                min={!isOwner && detailsDraft.date === schedule.clock.date ? schedule.clock.time : undefined} value={detailsDraft.from} onChange={updateField('from')} /></label>
              <label>To<input autoComplete="off" aria-label={isOwner ? 'Session end time' : 'Requested end time'} type="time" disabled={timeDisabled}
                value={detailsDraft.to} onChange={updateField('to')} /></label>
            </div>
          ) : <strong>{loading ? <LoadingIndicator label="Loading date and time…" /> : isOpenSession(session) ? 'Date/time not set' : <>{weekday(session.date)}, {formatDate(session.date)} <span className="session-value-unit">· {session.from}–{session.to}</span></>}</strong>}
        </div>

        <div className="session-overview-item" aria-label="Session package details">
          <span className="session-fact-label">Package details</span>
          {loading ? <div className="session-package-summary"><strong><LoadingIndicator label="Loading package…" /></strong><span><LoadingIndicator label="Loading package dates…" /></span></div> : purchased ? <div className="session-package-summary">
            <strong>{purchased.name ?? `${purchased.total} Sessions`} <span className="session-value-unit">· {sessionSequence(session)} / {purchased.total}</span></strong>
            <span><time dateTime={purchased.startDate}>{formatDate(purchased.startDate)}</time> – <time dateTime={purchased.endDate}>{formatDate(purchased.endDate)}</time></span>
          </div> : <strong>Package details unavailable</strong>}
          {packageInactive && <StatusBadge tone="neutral">Package inactive</StatusBadge>}
        </div>
      </div>
      {activeEditor === 'details' && !isOwner && !uncertain && !schedule.trainerChanged && schedule.timeRequestError && (
        <p className="session-schedule-warning validation-copy" role="alert">{schedule.timeRequestError}</p>
      )}
    </Panel>
  )
}
