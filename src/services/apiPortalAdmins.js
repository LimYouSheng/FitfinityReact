import { validListPage } from './locatedPage.js'
import { ApiError } from './apiClient.js'
import { adminDetails } from './apiAdminManagement.js'
import { LIST_PAGE_SIZE } from '../app/pagination.js'
import { portalResourcePolicy } from './portalResourcePolicy.js'

export const adminPageQuery = input => ({ ...(input.locate ? { locate: input.locate } : {}), page: input.page ?? 1, query: input.query ?? '', status: input.status ?? 'all', gender: input.gender ?? '' })
export const adminPageKey = input => `admins/${new URLSearchParams(Object.entries(adminPageQuery(input)).sort(([a], [b]) => a.localeCompare(b)))}`

export function portalAdmins(http, reads, revision) {
  return async (input, expectedGeneration, { speculative = false, force = false } = {}) => {
    const query = adminPageQuery(input)
    const key = adminPageKey(query)
    const path = `/api/portal/admins?${new URLSearchParams(Object.entries(query).sort(([a], [b]) => a.localeCompare(b)))}`
    if (!speculative) http.promoteRead?.(path, expectedGeneration)
    return reads.read(key, expectedGeneration, revision(), async ({ speculative: background }) => {
      const value = await http.get(path, { expectedGeneration, sessionBound: true, readPriority: background ? 'speculative' : 'foreground' })
      if (http.generation() !== expectedGeneration) throw new ApiError('SESSION_CHANGED', 'Your sign-in changed. Reload before continuing.')
      return normalizeAdmins(http, value, query)
    }, undefined, { speculative, force, maxAge: portalResourcePolicy.admins.freshFor })
  }
}

export function normalizeAdmins(http, value, query) {
  const identity = http.acceptSession(value?.identity, { adopt: false })
  if (identity.dailyMfa && identity.dailyMfa.state !== 'ready') throw new ApiError('DAILY_MFA_REQUIRED', 'Verify your authenticator to continue.', 423)
  const fail = () => { throw new ApiError('API_RESPONSE', 'The Admin page could not be verified.') }
  if (identity.user.role !== 'owner' || ['query', 'status', 'gender'].some(name => value[name] !== query[name]) || !Number.isSafeInteger(value.total) || value.total < 0 || value.pageCount !== Math.max(1, Math.ceil(value.total / LIST_PAGE_SIZE)) || !validListPage(query, value) || !Array.isArray(value.items)) fail()
  const items = value.items.map(adminDetails)
  if (query.locate && value.page > 1 && !items.some(item => item.id === query.locate)) fail()
  if (items.length !== Math.min(LIST_PAGE_SIZE, value.total - (value.page - 1) * LIST_PAGE_SIZE) || new Set(items.map(row => row.id)).size !== items.length) fail()
  return { items, currentPage: value.page, pageCount: value.pageCount, total: value.total }
}
