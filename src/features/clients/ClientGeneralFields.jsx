import { useState } from 'react'
import SelectField from '../../components/SelectField.jsx'
import Field from '../../components/OnboardingField.jsx'
import ClientPersonFields from './ClientPersonFields.jsx'

/** Shared personal fields for creation and profile editing; purchased client type is fixed on edit. */
export default function ClientGeneralFields({ draft, errors = {}, activePerson, setActivePerson, onChange, editing = false, contactOnly = false }) {
  // Visibility follows the reviewed record, even when replacing a note by clearing it first.
  const [legacyNotes] = useState(() => draft.people.map(person => Boolean(person.healthNotes)))
  const update = onChange
  const personLabel = draft.type === 'Couple' ? `Client ${activePerson + 1}` : 'Client'
  const updatePerson = nextPerson => update({ people: draft.people.map((person, index) => index === activePerson ? nextPerson : person) })
  return (
    <div className="onboarding-general-fields">
      <Field label="Client type" required error={errors.type}>
        <SelectField aria-label="Client type" disabled={editing} value={draft.type} onChange={event => { update({ type: event.target.value }); setActivePerson(0) }}>
          <option value="Individual">Single</option><option value="Couple">Couple</option>
        </SelectField>
      </Field>
      {!editing && draft.type === 'Couple' && (
        <div className="onboarding-person-tabs" role="group" aria-label="Couple client tabs">
          {[0, 1].map(index => (
            <button key={index} type="button" className={activePerson === index ? 'active' : ''} aria-pressed={activePerson === index} onClick={() => setActivePerson(index)}>
              Client {index + 1}
            </button>
          ))}
        </div>
      )}
      <ClientPersonFields showLegacyNotes={editing && !contactOnly && legacyNotes[activePerson]} person={draft.people[activePerson]} labelPrefix={personLabel} requireComplete={!editing} errors={Object.fromEntries(Object.entries(errors).filter(([key]) => key.startsWith(`people.${activePerson}.`)).map(([key, value]) => [key.split('.').slice(2).join('.'), value]))} onChange={updatePerson} />
      {!contactOnly && <Field label="Remarks" error={errors.remarks}><textarea autoComplete="off" aria-label="Remarks" placeholder="Add remarks" value={draft.remarks} onChange={event => update({ remarks: event.target.value })} /></Field>}
    </div>
  )
}
