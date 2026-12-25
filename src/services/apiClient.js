import { recordReturnEvent } from '../app/returnDiagnostics.js'
import { DANGER_ZONE, validDangerZone } from '../app/adminApprovals.js'

const principalKey = user => [user.id, user.role, ...DANGER_ZONE.map(([key]) => user.dangerZone?.[key] === true)].join('/')
// Bound the response body as well as the headers. A timed-out keyed API
// write hands control back to receipt recovery. Never replay it here.
const entryReads = new Set(['/auth/policy', '/auth/session', '/me', '/api/portal/context', '/api/portal/initial', '/api/directory'])
let pendingPosts = 0
export const hasPendingPost = () => pendingPosts > 0
const idleListeners = new Set()
export function onSaveActivity(listener) {
  idleListeners.add(listener)
  return () => idleListeners.delete(listener)
}

// Cookie credentials and CSRF stay in memory. A failed mutation is never replayed.
export class ApiError extends Error {
  constructor(code, message, status = 0, requestId = '') {
    super(message)
    this.name = 'ApiError'
    this.code = code
    this.status = status
    this.requestId = requestId
  }
}

// Native fetch usually rejects on abort. Race the complete read as well so a
// late body cannot reach session handling or resume a timed-out confirmation.
async function withDeadline(request, caller, milliseconds) {
  const controller = new AbortController()
  const cancel = () => controller.abort()
  if (caller?.aborted) throw new DOMException('Request cancelled', 'AbortError')
  caller?.addEventListener('abort', cancel, { once: true })
  const stopped = new Promise((_, reject) => {
    controller.signal.addEventListener('abort', () => reject(controller.signal.reason), { once: true })
  })
  const timer = setTimeout(() => controller.abort(new DOMException('Request timed out', 'TimeoutError')), milliseconds)
  try {
    return await Promise.race([request(controller.signal), stopped])
  } finally {
    clearTimeout(timer)
    caller?.removeEventListener('abort', cancel)
  }
}

export function apiBaseUrl(value = '', origin = globalThis.location?.origin) {
  let url
  try { url = new URL(value || origin, origin) } catch { throw new ApiError('API_CONFIGURATION', 'The staff API address is not configured correctly.') }
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if ((url.protocol !== 'https:' && !(loopback && url.protocol === 'http:')) || url.username || url.password || url.search || url.hash) {
    throw new ApiError('API_CONFIGURATION', 'Use an HTTPS staff API address, or localhost for development.')
  }
  return url.href.replace(/\/$/, '')
}

