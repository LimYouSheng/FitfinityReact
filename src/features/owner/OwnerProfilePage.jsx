import { hasChanges } from '../../app/edits.js'
import { unsavedEdits } from '../../app/rejectedReview.js'
import useConflictReview from '../../hooks/useConflictReview.js'
import { ContactReview } from '../../components/ConflictReview.jsx'
import { useNotifications } from '../../components/NotificationProvider.jsx'
import { useAccountCheck } from '../../hooks/useReadRetention.js'
import SavingLabel from '../../components/SavingLabel.jsx'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import { useLayoutEffect, useState } from 'react'
import Panel from '../../components/Panel.jsx'
import ProfileAvatar from '../../components/ProfileAvatar.jsx'
import StatusBadge from '../../components/StatusBadge.jsx'
import StaffPersonalFields from '../../components/StaffPersonalFields.jsx'
import { useSectionEditGuard } from '../../components/EditGuardProvider.jsx'
import { useActionConfirmation } from '../../components/ActionConfirmationProvider.jsx'
import { adminErrors, adminPayload } from '../../app/adminOnboarding.js'
import { phoneDraft, staffProfilePhone } from '../../app/contact.js'
import ProfileInformation from '../../components/ProfileInformation.jsx'
import PersonalEmailEditor from '../account/PersonalEmailEditor.jsx'

