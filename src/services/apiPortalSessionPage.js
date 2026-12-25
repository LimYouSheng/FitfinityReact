import { normalizePortalView, portalViewKey } from './apiPortalViews.js'
import { ApiError } from './apiClient.js'
import { sessionCalendar } from './apiSessionReads.js'
import { LIST_PAGE_SIZE } from '../app/pagination.js'
import { portalResourcePolicy } from './portalResourcePolicy.js'

export const sessionPageQuery = input => ({ page: input.page ?? 1, query: input.query ?? '', period: input.period ?? 'upcoming', status: input.status ?? '', ...(input.client ? { client: input.client } : {}), ...(input.start ? { start: input.start } : {}), ...(input.end ? { end: input.end } : {}) })
export const sessionPageKey = query => `sessions/${new URLSearchParams(Object.entries(sessionPageQuery(query)).sort(([a], [b]) => a.localeCompare(b)))}`

/** Each owned page contains its own minimal labels; it never depends on a directory page. */
export function portalSessionPage(http, reads, revision, serverDate = () => null) {
  return async (input, expectedGeneration, { speculative = false, force = false, prepare = false, retainChildren } = {}) => {
    const query = sessionPageQuery(input)
    const key = sessionPageKey(query)
    const path = `/api/portal/sessions?${new URLSearchParams(Object.entries(query).sort(([a], [b]) => a.localeCompare(b)))}${prepare ? '&prepare=true' : ''}`
    if (!speculative) http.promoteRead?.(path, expectedGeneration)
    const previous = reads.value(key, expectedGeneration)
    const today = serverDate()
    const dayChanged = previous && today && previous.businessDate !== today
    return reads.read(key, expectedGeneration, revision(), async ({ speculative: background, stage }) => {
      let value
      try { value = await http.get(path, { expectedGeneration, sessionBound: true, readPriority: background ? 'speculative' : 'foreground' }) }
      catch (error) { if (query.client && error.status === 404) error.resourceDenied = true; throw error }
      if (http.generation() !== expectedGeneration) throw new ApiError('SESSION_CHANGED', 'Your sign-in changed. Reload before continuing.')
      const page = normalizeSessionPage(http, value, query)
      if (prepare && value.details !== undefined) {
        const children = preparedSessions(http, value, page, expectedGeneration)
        retainChildren?.(children)
        stage(children)
      }
      return page
    }, undefined, { speculative, bundle: prepare, force: force || dayChanged, maxAge: portalResourcePolicy.sessions.freshFor })
  }
}

export function normalizeSessionPage(http, value, query) {
  const identity = http.acceptSession(value?.identity, { adopt: false })
  if (identity.dailyMfa && identity.dailyMfa.state !== 'ready') throw new ApiError('DAILY_MFA_REQUIRED', 'Verify your authenticator to continue.', 423)
  const fail = () => { throw new ApiError('API_RESPONSE', 'The session page could not be verified.') }
  if (['query', 'period', 'status'].some(name => value[name] !== query[name]) || ['start', 'end'].some(name => value[name] !== (query[name] ?? null)) || !Number.isSafeInteger(value.total) || value.total < 0 || value.pageCount !== Math.max(1, Math.ceil(value.total / LIST_PAGE_SIZE)) || value.page !== Math.min(query.page, value.pageCount) || !/^\d{4}-\d{2}-\d{2}$/.test(value.businessDate)) fail()
  const data = sessionCalendar(value.value, identity.user)
  if ((value.client ?? null) !== (query.client ?? null) || (query.client && data.sessions.some(row => row.clientId !== query.client))) fail()
  if (data.sessions.length !== Math.min(LIST_PAGE_SIZE, value.total - (value.page - 1) * LIST_PAGE_SIZE)) fail()
  if (value.lateNoShowIds !== undefined) {
    const ids = value.lateNoShowIds
    if (!Array.isArray(ids) || ids.length > data.sessions.length || new Set(ids).size !== ids.length) fail()
    for (const id of ids) {
      const row = data.sessions.find(item => item.id === id)
      if (!query.client || query.period !== 'history' || row?.status !== 'completed') fail()
      row.lateNoShow = true
    }
  }
  return { ...data, items: data.sessions, currentPage: value.page, pageCount: value.pageCount, total: value.total, businessDate: value.businessDate }
}

export function preparedSessions(http, value, page, expectedGeneration) {
  if (!Array.isArray(value.details) || value.details.length !== page.items.length) throw new ApiError('API_RESPONSE', 'Incomplete session page.')
  const children = new Map()
  for (const [index, item] of page.items.entries()) {
    const child = { view: 'session', subject: item.id }
    const detail = normalizePortalView(http, value.details[index], child, expectedGeneration)
    children.set(portalViewKey(child), detail)
  }
  return children
}
