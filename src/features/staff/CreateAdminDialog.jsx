import OnboardingReview from '../../components/OnboardingReview.jsx'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import { useEffect, useState, useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import ConfirmDialog from '../../components/ConfirmDialog.jsx'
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

export default function CreateAdminDialog({ today, realAuthentication, creation, onCreate, onClose }) {
  const { draft, errors, saving, submitted, created } = useCreation(creation)
  const form = useRef(null)
  const [review, setReview] = useState(false)
  const reviewing = review || Boolean(submitted)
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
    if (!reviewing) { setReview(true); return }
    const version = creation.version()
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
      creation.update({ errors: { save: error.message || 'Account setup could not be completed. Retry with the same details.' } }, version)
      // A preparation failure never submitted an account. After dispatch, uncertain failures
      // retain the exact payload/key so retries can reconcile an already-created account.
      if (!dispatched || ['validation_error', 'STAFF_EMAIL_EXISTS'].includes(error.code)) {
        creation.update({ submitted: false, requestKey: null }, version)
        setReview(false)
      }
    } finally { creation.update({ saving: false }, version) }
  }
  const close = () => { if (!creation.getSnapshot().saving) onClose() }
  return <ConfirmDialog open title={`Add Admin${draft.name ? ' · ' + draft.name : ''}`} className="add-purchase new-person"
    cancelDisabled={saving} hideConfirm cancelLabel={created ? 'Done' : null} onCancel={close}
    onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); close() } }}>
    {created ? <div className="stack-gap" role="status">
      <p><strong>{created.name}</strong> has been created as an Admin.</p>
      <p>{created.invitation === 'sent' ? `An invitation email was requested for ${created.email}. They can set their password and MFA, then install the PWA.`
        : created.invitation === 'demo' ? 'This is a demo account. No email was sent.'
        : 'Invitation delivery is not confirmed. Contact support before sending another invitation; the account has been preserved.'}</p>
    </div> : <form autoComplete="off" aria-label="Admin creation" ref={form} noValidate onSubmit={save}>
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
      <OnboardingReview sections={[{ key:'general', title:'General Information', groups:[{rows}] }]} onEdit={() => { if (!submitted && !saving) setReview(false) }}/>
      <p className="helper">Admin access includes daily operations. Trainer pay rates, remuneration and privileged account management are restricted.</p>
      {realAuthentication && <p className="helper">An access email will be sent to this address. Password setup and MFA are required.</p>}
      </>}
      {errors.save && <FailureFeedback error={errors.save} />}
      <div className="onboarding-step-actions">
        {reviewing && !submitted && <button type="button" className="onboarding-button" disabled={saving} onClick={() => setReview(false)}>Back</button>}
        <button type="submit" className="onboarding-button primary" disabled={saving}>
          {saving ? 'Creating…' : submitted ? 'Check Account Setup' : !reviewing ? 'Continue' : realAuthentication ? 'Create & Invite' : 'Create Admin'}
        </button>
      </div>
      </div>
    </form>}
  </ConfirmDialog>
}
