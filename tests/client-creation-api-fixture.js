import { availabilityByDay, DAYS } from '../src/app/availability.js'
import { addDays, matchTrainers } from '../src/app/clientOnboarding.js'
import { directoryId } from '../src/test/directory.js'

/** Build preview responses from the simulator's trainer hours and actual purchased terms. */
export function fixtureMatches(directory, body) {
  const template = directory.packages.find(row => row.id === body.packageId)
  const trainers = directory.trainers.map(row => ({ ...row, availability: availabilityByDay(row.availability.map(slot => ({
    days: [DAYS[slot.weekday]], from: slot.starts_at.slice(0, 5), to: slot.ends_at.slice(0, 5),
  }))) }))
  const calendar = { ...body, definition: { total: template.total_sessions, validityDays: template.validity_days } }
  return matchTrainers(trainers, body.clientPreferences, calendar).map(({ trainer, matches, total, schedule }) => ({
    trainerId: trainer.id, trainerVersion: trainer.version, matches, total, schedule: schedule.map(({ day, from, to }) => ({ day, from, to })),
  }))
}

// Deterministic transport/recovery fixture; real matching and atomicity use PostgreSQL tests.
export function clientCreationApiFixture({ state, path, request, body, json, error }) {
  if (!['/api/client-onboarding/matches', '/api/clients'].includes(path) && !path.startsWith('/api/client-creations/')) return false
  if (!['owner', 'admin'].includes(state.user.role)) { error('forbidden', 403); return true }
  if (request.method === 'GET') {
    const key = path.split('/').at(-1)
    state.clientCreationReads?.push(key)
    if (state.clientCreationUnavailable) { error('service_unavailable', 503); return true }
    const saved = state.clientCreationReceipts?.get(key)
    if (saved) json(saved); else error('not_found', 404)
    return true
  }
  if (path.endsWith('/matches')) {
    if (state.clientMatchFailure) { state.clientMatchFailure = false; error('service_unavailable', 503); return true }
    json({ matches: fixtureMatches(state.directory, body) })
    return true
  }
  const key = request.headers['idempotency-key']
  state.clientCreationReceipts ??= new Map()
  if (!state.clientCreationReceipts.has(key)) {
    const source = state.directory.clients[0]
    const template = state.directory.packages.find(row => row.id === body.packageId)
    const trainer = state.directory.trainers.find(row => row.id === body.trainerId)
    if (!template || !trainer) { error('state_conflict', 409); return true }
    const client = { ...structuredClone(source), id: directoryId(100), trainer_id: trainer.id, name: body.people.map(p => p.name).join(' & '), kind: body.type === 'Couple' ? 'couple' : 'individual', remarks: body.remarks,
      people: body.people.map((p, i) => ({ id: directoryId(101 + i), version: 1, position: i + 1, name: p.name, email: p.email, birthday: p.birthday, gender: p.gender,
        phone_country_code: p.phone.countryCode, phone_number: p.phone.number, emergency_name: p.emergencyContact.name, emergency_relationship: p.emergencyContact.relationship,
        emergency_country_code: p.emergencyContact.countryCode, emergency_number: p.emergencyContact.number })),
      purchases: [{ ...structuredClone(source.purchases[0]), id: directoryId(103), used: 0, name: template.name, total_sessions: template.total_sessions, validity_days: template.validity_days,
        purchased_trainer_id: trainer.id, trainer_id: trainer.id, trainer_name: trainer.name,
        template_id: template.id, template_revision: template.revision, sessions_per_week: body.sessionsPerWeek,
        start_date: body.startDate, end_date: addDays(body.startDate, template.validity_days - 1),
        schedule: body.fixedWeeklySchedule.map((slot, i) => ({ id: directoryId(104 + i), weekday: DAYS.indexOf(slot.day), starts_at: `${slot.from}:00`, ends_at: `${slot.to}:00` })) }] }
    state.clientCreationBody = body
    state.directory.clients.push(client)
    state.clientCreationReceipts.set(key, { id: client.id, version: 2, purchaseId: directoryId(103) })
  }
  if (state.clientCreateUnknown) { state.clientCreateUnknown = false; error('service_unavailable', 503); return true }
  json(state.clientCreationReceipts.get(key))
  if (state.clientCreateRefreshFailure) state.unavailable = true
  return true
}
