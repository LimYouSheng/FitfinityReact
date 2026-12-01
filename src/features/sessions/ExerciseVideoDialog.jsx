import FailureFeedback from '../../components/FailureFeedback.jsx'
import { RECORDING_TRACE_CHANGED, associateRecordingFile, downloadRecordingTrace, beginRecordingAttempt, recordingTraceEnabled, startRecordingTrace, traceRecording } from '../../app/recordingTrace.js'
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

export default function ExerciseVideoDialog({ open, sessionId, timeZone, exercise, editable = true, uncertain = false, onRecover, onResume, onLoad, onCancel, onSaved, onRemoved }) {
  const [traceEnabled, setTraceEnabled] = useState(recordingTraceEnabled)
  const traceAttempt = useRef(null)
  useEffect(() => {
    const changed = () => setTraceEnabled(recordingTraceEnabled())
    window.addEventListener(RECORDING_TRACE_CHANGED, changed)
    return () => window.removeEventListener(RECORDING_TRACE_CHANGED, changed)
  }, [])
  const originalSelection = useRef(null)
  const processing = useRef(null)
  const savedPreviewLoad = useRef(null)
  const committing = useRef(false)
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

  useEffect(() => {
    if (!open) return undefined
    traceRecording(traceAttempt.current, 'dialog.opened')
    return () => traceRecording(traceAttempt.current, 'dialog.closed-or-unmounted')
  }, [open])
  useEffect(() => {
    if (open) traceRecording(traceAttempt.current, `view.${mode}`, { candidate: Boolean(candidate), saving, uncertain, hasError: Boolean(error), hasPreview: Boolean(previewUrl) })
  }, [open, mode, candidate, saving, uncertain, error, previewUrl])

  // Initialize before file selection can synchronously accept a deferred preview.
  useLayoutEffect(() => {
    // Closing the dialog also releases the unsaved File and its recovery controls.
    originalSelection.current = null
    setCandidate(null)
    setPreviewUrl('')
    setResumable(false)
    if (!open || !exercise) return undefined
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
  }, [exercise, open, sessionId, previewRevision])

  useEffect(() => () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl)
  }, [previewUrl])

  if (!open || !exercise) return null

  const readFailure = previewUnavailable && mode === 'choose'
  const caption = exerciseVideoCaption(exercise)
  const captionLines = exerciseVideoCaptionLines(exercise)

  const chooseVideoFile = async (event, source) => {
    const attempt = traceAttempt.current ?? beginRecordingAttempt(source)
    traceAttempt.current = attempt
    const file = event.target.files?.[0]
    traceRecording(attempt, 'input.changed', { hasFile: Boolean(file), bytes: file?.size, mime: file?.type })
    event.target.value = ''
    if (!editable || uncertain) return
    if (!file) {
      if (source === 'recorded') setMode('no-recording')
      return
    }
    originalSelection.current = { file, source }
    await prepareSelection(file, source, attempt)
  }

  const prepareSelection = async (file, source, attempt) => {
    setError('')
    setCandidate(null)
    setMode('metadata')
    processing.current?.abort()
    const operation = new AbortController()
    processing.current = operation

    traceRecording(attempt, 'source.validation')
    const fileError = exerciseVideoSourceValidation(file)
    if (fileError) {
      traceRecording(attempt, 'source.rejected')
      setMode('choose')
      setError(fileError)
      return
    }

    const acceptCandidate = prepared => {
      traceRecording(attempt, 'preview.ready', { bytes: prepared.blob.size, duration: prepared.duration, processed: prepared.processed })
      savedPreviewLoad.current?.abort()
      setError('')
      setPreviewUnavailable(false)
      setCandidate(prepared)
      setPreviewUrl(URL.createObjectURL(prepared.blob))
      setMode('preview')
    }
    const keepOriginalForDeferredProcessing = (duration, preparationIssue) => {
      if (exerciseVideoFileValidation(file)) {
        traceRecording(attempt, 'original.rejected-size')
        setMode('preparation-error')
        setError('This browser could not compress the recording below the 10 MB upload limit. Choose a lower-resolution recording. Nothing has been saved.')
        return
      }
      traceRecording(attempt, 'original.offered')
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
      traceRecording(attempt, 'metadata.started')
      duration = await readVideoDuration(file, { signal: operation.signal })
      if (!Number.isFinite(duration)) throw new Error('The recording duration could not be read.')
    } catch (failure) {
      if (operation.signal.aborted) return
      traceRecording(attempt, 'metadata.failed', { error: failure })
      setMode('preparation-error')
      setError(`${failure.message} Nothing has been saved. Your recording is retained; use Prepare Video or choose another clip.`)
      return
    }
    if (operation.signal.aborted) return
    traceRecording(attempt, 'metadata.result', { duration })

    const sourceValidation = exerciseVideoDurationValidation(duration)
    if (sourceValidation) {
      setMode('choose')
      setError(sourceValidation)
      return
    }

    // Decoding metadata and encoding the captioned video are separate capabilities.
    if (!browserCanProcessVideo()) {
      traceRecording(attempt, 'encoder.unavailable')
      keepOriginalForDeferredProcessing(duration, 'This browser cannot convert the recording.')
      return
    }

    try {
      setMode('compressing')
      setCompressionProgress(0)
      traceRecording(attempt, 'preparation.started', { includeAudio })
      let milestone = -1
      const compressed = await prepareExerciseVideo(file, captionLines, value => {
        setCompressionProgress(value)
        const next = Math.floor(value / 10)
        if (next !== milestone) { milestone = next; traceRecording(attempt, 'preparation.progress', { progress: value }) }
      }, { signal: operation.signal, includeAudio, traceAttempt: attempt })
      traceRecording(attempt, 'preparation.finished', { bytes: compressed.blob.size, duration: compressed.duration })
      if (operation.signal.aborted) return
      const validation = exerciseVideoValidation(compressed.blob, compressed.duration)
      if (validation) throw new Error(validation)
      acceptCandidate({
        blob: compressed.blob,
        duration: compressed.duration,
        source,
        name: file.name || `${exercise.name}.webm`,
        processed: true,
        audioIncluded: compressed.audioIncluded,
      })
    } catch (videoError) {
      traceRecording(attempt, 'preparation.failed', { error: videoError })
      if (operation.signal.aborted) return
      keepOriginalForDeferredProcessing(duration, 'Video conversion failed.')
    }
  }


  const saveVideo = async () => {
    if (!editable || committing.current) return
    if (!candidate && originalSelection.current && mode === 'preparation-error') {
      const { file, source } = originalSelection.current
      await prepareSelection(file, source, traceAttempt.current)
      return
    }
    if (!candidate) return
    committing.current = true
    setSaving(true)
    try {
      traceRecording(traceAttempt.current, 'save.requested')
      associateRecordingFile(candidate.blob, traceAttempt.current)
      await onSaved(candidate.blob, {
        name: candidate.name,
        type: candidate.blob.type,
        size: candidate.blob.size,
        duration: Number.isFinite(candidate.duration) ? Math.ceil(candidate.duration) : null,
        source: candidate.source,
        caption,
        audioIncluded: candidate.processed ? candidate.audioIncluded : null,
        processingStatus: candidate.processed ? 'complete' : 'deferred',
      })
      traceRecording(traceAttempt.current, 'save.confirmed')
      onCancel()
    } catch (saveError) {
      traceRecording(traceAttempt.current, 'save.failed', { error: saveError })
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
      traceRecording(traceAttempt.current, resume ? 'recovery.resume' : 'recovery.check')
      const result = await (resume ? onResume() : onRecover())
      traceRecording(traceAttempt.current, result ? 'recovery.confirmed' : 'recovery.not-completed')
      if (result) onCancel()
      else { setResumable(true); setError('The original save has not completed. Resume its original upload to finish.') }
    } catch (failure) { traceRecording(traceAttempt.current, 'recovery.failed', { error: failure }); setError(failure.message) }
    finally { committing.current = false; setSaving(false) }
  }
  const removing = mode === 'remove'
  const visibleState = uncertain ? 'Save not confirmed. Check Original Request before trying again.'
    : saving ? (removing ? 'Removing video…' : 'Saving video… Keep this popup open.')
      : error ? ''
        : mode === 'metadata' ? 'Reading video details… Nothing has been saved yet.'
        : mode === 'compressing' ? 'Preparing video… Nothing has been saved yet.'
          : candidate ? 'Ready to save. This video has not been saved yet.'
            : exercise.videoAttached ? 'Video saved.' : ''

  return (
    <ConfirmDialog
      open
      title={exercise.name}
      cancelLabel={candidate || removing || ['metadata', 'compressing'].includes(mode) ? 'Cancel' : 'Close'}
      cancelDisabled={saving}
      confirmLabel={mode === 'preparation-error' ? 'Prepare Video' : uncertain ? (saving ? 'Checking…' : 'Check Original Request') : removing ? (saving ? 'Removing…' : 'Remove Video') : (saving ? 'Saving…' : 'Save Video')}
      confirmDisabled={saving || (!uncertain && !removing && !candidate && mode !== 'preparation-error')}
      hideConfirm={!editable || (!uncertain && !candidate && !removing && mode !== 'preparation-error')}
      danger={removing}
      onCancel={() => { if (!committing.current) { traceRecording(traceAttempt.current, 'dialog.cancel-requested'); processing.current?.abort(); onCancel() } }}
      onConfirm={uncertain ? () => recover(false) : removing ? removeVideo : saveVideo}
    >
      {!traceEnabled && <button type="button" className="secondary-button" onClick={() => { startRecordingTrace(); traceAttempt.current = null; }}>Trace recording</button>}
      {traceEnabled && <button type="button" className="secondary-button" onClick={downloadRecordingTrace}>Export trace</button>}
      {visibleState && <p className="exercise-video-state" role="status" aria-live="polite">{visibleState}</p>}
      {uncertain && resumable && <button type="button" className="secondary-button" disabled={saving} onClick={() => recover(true)} aria-label="Resume Original Upload">Resume Upload</button>}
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
            <video className="exercise-video-preview" src={previewUrl} controls playsInline preload="none" onPlaying={() => traceRecording(traceAttempt.current, 'preview.playing')}
              onError={event => { traceRecording(traceAttempt.current, 'preview.failed', { mediaError: event.currentTarget.error?.code }); setError('This browser could not play the video preview. The recording has not been discarded.'); }} />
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
              <label className="primary-button exercise-video-file-action">
                Record
                <input autoComplete="off"
                  type="file"
                  accept="video/*"
                  capture="environment"
                  aria-label={`Record new video for ${exercise.name}`}
                  onClick={() => { traceAttempt.current = beginRecordingAttempt('recorded') }}
                  onCancelCapture={() => { traceRecording(traceAttempt.current, 'input.cancelled'); setMode('no-recording') }}
                  onChange={event => chooseVideoFile(event, 'recorded')}
                />
              </label>
              <label className="secondary-button exercise-video-file-action">
                Attach
                <input autoComplete="off"
                  type="file"
                  accept="video/*"
                  aria-label={`Attach video for ${exercise.name}`}
                  onClick={() => { traceAttempt.current = beginRecordingAttempt('attached') }}
                  onCancelCapture={() => traceRecording(traceAttempt.current, 'input.cancelled')}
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
          {candidate && !candidate.processed && originalSelection.current && editable && !uncertain && <button type="button" className="secondary-button" disabled={saving} onClick={() => prepareSelection(originalSelection.current.file, originalSelection.current.source, traceAttempt.current)}>Prepare Video</button>}
          {error && <FailureFeedback error={error} reading={readFailure} retained onRecover={() => setPreviewRevision(value => value + 1)} />}
          {!candidate && exercise.video?.expiresAt && (
            <p>Available until <time dateTime={exercise.video.expiresAt}>{formatTimestamp(exercise.video.expiresAt, timeZone)}</time></p>
          )}

          {editable && !uncertain && exercise.videoAttached && !candidate && (
            <button type="button" className="text-action exercise-video-remove" onClick={() => setMode('remove')}>Remove saved video</button>
          )}
        </div>
      )}
    </ConfirmDialog>
  )
}
