import { formatDate } from '../utils/date.js'
import { businessClock, today } from './clock.js'
import { clientPackages } from './clientPackages.js'
import { managesOperations } from './permissions.js'

const renewalPurchaseId = message => message.purchaseId ?? message.renewal?.clientPackageId
const packageIdFor = (client, purchased = client.package) => purchased.id ?? `legacy-package-${client.id}-${purchased.startDate}`

// Another usable active or upcoming purchase suppresses renewal, even with overlapping validity.
function hasNextPackage(client, purchased, day = today()) {
  return Boolean(purchased?.endDate && client && clientPackages(client).some(next => next.id !== purchased.id &&
    next.status !== 'inactive' && next.stage !== 'archived' && next.endDate >= day && next.used < next.total))
}

export function renewalStatus(message, client) {
  if (message.kind !== 'renewal') return null
  if (message.renewalDismissal) return 'removed'
  if (!client) return 'active'
  const purchaseId = renewalPurchaseId(message)
  const purchased = purchaseId
    ? clientPackages(client).find(item => item.id === purchaseId)
    : client.package
  return hasNextPackage(client, purchased) ? 'renewed' : 'active'
}

export function canDismissRenewal(user, message, client) {
  if (typeof message?.canDismissRenewal === 'boolean') return message.canDismissRenewal && message.kind === 'renewal' && message.renewalStatus === 'active'
  return message?.kind === 'renewal' && (!message.renewalStatus || message.renewalStatus === 'active') &&
    (managesOperations(user) || (user?.role === 'trainer' && Boolean(user.trainerId) && client && clientPackages(client).some(purchased => purchased.id === renewalPurchaseId(message) && purchased.trainerId === user.trainerId)))
}

export function appendRenewalMessage(db, client, createdAt = new Date().toISOString(), purchased = client.package) {
  const threshold = db.settings.renewal.remainingSessions
  if (client.status === 'inactive' || purchased?.status === 'inactive' || !purchased || !Number.isInteger(purchased.total) || !Number.isInteger(purchased.used)
    || purchased.total < 1 || purchased.used < 0 || purchased.used > purchased.total
    || !Number.isInteger(threshold) || threshold < 1) return null

  const clientPackageId = packageIdFor(client, purchased)
  const existing = db.messages.find(message => message.kind === 'renewal' && message.clientId === client.id
    && message.renewal?.type === 'last_sessions' && message.renewal.clientPackageId === clientPackageId)
  if (existing) return existing
  const remaining = purchased.total - purchased.used
  if (!purchased.used || remaining !== Math.min(threshold, purchased.total - 1) ||
    hasNextPackage(client, purchased, businessClock(new Date(createdAt)).date)) return null
  const trainer = db.trainers?.find(item => item.id === purchased.trainerId)?.name ?? purchased.trainerName

  const message = {
    id: `renewal-${encodeURIComponent(clientPackageId)}`,
    createdAt,
    recipientRole: 'owner',
    ...(purchased.trainerId ? { recipientTrainerId: purchased.trainerId, trainerId: purchased.trainerId } : {}),
    clientId: client.id,
    title: `Renewal follow-up · ${client.name}`,
    body: [`${purchased.used} / ${purchased.total} sessions used`,
      `${remaining} session${remaining === 1 ? '' : 's'} remaining`,
      `Expiry · ${formatDate(purchased.endDate)}`, ...(trainer ? [`Trainer · ${trainer}`] : [])].join('\n'),
    kind: 'renewal',
    renewal: { type: 'last_sessions', clientPackageId, used: purchased.used, total: purchased.total, remaining },
    readBy: {},
  }
  db.messages.push(message)
  return message
}

export function migrateRenewalMessages(db, createdAt = new Date().toISOString()) {
  if (db.renewalMessageVersion === 1) return false
  const previous = (db.messages ?? []).filter(message => message.kind === 'renewal')
  db.messages = (db.messages ?? []).filter(message => message.kind !== 'renewal')
  for (const client of db.clients) {
    if (!client.package) continue
    client.package.id ??= packageIdFor(client)
    const legacy = previous.find(message => message.clientId === client.id)
    const message = appendRenewalMessage(db, client, legacy?.createdAt ?? createdAt)
    if (message && legacy) {
      message.id = legacy.id
      if (legacy.readBy) message.readBy = structuredClone(legacy.readBy)
      else {
        // Leave identity recovery to the message-receipt migration after renewal routing.
        delete message.readBy
        message.read = legacy.read ?? false
        if (legacy.readAt) message.readAt = legacy.readAt
      }
    }
  }
  db.renewalMessageVersion = 1
  return true
}
