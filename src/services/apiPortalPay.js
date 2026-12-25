import { canViewRemuneration } from '../app/permissions.js'
import { ApiError } from './apiClient.js'
import { payPeriod } from './apiRemuneration.js'
import { LIST_PAGE_SIZE } from '../app/pagination.js'
import { portalResourcePolicy } from './portalResourcePolicy.js'
import { validSessionDate } from '../app/sessionRules.js'
import { cycleForDate, matchesCycle } from '../app/remuneration.js'

export const payPageQuery = input => ({ ...(input.history ? {
  history: true, ...(input.year && { year: input.year }), ...(input.month && { month: input.month }), ...(input.status && { status: input.status }),
} : input.cycle ? { cycle: input.cycle } : {}), ...(input.complete ? { complete: true } : {}), page: input.page ?? 1 })
export const payPageKey = input => `remuneration/${new URLSearchParams(Object.entries(payPageQuery(input)).sort(([a], [b]) => a.localeCompare(b)))}`
export const payDetailQuery = input => ({ cycle: input.cycle, trainerId: input.trainerId })
export const payDetailKey = input => `details/remuneration/${new URLSearchParams(Object.entries(payDetailQuery(input)).sort(([a], [b]) => a.localeCompare(b)))}`
const integer = value => Number.isSafeInteger(value) && value >= 0
const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value)
const statuses = ['In progress', 'No sessions', 'Pending review', 'Pending approval', 'Approved']

/** Cache the existing fully verified line report without changing approval intent ownership. */
export function portalPayDetail(reads, revision, detail, serverDate) {
  return async (input, expectedGeneration, { force = false } = {}) => {
    const query = payDetailQuery(input), key = payDetailKey(query)
    const previous = reads.value(key, expectedGeneration), today = serverDate()
    return reads.read(key, expectedGeneration, revision(), async () => {
      let record
      try { record = await detail(query, expectedGeneration) }
      catch (error) { if (error.status === 404) error.resourceDenied = true; throw error }
      if (today && serverDate() !== today) throw new ApiError('READ_SUPERSEDED', 'The business day changed while remuneration was loading.')
      return { items: [record], businessDate: today }
    }, undefined, {
      // A new approval must not reuse a cancelled review's unfinished request.
      supersedePending: input.fresh === true,
      force: input.fresh === true || force || Boolean(previous && today && previous.businessDate !== today),
      maxAge: portalResourcePolicy.remuneration.freshFor,
    })
  }
}

/** Keep authoritative cycle totals separate from the visible trainer page. */
export function portalPay(http, reads, revision, serverDate = () => null) {
  return async (input, expectedGeneration, { speculative = false, force = false } = {}) => {
    const query = payPageQuery(input)
    const previous = reads.value(payPageKey(query), expectedGeneration)
    const today = serverDate()
    const dayChanged = previous && today && previous.businessDate !== today
    const path = `/api/portal/${query.history ? 'remuneration-cycles' : 'remuneration'}?${new URLSearchParams(Object.entries(query).filter(([key]) => key !== 'history').sort(([a], [b]) => a.localeCompare(b)))}`
    if (!speculative) http.promoteRead?.(path, expectedGeneration)
    return reads.read(payPageKey(query), expectedGeneration, revision(), async ({ speculative: background }) => {
      let value
      try { value = await http.get(path, { expectedGeneration, sessionBound: true, readPriority: background ? 'speculative' : 'foreground' }) }
      catch (error) { if (query.cycle && error.status === 404) error.resourceDenied = true; throw error }
      if (http.generation() !== expectedGeneration) throw new ApiError('SESSION_CHANGED', 'Your sign-in changed. Reload before continuing.')
      return normalizePay(http, value, query)
    }, undefined, { speculative, force: force || dayChanged, maxAge: portalResourcePolicy.remuneration.freshFor })
  }
}

