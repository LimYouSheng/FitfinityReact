import { clientPackages } from './clientPackages.js'
import { formatDate } from '../utils/date.js'

const requiredForms = 11

function remainingForms(person) {
  const completed = Object.values(person.assessments ?? {}).filter(form => form.status === 'filled').length
  return Math.max(0, requiredForms - completed)
}

/** Participation is derived across all purchases. Only manual deactivation freezes the client. */
export function clientPending(client) {
  if (client.status === 'inactive') return false
  if (client.intakePending !== undefined) return client.intakePending
  return Boolean(client.requiresIntake && (!clientPackages(client).length || !client.people?.length ||
    client.people.some(remainingForms)))
}

export function pendingIntake(client) {
  if (!clientPending(client)) return null
  const needsPackage = clientPackages(client).length === 0
  // A restricted or older API response may omit counts. Missing records are not zero answers.
  const counts = client.intakeRemaining ?? (client.intakePending === undefined && client.people?.length
    ? client.people.map(remainingForms) : null)
  const people = counts?.flatMap((remaining, index) => remaining
    ? [{ name: client.people[index].name, remaining }] : []) ?? []
  const needsForms = people.length > 0 || !needsPackage
  return { needsPackage, needsForms, people }
}

export function clientActivity(client, today) {
  if (client.status === 'inactive') return { active: false, reason: 'Deactivated', membership: false }
  const all = clientPackages(client)
  const enabled = all.filter(p => p.status !== 'inactive')
  const remaining = enabled.filter(p => !(p.used >= p.total))
  const current = remaining.filter(p => !(p.startDate > today || p.endDate < today))
  const membership = current.some(p => p.sessionsPerWeek >= 2)
  if (clientPending(client)) return { active: false, pending: true, reason: '', membership }
  let reason = ''
  if (all.length && !enabled.length) reason = all.length === 1 ? 'Package inactive' : 'Packages inactive'
  else if (enabled.length && !remaining.length) reason = 'Package finished'
  else if (remaining.length && !current.length) {
    if (remaining.some(p => p.startDate > today)) reason = all.length > 1 ? 'Renewal booked' : ''
    else reason = 'Credits left'
  }
  return { active: !all.length || remaining.length > 0, reason, membership }
}

export function clientIsActive(client) {
  // Session reads carry a server decision because they can contain only one purchase.
  return client && !clientPending(client) && (client.inactiveFromPackages === undefined
    ? clientActivity(client).active
    : client.status !== 'inactive' && !client.inactiveFromPackages)
}

/** The API projects across all authorized history. The simulator has the full session collection. */
export function lastAttendance(client, sessions = []) {
  let at = client.lastAttendedAt
  if (at === undefined) {
    for (const row of sessions) {
      if (row.clientId !== client.id || row.status !== 'completed' || row.acknowledgement?.method !== 'signature' || !row.date || !row.from) continue
      const start = row.date + 'T' + row.from
      if (!at || start > at) at = start
    }
  }
  return at ? formatDate(at.slice(0, 10)) + ' · ' + at.slice(11, 16) + ' SGT' : 'No sessions yet'
}
