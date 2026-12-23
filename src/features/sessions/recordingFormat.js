import { MAX_PREPARED_EXERCISE_VIDEO_BYTES } from '../../app/video.js'

export { exerciseTitle } from '../../utils/reportText.js'

export async function shareableRecording(blob, signal, options) {
  const { portableVideo } = await import('./portableVideo.js')
  return portableVideo(blob, signal, options)
}

/** If a device cannot convert, retain the captured bytes. Sharing always verifies independently. */
export async function prepareCapture(prepared, signal) {
  if (!prepared.processed || prepared.normalized) return prepared
  try {
    const blob = await shareableRecording(prepared.blob, signal, { forSave: true })
    if (blob.size <= MAX_PREPARED_EXERCISE_VIDEO_BYTES) {
      return { ...prepared, blob, normalized: true, name: prepared.name.replace(/\.[^.]+$/, '') + '.mp4' }
    }
  } catch {
    signal?.throwIfAborted()
  }
  return prepared
}