export function createApiClient({ baseUrl = '', origin, fetchImpl = globalThis.fetch } = {}) {
  const base = apiBaseUrl(baseUrl, origin)
  let csrfToken = null
  let principal = null
  let generation = 0
  let authorityEpoch = 0
  let sessionCleared = false
  let refreshPending = null
  let refreshBlocked = false
  let refreshVersion = 0
  let refreshAttempt = 0
  // A receipt may still be needed after a POST has stopped using the network.
  // Keep only opaque markers for this login, never the request or its recovery key.
  const unconfirmed = new Set()
  const sessionCleanup = new Set()
  const holdUpdate = retire => {
    const marker = { retire }
    unconfirmed.add(marker)
    return () => {
      if (unconfirmed.delete(marker) && !unconfirmed.size) idleListeners.forEach(listener => listener())
    }
  }
  const clear = () => {
    const obsolete = [...unconfirmed]
    unconfirmed.clear()
    csrfToken = null; principal = null; generation++; sessionCleared = true; refreshPending = null; refreshBlocked = false
    for (const marker of obsolete) marker.retire?.()
    sessionCleanup.forEach(clearResult => clearResult())
  }
  const remember = body => {
    if (!/^[0-9a-f]{64}$/.test(body?.csrfToken ?? '')) throw new ApiError('API_RESPONSE', 'The server returned an invalid session. Sign in again.')
    const nextPrincipal = body.user ? principalKey(body.user) : principal
    // Establishing authority after sign-in, recovery or expiry is a new boundary,
    // even when the previous credentials have already been removed from memory.
    if (sessionCleared || (csrfToken && csrfToken !== body.csrfToken) || (principal && nextPrincipal !== principal)) clear()
    csrfToken = body.csrfToken
    principal = nextPrincipal
    sessionCleared = false
    return body
  }
  const assertGeneration = expected => {
    if (expected !== generation) throw new ApiError('SESSION_CHANGED', 'The account changed while this request was running. Please retry.')
  }
  const send = async (path, { method = 'GET', body, csrf = false, sessionBound = false, idempotencyKey, signal, expectedGeneration = generation, accept = value => value } = {}) => {
    assertGeneration(expectedGeneration)
    if (!/^\/(?:auth\/|api\/|me$)/.test(path) || /[\\#]/.test(path) || /(?:^|\/)(?:\.|%2e){1,2}(?:\/|$)/i.test(path) || path.includes('://')) {
      throw new ApiError('API_PATH', 'Invalid staff API request.')
    }
    if (!['GET', 'POST'].includes(method) || (method === 'GET' && body !== undefined)) throw new ApiError('API_METHOD', 'Invalid staff API method.')
    const headers = { Accept: 'application/json' }
    if (sessionBound) {
      if (!csrfToken) throw new ApiError('SESSION_CHANGED', 'Verify your sign-in before loading private data.')
      headers['X-CSRF-Token'] = csrfToken
    }
    if (method === 'POST') {
      headers['Content-Type'] = 'application/json'
      if (csrf) {
        if (!csrfToken) throw new ApiError('SESSION_EXPIRED', 'Your session has ended. Sign in again.')
        headers['X-CSRF-Token'] = csrfToken
      }
      if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey
    }
    const at = generation
    const authorityAtDispatch = authorityEpoch
    let response, result
    const payDetail = method === 'GET' && path.startsWith('/api/remuneration/')
    const entryRead = payDetail || (method === 'GET' && (entryReads.has(path) || path.startsWith('/auth/authenticator/status/')))
    const boundedWrite = method === 'POST' && (path === '/auth/authenticator/reset' ||
      path === '/auth/daily-mfa/verify' || path.startsWith('/auth/email-change/') ||
      (path.startsWith('/api/') && Boolean(idempotencyKey)))
    const request = async requestSignal => {
      const response = await fetchImpl(`${base}${path}`, {
        method, headers, credentials: 'include', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer', signal: requestSignal,
        ...(method === 'POST' ? { body: JSON.stringify(body ?? {}) } : {}),
      })
      if (requestSignal?.aborted) throw requestSignal.reason
      // Paused Lambda integrations can return a gateway error with no application JSON.
      // Classify boot reads only. A failed write must retain its original recovery rules.
      if (entryRead && [500, 502, 503, 504].includes(response.status) &&
        !response.headers.get('content-type')?.toLowerCase().includes('application/json')) {
        throw new ApiError('SERVICE_UNAVAILABLE', 'OneFitfinity is temporarily unavailable.', response.status)
      }
      if (!response.headers.get('content-type')?.toLowerCase().includes('application/json')) throw new ApiError('API_RESPONSE', 'The staff service returned an unreadable response.')
      return { response, result: await response.json() }
    }
    if (method === 'POST') pendingPosts++
    try {
      const reply = method === 'GET' || boundedWrite
        ? await withDeadline(request, signal, boundedWrite ? 30000 : 15000)
        : await request(signal)
      response = reply.response
      result = reply.result
    } catch (error) {
      assertGeneration(at)
      if (error instanceof ApiError) throw error
      if (error.name === 'AbortError') throw error
      if (payDetail) throw Object.assign(new ApiError('NETWORK_ERROR', 'We couldn’t load the pay details.'), { requestMethod: method })
      throw Object.assign(new ApiError('NETWORK_ERROR', method === 'POST' ? 'The connection dropped before we could confirm the result.' : 'We couldn’t reach the staff service.'), { requestMethod: method })
    } finally {
      if (method === 'POST' && --pendingPosts === 0) idleListeners.forEach(listener => listener())
    }
    assertGeneration(at)
    if (method === 'GET' && authorityAtDispatch !== authorityEpoch) throw new ApiError('READ_SUPERSEDED', 'Authentication was verified again while this read was running.')
    if (response.status === 202 && result?.approvalPending === true) {
      if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(result.requestId ?? '')) throw new ApiError('API_RESPONSE', 'The approval request could not be verified.')
      // Proposal submission is complete; the domain record was not saved. Existing
      // editors retain their draft and show this explicit outcome instead of a fake result.
      const pending = new ApiError('APPROVAL_PENDING', 'Request submitted for Owner approval.', 409)
      pending.approvalId = result.requestId
      throw pending
    }
    if (!response.ok) {
      const detail = result?.error
      const code = /^[A-Za-z_]{1,64}$/.test(detail?.code ?? '') ? detail.code : 'API_ERROR'
      const requestId = /^[A-Za-z0-9_-]{1,100}$/.test(detail?.requestId ?? '') ? detail.requestId : ''
      const message = typeof detail?.message === 'string' && detail.message.length <= 500 ? detail.message : 'The staff request could not be completed.'
      if (code === 'not_found' && response.status === 404 && path.split('?')[0].endsWith('-review')) {
        throw new ApiError(code, 'This record is no longer available to you.', response.status, requestId)
      }
      if (entryRead && [500, 502, 503, 504].includes(response.status) && !detail?.code) {
        throw new ApiError('SERVICE_UNAVAILABLE', 'OneFitfinity is temporarily unavailable.', response.status, requestId)
      }
      if (code === 'SESSION_EXPIRED') clear()
      throw new ApiError(code, message, response.status, requestId)
    }
    // Validation and session changes run in the same turn as the generation check.
    return accept(result)
  }
  const refresh = async () => {
    if (refreshPending) return refreshPending
    if (refreshBlocked) throw new ApiError('SESSION_RECHECK', 'The session could not be renewed safely. Sign in again.')
    const at = generation
    const operation = (async () => {
      if (!csrfToken) await send('/auth/session', { accept: remember })
      assertGeneration(at)
      // Set before the consuming request. An ambiguous result cannot trigger another refresh.
      refreshBlocked = true
      refreshAttempt++
      recordReturnEvent('session-refresh-start')
      try { await send('/auth/refresh', { method: 'POST', body: {}, csrf: true }) }
      catch (error) {
        recordReturnEvent('session-refresh-failed')
        // The server rejected this attempt before consuming a refresh token.
        // Another tab owns the active lease; subsequent reads may observe its result.
        if (error.code === 'AUTH_BUSY' && error.status === 409 && at === generation) refreshBlocked = false
        throw error
      }
      if (at === generation) {
        refreshBlocked = false
        refreshVersion++
        recordReturnEvent('session-refresh-complete')
      }
    })()
    refreshPending = operation
    try { await operation }
    finally { if (refreshPending === operation) refreshPending = null }
  }
  const get = async (path, { authenticated = true, signal, expectedGeneration = generation, accept, sessionBound = false } = {}) => {
    const beforeRefresh = refreshVersion
    try { return await send(path, { signal, expectedGeneration, accept, sessionBound }) }
    catch (error) {
      if (!authenticated || error.code !== 'TOKEN_EXPIRED') throw error
      assertGeneration(expectedGeneration)
      if (beforeRefresh === refreshVersion) await refresh()
      return send(path, { signal, expectedGeneration, accept, sessionBound })
    }
  }
  const acceptSession = (result, { adopt = true, reconcileRefresh = true } = {}) => {
    if (!result?.user || !['owner', 'admin', 'trainer'].includes(result.user.role) || !['id', 'name', 'email'].every(key => typeof result.user[key] === 'string' && result.user[key]) || !Number.isFinite(Date.parse(result.expiresAt)) || !Number.isFinite(Date.parse(result.accessExpiresAt))) {
      if (adopt) clear()
      throw new ApiError('API_RESPONSE', 'The server returned an invalid account response.')
    }
    if (result.dailyMfa != null && (!Number.isFinite(Date.parse(result.dailyMfa.serverTime)) || !['locked', 'ready'].includes(result.dailyMfa.state) || (result.dailyMfa.state === 'ready' && !Number.isFinite(Date.parse(result.dailyMfa.nextCheckAt))))) {
      throw new ApiError('API_RESPONSE', 'The daily authentication state could not be verified.')
    }
    if (result.user.dangerZone !== undefined && (result.user.role !== 'admin' || !validDangerZone(result.user.dangerZone))) throw new ApiError('API_RESPONSE', 'The account permissions could not be verified.')
    if (result.user.selfProfileAuthority != null && (result.user.role !== 'trainer' || !/^[0-9a-f]{64}$/.test(result.user.selfProfileAuthority))) throw new ApiError('API_RESPONSE', 'The profile authority could not be verified.')
    if (adopt) { remember(result); if (reconcileRefresh) refreshBlocked = false }
    else if (result.csrfToken !== csrfToken || principalKey(result.user) !== principal) throw new ApiError('SESSION_CHANGED', 'Your sign-in changed. Reload before continuing.')
    return { ...result, ...(result.dailyMfa ? { dailyMfa: { ...result.dailyMfa, checkAtMs: result.dailyMfa.nextCheckAt ? Date.now() + Math.max(0, Date.parse(result.dailyMfa.nextCheckAt) - Date.parse(result.dailyMfa.serverTime)) : null } } : {}), sessionGeneration: generation }
  }
  const session = () => {
    const attempt = refreshAttempt, startedDuringRefresh = Boolean(refreshPending)
    return get('/me', { accept: result => acceptSession(result, { reconcileRefresh: !startedDuringRefresh && attempt === refreshAttempt }) })
  }
  return {
    onSessionClear: clearResult => sessionCleanup.add(clearResult),
    holdUpdate, hasUnconfirmedSave: () => unconfirmed.size > 0,
    advanceAuthority() { authorityEpoch++ }, clear, remember, get, session, acceptSession, generation: () => generation,
    post: (path, body, options = {}) => send(path, { ...options, method: 'POST', body }),
  }
}
