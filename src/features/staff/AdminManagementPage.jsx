import useConflictReview from '../../hooks/useConflictReview.js'
import ConflictReview, { ContactReview } from '../../components/ConflictReview.jsx'
import ProfileEmailEditor from '../account/ProfileEmailEditor.jsx'
import { useCreatedList } from '../../hooks/useCreationReturn.js'
import AuthenticatorSecurity from './AuthenticatorSecurity.jsx'
import { useNotifications } from '../../components/NotificationProvider.jsx'
import { DeactivateMenuItem } from '../../components/LifecycleAction.jsx'
import BusyLabel from '../../components/BusyLabel.jsx'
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
import ControlIcon from '../../components/ControlIcon.jsx'
import ApprovalSetting from '../../components/ApprovalSetting.jsx'
import { useEditGuard } from '../../components/EditGuardProvider.jsx'
import { useActionConfirmation } from '../../components/ActionConfirmationProvider.jsx'
import { DEFAULT_PERMISSION_GROUPS, LIBRARY_CONTENT_FIELDS, DANGER_ZONE, emptyDangerZone } from '../../app/adminApprovals.js'
import { adminErrors, adminPayload } from '../../app/adminOnboarding.js'
import { phoneDraft, staffProfilePhone } from '../../app/contact.js'
import ProfileInformation from '../../components/ProfileInformation.jsx'

export default function AdminManagementPage({ viewerRole, emailAuth, canCorrectEmail, demo, services, selectedId, readPage, readRevision, today, onNavigate, onCreate, creating = false }) {
  const arrival = useCreatedList('admins')
  const [loaded, setLoaded] = useState(null)
  const selection = `${selectedId ?? 'list'}/${creating}`
  const retained = selectedId ? services.peekRead?.({ key: `details/admins/${JSON.stringify(selectedId)}` }) : null
  const records = arrival?.admins ?? (loaded?.selection === selection ? loaded.value : retained?.value ?? null)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const prepared = useEffectEvent(() => arrival?.admins)
  const load = useEffectEvent(() => selectedId ? services.staffService.getById({ id: selectedId, ...(revision && { fresh: true }) }) : services.staffService.getAll())
  useEffect(() => {
    if (!selectedId && readPage) return
    const ready = prepared()
    setError('')
    if (ready) { setLoaded({ selection, value: ready }); return }
    let current = true
    setLoaded(null)
    load().then(value => { if (current) setLoaded({ selection, value }) }).catch(failure => { if (current) setError(failure.message) })
    return () => { current = false }
  }, [selectedId, revision, selection, readPage])
  return <>
    {error && <FailureFeedback error={error} onRecover={() => setRevision(value => value + 1)} reading retained />}
    {selectedId ? <AdminProfile demo={demo} emailAuth={viewerRole === 'owner' ? emailAuth : undefined} canCorrectEmail={canCorrectEmail}
      onEmailUpdated={() => setRevision(n => n + 1)} readStatus={services.authenticatorStatus} onReset={viewerRole === 'owner' ? services.resetAuthenticator : undefined} key={selectedId} loading={!records} record={records ?? { id: selectedId, details: {}, approvalNeeded: {} }} today={today}
      readCurrent={() => services.staffService.getById({ id: selectedId, fresh: true })}
      pendingAdminSave={() => viewerRole === 'owner' ? services.peekRecovery?.({ resource: 'admins', id: selectedId })?.body : null}
      onSave={(body, retryOnly) => services.staffService.update({ id: selectedId, body, ...(retryOnly && { retryOnly: true }) })} onSaved={value => setLoaded({ selection, value })} />
      : <AdminDirectory loading={!records} records={records ?? []} readPage={readPage} revision={readRevision} onNavigate={onNavigate} onCreate={onCreate} />}
  </>
}

function personalDraft(record) {
  const details = record.details
  return { ...details, phone: phoneDraft(staffProfilePhone(details), details.phone_country_code) }
}

function PermissionCategory({ title, danger = false, children }) {
  const [expanded, setExpanded] = useState(false)
  return <section className={danger ? 'approval-group danger-zone' : 'approval-group'} aria-label={title}>
    <h3><button type="button" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>
      {title}<ControlIcon name="chevron" />
    </button></h3>
    {expanded && children}
  </section>
}

