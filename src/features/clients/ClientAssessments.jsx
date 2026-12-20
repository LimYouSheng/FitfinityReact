import StatusBadge from '../../components/StatusBadge.jsx'
import ControlIcon from '../../components/ControlIcon.jsx'
import BusyLabel from '../../components/BusyLabel.jsx'
import LoadingIndicator from "../../components/LoadingIndicator.jsx"
import FailureFeedback from '../../components/FailureFeedback.jsx'
import { memo, useCallback, useRef, useState } from 'react'
import ConfirmDialog from '../../components/ConfirmDialog.jsx'
import { useActionConfirmation } from '../../components/ActionConfirmationProvider.jsx'
import { businessClock } from '../../app/clock.js'
import SelectField from '../../components/SelectField.jsx'
import { formatDate } from '../../utils/date.js'
import paperLayouts from '../../app/assessmentPaperLayouts.json'
import useSwipeBack from '../../hooks/useSwipeBack.js'
import { ASSESSMENT_FORMS, assessmentErrors, assessmentFields, saveAssessment } from '../../app/assessmentForms.js'

const HEADER_FIELDS = { $name: { label: 'Client name' }, $birthday: { label: 'Date of birth' }, $date: { label: 'Assessment date' } }
const FORM_FIELDS = Object.fromEntries(ASSESSMENT_FORMS.map(form => {
  const placements = paperLayouts[form.id].flatMap(page => page.fields)
  const fields = assessmentFields(form).filter(field => placements.some(p => p.id === field.id))
  return [form.id, Object.fromEntries(fields.map(field => [field.id, field]))]
}))

// The page artwork uses the PDF's exact geometry. Controls occupy its original answer spaces.
const PaperField = memo(function PaperField({ placement, page, field, value, onChange, readOnly, error }) {
  const [x, y, width, height] = placement.rect
  const style = { left: `${x / page.width * 100}%`, top: `${y / page.height * 100}%`,
    width: `${width / page.width * 100}%`, height: `${height / page.height * 100}%` }
  const label = placement.kind === 'check' && field.type !== 'checkbox' ? `${field.label} — ${placement.value}` : field.label
  const props = { 'aria-label': label, 'aria-invalid': error ? 'true' : undefined, title: error || label }
  let control
  if (HEADER_FIELDS[placement.id]) {
    // The printed baselines use 79.6% of the field height on each original worksheet.
    control = <svg {...props} role="img" aria-label={label + (value ? ` ${value}` : '')} viewBox={`0 0 ${width} ${height}`} width="100%" height="100%" style={{display:'block'}}>
      <text x="1.5" y={height * .796} fill="currentColor" fontSize={height * .75} fontFamily="Arial,sans-serif">{value}</text>
    </svg>
  } else if (placement.kind === 'check') {
    control = readOnly ? <span {...props} role="checkbox" aria-readonly="true" aria-checked={value === placement.value}>{value === placement.value ? '✓' : ''}</span>
      : <input {...props} autoComplete="off" type="checkbox" checked={value === placement.value}
        onChange={event => onChange(field.id, event.target.checked ? placement.value : '')} />
  } else if (readOnly) control = <span {...props} tabIndex={value !== undefined && value !== '' ? 0 : undefined}>{value ?? ''}</span>
  else {
    const input = { ...props, value: value ?? '', onChange: event => onChange(field.id, event.target.value) }
    control = field.type === 'textarea' || ['area', 'cell'].includes(placement.kind) ? <textarea autoComplete="off" {...input} />
        : <input autoComplete="off" {...input} type={field.type === 'number' ? 'number' : 'text'} min={field.min} max={field.max}
          step={field.type === 'number' ? 'any' : undefined} />
  }
  return <div className={`assessment-paper-field is-${placement.kind}${HEADER_FIELDS[placement.id] ? ' is-metadata' : ''}`} style={style}>{control}</div>
})

