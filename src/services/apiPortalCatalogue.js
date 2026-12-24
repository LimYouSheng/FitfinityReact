import { validListPage } from './locatedPage.js'
import { ApiError } from './apiClient.js'
import { directoryPackage } from './apiDirectory.js'
import { libraryExercise } from './apiExerciseLibrary.js'
import { LIST_PAGE_SIZE } from '../app/pagination.js'
import { portalResourcePolicy } from './portalResourcePolicy.js'

export const catalogueQuery = input => ({ resource: input.resource, ...(input.subject ? { subject: input.subject } : { ...(input.locate ? { locate: input.locate } : {}), page: input.page ?? 1, query: input.query ?? '', status: input.status ?? '', category: input.category ?? '', ...(input.selection ? { selection: true } : {}) }) })
export const catalogueKey = input => `${input.subject ? `details/${input.resource}` : input.resource === 'packages' ? 'packages' : 'library'}/${new URLSearchParams(Object.entries(catalogueQuery(input)).sort(([a], [b]) => a.localeCompare(b)))}`
const fail = () => { throw new ApiError('API_RESPONSE', 'The catalogue page could not be verified.') }
function exerciseSummary(value) {
  if (!value || Object.keys(value).length !== 6 || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value.id) || !Number.isSafeInteger(value.version) || value.version < 1 || typeof value.name !== 'string' || !value.name || typeof value.category !== 'string' || !['active', 'inactive'].includes(value.status) || !(value.mediaType === null || typeof value.mediaType === 'string')) fail()
  return structuredClone(value)
}
export function portalCatalogue(http, reads, revision) {
  // An Owner can publish the first entry after a Trainer's login warmed an empty library.
  // Confirm each empty representation only once on first use in a plan, across pickers.
  const confirmedEmpty = new WeakSet()
  return async (input, expectedGeneration, { speculative = false, force = false } = {}) => {
    const { resource, ...query } = catalogueQuery(input)
    if (!['packages', 'exercises'].includes(resource)) fail()
    const path = `/api/portal/catalogue/${resource}?${new URLSearchParams(Object.entries(query).sort(([a], [b]) => a.localeCompare(b)))}`
    if (!speculative) http.promoteRead?.(path, expectedGeneration)
    const key = catalogueKey(input)
    const planning = input.forPlan && resource === 'exercises' && query.status === 'active' &&
      query.page === 1 && !query.query && !query.category && !speculative
    const cached = planning && reads.retained(key, expectedGeneration)?.value
    const verifyEmpty = cached?.total === 0 && !confirmedEmpty.has(cached)
    const result = await reads.read(key, expectedGeneration, revision(), async ({ speculative: background }) => {
      let value
      try { value = await http.get(path, { expectedGeneration, sessionBound: true, readPriority: background ? 'speculative' : 'foreground' }) }
      catch (error) { if (query.subject && [403, 404].includes(error.status)) error.resourceDenied = true; throw error }
      if (http.generation() !== expectedGeneration) throw new ApiError('SESSION_CHANGED', 'Your sign-in changed. Reload before continuing.')
      return normalizeCatalogue(http, value, query, resource)
    }, undefined, { speculative, force: force || verifyEmpty, maxAge: resource === 'packages' ? portalResourcePolicy.packages.freshFor : portalResourcePolicy.library.freshFor })
    if (planning && result.total === 0) confirmedEmpty.add(result)
    return result
  }
}

export function normalizeCatalogue(http, value, query, resource) {
  const identity = http.acceptSession(value?.identity, { adopt: false })
  if (identity.dailyMfa && identity.dailyMfa.state !== 'ready') throw new ApiError('DAILY_MFA_REQUIRED', 'Verify your authenticator to continue.', 423)
  if (Boolean(value.selection) !== Boolean(query.selection) || value.resource !== resource || value.subject !== (query.subject ?? null) || ['query', 'status', 'category'].some(name => value[name] !== (query[name] ?? '')) || !Number.isSafeInteger(value.total) || value.total < 0 || value.pageCount !== Math.max(1, Math.ceil(value.total / LIST_PAGE_SIZE)) || !validListPage(query, value) || !Array.isArray(value.items) || !Array.isArray(value.categories) || value.categories.some(name => typeof name !== 'string')) fail()
  const items = value.items.map(resource === 'packages' ? directoryPackage : query.subject ? libraryExercise : exerciseSummary)
  if (query.locate && value.page > 1 && !items.some(item => item.id === query.locate)) fail()
  if (items.length !== Math.min(LIST_PAGE_SIZE, value.total - (value.page - 1) * LIST_PAGE_SIZE) || new Set(items.map(row => row.id)).size !== items.length || (query.subject && (items.length !== 1 || items[0].id !== query.subject))) fail()
  return { items, categories: value.categories, currentPage: value.page, pageCount: value.pageCount, total: value.total }
}