export default function OwnerProfilePage({ user, services, today, emailAuth, canCorrectEmail, onSaved, cachedProfile, cachedEmailChange }) {
  const { check, pending: checkingProfile, setChecked } = useAccountCheck('ownProfile', cachedProfile !== undefined)
  const { notify } = useNotifications()
  const [record, setRecord] = useState(cachedProfile ?? null)
  const [editingEmail, setEditingEmail] = useState(false)
  const [initial, setInitial] = useState(null)
  const [draft, setDraft] = useState(null)
  const [error, setError] = useState('')
  const [errors, setErrors] = useState({})
  const [revision, setRevision] = useState(0)
  const [busy, setBusy] = useState(false)
  const [attempt, setAttempt] = useState(null)
  const conflict = useConflictReview('Owner profile', user.id, () => services.ownerService.getProfile({ fresh: true }), setRecord)
  const confirm = useActionConfirmation(JSON.stringify([user.id, record?.version, user.status]), checkingProfile, {
    onRetired: conflict.onRetired,
    revision: record?.version, message: user.status !== 'inactive' && record && unsavedEdits('The Owner profile changed'),
  })
  const begin = () => {
    const pending = services.peekRecovery?.({ resource: 'ownerProfile', id: user.id })
    const details = pending?.details ?? record
    conflict.reset()
    setErrors({}); setError(''); setAttempt(pending ?? null)
    const values = { ...details, version: pending?.expectedVersion ?? record.version, phone: phoneDraft(staffProfilePhone(details), details.phone_country_code) }
    setInitial(values)
    setDraft(values)
  }
  const { activeEdit, setActiveEdit } = useSectionEditGuard(Boolean(draft || editingEmail))
  useLayoutEffect(() => {
    // A retry is for a missing profile. A later account check supplies the
    // current version before the previous confirmation can resume.
    const apply = value => setRecord(previous => previous?.id === value?.id && previous?.version > value?.version ? previous : value)
    if (cachedProfile !== undefined) { apply(cachedProfile); return }
    let current = true
    services.ownerService.getProfile({ fresh: Boolean(revision || check) }).then(value => {
      if (current) { apply(value); setChecked(check) }
    }).catch(reason => { if (current) setError(reason.message) })
    return () => { current = false }
  }, [services, user.id, revision, cachedProfile, check, setChecked])
  const refreshEmailProfile = async () => {
    const latest = await services.ownerService.getProfile({ fresh: true })
    setRecord(previous => previous?.version > latest.version ? previous : latest)
    return latest
  }
  // Cancel must release the guard before the next native Back event.
  const changed = Boolean(draft && (attempt || hasChanges(initial, draft)))
  useLayoutEffect(() => {
    if (!changed) return
    setActiveEdit('Owner details')
    return () => setActiveEdit(value => value === 'Owner details' ? null : value)
  }, [changed, setActiveEdit])
  const save = async event => {
    event.preventDefault()
    if (busy || !changed || conflict.needsRead()) return
    const invalid = adminErrors(draft, today, { existing: true })
    setErrors(invalid)
    if (Object.keys(invalid).length) {
      setError(Object.values(invalid)[0])
      return
    }
    const current = conflict.currentFor(draft.version, record)
    const details = adminPayload(current ? { ...draft, email: current.email } : draft)
    const input = attempt ?? { id: user.id, expectedVersion: current?.version ?? draft.version, details }
    const commit = async () => {
      setBusy(true); setError(''); setAttempt(input)
      const result = await services.ownerService.saveProfile(attempt ? { ...input, retryOnly: true } : input)
      setRecord(previous => previous?.version > result.version ? previous : result); setAttempt(null); setDraft(null)
      notify({ tone: 'success', message: 'Profile updated.' })
      try { await onSaved() } catch { setRevision(value => value + 1) }
    }
    try {
      if (attempt) await commit()
      else await confirm({ title: 'Save Owner details?', message: 'Update your contact details without changing your login email?',
        detail: current && <ContactReview saved={current} draft={details} />, confirmLabel: 'Save Changes' }, commit)
    } catch (reason) {
      setBusy(false)
      if (!(reason.commandPending ?? (!reason.status || reason.status >= 500))) setAttempt(null)
      if (!await conflict.rejected(reason, input.expectedVersion)) setError(reason.message)
    } finally { setBusy(false) }
  }
  return <>
    <div className="page-head profile-identity-card">
      <div className="profile-identity-main"><ProfileAvatar name={record?.name ?? user.name} /><div><span className="eyebrow">Profile</span><h1>{record?.name ?? user.name}</h1></div></div>
      <div className="profile-card-statuses" aria-label="Account status"><StatusBadge tone={user.status === 'inactive' ? 'neutral' : 'green'}>{user.status === 'inactive' ? 'Inactive' : 'Active'}</StatusBadge></div>
    </div>
    <Panel className={draft || editingEmail || activeEdit ? 'detail-surface editing-section' : 'detail-surface'}>
      <div className="section-head"><h2>General Information</h2>{!draft && <button data-action-size="edit" type="button" className="text-action" disabled={!record || editingEmail || Boolean(activeEdit)} onClick={begin}>Edit</button>}{draft && <div className="exercise-edit-actions"><button data-action-size="form" className="secondary-button" type="button" disabled={busy || Boolean(attempt)} onClick={() => { setError(''); setDraft(null) }}>Cancel</button><button data-action-size="form" className="primary-button" type="submit" form="owner-general-information" disabled={busy || !changed} aria-label={busy ? 'Saving' : 'Save'}>{busy ? <SavingLabel /> : 'Save'}</button></div>}</div>
      {error && <FailureFeedback error={error} onRecover={() => { setError(''); setRevision(value => value + 1) }} reading={!record} retained />}
      {draft ? <form id="owner-general-information" autoComplete="off" onSubmit={save} noValidate><fieldset disabled={busy || Boolean(attempt)} className="onboarding-step-body"><div className="onboarding-grid"><StaffPersonalFields label="Owner" draft={draft} errors={errors} emailReadOnly onChange={patch => { setErrors({}); setError(''); setDraft(value => ({ ...value, ...patch })) }} /></div></fieldset>
        </form> : <ProfileInformation role="Owner" record={record} loading={!record}
          emailEditor={emailAuth && record && <PersonalEmailEditor role="Owner" saveDisabled={checkingProfile} onEditingChange={setEditingEmail} onStaleProfile={refreshEmailProfile} canCorrect={canCorrectEmail}
            cachedChange={cachedEmailChange} auth={emailAuth} version={record.version} currentEmail={record.email} onCompleted={onSaved} />}
        />}
    </Panel>
  </>
}
