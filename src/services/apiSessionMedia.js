import { checkOtherSession, requireSessionVersion } from './sessionRecovery.js'
import { MAX_EXERCISE_VIDEO_BYTES, recordingMetadataError, exerciseVideoFileValidation } from '../app/video.js'
import { interruptedWrite } from './confirmReceipt.js'
import { ApiError } from './apiClient.js'
import { fileDigest, getProtectedMedia, putLibraryMedia } from './apiLibraryMedia.js'

const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value)
const stamp = value => typeof value === 'string' && Number.isFinite(Date.parse(value))
const positive = value => Number.isSafeInteger(value) && value > 0
const hash = value => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value)
const fail = () => { throw new ApiError('API_RESPONSE', 'The recording could not be verified.') }
const base = '/api/session-media'
const path = input => `/api/sessions/${input.sessionId}/exercises/${input.exerciseId}/video`
const validTarget = input => uuid(input?.sessionId) && uuid(input.exerciseId)
const mediaValid = value => value === null || value && uuid(value.id) && typeof value.name === 'string' && ['video/mp4', 'video/webm', 'video/quicktime'].includes(value.type) && positive(value.size) && value.size <= MAX_EXERCISE_VIDEO_BYTES && stamp(value.attachedAt) && stamp(value.expiresAt) && Date.parse(value.expiresAt) > Date.parse(value.attachedAt)
const reviewValid = value => validTarget(value) && positive(value.version) && hash(value.expected) && mediaValid(value.media)

