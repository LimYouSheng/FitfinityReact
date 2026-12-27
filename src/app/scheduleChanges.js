import { packageForRecord, sessionIsInactive } from './clientPackages.js'
import { businessClock } from './clock.js'
import { DAYS, availabilityBlockError, availabilityByDay } from './availability.js'
import { parseDateOnly, weekday } from '../utils/date.js'
import { isOpenSession, sessionDurationMinutes, sessionScheduleError } from './sessionRules.js'
import { sessionBookingConflict } from './bookingAvailability.js'

export function availabilityBlocks(availability = {}) {
  return DAYS.flatMap(day => (availability[day] ?? []).map(([from, to], index) => ({ id: `${day}-${index}`, days: [day], from, to })))
}

export function validateAvailability(blocks) {
  if (!Array.isArray(blocks)) throw new Error('Availability blocks are required.')
  const accepted = []
  for (const block of blocks) {
    const error = availabilityBlockError(block, accepted, true)
    if (error) throw new Error(error)
    accepted.push(block)
  }
  return availabilityByDay(accepted)
}

export function sameAvailability(a, b) {
  return JSON.stringify(availabilityByDay(availabilityBlocks(a))) === JSON.stringify(availabilityByDay(availabilityBlocks(b)))
}

export function sameSlots(a = [], b = []) {
  const normalized = slots => slots.map(({ day, from, to }) => ({ day, from, to })).sort((x, y) => DAYS.indexOf(x.day) - DAYS.indexOf(y.day))
  return JSON.stringify(normalized(a)) === JSON.stringify(normalized(b))
}

export function requireActiveActor(db, actor) {
  const stored = db.users.find(user => user.id === actor?.id)
  if (!stored || stored.role !== actor.role || (stored.status ?? 'active') !== 'active' || (stored.role === 'trainer' && stored.trainerId !== actor.trainerId)) {
    throw new Error('An active staff identity is required.')
  }
  return stored
}

export const businessNow = businessClock

export function sessionTimeChangeError(session, next, clock) {
  if (['completed', 'cancelled'].includes(session.status)) return 'Completed or cancelled sessions cannot request a time change.'
  const validStart = slot => /^\d{4}-\d{2}-\d{2}$/.test(slot.date ?? '') &&
    /^([01]\d|2[0-3]):[0-5]\d$/.test(slot.from ?? '') &&
    Number.isFinite(parseDateOnly(slot.date).getTime()) && parseDateOnly(slot.date).toISOString().slice(0, 10) === slot.date
  const hasStarted = slot => slot.date < clock.date || (slot.date === clock.date && slot.from <= clock.time)
  if (session.acknowledgement) return 'Acknowledged bookings are locked.'
  if (!isOpenSession(session) && !validStart(session)) return 'Invalid session date or start time.'
  if (!isOpenSession(session) && hasStarted(session)) return 'Edit time before the session starts.'
  if (next && sessionScheduleError({ ...session, ...next })) return 'Check the date and start/end times.'
  return next && hasStarted(next) ? 'Choose a start time in the future.' : null
}

export function weeklyScheduleChanges(db, client, nextSlots, now = new Date()) {
  if (!client || client.status !== 'active') throw new Error('The client is no longer active.')
  const trainer = db.trainers.find(item => item.id === client.trainerId)
  if (trainer?.status !== 'active') throw new Error('The assigned trainer is no longer active.')
  if (!Array.isArray(nextSlots) || nextSlots.length !== client.fixedWeeklySchedule.length || !nextSlots.length) throw new Error('Keep the existing weekly session count.')
  const days = new Set()
  for (const slot of nextSlots) {
    const error = availabilityBlockError({ days: [slot.day], from: slot.from, to: slot.to })
    if (error) throw new Error(error)
    if (days.has(slot.day)) throw new Error('Choose a different day for each session.')
    days.add(slot.day)
  }
  const clock = businessNow(now, db.settings?.timeZone)
  const original = client.fixedWeeklySchedule
  if (new Set(nextSlots.map(s => s.id)).size !== nextSlots.length || original.some(old => !nextSlots.some(s => s.id === old.id))) throw new Error('Review the latest weekly schedule.')
  const lastDates = new Map()
  const changes = db.sessions.filter(session => {
    if (isOpenSession(session) || session.acknowledgement) return false
    if (session.clientId !== client.id || sessionIsInactive(client, session) || ['completed', 'cancelled'].includes(session.status)) return false
    const purchased = packageForRecord(client, session)
    if (!purchased || purchased.id !== client.package?.id) return false
    return session.date > clock.date || (session.date === clock.date && session.from > clock.time)
  }).sort((a, b) => a.date.localeCompare(b.date) || a.from.localeCompare(b.from) || a.id.localeCompare(b.id)).map(session => {
    const day = weekday(session.date)
    const matchingTime = original.filter(item => item.from === session.from && item.to === session.to)
    const prior = original.find(item => item.id === session.weeklySlotId) ?? original.find(item => item.day === day)
      ?? (original.length === 1 ? original[0] : matchingTime.length === 1 ? matchingTime[0] : null)
    if (!prior) throw new Error(`The session on ${session.date} has no matching weekly slot. Review its date before changing the weekly schedule.`)
    const slot = nextSlots.find(item => item.id === prior.id)
    const target = parseDateOnly(session.date)
    target.setUTCDate(target.getUTCDate() + DAYS.indexOf(slot.day) - DAYS.indexOf(day))
    if (target < parseDateOnly(clock.date)) target.setUTCDate(target.getUTCDate() + 7)
    const key = JSON.stringify([session.packageId, slot.id])
    const previous = lastDates.get(key)
    if (previous && target <= previous) target.setTime(previous.getTime() + 7 * 86400000)
    if (target.getUTCFullYear() > 9999) throw new Error('Choose a weekly day that keeps all sessions within the calendar.')
    lastDates.set(key, target)
    return { ...session, date: target.toISOString().slice(0, 10), from: slot.from, to: slot.to }
  }).filter(session => {
    const previous = db.sessions.find(item => item.id === session.id)
    return session.date !== previous.date || session.from !== previous.from || session.to !== previous.to
  })
  if (changes.some(session => session.date === clock.date && session.from <= clock.time)) throw new Error('A new session time would already have passed today.')
  const changedById = new Map(changes.map(session => [session.id, session]))
  const candidate = db.sessions.map(session => changedById.get(session.id) ?? session)
  for (const session of changes) {
    if (sessionBookingConflict({ ...db, sessions: candidate }, session)) {
      throw new Error(`The weekly change conflicts with another session on ${session.date}. Choose another time.`)
    }
  }
  return changes
}

export function applyWeeklySchedule(db, client, slots) {
  const changes = weeklyScheduleChanges(db, client, slots)
  for (const changed of changes) {
    const session = db.sessions.find(item => item.id === changed.id)
    Object.assign(session, { date: changed.date, from: changed.from, to: changed.to })
    if (session.outcome) session.outcome.durationMinutes = sessionDurationMinutes(session)
  }
  client.fixedWeeklySchedule = slots.map(slot => ({ ...slot }))
  client.package.fixedWeeklySchedule = structuredClone(client.fixedWeeklySchedule)
  return changes.length
}
