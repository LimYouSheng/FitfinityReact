import useSubmissionAccess from '../../hooks/useSubmissionAccess.js'
import { assessmentForm } from '../../app/assessmentForms.js'
import { profileCommand, refreshedScope } from '../../app/rejectedReview.js'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import useReadRetention from '../../hooks/useReadRetention.js'
import { clientReadKey } from '../../services/apiPortalClientReads.js'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import usePortalActions from '../../hooks/usePortalActions.js'
import ClientAssessments from './ClientAssessments.jsx'
import AssessmentRecordDialog from './AssessmentRecordDialog.jsx'
import { coverOnly } from '../../app/permissions.js'
import AssessmentPdfExchange from './AssessmentPdfExchange.jsx'

export default function ClientAssessmentWorkspace({ client, activePerson = 0, setActivePerson, viewer, services, generation, revalidate, timeZone, today, disabled, saveDisabled = false, onEditChange, loading = false }) {
  const expiredOn = useReadRetention(loading ? [] : [clientReadKey('assessments', client)])
  const { reload } = usePortalActions()
  const returnTo = useRef(null)
  const archive = useRef(null)
  const archiveRevision = useRef(null)
  const [result, setResult] = useState(null)
  const latestRead = useRef(null)
  const [refreshPhase, setRefreshPhase] = useState('initial')
  const refreshing = refreshPhase === 'refreshing'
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
  const permitted = viewer.role === 'owner' || viewer.healthFormExchange === true
  // A role change must not detach an in-flight form or import from its
  // result. A different reader, person or login cannot inherit that hold.
  const scope = JSON.stringify([generation, viewer.id, viewer.role, client.id, client.people?.[activePerson]?.id])
  const { available, onSubmitting } = useSubmissionAccess(permitted, scope)
  const editable = !coverOnly(viewer, client) && active && available
  // A successful import stays committed even if reading its updated cards fails.
  // Superseded reads cannot update a different client or release a newer refresh.
  const readForms = useCallback(async (afterWrite = false, revalidate = false) => {
    const request = {}
    latestRead.current = request
    // A card read may fail or be superseded after a save. Reconnecting in
    // this visit must not prepare another audited export without a tap.
    if (afterWrite) setRefreshPhase('refreshing')
    try {
      const value = await services.readClientAssessments(revalidate ? { ...reviewedClient, revalidate: true } : reviewedClient)
      if (request !== latestRead.current) return
      setResult({ source, generation, value })
      if (afterWrite) setSavedRevision(previous => previous + 1)
      return value
    } catch (error) {
      if (request === latestRead.current) setResult({ source, generation, error })
    } finally {
      if (request === latestRead.current) setRefreshPhase(phase => phase === 'refreshing' ? 'settled' : phase)
    }
  }, [reviewedClient, source, services, generation])
  useEffect(() => {
    if (!loading) void readForms()
    return () => { latestRead.current = null }
  }, [readForms, loading, expiredOn])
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
      const fresh = await revalidate({ afterRejection: true }).catch(() => null)
      if (fresh === refreshedScope) return refreshedScope
      if (!fresh) return
      // A changed profile starts its own scoped read. The old profile can
      // no longer validate a response for the new person version.
      if (clientReadKey('assessments', fresh) !== clientReadKey('assessments', reviewedClient)) return fresh
    }
    return readForms(true, true)
  }
  const saveAssessment = async (assessment, retryOnly) => {
    try {
      return await profileCommand(() => services.clientService.saveAssessment({ id: client.id, assessment, ...(retryOnly && { retryOnly: true }) }), reload)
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
  const data = ready?.value
  const person = data?.people[activePerson] ?? data?.people[0]
  const revision = Object.values(person?.assessments ?? {}).map(record => record.revisionId).sort()
  const exchangeKey = person && JSON.stringify([generation, person.id, person.version, data.businessDate, revision, savedRevision])
  // A profile-only update can reload the cards without changing this export.
  // Keep its request key through that gap, but retire private files on loss of
  // access, a different person or a verified change to the forms.
  const selected = client.people?.[activePerson] ?? client.people?.[0]
  const denied = ready?.error?.resourceDenied || [401, 403, 404].includes(ready?.error?.status)
  useLayoutEffect(() => () => { archive.current = null }, [
    generation, viewer.id, viewer.role, client.id, selected?.id, selected?.version, editable, loading, denied,
  ])
  useLayoutEffect(() => {
    if (!exchangeKey || exchangeKey === archiveRevision.current) return
    archiveRevision.current = exchangeKey
    archive.current = null
  }, [exchangeKey])
  if (!ready || ready.error) return <>{ready?.error && <FailureFeedback error={ready.error} onRecover={retry} reading retained />}<ClientAssessments people={client.people ?? []} activePerson={activePerson} setActivePerson={setActivePerson} loading /></>
  const pending = (data.pendingForms ?? [data.pending]).find(item => item?.id === client.id && item.assessment?.personId === person.id)
  return <>
    {editable && services.exportAssessmentPdfs && <AssessmentPdfExchange
      key={exchangeKey} archive={archive} person={person} autoPrepare={permitted && refreshPhase === 'initial'} onSubmitting={onSubmitting}
      services={services} disabled={disabled || refreshing || Boolean(pending)} verifying={saveDisabled} onRejected={refreshForms} onSaved={afterSave} onRecovered={importConfirmed} onEditChange={editChanged} />}
    {editable && !data.people[activePerson]?.birthday && <p className="onboarding-hint">Add this client’s date of birth in General Information before starting or resuming an assessment.</p>}
    {editable && pending && <FailureFeedback error={`Open ${assessmentForm(pending.assessment.formId).title} to check the unconfirmed save for ${person.name}.`} />}
    <ClientAssessments returnTo={refreshing ? undefined : returnTo} people={data.people} activePerson={activePerson} setActivePerson={setActivePerson}
      disabled={disabled || refreshing}
      canOpenForm={(person, definition, record) => editable && pending ? definition.id === pending.assessment.formId : Boolean(record) || (editable && Boolean(person.birthday))}
      renderForm={context => <AssessmentRecordDialog {...context} archive={archive} onSubmitting={onSubmitting} key={JSON.stringify([scope, context.person.id, context.definition.id])}
        businessDate={today > data.businessDate ? today : data.businessDate} viewer={viewer} timeZone={timeZone} services={services} editable={editable} exchange={editable} saveDisabled={disabled} verifying={saveDisabled}
        pending={editable && pending?.assessment.formId === context.definition.id ? pending.assessment : null}
        onRejected={refreshForms} onUnconfirmedClose={() => readForms(true)}
        onEditChange={editChanged} onRecovered={importConfirmed} onSaved={() => afterSave(context.definition.id)} onSave={saveAssessment} />} />
  </>
}
