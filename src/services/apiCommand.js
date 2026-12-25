import { ApiError } from './apiClient.js'


// Only describe the outcome of the actual write. A failed receipt lookup does
// not establish that the original save failed, and a hidden record is not proof
// of a particular permission change.
function writeFailure(error, label) {
  if (!(error instanceof ApiError)) return error
  let message
  if (error.status === 403 && error.code === 'forbidden') {
    message = `${label} not saved. ${error.message}`
  } else if (error.status === 404 && error.code === 'not_found') {
    message = `${label} not saved. This record is no longer available to you. Reopen the list to check your access.`
  } else if (error.status === 409 && error.code === 'state_conflict') {
    message = `${label} not saved. ${error.message}`
  } else if (error.code === 'NETWORK_ERROR' && error.requestMethod === 'POST') {
    message = `Connection interrupted. We couldn't confirm the ${label.toLowerCase()} save. Check the original request before trying again.`
  } else return error
  return Object.assign(new ApiError(error.code, message), error)
}

/** Retain one uncertain command per login; reconcile without automatic resubmission. */
export function reconciledCommand(http, actionSession, { path, receiptPath, validate, bodyFor = input => input, label, roles = ['owner', 'admin'], allowed = user => roles.includes(user.role), keyFor = () => crypto.randomUUID(), complete = () => true, committed = () => {}, reconciled = () => {}, definitiveRejection = error => error.status >= 400 && error.status < 500 }) {
  let pending = null
  const retireAttempt = attempt => {
    if (pending !== attempt || !attempt) return
    pending = null
    attempt.release?.()
  }
  const sessionFor = async (expectedGeneration, verify = actionSession) => {
    const { user, sessionGeneration } = await verify(expectedGeneration)
    if (!allowed(user)) throw new ApiError('forbidden', `${label} is unavailable for this account.`, 403)
    if (pending?.generation !== sessionGeneration) retireAttempt(pending)
    return sessionGeneration
  }
  const accept = (attempt, saved, receipt = false) => {
    if (!complete(saved)) throw new ApiError('SAVE_PENDING', `${label} is still being checked. Check the original request again.`)
    if (!receipt) committed(saved, attempt.body, attempt.generation)
    else {
      http.reconcileMutation?.(path(attempt.body), attempt.generation)
      reconciled(saved, attempt.body, attempt.generation)
    }
    retireAttempt(attempt)
    return saved
  }
  const readReceipt = async (attempt, generation) => {
    try {
      const value = validate(await http.get(`${typeof receiptPath === 'function' ? receiptPath(attempt.body) : receiptPath}/${attempt.key}`, { expectedGeneration: generation , readPriority: 'recovery' }), attempt.body)
      return complete(value) ? { found: true, result: accept(attempt, value, true) } : { found: false }
    }
    catch (error) {
      if (['APPROVAL_PENDING', 'approval_closed'].includes(error.code)) retireAttempt(attempt)
      if (error.code !== 'not_found') throw error
      return { found: false }
    }
  }
  http.trackSessionIntent?.({
    subject: generation => pending?.generation === generation && !pending.inFlight ? pending.body.sessionId : null,
    async retire(id, generation) {
      const attempt = pending
      if (attempt?.generation !== generation || attempt.body.sessionId !== id) return
      // An outgoing Trainer can still confirm their own successful handoff.
      // Never resubmit after revocation, even if a receipt read is in flight.
      retireAttempt(attempt)
      attempt.revoked = true
      if (attempt.body.kind === 'trainer' && !attempt.inFlight) await readReceipt(attempt, generation).catch(() => {})
    },
  })
  const command = async (input, expectedGeneration) => {
    const sessionGeneration = await sessionFor(expectedGeneration)
    const body = structuredClone(input)
    const fingerprint = JSON.stringify(body)
    if (pending && pending.fingerprint !== fingerprint) throw new ApiError('SAVE_UNCERTAIN', `Check the previous ${label.toLowerCase()} save with its original values before making another change.`)
    const attempt = pending ?? { fingerprint, body, key: keyFor(body), generation: sessionGeneration }
    if (pending?.inFlight) throw new ApiError('SAVE_PENDING', `${label} is still saving.`)
    const retrying = Boolean(pending)
    if (!retrying) attempt.release = http.holdUpdate?.(() => retireAttempt(attempt))
    pending = attempt
    attempt.inFlight = true
    try {
      if (retrying) {
        const receipt = await readReceipt(attempt, sessionGeneration)
        if (receipt.found) return receipt.result
        if (attempt.body.sessionId && !attempt.revoked) await http.verifySessionAccess?.(attempt.body.sessionId, sessionGeneration)
        if (attempt.revoked) throw new ApiError('not_found', 'This session is no longer available.', 404)
        // Hold the guard across the receipt read: concurrent retries must not
        // both reach POST, even though the server also enforces idempotency.
      }
      try { return accept(attempt, validate(await http.post(path(attempt.body), bodyFor(attempt.body), { csrf: true, idempotencyKey: attempt.key, expectedGeneration: sessionGeneration }), attempt.body)) }
      catch (error) {
        // Only a definitive write rejection retires an uncertain command.
        if (definitiveRejection(error)) retireAttempt(attempt)
        throw writeFailure(error, label)
      }
    } finally { attempt.inFlight = false }
  }
  command.reconcile = async (expectedGeneration, { receiptSession, retireDeniedReceipt = false } = {}) => {
    const attempt = pending
    const generation = await sessionFor(expectedGeneration, receiptSession)
    if (!attempt || attempt !== pending || attempt.inFlight) return null
    try {
      const receipt = await readReceipt(attempt, generation)
      return receipt.found ? { input: structuredClone(attempt.body), result: receipt.result } : null
    } catch (error) {
      // Only an explicit denial from this receipt endpoint can retire its original attempt.
      if (!retireDeniedReceipt || error.status !== 403 || error.code !== 'forbidden') throw error
      if (!attempt.inFlight) retireAttempt(attempt)
      return null
    }
  }
  // Background snapshots must not replace the active editor with recovery UI.
  command.hasPending = generation => pending !== null && pending.generation === generation && !pending.inFlight
  command.pendingInput = generation => command.hasPending(generation) ? structuredClone(pending.body) : null
  return command
}
