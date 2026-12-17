import { useNotifications } from '../../components/NotificationProvider.jsx'
import { DeactivateMenuItem } from '../../components/LifecycleAction.jsx'
import SavingLabel from '../../components/SavingLabel.jsx'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import { useEffect, useEffectEvent, useState } from 'react'
import AdminDirectory from './AdminDirectory.jsx'
import ProfileAvatar from '../../components/ProfileAvatar.jsx'
import Panel from '../../components/Panel.jsx'
import ProfileNavigation from '../../components/ProfileNavigation.jsx'
import StatusBadge from '../../components/StatusBadge.jsx'
import StaffPersonalFields from '../../components/StaffPersonalFields.jsx'
import ApprovalSetting from '../../components/ApprovalSetting.jsx'
import { useEditGuard } from '../../components/EditGuardProvider.jsx'
import { useActionConfirmation } from '../../components/ActionConfirmationProvider.jsx'
import { ADMIN_APPROVAL_GROUPS, DANGER_ZONE, emptyDangerZone } from '../../app/adminApprovals.js'
import { adminErrors, adminPayload } from '../../app/adminOnboarding.js'
import { phoneDraft, staffProfilePhone } from '../../app/contact.js'
import ProfileInformation from '../../components/ProfileInformation.jsx'

export default function AdminManagementPage({ services, selectedId, readPage, readRevision, today, onNavigate, onCreate, creating = false }) {
  const [loaded, setLoaded] = useState(null)
  const selection = `${selectedId ?? 'list'}/${creating}`
  const retained = selectedId ? services.peekRead?.({ key: `details/admins/${JSON.stringify(selectedId)}` }) : null
  const records = loaded?.selection === selection ? loaded.value : retained?.value ?? null
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const load = useEffectEvent(() => selectedId ? services.staffService.getById({ id: selectedId }) : services.staffService.getAll())
  useEffect(() => {
    if (!selectedId && readPage) return
    let current = true
    setLoaded(null); setError('')
    load().then(value => { if (current) setLoaded({ selection, value }) }).catch(failure => { if (current) setError(failure.message) })
    return () => { current = false }
  }, [selectedId, revision, selection, readPage])
  return <>
    {error && <FailureFeedback error={error} onRecover={() => setRevision(value => value + 1)} reading retained />}
    {selectedId ? <AdminProfile key={selectedId} loading={!records} record={records ?? { id: selectedId, details: {}, approvalNeeded: {} }} today={today}
      onSave={body => services.staffService.update({ id: selectedId, body })} onSaved={value => setLoaded({ selection, value })} />
      : <AdminDirectory loading={!records} records={records ?? []} readPage={readPage} revision={readRevision} onNavigate={onNavigate} onCreate={onCreate} />}
  </>
}

function personalDraft(record) {
  const details = record.details
  return { ...details, phone: phoneDraft(staffProfilePhone(details), details.phone_country_code) }
}

