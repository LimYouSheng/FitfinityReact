import StatusBadge from '../../components/StatusBadge.jsx'
import ControlIcon from '../../components/ControlIcon.jsx'
import BusyLabel from '../../components/BusyLabel.jsx'
import LoadingIndicator from "../../components/LoadingIndicator.jsx"
import FailureFeedback from '../../components/FailureFeedback.jsx'
import { useCallback, useRef, useState } from 'react'
import ConfirmDialog from '../../components/ConfirmDialog.jsx'
import { useActionConfirmation } from '../../components/ActionConfirmationProvider.jsx'
import { businessClock } from '../../app/clock.js'
import SelectField from '../../components/SelectField.jsx'
import { formatDate } from '../../utils/date.js'
import paperLayouts from '../../app/assessmentPaperLayouts.json'
import useSwipeBack from '../../hooks/useSwipeBack.js'
import { ASSESSMENT_FORMS, assessmentErrors, saveAssessment } from '../../app/assessmentForms.js'

/** Entry uses the immutable paper field IDs; the original PDF remains the reference. */
function formLayout(definition) {
  const placements = paperLayouts[definition.id].flatMap(page => page.fields)
  const paperFields = new Map(placements.filter(field => !field.id.startsWith('$')).map(field => [field.id, field]))
  const sections = definition.sections.map(section => ({ ...section, fields: section.fields.filter(field => paperFields.has(field.id)) }))
  return { sections, paperFields }
}
function AssessmentAnswers({ definition, draft, errors, onChange, readOnly }) {
  const {sections,paperFields} = formLayout(definition)
  return <div className="assessment-answers">
    {sections.filter(section => section.fields.length).map(section => <fieldset key={section.title} className="assessment-answer-section">
      <legend>{section.title}</legend>
      {section.fields.map(field => {
        const value = draft.answers[field.id] ?? ''
        const placement = paperFields.get(field.id)
        const props = { 'aria-label': field.label, 'aria-invalid': errors[field.id] ? 'true' : undefined, disabled: readOnly }
        if (readOnly) return <p className="assessment-answer" key={field.id}><strong>{field.label}</strong><span aria-label={field.label}>{value === '' ? '—' : value}</span></p>
        if (field.type === 'checkbox') return <label className="assessment-checkbox" key={field.id}>
          <input {...props} type="checkbox" checked={value === placement.value} onChange={event => onChange(field.id, event.target.checked ? placement.value : '')} />{field.label}
        </label>
        return <label className="onboarding-field" key={field.id}><span className="onboarding-label">{field.label}</span>
          {field.type === 'select' ? <SelectField {...props} value={value} onChange={event => onChange(field.id, event.target.value)}>
            <option value="">Not recorded</option>{field.options.map(option => <option key={option} value={option}>{option}</option>)}
          </SelectField> : ['textarea'].includes(field.type) || ['area', 'cell'].includes(placement.kind)
            ? <textarea {...props} autoComplete="off" value={value} onChange={event => onChange(field.id, event.target.value)} />
            : <input {...props} autoComplete="off" type={field.type === 'number' ? 'number' : 'text'} min={field.min} max={field.max} step={field.type === 'number' ? 'any' : undefined} value={value} onChange={event => onChange(field.id, event.target.value)} />}
          {errors[field.id] && <span className="onboarding-field-error">{errors[field.id]}</span>}
        </label>
      })}
    </fieldset>)}
  </div>
}

