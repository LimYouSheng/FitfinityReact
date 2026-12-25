import { ApiError } from './apiClient.js'
import { reconciledCommand } from './apiCommand.js'
import { pendingSession } from './sessionRecovery.js'
import { validPlanItem } from './apiSessionReads.js'
import { CUSTOM_EXERCISE } from '../app/exerciseLibrary.js'
import { normalizeExercisePlan, validateExercisePlan } from '../app/sessionRules.js'

const uuid = v => typeof v === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(v)
const fail = () => { throw new ApiError('API_RESPONSE', 'The exercise plan could not be verified.') }
const itemsValid = v => Array.isArray(v) && v.length <= 2000 && v.every(validPlanItem) && new Set(v.map(p => p.id)).size === v.length
const validChoices = v => v.exerciseChoices === undefined || (v.exerciseChoices && typeof v.exerciseChoices === 'object' && !Array.isArray(v.exerciseChoices) && Object.keys(v.exerciseChoices).length === new Set(v.items.map(item => item.name)).size && v.items.every(item => Object.hasOwn(v.exerciseChoices, item.name) && ['active', 'inactive', 'custom'].includes(v.exerciseChoices[item.name])))
const validReview = v => v && Object.keys(v).length === (v.exerciseChoices === undefined ? 4 : 5) && uuid(v.sessionId) && Number.isSafeInteger(v.version) && v.version > 0 && /^[0-9a-f]{64}$/.test(v.expected) && itemsValid(v.items) && validChoices(v)
const validSource = v => v && Object.keys(v).length === 6 && validReview({ sessionId: v.sessionId, version: v.version, expected: v.expected, items: v.items }) && v.items.length > 0 && /^\d{4}-\d{2}-\d{2}$/.test(v.date) && /^\d{2}:\d{2}:\d{2}$/.test(v.startsAt)
const writable = items => normalizeExercisePlan(items).map(({ id, name, weight, reps, rounds, rest, customDetails }) => ({ id, name, weight, reps, rounds, rest, customDetails }))

/** Keep the exact reviewed plan frozen until a lost-response save is reconciled. */
export function sessionPlanCommands(http, actionSession) {
  const command = reconciledCommand(http, actionSession, {
    scopeFor: input => input.sessionId,
    label: 'Exercise plan', roles: ['owner', 'admin', 'trainer'], path: v => `/api/sessions/${v.sessionId}/${v.copySource ? 'copy-plan' : 'plan'}`, receiptPath: '/api/session-plans',
    bodyFor: v => v.copySource ? { expected: v.reviewed.expected, sourceId: v.copySource.sessionId, sourceExpected: v.copySource.expected } : { expected: v.reviewed.expected, items: v.items },
    validate(value, input) {
      if (!value || Object.keys(value).length !== (input.copySource ? 5 : 4) || value.sessionId !== input.sessionId || !Number.isSafeInteger(value.version) || value.version <= input.reviewed.version || !itemsValid(value.items) || value.items.length !== input.items.length || typeof value.savedAt !== 'string' || !Number.isFinite(Date.parse(value.savedAt))) fail()
      if (input.copySource && value.copiedFromSessionId !== input.copySource.sessionId) fail()
      for (const [index, saved] of value.items.entries()) {
        const requested = input.items[index]
        if (input.copySource && (saved.videoAttached || input.copySource.items.some(item => item.id === saved.id))) fail()
        if (!input.copySource && uuid(requested.id) && saved.id !== requested.id) fail()
        if (['name', 'weight', 'reps', 'rounds', 'rest'].some(k => saved[k] !== requested[k]) || JSON.stringify(saved.customDetails) !== JSON.stringify(requested.customDetails)) fail()
      }
      return value
    },
  })
  return {
    async review({ id, expectedVersion, includeCatalogue = false }, generation) {
      if (!uuid(id) || !Number.isSafeInteger(expectedVersion) || expectedVersion < 1) throw new ApiError('INVALID_REQUEST', 'Reload this session before editing its plan.')
      const session = await actionSession(generation)
      const { sessionGeneration } = session
      const pending = await pendingSession(command, session, id)
      if (pending) {
        if (pending.copySource) throw new ApiError('SAVE_UNCERTAIN', 'Your previous exercise plan change is still pending.')
        return { reviewed: pending.reviewed, draft: pending.items, uncertain: true }
      }
      const viewed = await http.get(`/api/sessions/${id}/plan-review${includeCatalogue ? '?include_catalogue=true' : ''}`, { expectedGeneration: sessionGeneration })
      if (!validReview(viewed) || viewed.sessionId !== id || (includeCatalogue && !viewed.exerciseChoices)) fail()
      if (viewed.version !== expectedVersion) throw new ApiError('VERSION_CONFLICT', 'This session changed. Reload before editing its plan.', 409)
      return { reviewed: viewed, draft: viewed.items.map(item => viewed.exerciseChoices ? { ...item, exerciseChoice: viewed.exerciseChoices[item.name] === 'active' ? item.name : CUSTOM_EXERCISE } : item), uncertain: false }
    },
    async previous({ sessionId }, generation) {
      if (!uuid(sessionId)) throw new ApiError('INVALID_REQUEST', 'Reload this session before previewing a plan.')
      const session = await actionSession(generation)
      const { sessionGeneration } = session
      const pending = await pendingSession(command, session, sessionId)
      if (pending) {
        if (!pending.copySource) throw new ApiError('SAVE_UNCERTAIN', 'Your previous exercise plan change is still pending.')
        return { target: pending.reviewed, source: pending.copySource, uncertain: true }
      }
      const viewed = await http.get(`/api/sessions/${sessionId}/previous-plan`, { expectedGeneration: sessionGeneration })
      if (!viewed || Object.keys(viewed).length !== 2 || !validReview(viewed.target) || viewed.target.sessionId !== sessionId || (viewed.source !== null && !validSource(viewed.source))) fail()
      return { ...viewed, uncertain: false }
    },
    async copy(input, generation) {
      if (!validReview(input?.reviewed) || input.sessionId !== input.reviewed.sessionId || !validSource(input.copySource)) throw new ApiError('INVALID_REQUEST', 'Preview the previous plan before replacing this plan.')
      return command({ sessionId: input.sessionId, reviewed: input.reviewed, copySource: input.copySource, items: writable(input.copySource.items) }, generation, { retryOnly: input.retryOnly })
    },
    async save(input, generation) {
      if (!validReview(input?.reviewed) || input.sessionId !== input.reviewed.sessionId || !Array.isArray(input.items)) throw new ApiError('INVALID_REQUEST', 'Review the exercise plan before saving.')
      const error = validateExercisePlan(input.items, input.reviewed.items)
      if (error) throw new ApiError('INVALID_REQUEST', error)
      return command({ sessionId: input.sessionId, reviewed: input.reviewed, items: writable(input.items) }, generation, { retryOnly: input.retryOnly })
    },
    pendingInput: command.pendingInput,
  }
}
