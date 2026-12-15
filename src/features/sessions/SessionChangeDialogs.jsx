import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import ConfirmDialog from '../../components/ConfirmDialog.jsx'
import { formatDate } from '../../utils/date.js'

export default function SessionChangeDialogs({ schedule, saving, detailsError, setDetailsError }) {
  const { requestKind, setRequestKind } = schedule

  return (
    <ConfirmDialog open={requestKind === 'postpone'} title="Postpone this session?"
      busyLabel={saving && 'Saving'} confirmLabel="Confirm" confirmDisabled={saving || !schedule.postponement}
      onCancel={() => { if (!saving) { schedule.cancelPostponement(); setRequestKind(null); setDetailsError('') } }} onConfirm={schedule.submitPostponement}>
      <p>This session will become open. Set a new date and time in Upcoming Sessions.</p>
      {schedule.postponement?.outcome === 'requested' && <p>Owner approval is required. The current booking stays unchanged until approved.</p>}
      <table className="postponement-preview"><thead><tr><th>Old session</th><th>New session</th></tr></thead><tbody>
        {!schedule.postponement && <tr><td><LoadingIndicator label="Loading current slot…" /></td><td>Open session<br />Date/time not set</td></tr>}
        {schedule.postponement?.changes.map(change => <tr key={change.sessionId}><td>{formatDate(change.before.date)}<br />{change.before.from}–{change.before.to}</td><td>Open session<br />Date/time not set</td></tr>)}
      </tbody></table>
      {detailsError && <FailureFeedback error={detailsError} />}
    </ConfirmDialog>
  )
}
