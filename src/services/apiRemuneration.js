import { validPayCycle } from '../app/remuneration.js'
import { canViewRemuneration, canManageRemuneration } from '../app/permissions.js'
import { ApiError } from './apiClient.js'
import { reconciledCommand } from './apiCommand.js'
import { validSessionDate } from '../app/sessionRules.js'

const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value)
const hash = value => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value)
const integer = value => Number.isSafeInteger(value) && value >= 0
const fail = () => { throw new ApiError('API_RESPONSE', 'Remuneration could not be verified.') }
const invalid = () => { throw new ApiError('INVALID_REQUEST', 'Choose a trainer and reviewed pay cycle.') }
const timestamp = value => typeof value === 'string' && Number.isFinite(Date.parse(value))
const text = value => typeof value === 'string' && Boolean(value.trim())
const time = value => typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value)
export function payPeriod(value) {
  if (!value || !validPayCycle(value.key) || ![value.start, value.end, value.payout].every(validSessionDate) || value.start >= value.end || value.end >= value.payout || value.end !== `${value.key}-15` || value.payout !== `${value.key}-16`) fail()
}
function record(value, user, current = false) {
  if (!value || !uuid(value.trainerId) || !text(value.trainerName) || !hash(value.revision) || !Array.isArray(value.rows) || value.rows.length > 2000 || ![value.sessions, value.totalSessions, value.minutes, value.amountCents, value.reviewCount].every(integer) || typeof value.closed !== 'boolean' || typeof value.changed !== 'boolean' || !['In progress', 'No sessions', 'Pending review', 'Pending approval', 'Approved'].includes(value.status)) fail()
  payPeriod(value.cycle)
  if (user.role === 'trainer' && value.trainerId !== user.trainerId) fail()
  if (new Set(value.rows.map(row => row.sessionId)).size !== value.rows.length) fail()
  for (const row of value.rows) {
    if (!uuid(row.sessionId) || !uuid(row.clientId) || !text(row.clientName) || !['Individual', 'Couple'].includes(row.clientType) || !hash(row.source) || !validSessionDate(row.date) || row.date < value.cycle.start || row.date > value.cycle.end || !time(row.from) || !time(row.to) || row.from >= row.to || !integer(row.durationMinutes) || typeof row.billable !== 'boolean' || !['scheduled', 'planned', 'completed'].includes(row.status) || !['peak', 'offPeak'].includes(row.band) || !(row.amountCents === null || integer(row.amountCents)) || !Array.isArray(row.issues) || !row.issues.every(text)) fail()
  }
  if (value.totalSessions !== value.rows.length || value.sessions !== value.rows.filter(row => row.billable).length || value.minutes !== value.rows.reduce((sum, row) => sum + row.durationMinutes, 0) || value.amountCents !== value.rows.reduce((sum, row) => sum + (row.amountCents ?? 0), 0) || value.reviewCount !== value.rows.filter(row => row.issues.length).length) fail()
  if (value.status === 'Approved') {
    if (current || !uuid(value.approvedBy) || !timestamp(value.approvedAt) || !value.current) fail()
    record(value.current, user, true)
    if (value.current.trainerId !== value.trainerId || value.current.cycle.key !== value.cycle.key) fail()
  } else if (value.current !== null || value.approvedBy !== null || value.approvedAt !== null || value.changed) fail()
  return value
}

/** Verify financial totals and actor scope before rendering; uncertain approval retains its original intent. */
export function remunerationCommands(http, actionSession, reconciled = () => {}) {
  const actor = async generation => {
    const session = await actionSession(generation)
    if (!canViewRemuneration(session.user)) throw new ApiError('forbidden', 'Remuneration access is restricted.', 403)
    return session
  }
  const approve = reconciledCommand(http, actionSession, {
    scopeFor: input => input.reviews ? input.cycle : `${input.cycle}/${input.trainerId}`,
    reconciled: (saved, input, generation) => reconciled({ result: saved, input }, generation),
    label: 'Remuneration approval', allowed: canManageRemuneration, path: input => input.reviews ? `/api/remuneration/${input.cycle}/approval` : `/api/remuneration/${input.cycle}/${input.trainerId}/approval`,
    receiptPath: input => input.reviews ? '/api/remuneration-batches' : '/api/remuneration-approvals',
    bodyFor: input => input.reviews ? { reviews: input.reviews } : { revision: input.revision },
    validate(value, input) {
      if (input.reviews) {
        const count = Object.keys(input.reviews).length
        if (!Array.isArray(value) || value.length !== count || new Set(value.map(item => item?.trainerId)).size !== count || new Set(value.map(item => item?.id)).size !== count) fail()
        for (const item of value) {
          if (!uuid(item?.id) || !uuid(item.trainerId) || !input.reviews[item.trainerId] || item.cycle !== input.cycle || item.revision !== input.reviews[item.trainerId].revision || !timestamp(item.approvedAt)) fail()
        }
        return value
      }
      if (!uuid(value?.id) || value.trainerId !== input.trainerId || value.cycle !== input.cycle || value.revision !== input.revision || !timestamp(value.approvedAt)) fail()
      return value
    },
  })
  return {
    async list(generation) {
      const { user, sessionGeneration } = await actor(generation)
      const views = await http.get('/api/remuneration', { expectedGeneration: sessionGeneration })
      if (!Array.isArray(views) || views.length > 2000 || new Set(views.map(view => view.key)).size !== views.length) fail()
      for (const view of views) {
        payPeriod(view.cycle)
        if (view.key !== view.cycle.key || typeof view.isCurrent !== 'boolean' || !Array.isArray(view.trainers) || new Set(view.trainers.map(row => row.trainerId)).size !== view.trainers.length) fail()
        for (const row of view.trainers) { record(row, user); if (row.cycle.key !== view.key) fail() }
      }
      return views
    },
    async detail(input, generation) {
      if (!validPayCycle(input?.cycle) || !uuid(input.trainerId)) invalid()
      const { user, sessionGeneration } = await actor(generation)
      if (user.role === 'trainer' && user.trainerId !== input.trainerId) throw new ApiError('not_found', 'This remuneration is unavailable.', 404)
      const result = record(await http.get(`/api/remuneration/${input.cycle}/${input.trainerId}`, { expectedGeneration: sessionGeneration }), user)
      if (result.trainerId !== input.trainerId || result.cycle.key !== input.cycle) fail()
      return result
    },
    async approveAll(input, generation) {
      const reviews = Object.entries(input?.reviews ?? {})
      if (!validPayCycle(input?.cycle) || !reviews.length || reviews.length > 2000 || !reviews.every(([id, row]) => uuid(id) && hash(row?.revision) && Object.keys(row).length === 1)) invalid()
      return approve({ cycle: input.cycle, reviews: input.reviews }, generation, { retryOnly: input.retryOnly })
    },
    async approve(input, generation) {
      if (!validPayCycle(input?.cycle) || !uuid(input.trainerId) || !hash(input.revision)) invalid()
      return approve({ cycle: input.cycle, trainerId: input.trainerId, revision: input.revision }, generation, { retryOnly: input.retryOnly })
    },
    recovery: approve,
    pendingInput: approve.pendingInput,
  }
}
