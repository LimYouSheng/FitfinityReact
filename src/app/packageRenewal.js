import { preferenceContains } from './availability.js'
import { businessClock } from './clock.js'
import { addDays, buildClientSessions, clientStepErrors, firstSessionDate, packageForDraft, scheduleFitsWindows } from './clientOnboarding.js'
import { requireActiveClient, clientPackages } from './clientPackages.js'
import { sessionBookingConflict } from './bookingAvailability.js'
import { selectedPackage } from './packages.js'

/** Match the API review source without changing the client's actual current purchase. */
export function renewalSource(client, user) {
  if (user?.role !== 'trainer' || !client.package) return client
  const purchase = clientPackages(client).filter(item =>
    item.trainerId === user.trainerId && item.status !== 'inactive')
    .sort((a, b) => b.startDate.localeCompare(a.startDate) || b.id.localeCompare(a.id))[0]
  if (purchase === client.package) return client
  return { ...client, trainerId: user.trainerId, package: purchase,
    fixedWeeklySchedule: purchase?.fixedWeeklySchedule ?? [], clientPreferences: purchase?.clientPreferences ?? [] }
}

/** The saved weekly schedule remains authoritative when opening a new purchase. */
export function packageDraftForClient(client, sessions, packages, today, reviewedMinimumStartDate) {
  const minimumStartDate = reviewedMinimumStartDate ?? addDays(today, 1)
  if (!client.package?.id) return {
    clientId: client.id, clientName: client.name, packageId: '', startDate: minimumStartDate, minimumStartDate,
    sessionsPerWeek: 1, clientPreferences: [], trainerId: client.trainerId ?? '', expectedTrainerId: client.trainerId,
    expectedSchedule: [], requestId: crypto.randomUUID(),
  }
  const firstScheduled = firstSessionDate(minimumStartDate, client.fixedWeeklySchedule)
  const clientPreferences = structuredClone(client.clientPreferences ?? [])
  for (const slot of client.fixedWeeklySchedule ?? []) {
    if (!clientPreferences.some(block => preferenceContains(block, slot))) {
      clientPreferences.push({ id: `saved-${slot.id}`, days: [slot.day], from: slot.from, to: slot.to })
    }
  }
  const active = packages.filter(item => item.status === 'active')
  const template = active.find(item => item.id === client.package.templateId)
  const legacyMatches = client.package.templateId ? [] : active.filter(item => item.total === client.package.total)
  const matchingTerms = legacyMatches.filter(item => item.validityDays === client.package.validityDays)
  const legacyTemplate = legacyMatches.length === 1 ? legacyMatches[0] : matchingTerms.length === 1 ? matchingTerms[0] : null
  return {
    clientId: client.id,
    clientName: client.name,
    packageId: template?.id ?? legacyTemplate?.id ?? '',
    startDate: firstScheduled || minimumStartDate,
    minimumStartDate,
    sessionsPerWeek: client.package.sessionsPerWeek,
    clientPreferences,
    trainerId: client.trainerId,
    fixedWeeklySchedule: structuredClone(client.fixedWeeklySchedule),
    expectedPackageId: client.package.id,
    expectedTrainerId: client.trainerId,
    expectedSchedule: structuredClone(client.fixedWeeklySchedule),
    requestId: globalThis.crypto?.randomUUID?.() ?? `package-${Date.now()}-${Math.random().toString(36).slice(2)}`,
  }
}

export function buildPackageRenewal(db, client, draft, id) {
  requireActiveClient(client)
  if (draft.startDate <= businessClock(new Date(), db.settings.timeZone).date) throw new Error('Choose a future availability date.')
  for (const step of ['package', 'availability', 'matching']) {
    const errors = clientStepErrors({ ...draft, minimumStartDate: undefined }, step)
    if (Object.keys(errors).length) throw new Error(Object.values(errors)[0])
  }
  const trainer = db.trainers.find(item => item.id === draft.trainerId && item.status === 'active')
  if (!trainer) throw new Error('Choose an active trainer.')
  const definition = selectedPackage(db, draft)
  const schedule = structuredClone(draft.fixedWeeklySchedule)
  if (!scheduleFitsWindows(trainer, draft.clientPreferences, schedule, draft.sessionsPerWeek) ||
      schedule.some(slot => !slot.id) || new Set(schedule.map(slot => slot.id)).size !== schedule.length) {
    throw new Error('Review the fixed weekly schedule against the selected trainer and client availability.')
  }
  const purchasedPackage = { id, templateId: definition.id, templateVersion: definition.version, name: definition.name,
    trainerId: trainer.id, fixedWeeklySchedule: structuredClone(schedule), clientPreferences: structuredClone(draft.clientPreferences),
    ...packageForDraft(draft, definition, db.settings.freeGymMinimumFrequency) }
  const sessions = buildClientSessions({ ...client, trainerId: trainer.id, package: purchasedPackage, fixedWeeklySchedule: schedule })
  if (sessions.length !== purchasedPackage.total) throw new Error('Every session must fit within package validity. Choose another frequency or package.')
  for (const session of sessions) {
    if (sessionBookingConflict(db, session)) throw new Error(`The new package conflicts with a session on ${session.date}. Review availability, trainer or weekly schedule.`)
  }
  return { purchasedPackage, schedule, sessions }
}
