import ExerciseVideoPreview from './ExerciseVideoPreview.jsx'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import { MAX_EXERCISE_VIDEO_SECONDS, exerciseVideoDurationValidation, exerciseVideoSourceValidation } from '../../app/video.js'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import { useEffect, useLayoutEffect, useEffectEvent, useRef, useState } from 'react'
import ConfirmDialog from '../../components/ConfirmDialog.jsx'
import { formatTimestamp } from '../../utils/date.js'
import {
  prepareExerciseVideo,
  exerciseVideoCaption,
  exerciseVideoCaptionLines,
  exerciseVideoFileValidation,
  exerciseVideoValidation,
  readVideoDuration,
} from './exerciseVideo.js'

const formatDuration = seconds => `${Math.max(0, Math.ceil(seconds))} sec`
const formatSize = bytes => `${(bytes / (1024 * 1024)).toFixed(2)} MB`
const browserCanProcessVideo = () => Boolean(
  globalThis.MediaRecorder && globalThis.HTMLCanvasElement?.prototype?.captureStream,
)

export default function ExerciseVideoDialog({ open, loading = false, sessionId, timeZone, exercise, editable = true, uncertain = false, onRecover, onResume, onLoad, onCancel, onSaved, onRemoved }) {
  const originalSelection = useRef(null)
  const processing = useRef(null)
  const savedPreviewLoad = useRef(null)
  const committing = useRef(false)
  const access = useRef({ editable, uncertain })
  useLayoutEffect(() => {
    access.current = { editable, uncertain }
    if (!editable || uncertain) processing.current?.abort()
  }, [editable, uncertain])
  const [mode, setMode] = useState('choose')
  const [includeAudio, setIncludeAudio] = useState(false)
  const [candidate, setCandidate] = useState(null)
  const [previewUrl, setPreviewUrl] = useState('')
  const [previewUnavailable, setPreviewUnavailable] = useState(false)
  const [previewRevision, setPreviewRevision] = useState(0)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [resumable, setResumable] = useState(false)
  const [compressionProgress, setCompressionProgress] = useState(0)
  const loadVideo = useEffectEvent(() => onLoad())

  // Initialize before file selection can synchronously accept a deferred preview.
  useLayoutEffect(() => {
    // Closing the dialog also releases the unsaved File and its recovery controls.
    originalSelection.current = null
    setCandidate(null)
    setPreviewUrl('')
    setResumable(false)
    if (loading || !open || !exercise) return undefined
    const request = new AbortController()
    savedPreviewLoad.current = request
    setMode('choose')
    setIncludeAudio(false)
    setPreviewUnavailable(false)
    setError('')
    setSaving(false)
    setCompressionProgress(0)

    if (exercise.videoAttached) {
      loadVideo().then(blob => {
        if (request.signal.aborted) return
        if (blob) setPreviewUrl(URL.createObjectURL(blob))
        else { setPreviewUnavailable(true); setError('The saved video is no longer available.') }
      }).catch(failure => { if (!request.signal.aborted) { setPreviewUnavailable(true); setError(failure.message || 'The stored video could not be loaded.') } })
    }

    return () => {
      request.abort()
      savedPreviewLoad.current = null
      processing.current?.abort()
      processing.current = null
    }
  }, [exercise, open, loading, sessionId, previewRevision])

  useEffect(() => () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl)
  }, [previewUrl])

  if (!open || !exercise) return null
  if (loading) return <ConfirmDialog open title={exercise.name} hideConfirm cancelLabel={null} onCancel={onCancel}>
    <div className="exercise-video-dialog">
      <div className="exercise-video-preview exercise-video-placeholder"><LoadingIndicator label="Loading video details…" /></div>
      {editable && <div className="exercise-video-choices">
        <button type="button" data-action-size="video" className="primary-button" disabled>Record</button>
        <button type="button" data-action-size="video" className="secondary-button" disabled>Attach</button>
      </div>}
    </div>
  </ConfirmDialog>

  const readFailure = previewUnavailable && mode === 'choose'
  const caption = exerciseVideoCaption(exercise)
  const captionLines = exerciseVideoCaptionLines(exercise)

  const chooseVideoFile = async (event, source) => {
    const file = event.target.files?.[0]

    event.target.value = ''
    if (!editable || uncertain || committing.current) return
    if (!file) {
      if (source === 'recorded') setMode('no-recording')
      return
    }
    originalSelection.current = { file, source }
    await prepareSelection(file, source)
  }

  const prepareSelection = async (file, source) => {
    setError('')
    setCandidate(null)
    setMode('metadata')
    processing.current?.abort()
    const operation = new AbortController()
    processing.current = operation

    const fileError = exerciseVideoSourceValidation(file)
    if (fileError) {
      setMode('choose')
      setError(fileError)
      return
    }

    const acceptCandidate = async prepared => {
      savedPreviewLoad.current?.abort()
      setError('')
      setPreviewUnavailable(false)
      setCandidate(prepared)
      setPreviewUrl(URL.createObjectURL(prepared.blob))
      setMode('preview')
      if (prepared.processed) await commitVideo(prepared)
    }
    const keepOriginalForDeferredProcessing = (duration, preparationIssue) => {
      if (exerciseVideoFileValidation(file)) {
        setMode('preparation-error')
        setError('This browser could not compress the recording below the 10 MB upload limit. Choose a lower-resolution recording. Nothing has been saved.')
        return
      }

      acceptCandidate({
        blob: file,
        duration: Number.isFinite(duration) ? duration : null,
        source,
        name: file.name || `${exercise.name}.video`,
        processed: false,
        preparationIssue,
      })
    }

    let duration
    try {
      duration = await readVideoDuration(file, { signal: operation.signal })
      if (!Number.isFinite(duration)) throw new Error('The recording duration could not be read.')
    } catch (failure) {
      if (operation.signal.aborted) return

      setMode('preparation-error')
      setError(`${failure.message} Nothing has been saved. Your recording is retained; use Prepare Video or choose another clip.`)
      return
    }
    if (operation.signal.aborted) return

    const sourceValidation = exerciseVideoDurationValidation(duration)
    if (sourceValidation) {
      setMode('choose')
      setError(sourceValidation)
      return
    }

    // Decoding metadata and encoding the captioned video are separate capabilities.
    if (!browserCanProcessVideo()) {
      keepOriginalForDeferredProcessing(duration, 'This browser cannot convert the recording.')
      return
    }

    try {
      setMode('compressing')
      setCompressionProgress(0)

      const compressed = await prepareExerciseVideo(file, captionLines, setCompressionProgress, { signal: operation.signal, includeAudio })

      if (operation.signal.aborted) return
      const validation = exerciseVideoValidation(compressed.blob, compressed.duration)
      if (validation) throw new Error(validation)
      await acceptCandidate({
        blob: compressed.blob,
        duration: compressed.duration,
        source,
        name: file.name || `${exercise.name}.webm`,
        processed: true,
        audioIncluded: compressed.audioIncluded,
      })
    } catch {
      if (operation.signal.aborted) return
      keepOriginalForDeferredProcessing(duration, 'Video conversion failed.')
    }
  }

  const saveVideo = async () => {
    if (!editable || uncertain || committing.current) return
    if (!candidate && originalSelection.current && mode === 'preparation-error') {
      const { file, source } = originalSelection.current
      await prepareSelection(file, source)
      return
    }
    if (candidate) await commitVideo(candidate)
  }

  const commitVideo = async prepared => {
    if (!access.current.editable || access.current.uncertain || committing.current || processing.current?.signal.aborted) return
    committing.current = true
    setSaving(true)
    try {
      await onSaved(prepared.blob, {
        name: prepared.name,
        type: prepared.blob.type,
        size: prepared.blob.size,
        duration: Number.isFinite(prepared.duration) ? Math.ceil(prepared.duration) : null,
        source: prepared.source,
        caption,
        audioIncluded: prepared.processed ? prepared.audioIncluded : null,
        processingStatus: prepared.processed ? 'complete' : 'deferred',
      })

      onCancel()
    } catch (saveError) {
      const rejected = saveError.status >= 400 && saveError.status < 500 && saveError.status !== 408
      const preserved = exercise.videoAttached && rejected ? 'Replacement not saved. Your previous video is still saved. ' : ''
      setError(preserved + (saveError.message || 'The video could not be saved.'))
    } finally {
      committing.current = false
      setSaving(false)
    }
  }

  const removeVideo = async () => {
    if (!editable || committing.current) return
    committing.current = true
    setSaving(true)
    try {
      await onRemoved()
      onCancel()
    } catch (removeError) {
      setError(removeError.message || 'The video could not be removed.')
      setMode('choose')
    } finally {
      committing.current = false
      setSaving(false)
    }
  }

  const recover = async resume => {
    if (committing.current) return
    committing.current = true; setSaving(true); setError('')
    try {
      const result = await (resume ? onResume() : onRecover())

      if (result) onCancel()
      else { setResumable(true); setError('The original save has not completed. Resume its original upload to finish.') }
    } catch (failure) { setError(failure.message) }
    finally { committing.current = false; setSaving(false) }
  }
  const removing = mode === 'remove'
  const visibleState = uncertain ? ''
    : saving ? (removing ? 'Removing video…' : 'Saving video… Keep this popup open.')
      : error ? ''
        : ['metadata', 'compressing'].includes(mode) ? ''
          : candidate ? 'This video has not been saved yet.'
            : exercise.videoAttached ? 'Video saved.' : ''

  return (
    <ConfirmDialog
      open
      title={exercise.name}
      cancelLabel={candidate || removing || ['metadata', 'compressing'].includes(mode) ? 'Cancel' : null}
      cancelDisabled={saving}
      busyLabel={saving ? (uncertain ? 'Checking' : removing ? 'Removing' : 'Saving') : null}
      confirmLabel={mode === 'preparation-error' ? 'Prepare Video' : uncertain ? 'Check Original Request' : removing ? 'Remove Video' : 'Save Video'}
      confirmDisabled={saving || (!uncertain && !removing && !candidate && mode !== 'preparation-error')}
      hideConfirm={!editable || (!uncertain && !candidate && !removing && mode !== 'preparation-error')}
      danger={removing}
      onCancel={() => { if (!committing.current) { processing.current?.abort(); onCancel() } }}
      onConfirm={uncertain ? () => recover(false) : removing ? removeVideo : saveVideo}
    >
      {visibleState && <p className="exercise-video-state" role="status" aria-live="polite">{visibleState}</p>}
      {(error || uncertain) && <FailureFeedback error={error || 'Save not confirmed. Check the original request before making another change.'} reading={readFailure && !uncertain} retained onRecover={() => setPreviewRevision(value => value + 1)} />}
      {uncertain && resumable && <button data-action-size="video" type="button" className="secondary-button" disabled={saving} onClick={() => recover(true)} aria-label="Resume Original Upload">Resume Upload</button>}
      {removing ? (
        <p>Remove the saved video from <strong>{exercise.name}</strong>? The planned exercise details remain unchanged.</p>
      ) : (
        <div className="exercise-video-dialog">
          {(candidate || exercise.videoAttached) && <div className="exercise-video-caption">
            <span>Video caption</span>
            <strong>{caption}</strong>
          </div>}

          {mode === 'metadata' ? (
            <p role="status">Reading video details… Your recording is retained.</p>
          ) : mode === 'compressing' ? (
            <div className="exercise-video-compressing" role="status">
              <strong>Preparing {includeAudio ? 'video with original audio' : 'silent video'}… {compressionProgress}%</strong>
              <span><i style={{ width: `${compressionProgress}%` }} /></span>
              <p>Keep this popup open. Processing takes approximately the length of the clip.</p>
            </div>
          ) : previewUrl ? (
            <ExerciseVideoPreview key={previewUrl} url={previewUrl}
              onFailure={() => setError('This browser could not play the video preview. The recording has not been discarded.')} />
          ) : exercise.videoAttached ? (
            <div className="exercise-video-preview exercise-video-placeholder"><LoadingIndicator label={previewUnavailable ? 'Waiting for content…' : 'Loading saved video…'} /></div>
          ) : editable && !uncertain ? (
            <div className="exercise-video-preview exercise-video-placeholder">
              <strong>Add a video for this exercise</strong>
              <span>Maximum video length: {MAX_EXERCISE_VIDEO_SECONDS / 60} minute</span>
            </div>
          ) : null}

          {editable && !uncertain && (
            <label className="exercise-video-audio">
              <input autoComplete="off" type="checkbox" checked={includeAudio}
                disabled={['metadata', 'compressing'].includes(mode) || Boolean(candidate) || saving}
                onChange={event => setIncludeAudio(event.target.checked)} />
              Include original audio (if present)
            </label>
          )}
          {editable && !uncertain && !['metadata', 'compressing'].includes(mode) && !candidate && (
            <div className="exercise-video-choices">
              <label data-action-size="video" className="primary-button exercise-video-file-action">
                Record
                <input autoComplete="off"
                  type="file"
                  accept="video/*"
                  capture="environment"
                  aria-label={`Record new video for ${exercise.name}`}

                  onCancelCapture={() => { setMode('no-recording') }}
                  onChange={event => chooseVideoFile(event, 'recorded')}
                />
              </label>
              <label data-action-size="video" className="secondary-button exercise-video-file-action">
                Attach
                <input autoComplete="off"
                  type="file"
                  accept="video/*"
                  aria-label={`Attach video for ${exercise.name}`}

                  onChange={event => chooseVideoFile(event, 'attached')}
                />
              </label>
            </div>
          )}

          {mode === 'no-recording' && <p role="status">No recording was returned. Record again or attach a saved video.</p>}

          {candidate && (
            <dl className="exercise-video-meta">
              <div><dt>Source</dt><dd>{candidate.source === 'recorded' ? 'Camera recording' : candidate.name}</dd></div>
              <div><dt>Duration</dt><dd>{Number.isFinite(candidate.duration) ? formatDuration(candidate.duration) : 'Pending'}</dd></div>
              <div><dt>Size</dt><dd>{formatSize(candidate.blob.size)}</dd></div>
              <div><dt>Audio</dt><dd>{candidate.processed ? (candidate.audioIncluded ? 'Original audio included (if present)' : 'Removed') : 'Original audio unchanged; not verified'}</dd></div>
            </dl>
          )}

          {candidate && !candidate.processed && <p role="status">{candidate.preparationIssue} This is the original file: captions and your audio option have not been applied. Save Video uploads this original unchanged; it will not be converted later. Use Prepare Video to apply captions and your audio option, or cancel to choose another clip.</p>}
          {candidate && !candidate.processed && originalSelection.current && editable && !uncertain && <button data-action-size="video" type="button" className="secondary-button" disabled={saving} onClick={() => prepareSelection(originalSelection.current.file, originalSelection.current.source)}>Prepare Video</button>}

          {!candidate && exercise.video?.expiresAt && (
            <p>Available until <time dateTime={exercise.video.expiresAt}>{formatTimestamp(exercise.video.expiresAt, timeZone)}</time></p>
          )}

          {editable && !uncertain && exercise.videoAttached && !candidate && (
            <button data-action-size="video" type="button" className="text-action exercise-video-remove" onClick={() => setMode('remove')} aria-label="Remove saved video">Remove Video</button>
          )}
        </div>
      )}
    </ConfirmDialog>
  )
}
