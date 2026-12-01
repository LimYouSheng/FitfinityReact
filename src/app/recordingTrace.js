// Opt-in, tab-local diagnostics. Never accept arbitrary objects, URLs or error messages.
const key = 'fitfinity:recording-trace:v1'
export const RECORDING_TRACE_CHANGED = 'fitfinity:recording-trace-changed'
const limit = 400
const lifetime = 24 * 60 * 60 * 1000
let memory
const attempts = new WeakMap()
export const associateRecordingFile = (file, attempt) => { if (recordingTraceEnabled()) attempts.set(file, attempt) }
export const recordingAttemptForFile = file => file && attempts.get(file) || null
const read = () => {
  if (memory && Date.now() - memory.createdAt < lifetime) return memory
  memory = undefined
  try {
    const value = JSON.parse(sessionStorage.getItem(key))
    if (value?.version === 1 && Date.now() - value.createdAt < lifetime && Array.isArray(value.events)) memory = value
    else sessionStorage.removeItem(key)
  } catch { /* Diagnostics must never block recording when storage is unavailable. */ }
  return memory ??= { version: 1, enabled: false, createdAt: Date.now(), events: [] }
}
const persist = () => {
  const previous = memory.storageAvailable
  try { memory.storageAvailable = true; sessionStorage.setItem(key, JSON.stringify(memory)) } catch { memory.storageAvailable = false }
  if (previous !== undefined && previous !== memory.storageAvailable) window.dispatchEvent(new Event(RECORDING_TRACE_CHANGED))
}
export const recordingTraceEnabled = () => read().enabled === true
export const recordingTraceSnapshot = () => structuredClone(read())
const safeError = error => ({
  errorName: ['AbortError', 'NotAllowedError', 'NotSupportedError', 'InvalidStateError', 'SecurityError', 'Error', 'ApiError'].includes(error?.name) ? error.name : 'Other',
  errorCode: ['NETWORK_ERROR', 'SESSION_CHANGED', 'SESSION_EXPIRED', 'VERSION_CONFLICT', 'SAVE_UNCERTAIN', 'SAVE_EXPIRED', 'MEDIA_MISSING', 'API_RESPONSE', 'INVALID_REQUEST', 'SAVE_PENDING'].includes(error?.code) ? error.code : 'Other',
  ...(Number.isInteger(error?.status) ? { status: error.status } : {}),
})

/** Explicit scalar allowlist; supplied media/identity/error text is never serialized. */
export function traceRecording(attempt, event, detail = {}) {
  if (!recordingTraceEnabled()) return
  const fields = {}
  for (const field of ['bytes', 'duration', 'progress', 'readyState', 'mediaError', 'status']) {
    if (Number.isFinite(detail[field])) fields[field] = detail[field]
  }
  for (const field of ['hasFile', 'candidate', 'saving', 'uncertain', 'hasError', 'processed', 'includeAudio', 'hidden', 'persisted', 'hasPreview']) {
    if (typeof detail[field] === 'boolean') fields[field] = detail[field]
  }
  if (typeof detail.mime === 'string') fields.mime = ['video/mp4', 'video/webm', 'video/quicktime', 'video/3gpp'].includes(detail.mime.split(';')[0]) ? detail.mime.split(';')[0] : 'other'
  if (detail.error) Object.assign(fields, safeError(detail.error))
  const data = read()
  data.events.push({ attempt: typeof attempt === 'string' && /^[a-f0-9-]{36}$/.test(attempt) ? attempt : null, event, at: Date.now(), elapsed: performance.now(), page: performance.timeOrigin, ...fields })
  data.events = data.events.slice(-limit)
  persist()
}
export function startRecordingTrace() {
  memory = { version: 1, enabled: true, createdAt: Date.now(), events: [] }
  traceRecording(null, 'trace.started')
  window.dispatchEvent(new Event(RECORDING_TRACE_CHANGED))
}
export function stopRecordingTrace() {
  traceRecording(null, 'trace.stopped')
  read().enabled = false; persist()
  window.dispatchEvent(new Event(RECORDING_TRACE_CHANGED))
}
export function clearRecordingTrace() {
  memory = undefined
  try { sessionStorage.removeItem(key) } catch { /* Best effort for unavailable storage. */ }
  window.dispatchEvent(new Event(RECORDING_TRACE_CHANGED))
}
export function beginRecordingAttempt(source) {
  if (!recordingTraceEnabled()) return null
  const id = crypto.randomUUID()
  traceRecording(id, source === 'recorded' ? 'camera.requested' : 'attachment.requested')
  return id
}
export function recordingStep(attempt, stage, operation) {
  if (!recordingTraceEnabled()) return operation()
  return (async () => {
    traceRecording(attempt, `${stage}.started`)
    try {
      const result = await operation()
      traceRecording(attempt, `${stage}.finished`)
      return result
    } catch (error) {
      traceRecording(attempt, `${stage}.failed`, { error })
      throw error
    }
  })()
}


/** User-triggered local export; no diagnostic traffic is sent to a server. */
export function downloadRecordingTrace() {
  const url = URL.createObjectURL(new Blob([JSON.stringify(recordingTraceSnapshot(), null, 2)], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url; link.download = 'recording-trace.json'; link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
