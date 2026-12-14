import { clientPackages } from './clientPackages.js'
import { formatDate } from '../utils/date.js'

/** Participation is derived across all purchases. Only manual deactivation freezes the client. */
export function clientActivity(client, today) {
  if (client.status === 'inactive') return { active: false, reason: 'Deactivated', membership: false }
  const all = clientPackages(client)
  const enabled = all.filter(p => p.status !== 'inactive')
  const remaining = enabled.filter(p => !(p.used >= p.total))
  const current = remaining.filter(p => !(p.startDate > today || p.endDate < today))
  let reason = ''
  if (all.length && !enabled.length) reason = all.length === 1 ? 'Package inactive' : 'Packages inactive'
  else if (enabled.length && !remaining.length) reason = 'Package finished'
  else if (remaining.length && !current.length) {
    if (remaining.some(p => p.startDate > today)) reason = all.length > 1 ? 'Renewal booked' : ''
    else reason = 'Credits left'
  }
  return { active: !all.length || remaining.length > 0, reason,
    membership: current.some(p => p.sessionsPerWeek >= 2) }
}

export function clientIsActive(client) {
  // Session reads carry a server decision because they can contain only one purchase.
  return client && (client.inactiveFromPackages === undefined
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
