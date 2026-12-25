import { ApiError } from './apiClient.js'
import { confirmedCommands } from './confirmedCommands.js'
import { scopedCommands } from './scopedCommands.js'
import { interruptedWrite } from './confirmReceipt.js'

export function settledRequest() {
  return Object.assign(new ApiError('SAVE_SETTLED', 'This request has already closed.', 409), { commandPending: false })
}

// Only describe the outcome of the actual write. A failed receipt lookup does
// not establish that the original save failed, and a hidden record is not proof
// of a particular permission change.
function writeFailure(error, label) {
  if (!(error instanceof ApiError)) return error
  let message
  if (error.status === 404 && error.code === 'not_found') {
    message = `${label} wasn’t saved because the record is unavailable.`
  } else if (error.status === 409 && error.code === 'state_conflict' &&
    error.message === 'Record changed or is read-only. Refresh and review it.') {
    message = `${label} wasn’t saved because the record changed or is read-only.`
  } else if (error.code === 'NETWORK_ERROR' && error.requestMethod === 'POST') {
    message = `We couldn't confirm the ${label.toLowerCase()} save because the connection dropped.`
  } else return error
  return Object.assign(new ApiError(error.code, message), error)
}

/** Retain uncertain work per login and target without automatic resubmission. */
export function reconciledCommand(http, actionSession, options) {
  // An idle receipt check can finish just after its editor reopens. Hand that
  // exact result to the waiting editor once, never to a fresh submission.
  const completed = confirmedCommands(http, options.scopeFor)
  const create = transport => singleCommand(transport, actionSession, completed, options)
  return options.scopeFor ? scopedCommands(http, options.scopeFor, create, completed) : create(http)
}