function AssessmentPaper({ definition, person, draft, errors, onChange, readOnly, failedPages, setFailedPages }) {
  const [pageRevisions, setPageRevisions] = useState({})
  const fields = FORM_FIELDS[definition.id]
  const pages = paperLayouts[definition.id]
  const headerValues = { $name: person.name, $birthday: person.birthday && formatDate(person.birthday), $date: formatDate(draft.date) }
  // Earlier versions accepted options such as Unknown without a printed box.
  const retained = Object.values(fields).filter(field => field.type === 'select' && draft.answers[field.id] &&
    !pages.some(page => page.fields.some(p => p.id === field.id && p.value === draft.answers[field.id])))
  return <div className="assessment-paper-pages">
    {retained.map(field => <label key={field.id} className="onboarding-field">{field.label}
      <SelectField disabled={readOnly} value={draft.answers[field.id]} onChange={event => onChange(field.id, event.target.value)}>
        <option value="">Not recorded</option>{field.options.map(option => <option key={option}>{option}</option>)}
      </SelectField>
    </label>)}
    {pages.map((page, index) => <section key={page.asset} aria-label={`${definition.paperTitle} — page ${index + 1}`}>
      <p className="assessment-page-number"><span>Page {index + 1} of {pages.length}</span><span>Swipe across ↔</span></p>
      {failedPages.includes(index) && <div role="alert">Page {index + 1} could not load. <button type="button" className="secondary-button"
        onClick={() => setPageRevisions(current => ({ ...current, [index]: (current[index] ?? 0) + 1 }))}>Retry</button></div>}
      <div className="assessment-paper-scroll" hidden={failedPages.includes(index)} data-no-swipe role="region" aria-label={`Paper page ${index + 1}`} tabIndex={0}>
        <div className="assessment-paper-page" style={{ aspectRatio: `${page.width} / ${page.height}` }}>
          <img key={pageRevisions[index] ?? 0} className="assessment-paper-art" src={`${import.meta.env.BASE_URL}assessment-forms/pages/${page.asset}${pageRevisions[index] ? `?retry=${pageRevisions[index]}` : ''}`} alt=""
            width={page.width} height={page.height} decoding="async" onLoad={() => setFailedPages(current => current.includes(index) ? current.filter(i => i !== index) : current)}
            onError={() => setFailedPages(current => current.includes(index) ? current : [...current, index])} />
          <p className="visually-hidden">{page.text}</p>
          {page.fields.map(placement => {
            const metadata = HEADER_FIELDS[placement.id]
            const field = metadata ?? fields[placement.id]
            return <PaperField key={`${placement.id}-${placement.value ?? ''}`} placement={placement} page={page} field={field}
              value={metadata ? headerValues[placement.id] : draft.answers[field.id]} error={errors[placement.id === '$date' ? 'date' : field.id]}
              readOnly={readOnly || Boolean(metadata)}
              onChange={onChange} />
          })}
        </div>
      </div>
    </section>)}
  </div>
}

