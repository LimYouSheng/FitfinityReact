import { settledRequest } from './apiCommand.js'
import { interruptedWrite } from './confirmReceipt.js'
import { ApiError } from './apiClient.js'
import { exerciseDraftErrors, exerciseMediaError } from '../app/exerciseCatalog.js'
import { fileDigest, getLibraryMedia, putLibraryMedia } from './apiLibraryMedia.js'

const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value)
const stamp = value => typeof value === 'string' && Number.isFinite(Date.parse(value))
const fail = () => { throw new ApiError('API_RESPONSE', 'The exercise save could not be verified.') }
const base = '/api/exercise-library'
const normalized = value => String(value ?? '').trim().replace(/\s+/g, ' ')

export function libraryExercise(value) {
  if (!value || Object.keys(value).length !== 9 || !uuid(value.id) || !Number.isSafeInteger(value.version) || value.version < 1 || typeof value.name !== 'string' || !value.name || typeof value.category !== 'string' || typeof value.description !== 'string' || !['active', 'inactive'].includes(value.status) || !stamp(value.createdAt) || !stamp(value.updatedAt)) fail()
  const media = value.media
  if (media !== null && (!media || Object.keys(media).length !== 4 || !uuid(media.id) || typeof media.name !== 'string' || typeof media.type !== 'string' || !Number.isSafeInteger(media.size) || media.size < 1 || media.size > 50 * 1024 * 1024)) fail()
  return structuredClone(value)
}