/** Retain each booking's original recording command and file across ambiguous responses. */
export function sessionMediaCommands(http, actionSession, fetchImpl = globalThis.fetch) {
  const attempts = new Map()
  let starting = null
  const active = attempt => attempt && attempts.get(attempt.body.sessionId) === attempt
  const retire = attempt => {
    if (!active(attempt)) return
    attempts.delete(attempt.body.sessionId)
    attempt.release?.()
  }
  const subjects = generation => [...attempts.values()].filter(attempt => attempt.generation === generation && !attempt.inFlight).map(attempt => attempt.body.sessionId)
  http.trackSessionIntent?.({
    subjects,
    subject: generation => subjects(generation)[0] ?? null,
    retire(id, generation) {
      if (starting?.generation === generation && starting.id === id) starting.revoked = true
      const pending = attempts.get(id)
      if (pending?.generation === generation) {
        pending.revoked = true
        retire(pending)
      }
    },
  })
  const requireAccess = attempt => {
    if (attempt.revoked) throw new ApiError('not_found', 'This session is no longer available.', 404)
  }
  const assertCurrent = generation => { if (http.generation() !== generation) throw new ApiError('SESSION_CHANGED', 'Your sign-in changed.') }
  const current = async generation => {
    const session = await actionSession(generation)
    for (const pending of attempts.values()) if (pending.generation !== session.sessionGeneration) retire(pending)
    return session
  }
  const options = attempt => {
    assertCurrent(attempt.generation)
    requireAccess(attempt)
    return { csrf: true, expectedGeneration: attempt.generation, idempotencyKey: attempt.key }
  }
  const accept = (attempt, value, recovered = false) => {
    assertCurrent(attempt.generation)
    requireAccess(attempt)
    if (!value || value.sessionId !== attempt.body.sessionId || value.exerciseId !== attempt.body.exerciseId || !positive(value.version) || value.version <= attempt.reviewed.version || !stamp(value.savedAt) || !mediaValid(value.media)) fail()
    if (attempt.body.remove ? value.media !== null : !value.media || value.media.name !== attempt.body.upload.name || value.media.type !== attempt.body.upload.type || value.media.size !== attempt.body.upload.size) fail()

    if (recovered) http.reconcileMutation?.(base, attempt.generation)
    retire(attempt)
    return value
  }
  const inspect = async (attempt, signal, other) => {
    try {
      const value = await http.get(`${base}/intents/${attempt.key}`, { expectedGeneration: attempt.generation, readPriority: 'recovery', ...(signal && { signal }) })
      if (signal?.aborted) return null
      assertCurrent(attempt.generation)
      requireAccess(attempt)
      if (!value || value.key !== attempt.key || !['pending', 'completed', 'expired'].includes(value.state) || !stamp(value.uploadUntil) || (value.state === 'completed') !== (value.result !== null)) fail()
      if (value.state === 'expired') { retire(attempt); throw new ApiError('SAVE_EXPIRED', 'Review the recording again because the original save expired.', 409) }
      return value.state === 'completed' ? accept(attempt, value.result, true) : null
    } catch (error) {
      if (error.code !== 'not_found' || attempt.revoked) throw error
      if (signal?.aborted) return null
      await http.verifySessionAccess?.(attempt.body.sessionId, attempt.generation)
      requireAccess(attempt)
      // A missing receipt alone cannot settle an interrupted removal. Only
      // retire it when a newer plan also no longer offers its original target.
      if (attempt.body.remove && other?.sessionId === attempt.body.sessionId && other.expectedVersion > attempt.reviewed.version) {
        try {
          await http.get(path(attempt.body) + '/review', { expectedGeneration: attempt.generation, ...(signal && { signal }) })
        } catch (failure) {
          if (failure.code !== 'not_found') throw failure
          if (!signal?.aborted) retire(attempt)
        }
      }
      return null
    }
  }
  const confirm = (attempt, delays, other) => http.confirmReceipt(async signal => {
    const result = await inspect(attempt, signal, other)
    return { found: Boolean(result), result }
  }, () => active(attempt) && !attempt.revoked && http.generation() === attempt.generation, delays)
  // Only a deliberate Save/Remove can continue a previous upload. An interrupted
  // response checks the private intent without issuing a second write.
  const write = async (attempt, continuing = false) => {
    const { body, file, generation } = attempt
    const commit = async () => accept(attempt, await http.post(`${base}/intents/${attempt.key}/commit`, {}, options(attempt)))
    try {
      await http.post(`${base}/intents`, body, options(attempt))
      if (file) {
        if (continuing) {
          try { return await commit() }
          catch (error) { if (error.code !== 'MEDIA_MISSING') throw error }
        }
        const lease = await http.post(`${base}/intents/${attempt.key}/upload`, {}, options(attempt))
        await putLibraryMedia(fetchImpl, lease, file, body.upload.sha256, () => { assertCurrent(generation); requireAccess(attempt) })
      }
      return await commit()
    } catch (error) {
      if (error.status >= 400 && error.status < 500 && error.code !== 'MEDIA_MISSING') retire(attempt)
      else if (active(attempt) && http.confirmReceipt && (interruptedWrite(error) ||
          ['UPLOAD_UNCERTAIN', 'MEDIA_MISSING'].includes(error.code) || error instanceof TypeError)) {
        const receipt = await confirm(attempt)
        if (receipt?.found) return receipt.result
        assertCurrent(generation)
        requireAccess(attempt)
        throw new ApiError('SAVE_UNCERTAIN', 'We couldn’t confirm the recording change.')
      }
      throw error
    }
  }
  const commands = {
    async review(input, generation) {
      if (!validTarget(input) || !positive(input.expectedVersion)) throw new ApiError('INVALID_REQUEST', 'Choose a valid session before managing its recording.', 422)
      await current(generation)
      for (const attempt of attempts.values()) {
        if (attempt.inFlight || (attempt.body.sessionId === input.sessionId && attempt.body.exerciseId === input.exerciseId)) continue
        // Reconcile an older exercise by receipt only, never by replaying its write.
        attempt.inFlight = true
        try { await checkOtherSession(() => http.confirmReceipt ? confirm(attempt, [0], input) : inspect(attempt, undefined, input)) }
        finally { attempt.inFlight = false }
      }
      const pending = attempts.get(input.sessionId)
      if (pending) {
        if (pending.body.exerciseId !== input.exerciseId) throw new ApiError('SAVE_UNCERTAIN', 'We couldn’t confirm the previous recording change for this session.')
        return { reviewed: pending.reviewed, uncertain: true, remove: pending.body.remove,
          candidate: pending.file && { blob: pending.file, name: pending.body.upload.name, duration: pending.body.duration,
            source: pending.body.source, audioIncluded: pending.body.audioIncluded, processed: pending.body.processingStatus === 'complete' } }
      }
      const viewed = await http.get(`${path(input)}/review`, { expectedGeneration: generation })
      if (!reviewValid(viewed) || viewed.sessionId !== input.sessionId || viewed.exerciseId !== input.exerciseId) fail()
      requireSessionVersion(viewed.version, input.expectedVersion)
      return { reviewed: viewed, uncertain: false, remove: false }
    },
    async save(input, generation, remove = false) {
      if (starting || attempts.get(input?.sessionId)?.inFlight) throw new ApiError('SAVE_PENDING', 'The original recording save is still running.')
      if (!validTarget(input) || !reviewValid(input.reviewed) || input.reviewed.sessionId !== input.sessionId || input.reviewed.exerciseId !== input.exerciseId) throw new ApiError('INVALID_REQUEST', 'Review this recording before saving.', 422)
      starting = { id: input.sessionId, generation }
      let attempt
      try {
        await current(generation)
        if (attempts.has(input.sessionId)) throw new ApiError('SAVE_UNCERTAIN', 'The previous recording change is still pending.')
        const supplied = remove ? null : input.file
        // MediaRecorder may add codec parameters; sign the canonical container MIME type
        // while preserving the exact bytes for independent server verification.
        const type = supplied instanceof Blob ? supplied.type.split(';', 1)[0].trim() : ''
        const file = supplied instanceof Blob ? supplied.slice(0, supplied.size, type) : supplied
        if (!remove && (!(file instanceof Blob) || exerciseVideoFileValidation(file))) throw new ApiError('INVALID_REQUEST', 'Choose a supported non-empty video up to 10 MB.', 422)
        const metadata = input.metadata ?? {}
        const name = metadata.name || supplied?.name || 'Training video'
        const issue = !remove && recordingMetadataError({ ...metadata, name })
        if (issue) throw new ApiError('INVALID_REQUEST', issue, 422)
        const body = { sessionId: input.sessionId, exerciseId: input.exerciseId, expected: input.reviewed.expected, remove,
          upload: file ? { name, type: file.type, size: file.size, sha256: await fileDigest(file) } : null,
          duration: metadata.duration ?? null, source: metadata.source ?? 'attached', caption: metadata.caption ?? '',
          processingStatus: metadata.processingStatus ?? 'deferred', audioIncluded: metadata.audioIncluded ?? null }
        assertCurrent(generation)
        requireAccess(starting)
        attempt = { key: crypto.randomUUID(), body, file, reviewed: structuredClone(input.reviewed), generation, inFlight: true }
        attempt.release = http.holdUpdate?.(() => retire(attempt))
        attempts.set(input.sessionId, attempt)
        return await write(attempt)
      } catch (error) {
        if (attempt && active(attempt) && error instanceof Error) error.commandPending = true
        throw error
      } finally { starting = null; if (attempt) attempt.inFlight = false }
    },
    async resume(input, generation) {
      await current(generation)
      const attempt = attempts.get(input.sessionId)
      if (!attempt || attempt.inFlight || attempt.body.sessionId !== input.sessionId || attempt.body.exerciseId !== input.exerciseId) throw new ApiError('SAVE_PENDING', 'This recording is no longer available.')
      attempt.inFlight = true
      try {
        const saved = await inspect(attempt)
        if (saved) return saved
        return await write(attempt, true)
      } catch (error) {
        if (active(attempt) && error instanceof Error) error.commandPending = true
        throw error
      } finally { attempt.inFlight = false }
    },
    async load(input, generation) {
      if (!validTarget(input)) throw new ApiError('INVALID_REQUEST', 'Choose a session recording.', 422)
      let media
      if (input.forExport) {
        const { reviewed, uncertain } = await commands.review(input, generation)
        if (uncertain || !reviewed.media) fail()
        media = reviewed.media
      } else await current(generation)
      const blob = await getProtectedMedia(http, fetchImpl, path(input), generation, () => assertCurrent(generation),
        { maximum: MAX_EXERCISE_VIDEO_BYTES, recording: true, expectedAsset: media?.id })
      if (!media) return blob
      if (!blob || media.type !== blob.type || media.size !== blob.size) fail()
      return { blob, expiresAt: media.expiresAt }
    },
  }
  return commands
}
