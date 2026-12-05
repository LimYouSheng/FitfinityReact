import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import SavingLabel from '../../components/SavingLabel.jsx'
import { isOpenSession, sessionSequence } from '../../app/sessionRules.js'
import Panel from '../../components/Panel.jsx'
import DateField from '../../components/DateField.jsx'
import SelectField from '../../components/SelectField.jsx'
import StatusBadge from '../../components/StatusBadge.jsx'
import { hasSessionAcknowledgement } from '../../app/signature.js'
import { formatDate, weekday } from '../../utils/date.js'

export default function SessionOverview({ loading = false, children, session, client, trainer, trainers, purchased, clientInactive, packageInactive, status, pendingChanges, isOwner, sessionEditable, requestEditable = sessionEditable, bookingEditable = sessionEditable, postponementEditable = sessionEditable, bookingUncertain = false, activeEditor, setActiveEditor, saving, setDetailsError, schedule, onOpenClient, onOpenTrainer }) {
  const { detailsDraft, setDetailsDraft, requestKind, timeChangeError, saveDetails } = schedule

  const postponementError = isOpenSession(session) ? 'This session is already open.' : !purchased || purchased.id !== client.package?.id ? 'Postpone is available only for the current package.' : timeChangeError

  return (
    <Panel className={`session-overview-panel ${isOwner ? 'owner' : 'trainer'} ${activeEditor === 'details' || requestKind ? 'editing-section' : ''}`}>
      <div className="section-head">
        <div className={`session-overview-heading ${pendingChanges.length ? 'has-pending-requests' : ''}`}>
          <h2>Session Overview</h2>
          <div className={`session-status-groups ${pendingChanges.length ? 'has-pending' : ''}`}>
            <div className="session-overview-statuses" aria-label="Session status summary">
              <StatusBadge tone={loading ? 'neutral' : status.tone}>{loading ? <LoadingIndicator label="Loading session status…" /> : `Session · ${status.label}`}</StatusBadge>
              {loading ? <StatusBadge><LoadingIndicator label="Loading acknowledgement status…" /></StatusBadge> : session.status === 'completed'
                ? <StatusBadge tone={session.whatsappOpenedAt ? 'green' : 'amber'}>WhatsApp · {session.whatsappOpenedAt ? 'Opened' : 'Not opened'}</StatusBadge>
                : <StatusBadge tone={hasSessionAcknowledgement(session) ? 'green' : 'amber'}>{hasSessionAcknowledgement(session) ? 'Acknowledged' : 'Not acknowledged'}</StatusBadge>}
            </div>
            {pendingChanges.length > 0 && <div className="session-pending-statuses" aria-label="Pending session approvals">
              {pendingChanges.map(change => <StatusBadge key={change.kind} tone="amber">{change.label}</StatusBadge>)}
            </div>}
          </div>
        </div>
        <div className="session-detail-actions">
          <div className="session-share-postpone">
            {children}
            <button data-action-size="section" type="button" className="secondary-button small session-postpone" title={postponementError || undefined} disabled={saving || !postponementEditable || Boolean(activeEditor) || Boolean(requestKind) || Boolean(postponementError) || pendingChanges.length > 0} onClick={schedule.openPostponement}>Postpone</button>
          </div>
          {activeEditor === 'details' ? (
            <div className="inline-actions">
              <button data-action-size="form" type="button" className="text-action muted-action" disabled={saving || Boolean(requestKind)} onClick={() => {
                setDetailsDraft({ date: session.date ?? '', from: session.from ?? '', to: session.to ?? '', trainerId: session.trainerId })
                setDetailsError('')
                setActiveEditor(null)
              }}>{isOwner ? 'Cancel' : 'Done'}</button>
              {isOwner && <button data-action-size="form" type="button" className="text-action" disabled={saving} onClick={saveDetails} aria-label={saving ? 'Saving' : bookingUncertain ? 'Check original save' : 'Save'}>{saving ? <SavingLabel /> : bookingUncertain ? "Check" : 'Save'}</button>}
            </div>
          ) : (
            <button data-action-size="edit" type="button" className="text-action" disabled={saving || !(isOwner ? bookingEditable : requestEditable) || Boolean(activeEditor || requestKind)}
              onClick={isOwner ? schedule.beginDetails : () => setActiveEditor('details')}>Edit</button>
          )}
        </div>
      </div>

      <div className="session-overview-grid">
        <div className="session-overview-item">
          <span className="session-fact-label">Client</span>
          <div className="session-overview-value">
            <strong>{loading ? <LoadingIndicator label="Loading client…" /> : client.name}</strong>
            {clientInactive && <StatusBadge tone="amber">Client inactive</StatusBadge>}
            {activeEditor !== 'details' && <button type="button" className="secondary-button small action-icon" aria-label="View Client" disabled={!onOpenClient} onClick={onOpenClient}><span aria-hidden="true">→</span></button>}
          </div>
        </div>

        <div className="session-overview-item">
          <span className="session-fact-label">Trainer</span>
          <div className="session-overview-value">
            {activeEditor === 'details' && isOwner ? (
              <SelectField aria-label="Session trainer" disabled={saving || bookingUncertain} value={detailsDraft.trainerId} onChange={event => setDetailsDraft(current => ({ ...current, trainerId: event.target.value }))}>
                {trainers.filter(item => item.status !== 'inactive').map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
              </SelectField>
            ) : <strong>{loading ? <LoadingIndicator label="Loading trainer…" /> : trainer.name}</strong>}
            {!isOwner && activeEditor === 'details' && <button data-action-size="package" type="button" className="text-action" disabled={saving || Boolean(requestKind)} onClick={() => void schedule.openRequest('trainer')}>Change Trainer</button>}
            {activeEditor !== 'details' && <button type="button" className="secondary-button small action-icon" aria-label="View Trainer" disabled={!onOpenTrainer} onClick={onOpenTrainer}><span aria-hidden="true">→</span></button>}
          </div>
        </div>

        <div className="session-overview-item">
          <span className="session-fact-label">Date & time</span>
          {activeEditor === 'details' && isOwner ? (
            <div className="session-schedule-fields">
              <label>Date<DateField aria-label="Session date" disabled={saving || bookingUncertain} value={detailsDraft.date} onChange={event => setDetailsDraft(current => ({ ...current, date: event.target.value }))} /></label>
              <label>From<input autoComplete="off" aria-label="Session start time" type="time" disabled={saving || bookingUncertain} value={detailsDraft.from} onChange={event => setDetailsDraft(current => ({ ...current, from: event.target.value }))} /></label>
              <label>To<input autoComplete="off" aria-label="Session end time" type="time" disabled={saving || bookingUncertain} value={detailsDraft.to} onChange={event => setDetailsDraft(current => ({ ...current, to: event.target.value }))} /></label>
            </div>
          ) : <strong>{loading ? <LoadingIndicator label="Loading date and time…" /> : isOpenSession(session) ? 'Date/time not set' : `${weekday(session.date)}, ${formatDate(session.date)} · ${session.from}–${session.to}`}</strong>}
          {!isOwner && activeEditor === 'details' && <button data-action-size="package" type="button" className="text-action" disabled={saving || Boolean(requestKind) || (Boolean(timeChangeError) && !schedule.requestUncertain)} title={timeChangeError || undefined} onClick={() => void schedule.openRequest('time')}>Change Date & Time</button>}
        </div>

        <div className="session-overview-item" aria-label="Session package details">
          <span className="session-fact-label">Package details</span>
          {loading ? <div className="session-package-summary"><strong><LoadingIndicator label="Loading package…" /></strong><span><LoadingIndicator label="Loading package dates…" /></span></div> : purchased ? <div className="session-package-summary">
            <strong>{purchased.name ?? `${purchased.total} Sessions`} · {sessionSequence(session)} / {purchased.total}</strong>
            <span><time dateTime={purchased.startDate}>{formatDate(purchased.startDate)}</time> – <time dateTime={purchased.endDate}>{formatDate(purchased.endDate)}</time></span>
          </div> : <strong>Package details unavailable</strong>}
          {packageInactive && <StatusBadge tone="amber">Package inactive</StatusBadge>}
        </div>
      </div>
    </Panel>


  )
}
