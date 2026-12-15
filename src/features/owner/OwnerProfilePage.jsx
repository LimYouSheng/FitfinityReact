import useReadRetention from '../../hooks/useReadRetention.js'
import SavingLabel from '../../components/SavingLabel.jsx'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import { useEffect, useState } from 'react'
import Panel from '../../components/Panel.jsx'
import ProfileAvatar from '../../components/ProfileAvatar.jsx'
import StatusBadge from '../../components/StatusBadge.jsx'
import StaffPersonalFields from '../../components/StaffPersonalFields.jsx'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import { useEditGuard } from '../../components/EditGuardProvider.jsx'
import { useActionConfirmation } from '../../components/ActionConfirmationProvider.jsx'
import { adminErrors, adminPayload } from '../../app/adminOnboarding.js'
import { formatDate } from '../../utils/date.js'
import PersonalEmailEditor from '../account/PersonalEmailEditor.jsx'

export default function OwnerProfilePage({ user, services, today, emailAuth, canCorrectEmail, onSaved, cachedProfile, cachedEmailChange }) {
  useReadRetention(['ownProfile', 'ownEmail'])
  const [record, setRecord] = useState(cachedProfile ?? null)
  const [draft, setDraft] = useState(null)
  const [error, setError] = useState('')
  const [errors, setErrors] = useState({})
  const [revision, setRevision] = useState(0)
  const [busy, setBusy] = useState(false)
  const [attempt, setAttempt] = useState(null)
  const confirm = useActionConfirmation()
  const { activeEdit, setActiveEdit } = useEditGuard()
  useEffect(() => {
    if (cachedProfile !== undefined && revision === 0) { setRecord(cachedProfile); return }
    let current = true
    services.ownerService.getProfile().then(value => { if (current) setRecord(value) }).catch(reason => { if (current) setError(reason.message) })
    return () => { current = false }
  }, [services, user.id, revision, cachedProfile])
  useEffect(() => {
    if (!draft) return
    setActiveEdit('Owner details')
    return () => setActiveEdit(value => value === 'Owner details' ? null : value)
  }, [draft, setActiveEdit])
  const save = async event => {
    event.preventDefault()
    if (busy) return
    const invalid = adminErrors(draft, today)
    setErrors(invalid)
    if (Object.keys(invalid).length) {
      setError(`Profile not saved. ${Object.values(invalid)[0]}`)
      return
    }
    const input = attempt ?? { id: user.id, expectedVersion: draft.version, details: adminPayload(draft) }
    const commit = async () => {
      setBusy(true); setError(''); setAttempt(input)
      try {
        const result = await services.ownerService.saveProfile(input)
        setRecord(result); setAttempt(null); setDraft(null)
        try { await onSaved() } catch { setError('Saved. Refresh to update the account heading.') }
      } catch (reason) {
        setError(reason.message)
        if (reason.status >= 400 && reason.status < 500) setAttempt(null)
      } finally { setBusy(false) }
    }
    if (attempt) await commit()
    else await confirm({ title: 'Save Owner details?', message: 'Update your contact profile. Login email is changed separately through verification.', confirmLabel: 'Save Changes' }, commit)
  }
  return <>
    <div className="page-head profile-identity-card">
      <div className="profile-identity-main"><ProfileAvatar name={record?.name ?? user.name} /><div><span className="eyebrow">Owner Profile</span><h1>{record?.name ?? user.name}</h1></div></div>
      <div className="profile-card-statuses" aria-label="Account status"><StatusBadge tone={user.status === 'inactive' ? 'neutral' : 'green'}>{user.status === 'inactive' ? 'Inactive' : 'Active'}</StatusBadge></div>
    </div>
    <Panel className={draft || activeEdit ? 'detail-surface editing-section' : 'detail-surface'}>
      <div className="section-head"><h2>General Information</h2>{!draft && <button data-action-size="edit" type="button" className="text-action" disabled={!record || Boolean(activeEdit)} onClick={() => { setErrors({}); setError(''); setDraft({ ...record, phone: { countryCode: record?.phone_country_code, number: record?.phone_number } }) }}>Edit</button>}{draft && <div className="exercise-edit-actions"><button data-action-size="form" className="secondary-button" type="button" disabled={busy || Boolean(attempt)} onClick={() => { setError(''); setDraft(null) }}>Cancel</button><button data-action-size="form" className="primary-button" type="submit" form="owner-general-information" disabled={busy} aria-label={busy ? 'Saving' : attempt ? 'Check Original Save' : 'Save'}>{busy ? <SavingLabel /> : attempt ? "Check" : 'Save'}</button></div>}</div>
      {error && <FailureFeedback error={error} onRecover={() => { setError(''); setRevision(value => value + 1) }} reading={!record} retained />}
      {draft ? <form id="owner-general-information" autoComplete="off" onSubmit={save} noValidate><fieldset disabled={busy || Boolean(attempt)} className="onboarding-step-body"><div className="onboarding-grid"><StaffPersonalFields label="Owner" draft={draft} errors={errors} emailReadOnly onChange={patch => { setErrors({}); setError(''); setDraft(value => ({ ...value, ...patch })) }} /></div></fieldset>
        </form> : <div className="info-list profile-info-grid">{[
          ['Name', record?.name], ['Mobile Number', record?.phone_number ? `${record?.phone_country_code} ${record?.phone_number}` : '—'],
          ['Email', record?.email], ['Birthday', record?.birthday ? formatDate(record?.birthday) : '—'], ['Gender', record?.gender || '—'], ['Role', 'Owner'],
        ].map(([label, value]) => label === 'Email' && emailAuth && record
          ? <section key={label} className="info-row profile-email-row" aria-label="Owner login email">
            <span>{label}</span>
            <PersonalEmailEditor role="Owner" canCorrect={canCorrectEmail} cachedChange={cachedEmailChange} auth={emailAuth} version={record.version} currentEmail={value} onCompleted={onSaved} />
          </section>
          : <div className="info-row" key={label}><span>{label}</span><strong>{!record && label !== 'Role' ? <LoadingIndicator label={`Loading ${label.toLowerCase()}…`} /> : value}</strong></div>)}</div>}
    </Panel>
  </>
}
