import AssessmentPdfExchange from './AssessmentPdfExchange.jsx'
import { useEffect, useRef, useState } from 'react'
import { AssessmentDialog } from './ClientAssessments.jsx'

export default function AssessmentRecordDialog({ definition, person, record, businessDate, viewer, timeZone,
  editable, exchange, saveDisabled = false, services, onSave, onClose, onSaved, onEditChange }) {


  const [review] = useState(() => ({ person: structuredClone(person), record: record ? structuredClone(record) : null, businessDate }))
  const [mode, setMode] = useState(record ? 'view' : 'edit')
  const saved = useRef(false)
  const editing = editable && mode === 'edit'
  useEffect(() => {
    onEditChange(editing)
    return () => onEditChange(false)
  }, [editing, onEditChange])
  const close = () => { onClose(); if (saved.current) onSaved() }

  const current = review.record
  const displayPerson = !editing && current ? { ...review.person, name: current.clientName, birthday: current.clientBirthday } : review.person
  const draft = editing ? { ...(current ?? { answers: {}, date: review.businessDate }), assessor: viewer.name } : current
  const save = event => async value => {
    const assessment = { personId: review.person.id, expectedPersonVersion: review.person.version,
      formId: definition.id, formVersion: definition.version, event, record: value,
      ...(event === 'correction' ? { reason: 'Edited and completed from Health & Assessments.' } : {}),
      ...(mode === 'edit' && review.record ? { assessmentId: review.record.assessmentId, expectedVersion: review.record.revision } : {}),
      }
    const result = await onSave(assessment)
    saved.current = true
    return result
  }
  const actions = !editing && current?.status === 'draft' && <div className="inline-actions">
    {editable && review.person.birthday && current.status === 'draft' && <button data-action-size="assessment" type="button" className="primary-button" onClick={() => setMode('edit')}>Resume Draft</button>}
  </div>
  return <AssessmentDialog key={mode} definition={definition} person={displayPerson} record={draft} assessor={viewer.name}
    timeZone={timeZone} saveDisabled={saveDisabled} readOnly={!editing} onSave={save(current?.status === 'filled' ? 'correction' : 'completed')} onEditFilled={!editing && editable && current?.status==='filled' ? ()=>setMode('edit') : undefined} onSaveDraft={editing && current?.status!=='filled' ? save('draft') : undefined}
    fileActions={exchange && services.exportAssessmentPdfs ? locked => <AssessmentPdfExchange
      person={review.person} definition={definition} services={services} disabled={locked} verifying={saveDisabled}
      onSaved={async () => { await onSaved(); onClose() }} /> : undefined} guardUncertain actions={actions} onClose={close} />
}
