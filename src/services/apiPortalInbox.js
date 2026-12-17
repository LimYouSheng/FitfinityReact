import { ApiError } from './apiClient.js'
import { personalMessage } from './apiMessages.js'
import { LIST_PAGE_SIZE } from '../app/pagination.js'
import { portalResourcePolicy } from './portalResourcePolicy.js'

export const inboxQuery = input => input.subject ? { subject: input.subject } : { page: input.page ?? 1, category: input.category ?? 'all', query: input.query ?? '', ...(typeof input.read === 'boolean' ? { read: input.read } : {}), ...(input.pinned ? { pinned: input.pinned } : {}), ...(input.start ? { start: input.start } : {}), ...(input.end ? { end: input.end } : {}) }
export const inboxPageKey = input => `${input.subject ? 'details/message' : 'inbox'}/${new URLSearchParams(Object.entries(inboxQuery(input)).sort(([a], [b]) => a.localeCompare(b)))}`

/** A page owns only its reviewed visible IDs; unread count is separately authoritative. */
export function portalInbox(http, reads, revision) {
  return async (input, expectedGeneration, { speculative = false } = {}) => {
    const query = inboxQuery(input)
    const key = inboxPageKey(query)
    const path = `/api/portal/inbox?${new URLSearchParams(Object.entries(query).sort(([a], [b]) => a.localeCompare(b)))}`
    if (!speculative) http.promoteRead?.(path, expectedGeneration)
    return reads.read(key, expectedGeneration, revision(), async ({ speculative: background }) => {
      let value
      try { value = await http.get(path, { expectedGeneration, sessionBound: true, readPriority: background ? 'speculative' : 'foreground' }) }
      catch (error) { if (query.subject && error.status === 404) error.resourceDenied = true; throw error }
      if (http.generation() !== expectedGeneration) throw new ApiError('SESSION_CHANGED', 'Your sign-in changed. Reload before continuing.')
      return normalizeInbox(http, value, query)
    }, undefined, { speculative, maxAge: query.subject ? 0 : portalResourcePolicy.inbox.freshFor })
  }
}

export function normalizeInbox(http, value, query) {
  const identity = http.acceptSession(value?.identity, { adopt: false })
  if (identity.dailyMfa && identity.dailyMfa.state !== 'ready') throw new ApiError('DAILY_MFA_REQUIRED', 'Verify your authenticator to continue.', 423)
  const fail = () => { throw new ApiError('API_RESPONSE', 'The inbox page could not be verified.') }
  if (value.subject !== (query.subject ?? null) || value.category !== (query.category ?? 'all') || value.query !== (query.query ?? '') || ['start', 'end'].some(name => value[name] !== (query[name] ?? null)) || !Number.isSafeInteger(value.total) || value.total < 0 || !Number.isSafeInteger(value.unread) || value.unread < 0 || value.pageCount !== Math.max(1, Math.ceil(value.total / LIST_PAGE_SIZE)) || value.page !== Math.min(query.page ?? 1, value.pageCount) || !Array.isArray(value.items)) fail()
  if (value.observedAt !== undefined && (typeof value.observedAt !== 'string' || !Number.isFinite(Date.parse(value.observedAt)))) fail()
  const items = value.items.map(row => personalMessage(row, identity.user))
  if (items.length !== Math.min(LIST_PAGE_SIZE, value.total - (value.page - 1) * LIST_PAGE_SIZE) || new Set(items.map(row => row.id)).size !== items.length || (query.subject && (items.length !== 1 || items[0].id !== query.subject))) fail()
  if (query.subject && value.context != null) {
    const context = value.context
    const uuid = text => typeof text === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(text)
    if (!Array.isArray(context.links) || context.links.length > 12 || typeof context.canDismissRenewal !== 'boolean' || !(context.renewalClientVersion === null || (Number.isSafeInteger(context.renewalClientVersion) && context.renewalClientVersion > 0)) || context.canDismissRenewal !== (context.renewalClientVersion !== null)) fail()
    if (context.links.some(link => !['session', 'client', 'trainer', 'exercise', 'package', 'content', 'remuneration'].includes(link.type) || typeof link.label !== 'string' || !link.label || (link.type === 'remuneration' ? !(items[0].kind === 'remuneration_batch' && items[0].remunerationCycle === link.id || /^\d{4}-(0[1-9]|1[0-2])\//.test(link.id) && uuid(link.id.slice(8))) : !uuid(link.id)))) fail()
    items[0] = { ...items[0], relatedLinks: context.links, canDismissRenewal: context.canDismissRenewal, renewalClientVersion: context.renewalClientVersion }
  }
  return { observedAt: value.observedAt === undefined ? undefined : Date.parse(value.observedAt), items, currentPage: value.page, pageCount: value.pageCount, total: value.total, unread: value.unread }
}
