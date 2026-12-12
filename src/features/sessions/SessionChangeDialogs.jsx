import FailureFeedback from '../../components/FailureFeedback.jsx'
import ConfirmDialog from '../../components/ConfirmDialog.jsx'
import DateField from '../../components/DateField.jsx'
import SelectField from '../../components/SelectField.jsx'
import { formatDate } from '../../utils/date.js'

export default function SessionChangeDialogs({ schedule, saving, detailsError, setDetailsError, replacementTrainers }) {
  const { requestKind, setRequestKind, timeRequestDraft, setTimeRequestDraft, trainerRequestId, setTrainerRequestId, clock, timeRequestError, validSchedule, submitTimeRequest, submitTrainerRequest } = schedule

  return (
    <>
          <ConfirmDialog open={requestKind === 'postpone'} title="Postpone this session?"
            busyLabel={saving && 'Saving'} confirmLabel="Confirm Postponement" confirmDisabled={saving || !schedule.postponement}
            onCancel={() => { if (!saving) { setRequestKind(null); setDetailsError('') } }} onConfirm={schedule.submitPostponement}>
            <p>When applied, this session becomes open with date/time not set. Its old booking is released. Other bookings, package credits and validity stay unchanged. Dated sessions are renumbered chronologically.</p>
            {schedule.postponement?.outcome === 'requested' && <p>Owner approval is required. The current booking stays unchanged until approved.</p>}
            <table className="postponement-preview"><thead><tr><th>Current slot</th><th>New state</th></tr></thead><tbody>
              {schedule.postponement?.changes.map(change => <tr key={change.sessionId}><td>{formatDate(change.before.date)}<br />{change.before.from}–{change.before.to}</td><td>Open session · Date/time not set</td></tr>)}
            </tbody></table>
            {detailsError && <FailureFeedback error={detailsError} />}
          </ConfirmDialog>
          <ConfirmDialog
            open={requestKind === 'time'}
            title="Request Time Change"
            busyLabel={saving && 'Submitting'} confirmLabel={schedule.requestUncertain ? 'Check original change' : 'Review Request'}
            confirmDisabled={saving || (!schedule.requestUncertain && (!validSchedule(timeRequestDraft) || Boolean(timeRequestError)))}
            onCancel={() => {
              if (!saving) { setRequestKind(null); setDetailsError('') }
            }}
            onConfirm={submitTimeRequest}
          >
            <div className="session-request-fields">
              <label>Date<DateField aria-label="Requested session date" disabled={saving || schedule.requestUncertain}  min={clock.date} value={timeRequestDraft.date} onChange={event => { setDetailsError(''); setTimeRequestDraft(current => ({ ...current, date: event.target.value })) }} /></label>
              <label>From<input autoComplete="off" aria-label="Requested start time" disabled={saving || schedule.requestUncertain} type="time" min={timeRequestDraft.date === clock.date ? clock.time : undefined} value={timeRequestDraft.from} onChange={event => { setDetailsError(''); setTimeRequestDraft(current => ({ ...current, from: event.target.value })) }} /></label>
              <label>To<input autoComplete="off" aria-label="Requested end time" disabled={saving || schedule.requestUncertain} type="time" value={timeRequestDraft.to} onChange={event => setTimeRequestDraft(current => ({ ...current, to: event.target.value }))} /></label>
            </div>
            {detailsError && <FailureFeedback error={detailsError} />}
            {timeRequestError && <p className="validation-copy" role="alert">{timeRequestError}</p>}
          </ConfirmDialog>

          <ConfirmDialog
            open={requestKind === 'trainer'}
            title="Request Trainer Change"
            busyLabel={saving && 'Submitting'} confirmLabel={schedule.requestUncertain ? 'Check original change' : 'Review Request'}
            confirmDisabled={saving || (!schedule.requestUncertain && !trainerRequestId)}
            onCancel={() => {
              if (!saving) { setRequestKind(null); setDetailsError('') }
            }}
            onConfirm={submitTrainerRequest}
          >
            <label className="session-request-trainer">
              Replacement trainer
              <SelectField aria-label="Requested replacement trainer" disabled={saving || schedule.requestUncertain} value={trainerRequestId} onChange={event => setTrainerRequestId(event.target.value)}>
                <option value="">Choose trainer</option>
                {replacementTrainers.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
              </SelectField>
            </label>
            {detailsError && <FailureFeedback error={detailsError} />}
          </ConfirmDialog>
    </>
  )
}
