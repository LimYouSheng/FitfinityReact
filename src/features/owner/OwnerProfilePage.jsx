import useConflictReview from '../../hooks/useConflictReview.js'
import { ContactReview } from '../../components/ConflictReview.jsx'
import { useNotifications } from '../../components/NotificationProvider.jsx'
import useReadRetention from '../../hooks/useReadRetention.js'
import SavingLabel from '../../components/SavingLabel.jsx'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import { useEffect, useLayoutEffect, useState } from 'react'
import Panel from '../../components/Panel.jsx'
import ProfileAvatar from '../../components/ProfileAvatar.jsx'
import StatusBadge from '../../components/StatusBadge.jsx'
import StaffPersonalFields from '../../components/StaffPersonalFields.jsx'
import { useEditGuard } from '../../components/EditGuardProvider.jsx'
import { useActionConfirmation } from '../../components/ActionConfirmationProvider.jsx'
import { adminErrors, adminPayload } from '../../app/adminOnboarding.js'
import { phoneDraft, staffProfilePhone } from '../../app/contact.js'
import ProfileInformation from '../../components/ProfileInformation.jsx'
import PersonalEmailEditor from '../account/PersonalEmailEditor.jsx'

export default function OwnerProfilePage({ user, services, today, emailAuth, canCorrectEmail, onSaved, cachedProfile, cachedEmailChange }) {
  useReadRetention(['ownProfile', 'ownEmail'])
  const { notify } = useNotifications()
  const [record, setRecord] = useState(cachedProfile ?? null)
  const [draft, setDraft] = useState(null)
  const [error, setError] = useState('')
  const [errors, setErrors] = useState({})
  const [revision, setRevision] = useState(0)
  const [busy, setBusy] = useState(false)
  const [attempt, setAttempt] = useState(null)
  const confirm = useActionConfirmation(JSON.stringify([user.id, record?.version, user.status]))
  const conflict = useConflictReview('Owner profile', user.id, () => services.ownerService.getProfile({ fresh: true }), setRecord)
  const begin = () => {
    const pending = services.peekRecovery?.({ resource: 'ownerProfile', id: user.id })
    const details = pending?.details ?? record
    conflict.reset()
    setErrors({}); setError(''); setAttempt(pending ?? null)
    setDraft({ ...details, version: pending?.expectedVersion ?? record.version, phone: phoneDraft(staffProfilePhone(details), details.phone_country_code) })
  }
  const { activeEdit, setActiveEdit } = useEditGuard()
  useEffect(() => {
    if (cachedProfile !== undefined && revision === 0) { setRecord(cachedProfile); return }
    let current = true
    services.ownerService.getProfile({ fresh: Boolean(revision) }).then(value => { if (current) setRecord(value) }).catch(reason => { if (current) setError(reason.message) })
    return () => { current = false }
  }, [services, user.id, revision, cachedProfile])
  // Cancel must release the guard before the next native Back event.
  const editing = Boolean(draft)
  useLayoutEffect(() => {
    if (!editing) return
    setActiveEdit('Owner details')
    return () => setActiveEdit(value => value === 'Owner details' ? null : value)
  }, [editing, setActiveEdit])
  const save = async event => {
    event.preventDefault()
    if (busy || conflict.needsRead()) return
    const invalid = adminErrors(draft, today, { existing: true })
    setErrors(invalid)
    if (Object.keys(invalid).length) {
      setError(Object.values(invalid)[0])
      return
    }
    const current = conflict.latest
    const details = adminPayload(current ? { ...draft, email: current.email } : draft)
    const input = attempt ?? { id: user.id, expectedVersion: current?.version ?? draft.version, details }
    const commit = async () => {
      setBusy(true); setError(''); setAttempt(input)
      try {
        const result = await services.ownerService.saveProfile(attempt ? { ...input, retryOnly: true } : input)
        setRecord(previous => previous?.version > result.version ? previous : result); setAttempt(null); setDraft(null)
        notify({ tone: 'success', message: 'Profile updated.' })
        try { await onSaved() } catch { setRevision(value => value + 1) }
      } catch (reason) {
        if (!await conflict.rejected(reason, input.expectedVersion)) setError(reason.message)
        if (!(reason.commandPending ?? (!reason.status || reason.status >= 500))) setAttempt(null)
      } finally { setBusy(false) }
    }
    if (attempt) await commit()
    else await confirm({ title: 'Save Owner details?', message: 'Update your contact details without changing your login email?',
      detail: current && <ContactReview saved={current} draft={details} />, confirmLabel: 'Save Changes' }, commit)
  }
  return <>
    <div className="page-head profile-identity-card">
      <div className="profile-identity-main"><ProfileAvatar name={record?.name ?? user.name} /><div><span className="eyebrow">Profile</span><h1>{record?.name ?? user.name}</h1></div></div>
      <div className="profile-card-statuses" aria-label="Account status"><StatusBadge tone={user.status === 'inactive' ? 'neutral' : 'green'}>{user.status === 'inactive' ? 'Inactive' : 'Active'}</StatusBadge></div>
    </div>
    <Panel className={draft || activeEdit ? 'detail-surface editing-section' : 'detail-surface'}>
      <div className="section-head"><h2>General Information</h2>{!draft && <button data-action-size="edit" type="button" className="text-action" disabled={!record || Boolean(activeEdit)} onClick={begin}>Edit</button>}{draft && <div className="exercise-edit-actions"><button data-action-size="form" className="secondary-button" type="button" disabled={busy || Boolean(attempt)} onClick={() => { setError(''); setDraft(null) }}>Cancel</button><button data-action-size="form" className="primary-button" type="submit" form="owner-general-information" disabled={busy} aria-label={busy ? 'Saving' : 'Save'}>{busy ? <SavingLabel /> : 'Save'}</button></div>}</div>
      {error && <FailureFeedback error={error} onRecover={() => { setError(''); setRevision(value => value + 1) }} reading={!record} retained />}
      {draft ? <form id="owner-general-information" autoComplete="off" onSubmit={save} noValidate><fieldset disabled={busy || Boolean(attempt)} className="onboarding-step-body"><div className="onboarding-grid"><StaffPersonalFields label="Owner" draft={draft} errors={errors} emailReadOnly onChange={patch => { setErrors({}); setError(''); setDraft(value => ({ ...value, ...patch })) }} /></div></fieldset>
        </form> : <ProfileInformation role="Owner" record={record} loading={!record}
          emailEditor={emailAuth && record && <PersonalEmailEditor role="Owner" onStaleProfile={() => setRevision(value => value + 1)} canCorrect={canCorrectEmail}
            cachedChange={cachedEmailChange} auth={emailAuth} version={record.version} currentEmail={record.email} onCompleted={onSaved} />}
        />}
    </Panel>
  </>
}
