import { packageForRecord } from './purchaseLookup.js'
import { adminMessageAllowed } from './adminProjection.js'

/** Recipient selectors are additive: renewal notices reach operations and a trainer. */
export function messageVisibleTo(user, message, db) {
  if (!user?.id || !message || (user.role === 'admin' && !adminMessageAllowed(message, user))) return false
  // Recheck demo reads against current ownership, including direct mark-read
  // calls. The connected app supplies its own server-checked receipt list.
  if (db && user.role === 'trainer' && message.sessionId) {
    const row = db.sessions.find(session => session.id === message.sessionId)
    if (message.kind === 'session_plan' && row?.trainerId !== user.trainerId) return false
    if (['session_transfer', 'session_update', 'session_time_update', 'saved_edit'].includes(message.kind)) {
      if (!row) return false
      const client = db.clients.find(item => item.id === row.clientId)
      if (row.trainerId !== user.trainerId && packageForRecord(client, row)?.trainerId !== user.trainerId) return false
    }
  }
  return message.recipientUserId === user.id ||
    (Boolean(user.role) && message.recipientRole === user.role) ||
    (user.role === 'admin' && message.recipientRole === 'owner') ||
    (user.role === 'trainer' && Boolean(user.trainerId) && (message.recipientTrainerId === user.trainerId || message.recipientTrainerIds?.includes(user.trainerId) === true))
}

/** UI read state belongs to this viewer; other users' receipts never leave persistence. */
export function messageForUser(message, user) {
  const result = { ...message }
  if (user?.role === 'trainer' && message.kind === 'renewal' && message.body) result.body = message.body.split('\nTrainer · ')[0]
  if (user?.role === 'trainer' && message.kind === 'trainer_permissions') {
    result.title = 'Permissions updated'
    result.body = `Your permissions have changed.\n${message.body}`
  }
  if (user?.role === 'trainer' && message.kind === 'trainer_rates') {
    result.title = 'Session rates updated'
    result.body = `${message.body}\nView your profile to check your new rates.`
  }
  if (user?.role === 'trainer' && message.kind === 'session_transfer' && (!message.trainerId || user.trainerId === message.trainerId)) {
    result.title = message.title.replace('Session reassigned', 'Session assigned')
    result.body = `${message.body.split('\n')[0]}\n${message.actorName} assigned this session to you.`
  }
  if (user?.role === 'trainer' && message.kind === 'package_updated' && message.trainerId && user.trainerId !== message.trainerId) {
    result.title = 'Schedule updated'
    result.body = `Your bookings changed. Updated by ${message.actorName}.`
    for (const key of ['trainerId', 'clientId', 'sessionId', 'purchaseId', 'recipientTrainerIds', 'recipientTrainerId']) delete result[key]
  }
  if (user?.role === 'trainer' && message.kind === 'client_assignment' && message.trainerId && user.trainerId !== message.trainerId) {
    result.title = 'Client reassigned'
    result.body = 'This assignment has ended.'
    for (const key of ['trainerId', 'clientId', 'sessionId', 'purchaseId']) delete result[key]
  }
  if (user?.role === 'trainer' && message.kind === 'package_added') {
    const personal = message.body.split('\nPackage Trainer · ')[0]
    result.body = message.actorId === user.id ? personal.split('\nAdded by')[0] + '\nYou added this package' : personal
    if (message.actorId !== user.id) result.title = message.title.replace('Package added', 'Package assigned to you')
  }
  const receipts = message.readBy ?? {}
  const read = Boolean(user?.id && Object.hasOwn(receipts, user.id))
  delete result.readBy
  delete result.readAt
  result.read = read
  if (read && receipts[user.id].readAt) result.readAt = receipts[user.id].readAt
  return result
}

/** Shared legacy flags have no reader identity. Never attribute them to every recipient. */
export function normalizeMessageReceipts(db) {
  for (const message of db.messages ?? []) {
    if (!Object.hasOwn(message, 'readBy')) {
      message.readBy = {}
      if (message.read && !message.recipientRole && (message.recipientUserId || message.recipientTrainerId)) {
        const recipients = db.users.filter(user => messageVisibleTo(user, message))
        if (recipients.length === 1) message.readBy[recipients[0].id] = message.readAt ? { readAt: message.readAt } : {}
      }
    }
    delete message.read
    delete message.readAt
  }
}
