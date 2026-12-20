import { trainerPending } from '../app/status.js'
function GuidanceItem({ children, target, tab, onSelect }) {
  return <li>{target && target !== tab
    ? <button type="button" className="pending-link" onClick={() => onSelect(target)}>{children}</button>
    : <span className="pending-link">{children}</span>}</li>
}

export function ClientPendingGuidance({ intake, couple, canAddPackage, canCompleteForms, tab, onSelect }) {
  if (!intake?.needsPackage && !intake?.needsForms) return null
  const { needsPackage, needsForms, people } = intake
  return <ul className="pending-guidance" aria-label="Pending client requirements">
    {needsPackage && <GuidanceItem target={canAddPackage && 'package'} tab={tab} onSelect={onSelect}>
      {canAddPackage ? 'Add a package' : 'A package is needed'}
    </GuidanceItem>}
    {needsForms && canCompleteForms && people.length > 0
      ? people.map(({ name, remaining }, index) =>
        <GuidanceItem key={index} target="assessments" tab={tab} onSelect={onSelect}>
          Complete {remaining} health {remaining === 1 ? 'form' : 'forms'}{couple && ` for ${name}`}
        </GuidanceItem>)
      : needsForms && <GuidanceItem target={canCompleteForms && 'assessments'} tab={tab} onSelect={onSelect}>
        {canCompleteForms ? 'Complete the remaining health forms' : 'Health forms are incomplete'}
      </GuidanceItem>}
  </ul>
}

export function TrainerPendingGuidance({ trainer, self, tab, onSelect }) {
  if (!trainerPending(trainer)) return null
  const locked = trainer.approvalNeeded?.availability !== false
  const instruction = trainer.approvalNeeded?.availability === false
    ? 'Save your first availability slot' : 'Ask the Owner to enable Manage Schedules'
  return <ul className="pending-guidance" aria-label="Pending trainer requirements">
    {trainer.awaitingFirstSignIn && <GuidanceItem>Waiting for the trainer’s first sign-in</GuidanceItem>}
    {trainer.awaitingAvailability && <GuidanceItem target={!locked && self && 'availability'} tab={tab} onSelect={onSelect}>
      {self ? instruction : locked ? 'Enable Manage Schedules so the Trainer can add availability' : 'The trainer needs to add an availability slot'}
    </GuidanceItem>}
  </ul>
}
