import { hasChanges } from '../../app/edits.js'
import UnavailablePage from '../placeholders/UnavailablePage.jsx'
import { countUnit, quantity } from '../../utils/count.js'
import { unsavedEdits } from '../../app/rejectedReview.js'
import BusyLabel from '../../components/BusyLabel.jsx'
import CreateLabel from '../../components/CreateLabel.jsx'
import { useCreatedList, useCreationReturn } from '../../hooks/useCreationReturn.js'
import RecordPanel from '../../components/RecordPanel.jsx'
import RecordLink from '../../components/RecordLink.jsx'
import LifecycleAction from '../../components/LifecycleAction.jsx'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import useResourcePage from '../../hooks/useResourcePage.js'
import useStatusReceipt from '../../hooks/useStatusReceipt.js'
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
import { useSectionEditGuard } from '../../components/EditGuardProvider.jsx'
import { packageErrors } from '../../app/packages.js'

// Numeric controls return text, even when the user restores the original number.
const draftFor = item => ({
  name: item?.name ?? '',
  total: String(item?.total ?? ''),
  validityDays: String(item?.validityDays ?? ''),
})

function validate(draft, policy) {
  const errors = packageErrors(draft, policy)
  if (draft.validityDays === '') errors.validityDays = 'Validity in days is required.'
  return errors
}

