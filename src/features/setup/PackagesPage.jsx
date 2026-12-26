import BusyLabel from '../../components/BusyLabel.jsx'
import CreateLabel from '../../components/CreateLabel.jsx'
import { useCreatedList, useCreationReturn } from '../../hooks/useCreationReturn.js'
import RecordPanel from '../../components/RecordPanel.jsx'
import RecordLink from '../../components/RecordLink.jsx'
import LifecycleAction from '../../components/LifecycleAction.jsx'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import useResourcePage from '../../hooks/useResourcePage.js'
import useConflictReview from '../../hooks/useConflictReview.js'
import ConflictReview from '../../components/ConflictReview.jsx'
import { catalogueQuery, catalogueKey } from '../../services/apiPortalCatalogue.js'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import RecordRow from '../../components/RecordRow.jsx'
import { useLayoutEffect, useRef, useState } from 'react'
import Panel from '../../components/Panel.jsx'
import StatusBadge from '../../components/StatusBadge.jsx'
import PaginationControls from '../../components/PaginationControls.jsx'
import usePagination from '../../hooks/usePagination.js'
import { useActionConfirmation } from '../../components/ActionConfirmationProvider.jsx'
import { useEditGuard } from '../../components/EditGuardProvider.jsx'
import { packageErrors } from '../../app/packages.js'