export function AssessmentDialog({ definition, person, record, onSave, onSaveDraft, onClose, readOnly, assessor, timeZone,
  fileActions, onEditFilled, actions, guardUncertain = false, saveDisabled = false }) {
  const confirmAction = useActionConfirmation()
  const [initial] = useState(() => record ?? { date: businessClock(new Date(), timeZone).date, assessor: assessor ?? '', answers: {} })
  const [draft, setDraft] = useState(initial)
  const [errors, setErrors] = useState({})
  const [savingAction, setSavingAction] = useState(null)
  const saving = savingAction !== null
  const [uncertain, setUncertain] = useState(false)
  const submitted = useRef(null)
  const pendingSave = useRef(false)
  const body = useRef(null)
  const closing = useRef(false)
  const dirty = JSON.stringify(initial) !== JSON.stringify(draft)
  const close = async () => {
    if (closing.current || pendingSave.current) return
    closing.current = true
    try {
      if (uncertain) {
        if (await confirmAction({ title: 'Leave this save unchecked?', message: 'The save may already be recorded. Reopening this client’s assessments will check its result.', confirmLabel: 'Leave Form' })) onClose()
        return
      }
      if (!readOnly && dirty && !await confirmAction({ title: 'Discard form changes?',
        message: 'The changes in this popup have not been saved. Your other forms will stay as they are.', confirmLabel: 'Discard Changes', danger: true })) return
      onClose()
    } finally { closing.current = false }
  }
  useSwipeBack({ enabled: true, onBack: close, surface: '.assessment-dialog', routeKey: definition.id })
  const save = (completed = true) => {
    if (pendingSave.current || saveDisabled) return
    const validation = uncertain ? {} : assessmentErrors(definition.id, draft, { completed })
    setErrors(validation)
    if (Object.keys(validation).length) {
      // The alert remains visible even when the missing answer has no input.
      queueMicrotask(() => body.current?.querySelector('[aria-invalid="true"], [role="alert"]')?.focus())
      return
    }
    const failed = error => {
      pendingSave.current = false
      setSavingAction(null)
      if (guardUncertain) setUncertain(!(error.status >= 400 && error.status < 500) && !['SESSION_CHANGED', 'SESSION_EXPIRED', 'forbidden'].includes(error.code))
      setErrors({ save: error.message || 'The form could not be saved. Your answers are still here.' })
    }
    try {
      pendingSave.current = true
      if (!uncertain) submitted.current = { completed, handler: completed ? onSave : onSaveDraft, record: saveAssessment(definition.id, draft, new Date().toISOString(), { completed }) }
      const result = submitted.current.handler(submitted.current.record)
      if (result?.then) {
        setSavingAction(submitted.current.completed ? 'complete' : 'draft')
        void result.then(onClose).catch(failed)
      } else onClose()
    } catch (error) { failed(error) }
  }
  const changeAnswer = useCallback((id, value) => {
    setDraft(current => ({ ...current, answers: { ...current.answers, [id]: value } }))
    setErrors(current => Object.keys(current).length ? {} : current)
  }, [])
  const {sections,paperFields}=formLayout(definition)
  const fields=sections.flatMap(section=>section.fields)
  const filled=fields.filter(field=>{
    const v=draft.answers[field.id]
    if(field.type==='checkbox') return v!=null && v===paperFields.get(field.id).value
    return v!=null && String(v).trim()!==''
  }).length
  const progress=fields.length ? filled*100/fields.length : 0
  return <ConfirmDialog open title={definition.title} className="assessment-dialog" cancelDisabled={saving} busyLabel={savingAction === 'complete' && 'Saving'} confirmLabel={onEditFilled ? 'Edit' : uncertain ? 'Check Assessment Save' : 'Complete'} confirmDisabled={saving || saveDisabled}
    progress={<div className="form-progress" role="progressbar" aria-label="Form progress" aria-valuenow={Math.round(progress)}>
      <div style={{width:progress+'%'}} />
    </div>}
    formStatus={readOnly && record?.status==='filled' && <StatusBadge tone="green">Completed</StatusBadge>}
    headerActions={fileActions?.(saving || uncertain)}
    draftAction={!readOnly && onSaveDraft && <button data-action-size="assessment" type="button" className="secondary-button save-partial" disabled={saving || uncertain || saveDisabled} onClick={() => save(false)}>{savingAction === 'draft' ? <BusyLabel>Saving</BusyLabel> : 'Save as Draft'}</button>}
    cancelLabel={readOnly ? (onEditFilled ? null : 'Close') : 'Cancel'} hideConfirm={readOnly && !onEditFilled} onConfirm={onEditFilled ?? (() => save())} onCancel={close}
    onKeyDown={event => { if (event.key === 'Escape' && !event.defaultPrevented) { event.preventDefault(); event.stopPropagation(); void close() } }}>
    <div ref={body} className="assessment-form">
      {errors.save && <FailureFeedback error={errors.save} />}
      {Object.keys(errors).some(key => key !== 'save') && <p className="onboarding-error" role="alert" tabIndex={-1}>{Object.entries(errors).find(([key]) => key !== 'save')?.[1]}</p>}
      {actions}

      <div tabIndex={-1} data-modal-initial-focus className="assessment-metadata" role="group" aria-label="Form details">
        <p className="assessment-answer"><strong>Name</strong><span>{person.name}</span></p>
        <p className="assessment-answer"><strong>Assessment date</strong><span>{formatDate(draft.date)}</span></p>
      </div>
      <AssessmentAnswers definition={definition} draft={draft} errors={errors} onChange={changeAnswer} readOnly={readOnly || saving || uncertain} />
    </div>
  </ConfirmDialog>
}

