import useResourcePage from '../../hooks/useResourcePage.js'
import { catalogueQuery, catalogueKey } from '../../services/apiPortalCatalogue.js'
import usePendingResource from '../../hooks/usePendingResource.js'
import SavingLabel from '../../components/SavingLabel.jsx'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import RecordRow from '../../components/RecordRow.jsx'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import { managesOperations } from '../../app/permissions.js'
import SelectField from '../../components/SelectField.jsx'
import usePageState from '../../hooks/usePageState.js'
import { useEffect, useMemo, useRef, useState } from 'react'
import Panel from '../../components/Panel.jsx'
import StatusBadge from '../../components/StatusBadge.jsx'
import PaginationControls from '../../components/PaginationControls.jsx'
import usePagination from '../../hooks/usePagination.js'
import { useActionConfirmation } from '../../components/ActionConfirmationProvider.jsx'
import { useEditGuard } from '../../components/EditGuardProvider.jsx'
import { EXERCISE_EDIT_LABEL, EXERCISE_MEDIA_TYPES, exerciseDraftErrors, exerciseMediaError, filterExerciseCatalog } from '../../app/exerciseCatalog.js'
import ExerciseLibraryMedia from './ExerciseLibraryMedia.jsx'

const draftFor = (exercise, categories) => ({ name: exercise?.name ?? '', category: exercise?.category ?? categories[0] ?? '', description: exercise?.description ?? '', status: exercise?.status ?? 'active' })
const mediaLabel = media => media ? media.type.startsWith('image/') ? 'Photo' : 'Video' : '—'

