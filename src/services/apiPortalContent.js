import { validListPage } from './locatedPage.js'
import { ApiError } from './apiClient.js'
import { contentRecord, contentSummary } from './apiContent.js'
import { LIST_PAGE_SIZE } from '../app/pagination.js'
import { portalResourcePolicy } from './portalResourcePolicy.js'

export const contentPageQuery = input => input.subject ? { subject: input.subject } : { ...(input.locate ? { locate: input.locate } : {}), page: input.page ?? 1, query: input.query ?? '', status: input.status ?? '' }
export const contentPageKey = input => `${input.subject ? 'details/content' : 'content'}/${new URLSearchParams(Object.entries(contentPageQuery(input)).sort(([a], [b]) => a.localeCompare(b)))}`

export function portalContent(http, reads, revision) {
  return async (input, expectedGeneration, { speculative = false, force = false } = {}) => {
    const query = contentPageQuery(input)
    const path = `/api/portal/content?${new URLSearchParams(Object.entries(query).sort(([a], [b]) => a.localeCompare(b)))}`
    if (!speculative) http.promoteRead?.(path, expectedGeneration)
    return reads.read(contentPageKey(query), expectedGeneration, revision(), async ({ speculative: background }) => {
      let value
      try { value = await http.get(path, { expectedGeneration, sessionBound: true, readPriority: background ? 'speculative' : 'foreground' }) }
      catch (error) { if (query.subject && [403, 404].includes(error.status)) error.resourceDenied = true; throw error }
      if (http.generation() !== expectedGeneration) throw new ApiError('SESSION_CHANGED', 'Your sign-in changed. Reload before continuing.')
      return normalizeContent(http, value, query)
    }, undefined, { speculative, force, maxAge: portalResourcePolicy.content.freshFor })
  }
}

export function normalizeContent(http, value, query) {
  const identity = http.acceptSession(value?.identity, { adopt: false })
  if (identity.dailyMfa && identity.dailyMfa.state !== 'ready') throw new ApiError('DAILY_MFA_REQUIRED', 'Verify your authenticator to continue.', 423)
  const fail = () => { throw new ApiError('API_RESPONSE', 'The content page could not be verified.') }
  if (!['owner', 'admin'].includes(identity.user.role) || value.subject !== (query.subject ?? null) || value.query !== (query.query ?? '') || value.status !== (query.status ?? '') || !Number.isSafeInteger(value.total) || value.total < 0 || value.pageCount !== Math.max(1, Math.ceil(value.total / LIST_PAGE_SIZE)) || !validListPage(query, value) || !Array.isArray(value.items)) fail()
  const items = value.items.map(query.subject ? contentRecord : contentSummary)
  if (query.locate && value.page > 1 && !items.some(item => item.id === query.locate)) fail()
  if (items.length !== Math.min(LIST_PAGE_SIZE, value.total - (value.page - 1) * LIST_PAGE_SIZE) || new Set(items.map(row => row.id)).size !== items.length || (query.subject && (items.length !== 1 || items[0].id !== query.subject))) fail()
  return { items, currentPage: value.page, pageCount: value.pageCount, total: value.total }
}
