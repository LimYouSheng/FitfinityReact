import SelectField from '../../components/SelectField.jsx'

/** The directory, profile draft and health records use the same person order. */
export default function ClientPersonSelect({ people, activePerson, setActivePerson, disabled }) {
  if (!people || people.length < 2) return null
  const names = people.map(person => person.name?.trim())
  return <div className="client-person-select">
    <SelectField aria-label="Select client" value={activePerson} disabled={disabled}
      onChange={event => setActivePerson(Number(event.target.value))}>
      {names.map((name, index) => {
        const fallback = `Client ${index + 1}`
        const duplicate = names.indexOf(name) !== names.lastIndexOf(name)
        return <option key={index} value={index}>{!name ? fallback : duplicate ? `${name} (${fallback})` : name}</option>
      })}
    </SelectField>
  </div>
}
