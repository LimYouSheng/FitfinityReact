import StaffPersonalFields from '../../components/StaffPersonalFields.jsx'
import SuggestionField from '../../components/SuggestionField.jsx'
import SelectField from '../../components/SelectField.jsx'
import ControlIcon from '../../components/ControlIcon.jsx'
import { useMemo, useRef, useState } from 'react'
import Field from '../../components/OnboardingField.jsx'

/** One owner for trainer personal controls in creation and profile editing. */
export default function TrainerGeneralFields({ draft, errors = {}, policy, trainers, onChange: update, requireComplete = false, emailReadOnly = false, self = false }) {
  const types = useMemo(() => [...new Set([...policy.trainerTypes, ...trainers.map(trainer => trainer.trainerType).filter(Boolean)])].sort(), [policy.trainerTypes, trainers])
  return (
    <div className="onboarding-grid">
      <StaffPersonalFields label="Trainer" nameReadOnly={self} draft={draft} errors={errors} onChange={update} requireComplete={requireComplete} emailReadOnly={emailReadOnly} />
      <Field label="Trainer type" required error={errors.trainerType}>
        <SuggestionField aria-label="Trainer type" placeholder="Select or type" options={types} value={draft.trainerType} onChange={event => update({ trainerType: event.target.value })} />
      </Field>
      {!self && <Field label="Public profile" error={errors.publicProfile}>
        <SelectField aria-label="Trainer public profile" value={draft.publicProfile} onChange={event => update({ publicProfile: event.target.value })}>
          <option>Visible</option><option>Hidden</option>
        </SelectField>
      </Field>}
      <QualificationFields initial={draft.qualifications} error={errors.qualifications} onChange={qualifications => update({qualifications})} />
      {emailReadOnly && !self && <p className="helper onboarding-span-2">Use Change Login Email after closing this edit to verify a new address.</p>}
    </div>
  )
}

function QualificationFields({initial, onChange, error}) {
  const serial = useRef(0)
  const [rows,setRows] = useState(() => (initial || '').split('\n').filter(Boolean).map((text,id) => ({id,text})))
  function write(next) {
    setRows(next)
    onChange(next.map(row=>row.text).filter(text=>text.trim()).join('\n'))
  }
  function add(){
    const empty = rows.find(row => !row.text.trim())
    if (empty) return document.getElementById('qual-'+empty.id)?.focus()
    setRows([...rows, {id:--serial.current,text:'', added:true}])
  }
  return <>
    <button type="button" className="exercise-add-detail-field qualification-add" aria-label="Add qualification" onClick={add}>
      <span aria-hidden="true">+</span> Qualification
    </button>
    {rows.length > 0 && <div className="qualifications-list" role="group" aria-label="Qualifications">
      {rows.map(({id,text,added}, i) => <div className="onboarding-field" key={id}>
        <label className="onboarding-label" htmlFor={'qual-'+id}>Qualification {i+1}</label>
        <div className="qualification-input">
          <input id={'qual-'+id} autoFocus={added} autoComplete="off" placeholder="Enter qualification" value={text}
            aria-invalid={Boolean(error)} aria-describedby={error ? 'qualification-error' : undefined}
            onChange={e=>write(rows.map(row=>row.id===id?{id,text:e.target.value}:row))}/>
          <button type="button" className="qualification-remove" aria-label={'Remove qualification '+(i+1)}
            onClick={()=>write(rows.filter(row=>row.id!==id))}><ControlIcon name="close"/></button>
        </div>
      </div>)}
    </div>}
    {error && <span id="qualification-error" className="onboarding-field-error">{error}</span>}
  </>
}
