import LifecycleAction from '../../components/LifecycleAction.jsx'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import useResourcePage from '../../hooks/useResourcePage.js'
import { catalogueQuery, catalogueKey } from '../../services/apiPortalCatalogue.js'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import RecordRow from '../../components/RecordRow.jsx'
import { useEffect, useRef, useState } from 'react'
import Panel from '../../components/Panel.jsx'
import StatusBadge from '../../components/StatusBadge.jsx'
import PaginationControls from '../../components/PaginationControls.jsx'
import usePagination from '../../hooks/usePagination.js'
import { useActionConfirmation } from '../../components/ActionConfirmationProvider.jsx'
import { useEditGuard } from '../../components/EditGuardProvider.jsx'
import { packageErrors } from '../../app/packages.js'

export default function PackagesPage({ readOnly = false, packages, policy, readPage, revision, selectedId, onNavigate, onBack, onSave, onSaved }) {
  const remote = useResourcePage({ resource: 'packages', ...(selectedId ? { subject: selectedId } : {}) }, `packages/${selectedId ?? ''}`, selectedId === 'new' ? undefined : readPage, revision, catalogueQuery, catalogueKey)
  const records = remote ? remote.items : packages
  const current = records.find(item => item.id === selectedId)
  const confirm = useActionConfirmation()
  const { activeEdit, setActiveEdit } = useEditGuard()
  const [editing, setEditing] = useState(!readOnly && selectedId === 'new')
  const [draft, setDraft] = useState(() => ({ name: current?.name ?? '', total: current?.total ?? '', validityDays: current?.validityDays ?? '' }))
  const [reviewedVersion, setReviewedVersion] = useState(current?.version)
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(null)
  const [approvalSubmitted, setApprovalSubmitted] = useState(false)
  const pending = useRef(false)
  const pagination = usePagination(remote ? records : [...records].reverse(), `packages/${selectedId ?? ''}`, undefined, remote)

  useEffect(() => {
    setActiveEdit(editing ? 'Package setup' : null)
    return () => setActiveEdit(null)
  }, [editing, setActiveEdit])
  useEffect(() => {
    if (saved && !activeEdit) {
      setSaved(null)
      void Promise.resolve(onNavigate(`packages/${saved.id}`, { replace: true, preserveNotification: true })).then(() => onSaved?.())
    }
  }, [activeEdit, onNavigate, onSaved, saved])

  const save = async (status = current?.status ?? 'active') => {
    if (pending.current) return
    const values = editing ? draft : { name: current.name, total: current.total, validityDays: current.validityDays }
    const expectedVersion = editing ? reviewedVersion : current?.version
    const nextErrors = packageErrors(values, policy)
    if (values.validityDays === '') nextErrors.validityDays = 'Validity in days is required.'
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length) return
    pending.current = true
    setBusy(true)
    try {
      const action = current && status !== current.status ? (status === 'active' ? 'Reactivate Package' : 'Deactivate Package') : current ? 'Save Package' : 'Create Package'
      const accepted = await confirm({ title: `${action}?`,
        message: `${values.name.trim()} · ${values.total} sessions · ${values.validityDays} days. Existing client packages keep their purchased terms.`,
        confirmLabel: action })
      if (!accepted) return
      const result = await onSave({ id: current?.id, expectedVersion, draft: { ...values, total: Number(values.total), validityDays: Number(values.validityDays), status } })
      setEditing(false)
      setSaved(result)
    } catch (error) {
      if (error.code === 'APPROVAL_PENDING') { setEditing(false); setApprovalSubmitted(true) }
      else setErrors({ form: error.message })
    }
    finally { pending.current = false; setBusy(false) }
  }

  if (approvalSubmitted) return <Panel><p role="status">Submitted for Owner approval. No changes have been applied.</p><button data-action-size="creation" type="button" className="text-action" onClick={() => onNavigate('messages')}>View Requests</button><button data-action-size="creation" type="button" className="text-action" onClick={onBack}>Back to Packages</button></Panel>
  return <div className="package-setup">
    <div className={selectedId ? 'page-head' : 'page-head directory-page-head'}><div><span className="eyebrow">Management</span><h1>{selectedId === 'new' ? 'New Package' : current?.name ?? 'Packages'}</h1></div>
      {!readOnly && !selectedId && <LifecycleAction add label="Add Package" onClick={() => onNavigate('packages/new')} />}
    </div>
    {remote?.error && <FailureFeedback error={remote.error} onRecover={remote.retry} reading retained />}
    {selectedId && selectedId !== 'new' && !current ? <Panel>{remote?.pending
      ? <PackageDetails readOnly={readOnly} /> : <p>Package unavailable.</p>}</Panel>
      : editing ? <Panel className="editing-section">
        <form autoComplete="off" className="package-form" onSubmit={event => { event.preventDefault(); void save() }} noValidate>
          <fieldset disabled={busy} className="package-fields">
            <label className="package-required"><span>Package name <span aria-hidden="true">*</span></span><input autoComplete="off" aria-label="Package name" required maxLength={80} value={draft.name} aria-invalid={Boolean(errors.name)} onChange={event => setDraft(value => ({ ...value, name: event.target.value }))} />{errors.name && <small>{errors.name}</small>}</label>
            <label className="package-required"><span>Session count <span aria-hidden="true">*</span></span><input autoComplete="off" aria-label="Package session count" type="text" inputMode="numeric" pattern="[0-9]*" required value={draft.total} aria-invalid={Boolean(errors.total)} aria-describedby={errors.total ? 'package-count-error' : undefined} onChange={event => setDraft(value => ({ ...value, total: event.target.value }))} />{errors.total && <small id="package-count-error">{errors.total}</small>}</label>
            <label className="package-required"><span>Validity (days) <span aria-hidden="true">*</span></span><input autoComplete="off" aria-label="Package validity in days" type="text" inputMode="numeric" pattern="[0-9]*" required value={draft.validityDays} aria-invalid={Boolean(errors.validityDays)} onChange={event => setDraft(value => ({ ...value, validityDays: event.target.value }))} />{errors.validityDays && <small>{errors.validityDays}</small>}</label>
          </fieldset>
          <div className="inline-actions"><button data-action-size="creation" type="button" className="onboarding-button" disabled={busy} onClick={() => { if (current) { setEditing(false); setDraft({ name: current.name, total: current.total, validityDays: current.validityDays }) } else onBack() }}>Cancel</button><button data-action-size="creation" className="onboarding-button primary" type="submit" disabled={busy}>{current ? 'Save Package' : 'Create Package'}</button></div>
          {errors.form && <FailureFeedback error={errors.form} />}
        </form>
      </Panel> : current ? <Panel>
        <PackageDetails current={current} readOnly={readOnly} busy={busy} onEdit={() => {
          setSaved(null); setReviewedVersion(current.version)
          setDraft({ name: current.name, total: current.total, validityDays: current.validityDays })
          setEditing(true)
        }} onStatus={() => void save(current.status === 'active' ? 'inactive' : 'active')} />
        {errors.form && <FailureFeedback error={errors.form} />}
      </Panel> : <Panel><div className="package-list" aria-label="Package list">{remote?.pending && <div className="package-row"><div><strong><LoadingIndicator label="Loading package name…" /></strong><span><LoadingIndicator label="Loading package terms…" /></span></div><StatusBadge><LoadingIndicator label="Loading package status…" /></StatusBadge><button className="secondary-button small action-icon" disabled aria-label="View package">→</button></div>}{pagination.items.map(item => <RecordRow className="package-row" key={item.id} onOpen={() => onNavigate(`packages/${item.id}`)}>
        <div><strong>{item.name}</strong><span>{item.total} sessions · {item.validityDays} days</span></div><StatusBadge tone={item.status === 'active' ? 'green' : 'amber'}>{item.status === 'active' ? 'Active' : 'Inactive'}</StatusBadge><button className="secondary-button small action-icon" aria-label={`View package ${item.name}`} onClick={() => onNavigate(`packages/${item.id}`)}><span aria-hidden="true">→</span></button>
      </RecordRow>)}</div><PaginationControls {...pagination} onPage={pagination.setPage} /></Panel>}
  </div>
}

