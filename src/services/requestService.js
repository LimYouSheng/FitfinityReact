import { mutateSessionRecords } from './sessionMutation.js'
import { applySessionPostponement } from '../app/sessionPostponement.js'
import { managesOperations } from '../app/permissions.js'
import { sessionIsInactive } from '../app/clientPackages.js'
import { hasSessionDebit, sessionDurationMinutes } from '../app/sessionRules.js'
import { requestTypes } from '../app/requestTypes.js'
import { applyWeeklySchedule, availabilityBlocks, businessNow, requireActiveActor, sameAvailability, sameSlots, sessionTimeChangeError, validateAvailability } from '../app/scheduleChanges.js'
import { requireSessionSlotAvailable } from '../app/bookingAvailability.js'
import { delay, mockDb, staleRecord } from './mockDb.js'

import { formatDate } from '../utils/date.js'

function decisionTitle(db, message, status) {
  const { type, trainerId } = message.request
  const name = db.clients.find(row => row.id === message.clientId)?.name ?? db.trainers.find(row => row.id === trainerId)?.name
  const change = { session_time: 'Session time change', session_trainer: 'Trainer change', session_postpone: 'Postponement', trainer_availability: 'Availability change', fixed_weekly_schedule: 'Weekly schedule change' }[type]
  return `${change} ${status}${name ? ' · ' + name : ''}`
}

const snapshot = session => ({ date: session.date, from: session.from, to: session.to, scheduleState: session.scheduleState ?? 'scheduled' })

function cancellationTarget(db, messageId, actor) {
  const staff = requireActiveActor(db, actor)
  const trainer = db.trainers.find(item => item.id === staff.trainerId)
  if (staff.role !== 'trainer' || trainer?.status !== 'active') throw new Error('Only an active trainer can cancel their own requests.')
  const message = db.messages.find(item => item.id === messageId)
  if (message?.recipientRole !== 'owner' || !requestTypes.includes(message.request?.type) || message.request.trainerId !== staff.trainerId) {
    throw new Error('This request is unavailable for your account.')
  }
  if (message.status !== 'pending' && !(message.status === 'cancelled' && message.cancelledBy?.id === staff.id)) {
    throw staleRecord('This request is no longer pending.')
  }
  return { message, staff }
}