export default function PackagesPage({ retained, readOnly = false, packages, policy, readPage, readCurrent, revision, selectedId, onNavigate, onBack, onSave, onSaved }) {
  const arrival = useCreatedList('packages')
  const remote = useResourcePage({ created: arrival, resource: 'packages', ...(selectedId ? { subject: selectedId } : {}) }, `packages/${selectedId ?? ''}`, selectedId === 'new' ? undefined : readPage, revision, catalogueQuery, catalogueKey)
  const records = remote ? remote.items : packages
  const selected = records.find(item => item.id === selectedId)
  const conflict = useConflictReview('package', selected?.id, remote?.revalidateProfile ?? readCurrent)
  const current = conflict.latest?.version > selected?.version ? conflict.latest : selected
  const confirm = useActionConfirmation(JSON.stringify([selectedId, current?.version, current?.status, readOnly]))
  const { activeEdit, setActiveEdit } = useEditGuard()
  const [original, setInterrupted] = useState(() => retained ?? null)
  const [editing, setEditing] = useState(!readOnly && selectedId === 'new')
  const [draft, setDraft] = useState(() => retained?.draft ?? ({ name: current?.name ?? '', total: current?.total ?? '', validityDays: current?.validityDays ?? '' }))
  const [reviewedVersion, setReviewedVersion] = useState(retained?.expectedVersion ?? current?.version)
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  const creationReturn = useCreationReturn()
  const [saved, setSaved] = useState(null)
  const [approvalSubmitted, setApprovalSubmitted] = useState(false)
  const pending = useRef(false)
  const pagination = usePagination(remote ? records : [...records].reverse(), `packages/${selectedId ?? ''}`, undefined, remote, arrival)

  useLayoutEffect(() => {
    setActiveEdit(editing ? 'Package setup' : null)
    return () => setActiveEdit(null)
  }, [editing, setActiveEdit])
  useLayoutEffect(() => {
    if (saved && !activeEdit) {
      setSaved(null)
      if (selectedId === 'new') return creationReturn.reveal('packages', saved)
      void Promise.resolve(onNavigate(`packages/${saved.id}`, { replace: true, preserveNotification: true })).then(() => onSaved?.())
    }
  }, [activeEdit, onNavigate, onSaved, saved, selectedId, creationReturn])

  const save = async nextStatus => {
    if (pending.current || readOnly || conflict.needsRead()) return
    const status = original?.draft.status ?? nextStatus ?? current?.status ?? 'active'
    const values = original?.draft ?? (editing ? draft : { name: current.name, total: current.total, validityDays: current.validityDays })
    const expectedVersion = original?.expectedVersion ?? (editing ? conflict.latest?.version ?? reviewedVersion : current?.version)
    const nextErrors = packageErrors(values, policy)
    if (values.validityDays === '') nextErrors.validityDays = 'Validity in days is required.'
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length) return
    pending.current = true
    const input = { id: current?.id, expectedVersion, ...(nextStatus && { statusOnly: true }), draft: { ...values, total: Number(values.total), validityDays: Number(values.validityDays), status } }
    try {
      const action = current && status !== current.status ? (status === 'active' ? 'Reactivate Package' : 'Deactivate Package') : current ? 'Save Package' : 'Create Package'
      await confirm({ title: `${action}?`,
        detail: conflict.latest && <ConflictReview fields={[
          ['Package name', conflict.latest.name, values.name],
          ['Session count', conflict.latest.total, Number(values.total)],
          ['Validity in days', conflict.latest.validityDays, Number(values.validityDays)],
          ['Status', conflict.latest.status === 'active' ? 'Active' : 'Inactive', status === 'active' ? 'Active' : 'Inactive'],
        ]} />,
        message: `${action} “${values.name.trim()}” with ${values.total} sessions over ${values.validityDays} days${conflict.latest && !nextStatus ? ` as ${status === 'active' ? 'Active' : 'Inactive'}` : ''} without changing existing purchases?`,
        confirmLabel: action, deactivation: Boolean(current && current.status !== status && status === 'inactive') }, async () => {
        setBusy(true)
        try {
          const result = await onSave(original ? { ...original, retryOnly: true } : input)
          conflict.reset(); setInterrupted(null); setEditing(false); setSaved(result)
        } catch (error) {
          if (await conflict.rejected(error, expectedVersion)) setInterrupted(null)
          else throw error
        }
      })
    } catch (error) {
      if (error.code === 'APPROVAL_PENDING') { setEditing(false); setApprovalSubmitted(true) }
      else {
        setInterrupted(error.commandPending ? original ?? input : null)
        setErrors({ form: error.message })
      }
    }
    finally { pending.current = false; setBusy(false) }
  }

  if (approvalSubmitted) return <Panel><p role="status">Submitted for Owner approval. No changes have been applied.</p><button data-action-size="creation" type="button" className="text-action" onClick={() => onNavigate('messages')}>View Requests</button><button data-action-size="creation" type="button" className="text-action" onClick={onBack}>Back to Packages</button></Panel>
  return <div className="package-setup">
    {selectedId && <div className="page-head"><div><h1>{selectedId === 'new' ? 'New Package' : current?.name ?? 'Packages'}</h1></div></div>}
    {remote?.error && <FailureFeedback error={remote.error} onRecover={remote.retry} reading retained />}
    {selectedId && selectedId !== 'new' && !current ? <Panel>{remote?.pending
      ? <PackageDetails readOnly={readOnly} /> : <p>Package unavailable.</p>}</Panel>
      : editing ? <Panel className="editing-section create-card catalogue-add">
        <div className="section-head onboarding-step-head"><h2><svg aria-hidden="true" viewBox="0 0 24 24" width="19" height="19" stroke="currentColor" fill="none" strokeWidth="1.7" strokeLinejoin="round"><path d="M3 7l9-5 9 5v10l-9 5-9-5ZM3 7l9 5 9-5M12 12v10M7.5 4.5l9 5"/></svg>Package Details</h2></div>
        <form autoComplete="off" className="package-form" onSubmit={event => { event.preventDefault(); void save() }} noValidate>
          <fieldset disabled={readOnly || busy || Boolean(original)} className="package-fields">
            <label className="package-required"><span>Package name <span aria-hidden="true">*</span></span><input autoComplete="off" aria-label="Package name" required value={draft.name} aria-invalid={Boolean(errors.name)} onChange={event => setDraft(value => ({ ...value, name: event.target.value }))} />{errors.name && <small>{errors.name}</small>}</label>
            <label className="package-required"><span>Session count <span aria-hidden="true">*</span></span><input autoComplete="off" aria-label="Package session count" type="text" inputMode="numeric" pattern="[0-9]*" required value={draft.total} aria-invalid={Boolean(errors.total)} aria-describedby={errors.total ? 'package-count-error' : undefined} onChange={event => setDraft(value => ({ ...value, total: event.target.value }))} />{errors.total && <small id="package-count-error">{errors.total}</small>}</label>
            <label className="package-required"><span>Validity (days) <span aria-hidden="true">*</span></span><input autoComplete="off" aria-label="Package validity in days" type="text" inputMode="numeric" pattern="[0-9]*" required value={draft.validityDays} aria-invalid={Boolean(errors.validityDays)} onChange={event => setDraft(value => ({ ...value, validityDays: event.target.value }))} />{errors.validityDays && <small>{errors.validityDays}</small>}</label>
          </fieldset>
          <div className="inline-actions"><button data-action-size="creation" type="button" className="onboarding-button" disabled={busy} onClick={() => { if (current) { setEditing(false); setDraft({ name: current.name, total: current.total, validityDays: current.validityDays }) } else onBack() }}>Cancel</button><button data-action-size="creation" className="onboarding-button primary" type="submit" disabled={readOnly || busy} aria-busy={busy} aria-label={current ? 'Save Package' : 'Create Package'}>{current ? busy ? <BusyLabel>Save</BusyLabel> : 'Save' : <CreateLabel busy={busy} />}</button></div>
          {errors.form && <FailureFeedback error={errors.form} />}
        </form>
      </Panel> : current ? <Panel>
        <PackageDetails interrupted={original} current={current} readOnly={readOnly} busy={busy} onEdit={() => {
          conflict.reset(); setSaved(null); setErrors({}); setReviewedVersion(original?.expectedVersion ?? current.version)
          setDraft(original?.draft ?? { name: current.name, total: current.total, validityDays: current.validityDays })
          setEditing(true)
        }} onStatus={() => void save(current.status === 'active' ? 'inactive' : 'active')} />
        {errors.form && <FailureFeedback error={errors.form} />}
      </Panel> : <RecordPanel icon="packages" title="Packages" count={pagination.total} unit="package" pending={remote?.pending}
        action={!readOnly && <LifecycleAction add label="Add Package" onClick={() => onNavigate('packages/new')} />}>
        {!remote?.pending && !remote?.error && !records.length && <p className="empty">No packages yet.</p>}
        <div className="package-list" aria-label="Package list">{remote?.pending && <div className="package-row"><div><strong><LoadingIndicator label="Loading package name…" /></strong><span><LoadingIndicator label="Loading package terms…" /></span></div><StatusBadge><LoadingIndicator label="Loading package status…" /></StatusBadge><RecordLink disabled aria-label="View package" /></div>}{pagination.items.map(item => <RecordRow recordId={item.id} className="package-row" key={item.id} onOpen={() => onNavigate(`packages/${item.id}`)}>
        <div><strong>{item.name}</strong><span>{item.total} sessions · {item.validityDays} days</span></div><StatusBadge tone={item.status === 'active' ? 'green' : 'amber'}>{item.status === 'active' ? 'Active' : 'Inactive'}</StatusBadge><RecordLink aria-label={`View package ${item.name}`} onClick={() => onNavigate(`packages/${item.id}`)} />
      </RecordRow>)}</div><PaginationControls {...pagination} onPage={pagination.setPage} /></RecordPanel>}
  </div>
}

