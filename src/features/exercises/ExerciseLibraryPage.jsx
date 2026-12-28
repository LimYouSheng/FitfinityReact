import { hasChanges } from '../../app/edits.js'
import { unsavedEdits } from '../../app/rejectedReview.js'
import useStatusReceipt from '../../hooks/useStatusReceipt.js'
import useConflictReview from '../../hooks/useConflictReview.js'
import ConflictReview from '../../components/ConflictReview.jsx'
import SearchInput from '../../components/SearchInput.jsx'
import CreateLabel from '../../components/CreateLabel.jsx'
import { useCreatedList, useCreationReturn } from '../../hooks/useCreationReturn.js'
import RecordPanel from '../../components/RecordPanel.jsx'
import useResourcePage from '../../hooks/useResourcePage.js'
import { catalogueQuery, catalogueKey } from '../../services/apiPortalCatalogue.js'
import usePendingResource from '../../hooks/usePendingResource.js'
import { ConfirmingWrite } from '../../components/BusyLabel.jsx'
import SavingLabel from '../../components/SavingLabel.jsx'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import LifecycleAction from '../../components/LifecycleAction.jsx'
import ExerciseHeading from './ExerciseHeading.jsx'
import ExerciseTable from './ExerciseTable.jsx'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import { managesOperations } from '../../app/permissions.js'
import SelectField from '../../components/SelectField.jsx'
import usePageState from '../../hooks/usePageState.js'
import { useContext, useLayoutEffect, useEffect, useMemo, useRef, useState } from 'react'
import Panel from '../../components/Panel.jsx'
import StatusBadge from '../../components/StatusBadge.jsx'
import PaginationControls from '../../components/PaginationControls.jsx'
import usePagination from '../../hooks/usePagination.js'
import { useActionConfirmation } from '../../components/ActionConfirmationProvider.jsx'
import { useEditGuard } from '../../components/EditGuardProvider.jsx'
import { EXERCISE_EDIT_LABEL, EXERCISE_MEDIA_TYPES, exerciseDraftErrors, exerciseMediaError, filterExerciseCatalog } from '../../app/exerciseCatalog.js'
import ExerciseLibraryMedia from './ExerciseLibraryMedia.jsx'

const draftFor = (exercise, categories) => ({ name: exercise?.name ?? '', category: exercise?.category ?? categories[0] ?? '', description: exercise?.description ?? '', status: exercise?.status ?? 'active' })


function attachmentReview(saved, replacement) {
  if (replacement && saved?.name === replacement.name) {
    // Equal names (and even equal lengths) do not identify the same upload.
    return ['Attachment', `${saved.name} (${saved.size} bytes)`, `Replace with ${replacement.name} (${replacement.size} bytes)`]
  }
  return ['Attachment', saved?.name, replacement?.name]
}

