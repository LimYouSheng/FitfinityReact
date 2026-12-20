import BusyLabel from '../../components/BusyLabel.jsx'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import useReadRetention from '../../hooks/useReadRetention.js'
import { clientReadKey } from '../../services/apiPortalClientReads.js'
import { useEffect, useMemo, useRef, useState } from 'react'
import usePortalActions from '../../hooks/usePortalActions.js'
import ClientAssessments from './ClientAssessments.jsx'
import AssessmentRecordDialog from './AssessmentRecordDialog.jsx'
import AssessmentPdfExchange from './AssessmentPdfExchange.jsx'

export default function ClientAssessmentWorkspace({ client, viewer, services, generation, timeZone, disabled, saveDisabled = false, onEditChange, loading = false }) {
  useReadRetention(loading ? [] : [clientReadKey('assessments', client)])
  const { runAction, reload } = usePortalActions()
  const returnTo = useRef(null)
  const [result, setResult] = useState(null)
  const [attempt, setAttempt] = useState(0)
  const [activePerson, setActivePerson] = useState(0)
  const [checking, setChecking] = useState(false)
  // Coaching-note enrichment must not replace an open assessment or its draft.
  const source = JSON.stringify({ id: client.id, version: client.version, status: client.status, trainerId: client.trainerId,
    people: (client.people ?? []).map(({ id, version, name, birthday }) => ({ id, version, name, birthday })) })
  const reviewedClient = useMemo(() => JSON.parse(source), [source])
  const active = ['active', 'pending'].includes(client.status)
  const editable = active && (viewer.role === 'owner' || viewer.healthFormExchange === true)
  useEffect(() => {
    if (loading) return
    let current = true
    services.readClientAssessments(reviewedClient)
      .then(value => { if (current) setResult({ source, generation, value }) })
      .catch(error => { if (current) setResult({ source, generation, error }) })
    return () => { current = false }
  }, [reviewedClient, source, services, generation, attempt, loading])
  const retry = () => { setResult(null); setAttempt(value => value + 1) }
  const afterSave = formId => {
    returnTo.current = formId
    retry()
    if (client.intakePending || client.requiresIntake || !formId) void reload()
  }
  const retained = !loading ? services.peekRead?.({ key: clientReadKey('assessments', client) }) : null
  const ready = result?.source === source && result.generation === generation ? result : retained ? { source, generation, value: retained.value } : null
  if (!ready || ready.error) return <>{ready?.error && <FailureFeedback error={ready.error} onRecover={retry} reading retained />}<ClientAssessments people={client.people ?? []} activePerson={activePerson} setActivePerson={setActivePerson} loading /></>
  const data = ready.value
  const person = data.people[activePerson] ?? data.people[0]
  const revision = Object.values(person.assessments ?? {}).map(record => record.revisionId).sort()
  const exchangeKey = JSON.stringify([generation, person.id, person.version, data.businessDate, revision, attempt])
  return <>
    {editable && services.exportAssessmentPdfs && <AssessmentPdfExchange
      key={exchangeKey} person={person} autoPrepare={attempt === 0}
      services={services} disabled={disabled || saveDisabled || Boolean(data.pending)} onSaved={afterSave} onEditChange={onEditChange} />}
    {editable && !data.people[activePerson]?.birthday && <p className="onboarding-hint">Add this client’s date of birth in General Information before starting or resuming an assessment.</p>}
    {editable && data.pending && <div><FailureFeedback error="Save not confirmed. Check the original assessment save before making another change." />
      <button data-action-size="assessment" type="button" disabled={checking} onClick={async () => {
        setChecking(true)
        try { await runAction(() => services.clientService.saveAssessment(data.pending), { message: 'Assessment save confirmed.' }); afterSave() }
        catch { /* The action banner preserves the error and the original pending command. */ }
        finally { setChecking(false) }
      }} aria-label={checking ? 'Checking Assessment' : 'Check Previous Assessment Save'} className="secondary-button">{checking ? <BusyLabel>Checking</BusyLabel> : "Check Save"}</button>
    </div>}
    <ClientAssessments returnTo={returnTo} people={data.people} activePerson={activePerson} setActivePerson={setActivePerson}
      disabled={disabled || (editable && Boolean(data.pending))}
      canOpenForm={(person, _definition, record) => Boolean(record) || (editable && Boolean(person.birthday))}
      renderForm={context => <AssessmentRecordDialog {...context} key={[context.person.id, context.definition.id, editable].join("-")}
        businessDate={data.businessDate} viewer={viewer} timeZone={timeZone} services={services} editable={editable} exchange={editable} saveDisabled={disabled || saveDisabled}
        onEditChange={onEditChange} onSaved={() => afterSave(context.definition.id)} onSave={assessment => runAction(
          () => services.clientService.saveAssessment({ id: client.id, assessment }),
          { message: assessment.event === 'draft' ? 'Assessment draft saved.' : 'Assessment saved.' },
        )} />} />
  </>
}
