import { trainerPending } from '../app/status.js'
function GuidanceItem({ children, target, tab, onSelect, person, activePerson, informational = false }) {
  const sameSection = target === tab && (person === undefined || person === activePerson)
  return <li>{target && !sameSection
    ? <button type="button" className={informational ? 'pending-link pending-notice' : 'pending-link'} onClick={() => person === undefined ? onSelect(target) : onSelect(target, person)}>{children}</button>
    : <span className="pending-link">{children}</span>}</li>
}

export function ClientPendingGuidance({ intake, couple, canAddPackage, canCompleteForms, canReadForms = canCompleteForms, activePerson, tab, onSelect }) {
  if (!intake?.needsPackage && !intake?.needsForms) return null
  const { needsPackage, needsForms, people } = intake
  return <ul className="pending-guidance" aria-label="Pending client requirements">
    {needsPackage && <GuidanceItem informational={!canAddPackage} target="package" tab={tab} onSelect={onSelect}>
      {canAddPackage ? 'Add a package' : 'A package is needed'}
    </GuidanceItem>}
    {needsForms && canCompleteForms && people.length > 0
      ? people.map(({ name, remaining, index }) =>
        <GuidanceItem key={index} target="assessments" person={index} activePerson={activePerson} tab={tab} onSelect={onSelect}>
          Complete {remaining} health {remaining === 1 ? 'form' : 'forms'}{couple && ` for ${name}`}
        </GuidanceItem>)
      : needsForms && <GuidanceItem informational={!canCompleteForms} target={canReadForms && 'assessments'} tab={tab} onSelect={onSelect}>
        {canCompleteForms ? 'Complete the remaining health forms' : 'Health forms are incomplete'}
      </GuidanceItem>}
  </ul>
}

export function TrainerPendingGuidance({ trainer, self, permissionsLocked, tab, onSelect }) {
  if (!trainerPending(trainer)) return null
  const locked = trainer.approvalNeeded?.availability !== false
  const instruction = trainer.approvalNeeded?.availability === false
    ? 'Save your first availability slot' : 'Ask the Owner to enable Manage Schedules'
  return <ul className="pending-guidance" aria-label="Pending trainer requirements">
    {trainer.awaitingFirstSignIn && <GuidanceItem>First Sign-in</GuidanceItem>}
    {trainer.awaitingAvailability && <GuidanceItem informational={!self || locked} target={locked ? 'permissions' : 'availability'} tab={tab} onSelect={onSelect}>
      {self || (permissionsLocked && locked) ? instruction : locked ? 'Enable Manage Schedules so the Trainer can add availability' : 'The trainer needs to add an availability slot'}
    </GuidanceItem>}
  </ul>
}
