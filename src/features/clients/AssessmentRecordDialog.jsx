import { submitReviewed } from '../../app/rejectedReview.js'
import AssessmentPdfExchange from './AssessmentPdfExchange.jsx'
import { useNotifications } from '../../components/NotificationProvider.jsx'
import { useState } from 'react'
import { useSectionIsolation } from '../../components/EditGuardProvider.jsx'
import { AssessmentDialog } from './ClientAssessments.jsx'

export default function AssessmentRecordDialog({ definition, person, record, businessDate, viewer, timeZone,
  editable, exchange, archive, onSubmitting, pending, saveDisabled = false, verifying = false, services, onSave, onClose, onSaved, onRejected, onRecovered, onEditChange, onUnconfirmedClose }) {
  const [review] = useState(() => ({ pending, person: structuredClone(person), record: record ? structuredClone(record) : null, businessDate }))
  const [mode, setMode] = useState(record && !pending ? 'view' : 'edit')
  const { runAction } = useNotifications()
  const editing = mode === 'edit'
  useSectionIsolation(editing)
  const close = unconfirmed => { onClose(); if (unconfirmed) onUnconfirmedClose?.() }

  const current = review.record
  const correction = current?.status === 'filled'
  const displayPerson = current && (!editing || correction) ? { ...review.person, name: current.clientName, birthday: current.clientBirthday } : review.person
  // A new occasion or correction follows the server clock. A resumed draft
  // keeps its recorded date, and a pending command keeps its original review.
  const date = review.pending ? review.businessDate : businessDate
  const draft = editing ? { ...(current ?? { answers: {}, date }), ...review.pending?.record, ...(correction && { date }), assessor: viewer.name } : current
  const save = event => async (value, retryOnly) => {
    const assessment = { personId: review.person.id, expectedPersonVersion: review.person.version,
      formId: definition.id, formVersion: definition.version, event, record: value,
      ...(event === 'correction' ? { reason: 'Edited and completed from Health & Assessments.' } : {}),
      ...(mode === 'edit' && review.record ? { assessmentId: review.record.assessmentId, expectedVersion: review.record.revision } : {}),
      }
    onSubmitting?.(true)
    return runAction(async () => {
      const result = await submitReviewed(
        () => retryOnly ? onSave(review.pending ?? assessment, true) : onSave(assessment),
        onRejected, 'health form',
      )
      await onSaved()
      return result
    }, { message: event === 'draft' ? 'Assessment draft saved.' : 'Assessment saved.' }).finally(() => onSubmitting?.(false))
  }
  const actions = !editing && current?.status === 'draft' && <div className="inline-actions">
    {editable && review.person.birthday && current.status === 'draft' && <button data-action-size="assessment" type="button" className="primary-button" onClick={() => setMode('edit')}>Resume Draft</button>}
  </div>
  return <AssessmentDialog key={mode} writable={editable} onDirtyChange={onEditChange} definition={definition} person={displayPerson} record={draft} assessor={viewer.name}
    timeZone={timeZone} saveDisabled={saveDisabled} verifying={verifying} readOnly={!editing} onSave={save(correction ? 'correction' : 'completed')} onEditFilled={!editing && editable && current?.status==='filled' ? ()=>setMode('edit') : undefined} onSaveDraft={editing && (review.pending?.event === 'draft' || current?.status!=='filled') ? save('draft') : undefined}
    fileActions={exchange && services.exportAssessmentPdfs ? locked => <AssessmentPdfExchange
      archive={archive} person={review.person} onSubmitting={onSubmitting} definition={definition} services={services} disabled={locked} verifying={verifying || saveDisabled}
      onRecovered={onRecovered} onRejected={async () => { const latest = await onRejected?.(); onClose(); return latest }} onSaved={async () => { await onSaved(); onClose() }} /> : undefined} guardUncertain pendingEvent={review.pending?.event} actions={actions} onClose={close} />
}
