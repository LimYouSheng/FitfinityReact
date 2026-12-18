import { businessClock } from './clock.js'

export const managesOperations = user => ['owner', 'admin'].includes(user?.role)
export const canAddClient = (user, trainers = []) => managesOperations(user) || (user?.role === 'trainer' && trainers.some(trainer =>
  trainer.id === user.trainerId && trainer.status === 'active' && trainer.approvalNeeded?.addClient === true))
const manages = (user, area) => user?.role === 'owner' || (user?.role === 'admin' && user.dangerZone?.[area] === true)
export const canEditTrainerRates = user => manages(user, 'trainerRates')
export const canManageTrainerGrants = user => manages(user, 'trainerGrants')
export const canResetAuthenticator = (user, targetRole) =>
  (targetRole === 'trainer' && manages(user, 'resetTrainerAuthenticators')) ||
  (targetRole === 'admin' && user?.role === 'owner')
export const canManageRemuneration = user => manages(user, 'remuneration')
export const canViewTrainerRates = user => user?.role === 'trainer' || canEditTrainerRates(user)
export const canViewRemuneration = user => user?.role === 'trainer' || canManageRemuneration(user)
export const staffRoleLabel = user => ({ owner: 'Owner', admin: 'Admin', trainer: 'Trainer' })[user?.role] ?? 'Staff'

export function directChangeAllowed(approvalNeeded) {
  return !approvalNeeded
}

export function editsClientDetails(patch) {
  return Object.keys(patch ?? {}).some(key => !['healthNotes', 'remarks', 'notes'].includes(key))
}

function assignedPurchase(user, client, startedBy) {
  if (!startedBy && (client.intakePending || client.requiresIntake) && !client.package && client.trainerId === user.trainerId) return true
  return [client.package, ...(client.additionalPackages ?? []), ...(client.packageHistory ?? [])].some(purchase =>
    purchase && purchase.trainerId === user.trainerId && (purchase.status ?? 'active') === 'active' &&
    purchase.used < purchase.total && (!startedBy || purchase.startDate <= startedBy))
}

export function canEditClientGeneral(user, client, trainers) {
  if (managesOperations(user)) return client?.status !== 'inactive'
  return client?.status === 'active' && Boolean(user?.trainerId) &&
    canAddClient(user, trainers) && assignedPurchase(user, client)
}

export function canManageClientPackage(user, client, trainers = [], purchase) {
  if (managesOperations(user)) return true
  return user?.role === 'trainer' && Boolean(user.trainerId) && client?.status === 'active' &&
    trainers.some(row => row.id === user.trainerId && row.status === 'active' && row.approvalNeeded?.managePackages === true) &&
    (purchase ? purchase.trainerId === user.trainerId : assignedPurchase(user, client))
}

export function canEditClientCoachingNotes(user, client) {
  return client.status !== 'inactive' && canReadClientCoachingNotes(user, client)
}

export function canReadClientCoachingNotes(user, client) {
  if (managesOperations(user)) return true
  if (user?.role !== 'trainer' || !user.trainerId) return false
  return assignedPurchase(user, client, businessClock().date)
}

export function routeTrainerChange(approvalSettings, field) {
  return approvalSettings[field] ? 'request' : 'direct'
}
