import { validListPage } from './locatedPage.js'
import { LIST_PAGE_SIZE } from '../app/pagination.js'
import { ApiError } from './apiClient.js'
import { directorySnapshot } from './apiDirectory.js'
import { portalResourcePolicy } from './portalResourcePolicy.js'

const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value)
const fail = () => { throw new ApiError('API_RESPONSE', 'The directory page could not be verified.') }
export const directoryQuery = input => ({ resource: input.resource, ...(input.subject ? { subject: input.subject } : { ...(input.locate ? { locate: input.locate } : {}), page: input.page ?? 1, query: input.query ?? '', status: input.status ?? 'all', kind: input.kind ?? '', gender: input.gender ?? '', ...(input.trainer ? { trainer: input.trainer } : {}), ...(input.assigned ? { assigned: true, ...(input.frequency ? { frequency: Number(input.frequency) } : {}) } : {}) }) })
export const directoryPageKey = input => `${input.subject ? `details/${input.resource}` : input.resource}/${new URLSearchParams(Object.entries(directoryQuery(input)).sort(([a], [b]) => a.localeCompare(b)))}`

export function portalDirectory(http, reads, revision) {
  return async (input, expectedGeneration, { speculative = false, force = false, selfAuthority = null, onPrepared } = {}) => {
    const query = directoryQuery(input)
    if (!['clients', 'trainers'].includes(query.resource) || (query.subject && !uuid(query.subject))) throw new ApiError('INVALID_REQUEST', 'Choose a directory record.')
    const key = directoryPageKey(query)
    const previous = reads.value(key, expectedGeneration)
    const reusableSelf = query.resource === 'trainers' && query.subject && selfAuthority && previous?.scope?.authority === selfAuthority
    const parameters = new URLSearchParams(Object.entries(query).sort(([a], [b]) => a.localeCompare(b)))
    if (onPrepared) parameters.set('prepare', 'true')
    if (query.subject && previous?.revision) parameters.set('revision', previous.revision)
    const path = `/api/portal/directory?${parameters}`
    if (!speculative) http.promoteRead?.(path, expectedGeneration)
    return reads.read(key, expectedGeneration, revision(), async ({ speculative: background, stage }) => {
      let value
      try { value = await http.get(path, { expectedGeneration, sessionBound: true, readPriority: background ? 'speculative' : 'foreground' }) }
      catch (error) { if (error.status === 404) error.resourceDenied = true; throw error }
      if (http.generation() !== expectedGeneration) throw new ApiError('SESSION_CHANGED', 'Your sign-in changed. Reload before continuing.')
      const page = normalizeDirectory(http, value, query, previous)
      if (onPrepared && value.prepared !== undefined) stage(onPrepared(value.prepared, page, query.resource))
      return page
    }, undefined, { speculative, bundle: Boolean(onPrepared), force: force || Boolean(selfAuthority && previous && !reusableSelf), maxAge: reusableSelf ? portalResourcePolicy.ownProfile.freshFor : query.subject ? portalResourcePolicy.details.freshFor : portalResourcePolicy[query.resource].freshFor })
  }
}

export function normalizeDirectory(http, value, query, previous) {
  const identity = http.acceptSession(value?.identity, { adopt: false })
  if (identity.dailyMfa && identity.dailyMfa.state !== 'ready') throw new ApiError('DAILY_MFA_REQUIRED', 'Verify your authenticator to continue.', 423)
  if (value.resource !== query.resource || value.subject !== (query.subject ?? null) || ['query', 'kind', 'gender'].some(key => value[key] !== (query[key] ?? '')) || value.status !== (query.status ?? 'all') || value.trainer !== (query.trainer ?? null) || !Number.isSafeInteger(value.total) || value.total < 0 || value.pageCount !== Math.max(1, Math.ceil(value.total / LIST_PAGE_SIZE)) || !validListPage(query, value)) fail()
  if (Boolean(value.assigned) !== Boolean(query.assigned) || (value.frequency ?? 0) !== (query.frequency ?? 0)) fail()
  if (query.subject) {
    if (!/^[0-9a-f]{64}$/.test(value.revision) || typeof value.unchanged !== 'boolean' || !/^[0-9a-f]{64}$/.test(value.scope?.authority) || ['coachingNotes', 'personalWrite', 'personalNameWrite', 'rates', 'ownAvailability'].some(name => typeof value.scope[name] !== 'boolean')) fail()
    if (query.resource === 'trainers' && query.subject === identity.user.trainerId && identity.user.selfProfileAuthority && identity.user.selfProfileAuthority !== value.scope.authority) fail()
    if (value.unchanged) {
      if (!previous || value.value !== null || previous.revision !== value.revision || JSON.stringify(previous.scope) !== JSON.stringify(value.scope)) fail()
      return previous
    }
  }
  const cover = value.scope?.temporaryCover === true
  if (cover && (!query.subject || query.resource !== 'clients' || !value.scope.coachingNotes)) fail()
  const directory = directorySnapshot(value.value, identity.user, cover ? query.subject : null)
  const items = directory.data[query.resource]
  if (query.locate && value.page > 1 && !items.some(item => item.id === query.locate)) fail()
  if (items.length !== Math.min(LIST_PAGE_SIZE, value.total - (value.page - 1) * LIST_PAGE_SIZE) || (query.subject && (items.length !== 1 || items[0].id !== query.subject))) fail()
  if (!Array.isArray(value.trainerChoices) || value.trainerChoices.length > 2000 || value.trainerChoices.some(row => !uuid(row.id) || typeof row.name !== 'string') || !Array.isArray(value.typeChoices) || value.typeChoices.some(name => typeof name !== 'string')) fail()
  return { items, directory, ...(query.subject ? { revision: value.revision, scope: value.scope } : {}), currentPage: value.page, pageCount: value.pageCount, total: value.total, trainerChoices: value.trainerChoices, typeChoices: value.typeChoices }
}