function AdminProfile({ readCurrent, demo, emailAuth, canCorrectEmail, onEmailUpdated, readStatus, onReset, loading = false, record, today, pendingAdminSave, onSave, onSaved }) {
  const { notify } = useNotifications()
  const [tab, setTab] = useState('general')
  const [editor, setEditor] = useState(null)
  const [version, setVersion] = useState(record.version)
  const conflict = useConflictReview('Admin account', record.id, readCurrent, onSaved)
  const [draft, setDraft] = useState(() => personalDraft(record))
  const [grants, setGrants] = useState(() => record.dangerZone ?? emptyDangerZone())
  const grantsChanged = DANGER_ZONE.some(([key]) => grants[key] !== (record.dangerZone?.[key] ?? false))
  const [requirements, setRequirements] = useState(record.approvalNeeded)
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState({})
  const [attempt, setAttempt] = useState(null)
  const { setActiveEdit, guardNavigation } = useEditGuard()
  const writable = !loading && record.status === 'active'
  const confirm = useActionConfirmation(JSON.stringify([record.id, record.status, record.version, loading]))
  useEffect(() => {
    setActiveEdit(editor || attempt ? 'Admin details' : null)
    return () => setActiveEdit(null)
  }, [editor, attempt, setActiveEdit])
  const begin = kind => {
    conflict.reset()
    setVersion(record.version)
    const pending = pendingAdminSave()
    const original = pending?.operation === kind ? pending : null
    setAttempt(original)
    setErrors({})
    setDraft(personalDraft(original?.details ? original : record))
    setRequirements(original?.approvalNeeded ?? record.approvalNeeded)
    setGrants(original?.dangerZone ?? record.dangerZone ?? emptyDangerZone())
    setEditor(kind)
  }
  const save = async operation => {
    if (busy || loading || (editor && !writable) || (attempt && operation !== attempt.operation) || conflict.needsRead()) return
    const pending = !editor && pendingAdminSave()
    const original = attempt ?? (pending?.operation === operation ? pending : null)
    if (!original && operation === 'details') {
      const invalid = adminErrors(draft, today, { existing: true })
      if (Object.keys(invalid).length) { setErrors(invalid); return }
    }
    const current = conflict.latest
    const body = original ?? { expectedVersion: current?.version ?? (editor ? version : record.version), operation,
      ...(operation === 'details' ? { details: adminPayload(current ? { ...draft, email: current.details.email } : draft) } : {}),
      ...(operation === 'approvals' ? { approvalNeeded: requirements, ...(grantsChanged && { dangerZone: grants }) } : {}),
    }
    const commit = async () => {
      setBusy(true); setErrors({}); setAttempt(body)
      try {
        const saved = await onSave(body, Boolean(original))
        conflict.reset(); onSaved(saved); setAttempt(null); setEditor(null)
        notify({ tone: operation === 'deactivate' ? 'warning' : 'success', message: { details: 'Admin details saved.', approvals: 'Permissions updated.', deactivate: 'Admin deactivated.', reactivate: 'Account reactivated.' }[operation] })
      } catch (failure) {
        if (!await conflict.rejected(failure, body.expectedVersion)) setErrors({ save: failure.message })
        if (!(failure.commandPending ?? (!failure.status || failure.status >= 500))) setAttempt(null)
      } finally { setBusy(false) }
    }
    const detail = current && editor && (operation === 'details'
      ? <ContactReview saved={current.details} draft={body.details} />
      : <ConflictReview fields={[
        ...[...DEFAULT_PERMISSION_GROUPS.flatMap(([, fields]) => fields), ...LIBRARY_CONTENT_FIELDS].map(([key, label, keys = [key]]) =>
          [label, keys.every(field => current.approvalNeeded[field] === false), keys.every(field => requirements[field] === false)]),
        ...DANGER_ZONE.map(([key, label]) => [label, Boolean(current.dangerZone?.[key]), Boolean(grants[key])]),
      ]} />)
    if (original) await commit()
    else if (operation === 'approvals' && grantsChanged) await confirm({ detail, title: 'Update permissions?', message: `This will sign ${record.details.name} out on all devices.`, confirmLabel: 'Save' }, commit)
    else await confirm({ detail, title: operation === 'deactivate' ? `Deactivate ${record.details.name}?` : operation === 'reactivate' ? `Reactivate ${record.details.name}?` : 'Save changes?',
      message: operation === 'deactivate' ? 'This Admin will be signed out on all devices and their account history will be kept.' : operation === 'reactivate' ? 'This Admin must sign in afresh. Existing approval requirements are retained.' : 'Save the reviewed Admin information?', confirmLabel: operation === 'deactivate' ? 'Deactivate Admin' : operation === 'reactivate' ? 'Reactivate Admin' : 'Confirm', deactivation: operation === 'deactivate' }, commit)
  }
  const editing = editor === 'approvals'
  const policy = editing ? requirements : record.approvalNeeded
  const permissionGrid = fields => <div className="approval-grid">
    {fields.map(([key, label, keys = [key]]) => {
      const direct = keys.filter(field => policy[field] === false).length
      return <ApprovalSetting key={key} loading={loading} label={label}
        checked={direct === keys.length}
        disabled={!writable || !editing || busy || Boolean(attempt)}
        onChange={checked => setRequirements(value => ({ ...value, ...Object.fromEntries(keys.map(field => [field, !checked])) }))} />
    })}
  </div>
  const heading = (label, kind) => <div className="section-head"><h2>{label}</h2>
    {editor === kind ? <div className="exercise-edit-actions"><button data-action-size="form" type="button" className="secondary-button" disabled={busy} onClick={() => { conflict.reset(); setEditor(null); setAttempt(null); setErrors({}) }}>Cancel</button>
      <button data-action-size="form" type="button" className="primary-button" disabled={!writable || busy} onClick={() => save(kind)} aria-label={busy ? 'Saving' : 'Save'}>{busy ? <SavingLabel /> : 'Save'}</button></div>
      : (loading || record.status === 'active') && <button data-action-size="edit" type="button" className="text-action" disabled={loading || Boolean(editor) || busy || Boolean(attempt)} onClick={() => begin(kind)}>Edit</button>}
  </div>
  return <>
    <div className="page-head profile-identity-card"><div className="profile-identity-main"><ProfileAvatar name={record.details.name} /><div><span className="eyebrow">Admin</span><h1>{loading ? <LoadingIndicator label="Loading admin name…" /> : record.details.name}</h1></div></div>
      <div className="profile-card-statuses" aria-label="Admin status"><StatusBadge tone={loading ? 'neutral' : record.status === 'active' ? 'green' : 'neutral'}>{loading ? <LoadingIndicator label="Loading admin status…" /> : record.status === 'active' ? 'Active' : 'Inactive'}</StatusBadge></div>
    </div>
      <ProfileNavigation items={[['general', 'Overview'], ['approvals', 'Permissions'], ...(onReset ? [['security', 'Security']] : [])]} activeKey={tab}
        onSelect={key => { if (!busy && !attempt) guardNavigation(() => { setEditor(null); setErrors({}); setTab(key) }) }}>
        {!loading && (record.status === 'active'
          ? <DeactivateMenuItem label="Deactivate Admin"
              checking="Checking Admin" busy={busy && attempt?.operation === 'deactivate'} disabled={busy || Boolean(editor)} onClick={() => save('deactivate')} />
          : <button type="button" className="profile-menu-reactivate" disabled={busy || Boolean(editor)} onClick={() => save('reactivate')}>
              {busy && attempt?.operation === 'reactivate' ? <BusyLabel>Reactivate Admin</BusyLabel> : 'Reactivate Admin'}
            </button>)}
      </ProfileNavigation>
      <div className="stack-gap">
        {tab === 'security' && onReset && <AuthenticatorSecurity demo={demo} readStatus={readStatus} role="admin" profileId={record.id} name={record.details.name}
          email={record.details.email} disabled={loading || busy || record.status !== 'active'} onReset={onReset} onStaleProfile={onEmailUpdated} />}
        {tab === 'general' && <Panel className={editor === 'details' || editor === 'email' ? 'detail-surface editing-section' : 'detail-surface'}>
          {heading('General Information', 'details')}
          {editor === 'details' ? <fieldset className="onboarding-step-body" disabled={!writable || busy || Boolean(attempt)}><div className="onboarding-grid">
            <StaffPersonalFields label="Admin" draft={draft} errors={errors} emailReadOnly onChange={patch => setDraft(value => ({ ...value, ...patch }))} />
          </div><p className="helper">Login email cannot be changed through general details.</p></fieldset>
            : <ProfileInformation role="Admin" record={record.details} loading={loading}
              emailEditor={emailAuth && record.status === 'active' && <ProfileEmailEditor accountRole="Admin"
                trainer={{ ...record.details, id: record.id, version: record.version, status: record.status }}
                auth={emailAuth} editing={editor === 'email'} disabled={busy || Boolean(attempt)}
                canCorrect={canCorrectEmail} onEdit={() => setEditor('email')} onClose={() => setEditor(null)}
                onRequest={(patch, expectedVersion, retryOnly) => emailAuth.requestManagedAdminEmailChange({ id: record.id, ...patch, expectedVersion, ...(retryOnly && { retryOnly }) })}
                onStaleProfile={onEmailUpdated} onCompleted={onEmailUpdated} />} />}
        </Panel>}
        {tab === 'approvals' && <Panel className={editor === 'approvals' ? 'detail-surface editing-section' : 'detail-surface'}>
          {heading('Permissions', 'approvals')}
          <div>
            <PermissionCategory title="Default">
              {DEFAULT_PERMISSION_GROUPS.map(([group, fields]) => <section key={group} aria-label={group}>
                <h4>{group}</h4>
                {permissionGrid(fields)}
              </section>)}
            </PermissionCategory>
            <PermissionCategory title="Library & Content">
              {permissionGrid(LIBRARY_CONTENT_FIELDS)}
            </PermissionCategory>
            <PermissionCategory title="Danger Zone" danger>
              <div className="approval-grid">{DANGER_ZONE.map(([key, label, description]) => <ApprovalSetting key={key} loading={loading}
                label={label} description={description}
                checked={(editor === 'approvals' ? grants : record.dangerZone)?.[key] === true}
                disabled={!writable || editor !== 'approvals' || busy || Boolean(attempt)}
                onChange={checked => setGrants(value => ({ ...value, [key]: checked }))} />)}</div>
            </PermissionCategory>
          </div>
        </Panel>}
        {errors.save && <FailureFeedback error={errors.save} />}
      </div>
  </>
}