function AdminProfile({ loading = false, record, today, onSave, onSaved }) {
  const { notify } = useNotifications()
  const [tab, setTab] = useState('general')
  const [editor, setEditor] = useState(null)
  const [draft, setDraft] = useState(() => personalDraft(record))
  const [grants, setGrants] = useState(() => record.dangerZone ?? emptyDangerZone())
  const grantsChanged = DANGER_ZONE.some(([key]) => grants[key] !== (record.dangerZone?.[key] ?? false))
  const [requirements, setRequirements] = useState(record.approvalNeeded)
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState({})
  const [attempt, setAttempt] = useState(null)
  const { setActiveEdit, guardNavigation } = useEditGuard()
  const confirm = useActionConfirmation()
  useEffect(() => {
    setActiveEdit(editor || attempt ? 'Admin details' : null)
    return () => setActiveEdit(null)
  }, [editor, attempt, setActiveEdit])
  const begin = kind => {
    setErrors({}); setDraft(personalDraft(record)); setRequirements(record.approvalNeeded); setGrants(record.dangerZone ?? emptyDangerZone()); setEditor(kind)
  }
  const save = async operation => {
    if (busy) return
    if (!attempt && operation === 'details') {
      const invalid = adminErrors(draft, today)
      if (Object.keys(invalid).length) { setErrors(invalid); return }
    }
    const body = attempt ?? { expectedVersion: record.version, operation,
      ...(operation === 'details' ? { details: adminPayload(draft) } : {}),
      ...(operation === 'approvals' ? { approvalNeeded: requirements, ...(grantsChanged && { dangerZone: grants }) } : {}),
    }
    const commit = async () => {
      setBusy(true); setErrors({}); setAttempt(body)
      try {
        const saved = await onSave(body)
        onSaved(saved); setAttempt(null); setEditor(null)
        notify({ tone: 'success', message: { details: 'Admin details saved.', approvals: 'Permissions updated.', deactivate: 'Account deactivated.', reactivate: 'Account reactivated.' }[operation] })
      } catch (failure) {
        setErrors({ save: failure.message })
        if (failure.status >= 400 && failure.status < 500) setAttempt(null)
      } finally { setBusy(false) }
    }
    if (attempt) await commit()
    else if (operation === 'approvals' && grantsChanged) await confirm({ title: 'Update permissions?', message: `This will sign ${record.details.name} out on all devices.`, confirmLabel: 'Save' }, commit)
    else await confirm({ title: operation === 'deactivate' ? `Deactivate ${record.details.name}?` : operation === 'reactivate' ? `Reactivate ${record.details.name}?` : 'Save changes?',
      message: operation === 'deactivate' ? 'Existing sign-ins will end. The account and history will be retained.' : operation === 'reactivate' ? 'This Admin must sign in afresh. Existing approval requirements are retained.' : 'Save the reviewed Admin information?', confirmLabel: operation === 'deactivate' ? 'Deactivate Admin' : operation === 'reactivate' ? 'Reactivate Admin' : 'Confirm', danger: operation === 'deactivate' }, commit)
  }
  const supervised = Object.values(record.approvalNeeded).filter(Boolean).length
  const heading = (label, kind) => <div className="section-head"><h2>{label}</h2>
    {editor === kind ? <div className="exercise-edit-actions"><button data-action-size="form" type="button" className="secondary-button" disabled={busy || Boolean(attempt)} onClick={() => { setEditor(null); setAttempt(null); setErrors({}) }}>Cancel</button>
      <button data-action-size="form" type="button" className="primary-button" disabled={busy} onClick={() => save(kind)} aria-label={busy ? 'Saving' : 'Save'}>{busy ? <SavingLabel /> : 'Save'}</button></div>
      : (loading || record.status === 'active') && <button data-action-size="edit" type="button" className="text-action" disabled={loading || Boolean(editor) || busy || Boolean(attempt)} onClick={() => begin(kind)}>Edit</button>}
  </div>
  return <>
    <div className="page-head profile-identity-card"><div className="profile-identity-main"><ProfileAvatar name={record.details.name} /><div><span className="eyebrow">Admin</span><h1>{loading ? <LoadingIndicator label="Loading admin name…" /> : record.details.name}</h1></div></div>
      <div className="profile-card-statuses" aria-label="Admin status"><StatusBadge className="profile-autonomy-badge" tone={loading ? 'neutral' : supervised ? 'amber' : 'green'}>{loading ? <LoadingIndicator label="Loading need approval…" /> : supervised ? `${supervised} need approval` : 'Fully autonomous'}</StatusBadge><StatusBadge tone={loading ? 'neutral' : record.status === 'active' ? 'green' : 'neutral'}>{loading ? <LoadingIndicator label="Loading admin status…" /> : record.status === 'active' ? 'Active' : 'Inactive'}</StatusBadge></div>
    </div>
      <ProfileNavigation items={[['general', 'Overview'], ['approvals', 'Permissions']]} activeKey={tab}
        onSelect={key => { if (!busy && !attempt) guardNavigation(() => { setEditor(null); setErrors({}); setTab(key) }) }}>
        {!loading && (record.status === 'active'
          ? <DeactivateMenuItem label={attempt?.operation === 'deactivate' ? 'Check Deactivation' : 'Deactivate Admin'}
              checking="Checking Admin" busy={busy && attempt?.operation === 'deactivate'} disabled={busy || Boolean(editor)} onClick={() => save('deactivate')} />
          : <button type="button" className="profile-menu-reactivate" disabled={busy || Boolean(editor)} onClick={() => save('reactivate')}>
              {attempt?.operation === 'reactivate' ? 'Check Reactivation' : 'Reactivate Admin'}
            </button>)}
      </ProfileNavigation>
      <div className="stack-gap">
        {tab === 'general' && <Panel className={editor === 'details' ? 'detail-surface editing-section' : 'detail-surface'}>
          {heading('General Information', 'details')}
          {editor === 'details' ? <fieldset className="onboarding-step-body" disabled={busy || Boolean(attempt)}><div className="onboarding-grid">
            <StaffPersonalFields label="Admin" draft={draft} errors={errors} emailReadOnly onChange={patch => setDraft(value => ({ ...value, ...patch }))} />
          </div><p className="helper">Login email cannot be changed through general details.</p></fieldset>
            : <ProfileInformation role="Admin" record={record.details} loading={loading} />}
        </Panel>}
        {tab === 'approvals' && <Panel className={editor === 'approvals' ? 'detail-surface editing-section' : 'detail-surface'}>
          {heading('Permissions', 'approvals')}
          <div className="stack-gap">{ADMIN_APPROVAL_GROUPS.map(([group, fields]) => <section key={group} className="approval-group" aria-label={group}>
            <h3>{group}</h3><div className="approval-grid">{fields.map(([key, label]) => <ApprovalSetting loading={loading} key={key} label={label} checked={(editor === 'approvals' ? requirements[key] : record.approvalNeeded[key]) === false} disabled={editor !== 'approvals' || busy || Boolean(attempt)} onChange={checked => setRequirements(value => ({ ...value, [key]: !checked }))} />)}</div>
          </section>)}
            <section className="approval-group danger-zone" aria-label="Danger Zone">
              <h3>Danger Zone</h3>
              <div className="approval-grid">{DANGER_ZONE.map(([key, label, description]) =>
                <ApprovalSetting key={key} loading={loading} label={label} description={description}
                  checked={(editor === 'approvals' ? grants : record.dangerZone)?.[key] === true}
                  disabled={editor !== 'approvals' || busy || Boolean(attempt)}
                  onChange={checked => setGrants(value => ({ ...value, [key]: checked }))} />
              )}</div>
            </section>
          </div>
        </Panel>}
        {errors.save && <FailureFeedback error={errors.save} />}
      </div>
  </>
}
