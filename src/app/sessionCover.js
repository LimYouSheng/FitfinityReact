import { clientPackages, packageForRecord } from './purchaseLookup.js'

export function isCoveredSession(client, session) {
  const main = packageForRecord(client, session)?.trainerId
  return Boolean(main && session.trainerId && main !== session.trainerId)
}

// After completion, only the Trainer who both owns this purchase and
// conducted this specific session may correct the session as a Trainer.
export function canCoachBooking(user, client, session) {
  return user?.role === 'trainer' && Boolean(user.trainerId) && session?.trainerId === user.trainerId &&
    (!['completed', 'cancelled'].includes(session.status) || packageForRecord(client, session)?.trainerId === user.trainerId)
}

export function isTemporaryCover(user, client, sessions = []) {
  if (user?.role !== 'trainer' || !user.trainerId || !client || client.status === 'inactive') return false
  if (client.temporaryCover === true) return true
  if (clientPackages(client).some(p => p.trainerId === user.trainerId && p.status !== 'inactive' && p.used < p.total)) return false
  return sessions.some(row => {
    if (row.clientId !== client.id || row.trainerId !== user.trainerId || !['scheduled', 'not_planned', 'planned'].includes(row.status)) return false
    const purchase = packageForRecord(client, row)
    return purchase && purchase.status !== 'inactive' && purchase.trainerId !== user.trainerId
  })
}

export function canSeeBooking(user, session, clients = []) {
  if (['owner', 'admin'].includes(user?.role)) return true
  if (user?.role !== 'trainer' || !user.trainerId || !session) return false
  if (session.trainerId === user.trainerId || session.readableByTrainerId === user.trainerId) return true
  const client = clients.find(row => row.id === session.clientId)
  return packageForRecord(client, session)?.trainerId === user.trainerId
}
