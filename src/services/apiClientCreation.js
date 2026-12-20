import { ApiError } from './apiClient.js'
import { reconciledCommand } from './apiCommand.js'
import { DEFAULT_SESSION_MINUTES, preferenceContains } from '../app/availability.js'
import { sessionDurationMinutes } from '../app/sessionRules.js'
import { normaliseAssessments } from '../app/assessmentForms.js'

const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value)
const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const interval = s => s && days.includes(s.day) && /^([01]\d|2[0-3]):[0-5]\d$/.test(s.from) && /^([01]\d|2[0-3]):[0-5]\d$/.test(s.to) && s.from < s.to

export function purchaseTermsBody(draft) {
  return { packageId: draft.packageId, packageVersion: draft.packageVersion, startDate: draft.startDate,
    sessionsPerWeek: Number(draft.sessionsPerWeek), genderPreference: 'No gender preference',
    clientPreferences: draft.clientPreferences.map(({ days, from, to }) => ({ days, from, to })) }
}

export function clientMatchBody(draft) {
  return { ...purchaseTermsBody(draft), includeWindows: true, ...(draft.sessionMinutes == null ? {} : { sessionMinutes: draft.sessionMinutes }) }
}

/** Only show times consistent with the initiating preview, including retained renewal slots. */
export function decodeClientMatches(value, query) {
  const duration = query.sessionMinutes ?? DEFAULT_SESSION_MINUTES
  const validMatch = match => {
    if (!uuid(match?.trainerId) || !Number.isSafeInteger(match.trainerVersion) || match.trainerVersion < 1 ||
        (match.trainerName !== undefined && (typeof match.trainerName !== 'string' || !match.trainerName.trim())) ||
        !Number.isSafeInteger(match.matches) || match.matches < 1 || match.total !== query.clientPreferences.length ||
        match.matches > match.total || Object.keys(match).some(key => !['trainerId', 'trainerVersion', 'trainerName', 'matches', 'total', 'schedule', 'windows'].includes(key))) return false
    const schedule = match.schedule
    if (!Array.isArray(schedule) || schedule.length !== Number(query.sessionsPerWeek) ||
        !schedule.every(interval) || new Set(schedule.map(slot => slot.day)).size !== schedule.length) return false
    const retained = match.trainerId === query.trainerId && query.fixedWeeklySchedule
    if (retained && retained.length !== schedule.length) return false
    if (match.windows !== undefined) {
      if (retained || !Array.isArray(match.windows) || !match.windows.length ||
          !match.windows.every(group => Array.isArray(group) && group.every(slot => interval(slot) &&
            Object.keys(slot).every(key => ['day', 'from', 'to'].includes(key)) &&
            query.clientPreferences.some(block => preferenceContains(block, slot)) &&
            sessionDurationMinutes(slot) >= duration) &&
            new Set(group.map(slot => slot.day)).size === schedule.length)) return false
      if (!schedule.every(s => match.windows[0].some(w => s.day === w.day && w.from === s.from && s.to <= w.to))) return false
    }
    return schedule.every(slot => query.clientPreferences.some(block => preferenceContains(block, slot)) &&
      (retained ? retained.some(saved => saved.day === slot.day && saved.from === slot.from && saved.to === slot.to)
        : sessionDurationMinutes(slot) === duration))
  }
  if (!Array.isArray(value?.matches) || Object.keys(value).some(key => key !== 'matches') ||
      !value.matches.every(validMatch) || new Set(value.matches.map(match => match.trainerId)).size !== value.matches.length) {
    throw new ApiError('API_RESPONSE', 'Trainer matching could not be verified. Try again.')
  }
  return value.matches
}

export function clientCreationCommands(http, actionSession) {
  const save = reconciledCommand(http, actionSession, {
    label: 'Client creation', roles: ['owner', 'admin', 'trainer'], path: () => '/api/clients', receiptPath: '/api/client-creations',
    validate(value) {
      if (!uuid(value?.id) || !((value.purchaseId === null && value.version === 1) || (uuid(value.purchaseId) && value.version === 2)) || Object.keys(value).some(key => !['id', 'version', 'purchaseId'].includes(key))) throw new ApiError('API_RESPONSE', 'Client creation could not be verified. Check the same creation again.')
      return value
    },
  })
  return {
    async preview(draft, generation) {
      const { user, sessionGeneration } = await actionSession(generation)
      if (!['owner', 'admin', 'trainer'].includes(user.role)) throw new ApiError('forbidden', 'Client matching is unavailable for this account.', 403)
      const query = clientMatchBody(draft)
      const value = await http.post('/api/client-onboarding/matches?include_trainer_names=true', query, { csrf: true, idempotencyKey: crypto.randomUUID(), expectedGeneration: sessionGeneration })
      return decodeClientMatches(value, query)
    },
    create({ draft }, generation) {
      if (!draft || !Array.isArray(draft.people) || !Array.isArray(draft.clientPreferences) || !Array.isArray(draft.fixedWeeklySchedule)) throw new ApiError('INVALID_REQUEST', 'Review the complete client creation form.')
      const people = draft.people.slice(0, draft.type === 'Couple' ? 2 : 1).map(person => {
        const { name, email, birthday, gender, phone, emergencyContact, healthNotes } = person
        return { name, email, birthday, gender, phone, emergencyContact, healthNotes,
          assessments: Object.values(normaliseAssessments(person.assessments)).map(record => ({ formId: record.formId, formVersion: record.version, assessmentDate: record.date, answers: record.answers })) }
      })
      if (draft.pendingOnly) return save({ type: draft.type, people, remarks: draft.remarks }, generation)
      return save({ ...purchaseTermsBody(draft), type: draft.type, people, trainerId: draft.trainerId,
        trainerVersion: draft.trainerVersion, fixedWeeklySchedule: draft.fixedWeeklySchedule.map(({ day, from, to }) => ({ day, from, to })), remarks: draft.remarks }, generation)
    },
  }
}