export default function PackagesPage({ retained, readOnly = false, packages, policy, readPage, readCurrent, revision, selectedId, onNavigate, onBack, onSave, onSaved }) {
  const arrival = useCreatedList('packages')
  const remote = useResourcePage({ created: arrival, resource: 'packages', ...(selectedId ? { subject: selectedId } : {}) }, `packages/${selectedId ?? ''}`, selectedId === 'new' ? undefined : readPage, revision, catalogueQuery, catalogueKey, 0, Boolean(selectedId))
  const records = remote ? remote.items : packages
  const selected = records.find(item => item.id === selectedId)
  const conflict = useConflictReview('package', selected?.id, remote?.revalidateProfile ?? readCurrent)
  const current = conflict.latest?.version > selected?.version ? conflict.latest : selected
  const confirm = useActionConfirmation(JSON.stringify([selectedId, current?.version, current?.status]), remote?.authorityPending, {
    onRetired: conflict.onRetired,
    revision: current?.version, message: current && unsavedEdits('The package changed'),
  })
  const [original, setInterrupted] = useState(() => retained ?? null)
  const [editing, setEditing] = useState(selectedId === 'new')
  const [draft, setDraft] = useState(() => draftFor(retained?.draft))
  const [reviewed, setReviewed] = useState(null)
  const dirty = editing && hasChanges(draftFor(reviewed), draft)
  const unchanged = Boolean(reviewed && !dirty && !original)
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  useStatusReceipt('packages', current, !editing && !readOnly && !busy ? original : null, () => {
    setInterrupted(null)
    setErrors({})
  })
  const creationReturn = useCreationReturn()
  const [saved, setSaved] = useState(null)
  const [approvalSubmitted, setApprovalSubmitted] = useState(false)
  const createUnavailable = selectedId === 'new' && readOnly && !dirty && !busy && !saved && !approvalSubmitted
  const detailUnavailable = Boolean(selectedId && selectedId !== 'new' && !current)
  const { activeEdit, setActiveEdit } = useSectionEditGuard(editing && !createUnavailable && !detailUnavailable)
  const pending = useRef(false)
  const patch = (field, value) => {
    const next = { ...draft, [field]: value }
    setDraft(next)
    if (errors[field]) setErrors({ ...errors, [field]: validate(next, policy)[field] })
  }
  const pagination = usePagination(remote ? records : [...records].reverse(), `packages/${selectedId ?? ''}`, undefined, remote, arrival)

  useLayoutEffect(() => {
    setActiveEdit(dirty ? 'Package setup' : null)
    return () => setActiveEdit(null)
  }, [dirty, setActiveEdit])
  useLayoutEffect(() => {
    if (saved && !activeEdit) {
      setSaved(null)
      if (selectedId === 'new') return creationReturn.reveal('packages', saved)
      void Promise.resolve(onNavigate(`packages/${saved.id}`, { replace: true, preserveNotification: true })).then(() => onSaved?.())
    }
  }, [activeEdit, onNavigate, onSaved, saved, selectedId, creationReturn])

  const save = async (nextStatus, form) => {
    if (pending.current || readOnly || (editing && unchanged) || conflict.needsRead()) return
    const values = original?.draft ?? (editing ? draft : draftFor(current))
    const comparison = editing ? conflict.currentFor(reviewed?.version, selected) : conflict.latest && current
    const status = original?.draft.status ?? nextStatus ?? comparison?.status ?? reviewed?.status ?? 'active'
    const expectedVersion = original?.expectedVersion ?? (editing ? comparison?.version ?? reviewed?.version : current?.version)
    const nextErrors = original ? {} : validate(values, policy)
    setErrors(nextErrors)
    const first = Object.keys(nextErrors)[0]
    if (first) {
      form?.elements.namedItem(first)?.focus()
      return
    }
    pending.current = true
    const input = { id: current?.id, expectedVersion, ...(nextStatus && { statusOnly: true }), draft: { ...values, total: Number(values.total), validityDays: Number(values.validityDays), status } }
    try {
      const action = nextStatus ? (status === 'active' ? 'Reactivate Package' : 'Deactivate Package') : current ? 'Save Package' : 'Create Package'
      await confirm({ title: `${action}?`,
        detail: comparison && <ConflictReview fields={[
          ['Package name', comparison.name, values.name],
          ['Session count', comparison.total, Number(values.total)],
          ['Validity in days', comparison.validityDays, Number(values.validityDays)],
          ['Status', comparison.status === 'active' ? 'Active' : 'Inactive', status === 'active' ? 'Active' : 'Inactive'],
        ]} />,
        message: `${action} “${values.name.trim()}” with ${quantity(values.total, 'session')} over ${quantity(values.validityDays, 'day')}${comparison && !nextStatus ? ` as ${status === 'active' ? 'Active' : 'Inactive'}` : ''} without changing existing purchases?`,
        confirmLabel: action, deactivation: nextStatus === 'inactive' }, async () => {
        setBusy(true)
        const result = await onSave(original ? { ...original, retryOnly: true } : input)
        conflict.reset(); setInterrupted(null); setEditing(false); setSaved(result)
      })
    } catch (error) {
      setBusy(false)
      if (await conflict.rejected(error, expectedVersion)) setInterrupted(null)
      else if (error.code === 'APPROVAL_PENDING') { setEditing(false); setApprovalSubmitted(true) }
      else {
        setInterrupted(error.commandPending ? original ?? input : null)
        setErrors({ form: error.message })
      }
    }
    finally { pending.current = false; setBusy(false) }
  }

  if (createUnavailable) return <UnavailablePage message="This workflow is not available yet." />
  if (approvalSubmitted) return <Panel><p role="status">Submitted for Owner approval. No changes have been applied.</p><button data-action-size="creation" type="button" className="text-action" onClick={() => onNavigate('messages')}>View Requests</button><button data-action-size="creation" type="button" className="text-action" onClick={onBack}>Back to Packages</button></Panel>
  return <div className="package-setup">
    {selectedId && <div className="page-head"><div><h1>{selectedId === 'new' ? 'New Package' : current?.name ?? 'Packages'}</h1></div></div>}
    {remote?.error && <FailureFeedback error={remote.error} onRecover={remote.retry} reading retained />}
    {detailUnavailable ? <Panel>{remote?.pending
      ? <PackageDetails readOnly={readOnly} /> : <p>Package unavailable.</p>}</Panel>
      : editing ? <Panel className="editing-section create-card catalogue-add">
        <div className="section-head onboarding-step-head"><h2><svg aria-hidden="true" viewBox="0 0 24 24" width="19" height="19" stroke="currentColor" fill="none" strokeWidth="1.7" strokeLinejoin="round"><path d="M3 7l9-5 9 5v10l-9 5-9-5ZM3 7l9 5 9-5M12 12v10M7.5 4.5l9 5"/></svg>Package Details</h2></div>
        <form autoComplete="off" className="package-form" onSubmit={event => { event.preventDefault(); void save(undefined, event.currentTarget) }} noValidate>
          <fieldset disabled={readOnly || busy || Boolean(original)} className="package-fields">
            <label className="package-required"><span>Package name <span aria-hidden="true">*</span></span><input autoComplete="off" name="name" aria-label="Package name" required value={draft.name} aria-invalid={Boolean(errors.name)} onChange={event => patch('name', event.target.value)} />{errors.name && <small>{errors.name}</small>}</label>
            <label className="package-required"><span>Session count <span aria-hidden="true">*</span></span><input autoComplete="off" name="total" aria-label="Package session count" type="text" inputMode="numeric" pattern="[0-9]*" required value={draft.total} aria-invalid={Boolean(errors.total)} aria-describedby={errors.total ? 'package-count-error' : undefined} onChange={event => patch('total', event.target.value)} />{errors.total && <small id="package-count-error">{errors.total}</small>}</label>
            <label className="package-required"><span>Validity (days) <span aria-hidden="true">*</span></span><input autoComplete="off" name="validityDays" aria-label="Package validity in days" type="text" inputMode="numeric" pattern="[0-9]*" required value={draft.validityDays} aria-invalid={Boolean(errors.validityDays)} onChange={event => patch('validityDays', event.target.value)} />{errors.validityDays && <small>{errors.validityDays}</small>}</label>
          </fieldset>
          <div className="inline-actions"><button data-action-size="creation" type="button" className="onboarding-button" disabled={busy} onClick={() => current ? setEditing(false) : onBack()}>Cancel</button>{(!readOnly || busy) && <button data-action-size="creation" className="onboarding-button primary" type="submit" disabled={unchanged || busy} aria-busy={busy} aria-label={current ? 'Save Package' : 'Create Package'}>{current ? busy ? <BusyLabel>Save</BusyLabel> : 'Save' : <CreateLabel busy={busy} />}</button>}</div>
          {errors.form && <FailureFeedback error={errors.form} />}
        </form>
      </Panel> : current ? <Panel>
        <PackageDetails interrupted={original} current={current} readOnly={readOnly && !busy} busy={busy} onEdit={() => {
          conflict.reset(); setSaved(null); setErrors({}); setReviewed(current)
          setDraft(draftFor(original?.draft ?? current))
          setEditing(true)
        }} onStatus={() => void save(current.status === 'active' ? 'inactive' : 'active')} />
        {errors.form && <FailureFeedback error={errors.form} />}
      </Panel> : <RecordPanel icon="packages" title="Packages" count={pagination.total} unit="package" pending={remote?.pending}
        action={!readOnly && <LifecycleAction add label="Add Package" onClick={() => onNavigate('packages/new')} />}>
        {!remote?.pending && !remote?.error && !records.length && <p className="empty">No packages yet.</p>}
        <div className="package-list" aria-label="Package list">{remote?.pending && <div className="package-row"><div><strong><LoadingIndicator label="Loading package name…" /></strong><span><LoadingIndicator label="Loading package terms…" /></span></div><PackageStatus /><RecordLink disabled aria-label="View package" /></div>}{pagination.items.map(item => <RecordRow recordId={item.id} className="package-row" key={item.id} onOpen={() => onNavigate(`packages/${item.id}`)}>
        <div><strong>{item.name}</strong><span>{item.total}{` ${countUnit(item.total, 'session')} · `}{item.validityDays}{` ${countUnit(item.validityDays, 'day')}`}</span></div><PackageStatus item={item} /><RecordLink aria-label={`View package ${item.name}`} onClick={() => onNavigate(`packages/${item.id}`)} />
      </RecordRow>)}</div><PaginationControls {...pagination} onPage={pagination.setPage} /></RecordPanel>}
  </div>
}

