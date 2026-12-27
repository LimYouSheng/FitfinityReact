import { useChangedPerson, useObsoleteDecision } from './useClientDecision.js'
import { refusedEdit, rejectedReview } from '../../app/rejectedReview.js'
import ClientPersonSelect from './ClientPersonSelect.jsx'
import StatusBadge from '../../components/StatusBadge.jsx'
import ControlIcon from '../../components/ControlIcon.jsx'
import BusyLabel from '../../components/BusyLabel.jsx'
import LoadingIndicator from "../../components/LoadingIndicator.jsx"
import FailureFeedback from '../../components/FailureFeedback.jsx'
import { memo, useCallback, useEffect, useRef, useState } from 'react'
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

// Grow each real checkbox over its printed answer, stopping before the next
// control. The paper coordinates also determine the midpoint between rows.
function checkboxTarget(page, placement) {
  const [x, y, w, h] = placement.rect
  const center = y + h / 2
  const caption = placement.id.startsWith('family_') ? 85 : Math.min(76, placement.value.length * 5.4 + 4)
  let right = Math.min(x + w + caption, page.width)
  let top = center - 9, bottom = center + 9
  for (const other of page.fields) {
    if (other === placement) continue
    const [left, start, width, height] = other.rect
    if (left > x && start < y + h && start + height > y) right = Math.min(right, left - 1)
    if (left + width <= x || left >= right) continue
    if (start >= y + h) bottom = Math.min(bottom, (y + h + start) / 2)
    if (start + height <= y) top = Math.max(top, (start + height + y) / 2)
  }
  return { inset: `${(top - y) / h * 100}% ${Math.min(0, (x + w - right) / w * 100)}% ${(y + h - bottom) / h * 100}% 0` }
}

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
  if (!readOnly && placement.kind === 'check') return <label className="assessment-paper-field is-check" style={style}>
    {control}<i aria-hidden="true" style={checkboxTarget(page, placement)} />
  </label>
  return <div className={`assessment-paper-field is-${placement.kind}${HEADER_FIELDS[placement.id] ? ' is-metadata' : ''}`} style={style}>{control}</div>
})

// A failed paper download may be retried, never the answers or the save.
function PaperArtwork({ page, index, setFailedPages }) {
  const [attempt, setAttempt] = useState(0)
  const [failed, setFailed] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [expired, setExpired] = useState(false)
  const checking = failed || attempt > 0
  useEffect(() => {
    if (loaded || !checking) return
    const timeout = setTimeout(() => setExpired(true), 10000)
    return () => clearTimeout(timeout)
  }, [checking, loaded])
  useEffect(() => {
    if (!failed || expired || attempt >= 3) return
    const retry = () => { setFailed(false); setAttempt(value => value + 1) }
    const timer = setTimeout(retry, [0, 500, 1500][attempt])
    return () => clearTimeout(timer)
  }, [attempt, failed, expired])
  const exhausted = !loaded && (expired || (failed && attempt >= 3))
  return <>
    {exhausted && <FailureFeedback error={`Page ${index + 1} couldn’t load, so this form can’t be saved yet.`} />}
    <img key={attempt} className="assessment-paper-art" src={`${import.meta.env.BASE_URL}assessment-forms/pages/${page.asset}${attempt ? `?retry=${attempt}` : ''}`} alt=""
      width={page.width} height={page.height} decoding="async"
      onLoad={() => {
        setLoaded(true)
        setFailedPages(current => current.includes(index) ? current.filter(i => i !== index) : current)
      }}
      onError={() => {
        setFailed(true)
        setFailedPages(current => current.includes(index) ? current : [...current, index])
      }} />
  </>
}

