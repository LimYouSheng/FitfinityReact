import SessionAcknowledgement from './SessionAcknowledgement.jsx'
import { adminAllows, canSchedule } from '../../app/permissions.js'
import Panel from '../../components/Panel.jsx'
import { SessionShareButton } from './SessionSummaryExport.jsx'
import SessionOverview from './SessionOverview.jsx'
import SessionNotes from './SessionNotes.jsx'
import ExercisePlanEditor from './ExercisePlanEditor.jsx'

const EMPTY = Object.freeze({})
const ITEMS = Object.freeze([])

/** Render the same section owners as the loaded page; unknown values have no status tone. */
export default function SessionDetailsLoading({ user, label = 'Loading session…' }) {
  const canEdit = adminAllows(user, 'sessionContent')
  return <div aria-busy="true" aria-label={label}>
    <SessionOverview loading session={EMPTY} client={EMPTY} trainer={EMPTY} trainers={ITEMS} status={EMPTY}
      pendingChanges={ITEMS} scheduleAllowed={canSchedule(user)} isOwner saving schedule={EMPTY}>
      {adminAllows(user, 'sessionPdfSharing') && <SessionShareButton disabled />}
    </SessionOverview>
    <Panel className="top-gap session-section exercise-plan-panel"><ExercisePlanEditor loading canEdit={canEdit} items={ITEMS} catalog={ITEMS} /></Panel>
    <SessionNotes loading session={EMPTY} outcome={EMPTY} displayedSummary="" canEditNotes={canEdit} saving />
    <SessionAcknowledgement loading session={EMPTY} canSign={canEdit && adminAllows(user, 'sessionAcknowledgement')} />
  </div>
}