/** Keep the original file and key per login and exercise. Receipt reads never upload or commit. */
export function exerciseLibraryCommands(http, actionSession, fetchImpl = globalThis.fetch) {
  const attempts = new Map(), starting = new Set()
  const keyFor = (generation, id) => JSON.stringify([generation, id])
  const entries = (generation, id) => id === undefined
    ? [...attempts.values()].filter(attempt => attempt.generation === generation)
    : [attempts.get(keyFor(generation, id))].filter(Boolean)
  const retained = attempt => Boolean(attempt && attempts.get(attempt.scope) === attempt)
  const retire = attempt => {
    if (!retained(attempt)) return
    attempts.delete(attempt.scope)
    attempt.release?.()
  }
  const assertCurrent = generation => { if (http.generation() !== generation) throw new ApiError('SESSION_CHANGED', 'Your sign-in changed. Reload before continuing.') }
  const sessionFor = async generation => {
    const session = await actionSession(generation)
    for (const attempt of attempts.values()) if (attempt.generation !== session.sessionGeneration) retire(attempt)
    return session
  }
  const accept = (attempt, value, recovered = false) => {
    const saved = libraryExercise(value), body = attempt.body
    if ((body.id && saved.id !== body.id) || saved.version !== (body.expectedVersion ?? 0) + 1 || saved.name !== body.name || saved.category !== body.category || saved.description !== body.description || saved.status !== body.status || (body.removeMedia && saved.media !== null) || (body.upload && (!saved.media || saved.media.name !== body.upload.name || saved.media.type !== body.upload.type || saved.media.size !== body.upload.size))) fail()
    if (recovered) http.reconcileMutation?.(base, attempt.generation)
    retire(attempt)
    return saved
  }
  const inspect = async (attempt, signal) => {
    try {
      const viewed = await http.get(`${base}/save-intents/${attempt.key}`, { expectedGeneration: attempt.generation, readPriority: 'recovery', ...(signal && { signal }) })
      if (signal?.aborted || !retained(attempt)) return null
      if (!viewed || Object.keys(viewed).length !== 4 || viewed.key !== attempt.key || !['pending', 'completed', 'expired'].includes(viewed.state) || !stamp(viewed.uploadUntil) || (viewed.state === 'completed') !== (viewed.result !== null)) fail()
      if (viewed.state === 'expired') { retire(attempt); throw new ApiError('SAVE_EXPIRED', 'The original upload expired. Review a new exercise save.', 409) }
      return viewed.state === 'completed' ? accept(attempt, viewed.result, true) : null
    } catch (error) {
      if (['APPROVAL_PENDING', 'approval_closed'].includes(error.code)) retire(attempt)
      if (error.code === 'not_found') return null
      throw error
    }
  }
  const inspectOnce = async attempt => {
    if (!http.confirmReceipt) return inspect(attempt)
    const receipt = await http.confirmReceipt(async signal => ({
      found: true, result: await inspect(attempt, signal),
    }), () => retained(attempt), [0])
    if (!receipt) throw new ApiError('SAVE_UNCERTAIN', 'We couldn’t confirm the exercise save.')
    return receipt.result
  }
  const optionsFor = attempt => ({ csrf: true, expectedGeneration: attempt.generation, idempotencyKey: attempt.key })
  const commands = {
    async catalogue(generation) {
      await sessionFor(generation)
      return commands.readCatalogue(generation)
    },
    // Aggregate reads already verified this generation; standalone reads still use catalogue.
    async readCatalogue(generation) {
      assertCurrent(generation)
      const value = await http.get(base, { expectedGeneration: generation })
      if (!Array.isArray(value?.items) || !Array.isArray(value.categories) || value.categories.some(v => typeof v !== 'string')) fail()
      const items = value.items.map(libraryExercise)
      if (new Set(items.map(v => v.id)).size !== items.length) fail()
      return { items, categories: value.categories }
    },
    async save(input, generation) {
      const scope = keyFor(generation, input.id ?? 'new')
      if (starting.has(scope)) throw new ApiError('SAVE_PENDING', 'The exercise save is still running.')
      starting.add(scope)
      let attempt
      try {
        const { user, sessionGeneration } = await sessionFor(generation)
        if (!['owner', 'admin'].includes(user.role)) throw new ApiError('forbidden', 'Operational access is required.', 403)
        const file = input.mediaFile ?? null
        const draftError = Object.values(exerciseDraftErrors(input.draft ?? {}, [], input.id, null))[0]
        if (draftError) throw new ApiError('INVALID_REQUEST', draftError, 422)
        if (file && input.removeMedia) throw new ApiError('INVALID_REQUEST', 'Choose either a replacement or removal.', 422)
        if (file && (!(file instanceof Blob) || exerciseMediaError(file))) throw new ApiError('INVALID_REQUEST', 'Choose a supported non-empty attachment up to 50 MB.')
        const body = { id: input.id ?? null, expectedVersion: input.expectedVersion ?? null,
          name: normalized(input.draft?.name), category: input.draft?.category, description: String(input.draft?.description ?? '').trim(), status: input.draft?.status,
          removeMedia: input.removeMedia === true, upload: file ? { name: file.name || 'Exercise media', type: file.type, size: file.size, sha256: await fileDigest(file) } : null }
        assertCurrent(sessionGeneration)
        const pending = attempts.get(scope)
        if (input.retryOnly && !pending) throw settledRequest()
        const fingerprint = JSON.stringify(body)
        if (pending && pending.fingerprint !== fingerprint) throw new ApiError('SAVE_UNCERTAIN', 'The original exercise save is still unconfirmed.')
        attempt = pending ?? { key: crypto.randomUUID(), scope, body, file, input: structuredClone(input), fingerprint, generation: sessionGeneration }
        const resumed = Boolean(pending)
        if (!pending) attempt.release = http.holdUpdate?.(() => retire(attempt))
        attempts.set(scope, attempt); attempt.inFlight = true
        if (resumed) {
          const saved = await inspectOnce(attempt)
          if (saved) return saved
          if (!retained(attempt)) throw settledRequest()
        }
        await http.post(`${base}/save-intents`, attempt.body, optionsFor(attempt))
        if (resumed) {
          try { return accept(attempt, await http.post(`${base}/save-intents/${attempt.key}/commit`, {}, optionsFor(attempt))) }
          catch (error) { if (error.code !== 'MEDIA_MISSING') throw error }
        }
        if (attempt.file) {
          const lease = await http.post(`${base}/save-intents/${attempt.key}/upload`, {}, optionsFor(attempt))
          await putLibraryMedia(fetchImpl, lease, attempt.file, attempt.body.upload.sha256, () => assertCurrent(sessionGeneration))
        }
        return accept(attempt, await http.post(`${base}/save-intents/${attempt.key}/commit`, {}, optionsFor(attempt)))
      } catch (error) {
        if (error.status >= 400 && error.status < 500 && error.code !== 'MEDIA_MISSING') retire(attempt)
        else if (retained(attempt) && http.confirmReceipt && (interruptedWrite(error) || error.code === 'UPLOAD_UNCERTAIN' || error instanceof TypeError)) {
          const receipt = await http.confirmReceipt(async signal => {
            const result = await inspect(attempt, signal)
            return { found: Boolean(result), result }
          }, () => retained(attempt))
          if (receipt?.found) return receipt.result
          if (retained(attempt)) throw Object.assign(new ApiError('SAVE_UNCERTAIN', 'We couldn’t confirm the exercise save.'), { commandPending: true })
        }
        if (error instanceof Error) error.commandPending = retained(attempt) || Boolean(input.retryOnly && attempts.has(scope))
        throw error
      } finally { starting.delete(scope); if (attempt) attempt.inFlight = false }
    },
    async recover(generation, id) {
      await sessionFor(generation)
      let saved = null
      for (const attempt of entries(generation, id)) {
        if (!attempt.inFlight) saved = await inspectOnce(attempt) ?? saved
      }
      return saved
    },
    hasPending(generation, id) { return entries(generation, id).length > 0 },
    pendingInput(generation, id) {
      const attempt = entries(generation, id).find(value => !value.inFlight)
      if (!attempt) return null
      const draft = structuredClone(attempt.input)
      if (attempt.file) draft.mediaFile = attempt.file
      return draft
    },
    async loadMedia({ id }, generation) {
      if (!uuid(id)) fail()
      await sessionFor(generation)
      return getLibraryMedia(http, fetchImpl, id, generation, () => assertCurrent(generation))
    },
  }
  return commands
}