function AssessmentPaper({ definition, person, draft, errors, onChange, readOnly, failedPages, setFailedPages }) {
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
      <div className="assessment-paper-scroll" hidden={failedPages.includes(index)} data-no-swipe role="region" aria-label={`Paper page ${index + 1}`} tabIndex={0}>
        <div className="assessment-paper-page" style={{ aspectRatio: `${page.width} / ${page.height}` }}>
          <PaperArtwork page={page} index={index} setFailedPages={setFailedPages} />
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
  onDirtyChange, writable = true, fileActions, onEditFilled, actions, guardUncertain = false, pendingEvent, saveDisabled = false, verifying = false }) {
  const [initial] = useState(() => record ?? { date: businessClock(new Date(), timeZone).date, assessor: assessor ?? '', answers: {} })
  const [answers, setAnswers] = useState(initial.answers)
  const [failedPages, setFailedPages] = useState([])
  const blocked = verifying || saveDisabled || failedPages.length > 0
  const [errors, setErrors] = useState({})
  const [savingAction, setSavingAction] = useState(null)
  const saving = savingAction !== null
  const [pendingDraft, setPendingDraft] = useState(pendingEvent ? initial : null)
  const uncertain = Boolean(pendingDraft)
  const draft = pendingDraft ?? { ...initial, date: record?.date ?? initial.date, answers }
  const submitted = useRef(pendingEvent ? { completed: pendingEvent !== 'draft', handler: pendingEvent === 'draft' ? onSaveDraft : onSave, record: initial } : null)
  const pendingSave = useRef(false)
  const changed = useChangedPerson(person)
  const [confirming, setConfirming] = useState(false)
  useObsoleteDecision(confirming && changed, onClose)
  const confirmAction = useActionConfirmation(JSON.stringify([person.id, person.version, definition.id, readOnly]), verifying)
  const confirmCompletion = useActionConfirmation(JSON.stringify([person.id, person.version, definition.id, failedPages.length, readOnly, saveDisabled, changed]), verifying)
  const body = useRef(null)
  const closing = useRef(false)
  const dirty = Object.keys({ ...initial.answers, ...answers }).some(id =>
    String(initial.answers[id] ?? '') !== String(answers[id] ?? ''))
  const protect = !readOnly && (dirty || uncertain || saving || confirming)
  useEffect(() => {
    onDirtyChange?.(protect)
    return () => onDirtyChange?.(false)
  }, [protect, onDirtyChange])
  const close = async () => {
    if (closing.current || pendingSave.current) return
    closing.current = true
    try {
      if (uncertain) {
        if (await confirmAction({ title: 'Leave this form?', message: 'Your answers will stay here while the save is unconfirmed.', confirmLabel: 'Leave Form' })) onClose(true)
        return
      }
      if (!readOnly && dirty && !await confirmAction({ title: 'Discard form changes?',
        message: 'The changes in this popup have not been saved. Your other forms will stay as they are.', confirmLabel: 'Discard Changes', danger: true })) return
      onClose()
    } finally { closing.current = false }
  }
  useSwipeBack({ enabled: Boolean(readOnly), onBack: close, surface: '.assessment-dialog', routeKey: definition.id })
  const save = async (completed = true) => {
    if (!writable || pendingSave.current || closing.current || blocked || readOnly || (uncertain && submitted.current.completed !== completed)) return
    const validation = uncertain ? {} : assessmentErrors(definition.id, draft, { completed })
    // A partial number can appear empty to JavaScript while the browser still displays it.
    const invalidNumber = body.current?.querySelector('input[type="number"]:invalid')
    if (invalidNumber?.validity.badInput) {
      setErrors({ answers: 'Enter a valid number or clear the unfinished answer.' })
      invalidNumber.focus()
      return
    }
    setErrors(validation)
    if (Object.keys(validation).length) {
      // The alert remains visible even when the missing answer has no input.
      queueMicrotask(() => body.current?.querySelector('[aria-invalid="true"], [role="alert"]')?.focus())
      return
    }
    // Keep the worksheet while editing. Only an attempted save or an open
    // completion can become obsolete, never an original receipt check.
    if (changed && !uncertain) return setConfirming(true)
    pendingSave.current = true
    const commit = async () => {
      setConfirming(false)
      if (!uncertain) submitted.current = { completed, handler: completed ? onSave : onSaveDraft, record: saveAssessment(definition.id, draft, new Date().toISOString(), { completed }) }
      const { handler, record } = submitted.current
      // The confirmation owns busy feedback. Leave the worksheet and its
      // controls mounted and unchanged behind that modal until it closes.
      if (!completed || uncertain) setSavingAction(completed ? 'complete' : 'draft')
      if (uncertain) await handler(record, true)
      else await handler(record)
      onClose()
    }
    try {
      if (completed && !uncertain) {
        setConfirming(true)
        await confirmCompletion({
          title: 'Complete form?', message: `Mark ${definition.title} as complete for ${person.name}?`,
          confirmLabel: 'Complete',
        }, commit)
      } else await commit()
    } catch (error) {
      setSavingAction(null)
      if (refusedEdit(error) || rejectedReview(error)) return onClose()
      if (guardUncertain) {
        const unresolved = (error.commandPending ?? !(error.status >= 400 && error.status < 500)) && !['SESSION_CHANGED', 'SESSION_EXPIRED', 'forbidden'].includes(error.code)
        setPendingDraft(unresolved ? draft : null)
      }
      setErrors({ save: error.message || 'We couldn’t save your answers.' })
    } finally {
      setConfirming(false)
      pendingSave.current = false
    }
  }
  const changeAnswer = useCallback((id, value) => {
    setAnswers(current => ({ ...current, [id]: value }))
    setErrors(current => Object.keys(current).length ? {} : current)
  }, [])
  const fields = Object.values(FORM_FIELDS[definition.id])
  const filled=fields.filter(field=>{
    const v=draft.answers[field.id]
    if(field.type==='checkbox') return v === 'Yes'
    return v!=null && String(v).trim()!==''
  }).length
  const progress=fields.length ? filled*100/fields.length : 0
  return <ConfirmDialog explicitClose={!readOnly} open title={definition.title} className="assessment-dialog" cancelDisabled={saving} busyLabel={savingAction === 'complete' && 'Saving'} confirmLabel={onEditFilled ? 'Edit' : 'Complete'} confirmDisabled={saving || blocked || (uncertain && !submitted.current.completed)}
    progress={<div className="form-progress" role="progressbar" aria-label="Form progress" aria-valuenow={Math.round(progress)}>
      <div style={{width:progress+'%'}} />
    </div>}
    formStatus={readOnly && record?.status==='filled' && <StatusBadge tone="green">Completed</StatusBadge>}
    headerActions={fileActions?.(saving || uncertain)}
    draftAction={writable && !readOnly && onSaveDraft && <button data-action-size="assessment" type="button" className="secondary-button save-partial" disabled={saving || blocked || (uncertain && submitted.current.completed)} aria-busy={savingAction === 'draft'} onClick={() => save(false)}>{savingAction === 'draft' ? <BusyLabel>Saving</BusyLabel> : 'Save as Draft'}</button>}
    cancelLabel={readOnly ? (onEditFilled ? null : 'Close') : 'Cancel'} hideConfirm={!writable || (readOnly && !onEditFilled)} onConfirm={onEditFilled ?? (() => save())} onCancel={close}
    onKeyDown={event => { if (readOnly && event.key === 'Escape' && !event.defaultPrevented) { event.preventDefault(); event.stopPropagation(); void close() } }}>
    <div ref={body} className="assessment-form">
      {errors.save && <FailureFeedback error={errors.save} />}
      {Object.keys(errors).some(key => key !== 'save') && <p className="onboarding-error" role="alert" tabIndex={-1}>{Object.entries(errors).find(([key]) => key !== 'save')?.[1]}</p>}
      {actions}

      <div tabIndex={-1} data-modal-initial-focus className="assessment-metadata" role="group" aria-label="Form details">
        <p className="assessment-answer"><strong>Name</strong><span>{person.name}</span></p>
        <p className="assessment-answer"><strong>Assessment date</strong><span>{formatDate(draft.date)}</span></p>
      </div>
      <AssessmentPaper failedPages={failedPages} setFailedPages={setFailedPages} person={person} definition={definition} draft={draft} errors={errors} onChange={changeAnswer} readOnly={readOnly || !writable || saving || uncertain} />
    </div>
  </ConfirmDialog>
}

export default function ClientAssessments({ people, activePerson, setActivePerson, returnTo,
  disabled = false, renderForm, canOpenForm, loading = false }) {
  const [openForm, setOpenForm] = useState(null)
  const person = people[activePerson] ?? people[0] ?? {}
  const records = person.assessments ?? {}
  // Management controls govern opening a new worksheet. A currently readable
  // worksheet keeps its entered answers until the user leaves or access ends.
  const count = ASSESSMENT_FORMS.filter(form => records[form.id]?.status === 'filled').length
  return <div className="client-assessments">
    <ClientPersonSelect people={people} activePerson={activePerson} setActivePerson={setActivePerson} disabled={loading} />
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
