import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import Panel from '../../components/Panel.jsx'
import ControlIcon from '../../components/ControlIcon.jsx'
import SessionOverview from './SessionOverview.jsx'
import SessionNotes from './SessionNotes.jsx'
import ExercisePlanEditor from './ExercisePlanEditor.jsx'

const EMPTY = Object.freeze({})
const ITEMS = Object.freeze([])

/** Render the same section owners as the loaded page; unknown values have no status tone. */
export default function SessionDetailsLoading({ label = 'Loading session…' }) {
  return <div aria-busy="true" aria-label={label}>
    <SessionOverview loading session={EMPTY} client={EMPTY} trainer={EMPTY} trainers={ITEMS} status={EMPTY}
      pendingChanges={ITEMS} isOwner saving schedule={EMPTY}>
      <button type="button" className="secondary-button small action-icon" aria-label="Share session" disabled><ControlIcon name="share" /></button>
    </SessionOverview>
    <Panel className="top-gap exercise-plan-panel"><ExercisePlanEditor loading previousPlan={<button data-action-size="plan" type="button" className="text-action" disabled>Previous Plan</button>} items={ITEMS} catalog={ITEMS} defaults={EMPTY} /></Panel>
    <SessionNotes loading session={EMPTY} outcome={EMPTY} displayedSummary="" canEditNotes saving />
    <Panel className="top-gap session-acknowledgement-panel">
      <div className="section-head"><h2>Acknowledgement</h2></div>
      <div className="empty"><LoadingIndicator label="Loading acknowledgement…" /></div>
      <div className="session-primary-actions">
        <button type="button" className="session-action-button session-acknowledge-button" disabled>Client Sign</button>
        <button type="button" className="session-action-button session-acknowledge-button" disabled>Trainer Sign</button>
      </div>
    </Panel>
  </div>
}
