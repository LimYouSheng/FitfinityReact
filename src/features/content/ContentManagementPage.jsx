import useConflictReview from '../../hooks/useConflictReview.js'
import ConflictReview from '../../components/ConflictReview.jsx'
import SearchInput from '../../components/SearchInput.jsx'
import { searchKey } from '../../utils/validation.js'
import BusyLabel from '../../components/BusyLabel.jsx'
import CreateLabel from '../../components/CreateLabel.jsx'
import { useCreatedList, useCreationReturn } from '../../hooks/useCreationReturn.js'
import RecordPanel from '../../components/RecordPanel.jsx'
import useResourcePage from '../../hooks/useResourcePage.js'
import { contentPageQuery, contentPageKey } from '../../services/apiPortalContent.js'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import RecordRow from '../../components/RecordRow.jsx'
import SelectField from '../../components/SelectField.jsx'
import usePageState from '../../hooks/usePageState.js'
import { useLayoutEffect, useEffect, useRef, useState } from 'react'
import Panel from '../../components/Panel.jsx'
import ConfirmDialog from '../../components/ConfirmDialog.jsx'
import PaginationControls from '../../components/PaginationControls.jsx'
import usePagination from '../../hooks/usePagination.js'
import { useEditGuard } from '../../components/EditGuardProvider.jsx'
import { useActionConfirmation } from '../../components/ActionConfirmationProvider.jsx'
import { contentErrors } from '../../app/content.js'

const draftFor = entry => ({ title: entry?.title ?? '', key: entry?.key ?? '', body: entry?.body ?? '', status: entry?.status ?? 'draft' })
const statuses = { draft: 'Draft', ready: 'Ready', archived: 'Archived' }

function PendingContentValue({ loading, label, children }) {
  if (!loading) return children
  return <span className="pending-content-value"><span aria-hidden="true" className="pending-content-control">{children}</span><LoadingIndicator label={`Loading content ${label}…`} /></span>
}