function singleCommand(http, actionSession, completed, { path, receiptPath, needKey = false, validate, bodyFor = input => input, label, roles = ['owner', 'admin'], allowed = user => roles.includes(user.role), keyFor = () => crypto.randomUUID(), complete = () => true, resumeProvisioning = false, beforeRetry, committed = () => {}, reconciled = () => {}, definitiveRejection = error => error.status >= 400 && error.status < 500, definitiveReceiptRejection = () => false }) {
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
    if (!complete(saved)) throw new ApiError('SAVE_PENDING', `${label} is still being checked.`)
    const args = [saved, attempt.body, attempt.generation]
    if (needKey) args.push(attempt.key)
    if (!receipt) committed(...args)
    else {
      http.reconcileMutation?.(path(attempt.body), attempt.generation)
      reconciled(...args)
      if (!attempt.inFlight && !attempt.revoked && !attempt.body.files) {
        completed.remember(attempt, saved)
      }
    }
    retireAttempt(attempt)
    return saved
  }
  const fetchReceipt = async (attempt, generation, retrying, signal) => {
    try {
      const response = await http.get(`${typeof receiptPath === 'function' ? receiptPath(attempt.body) : receiptPath}/${attempt.key}`, { expectedGeneration: generation, readPriority: 'recovery', ...(signal && { signal }) })
      // The outgoing Trainer may read the receipt for the transfer that ended
      // their access. No other retired command may settle a late response.
      const outgoing = attempt.revoked && attempt.body.kind === 'trainer'
      if (signal?.aborted || attempt.grantLost || (pending !== attempt && !outgoing)) return { found: false }
      const value = validate(response, attempt.body)
      return complete(value) ? { found: true, result: accept(attempt, value, true) } : { found: false, processing: true }
    }
    catch (error) {
      if (['APPROVAL_PENDING', 'approval_closed'].includes(error.code)
        || ((retrying || !attempt.inFlight) && definitiveReceiptRejection(error))) retireAttempt(attempt)
      if (error.code !== 'not_found') throw error
      return { found: false }
    }
  }
  // A reopened editor can overlap a passive read started during navigation.
  // They must share its outcome, including a confirmed receipt.
  const readReceipt = (attempt, generation, retrying = false, signal) => {
    if (signal) return fetchReceipt(attempt, generation, retrying, signal)
    // Explicit retries require an actual missing receipt. A timeout or
    // transport failure must never authorize another POST.
    const inspect = async () => {
      if (!http.confirmReceipt) return fetchReceipt(attempt, generation, retrying)
      const read = await http.confirmReceipt(async signal => ({
        found: true, result: await fetchReceipt(attempt, generation, retrying, signal),
      }), () => pending === attempt || attempt.revoked, [0])
      if (!read) throw new ApiError('SAVE_UNCERTAIN', 'We couldn’t confirm this change.')
      return read.result
    }
    attempt.read ??= inspect().finally(() => { attempt.read = null })
    return attempt.read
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
  const command = async (input, expectedGeneration, { retryOnly = false } = {}) => {
    const previous = pending
    let sessionGeneration
    try { sessionGeneration = await sessionFor(expectedGeneration) }
    catch (error) {
      if (error instanceof Error) error.commandPending = Boolean(pending && pending.generation === expectedGeneration && pending.fingerprint === JSON.stringify(input))
      throw error
    }
    const body = structuredClone(input)
    const fingerprint = JSON.stringify(body)
    if ((retryOnly && !pending) || (previous && previous.generation === sessionGeneration && previous !== pending)) {
      const confirmed = !pending && completed.take(sessionGeneration, body, fingerprint)
      if (confirmed) return confirmed.result
      throw settledRequest()
    }
    if (!pending) completed.forget(sessionGeneration, body)
    if (pending && pending.fingerprint !== fingerprint) throw Object.assign(
      new ApiError('SAVE_UNCERTAIN', `Return to the original entry to confirm your ${label.toLowerCase()} save.`),
      { commandPending: false })
    const attempt = pending ?? { fingerprint, body, key: keyFor(body), generation: sessionGeneration }
    if (pending?.inFlight) throw Object.assign(new ApiError('SAVE_PENDING', `${label} is still saving.`), { commandPending: true })
    const retrying = Boolean(pending)
    if (!retrying) attempt.release = http.holdUpdate?.(() => retireAttempt(attempt))
    pending = attempt
    attempt.inFlight = true
    try {
      if (retrying) {
        const receipt = await readReceipt(attempt, sessionGeneration, true)
        if (attempt.grantLost) throw new ApiError('forbidden', `${label} is unavailable for this account.`, 403)
        if (receipt.found) return receipt.result
        if (receipt.processing && !resumeProvisioning) throw new ApiError('SAVE_PENDING', `${label} is still processing.`)
        if (beforeRetry) {
          try { await beforeRetry(attempt.body, sessionGeneration) }
          catch (error) {
            if (['state_conflict', 'not_found', 'forbidden'].includes(error.code)) retireAttempt(attempt)
            throw error
          }
        }
        if (attempt.body.sessionId && !attempt.revoked) await http.verifySessionAccess?.(attempt.body.sessionId, sessionGeneration)
        if (attempt.revoked) throw new ApiError('not_found', 'This session is no longer available.', 404)
        if (pending !== attempt) throw settledRequest()
        // Hold the guard across the receipt read: concurrent retries must not
        // both reach POST, even though the server also enforces idempotency.
      }
      try { return accept(attempt, validate(await http.post(path(attempt.body), bodyFor(attempt.body), { csrf: true, idempotencyKey: attempt.key, expectedGeneration: sessionGeneration }), attempt.body)) }
      catch (error) {
        // Only a definitive write rejection retires an uncertain command.
        if (definitiveRejection(error)) retireAttempt(attempt)
        else if (pending === attempt && receiptPath && http.confirmReceipt && interruptedWrite(error)) {
          const receipt = await http.confirmReceipt(signal => readReceipt(attempt, sessionGeneration, false, signal),
            () => pending === attempt && !attempt.revoked)
          if (receipt?.found) return receipt.result
          if (pending === attempt) throw Object.assign(new ApiError('SAVE_UNCERTAIN',
            'We couldn’t confirm the change.'), { commandPending: true })
        }
        throw writeFailure(error, label)
      }
    } catch (error) {
      if (error instanceof Error) error.commandPending = pending === attempt
      throw error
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
  // An accepted grant loss can arrive while an explicit retry awaits a receipt.
  // Retire only this command in the matching login and prevent a later replay.
  command.retireForGrantLoss = (generation, scope) => {
    completed.retire(generation, scope)
    if (!pending || pending.generation !== generation) return
    pending.grantLost = true
    retireAttempt(pending)
  }
  // Background snapshots must not replace the active editor with recovery UI.
  command.hasPending = generation => pending !== null && pending.generation === generation && !pending.inFlight
  command.pendingInput = generation => command.hasPending(generation) ? structuredClone(pending.body) : null
  command.pendingInputs = generation => command.hasPending(generation) ? [structuredClone(pending.body)] : []
  return command
}