function ExerciseDetail({ exercise, exercises, categories, creating, cataloguePending, onLoadMedia, onSave, onNavigate, onBack, apiRecovery }) {
  const confirm = useActionConfirmation()
  const { activeEdit, setActiveEdit } = useEditGuard()
  const [editing, setEditing] = useState(creating)
  const [draft, setDraft] = useState(() => draftFor(exercise, categories))
  const [file, setFile] = useState(null)
  const [mediaError, setMediaError] = useState('')
  const [removeMedia, setRemoveMedia] = useState(false)
  const [errors, setErrors] = useState({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [uncertain, setUncertain] = useState(false)
  const reviewed = useRef(exercise)
  const original = useRef(null)
  const [approvalSubmitted, setApprovalSubmitted] = useState(false)
  const [created, setCreated] = useState(null)
  const pending = useRef(false), navigated = useRef(false), fileInput = useRef(null)
  const dirty = JSON.stringify(draft) !== JSON.stringify(draftFor(exercise, categories)) || Boolean(file) || removeMedia
  useEffect(() => {
    setActiveEdit(editing && dirty ? EXERCISE_EDIT_LABEL : null)
    return () => setActiveEdit(null)
  }, [dirty, editing, setActiveEdit])
  useEffect(() => {
    if (!editing && !created) setDraft(draftFor(exercise, categories))
  }, [categories, created, editing, exercise])
  useEffect(() => {
    if (!created || activeEdit || navigated.current) return
    navigated.current = true
    onNavigate(`exercises/${created.id}`, { replace: true, preserveNotification: true })
  }, [activeEdit, created, onNavigate])
  useEffect(() => {
    if (creating && !cataloguePending && categories.length) setDraft(current => current.category ? current : { ...current, category: categories[0] })
  }, [creating, cataloguePending, categories])
  const patch = update => { setDraft(current => ({ ...current, ...update })); setErrors({}); setError('') }

  const persist = async (nextDraft, statusOnly = false) => {
    if (pending.current) return
    const validation = exerciseDraftErrors(nextDraft, exercises, exercise?.id, categories)
    setErrors(validation)
    if (!uncertain && (Object.keys(validation).length || (!statusOnly && mediaError))) return
    pending.current = true; setBusy(true); setError('')
    try {
      const action = statusOnly ? nextDraft.status === 'active' ? 'Reactivate Exercise' : 'Deactivate Exercise' : creating ? 'Create Exercise' : 'Save Exercise'
      if (!uncertain && !await confirm({ title: `${action}?`, confirmLabel: action,
        message: `${nextDraft.name.trim()} · ${nextDraft.category}. ${statusOnly && nextDraft.status === 'inactive' ? 'This removes the exercise from new session selections. Saved plans keep their existing details.' : 'Save this library entry and create a related Message.'}` })) return
      const options = uncertain ? original.current : { id: exercise?.id, expectedVersion: (statusOnly ? exercise : reviewed.current)?.version, draft: nextDraft,
        mediaFile: statusOnly ? null : file, removeMedia: statusOnly ? false : removeMedia }
      original.current = options
      const saved = await onSave(options)
      setUncertain(false)
      setEditing(false); setFile(null); setMediaError(''); setRemoveMedia(false); setActiveEdit(null)
      if (creating) setCreated(saved)
    } catch (failure) {
      if (failure.code === 'APPROVAL_PENDING') {
        setApprovalSubmitted(true); setEditing(false); setUncertain(false); setFile(null); setActiveEdit(null)
        return
      }
      setUncertain(Boolean(apiRecovery && (!failure.status || failure.status >= 500)))
      setError(failure.message || 'Could not save the exercise. Try again.')
    }
    finally { pending.current = false; setBusy(false) }
  }

  if (approvalSubmitted) return <Panel><h2>Exercise submitted for approval</h2><p role="status">The Owner will review the entry and attachment. The published library has not changed.</p><button data-action-size="creation" type="button" onClick={onBack} className="secondary-button">Back to Library</button></Panel>
  if (!editing && !creating) return <Panel>
    <div className="section-head exercise-summary-head"><div className="heading-with-status"><h2>{exercise?.name ?? created?.name}</h2><StatusBadge tone={exercise?.status === 'inactive' ? 'neutral' : 'green'}>{exercise?.status === 'inactive' ? 'Inactive' : 'Active'}</StatusBadge></div>
      <button data-action-size="edit" type="button" className="text-action" aria-label="Edit Exercise" disabled={busy || uncertain} onClick={() => { reviewed.current = exercise; setEditing(true); setDraft(draftFor(exercise, categories)) }}>Edit</button>
    </div>
    <dl className="library-summary"><div><dt>Category</dt><dd>{exercise?.category}</dd></div><div><dt>Description</dt><dd>{exercise?.description || '—'}</dd></div><div><dt>Photo / video</dt><dd>{exercise?.media?.name || 'No attachment'}</dd></div></dl>
    <ExerciseLibraryMedia onLoad={onLoadMedia} media={exercise?.media} />
    {error && <FailureFeedback error={error} />}
    {uncertain && <button data-action-size="creation" disabled={busy} onClick={() => persist(draft)} aria-label="Check original exercise save" className="secondary-button">Check Save</button>}
    {exercise && <div className="library-lifecycle"><button data-action-size="creation" className="secondary-button" type="button" disabled={busy || uncertain} onClick={() => persist({ ...draftFor(exercise, categories), status: exercise.status === 'active' ? 'inactive' : 'active' }, true)} aria-label={exercise.status === 'active' ? 'Deactivate Exercise' : 'Reactivate Exercise'}>{exercise.status === 'active' ? "Deactivate" : "Reactivate"}</button></div>}
  </Panel>

  return <Panel>
    <form autoComplete="off" className="library-form" noValidate onSubmit={event => { event.preventDefault(); persist(draft) }}>
      <fieldset disabled={Boolean(created) || busy || uncertain || cataloguePending || (creating && !draft.category)}>
        <div className={`library-field is-required ${errors.name ? 'is-invalid' : ''}`}><label htmlFor="library-name">Exercise name <span aria-hidden="true">*</span></label><input autoComplete="off" id="library-name" required maxLength={180} value={draft.name} aria-invalid={Boolean(errors.name)} aria-describedby={errors.name ? 'library-name-error' : undefined} onChange={event => patch({ name: event.target.value })} />{errors.name && <small id="library-name-error">{errors.name}</small>}</div>
        <div className={`library-field is-required ${errors.category ? 'is-invalid' : ''}`}><label htmlFor="library-category">Category <span aria-hidden="true">*</span></label><SelectField id="library-category" required value={draft.category} aria-invalid={Boolean(errors.category)} onChange={event => patch({ category: event.target.value })}>{categories.map(category => <option key={category}>{category}</option>)}</SelectField>{errors.category && <small>{errors.category}</small>}</div>
        <div className="library-field"><label htmlFor="library-description">Description</label><textarea autoComplete="off" id="library-description" rows={3} maxLength={2000} value={draft.description} onChange={event => patch({ description: event.target.value })} />{errors.description && <small>{errors.description}</small>}</div>
        <div className="library-field"><label htmlFor="library-file">Photo / video</label><input autoComplete="off" id="library-file" ref={fileInput} type="file" accept={EXERCISE_MEDIA_TYPES.join(',')} onChange={event => {
          const selected = event.target.files?.[0]
          if (!selected) return
          const invalid = exerciseMediaError(selected)
          if (invalid) { setMediaError(invalid); event.target.value = ''; return }
          setFile(selected); setRemoveMedia(false); setMediaError('')
        }} /><small>JPG, PNG, WebP, MP4, WebM or MOV · up to 50 MB.</small>
          {mediaError && <FailureFeedback error={mediaError} />}
          {(file || mediaError || (!removeMedia && exercise?.media)) && <div className="library-attachment"><span>{file?.name || (!removeMedia && exercise?.media?.name)}</span><button data-action-size="creation" type="button" className="secondary-button" onClick={() => { setFile(null); setMediaError(''); setRemoveMedia(Boolean(exercise?.media)); if (fileInput.current) fileInput.current.value = '' }} aria-label="Remove Attachment">Remove</button></div>}
        </div>
        <ExerciseLibraryMedia onLoad={onLoadMedia} file={file} media={removeMedia ? null : exercise?.media} />
        <div className="library-form-actions"><button data-action-size="creation" className="secondary-button" type="button" onClick={() => {
          if (creating) onBack()
          else { setEditing(false); setFile(null); setMediaError(''); setRemoveMedia(false); setErrors({}); setError('') }
        }}>Cancel</button><button data-action-size="creation" className="primary-button" type="submit" disabled={!creating && !dirty}>{busy ? <SavingLabel /> : creating ? 'Create Exercise' : 'Save Exercise'}</button></div>
      </fieldset>
      {uncertain && <button data-action-size="creation" type="button" disabled={busy} onClick={() => persist(draft)} aria-label="Check original exercise save" className="secondary-button">Check Save</button>}
      {error && <FailureFeedback error={error} />}
    </form>
  </Panel>
}

function OwnerExerciseLibrary({ exercises, categories, detailId, readPage, revision, onNavigate, onBack, onLoadMedia, onSave, apiRecovery }) {
  const legacyPending = usePendingResource('library')
  const { activeEdit } = useEditGuard()
  const [query, setQuery] = usePageState('ExerciseLibraryPage.query', ''), [category, setCategory] = usePageState('ExerciseLibraryPage.category', ''), [status, setStatus] = usePageState('ExerciseLibraryPage.status', 'active')
  const remote = useResourcePage({ resource: 'exercises', ...(detailId && detailId !== 'new' ? { subject: detailId } : { query, category, status }) }, `${detailId ?? ''}|${query}|${category}|${status}`, readPage, revision, catalogueQuery, catalogueKey)
  const pending = remote ? remote.pending : legacyPending
  const visible = useMemo(() => remote ? remote.items : filterExerciseCatalog(exercises, { query, category, status }), [remote, category, exercises, query, status])
  const pagination = usePagination(visible, `${detailId ?? ''}|${query}|${category}|${status}`, undefined, remote)
  categories = remote?.categories ?? categories
  const creating = detailId === 'new'
  const selected = (remote ? remote.items : exercises).find(item => item.id === detailId)
  return <div className={`exercise-library-page${activeEdit === EXERCISE_EDIT_LABEL ? ' editing-section' : ''}`}>
    <div className={detailId ? 'page-head' : 'page-head directory-page-head'}><div><span className="eyebrow">Operations</span><h1>{creating ? 'Add Exercise' : 'Exercise Library'}</h1></div>{detailId
      ? <button data-action-size="creation" type="button" className="secondary-button" onClick={onBack} aria-label="Back to Exercise Library">Back to Library</button>
      : <button data-action-size="creation" type="button" className="onboarding-button primary" onClick={() => onNavigate('exercises/new')}>Add Exercise</button>}</div>
    {remote?.error && <FailureFeedback error={remote.error} onRecover={remote.retry} reading retained />}
    {detailId ? creating || selected ? <ExerciseDetail apiRecovery={apiRecovery} key={detailId} exercise={selected} exercises={exercises} categories={categories} creating={creating} cataloguePending={pending} onLoadMedia={onLoadMedia} onSave={onSave} onNavigate={onNavigate} onBack={onBack} /> : <Panel>{pending ? <><div className="section-head"><h2><LoadingIndicator label="Loading exercise name…" /></h2><button data-action-size="edit" className="text-action" disabled>Edit</button></div><dl className="library-summary">{['Category', 'Description', 'Photo / video'].map(label => <div key={label}><dt>{label}</dt><dd><LoadingIndicator label={`Loading ${label.toLowerCase()}…`} /></dd></div>)}</dl></> : <p>Exercise not found.</p>}</Panel>
      : <Panel>
        <div className="library-filters"><input autoComplete="off" type="search" aria-label="Search exercises" placeholder="Search exercises" value={query} onChange={event => setQuery(event.target.value)} /><SelectField aria-label="Exercise category" value={category} onChange={event => setCategory(event.target.value)}><option value="">All categories</option>{categories.map(item => <option key={item}>{item}</option>)}</SelectField><SelectField aria-label="Exercise status" value={status} onChange={event => setStatus(event.target.value)}><option value="active">Active</option><option value="inactive">Inactive</option><option value="">All statuses</option></SelectField></div>
        <p className="library-count">{pending ? <LoadingIndicator label="Loading exercise count…" /> : `${remote?.total ?? visible.length} exercises`}</p>
        <div className="library-table" role="table" aria-label="Exercise library">
          <div className="library-grid library-table-head" role="row"><span role="columnheader">Exercise</span><span role="columnheader">Category</span><span className="library-media-cell" role="columnheader">Media</span><span role="columnheader">Status</span><span role="columnheader">View</span></div>
          {pending && !pagination.items.length && <div className="library-grid library-row" role="row">{['Exercise', 'Category', 'Media', 'Status'].map(label => <span key={label} role="cell" className={label === 'Media' ? 'library-media-cell' : undefined}><LoadingIndicator label={`Loading ${label.toLowerCase()}…`} /></span>)}<span role="cell"><button className="secondary-button action-icon" disabled aria-label="View exercise">→</button></span></div>}
          {pagination.items.map(exercise => <RecordRow className="library-grid library-row" role="row" key={exercise.id} onOpen={() => onNavigate(`exercises/${exercise.id}`)}><strong role="cell">{exercise.name}</strong><span role="cell">{exercise.category}</span><span className="library-media-cell" role="cell">{mediaLabel(exercise.media ?? (exercise.mediaType ? { type: exercise.mediaType } : null))}</span><span role="cell"><StatusBadge tone={exercise.status === 'active' ? 'green' : 'neutral'}>{exercise.status === 'active' ? 'Active' : 'Inactive'}</StatusBadge></span><span role="cell"><button type="button" className="secondary-button action-icon" aria-label={`View exercise ${exercise.name}`} onClick={() => onNavigate(`exercises/${exercise.id}`)}><span aria-hidden="true">→</span></button></span></RecordRow>)}
        </div>
        {!pending && !remote?.error && !visible.length && <p className="empty">No exercises match your filters.</p>}
        <PaginationControls {...pagination} onPage={pagination.setPage} />
      </Panel>}
  </div>
}
export default function ExerciseLibraryPage(props) {
  if (!managesOperations(props.user)) return <Panel><h1>Exercise Library</h1><p>Exercise library management is available to the owner.</p></Panel>
  return <OwnerExerciseLibrary {...props} />
}
