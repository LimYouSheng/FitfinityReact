import SessionAcknowledgement from './SessionAcknowledgement.jsx'
import Panel from '../../components/Panel.jsx'
import { SessionShareButton } from './SessionSummaryExport.jsx'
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
      <SessionShareButton disabled />
    </SessionOverview>
    <Panel className="top-gap session-section exercise-plan-panel"><ExercisePlanEditor loading items={ITEMS} catalog={ITEMS} /></Panel>
    <SessionNotes loading session={EMPTY} outcome={EMPTY} displayedSummary="" canEditNotes saving />
    <SessionAcknowledgement loading session={EMPTY} />
  </div>
}
