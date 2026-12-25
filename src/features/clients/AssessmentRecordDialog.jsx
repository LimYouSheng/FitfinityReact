import AssessmentPdfExchange from './AssessmentPdfExchange.jsx'
import { useEffect, useRef, useState } from 'react'
import { AssessmentDialog } from './ClientAssessments.jsx'

export default function AssessmentRecordDialog({ definition, person, record, businessDate, viewer, timeZone,
  editable, exchange, pending, saveDisabled = false, services, onSave, onClose, onSaved, onRecovered, onEditChange, onUnconfirmedClose }) {


  const [review] = useState(() => ({ pending, person: structuredClone(person), record: record ? structuredClone(record) : null, businessDate }))
  const [mode, setMode] = useState(record && !pending ? 'view' : 'edit')
  const saved = useRef(false)
  const editing = editable && mode === 'edit'
  useEffect(() => {
    onEditChange(editing)
    return () => onEditChange(false)
  }, [editing, onEditChange])
  const close = unconfirmed => { onClose(); if (saved.current) onSaved(); else if (unconfirmed) onUnconfirmedClose?.() }

  const current = review.record
  const displayPerson = !editing && current ? { ...review.person, name: current.clientName, birthday: current.clientBirthday } : review.person
  const draft = editing ? { ...(current ?? { answers: {}, date: review.businessDate }), ...review.pending?.record, assessor: viewer.name } : current
  const save = event => async (value, retryOnly) => {
    const assessment = { personId: review.person.id, expectedPersonVersion: review.person.version,
      formId: definition.id, formVersion: definition.version, event, record: value,
      ...(event === 'correction' ? { reason: 'Edited and completed from Health & Assessments.' } : {}),
      ...(mode === 'edit' && review.record ? { assessmentId: review.record.assessmentId, expectedVersion: review.record.revision } : {}),
      }
    const result = retryOnly ? await onSave(review.pending ?? assessment, true) : await onSave(assessment)
    saved.current = true
    return result
  }
  const actions = !editing && current?.status === 'draft' && <div className="inline-actions">
    {editable && review.person.birthday && current.status === 'draft' && <button data-action-size="assessment" type="button" className="primary-button" onClick={() => setMode('edit')}>Resume Draft</button>}
  </div>
  return <AssessmentDialog key={mode} definition={definition} person={displayPerson} record={draft} assessor={viewer.name}
    timeZone={timeZone} saveDisabled={saveDisabled} readOnly={!editing} onSave={save(current?.status === 'filled' ? 'correction' : 'completed')} onEditFilled={!editing && editable && current?.status==='filled' ? ()=>setMode('edit') : undefined} onSaveDraft={editing && (review.pending?.event === 'draft' || current?.status!=='filled') ? save('draft') : undefined}
    fileActions={exchange && services.exportAssessmentPdfs ? locked => <AssessmentPdfExchange
      person={review.person} definition={definition} services={services} disabled={locked} verifying={saveDisabled}
      onRecovered={onRecovered} onSaved={async () => { await onSaved(); onClose() }} /> : undefined} guardUncertain pendingEvent={review.pending?.event} actions={actions} onClose={close} />
}