function PackageStatus({ item }) {
  if (!item) return <StatusBadge><LoadingIndicator label="Loading package status…" /></StatusBadge>
  const active = item.status === 'active'
  return <StatusBadge tone={active ? 'green' : 'neutral'}>{active ? 'Active' : 'Inactive'}</StatusBadge>
}

function PackageDetails({ interrupted, current, readOnly, busy, onEdit, onStatus }) {
  const statusChange = interrupted?.statusOnly && interrupted.draft.status !== current?.status
  const inactive = current?.status === 'inactive'
  return <>
    <div className="section-head">
      <div className="heading-with-status"><h2>Package details</h2>
        <PackageStatus item={current} />
      </div>
      {!readOnly && <button type="button" data-action-size="edit" className="text-action" aria-label="Edit Package" disabled={!current || busy || Boolean(interrupted?.statusOnly)} onClick={onEdit}>Edit</button>}
    </div>
    <div className="package-terms">
      <dl className="package-details">
        <div><dt>Sessions</dt><dd>{current ? current.total : <LoadingIndicator label="Loading package sessions…" />}</dd></div>
        <div><dt>Validity</dt><dd>{current ? quantity(current.validityDays, 'day') : <LoadingIndicator label="Loading package validity…" />}</dd></div>
      </dl>
      {!readOnly && !current && <span className="action-icon" aria-hidden="true" />}
      {!readOnly && current && !inactive && <LifecycleAction label="Deactivate Package" disabled={busy || Boolean(interrupted && !statusChange)} onClick={onStatus} />}
    </div>
    {!readOnly && inactive && <button type="button" data-action-size="package" className="onboarding-button" disabled={busy || Boolean(interrupted && !statusChange)} onClick={onStatus}>Reactivate Package</button>}
  </>
}
