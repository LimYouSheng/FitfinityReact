import FailureFeedback from '../../components/FailureFeedback.jsx'
import useReadRetention from '../../hooks/useReadRetention.js'
import { assessmentHistoryKey } from '../../services/apiPortalClientReads.js'
import RecordRow from '../../components/RecordRow.jsx'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import { useEffect, useState } from 'react'
import ConfirmDialog from '../../components/ConfirmDialog.jsx'
import { formatDate, formatTimestamp } from '../../utils/date.js'
import { AssessmentDialog } from '../../features/clients/ClientAssessments.jsx'

export default function AssessmentHistoryDialog({ definition, person, services, onClose, timeZone }) {
  const [assessmentId, setAssessmentId] = useState(null)
  const [offset, setOffset] = useState(0)
  const historyKey = assessmentHistoryKey({ personId: person.id, formId: definition.id, assessmentId, offset })
  useReadRetention([historyKey])
  const [attempt, setAttempt] = useState(0)
  const [selected, setSelected] = useState(null)
  const key = JSON.stringify([person.id, definition.id, assessmentId, offset, attempt])
  const retained = services.peekRead?.({ key: historyKey })
  const [result, setResult] = useState(() => retained ? { key, value: retained.value } : null)
  useEffect(() => {
    let current = true
    services.readAssessmentHistory({ personId: person.id, formId: definition.id, assessmentId, offset })
      .then(value => { if (current) setResult({ key, value }) })
      .catch(error => { if (current) setResult({ key, error, value: services.peekRead?.({ key: historyKey })?.value }) })
    return () => { current = false }
  }, [services, person.id, definition.id, assessmentId, offset, key, historyKey])
  const ready = result?.key === key ? result : retained ? { key, value: retained.value } : null
  if (selected) return <AssessmentDialog definition={definition} person={{ ...person, name: selected.clientName, birthday: selected.clientBirthday }}
    record={selected} readOnly timeZone={timeZone} onClose={() => setSelected(null)} />
  return <ConfirmDialog open title={`${definition.title} history`} hideConfirm cancelLabel="Back to Form" onCancel={onClose}>
    <p>{person.name} — {assessmentId ? 'Saved revisions of this occasion' : 'Assessment occasions'}</p>
    {assessmentId && <button data-action-size="assessment" type="button" className="secondary-button" onClick={() => { setAssessmentId(null); setOffset(0) }}>Back to Occasions</button>}
    {!ready?.value && <><ul className="stack-gap"><li className="record-row"><p><LoadingIndicator label="Loading assessment date, status and revision…" /></p><p><LoadingIndicator label="Loading author and saved time…" /></p><button data-action-size="assessment" className="secondary-button" disabled>View Saved Form</button>{!assessmentId && <button data-action-size="assessment" className="text-action" disabled>View Revisions</button>}</li></ul><div className="inline-actions"><button data-action-size="assessment" className="secondary-button" disabled>Previous Page</button><button data-action-size="assessment" className="secondary-button" disabled>Next History Page</button></div></>}
    {ready?.error && <FailureFeedback error={ready.error} onRecover={() => setAttempt(value => value + 1)} reading retained />}
    {ready?.value && <>
      {!ready.value.items.length && <p>No saved records on this page.</p>}
      <ul className="stack-gap">{ready.value.items.map(record => <RecordRow as="li" key={record.revisionId} onOpen={() => setSelected(record)}>
        <p><strong>{formatDate(record.date)}</strong> — {record.status === 'filled' ? 'Filled' : record.status === 'draft' ? 'Draft' : 'Voided'} — Revision {record.revision}</p>
        <p>{record.actorName} · {formatTimestamp(record.savedAt, timeZone)}</p>
        {record.reason && <p>Reason: {record.reason}</p>}
        <button data-action-size="assessment" type="button" className="secondary-button" onClick={() => setSelected(record)}>View Saved Form</button>
        {!assessmentId && <button data-action-size="assessment" type="button" className="text-action" onClick={() => { setAssessmentId(record.assessmentId); setOffset(0) }}>View Revisions</button>}
      </RecordRow>)}</ul>
      <div className="inline-actions">
        <button data-action-size="assessment" type="button" disabled={offset === 0} onClick={() => setOffset(value => value - 25)} aria-label="Previous History Page" className="secondary-button">Previous Page</button>
        <button data-action-size="assessment" type="button" disabled={!ready.value.hasMore || offset >= 10000} onClick={() => setOffset(value => value + 25)} className="secondary-button">Next History Page</button>
      </div>
    </>}
  </ConfirmDialog>
}