function PackageDetails({ interrupted, current, readOnly, busy, onEdit, onStatus }) {
  const statusChange = interrupted && interrupted.draft.status !== current?.status
  const inactive = current?.status === 'inactive'
  return <>
    <div className="section-head">
      <div className="heading-with-status"><h2>Package details</h2>
        <StatusBadge tone={!current ? 'neutral' : inactive ? 'neutral' : 'green'}>{current ? inactive ? 'Inactive' : 'Active' : <LoadingIndicator label="Loading package status…" />}</StatusBadge>
      </div>
      {!readOnly && <button type="button" data-action-size="edit" className="text-action" aria-label="Edit Package" disabled={!current || busy || Boolean(statusChange)} onClick={onEdit}>Edit</button>}
    </div>
    <div className="package-terms">
      <dl className="package-details">
        <div><dt>Sessions</dt><dd>{current ? current.total : <LoadingIndicator label="Loading package sessions…" />}</dd></div>
        <div><dt>Validity</dt><dd>{current ? `${current.validityDays} days` : <LoadingIndicator label="Loading package validity…" />}</dd></div>
      </dl>
      {!readOnly && !inactive && <LifecycleAction label="Deactivate Package" disabled={!current || busy || Boolean(interrupted && !statusChange)} onClick={onStatus} />}
    </div>
    {!readOnly && inactive && <button type="button" data-action-size="package" className="onboarding-button" disabled={busy || Boolean(interrupted && !statusChange)} onClick={onStatus}>Reactivate Package</button>}
  </>
}
