import LifecycleAction from '../../components/LifecycleAction.jsx'
import useOpeningReview from '../../hooks/useOpeningReview.js'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import SavingLabel from '../../components/SavingLabel.jsx'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import ControlIcon from '../../components/ControlIcon.jsx'
import { useRef, useState } from 'react'
import { exerciseVideoCaption } from './exerciseVideo.js'
import { CUSTOM_EXERCISE, exerciseChoiceFor } from '../../app/exerciseLibrary.js'
import { validateExercisePlan } from '../../app/sessionRules.js'
import useSessionDecision from './useSessionDecision.js'
import ExerciseNamePicker from './ExerciseNamePicker.jsx'
import ExerciseVideoDialog from './ExerciseVideoDialog.jsx'

function DetailInput(props) {
  const [multiline] = useState(() => /[\r\n]/.test(props.value))
  return multiline ? <textarea autoComplete="off" rows={2} {...props} /> : <input autoComplete="off" {...props} />
}

const FIELDS = [
  ['weight', 'Weight', 'e.g. 16 kg'],
  ['reps', 'Reps', 'e.g. 10'],
  ['rounds', 'Rounds', 'e.g. 3'],
  ['rest', 'Rest', 'e.g. 60 sec'],
]

const blankExercise = () => ({
  id: `draft-${Date.now()}`,
  exerciseChoice: CUSTOM_EXERCISE,
  name: '',
  weight: '',
  customDetails: [],
  reps: '',
  rounds: '',
  rest: '',
  videoAttached: false,
})

const editableItems = (items, catalog) => items.map(item => ({
  ...item,
  weight: item.weight ?? '',
  reps: item.reps ?? '',
  rounds: item.rounds ?? '',
  rest: item.rest ?? '',
  exerciseChoice: item.exerciseChoice ?? exerciseChoiceFor(item.name, catalog),
  customDetails: (item.customDetails ?? []).map((detail, index) => ({
    id: detail.id ?? `detail-${item.id}-${index + 1}`,
    value: typeof detail === 'string' ? detail : detail.value ?? '',
  })),
}))

function CameraIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 8.5h3l1.4-2h7.2l1.4 2h3v10H4z" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
      <circle cx="12" cy="13.5" r="3.2" fill="none" stroke="currentColor" strokeWidth="1.7" />
    </svg>
  )
}

