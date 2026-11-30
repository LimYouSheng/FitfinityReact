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
  const processing = useRef(null)
  const savedPreviewLoad = useRef(null)
  const committing = useRef(false)
  const [mode, setMode] = useState('choose')
  const [includeAudio, setIncludeAudio] = useState(false)
  const [candidate, setCandidate] = useState(null)
  const [previewUrl, setPreviewUrl] = useState('')
  const [previewUnavailable, setPreviewUnavailable] = useState(false)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [resumable, setResumable] = useState(false)
  const [compressionProgress, setCompressionProgress] = useState(0)
  const loadVideo = useEffectEvent(() => onLoad())

  // Initialize before file selection can synchronously accept a deferred preview.
  useLayoutEffect(() => {
    // Closing the dialog also releases the unsaved File and its recovery controls.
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
  }, [exercise, open, sessionId])

  useEffect(() => () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl)
  }, [previewUrl])

  if (!open || !exercise) return null

  const caption = exerciseVideoCaption(exercise)
  const captionLines = exerciseVideoCaptionLines(exercise)

  const chooseVideoFile = async (event, source) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!editable || uncertain) return
    if (!file) {
      if (source === 'recorded') setMode('no-recording')
      return
    }
    setError('')
    setMode('compressing')
    processing.current?.abort()
    const operation = new AbortController()
    processing.current = operation

    const fileError = exerciseVideoSourceValidation(file)
    if (fileError) {
      setMode('choose')
      setError(fileError)
      return
    }

    const acceptCandidate = prepared => {
      savedPreviewLoad.current?.abort()
      setError('')
      setPreviewUnavailable(false)
      setCandidate(prepared)
      setPreviewUrl(URL.createObjectURL(prepared.blob))
      setMode('preview')
    }
    const keepOriginalForDeferredProcessing = duration => {
      if (exerciseVideoFileValidation(file)) {
        setMode('choose')
        setError('This browser could not compress the recording below the 10 MB upload limit. Choose a lower-resolution recording. Nothing has been saved.')
        return
      }
      acceptCandidate({
        blob: file,
        duration: Number.isFinite(duration) ? duration : null,
        source,
        name: file.name || `${exercise.name}.video`,
        processed: false,
      })
    }

    let metadataTimer = 0
    let duration
    try {
      duration = await Promise.race([
        readVideoDuration(file, { signal: operation.signal }).catch(() => null),
        new Promise(resolve => { metadataTimer = window.setTimeout(() => resolve(null), 1500) }),
      ])
    } finally {
      if (metadataTimer) window.clearTimeout(metadataTimer)
    }
    if (operation.signal.aborted) return

    // Codec support can fail despite API availability; retain the original upload.
    if (!Number.isFinite(duration)) {
      operation.abort()
      keepOriginalForDeferredProcessing(null)
      return
    }

    const sourceValidation = exerciseVideoDurationValidation(duration)
    if (sourceValidation) {
      setMode('choose')
      setError(sourceValidation)
      return
    }

    // Decoding metadata and encoding the captioned video are separate capabilities.
    if (!browserCanProcessVideo()) {
      keepOriginalForDeferredProcessing(duration)
      return
    }

    try {
      setMode('compressing')
      setCompressionProgress(0)
      const compressed = await prepareExerciseVideo(file, captionLines, setCompressionProgress, { signal: operation.signal, includeAudio })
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
      if (operation.signal.aborted) return
      keepOriginalForDeferredProcessing(duration)
    }
  }


  const saveVideo = async () => {
    if (!editable || !candidate || committing.current) return
    committing.current = true
    setSaving(true)
    try {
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
  const visibleState = uncertain ? 'Save not confirmed. Check Original Request before trying again.'
    : saving ? (removing ? 'Removing video…' : 'Saving video… Keep this popup open.')
      : error ? 'Video action needs attention. See the message below.'
        : mode === 'compressing' ? 'Preparing video… Nothing has been saved yet.'
          : candidate ? 'Ready to save. This video has not been saved yet.'
            : exercise.videoAttached ? 'Video saved.' : ''

  return (
    <ConfirmDialog
      open
      title={exercise.name}
      cancelLabel={candidate || removing || mode === 'compressing' ? 'Cancel' : 'Close'}
      cancelDisabled={saving}
      confirmLabel={uncertain ? (saving ? 'Checking…' : 'Check Original Request') : removing ? (saving ? 'Removing…' : 'Remove Video') : (saving ? 'Saving…' : 'Save Video')}
      confirmDisabled={saving || (!uncertain && !removing && !candidate)}
      hideConfirm={!editable || (!uncertain && !candidate && !removing)}
      danger={removing}
      onCancel={() => { if (!committing.current) { processing.current?.abort(); onCancel() } }}
      onConfirm={uncertain ? () => recover(false) : removing ? removeVideo : saveVideo}
    >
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

          {mode === 'compressing' ? (
            <div className="exercise-video-compressing" role="status">
              <strong>Preparing {includeAudio ? 'video with original audio' : 'silent video'}… {compressionProgress}%</strong>
              <span><i style={{ width: `${compressionProgress}%` }} /></span>
              <p>Keep this popup open. Processing takes approximately the length of the clip.</p>
            </div>
          ) : previewUrl ? (
            <video className="exercise-video-preview" src={previewUrl} controls playsInline preload="none" />
          ) : exercise.videoAttached ? (
            <div role={previewUnavailable ? 'status' : undefined} className="exercise-video-preview exercise-video-placeholder">{previewUnavailable ? 'A saved video is attached. Its local preview is unavailable in this browser session.' : <LoadingIndicator label="Loading saved video…" />}</div>
          ) : editable && !uncertain ? (
            <div className="exercise-video-preview exercise-video-placeholder">
              <strong>Add a video for this exercise</strong>
              <span>Maximum video length: {MAX_EXERCISE_VIDEO_SECONDS / 60} minute</span>
            </div>
          ) : null}

          {editable && !uncertain && (
            <label className="exercise-video-audio">
              <input autoComplete="off" type="checkbox" checked={includeAudio}
                disabled={mode === 'compressing' || Boolean(candidate) || saving}
                onChange={event => setIncludeAudio(event.target.checked)} />
              Include original audio (if present)
            </label>
          )}
          {editable && !uncertain && mode !== 'compressing' && !candidate && (
            <div className="exercise-video-choices">
              <label className="primary-button exercise-video-file-action">
                Record
                <input autoComplete="off"
                  type="file"
                  accept="video/*"
                  capture="environment"
                  aria-label={`Record new video for ${exercise.name}`}
                  onCancelCapture={() => setMode('no-recording')}
                  onChange={event => chooseVideoFile(event, 'recorded')}
                />
              </label>
              <label className="secondary-button exercise-video-file-action">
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

          {candidate && !candidate.processed && <p role="status">Conversion was unavailable. This is the original file: captions and your audio option have not been applied. Cancel to choose another clip or browser.</p>}
          {error && <p className="validation-copy" role="alert">{error}</p>}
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
