import { assessmentForm } from '../../app/assessmentForms.js'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import useReadRetention from '../../hooks/useReadRetention.js'
import { clientReadKey } from '../../services/apiPortalClientReads.js'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import usePortalActions from '../../hooks/usePortalActions.js'
import ClientAssessments from './ClientAssessments.jsx'
import AssessmentRecordDialog from './AssessmentRecordDialog.jsx'
import { coverOnly } from '../../app/permissions.js'
import AssessmentPdfExchange from './AssessmentPdfExchange.jsx'

export default function ClientAssessmentWorkspace({ client, activePerson = 0, setActivePerson, viewer, services, generation, revalidate, timeZone, disabled, saveDisabled = false, onEditChange, loading = false }) {
  useReadRetention(loading ? [] : [clientReadKey('assessments', client)])
  const { reload } = usePortalActions()
  const returnTo = useRef(null)
  const [result, setResult] = useState(null)
  const latestRead = useRef(null)
  const [refreshing, setRefreshing] = useState(false)
  const [savedRevision, setSavedRevision] = useState(0)
  const [editing, setEditing] = useState(false)
  const [confirmedImport, setConfirmedImport] = useState(null)
  const editChanged = useCallback(value => {
    setEditing(value)
    onEditChange?.(value)
  }, [onEditChange])
  const lastImport = useRef(null)
  const importConfirmed = (personId, importId) => {
    if (lastImport.current === importId) return
    lastImport.current = importId
    setConfirmedImport({ personId, generation })
  }
  // Coaching-note enrichment must not replace an open assessment or its draft.
  const source = JSON.stringify({ id: client.id, version: client.version, status: client.status, trainerId: client.trainerId,
    people: (client.people ?? []).map(({ id, version, name, birthday }) => ({ id, version, name, birthday })) })
  const reviewedClient = useMemo(() => JSON.parse(source), [source])
  const active = ['active', 'pending'].includes(client.status)
  const editable = !coverOnly(viewer, client) && active && (viewer.role === 'owner' || viewer.healthFormExchange === true)
  // A successful import stays committed even if reading its updated cards fails.
  // Superseded reads cannot update a different client or release a newer refresh.
  const readForms = useCallback(async (afterWrite = false, revalidate = false) => {
    const request = {}
    latestRead.current = request
    if (afterWrite) setRefreshing(true)
    try {
      const value = await services.readClientAssessments(revalidate ? { ...reviewedClient, revalidate: true } : reviewedClient)
      if (request !== latestRead.current) return
      setResult({ source, generation, value })
      if (afterWrite) setSavedRevision(previous => previous + 1)
      return value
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
  // A receipt can arrive after a different form was opened. Refresh the
  // cards after that editor closes, without dismissing or rebasing its draft.
  useEffect(() => {
    if (!confirmedImport || editing || loading || refreshing) return
    setConfirmedImport(null)
    if (confirmedImport.generation !== generation || !reviewedClient.people.some(person => person.id === confirmedImport.personId)) return
    void readForms(true)
    void reload()
  }, [confirmedImport, editing, loading, refreshing, generation, reviewedClient, readForms, reload])
  const retry = () => { setResult(null); void readForms() }
  const refreshForms = async () => {
    if (revalidate) {
      const fresh = await revalidate().catch(() => null)
      if (!fresh) return
      // A changed profile starts its own scoped read. The old profile can
      // no longer validate a response for the new person version.
      if (clientReadKey('assessments', fresh) !== clientReadKey('assessments', reviewedClient)) return fresh
    }
    return readForms(true, true)
  }
  const saveAssessment = async (assessment, retryOnly) => {
    try {
      return await services.clientService.saveAssessment({ id: client.id, assessment, ...(retryOnly && { retryOnly: true }) })
    } catch (error) {
      // A demo rejection refreshes the directory, but answers can change
      // without changing the person's name, birthday or profile version.
      if (error.code === 'STALE_DEMO_RECORD') await readForms(true, true)
      throw error
    }
  }
  const afterSave = formId => {
    setConfirmedImport(null)
    returnTo.current = formId
    const updated = readForms(true)
    if (client.intakePending || client.requiresIntake || !formId || confirmedImport) void reload()
    return updated
  }
  const retained = !loading ? services.peekRead?.({ key: clientReadKey('assessments', client) }) : null
  const ready = !loading && result?.source === source && result.generation === generation ? result : retained ? { value: retained.value } : null
  if (!ready || ready.error) return <>{ready?.error && <FailureFeedback error={ready.error} onRecover={retry} reading retained />}<ClientAssessments people={client.people ?? []} activePerson={activePerson} setActivePerson={setActivePerson} loading /></>
  const data = ready.value
  const person = data.people[activePerson] ?? data.people[0]
  const pending = (data.pendingForms ?? [data.pending]).find(item => item?.id === client.id && item.assessment?.personId === person.id)
  const revision = Object.values(person.assessments ?? {}).map(record => record.revisionId).sort()
  const exchangeKey = JSON.stringify([generation, person.id, person.version, data.businessDate, revision, savedRevision])
  return <>
    {editable && services.exportAssessmentPdfs && <AssessmentPdfExchange
      key={exchangeKey} person={person} autoPrepare={savedRevision === 0}
      services={services} disabled={disabled || refreshing || Boolean(pending)} verifying={saveDisabled} onRejected={refreshForms} onSaved={afterSave} onRecovered={importConfirmed} onEditChange={editChanged} />}
    {editable && !data.people[activePerson]?.birthday && <p className="onboarding-hint">Add this client’s date of birth in General Information before starting or resuming an assessment.</p>}
    {editable && pending && <FailureFeedback error={`Open ${assessmentForm(pending.assessment.formId).title} to check the unconfirmed save for ${person.name}.`} />}
    <ClientAssessments returnTo={refreshing ? undefined : returnTo} people={data.people} activePerson={activePerson} setActivePerson={setActivePerson}
      disabled={disabled || refreshing}
      canOpenForm={(person, definition, record) => editable && pending ? definition.id === pending.assessment.formId : Boolean(record) || (editable && Boolean(person.birthday))}
      renderForm={context => <AssessmentRecordDialog {...context} key={[context.person.id, context.definition.id, editable].join("-")}
        businessDate={data.businessDate} viewer={viewer} timeZone={timeZone} services={services} editable={editable} exchange={editable} saveDisabled={disabled} verifying={saveDisabled}
        pending={editable && pending?.assessment.formId === context.definition.id ? pending.assessment : null}
        onRejected={refreshForms} onUnconfirmedClose={() => readForms(true)}
        onEditChange={editChanged} onRecovered={importConfirmed} onSaved={() => afterSave(context.definition.id)} onSave={saveAssessment} />} />
  </>
}