export default function ExercisePlanEditor({
  items,
  reviewChanged,
  loading = false,
  previousPlan,
  catalog,
  sessionId,
  timeZone,
  canEdit,
  canViewVideo = canEdit,
  mediaEditable = canEdit,
  recovery,
  editing,
  onBeginEdit,
  onEndEdit,
  onSave,
  onBeginVideo,
  onOpenVideo,
  onEndVideo,
  videoUncertain = false,
  onRetireVideo,
  onRecoverVideo,
  onLoadVideo,
  onSaveVideo,
  onRemoveVideo,
}) {
  const uncertain = Boolean(recovery)
  const [draft, setDraft] = useState(() => editing ? editableItems(recovery ?? items, catalog) : [])
  const [pendingId, setPendingId] = useState(null)
  const [error, setError] = useState('')
  const confirmAction = useSessionDecision(reviewChanged, setError)
  const [saving, setSaving] = useState(false)
  const [videoExercise, setVideoExercise] = useState(null)
  // A rejected upload loses its review, not its bytes. Restore the candidate
  // only after opening the same authorized exercise against current media.
  const preparedClips = useRef(new Map())
  const clipScope = item => JSON.stringify([sessionId, item.id, exerciseVideoCaption(item), item.video?.id])
  const recording = useOpeningReview(!mediaEditable && !canViewVideo, sessionId)
  const closeVideo = () => {
    recording.cancel()
    setVideoExercise(null)
    onEndVideo?.()
  }
  const openVideo = async item => {
    setError(''); setVideoExercise(item); onOpenVideo?.()
    if (!onBeginVideo) return
    try {
      const result = await recording.read(signal => onBeginVideo(item.id, signal))
      if (result?.closed || (result && !result.media && !mediaEditable)) return closeVideo()
      if (result) {
        const exercise = { ...(result.item ?? item), video: result.media, videoAttached: Boolean(result.media), remove: result.remove }
        const key = clipScope(exercise)
        const prepared = mediaEditable && !result.remove && preparedClips.current.get(key)
        preparedClips.current.delete(key)
        setVideoExercise({ ...exercise, candidate: result.candidate ?? prepared })
      }
    } catch (failure) { closeVideo(); setError(failure.message) }
  }
  const hasBlankName = draft.some(item => !item.name.trim())

  // The closed panel reads items directly. Only the opening action seeds the
  // draft so a late read-only render cannot replace a pending clear or new row.
  const begin = start => {
    if (saving) return
    const first = !uncertain && start && !items.length ? blankExercise() : null
    const initial = first ? [first] : editableItems(recovery ?? items, catalog)
    setDraft(initial)
    setPendingId(first?.id ?? null)
    setError('')
    onBeginEdit()
  }
  const startPlan = () => begin(true)
  const editPlan = () => begin(false)

  const addExercise = () => {
    const next = blankExercise()
    setDraft(current => [next, ...current])
    setPendingId(next.id)
    setError('')
  }

  const update = (id, field, value) => {
    setDraft(current => current.map(item => item.id === id ? { ...item, [field]: value } : item))
    if (field === 'name' && value.trim() && pendingId === id) setPendingId(null)
    setError('')
  }

  const chooseExercise = (id, choice, customName) => {
    setDraft(current => current.map(item => item.id === id
      ? { ...item, exerciseChoice: choice, name: choice === CUSTOM_EXERCISE ? customName : choice }
      : item))
    if (choice !== CUSTOM_EXERCISE && pendingId === id) setPendingId(null)
    setError('')
  }

  const remove = id => {
    setDraft(current => current.filter(item => item.id !== id))
    if (pendingId === id) setPendingId(null)
    setError('')
  }

  const addDetail = id => {
    setDraft(current => current.map(item => item.id === id
      ? {
          ...item,
          customDetails: [
            ...item.customDetails,
            { id: `detail-${item.id}-${Date.now()}`, value: '' },
          ],
        }
      : item))
  }

  const updateDetail = (exerciseId, detailId, value) => {
    setDraft(current => current.map(item => item.id === exerciseId
      ? {
          ...item,
          customDetails: item.customDetails.map(detail => detail.id === detailId ? { ...detail, value } : detail),
        }
      : item))
  }

  const removeDetail = (exerciseId, detailId) => {
    setDraft(current => current.map(item => item.id === exerciseId
      ? { ...item, customDetails: item.customDetails.filter(detail => detail.id !== detailId) }
      : item))
  }

  const cancelEditing = () => {
    setDraft([])
    setPendingId(null)
    setError('')
    onEndEdit()
  }

  const validation = editing && !uncertain && validateExercisePlan(draft, items)
  const save = async () => {
    if (validation) {
      setError(validation)
      return
    }

    if (uncertain) return saveDraft()
    await confirmAction({
      title: 'Save exercise plan?',
      message: !draft.length
        ? 'Remove all exercises from this session?'
        : `This will save ${draft.length} exercise${draft.length === 1 ? '' : 's'} and replace the current plan for this session.${mediaEditable ? ' Videos can be filmed after the plan is saved.' : ''}`,
      confirmLabel: 'Save Plan',
    }, saveDraft)
  }

  const saveDraft = async () => {
    setSaving(true)
    setError('')
    try {
      await onSave(recovery ?? draft)
      setPendingId(null)
      onEndEdit()
    } catch (saveError) {
      setError(saveError.message)
    } finally {
      setSaving(false)
    }
  }

  const headerActions = loading ? canEdit && <button data-action-size="edit" type="button" className="text-action" disabled>Edit</button> : editing ? (
    <>
      <button data-action-size="plan" type="button" className="secondary-button" aria-label="Add Exercise" disabled={saving || uncertain || hasBlankName || draft.length >= 2000} onClick={addExercise} title="Add Exercise"><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path d="M4 12h16M12 4v16"/></svg></button>
      <button data-action-size="form" type="button" className="secondary-button" disabled={saving} onClick={cancelEditing}>Cancel</button>
      <button data-action-size="form" type="button" className="primary-button" disabled={saving || Boolean(validation)} onClick={save} aria-label={saving ? 'Saving' : 'Save'}>{saving ? <SavingLabel /> : 'Save'}</button>
    </>
  ) : canEdit && items.length ? (
    <button data-action-size="edit"
      type="button"
      className="text-action"
      aria-label="Edit exercise plan"
      disabled={saving}
      onClick={editPlan}
    >
      Edit
    </button>
  ) : null

  return (
    <>
      <div className="section-head exercise-plan-head">
        <h2>Exercise Plan</h2>
        {previousPlan}<div className="exercise-edit-actions">{headerActions}</div>
      </div>

      {!loading && !editing && !items.length && (
        canEdit ? (
          <button type="button" className="exercise-plan-empty" aria-label="Start Plan" disabled={saving} onClick={startPlan}>
            <span className="exercise-plan-plus" aria-hidden="true">+</span>
            <strong>Start Plan</strong>
          </button>
        ) : (
          <div className="exercise-plan-empty"><strong>No exercise plan yet</strong></div>
        )
      )}

      {!editing && (loading || items.length > 0) && (
        <div className="exercise-display-list" aria-label="Exercise plan">
          {(loading ? [{ id: 'pending-exercise' }] : items).map(item => (
            <article className="exercise-display-row" key={item.id}>
              <div className="exercise-display-title">
                <strong>{loading ? <LoadingIndicator label="Loading exercise name…" /> : item.name}</strong>
                {loading || mediaEditable || (canViewVideo && item.videoAttached) ? (
                  <button
                    type="button"
                    className={`exercise-display-camera ${item.videoAttached ? 'attached' : ''}`}
                    aria-label={loading ? 'Video status loading' : `${mediaEditable ? 'Manage' : 'View'} video for ${item.name}`}
                    aria-description={loading ? undefined : item.videoAttached ? 'Video saved' : 'No saved video'}
                    disabled={loading || saving}
                    onClick={() => openVideo(item)}
                  >
                    <CameraIcon />
                    {item.videoAttached && <span className="exercise-video-saved-badge" aria-hidden="true">✓</span>}
                  </button>
                ) : (
                  <span className={`exercise-display-camera ${item.videoAttached ? 'attached' : ''}`} aria-label={loading ? 'Video status loading' : item.videoAttached ? 'Video saved' : 'No video'}>
                    <CameraIcon />
                    {item.videoAttached && <span className="exercise-video-saved-badge" aria-hidden="true">✓</span>}
                  </span>
                )}
              </div>
              <dl>
                <div><dt>Weight</dt><dd>{loading ? <LoadingIndicator label="Loading weight…" /> : item.weight || '—'}</dd></div>
                <div><dt>Reps</dt><dd>{loading ? <LoadingIndicator label="Loading reps…" /> : item.reps || '—'}</dd></div>
                <div><dt>Rounds</dt><dd>{loading ? <LoadingIndicator label="Loading rounds…" /> : item.rounds || '—'}</dd></div>
                <div><dt>Rest</dt><dd>{loading ? <LoadingIndicator label="Loading rest…" /> : item.rest || '—'}</dd></div>
                {(item.customDetails ?? []).map((detail, index) => (
                  <div key={detail.id ?? `${item.id}-detail-${index}`}>
                    <dt>Details {index + 1}</dt>
                    <dd>{typeof detail === 'string' ? detail : detail.value || '—'}</dd>
                  </div>
                ))}
              </dl>
            </article>
          ))}
        </div>
      )}

      {editing && (
        <div className="exercise-editor">
          {uncertain && !draft.length && <p>Remove all exercises from this session.</p>}
          <fieldset className="exercise-editor-fields" disabled={saving || uncertain}><div className="exercise-editor-list">
            {draft.map((item, index) => (
                <article className={`exercise-editor-row ${pendingId === item.id ? 'pending' : ''}`} key={item.id}>
                  <div className="exercise-editor-head">
                    {pendingId === item.id
                      ? <button data-action-size="plan" type="button" className="muted-action text-action" onClick={() => remove(item.id)}>Cancel</button>
                      : <LifecycleAction label={`Remove exercise ${index + 1} from plan`} onClick={() => remove(item.id)} />}
                  </div>

                  <ExerciseNamePicker
                    catalog={catalog}
                    index={index + 1}
                    choice={item.exerciseChoice}
                    name={item.name}
                    pending={!item.name.trim()}
                    onChoose={(choice, customName) => chooseExercise(item.id, choice, customName)}
                    onCustomName={value => update(item.id, 'name', value)}
                  />

                  <div className="exercise-field-grid">
                    {FIELDS.map(([field, label, placeholder]) => (
                      <label key={field}>
                        {label}
                        <input autoComplete="off"
                          aria-label={`Exercise ${index + 1} ${label.toLowerCase()}`}
                          value={item[field]}
                          onChange={event => update(item.id, field, event.target.value)}
                          placeholder={placeholder}
                        />
                      </label>
                    ))}
                    {item.customDetails.map((detail, detailIndex) => (
                      <label className="exercise-custom-detail-field" key={detail.id}>
                        <span>
                          Details {detailIndex + 1}
                          <button type="button" aria-label={`Remove detail ${detailIndex + 1} from exercise ${index + 1}`} onClick={() => removeDetail(item.id, detail.id)} className="secondary-button action-icon"><ControlIcon name="close" /></button>
                        </span>
                        <DetailInput
                          aria-label={`Exercise ${index + 1} details ${detailIndex + 1}`}
                          value={detail.value}
                          onChange={event => updateDetail(item.id, detail.id, event.target.value)}
                          placeholder="Enter exercise details"
                        />
                      </label>
                    ))}
                    <button type="button" className="exercise-add-detail-field" disabled={item.customDetails.length >= 100} aria-label={`Add details for exercise ${index + 1}`} onClick={() => addDetail(item.id)}>
                      <span aria-hidden="true">+</span>
                      Details
                    </button>
                  </div>
                </article>
              ))}
          </div>
          </fieldset>
        </div>
      )}

      {validation && (!hasBlankName || draft.some(item => item.name && !item.name.trim())) && draft.length > 0 && <p className="validation-copy" role="alert">{validation}</p>}
      {error && <FailureFeedback error={error} />}
      <ExerciseVideoDialog
        open={Boolean(videoExercise && (mediaEditable || canViewVideo))}
        loading={recording.pending}
        sessionId={sessionId}
        timeZone={timeZone}
        exercise={videoExercise}
        onCancel={closeVideo}
        onRejected={(failure, prepared) => {
          if (prepared) preparedClips.current.set(clipScope(videoExercise), prepared)
          closeVideo()
          setError(failure.message)
        }}
        uncertain={videoUncertain}
        onRetire={onRetireVideo}
        onRecover={() => onRecoverVideo(videoExercise.id)}
        editable={mediaEditable}
        onLoad={() => onLoadVideo(videoExercise.id)}
        onSaved={(blob, metadata) => onSaveVideo(videoExercise.id, blob, metadata)}
        onRemoved={() => onRemoveVideo(videoExercise.id)}
      />
    </>
  )
}