/** One form grid and popup owner, shared by onboarding and saved profile viewing. */
export default function ClientAssessments({ people, activePerson, setActivePerson, onChange, readOnly = false,
  fillUnfilled = false, onSaveForm, onEditChange, disabled = false, assessor, timeZone, renderForm, canOpenForm, loading = false }) {
  const [openForm, setOpenForm] = useState(null)
  const [announcement, setAnnouncement] = useState('')
  const person = people[activePerson] ?? people[0] ?? {}
  const records = person.assessments ?? {}
  const count = ASSESSMENT_FORMS.filter(form => records[form.id]?.status === 'filled').length
  return <div className="client-assessments">
    {people.length > 1 && <div className="onboarding-person-tabs" role="group" aria-label="Assessment client tabs">
      {people.map((item, index) => <button key={index} type="button" aria-pressed={activePerson === index}
        className={activePerson === index ? 'active' : ''} onClick={() => { setActivePerson(index); setAnnouncement('') }}>{item.name?.trim() || `Client ${index + 1}`}</button>)}
    </div>}
    <div className="assessment-grid-heading"><span>{loading ? <LoadingIndicator label="Loading filled assessment count…" /> : `${count} of ${ASSESSMENT_FORMS.length} filled`}</span></div>
    <div className="assessment-grid" aria-label={`Assessment forms for ${person.name}`}>
      {ASSESSMENT_FORMS.map(definition => {
        const filled = !loading && records[definition.id]?.status === 'filled'
        const status = filled ? 'Filled' : records[definition.id]?.status === 'draft' ? 'Draft' : records[definition.id]?.status === 'voided' ? 'Voided' : 'Not filled'
        return <button key={definition.id} type="button" className={`assessment-card${filled ? ' is-filled' : status==='Draft' ? ' is-draft' : ''}`}
          aria-label={`${definition.title} — ${loading ? 'Loading' : status}`} disabled={loading || disabled || (canOpenForm ? !canOpenForm(person, definition, records[definition.id]) : readOnly && !filled && !fillUnfilled)}
          onClick={event => {
            // Touch browsers do not necessarily focus a tapped button. Give the shared modal owner a reliable return target.
            event.currentTarget.focus({ preventScroll: true })
            if (fillUnfilled && !filled) onEditChange?.(true)
            setOpenForm(definition)
          }}>
          <strong>{definition.title}</strong>
          <span className="assessment-status">{loading ? <LoadingIndicator label={`Loading ${definition.title} status…`} /> : <>{status}</>}</span><ControlIcon name="next"/>
        </button>
      })}
    </div>
    <span className="visually-hidden" role="status" aria-live="polite">{announcement}</span>
    {!loading && openForm && (renderForm ? renderForm({ definition: openForm, person, record: records[openForm.id], onClose: () => { setOpenForm(null); onEditChange?.(false) } }) : <AssessmentDialog key={`${activePerson}-${openForm.id}`} definition={openForm} person={person}
      record={records[openForm.id]} readOnly={readOnly && !(fillUnfilled && records[openForm.id]?.status !== 'filled')}
      assessor={assessor} timeZone={timeZone} onClose={() => { setOpenForm(null); onEditChange?.(false) }} onSave={record => {
        if (fillUnfilled) return onSaveForm(activePerson, openForm.id, record).then(() => {
          setAnnouncement(`${openForm.title} saved for ${person.name}.`)
        })
        onChange(people.map((item, index) => index === activePerson ? { ...item, assessments: { ...records, [openForm.id]: record } } : item))
        setAnnouncement(`${openForm.title} saved for ${person.name}.`)
      }} />)}
  </div>
}
