import { MAX_PREPARED_EXERCISE_VIDEO_BYTES } from '../../app/video.js'

/** Preserve acronyms and brand spelling while formatting exercise titles for clients. */
export function exerciseTitle(name) {
  return name.replace(/[A-Za-z0-9]+/g, (word, index) => {
    if (/\d/.test(word)) return word
    if (/^(db|kb|dl|rdl|lpd|trx)$/i.test(word)) return word.toUpperCase()
    if (/^vipr$/i.test(word)) return 'ViPR'
    if (index && /^(and|or|to|with|a|an|of|on|the|for|in)$/i.test(word)) return word.toLowerCase()
    return word.charAt(0).toUpperCase() + word.slice(1)
  })
}

export async function shareableRecording(blob, signal) {
  const { portableVideo } = await import('./portableVideo.js')
  return portableVideo(blob, signal)
}

/** If a device cannot convert, retain the captured bytes. Sharing always verifies independently. */
export async function prepareCapture(prepared, signal) {
  if (!prepared.processed || prepared.normalized) return prepared
  try {
    const blob = await shareableRecording(prepared.blob, signal)
    if (blob.size <= MAX_PREPARED_EXERCISE_VIDEO_BYTES) {
      return { ...prepared, blob, normalized: true, name: prepared.name.replace(/\.[^.]+$/, '') + '.mp4' }
    }
  } catch {
    signal?.throwIfAborted()
  }
  return prepared
}
