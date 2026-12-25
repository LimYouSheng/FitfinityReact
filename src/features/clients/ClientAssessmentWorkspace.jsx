import { assessmentForm } from '../../app/assessmentForms.js'
import BusyLabel from '../../components/BusyLabel.jsx'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import useReadRetention from '../../hooks/useReadRetention.js'
import { clientReadKey } from '../../services/apiPortalClientReads.js'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import usePortalActions from '../../hooks/usePortalActions.js'
import ClientAssessments from './ClientAssessments.jsx'
import AssessmentRecordDialog from './AssessmentRecordDialog.jsx'
import { coverOnly } from '../../app/permissions.js'
import AssessmentPdfExchange from './AssessmentPdfExchange.jsx'

export default function ClientAssessmentWorkspace({ client, activePerson = 0, setActivePerson, viewer, services, generation, timeZone, disabled, saveDisabled = false, onEditChange, loading = false }) {
  useReadRetention(loading ? [] : [clientReadKey('assessments', client)])
  const { runAction, reload } = usePortalActions()
  const returnTo = useRef(null)
  const [result, setResult] = useState(null)
  const latestRead = useRef(null)
  const [refreshing, setRefreshing] = useState(false)
  const [savedRevision, setSavedRevision] = useState(0)
  const [checking, setChecking] = useState(false)
  // Coaching-note enrichment must not replace an open assessment or its draft.
  const source = JSON.stringify({ id: client.id, version: client.version, status: client.status, trainerId: client.trainerId,
    people: (client.people ?? []).map(({ id, version, name, birthday }) => ({ id, version, name, birthday })) })
  const reviewedClient = useMemo(() => JSON.parse(source), [source])
  const active = ['active', 'pending'].includes(client.status)
  const editable = !coverOnly(viewer, client) && active && (viewer.role === 'owner' || viewer.healthFormExchange === true)
  // A successful import stays committed even if reading its updated cards fails.
  // Superseded reads cannot update a different client or release a newer refresh.
  const readForms = useCallback(async (afterWrite = false) => {
    const request = {}
    latestRead.current = request
    if (afterWrite) setRefreshing(true)
    try {
      const value = await services.readClientAssessments(reviewedClient)
      if (request !== latestRead.current) return
      setResult({ source, generation, value })
      if (afterWrite) setSavedRevision(previous => previous + 1)
    } catch (error) {
      if (request === latestRead.current) setResult({ source, generation, error })
    } finally {
      if (request === latestRead.current) setRefreshing(false)
    }
  }, [reviewedClient, source, services, generation])
  useEffect(() => {
    if (!loading) void readForms()
    return () => { latestRead.current = null }
  }, [readForms, loading])
  const retry = () => { setResult(null); void readForms() }
  const afterSave = formId => {
    returnTo.current = formId
    const updated = readForms(true)
    if (client.intakePending || client.requiresIntake || !formId) void reload()
    return updated
  }
  const retained = !loading ? services.peekRead?.({ key: clientReadKey('assessments', client) }) : null
  const ready = !loading && result?.source === source && result.generation === generation ? result : retained ? { value: retained.value } : null
  if (!ready || ready.error) return <>{ready?.error && <FailureFeedback error={ready.error} onRecover={retry} reading retained />}<ClientAssessments people={client.people ?? []} activePerson={activePerson} setActivePerson={setActivePerson} loading /></>
  const data = ready.value
  const person = data.people[activePerson] ?? data.people[0]
  const pending = data.pending?.id === client.id && data.pending.assessment?.personId === person.id ? data.pending : null
  const revision = Object.values(person.assessments ?? {}).map(record => record.revisionId).sort()
  const exchangeKey = JSON.stringify([generation, person.id, person.version, data.businessDate, revision, savedRevision])
  return <>
    {editable && services.exportAssessmentPdfs && <AssessmentPdfExchange
      key={exchangeKey} person={person} autoPrepare={savedRevision === 0}
      services={services} disabled={disabled || refreshing || Boolean(pending)} verifying={saveDisabled} onSaved={afterSave} onEditChange={onEditChange} />}
    {editable && !data.people[activePerson]?.birthday && <p className="onboarding-hint">Add this client’s date of birth in General Information before starting or resuming an assessment.</p>}
    {editable && pending && <div><FailureFeedback error={`Check the unconfirmed ${assessmentForm(pending.assessment.formId).title} save for ${person.name}.`} />
      <button data-action-size="assessment" type="button" disabled={checking || refreshing} onClick={async () => {
        setChecking(true)
        try { await runAction(() => services.clientService.saveAssessment(pending), { message: 'Assessment save confirmed.' }); await afterSave() }
        catch { /* The action banner preserves the error and the original pending command. */ }
        finally { setChecking(false) }
      }} aria-label={checking ? 'Checking Assessment' : 'Check Previous Assessment Save'} className="secondary-button">{checking ? <BusyLabel>Checking</BusyLabel> : "Check Save"}</button>
    </div>}
    <ClientAssessments returnTo={refreshing ? undefined : returnTo} people={data.people} activePerson={activePerson} setActivePerson={setActivePerson}
      disabled={disabled || refreshing || (editable && Boolean(pending))}
      canOpenForm={(person, _definition, record) => Boolean(record) || (editable && Boolean(person.birthday))}
      renderForm={context => <AssessmentRecordDialog {...context} key={[context.person.id, context.definition.id, editable].join("-")}
        businessDate={data.businessDate} viewer={viewer} timeZone={timeZone} services={services} editable={editable} exchange={editable} saveDisabled={disabled || saveDisabled}
        onEditChange={onEditChange} onSaved={() => afterSave(context.definition.id)} onSave={assessment => runAction(
          () => services.clientService.saveAssessment({ id: client.id, assessment }),
          { message: assessment.event === 'draft' ? 'Assessment draft saved.' : 'Assessment saved.' },
        )} />} />
  </>
}
