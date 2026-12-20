import { clientIsActive } from './clientActivity.js'
import { managesOperations } from './permissions.js'
import { clientAssignedToTrainer, sessionIsInactive } from './clientPackages.js'
export function isActive(record) {
  return (record?.status ?? 'active') === 'active'
}

export function trainerPending(trainer) {
  return isActive(trainer) && Boolean(trainer.awaitingAvailability || trainer.awaitingFirstSignIn)
}

export function activeTrainers(trainers) {
  return trainers.filter(isActive)
}

const compareStatus = (a, b) => Number(!isActive(a)) - Number(!isActive(b))
const compareText = (a, b) => a < b ? -1 : a > b ? 1 : 0
const compareNames = (a, b) => compareText(String(a.name ?? '').toLowerCase(), String(b.name ?? '').toLowerCase())
  || compareText(String(a.name ?? ''), String(b.name ?? ''))
  || compareText(String(a.id ?? ''), String(b.id ?? ''))
const compareClientOrder = (a, b) => Number(clientIsActive(b)) - Number(clientIsActive(a))
  || Number(!a.startDate) - Number(!b.startDate)
  || (a.startDate && b.startDate ? compareText(b.startDate, a.startDate) : 0)
  || compareNames(a, b)

export function sortActiveFirst(records) {
  return [...records].sort((a, b) => compareStatus(a, b) || compareNames(a, b))
}

export function trainerSelectableForAvailability(trainer) {
  return isActive(trainer)
}

export function visibleClientsForUser(user, clients, sessions = []) {
  const scoped = managesOperations(user) ? clients : clients.filter(client =>
    clientAssignedToTrainer(client, user.trainerId, sessions)
  )
  return [...scoped].sort(compareClientOrder)
}

export function visibleTrainersForOwner(trainers) {
  return sortActiveFirst(trainers)
}

export function remainingTrainerSessions(trainerId, sessions, clients = []) {
  return sessions
    .filter(session =>
      session.trainerId === trainerId &&
      !sessionIsInactive(clients.find(client => client.id === session.clientId), session) &&
      !['completed', 'cancelled'].includes(session.status)
    )
    .sort((a, b) => `${a.date}T${a.from}`.localeCompare(`${b.date}T${b.from}`))
}
