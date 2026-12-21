import { prepareCapture, shareableRecording } from './recordingFormat.js'
import ControlIcon from '../../components/ControlIcon.jsx'
import ExerciseCamera from './ExerciseCamera.jsx'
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

function formatDuration(seconds) {
  const duration = Math.max(1, Math.floor(seconds))
  return `${Math.floor(duration / 60)}:${String(duration % 60).padStart(2, '0')}`
}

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
  const savedType = useRef('')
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
      loadVideo().then(async blob => {
        if (request.signal.aborted) return
        if (blob) {
          const type = blob.type.split(';')[0]
          // Leave seekable native WebM previews alone. Untimed legacy clips need an index.
          const timed = type === 'video/webm' && document.createElement('video').canPlayType(type)
            && await readVideoDuration(blob, { signal: request.signal }).catch(() => 0)
          const preview = timed > 0 && timed <= MAX_EXERCISE_VIDEO_SECONDS + 1
            ? blob : await shareableRecording(blob, request.signal).catch(() => blob)
          if (request.signal.aborted) return
          savedType.current = preview.type.split(';')[0]
          setPreviewUrl(URL.createObjectURL(preview))
        }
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
  const expiresAt = exercise.video?.expiresAt
  const savedInfo = exercise.videoAttached && <div className="until">
    {(expiresAt || loading) && <span>Available until {expiresAt
      ? <time dateTime={expiresAt}>{formatTimestamp(expiresAt, timeZone)}</time>
      : <LoadingIndicator label="Loading expiry time…" />}</span>}
    {editable && !uncertain && <button type="button" className="secondary-button exercise-video-remove"
      disabled={loading} onClick={() => setMode('remove')} aria-label="Remove saved video"><ControlIcon name="bin" /></button>}
  </div>
  if (loading) return <ConfirmDialog open className="review-clip" title={exercise.name} hideConfirm cancelLabel={null} onCancel={onCancel}>
    <div className="exercise-video-dialog">
      <div className="exercise-video-preview exercise-video-placeholder"><LoadingIndicator variant="spinner" label="Loading video details…" /></div>
      {savedInfo || (editable && !uncertain && <div className="exercise-video-choices">
        <button type="button" data-action-size="video" className="primary-button" disabled>Record</button>
        <button type="button" data-action-size="video" className="secondary-button" disabled>Attach</button>
      </div>)}
    </div>
  </ConfirmDialog>

  const readFailure = previewUnavailable && mode === 'choose'
  const caption = exerciseVideoCaption(exercise)
  const captionLines = exerciseVideoCaptionLines(exercise)

  const acceptCandidate = async prepared => {
    savedPreviewLoad.current?.abort()
    setError('')
    setPreviewUnavailable(false)
    setCandidate(prepared)
    setPreviewUrl(URL.createObjectURL(prepared.blob))
    setMode('preview')
    if (prepared.processed) await commitVideo(prepared)
  }

  const openCamera = () => {
    if (!editable || uncertain || committing.current) return
    setError('')
    processing.current?.abort()
    processing.current = null
    originalSelection.current = null
    setMode('camera')
  }

  const chooseVideoFile = async event => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || !editable || uncertain || committing.current) return
    const source = 'attached'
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
        name: `${(file.name || exercise.name).replace(/\.[^.]+$/, '')}.${compressed.blob.type === 'video/mp4' ? 'mp4' : 'webm'}`,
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
      const operation = processing.current ??= new AbortController()
      const portable = await prepareCapture(prepared, operation.signal)
      if (operation.signal.aborted || !access.current.editable || access.current.uncertain) return
      if (portable !== prepared) {
        prepared = portable
        setCandidate(prepared)
        setPreviewUrl(URL.createObjectURL(prepared.blob))
      }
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
  const recording = mode === 'camera' && editable && !uncertain
  const removing = mode === 'remove'
  const visibleState = uncertain || recording ? ''
    : saving ? (removing ? 'Removing video…' : 'Saving video… Keep this popup open.')
      : error ? ''
        : ['metadata', 'compressing'].includes(mode) ? ''
          : candidate ? 'This video has not been saved yet.'
            : ''

  return (
    <ConfirmDialog explicitClose={editable || uncertain}
      open
      className="review-clip" title={exercise.name}
      cancelLabel={candidate || removing || ['metadata', 'compressing'].includes(mode) ? 'Cancel' : null}
      cancelDisabled={saving}
      busyLabel={saving ? (uncertain ? 'Checking' : removing ? 'Removing' : 'Saving') : null}
      confirmLabel={mode === 'preparation-error' ? 'Prepare Video' : uncertain ? 'Check Original Request' : removing ? 'Remove Video' : 'Save Video'}
      confirmDisabled={saving || (!uncertain && !removing && !candidate && mode !== 'preparation-error')}
      hideConfirm={!editable || (!uncertain && !candidate && !removing && mode !== 'preparation-error')}
      danger={removing}
      onCancel={() => { if (committing.current) return; if (removing) { setMode('choose'); return }; processing.current?.abort(); onCancel() }}
      onConfirm={uncertain ? () => recover(false) : removing ? removeVideo : saveVideo}
    >
      {visibleState && <p className="exercise-video-state visually-hidden" role="status" aria-live="polite">{visibleState}</p>}
      {(error || uncertain) && <FailureFeedback error={error || 'Save not confirmed. Check the original request before making another change.'} reading={readFailure && !uncertain} retained onRecover={() => setPreviewRevision(value => value + 1)} />}
      {uncertain && resumable && <button data-action-size="video" type="button" className="secondary-button" disabled={saving} onClick={() => recover(true)} aria-label="Resume Original Upload">Resume Upload</button>}
      {recording ? <ExerciseCamera includeAudio={includeAudio} captionLines={captionLines} onComplete={acceptCandidate}
        onCancel={message => { setMode('choose'); setError(message || '') }} /> : removing ? (
        <p>Remove the saved video from <strong>{exercise.name}</strong>? The planned exercise details remain unchanged.</p>
      ) : (
        <div className="exercise-video-dialog">
          {mode === 'metadata' ? (
            <p role="status">Reading video details… Your recording is retained.</p>
          ) : mode === 'compressing' ? (
            <div className="exercise-video-compressing" role="status">
              <strong>Preparing {includeAudio ? 'video with original audio' : 'silent video'}… {compressionProgress}%</strong>
              <span><i style={{ width: `${compressionProgress}%` }} /></span>
              <p>Keep this popup open. Processing takes approximately the length of the clip.</p>
            </div>
          ) : previewUrl ? (
            <ExerciseVideoPreview key={previewUrl} url={previewUrl} saving={saving}
              onFailure={() => setError(candidate
                ? 'This browser could not play the video preview. The recording has not been discarded.'
                : savedType.current === 'video/webm'
                  ? 'This device could not play the saved WebM video. Try a device with WebM playback.'
                  : 'This device could not play the saved video. Try another device.')} />
          ) : exercise.videoAttached ? (
            <div className="exercise-video-preview exercise-video-placeholder"><LoadingIndicator variant="spinner" label={previewUnavailable ? 'Waiting for content…' : 'Loading saved video…'} /></div>
          ) : editable && !uncertain ? (
            <div className="exercise-video-preview exercise-video-placeholder">
              <strong>Add a video for this exercise</strong>
              <span>Maximum video length: {MAX_EXERCISE_VIDEO_SECONDS / 60} minute</span>
            </div>
          ) : null}

          {editable && !exercise.videoAttached && !uncertain && !candidate && (
            <label className="exercise-video-audio">
              <input autoComplete="off" type="checkbox" checked={includeAudio}
                disabled={['metadata', 'compressing'].includes(mode) || saving}
                onChange={event => setIncludeAudio(event.target.checked)} />
              Include original audio (if present)
            </label>
          )}
          {editable && !exercise.videoAttached && !uncertain && !['metadata', 'compressing'].includes(mode) && !candidate && (
            <div className="exercise-video-choices">
              <label data-action-size="video" className="secondary-button exercise-video-file-action">
                Attach
                <input autoComplete="off"
                  type="file"
                  accept="video/*"
                  aria-label={`Attach video for ${exercise.name}`}
                  onChange={chooseVideoFile}
                />
              </label>
              <button type="button" data-action-size="video" className="primary-button" onClick={openCamera}
                aria-label={`Record new video for ${exercise.name}`}>Record</button>
            </div>
          )}

          {Number.isFinite(candidate?.duration) && <span className="video-duration">
            {formatDuration(candidate.duration)} {candidate.source === 'recorded' ? 'recorded' : 'attached'}
          </span>}

          {candidate && !candidate.processed && <p role="status">{candidate.preparationIssue} This is the original file: captions and your audio option have not been applied. Save Video uploads this original unchanged; it will not be converted later. Use Prepare Video to apply captions and your audio option, or cancel to choose another clip.</p>}
          {candidate && !candidate.processed && originalSelection.current && editable && !uncertain && <button data-action-size="video" type="button" className="secondary-button" disabled={saving} onClick={() => prepareSelection(originalSelection.current.file, originalSelection.current.source)}>Prepare Video</button>}

          {!candidate && savedInfo}
        </div>
      )}
    </ConfirmDialog>
  )
}
