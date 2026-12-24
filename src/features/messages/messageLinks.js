import { managesOperations, canViewRemuneration } from '../../app/permissions.js'
import { clientPackages } from '../../app/purchaseLookup.js'
import { canSeeBooking, isTemporaryCover } from '../../app/sessionCover.js'
import { formatDate } from '../../utils/date.js'

export function relatedMessageLinks(
  message,
  { user, clients = [], trainers = [], sessions = [], exercises = [], packages = [], contentEntries = [] },
) {
  if (!message || message.kind === 'session_reassigned') return []
  if (Array.isArray(message.relatedLinks)) return message.relatedLinks

  const request = message.request ?? {}
  const clientIds = new Set([message.clientId, request.clientId].filter(Boolean))
  const trainerIds = new Set([
    message.trainerId,
    request.trainerId,
    request.previousTrainerId,
    request.type === 'session_trainer' && request.replacementTrainerId,
    ...(message.trainerIds ?? []),
  ].filter(Boolean))
  const sessionIds = new Set([message.sessionId, request.sessionId].filter(Boolean))

  const visibleSessions = sessions.filter(session =>
    sessionIds.has(session.id) &&
    canSeeBooking(user, session, clients)
  )

  for (const session of visibleSessions) {
    clientIds.add(session.clientId)
    // Keep historical recipients stable even when the booking changes hands.
    if (!trainerIds.size && message.kind !== 'session_transfer') trainerIds.add(session.trainerId)
  }

  const links = visibleSessions.map(session => {
    const client = clients.find(item => item.id === session.clientId)
    return {
      type: 'session',
      id: session.id,
      label: session.date ? `Session · ${client?.name ?? 'Client'} · ${formatDate(session.date)}`
        : `Open session · ${client?.name ?? 'Client'} · Date/time not set`,
    }
  })

  if (message.kind === 'session') return links

  clients
    .filter(client => {
      if (!clientIds.has(client.id)) return false
      if (managesOperations(user)) return true
      if (user.role !== 'trainer' || !user.trainerId) return false
      const purchases = clientPackages(client)
      const assigned = purchases.length ? purchases.some(row => row.trainerId === user.trainerId) : client.trainerId === user.trainerId
      return assigned || isTemporaryCover(user, client, sessions)
    })
    .forEach(client => links.push({ type: 'client', id: client.id, label: `Client · ${client.name}` }))

  trainers
    .filter(trainer =>
      trainerIds.has(trainer.id) &&
      (managesOperations(user) || trainer.id === user.trainerId)
    )
    .forEach(trainer => links.push({ type: 'trainer', id: trainer.id, label: `Trainer · ${trainer.name}` }))

  if (canViewRemuneration(user) && managesOperations(user) && message.kind === 'remuneration_batch' && message.remunerationCycle) {
    links.unshift({ type: 'remuneration', id: message.remunerationCycle, label: 'View Remuneration' })
  }
  if (canViewRemuneration(user) && message.remunerationCycle && message.trainerId &&
      (managesOperations(user) || message.trainerId === user.trainerId)) {
    links.unshift({ type: 'remuneration', id: `${message.remunerationCycle}/${message.trainerId}`, label: `Remuneration · ${message.remunerationCycle}` })
  }

  if (managesOperations(user) && message.exerciseId) {
    const exercise = exercises.find(item => item.id === message.exerciseId)
    if (exercise) links.unshift({ type: 'exercise', id: exercise.id, label: `Exercise · ${exercise.name}` })
  }

  if (managesOperations(user) && message.packageId) {
    const item = packages.find(item => item.id === message.packageId)
    if (item) links.unshift({ type: 'package', id: item.id, label: `Package · ${item.name}` })
  }

  if (managesOperations(user) && message.contentId) {
    const entry = contentEntries.find(item => item.id === message.contentId)
    if (entry) links.unshift({ type: 'content', id: entry.id, label: `Content · ${entry.title}` })
  }

  return links
}