function ExerciseDetail({ retained, onStale, readOnly, exercise, exercises, categories, creating, cataloguePending, checking, onLoadMedia, onSave, onBack, apiRecovery }) {
  const conflict = useConflictReview('exercise', exercise?.id, onStale)
  const confirm = useActionConfirmation(JSON.stringify([exercise?.id, exercise?.version, exercise?.status, creating]), checking, {
    onRetired: conflict.onRetired,
    revision: exercise?.version, message: exercise && unsavedEdits('The exercise changed'),
  })
  const [editing, setEditing] = useState(creating || Boolean(retained && !retained.statusOnly))
  const { activeEdit, setActiveEdit } = useEditGuard(editing && !readOnly)
  const [draft, setDraft] = useState(() => retained?.draft ?? draftFor(exercise, categories))
  const [file, setFile] = useState(retained?.mediaFile ?? null)
  const [mediaError, setMediaError] = useState('')
  const [removeMedia, setRemoveMedia] = useState(retained?.removeMedia ?? false)
  const [errors, setErrors] = useState({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const confirming = useContext(ConfirmingWrite)
  const [uncertain, setUncertain] = useState(Boolean(retained))
  const closeEditor = () => {
    setEditing(false)
    if (!uncertain) { setFile(null); setRemoveMedia(false) }
    setMediaError('')
    setErrors({})
  }
  const [reviewed, setReviewed] = useState(exercise)
  const original = useRef(retained ?? null)
  useStatusReceipt('exercises', exercise, uncertain && !editing && !busy && !readOnly ? retained : null, () => {
    setUncertain(false)
    setError('')
  })
  const [approvalSubmitted, setApprovalSubmitted] = useState(false)
  const creationReturn = useCreationReturn()
  const [created, setCreated] = useState(null)
  const pending = useRef(false), navigated = useRef(false), fileInput = useRef(null)
  const dirty = hasChanges(draftFor(reviewed, categories), draft) || Boolean(file) || removeMedia
  const unchanged = !creating && !dirty && !uncertain
  useLayoutEffect(() => {
    setActiveEdit(editing && dirty ? EXERCISE_EDIT_LABEL : null)
    return () => setActiveEdit(null)
  }, [dirty, editing, setActiveEdit])
  useEffect(() => {
    if (!editing && !created) setDraft(draftFor(exercise, categories))
  }, [categories, created, editing, exercise])
  useLayoutEffect(() => {
    if (!created || activeEdit || navigated.current) return
    navigated.current = true
    creationReturn.reveal('exercises', created)
  }, [activeEdit, created, creationReturn])
  useEffect(() => {
    if (creating && !cataloguePending && categories.length && !reviewed) {
      setReviewed({ category: draft.category || categories[0] })
      setDraft(current => current.category ? current : { ...current, category: categories[0] })
    }
  }, [creating, cataloguePending, categories, reviewed, draft.category])
  const patch = (field, value) => {
    const next = { ...draft, [field]: value }
    setDraft(next)
    if (errors[field]) setErrors({ ...errors, [field]: exerciseDraftErrors(next, exercises, exercise?.id, categories)[field] })
    setError('')
  }

  const persist = async (nextDraft, statusOnly = false, form) => {
    if (readOnly || pending.current || (!statusOnly && unchanged) || conflict.needsRead()) return
    const current = statusOnly ? conflict.latest && exercise : conflict.currentFor(reviewed?.version, exercise)
    const validation = exerciseDraftErrors(nextDraft, exercises, exercise?.id, categories)
    setErrors(validation)
    // Reject the picker result without invalidating the attachment still in use.
    const validAttachment = file || (!removeMedia && exercise?.media)
    const first = Object.keys(validation)[0] || (!statusOnly && mediaError && !validAttachment && 'file')
    if (!uncertain && first) {
      form?.elements.namedItem(first)?.focus()
      return
    }
    // Keep the opener focusable until the confirmation actually starts saving.
    pending.current = true; setError('')
    try {
      const action = statusOnly ? nextDraft.status === 'active' ? 'Reactivate Exercise' : 'Deactivate Exercise' : creating ? 'Create Exercise' : 'Save Exercise'
      const commit = async () => {
        setBusy(true)
        const options = uncertain ? original.current : { id: exercise?.id, expectedVersion: (statusOnly ? exercise : current ?? reviewed)?.version,
          ...(statusOnly && { statusOnly }), draft: current && !statusOnly ? { ...nextDraft, status: current.status } : nextDraft,
          mediaFile: statusOnly ? null : file, removeMedia: statusOnly ? false : removeMedia }
        original.current = options
        const saved = await onSave(uncertain ? { ...options, retryOnly: true } : options)
        conflict.reset(); setUncertain(false)
        setEditing(false); setFile(null); setMediaError(''); setRemoveMedia(false); setActiveEdit(null)
        if (creating) setCreated(saved)
      }
      if (uncertain) await commit()
      else await confirm({ title: `${action}?`,
        detail: current && <ConflictReview fields={[
          ['Name', current.name, nextDraft.name],
          ['Category', current.category, nextDraft.category],
          ['Description', current.description, nextDraft.description],
          ...(statusOnly ? [['Status', current.status, nextDraft.status]] : []),
          ...(!statusOnly && (file || removeMedia) ? [attachmentReview(current.media, file)] : []),
        ]} />, confirmLabel: action, deactivation: statusOnly && nextDraft.status === 'inactive',
        message: statusOnly && nextDraft.status === 'inactive' ? `Remove “${nextDraft.name.trim()}” from new plans while preserving existing plans?` : `${action} “${nextDraft.name.trim()}” in ${nextDraft.category}?` }, commit)
    } catch (failure) {
      setBusy(false)
      if (failure.code === 'APPROVAL_PENDING') {
        setApprovalSubmitted(true); setEditing(false); setUncertain(false); setFile(null); setActiveEdit(null)
        return
      }
      setUncertain(Boolean(apiRecovery && failure.code !== 'SAVE_SETTLED' && (failure.commandPending ?? (!failure.status || failure.status >= 500))))
      if (!await conflict.rejected(failure, original.current?.expectedVersion)) setError(failure.message || 'The exercise couldn’t be saved.')
    }
    finally { pending.current = false; setBusy(false) }
  }

  if (creating && readOnly && !dirty && !busy && !created && !approvalSubmitted) return <Panel><p>Exercise not found.</p></Panel>
  if (approvalSubmitted) return <Panel><h2>Exercise submitted for approval</h2><p role="status">The Owner will review the entry and attachment. The published library has not changed.</p></Panel>
  if (!editing && !creating) return <Panel>
    <div className="section-head exercise-summary-head">
      <ExerciseHeading name={exercise?.name ?? created?.name} inactive={exercise?.status === 'inactive'} />
      {!readOnly && <button data-action-size="edit" type="button" className="text-action" aria-label="Edit Exercise" disabled={busy || (uncertain && original.current.statusOnly)} onClick={() => { conflict.reset(); setReviewed(exercise); setEditing(true); setDraft(uncertain ? original.current.draft : draftFor(exercise, categories)) }}>Edit</button>}
    </div>
    <dl className="library-summary"><div><dt>Category</dt><dd>{exercise?.category}</dd></div><div><dt>Description</dt><dd>{exercise?.description || '—'}</dd></div><div><dt>Photo / video</dt><dd>{exercise?.media?.name || 'No attachment'}</dd></div></dl>
    <ExerciseLibraryMedia onStale={onStale} onLoad={onLoadMedia} media={exercise?.media} />
    {error && <FailureFeedback error={error} />}
    {(!readOnly || busy) && exercise && (!uncertain || (original.current.statusOnly && original.current.draft.status !== exercise.status)) && <div className="library-lifecycle">
      {exercise.status === 'active'
        ? <LifecycleAction label="Deactivate Exercise" disabled={busy} busy={busy && !confirming} onClick={() => persist({ ...draftFor(exercise, categories), status: 'inactive' }, true)} />
        : <button data-action-size="creation" className="secondary-button" type="button" disabled={busy} aria-busy={busy} aria-label="Reactivate Exercise" onClick={() => persist({ ...draftFor(exercise, categories), status: 'active' }, true)}>{busy ? <SavingLabel>Reactivate</SavingLabel> : 'Reactivate'}</button>}
    </div>}
  </Panel>

  return <Panel>
    <form autoComplete="off" className="library-form" noValidate onSubmit={event => { event.preventDefault(); persist(draft, false, event.currentTarget) }}>
      <fieldset disabled={readOnly || Boolean(created) || busy || uncertain || cataloguePending || (creating && !draft.category)}>
        <div className={`library-field is-required ${errors.name ? 'is-invalid' : ''}`}><label htmlFor="library-name">Exercise name <span aria-hidden="true">*</span></label><input autoComplete="off" id="library-name" name="name" required value={draft.name} aria-invalid={Boolean(errors.name)} aria-describedby={errors.name ? 'library-name-error' : undefined} onChange={event => patch('name', event.target.value)} />{errors.name && <small id="library-name-error">{errors.name}</small>}</div>
        <div className={`library-field is-required ${errors.category ? 'is-invalid' : ''}`}><label htmlFor="library-category">Category <span aria-hidden="true">*</span></label><SelectField id="library-category" name="category" required value={draft.category} aria-invalid={Boolean(errors.category)} onChange={event => patch('category', event.target.value)}>{categories.map(category => <option key={category}>{category}</option>)}</SelectField>{errors.category && <small>{errors.category}</small>}</div>
        <div className="library-field"><label htmlFor="library-description">Description</label><textarea autoComplete="off" id="library-description" name="description" rows={3} aria-invalid={Boolean(errors.description)} value={draft.description} onChange={event => patch('description', event.target.value)} />{errors.description && <small>{errors.description}</small>}</div>
        <div className="library-field"><label htmlFor="library-file">Photo / video</label><input autoComplete="off" id="library-file" name="file" ref={fileInput} type="file" accept={EXERCISE_MEDIA_TYPES.join(',')} onChange={event => {
          const selected = event.target.files?.[0]
          if (!selected) return
          const invalid = exerciseMediaError(selected)
          if (invalid) { setMediaError(invalid); event.target.value = ''; return }
          setFile(selected); setRemoveMedia(false); setMediaError('')
        }} /><small>JPG, PNG, WebP, MP4, WebM or MOV · up to 50 MB.</small>
          {mediaError && <FailureFeedback error={mediaError} />}
          {(file || mediaError || (!removeMedia && exercise?.media)) && <div className="library-attachment"><span>{file?.name || (!removeMedia && exercise?.media?.name)}</span><button data-action-size="creation" type="button" className="secondary-button" onClick={() => { setFile(null); setMediaError(''); setRemoveMedia(Boolean(exercise?.media)); if (fileInput.current) fileInput.current.value = '' }} aria-label="Remove Attachment">Remove</button></div>}
        </div>
        <ExerciseLibraryMedia onStale={onStale} onLoad={onLoadMedia} file={file} media={removeMedia ? null : exercise?.media} />
      </fieldset>
      <div className="library-form-actions"><button data-action-size="creation" className="secondary-button" type="button" disabled={busy || Boolean(created)} onClick={() => {
          if (creating) onBack()
          else { closeEditor(); setError('') }
        }}>Cancel</button>{(!readOnly || busy) && <button data-action-size="creation" className="primary-button" type="submit" aria-label={creating ? "Create Exercise" : "Save Exercise"} aria-busy={busy} disabled={Boolean(created) || busy || cataloguePending || (creating ? !draft.category : unchanged)}>{creating ? <CreateLabel busy={busy} /> : busy ? <SavingLabel>Save Exercise</SavingLabel> : 'Save Exercise'}</button>}</div>
      {error && <FailureFeedback error={error} />}
    </form>
  </Panel>
}

function OwnerExerciseLibrary({ readCurrent, retained, readOnly, exercises, categories, detailId, readPage, revision, onNavigate, onBack, onLoadMedia, onSave, apiRecovery }) {
  const legacyPending = usePendingResource('library')
  const { activeEdit } = useEditGuard()
  const [query, setQuery] = usePageState('ExerciseLibraryPage.query', ''), [category, setCategory] = usePageState('ExerciseLibraryPage.category', ''), [status, setStatus] = usePageState('ExerciseLibraryPage.status', 'active')
  const arrival = useCreatedList('exercises')
  const remote = useResourcePage({ created: arrival, resource: 'exercises', ...(detailId && detailId !== 'new' ? { subject: detailId } : { query, category, status }) }, `${detailId ?? ''}|${query}|${category}|${status}`, readPage, revision, catalogueQuery, catalogueKey, 0, Boolean(detailId))
  const pending = remote ? remote.pending : legacyPending
  const visible = useMemo(() => remote ? remote.items : filterExerciseCatalog(exercises, { query, category, status }), [remote, category, exercises, query, status])
  const pagination = usePagination(visible, `${detailId ?? ''}|${query}|${category}|${status}`, undefined, remote, arrival)
  categories = remote?.categories ?? categories
  const creating = detailId === 'new'
  const [updated, setUpdated] = useState(null)
  const entry = (remote ? remote.items : exercises).find(item => item.id === detailId)
  const selected = !remote && entry && updated?.id === entry.id && updated.version > entry.version ? updated : entry
  const refresh = remote?.revalidateProfile ?? (readCurrent && (async () => {
    const current = await readCurrent(detailId)
    setUpdated(current)
    return current
  }))
  return <div className={`exercise-library-page${activeEdit === EXERCISE_EDIT_LABEL ? ' editing-section' : ''}`}>
    {detailId && <div className="page-head"><div><span className="eyebrow">Management</span><h1>{creating ? 'Add Exercise' : 'Exercise Library'}</h1></div></div>}
    {remote?.error && <FailureFeedback error={remote.error} onRecover={remote.retry} reading retained />}
    {detailId ? creating || selected ? <ExerciseDetail retained={readOnly ? null : retained} onStale={refresh} readOnly={readOnly} apiRecovery={apiRecovery} key={detailId} exercise={selected} exercises={exercises} categories={categories} creating={creating} cataloguePending={pending} checking={remote?.authorityPending} onLoadMedia={onLoadMedia} onSave={onSave} onBack={onBack} /> : <Panel>{pending ? <><div className="section-head exercise-summary-head"><div className="heading-with-status"><h2><LoadingIndicator label="Loading exercise name…" /></h2><StatusBadge><LoadingIndicator label="Loading exercise status…" /></StatusBadge></div>{!readOnly && <button data-action-size="edit" className="text-action" disabled>Edit</button>}</div><dl className="library-summary">{['Category', 'Description', 'Photo / video'].map(label => <div key={label}><dt>{label}</dt><dd><LoadingIndicator label={`Loading ${label.toLowerCase()}…`} /></dd></div>)}</dl></> : <p>Exercise not found.</p>}</Panel>
      : <RecordPanel filters={[query.trim() && 'Search', category, status !== 'active' && (status ? 'Inactive' : 'All statuses')].filter(Boolean)} icon="exercises"  title="Exercise Library" count={pagination.total} unit="exercise" pending={pending}
        action={!readOnly && <button data-action-size="creation" type="button" className="onboarding-button primary" onClick={() => onNavigate('exercises/new')} aria-label="Add Exercise"><span className="new-object">Exercise<svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M3 10H17M10 3V17"/></svg></span></button>}>
        <div className="library-filters"><SearchInput autoComplete="off" type="search" aria-label="Search exercises" limit={180} placeholder="Search exercises" value={query} onQuery={setQuery} /><SelectField aria-label="Exercise category" value={category} onChange={event => setCategory(event.target.value)}><option value="">All categories</option>{categories.map(item => <option key={item}>{item}</option>)}</SelectField><SelectField aria-label="Exercise status" value={status} onChange={event => setStatus(event.target.value)}><option value="active">Active</option><option value="inactive">Inactive</option><option value="">All statuses</option></SelectField>
        </div>
        <ExerciseTable items={pagination.items} pending={pending} onNavigate={onNavigate} />
        {!pending && !remote?.error && !visible.length && <p className="empty">No exercises match your filters.</p>}
        <PaginationControls {...pagination} onPage={pagination.setPage} />
      </RecordPanel>}
  </div>
}
export default function ExerciseLibraryPage(props) {
  if (!managesOperations(props.user)) return <Panel><h1>Exercise Library</h1><p>Exercise library management is available to the owner.</p></Panel>
  return <OwnerExerciseLibrary readOnly={props.user.approvalNeeded?.exerciseLibrary === true} {...props} />
}