function PackageDetails({ current, readOnly, busy, onEdit, onStatus }) {
  const inactive = current?.status === 'inactive'
  return <>
    <div className="section-head">
      <div className="heading-with-status"><h2>Package details</h2>
        <StatusBadge tone={!current ? 'neutral' : inactive ? 'amber' : 'green'}>{current ? inactive ? 'Inactive' : 'Active' : <LoadingIndicator label="Loading package status…" />}</StatusBadge>
      </div>
      {!readOnly && <button type="button" data-action-size="edit" className="text-action" aria-label="Edit Package" disabled={!current || busy} onClick={onEdit}>Edit</button>}
    </div>
    <div className="package-terms">
      <dl className="package-details">
        <div><dt>Sessions</dt><dd>{current ? current.total : <LoadingIndicator label="Loading package sessions…" />}</dd></div>
        <div><dt>Validity</dt><dd>{current ? `${current.validityDays} days` : <LoadingIndicator label="Loading package validity…" />}</dd></div>
      </dl>
      {!readOnly && !inactive && <LifecycleAction label="Deactivate Package" disabled={!current || busy} onClick={onStatus} />}
    </div>
    {!readOnly && inactive && <button type="button" data-action-size="package" className="onboarding-button" disabled={busy} onClick={onStatus}>Reactivate Package</button>}
  </>
}