function ContentEditor({ readCurrent, retained, loading = false, entry: loadedEntry, onSave, onNavigate, onBack, guardUncertain }) {
  const creationReturn = useCreationReturn()
  const [entry, setEntry] = useState(() => loadedEntry)
  const conflict = useConflictReview('content', entry?.id, readCurrent, setEntry)
  const current = conflict.latest
  const [draft, setDraft] = useState(() => retained?.draft ?? draftFor(entry))
  const [errors, setErrors] = useState({})
  const [error, setError] = useState('')
  const [preview, setPreview] = useState(false)
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(null)
  const [approvalSubmitted, setApprovalSubmitted] = useState(false)
  const [uncertain, setUncertain] = useState(retained ?? null)
  const pending = useRef(false)
  const { setActiveEdit, activeEdit } = useEditGuard()
  const confirm = useActionConfirmation(JSON.stringify([loadedEntry?.id, loadedEntry?.version, loading]))
  const dirty = !saved && !approvalSubmitted && JSON.stringify(draft) !== JSON.stringify(draftFor(entry))
  useEffect(() => {
    if (!dirty && !busy && !uncertain && !saved && !approvalSubmitted && loadedEntry && loadedEntry.id === entry?.id && loadedEntry.version > entry.version) {
      setEntry(loadedEntry); setDraft(draftFor(loadedEntry))
    }
  }, [loadedEntry, entry, dirty, busy, uncertain, saved, approvalSubmitted])
  useLayoutEffect(() => { setActiveEdit(dirty ? 'Website content' : null); return () => setActiveEdit(null) }, [dirty, setActiveEdit])
  useLayoutEffect(() => { if (saved && !activeEdit) {
    if (entry) onNavigate(`content/${saved.id}`, { replace: true })
    else creationReturn.reveal('content', saved)
  } }, [saved, activeEdit, onNavigate, entry, creationReturn])
  const patch = (field, value) => { setDraft(current => ({ ...current, [field]: value })); setErrors({}); setError('') }
  const submit = async event => {
    event.preventDefault()
    if (loading || pending.current || conflict.needsRead()) return
    const validation = contentErrors(draft); setErrors(validation)
    if (Object.keys(validation).length) {
      const invalid = event.currentTarget.elements.namedItem(Object.keys(validation)[0])
      invalid?.focus()
      invalid?.scrollIntoView?.({ block: 'center' })
      return
    }
    pending.current = true
    try {
      const commit = async () => {
        setBusy(true)
        const options = uncertain ?? { id: entry?.id, expectedVersion: entry?.version, draft: structuredClone(draft) }
        const result = await onSave(uncertain ? { ...options, retryOnly: true } : options)
        conflict.reset(); setSaved(result); setActiveEdit(null)
      }
      if (uncertain) await commit()
      else await confirm({
        detail: current && <ConflictReview fields={[
          ['Title', current.title, draft.title],
          ['Content key', current.key, draft.key],
          ['Content', current.body, draft.body],
          ['Status', statuses[current.status], statuses[draft.status]],
        ]} />,
        title: entry ? 'Save content?' : 'Create Content?', message: `${entry ? 'Save' : 'Create'} “${draft.title.trim()}” as ${statuses[draft.status]}?`, confirmLabel: entry ? 'Save Content' : 'Create Content', busyLabel: entry ? 'Saving' : 'Creating' }, commit)
    } catch (failure) {
      if (failure.code === 'APPROVAL_PENDING') {
        setApprovalSubmitted(true); setUncertain(null); setActiveEdit(null)
        return
      }
      if (guardUncertain && failure.code !== 'SAVE_SETTLED' && (failure.commandPending ?? (!failure.status || failure.status >= 500)) && !['SESSION_CHANGED', 'SESSION_EXPIRED', 'forbidden', 'INVALID_REQUEST'].includes(failure.code)) {
        setUncertain(current => current ?? { id: entry?.id, expectedVersion: entry?.version, draft: structuredClone(draft) })
      } else setUncertain(null)
      if (!await conflict.rejected(failure, uncertain?.expectedVersion ?? entry?.version)) setError(failure.message || 'The content could not be saved.')
    }
    finally { pending.current = false; setBusy(false) }
  }
  if (approvalSubmitted) return <Panel><p role="status">Submitted for Owner approval. No changes have been applied.</p><button data-action-size="message" type="button" className="secondary-button" onClick={() => onNavigate('messages')}>View Requests</button><button data-action-size="form" type="button" className="secondary-button" onClick={onBack} aria-label="Back to Content">Back</button></Panel>
  if (saved) return <Panel><h2>{saved.title}</h2><p>{saved.key} · {statuses[saved.status]}</p><article className="content-preview"><p>{saved.body}</p></article><button data-action-size="edit" type="button" className="text-action" aria-label="Edit Content" onClick={() => { setEntry(saved); setSaved(null); setDraft(draftFor(saved)) }}>Edit</button><button data-action-size="form" type="button" className="secondary-button" onClick={onBack} aria-label="Back to Content">Back</button></Panel>
  return <Panel className={dirty ? 'editing-section' : ''}>
    <form autoComplete="off" className="content-form" onSubmit={submit} noValidate>
      <fieldset disabled={loading || busy || Boolean(uncertain)}>
        <label>Title<PendingContentValue loading={loading} label="title"><input autoComplete="off" aria-label="Content title" name="title" required aria-invalid={Boolean(errors.title)} value={draft.title} onChange={event => patch('title', event.target.value)} /></PendingContentValue>{errors.title && <small role="alert">{errors.title}</small>}</label>
        <label>Content key<PendingContentValue loading={loading} label="key"><input autoComplete="off" aria-label="Content key" name="key" required aria-invalid={Boolean(errors.key)} value={draft.key} onChange={event => patch('key', event.target.value)} /></PendingContentValue>{errors.key && <small role="alert">{errors.key}</small>}</label>
        <label>Content<PendingContentValue loading={loading} label="body"><textarea autoComplete="off" aria-label="Content body" rows={10} name="body" required aria-invalid={Boolean(errors.body)} value={draft.body} onChange={event => patch('body', event.target.value)} /></PendingContentValue>{errors.body && <small role="alert">{errors.body}</small>}</label>
        <label>Status<PendingContentValue loading={loading} label="status"><SelectField aria-label="Content status" value={draft.status} onChange={event => patch('status', event.target.value)}>{Object.entries(statuses).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</SelectField></PendingContentValue></label>
      </fieldset>
      {error && <FailureFeedback error={error} />}
      <div className="inline-actions"><button data-action-size="form" type="button" className="secondary-button" disabled={loading || busy} onClick={onBack}>Cancel</button><button data-action-size="form" type="button" className="secondary-button" disabled={loading || busy} onClick={() => setPreview(true)}>Preview</button><button data-action-size="form" type="submit" className="primary-button" disabled={loading || busy || (!dirty && !uncertain)} aria-busy={busy} aria-label={entry ? 'Save Content' : 'Create Content'}>{entry ? busy ? <BusyLabel>Save</BusyLabel> : 'Save' : <CreateLabel busy={busy} />}</button></div>
    </form>
    <ConfirmDialog open={preview} title="Content preview" hideConfirm cancelLabel="Close Preview" onCancel={() => setPreview(false)}><article className="content-preview"><h2>{draft.title || 'Untitled'}</h2><p>{draft.body}</p></article></ConfirmDialog>
  </Panel>
}

export default function ContentManagementPage({ readCurrent, retained, readOnly = false, loading = false, entries, detailId, readPage, revision, onSave, onNavigate, onBack, guardUncertain = false }) {
  const [query, setQuery] = usePageState('ContentManagementPage.query', '')
  const [status, setStatus] = usePageState('ContentManagementPage.status', '')
  const arrival = useCreatedList('content')
  const remote = useResourcePage({ created: arrival, query, status }, `${query}|${status}`, detailId ? undefined : readPage, revision, contentPageQuery, contentPageKey)
  loading = loading || Boolean(remote?.pending)
  const term = searchKey(query)
  const visible = remote ? remote.items : entries.filter(entry => (!status || entry.status === status) && searchKey(`${entry.title} ${entry.key} ${entry.body}`).includes(term))
  const pagination = usePagination(visible, `${query}|${status}`, undefined, remote, arrival, loading)
  const entry = entries.find(item => item.id === detailId)
  return <>{detailId && <div className="page-head"><h1>Content Management</h1></div>}
    {readOnly && detailId && !loading ? <Panel>{entry ? <><h2>{entry.title}</h2>
      <p>{entry.key} · {statuses[entry.status]}</p><article className="content-preview"><p>{entry.body}</p></article>
    </> : <p>Content unavailable.</p>}</Panel> : loading && detailId ? <ContentEditor key="loading" loading onBack={onBack} onNavigate={onNavigate} /> : detailId ? detailId === 'new' || entry ? <ContentEditor key={detailId} entry={entry} readCurrent={readCurrent} retained={(retained?.id ?? 'new') === detailId ? retained : null} onSave={onSave} onNavigate={onNavigate} onBack={onBack} guardUncertain={guardUncertain} /> : <Panel><p>This content entry is unavailable.</p><button data-action-size="form" type="button" onClick={onBack} className="secondary-button" aria-label="Back to Content">Back</button></Panel> : <RecordPanel filters={[query.trim() && 'Search', status && 'Status'].filter(Boolean)} icon="content" title="Content Management" count={pagination.total} unit="item" pending={loading}
        action={!readOnly && <button data-action-size="creation" type="button" className="primary-button" onClick={() => onNavigate('content/new')} aria-label="Add Content"><span className="new-object">Content<svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M3 10H17M10 3V17"/></svg></span></button>}>
      <div className="content-filters"><SearchInput autoComplete="off" type="search" aria-label="Search content" limit={180} value={query} onQuery={setQuery} placeholder="Search content" /><SelectField aria-label="Filter content status" value={status} onChange={event => setStatus(event.target.value)}><option value="">All statuses</option>{Object.entries(statuses).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</SelectField></div>
      {remote?.error && <FailureFeedback error={remote.error} onRecover={remote.retry} reading retained />}
      <div className="content-list">{pagination.items.map(item => <RecordRow recordId={item.id} as="article" key={item.id} onOpen={() => onNavigate(`content/${item.id}`)}><div><strong>{item.title}</strong><small>{item.key} · {statuses[item.status]}</small></div><button data-action-size="edit" type="button" className="secondary-button" aria-label={`${readOnly ? 'View' : 'Edit'} ${item.title}`} onClick={() => onNavigate(`content/${item.id}`)}>{readOnly ? 'View' : 'Edit'}</button></RecordRow>)}{loading && <article className="record-row"><div><strong><LoadingIndicator label="Loading content title…" /></strong><small><LoadingIndicator label="Loading content key and status…" /></small></div><button data-action-size="edit" className="secondary-button" disabled>Edit</button></article>}{!loading && !remote?.error && !visible.length && <p className="empty">No matching content.</p>}</div>
      <PaginationControls {...pagination} onPage={pagination.setPage} />
    </RecordPanel>}
  </>
}
