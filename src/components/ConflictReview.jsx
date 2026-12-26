import { profilePhone, staffProfilePhone } from '../app/contact.js'

const display = value => typeof value === 'boolean' ? value ? 'Yes' : 'No' : String(value ?? '') || '—'

/** Compare only the fields this decision can replace, inside the standard confirmation. */
export default function ConflictReview({ fields }) {
  const changes = fields.filter(([, saved, proposed]) => display(saved) !== display(proposed))
  return <>
    <p>Review the latest saved values before confirming.</p>
    <dl className="library-summary">
      {changes.map(([name, saved, proposed]) => <div key={name}>
        <dt>{name}</dt><dd><strong>Saved</strong> {display(saved)}<br /><strong>Your draft</strong> {display(proposed)}</dd>
      </div>)}
    </dl>
  </>
}

export function ContactReview({ saved, draft, trainer, self = false }) {
  return <ConflictReview fields={[
    ...(!self ? [['Name', saved.name, draft.name]] : []),
    ['Mobile Number', profilePhone(staffProfilePhone(saved)), profilePhone(staffProfilePhone(draft))],
    ['Birthday', saved.birthday, draft.birthday],
    ['Gender', saved.gender, draft.gender],
    ...(trainer ? [
      ['Trainer type', saved.trainerType, draft.trainerType],
      ['Qualifications', saved.qualifications, draft.qualifications],
      ...(!self ? [['Public profile', saved.publicProfile, draft.publicProfile]] : []),
    ] : []),
  ]} />
}