export const requestService = {
  async cancel(messageId, actor) {
    await delay(120)
    const current = cancellationTarget(mockDb.read(), messageId, actor)
    if (current.message.status === 'cancelled') return current.message
    const state = mutateSessionRecords(actor, 'request.cancel', db => {
      const { message, staff } = cancellationTarget(db, messageId, actor)
      const cancelledAt = new Date().toISOString()
      const cancelledBy = { id: staff.id, name: staff.name, trainerId: staff.trainerId }
      const cancellation = { status: 'cancelled', cancelledAt, cancelledBy }
      Object.assign(message, cancellation)
      for (const receipt of db.messages.filter(item => item.requestId === message.id)) Object.assign(receipt, cancellation)
      const notice = {
        ...cancellation, requestId: message.id, createdAt: cancelledAt, readBy: {}, kind: 'request_decision',
        sessionId: message.request.sessionId, clientId: message.clientId, trainerId: staff.trainerId,
        title: decisionTitle(db, message, 'cancelled'),
        body: `Cancelled by ${staff.name}`,
      }
      db.messages.push(
        { ...notice, id: `cancellation-${message.id}-owner`, recipientRole: 'owner' },
        { ...notice, id: `cancellation-${message.id}-${staff.trainerId}`, recipientTrainerId: staff.trainerId },
      )
    })
    return state.messages.find(item => item.id === messageId)
  },

  async resolve(messageId, decision, actor) {
    await delay(120)
    if (!['approved', 'rejected'].includes(decision)) throw new Error('Choose approve or reject.')
    const state = mutateSessionRecords(actor, 'request.resolve', db => {
      const owner = db.users.find(user => user.id === actor?.id)
      if (!managesOperations(actor) || !managesOperations(owner) || owner.role !== actor.role || (owner.status ?? 'active') !== 'active') {
        throw new Error('Only an active owner can decide requests.')
      }
      const message = db.messages.find(item => item.id === messageId)
      const request = message?.request
      if (!request || !requestTypes.includes(request.type) || message.recipientRole !== 'owner') {
        throw new Error('Request not found.')
      }
      if (message.status !== 'pending') throw new Error('This request has already been decided.')
      const session = db.sessions.find(item => item.id === request.sessionId)
      if (decision === 'approved' && request.type === 'session_postpone') {
        if (Object.hasOwn(request, 'lastSlot')) throw new Error('This obsolete replacement-slot request must be rejected and recreated.')
        if (!session || session.trainerId !== request.trainerId || !db.trainers.some(item => item.id === request.trainerId && item.status === 'active')) throw new Error('The requesting trainer or session assignment changed. Reject this request.')
        message.updatedSessions = applySessionPostponement(db, session.id, request.expected, message.id).changes.length
      } else if (decision === 'approved' && request.type === 'fixed_weekly_schedule') {
        const client = db.clients.find(item => item.id === request.clientId)
        if (!client || client.trainerId !== request.trainerId || (request.clientPackageId && request.clientPackageId !== client.package?.id) || !sameSlots(client.fixedWeeklySchedule, request.oldSlots)) {
          throw new Error('The client assignment or weekly schedule changed after this request. Reject it and request the updated change.')
        }
        message.updatedSessions = applyWeeklySchedule(db, client, request.newSlots)
      } else if (decision === 'approved' && request.type === 'trainer_availability') {
        const trainer = db.trainers.find(item => item.id === request.trainerId)
        if (trainer?.status !== 'active') throw new Error('The trainer is no longer active.')
        if (!sameAvailability(trainer.availability, request.oldAvailability)) throw new Error('Availability changed after this request. Reject it and submit a new request.')
        trainer.availability = validateAvailability(availabilityBlocks(request.newAvailability))
        if (Object.values(trainer.availability).some(slots => slots.length)) trainer.awaitingAvailability = false
      } else if (decision === 'approved') {
        const requester = db.trainers.find(item => item.id === request.trainerId)
        const client = db.clients.find(item => item.id === session?.clientId)
        if (!session || ['completed', 'cancelled'].includes(session.status) || client?.status !== 'active' || sessionIsInactive(client, session) || requester?.status !== 'active') {
          throw new Error('The session, client or requesting trainer is no longer eligible. Reject this request.')
        }
        if (session.trainerId !== request.trainerId || (request.previous && Object.keys(snapshot(session)).some(key => snapshot(session)[key] !== (key === 'scheduleState' ? request.previous[key] ?? 'scheduled' : request.previous[key])))) {
          throw new Error('The session changed after this request. Reject it and request the updated change.')
        }
        if (request.type === 'session_time') {
          if (session.acknowledgement || hasSessionDebit(db.packageCreditTransactions ?? [], session.id)) throw new Error('Acknowledged or debited sessions cannot change their booking.')
          const next = request.next
          if (!next || !/^\d{4}-\d{2}-\d{2}$/.test(next.date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(next.from) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(next.to) || next.from >= next.to) {
            throw new Error('The requested date or time is invalid.')
          }
          const timeError = sessionTimeChangeError(session, next, businessNow(new Date(), db.settings.timeZone))
          if (timeError) throw new Error(`${timeError} Reject this request.`)
          requireSessionSlotAvailable(db, session, next)
          Object.assign(session, { date: next.date, from: next.from, to: next.to, scheduleState: 'scheduled' })
          if (session.outcome) session.outcome.durationMinutes = sessionDurationMinutes(session)
        } else {
          const replacement = db.trainers.find(item => item.id === request.replacementTrainerId && item.status === 'active')
          if (!replacement || replacement.id === session.trainerId) throw new Error('The replacement trainer is no longer eligible.')
          requireSessionSlotAvailable(db, session, { trainerId: replacement.id })
          session.trainerId = replacement.id
        }
        session.detailsUpdatedAt = new Date().toISOString()
      }
      const decidedAt = new Date().toISOString()
      Object.assign(message, { status: decision, decidedAt, decidedBy: owner.id })
      for (const receipt of db.messages.filter(item => item.requestId === message.id)) {
        Object.assign(receipt, { status: decision, decidedAt, decidedBy: owner.id })
      }
      const recipients = new Set([request.trainerId])
      if (decision === 'approved' && request.type === 'session_trainer') recipients.add(request.replacementTrainerId)
      const subject = { trainer_availability: 'availability', fixed_weekly_schedule: 'weekly schedule' }[request.type] ?? 'booking'
      let body = decision === 'approved' ? `Approved by ${owner.name}` : `Rejected by ${owner.name}\nThe original ${subject} remains unchanged.`
      if (decision === 'approved' && request.type === 'session_time') body += `\n${formatDate(request.next.date)} · ${request.next.from}–${request.next.to}`
      if (decision === 'approved' && request.type === 'session_postpone') body += '\nDate/time not set'
      for (const trainerId of recipients) {
        db.messages.push({
          id: `decision-${message.id}-${trainerId}`, recipientTrainerId: trainerId,
          sessionId: request.sessionId, clientId: message.clientId, trainerId,
          title: decisionTitle(db, message, decision),
          body,
          kind: 'request_decision', status: decision, createdAt: decidedAt, readBy: {}, requestId: message.id,
        })
      }
    })
    return state.messages.find(message => message.id === messageId)
  },
}
