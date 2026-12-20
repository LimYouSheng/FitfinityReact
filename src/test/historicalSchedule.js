import { mockDb } from '../services/mockDb.js'
import { mutateSessionRecords } from '../services/sessionMutation.js'

// Pre-permission-change records still have to be readable and reversible.
export function historicalSchedule(type, fields, sessionId) {
  const db = mockDb.read()
  const booking = db.sessions.find(item => item.id === sessionId)
  const trainerId = booking?.trainerId ?? 't1'
  const actor = db.users.find(user => user.trainerId === trainerId)
  const request = { type, trainerId, ...fields }
  if (booking) {
    const { date, from, to, scheduleState = 'scheduled', clientId } = booking
    Object.assign(request, { sessionId, clientId, previous: { date, from, to, scheduleState } })
  }
  const id = 'legacy-' + type
  const notice = { id, request, sessionId, trainerId, clientId: request.clientId, title: 'Historical request',
    body: 'Pending change', kind: type + '_request', status: 'pending', recipientRole: 'owner',
    createdAt: new Date().toISOString(), readBy: {} }
  if (type === 'session_postpone') {
    mutateSessionRecords(actor, 'session.postpone', state => {
      state.messages.push({ ...notice, recipientUserId: actor.id, recipientTrainerId: trainerId })
    })
  } else {
    mockDb.mutate(state => {
      state.messages.push(notice, { ...notice, id: id + '-receipt', requestId: id, request: undefined,
        recipientRole: undefined, recipientTrainerId: trainerId })
    })
  }
  return mockDb.read().messages.find(item => item.id === id)
}
