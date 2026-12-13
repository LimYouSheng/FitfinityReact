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
function AssessmentAnswers({ definition, draft, errors, onChange, readOnly }) {
  const placements = paperLayouts[definition.id].flatMap(page => page.fields)
  const paperFields = new Map(placements.filter(field => !field.id.startsWith('$')).map(field => [field.id, field]))
  const sections = definition.sections.map(section => ({ ...section, fields: section.fields.filter(field => paperFields.has(field.id)) }))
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
  saveLabel = 'Save', actions, guardUncertain = false, saveDisabled = false }) {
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
  return <ConfirmDialog open title={definition.title} className="assessment-dialog" cancelDisabled={saving} busyLabel={savingAction === 'complete' && 'Saving'} confirmLabel={uncertain ? 'Check Assessment Save' : saveLabel} confirmDisabled={saving || saveDisabled}
    cancelLabel={readOnly ? 'Close' : 'Cancel'} hideConfirm={readOnly} onConfirm={() => save()} onCancel={close}
    onKeyDown={event => { if (event.key === 'Escape' && !event.defaultPrevented) { event.preventDefault(); event.stopPropagation(); void close() } }}>
    <div ref={body} className="assessment-form">
      <div className="assessment-form-heading"><div><h3 tabIndex={-1} data-modal-initial-focus>{definition.paperTitle}</h3><p className="assessment-person">{definition.subtitle}</p></div>
        <a data-action-size="assessment" className="secondary-button assessment-source" href={`${import.meta.env.BASE_URL}assessment-forms/${definition.source}`}
          target="_blank" rel="noopener noreferrer">Open original PDF <span className="visually-hidden">(opens in a new tab)</span></a>
      </div>
      {!readOnly && <p className="onboarding-hint">Leave unassessed items blank. The original PDF contains the assessment instructions and reference illustrations.</p>}
      {definition.id === 'hurdle_step' && <p className="onboarding-hint">The hurdle-step pages contain the protocol and reference findings. {!readOnly && 'Tick only findings you observe in this client. '}Printed examples are not saved as results.</p>}
      {errors.save && <FailureFeedback error={errors.save} />}
      {Object.keys(errors).some(key => key !== 'save') && <p className="onboarding-error" role="alert" tabIndex={-1}>{Object.entries(errors).find(([key]) => key !== 'save')?.[1]}</p>}
      {actions}
      {!readOnly && onSaveDraft && <button data-action-size="assessment" type="button" className="secondary-button" disabled={saving || uncertain || saveDisabled} onClick={() => save(false)}>{savingAction === 'draft' ? <BusyLabel>Saving</BusyLabel> : 'Save Draft'}</button>}
      <div className="assessment-metadata" role="group" aria-label="Form details">
        <p className="assessment-answer"><strong>Name</strong><span>{person.name}</span></p>
        <p className="assessment-answer"><strong>Date of birth</strong><span>{person.birthday ? formatDate(person.birthday) : 'Not recorded'}</span></p>
        <p className="assessment-answer"><strong>Assessment date</strong><span>{formatDate(draft.date)}</span></p>
        <p className="assessment-answer"><strong>Assessor</strong><span>{draft.assessor || 'Not available'}</span></p>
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
        className={activePerson === index ? 'active' : ''} onClick={() => { setActivePerson(index); setAnnouncement('') }}>Client {index + 1}</button>)}
    </div>}
    <div className="assessment-grid-heading"><strong>{loading && !person.name ? <LoadingIndicator label="Loading assessment client…" /> : person.name}</strong><span>{loading ? <LoadingIndicator label="Loading filled assessment count…" /> : `${count} of ${ASSESSMENT_FORMS.length} filled`}</span></div>
    <div className="assessment-grid" aria-label={`Assessment forms for ${person.name}`}>
      {ASSESSMENT_FORMS.map(definition => {
        const filled = !loading && records[definition.id]?.status === 'filled'
        const status = filled ? 'Filled' : records[definition.id]?.status === 'draft' ? 'Draft' : records[definition.id]?.status === 'voided' ? 'Voided' : 'Not filled'
        return <button key={definition.id} type="button" className={`assessment-card${filled ? ' is-filled' : ''}`}
          aria-label={`${definition.title} — ${loading ? 'Loading' : status}`} disabled={loading || disabled || (canOpenForm ? !canOpenForm(person, definition, records[definition.id]) : readOnly && !filled && !fillUnfilled)}
          onClick={event => {
            // Touch browsers do not necessarily focus a tapped button. Give the shared modal owner a reliable return target.
            event.currentTarget.focus({ preventScroll: true })
            if (fillUnfilled && !filled) onEditChange?.(true)
            setOpenForm(definition)
          }}>
          <strong>{definition.title}</strong><span className="assessment-card-description">{definition.subtitle}</span>
          <span className="assessment-status">{loading ? <LoadingIndicator label={`Loading ${definition.title} status…`} /> : <><span aria-hidden="true">{filled ? '✓' : '○'}</span>{status}</>}</span>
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
