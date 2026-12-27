import { useActionConfirmation } from '../../components/ActionConfirmationProvider.jsx'
import CreateLabel from '../../components/CreateLabel.jsx'
import OnboardingReview from '../../components/OnboardingReview.jsx'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import { useEffect, useState, useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import { CreationDialog } from '../../components/ConfirmDialog.jsx'
import StaffPersonalFields from '../../components/StaffPersonalFields.jsx'
import { useEditGuard } from '../../components/EditGuardProvider.jsx'
import { adminErrors, adminPayload, createAdminDraft } from '../../app/adminOnboarding.js'
import { createUuid } from '../../utils/uuid.js'

function useCreation(creation) {
  const { setActiveEdit } = useEditGuard()
  const state = useSyncExternalStore(creation.subscribe, creation.getSnapshot)
  const { draft, saving, created } = state
  const dirty = JSON.stringify(draft) !== JSON.stringify(createAdminDraft())
  // Publish the guard in the same commit as the draft, before native Back can run.
  useLayoutEffect(() => {
    setActiveEdit(!created && (dirty || saving) ? 'New Admin' : null)
    return () => setActiveEdit(null)
  }, [created, dirty, saving, setActiveEdit])
  return { ...state, dirty }
}

export function AdminCreationRecovery({ creation }) {
  const { dirty, submitted, created } = useCreation(creation)
  return dirty || submitted || created ? <FailureFeedback error="Your Admin setup progress is retained in this tab. We’ll verify your account and resume when the connection returns." /> : null
}

export default function CreateAdminDialog({ today, realAuthentication, creation, onCreate, onClose, onCreated }) {
  const { activeEdit } = useEditGuard()
  const returned = useRef(false)
  const { draft, errors, saving, submitted, created } = useCreation(creation)
  useLayoutEffect(() => {
    if (!created || activeEdit || returned.current) return
    returned.current = true
    onCreated(created)
  }, [created, activeEdit, onCreated])
  const form = useRef(null)
  const [reviewVersion, setReviewVersion] = useState(null)
  const version = creation.version()
  const confirm = useActionConfirmation(JSON.stringify([creation.ownerId, version]))
  const reviewing = reviewVersion === version || Boolean(submitted)
  const rows = [
    ['Admin name', draft.name], ['Email', draft.email], ['Phone', draft.phone.countryCode + ' ' + draft.phone.number],
    ['Birthday', draft.birthday.split('-').reverse().join('/')], ['Gender', draft.gender],
  ].map(([label, value]) => ({ label, value }))
  useEffect(() => {
    if (Object.keys(errors).length) form.current?.querySelector('[aria-invalid="true"]')?.focus()
  }, [errors])
  const save = async event => {
    event?.preventDefault()
    if (creation.getSnapshot().saving || created) return
    const validation = adminErrors(draft, today)
    if (Object.keys(validation).length) { creation.update({ errors: validation }); return }
    if (!reviewing) { setReviewVersion(version); return }
    if (submitted) return commit()
    await confirm({
      title: `Create ${draft.name.trim()}?`, confirmLabel: 'Create Admin', busyLabel: 'Creating',
      message: realAuthentication ? `Create this Admin and request a login invitation for ${draft.email.trim()}?` : 'Create this demo Admin without sending an email?',
    }, commit)
  }
  const commit = async () => {
    if (creation.getSnapshot().saving || creation.getSnapshot().created) return
    if (!creation.update({ saving: true, errors: {} }, version)) return
    let dispatched = false
    try {
      const payload = adminPayload(draft)
      const requestKey = creation.getSnapshot().requestKey ?? createUuid()
      creation.update({ requestKey, submitted: true }, version)
      dispatched = true
      creation.update({ created: await onCreate(payload, requestKey) }, version)
    }
    catch (error) {
      creation.update({ errors: { save: error.message || 'We couldn’t confirm account setup.' } }, version)
      // A preparation failure never submitted an account. After dispatch, uncertain failures
      // retain the exact payload/key so retries can reconcile an already-created account.
      const notSent = !submitted && error.commandPending === false && (!error.status || error.status >= 500)
      if (!dispatched || notSent || (!error.commandPending && ['validation_error', 'STAFF_EMAIL_EXISTS', 'INVITATION_LIMIT'].includes(error.code))) {
        creation.update({ submitted: false, requestKey: null }, version)
        setReviewVersion(null)
      }
    } finally { creation.update({ saving: false }, version) }
  }
  const close = () => { if (!creation.getSnapshot().saving) onClose() }
  if (created) return null
  return <CreationDialog open title={`Add Admin${draft.name ? ' · ' + draft.name : ''}`} className="add-purchase new-person"
    cancelDisabled={saving} onCancel={close}>
    <form autoComplete="off" aria-label="Admin creation" ref={form} noValidate onSubmit={save}>
      <div className="create-card">
      <div className="section-head onboarding-step-head">
        <h2>{reviewing ? 'Review & Confirm' : 'General Information'}</h2>
        <span className="onboarding-step-count">Step {reviewing ? 2 : 1} of 2</span>
      </div>
      <div className="step-track" aria-hidden="true"><i className="done"/><i className={reviewing ? 'done' : ''}/></div>
      <fieldset hidden={reviewing} disabled={saving || submitted} className="onboarding-step-body">
        <legend className="visually-hidden">Admin details</legend>
        <div className="onboarding-grid"><StaffPersonalFields draft={draft} errors={errors} onChange={patch => creation.update({ draft: { ...draft, ...patch }, errors: {} })} /></div>
      </fieldset>
      {reviewing && <>
      <fieldset className="onboarding-step-body" disabled={saving || submitted}>
        <OnboardingReview sections={[{ key: 'general', title: 'General Information', groups: [{ rows }] }]} onEdit={() => setReviewVersion(null)} />
      </fieldset>
      <p className="helper">Trainer rates, remuneration and trainer permissions start disabled.</p>
      {realAuthentication && <p className="helper">The invitation explains how to set a password and add Microsoft Authenticator.</p>}
      </>}
      {errors.save && <FailureFeedback error={errors.save} />}
      <div className="onboarding-step-actions">
        {reviewing && (!submitted || saving) && <button type="button" data-action-size="form" className="onboarding-button" disabled={saving} onClick={() => setReviewVersion(null)}>Back</button>}
        <button type="submit" data-action-size="creation" className="onboarding-button primary" disabled={saving}
          aria-busy={saving} aria-label={reviewing ? 'Create Admin' : undefined}>
          {!reviewing ? 'Continue' : <CreateLabel busy={saving} />}
        </button>
      </div>
      </div>
    </form>
  </CreationDialog>
}
