import { portalResourcePolicy, readFamily } from './portalResourcePolicy.js'
import { ApiError } from './apiClient.js'
import { sessionCalendar, sessionDetail } from './apiSessionReads.js'

const fail = () => { throw new ApiError('API_RESPONSE', 'The current view could not be verified.') }
const hash = value => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value)

export const portalViewKey = query => `view/${query.view}/${new URLSearchParams(Object.entries(query).sort(([a], [b]) => a.localeCompare(b)))}`

/** Conditional representations never replace current permission or session verification. */
export function portalViews(http, reads, revision) {
  return async (query, expectedGeneration, { speculative = false, force = false } = {}) => {
    const parameters = new URLSearchParams(Object.entries(query).sort(([a], [b]) => a.localeCompare(b)))
    const key = portalViewKey(query)
    const previous = reads.value(key, expectedGeneration)
    if (previous) parameters.set('revision', previous.revision)
    if (!speculative) http.promoteRead?.(`/api/portal/view?${parameters}`, expectedGeneration)
    return reads.read(key, expectedGeneration, revision(), async ({ speculative: background }) => {
      let value
      try { value = await http.get(`/api/portal/view?${parameters}`, { expectedGeneration, sessionBound: true, readPriority: background ? 'speculative' : 'foreground' }) }
      catch (error) {
        if (http.generation() === expectedGeneration && ([404].includes(error.status) || (error.status === 403 && error.code !== 'CSRF_REJECTED'))) { error.resourceDenied = true }
        throw error
      }
      return normalizePortalView(http, value, query, expectedGeneration, previous)
    }, undefined, { speculative, force, maxAge: portalResourcePolicy[readFamily(key)].freshFor })
  }
}

export function normalizePortalView(http, value, query, expectedGeneration, previous) {
  if (!value || value.view !== query.view || value.subject !== (query.subject ?? null) || value.start !== (query.start ?? null) || value.end !== (query.end ?? null) || !hash(value.revision) || typeof value.unchanged !== 'boolean') fail()
  if (http.generation() !== expectedGeneration) throw new ApiError('SESSION_CHANGED', 'Your sign-in changed. Reload before continuing.')
  const identity = http.acceptSession(value.identity, { adopt: false })
  if (identity.sessionGeneration !== expectedGeneration) throw new ApiError('SESSION_CHANGED', 'Your sign-in changed. Reload before continuing.')
  if (identity.dailyMfa && identity.dailyMfa.state !== 'ready') throw new ApiError('DAILY_MFA_REQUIRED', 'Verify your authenticator to continue.', 423)
  const scope = value.scope
  if (query.view === 'session' && (!scope || !hash(scope.authority) || ['clientProfile', 'trainerProfile', 'limitedClient', 'outcomeCorrection'].some(name => typeof scope[name] !== 'boolean'))) fail()
  if (query.view === 'calendar' && scope !== null) fail()
  if (value.unchanged) {
    if (!previous || previous.revision !== value.revision || value.value !== null || JSON.stringify(previous.scope) !== JSON.stringify(scope)) fail()
    return { ...previous, identity }
  }
  if (query.view === 'calendar' && (!Array.isArray(value.value?.sessions) || value.value.sessions.length > 2000 || value.value.sessions.some(row => row.scheduleState !== 'booked' || typeof row.date !== 'string' || row.date < query.start || row.date > query.end))) fail()
  const data = query.view === 'calendar' ? sessionCalendar(value.value, identity.user) : sessionDetail(value.value, query.subject, identity.user)
  return { revision: value.revision, identity, scope, data }
}