export function normalizePay(http, value, query) {
  const identity = http.acceptSession(value?.identity, { adopt: false })
  if (identity.dailyMfa && identity.dailyMfa.state !== 'ready') throw new ApiError('DAILY_MFA_REQUIRED', 'Verify your authenticator to continue.', 423)
  const fail = () => { throw new ApiError('API_RESPONSE', 'The remuneration overview could not be verified.') }
  if (!validSessionDate(value.businessDate)) fail()
  const currentCycle = cycleForDate(value.businessDate, { cycleEndDay: 15 })
  if (!canViewRemuneration(identity.user)) fail()
  if (query.history) {
    if (!integer(value.total) || value.pageCount !== Math.max(1, Math.ceil(value.total / LIST_PAGE_SIZE)) || value.page !== Math.min(query.page, value.pageCount) || !Array.isArray(value.items) || value.items.length !== Math.min(LIST_PAGE_SIZE, value.total - (value.page - 1) * LIST_PAGE_SIZE)) fail()
    const keys = value.items.map(row => row.key)
    if (new Set(keys).size !== keys.length || keys.some((key, index) => index > 0 && key >= keys[index - 1])) fail()
    const includesCurrent = matchesCycle({ key: currentCycle, isCurrent: true }, query)
    if (value.page === 1 && includesCurrent && keys[0] !== currentCycle) fail()
    if (query.status === 'current' && value.total !== Number(includesCurrent)) fail()
    const years = value.years
    if (!Array.isArray(years) || years[0] !== currentCycle.slice(0, 4) || years.some((year, i) => typeof year !== 'string' || !/^\d{4}$/.test(year) || (i && year >= years[i - 1]))) fail()
    for (const row of value.items) {
      payPeriod(row.cycle)
      if (!years.includes(row.key.slice(0, 4)) || !matchesCycle(row, query)) fail()
      if (row.key !== row.cycle.key || row.key > currentCycle || row.isCurrent !== (row.key === currentCycle) || !row.totals || ![row.totals.sessions, row.totals.minutes, row.totals.amountCents].every(integer) || typeof row.totals.anyReview !== 'boolean') fail()
    }
    return { items: value.items, years, total: value.total, currentPage: value.page, pageCount: value.pageCount, businessDate: value.businessDate }
  }
  const pageSize = query.complete ? 2000 : LIST_PAGE_SIZE
  if (query.complete && value.totalTrainers > pageSize) fail()
  payPeriod(value.cycle)
  if (!canViewRemuneration(identity.user) || (query.cycle && value.cycle.key !== query.cycle) || typeof value.isCurrent !== 'boolean' || !integer(value.totalTrainers) || value.pageCount !== Math.max(1, Math.ceil(value.totalTrainers / pageSize)) || value.page !== Math.min(query.page, value.pageCount) || !Array.isArray(value.trainers)) fail()
  if (identity.user.role === 'trainer' && value.totalTrainers > 1) fail()
  if (!value.totals || ![value.totals.sessions, value.totals.minutes, value.totals.amountCents].every(integer) || typeof value.totals.anyReview !== 'boolean') fail()
  if (value.trainers.length !== Math.min(pageSize, value.totalTrainers - (value.page - 1) * pageSize) || new Set(value.trainers.map(row => row.trainerId)).size !== value.trainers.length) fail()
  for (const row of value.trainers) {
    if (!uuid(row.trainerId) || typeof row.trainerName !== 'string' || !row.trainerName.trim() || ![row.sessions, row.totalSessions, row.minutes, row.amountCents, row.reviewCount].every(integer) || row.sessions > row.totalSessions || row.reviewCount > row.totalSessions || !statuses.includes(row.status) || typeof row.changed !== 'boolean' || (row.changed && row.status !== 'Approved') || (identity.user.role === 'trainer' && row.trainerId !== identity.user.trainerId)) fail()
  }
  for (const field of ['sessions', 'minutes', 'amountCents']) {
    const local = value.trainers.reduce((sum, row) => sum + row[field], 0)
    if (local > value.totals[field] || (value.pageCount === 1 && local !== value.totals[field])) fail()
  }
  const reviewed = value.trainers.some(row => row.reviewCount > 0)
  if ((reviewed && !value.totals.anyReview) || (value.pageCount === 1 && reviewed !== value.totals.anyReview)) fail()
  return { ...value, identity: undefined, items: value.trainers, currentPage: value.page }
}
