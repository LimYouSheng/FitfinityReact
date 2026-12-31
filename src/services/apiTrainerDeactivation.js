import { validInterval } from '../utils/scheduleTime.js'
import { ApiError } from './apiClient.js'
import { reconciledCommand } from './apiCommand.js'
import { validSessionDate } from '../app/sessionRules.js'

const uuid = v => typeof v === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(v)
const version = v => Number.isSafeInteger(v) && v > 0
const keys = (v, allowed) => v && Object.keys(v).every(k => allowed.includes(k))
const rows = v => Array.isArray(v) && v.length <= 2000 && new Set(v.map(r => r?.id)).size === v.length
const fail = () => { throw new ApiError('API_RESPONSE', 'The Trainer deactivation could not be verified.') }
function validTrainerDeactivation(v) {
  return keys(v, ['id', 'version', 'name', 'accountId', 'accountVersion', 'expected', 'sessions']) && uuid(v.id) && version(v.version)
    && typeof v.name === 'string' && v.name.trim() && /^[0-9a-f]{64}$/.test(v.expected)
    && (v.accountId === null ? v.accountVersion === null : uuid(v.accountId) && version(v.accountVersion))
    && rows(v.sessions) && v.sessions.every(s => keys(s, ['id', 'version', 'clientId', 'clientName', 'purchaseId', 'trainerId', 'scheduleState', 'date', 'startsAt', 'endsAt', 'choices'])
      && uuid(s.id) && version(s.version) && uuid(s.clientId) && uuid(s.purchaseId) && s.trainerId === v.id && typeof s.clientName === 'string'
      && (s.scheduleState === 'open' ? [s.date, s.startsAt, s.endsAt].every(x => x === null) : s.scheduleState === 'booked' && validSessionDate(s.date) && validInterval(s.startsAt, s.endsAt))
      && rows(s.choices) && s.choices.every(t => keys(t, ['id', 'name', 'version', 'error']) && uuid(t.id) && t.id !== v.id && version(t.version) && typeof t.name === 'string' && (t.error === null || typeof t.error === 'string' && t.error.trim())))
}
const validSelection = (reviewed, replacements) => replacements && typeof replacements === 'object' && !Array.isArray(replacements)
  && Object.entries(replacements).every(([id, trainer]) => reviewed.sessions.some(s => s.id === id && (trainer === null || s.choices.some(t => t.id === trainer))))
export function trainerDeactivationCommands(http, actionSession) {
  const save = reconciledCommand(http, actionSession, {
    scopeFor: input => input.id,
    label: 'Trainer deactivation', path: input => `/api/trainers/${input.id}/deactivation`, receiptPath: '/api/trainer-deactivations',
    bodyFor: ({ reviewed, replacements }) => ({ expected: reviewed.expected, replacements }),
    validate(value, input) {
      if (!keys(value, ['id', 'version', 'status']) || value.id !== input.id || value.version !== input.reviewed.version + 1 || value.status !== 'inactive') fail()
      return value
    },
  })
  const sessionFor = async generation => {
    const current = await actionSession(generation)
    if (!['owner', 'admin'].includes(current.user.role)) throw new ApiError('forbidden', 'Trainer deactivation is unavailable for this account.', 403)
    return current.sessionGeneration
  }
  return {
    async review({ id, expectedVersion }, generation) {
      if (!uuid(id) || !version(expectedVersion)) throw new ApiError('INVALID_REQUEST', 'Reload the Trainer before deactivating.')
      const current = await sessionFor(generation), pending = save.pendingInput(current, id)
      if (pending) {
        return { reviewed: pending.reviewed, replacements: pending.replacements, uncertain: true }
      }
      const reviewed = await http.get(`/api/trainers/${id}/deactivation-review`, { expectedGeneration: current })
      if (!validTrainerDeactivation(reviewed) || reviewed.id !== id) fail()
      if (reviewed.version !== expectedVersion) throw new ApiError('VERSION_CONFLICT', 'This Trainer changed. Reload before deactivating.', 409)
      return { reviewed, replacements: {}, uncertain: false }
    },
    async preview({ id, reviewed, replacements }, generation) {
      if (!validTrainerDeactivation(reviewed) || reviewed.id !== id || !validSelection(reviewed, replacements)) throw new ApiError('INVALID_REQUEST', 'Review the replacement batch before continuing.')
      const current = await sessionFor(generation)
      if (save.hasPending(current, id)) throw new ApiError('SAVE_UNCERTAIN', 'The previous Trainer deactivation is still unconfirmed.')
      const result = await http.post(`/api/trainers/${id}/deactivation-review`, { expected: reviewed.expected, replacements }, { csrf: true, idempotencyKey: crypto.randomUUID(), expectedGeneration: current })
      if (!validTrainerDeactivation(result) || result.id !== id || result.expected !== reviewed.expected) fail()
      return result
    },
    async save({ retryOnly, ...input }, generation) {
      if (!validTrainerDeactivation(input?.reviewed) || input.id !== input.reviewed.id || !validSelection(input.reviewed, input.replacements)
        || input.reviewed.sessions.some(s => input.replacements[s.id] !== null && !s.choices.some(t => t.id === input.replacements[s.id] && t.error === null))) throw new ApiError('INVALID_REQUEST', 'Choose a trainer or Assign Later for each session.')
      return save(input, generation, { retryOnly })
    },
    async reconcile(generation) {
      if (save.hasPending(generation)) await save.reconcile(generation)
    },
  }
}