export function AssessmentDialog({ definition, person, record, onSave, onSaveDraft, onClose, readOnly, assessor, timeZone,
  fileActions, onEditFilled, actions, guardUncertain = false, saveDisabled = false }) {
  const confirmAction = useActionConfirmation()
  const [initial] = useState(() => record ?? { date: businessClock(new Date(), timeZone).date, assessor: assessor ?? '', answers: {} })
  const [draft, setDraft] = useState(initial)
  const [failedPages, setFailedPages] = useState([])
  const blocked = saveDisabled || failedPages.length > 0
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
  useSwipeBack({ enabled: Boolean(readOnly), onBack: close, surface: '.assessment-dialog', routeKey: definition.id })
  const save = (completed = true) => {
    if (pendingSave.current || blocked) return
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
  const fields = Object.values(FORM_FIELDS[definition.id])
  const filled=fields.filter(field=>{
    const v=draft.answers[field.id]
    if(field.type==='checkbox') return v === 'Yes'
    return v!=null && String(v).trim()!==''
  }).length
  const progress=fields.length ? filled*100/fields.length : 0
  return <ConfirmDialog explicitClose={!readOnly} open title={definition.title} className="assessment-dialog" cancelDisabled={saving} busyLabel={savingAction === 'complete' && 'Saving'} confirmLabel={onEditFilled ? 'Edit' : uncertain ? 'Check Assessment Save' : 'Complete'} confirmDisabled={saving || blocked}
    progress={<div className="form-progress" role="progressbar" aria-label="Form progress" aria-valuenow={Math.round(progress)}>
      <div style={{width:progress+'%'}} />
    </div>}
    formStatus={readOnly && record?.status==='filled' && <StatusBadge tone="green">Completed</StatusBadge>}
    headerActions={fileActions?.(saving || uncertain)}
    draftAction={!readOnly && onSaveDraft && <button data-action-size="assessment" type="button" className="secondary-button save-partial" disabled={saving || uncertain || blocked} onClick={() => save(false)}>{savingAction === 'draft' ? <BusyLabel>Saving</BusyLabel> : 'Save as Draft'}</button>}
    cancelLabel={readOnly ? (onEditFilled ? null : 'Close') : 'Cancel'} hideConfirm={readOnly && !onEditFilled} onConfirm={onEditFilled ?? (() => save())} onCancel={close}
    onKeyDown={event => { if (readOnly && event.key === 'Escape' && !event.defaultPrevented) { event.preventDefault(); event.stopPropagation(); void close() } }}>
    <div ref={body} className="assessment-form">
      {errors.save && <FailureFeedback error={errors.save} />}
      {Object.keys(errors).some(key => key !== 'save') && <p className="onboarding-error" role="alert" tabIndex={-1}>{Object.entries(errors).find(([key]) => key !== 'save')?.[1]}</p>}
      {actions}

      <div tabIndex={-1} data-modal-initial-focus className="assessment-metadata" role="group" aria-label="Form details">
        <p className="assessment-answer"><strong>Name</strong><span>{person.name}</span></p>
        <p className="assessment-answer"><strong>Assessment date</strong><span>{formatDate(draft.date)}</span></p>
      </div>
      <AssessmentPaper failedPages={failedPages} setFailedPages={setFailedPages} person={person} definition={definition} draft={draft} errors={errors} onChange={changeAnswer} readOnly={readOnly || saving || uncertain} />
    </div>
  </ConfirmDialog>
}

export default function ClientAssessments({ people, activePerson, setActivePerson, returnTo,
  disabled = false, renderForm, canOpenForm, loading = false }) {
  const [openForm, setOpenForm] = useState(null)
  const person = people[activePerson] ?? people[0] ?? {}
  const records = person.assessments ?? {}
  const count = ASSESSMENT_FORMS.filter(form => records[form.id]?.status === 'filled').length
  return <div className="client-assessments">
    {people.length > 1 && <div className="onboarding-person-tabs" role="group" aria-label="Assessment client tabs">
      {people.map((item, index) => <button key={index} type="button" aria-pressed={activePerson === index}
        className={activePerson === index ? 'active' : ''} onClick={() => setActivePerson(index)}>{item.name?.trim() || `Client ${index + 1}`}</button>)}
    </div>}
    <div className="assessment-grid-heading"><span>{loading ? <LoadingIndicator label="Loading filled assessment count…" /> : `${count} of ${ASSESSMENT_FORMS.length} filled`}</span></div>
    <div className="assessment-grid" aria-label={`Assessment forms for ${person.name}`}>
      {ASSESSMENT_FORMS.map(definition => {
        const filled = !loading && records[definition.id]?.status === 'filled'
        const status = filled ? 'Filled' : records[definition.id]?.status === 'draft' ? 'Draft' : records[definition.id]?.status === 'voided' ? 'Voided' : 'Not filled'
        return <button key={definition.id} type="button" ref={element => {
          if (element && returnTo?.current === definition.id) {
            returnTo.current = null
            element.focus({ preventScroll: true })
          }
        }} className={`assessment-card${filled ? ' is-filled' : status==='Draft' ? ' is-draft' : ''}`}
          aria-label={`${definition.title} — ${loading ? 'Loading' : status}`} disabled={loading || disabled || !canOpenForm?.(person, definition, records[definition.id])}
          onClick={event => {
            // Touch browsers do not necessarily focus a tapped button. Give the shared modal owner a reliable return target.
            event.currentTarget.focus({ preventScroll: true })
            setOpenForm(definition)
          }}>
          <strong>{definition.title}</strong>
          <span className="assessment-status">{loading ? <LoadingIndicator label={`Loading ${definition.title} status…`} /> : <>{status}</>}</span><ControlIcon name="next"/>
        </button>
      })}
    </div>
    {!loading && openForm && renderForm({ definition: openForm, person, record: records[openForm.id], onClose: () => setOpenForm(null) })}
  </div>
}
