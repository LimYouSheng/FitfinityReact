import { clientPackages, packageForRecord } from './purchaseLookup.js'
import { businessClock } from './clock.js'

export const managesOperations = user => ['owner', 'admin'].includes(user?.role)
export const adminAllows = (user, area) => user?.role !== 'admin' || user.approvalNeeded?.[area] !== true
export const canSchedule = user => user?.role === 'trainer' ? user.canManageSchedules !== false : adminAllows(user, 'sessionScheduling')
export const canAddClient = (user, trainers = []) => (managesOperations(user) && adminAllows(user, 'clientCreation')) || (user?.role === 'trainer' && trainers.some(trainer =>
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
export const staffProfileRoute = user => user.role === 'owner' ? 'owner-profile' : user.role === 'trainer' ? 'my-profile' : 'account'
export const staffRoleLabel = user => ({ owner: 'Owner', admin: 'Admin', trainer: 'Trainer' })[user?.role] ?? 'Staff'

export function directChangeAllowed(approvalNeeded) {
  return !approvalNeeded
}

export function editsClientDetails(patch) {
  return Object.keys(patch ?? {}).some(key => !['healthNotes', 'remarks', 'notes'].includes(key))
}

function assignedPurchase(user, client, startedBy) {
  if (!startedBy && (client.intakePending || client.requiresIntake) && !client.package && client.trainerId === user.trainerId) return true
  return clientPackages(client).some(purchase =>
    purchase && purchase.trainerId === user.trainerId && (purchase.status ?? 'active') === 'active' &&
    purchase.used < purchase.total && (!startedBy || purchase.startDate <= startedBy))
}

export function canExchangeForms(user, trainers) {
  if (user?.role === 'admin') return adminAllows(user, 'assessments')
  if (user?.role === 'trainer') return trainers.some(row => row.id === user.trainerId && row.status === 'active' && row.approvalNeeded?.healthFormExchange === true)
  return user?.role === 'owner'
}

// Cover extends read access to notes. It never replaces an independent purchase.
export function coverOnly(user, client) {
  return client?.temporaryCover === true && !(user?.role === 'trainer' && user.trainerId &&
    client.status === 'active' && assignedPurchase(user, client))
}

// A separate cover booking neither grants nor removes the current purchase's schedule.
export function ownsCurrentSchedule(user, client) {
  return user?.role === 'trainer' && Boolean(user.trainerId) && !coverOnly(user, client) &&
    client.status === 'active' && client.package && client.package.status !== 'inactive' &&
    (client.package.trainerId ?? client.trainerId) === user.trainerId
}

export function canReadForms(user, client) {
  return managesOperations(user) ||
    (user?.role === 'trainer' && Boolean(user.trainerId) && client?.status === 'active' && (client.temporaryCover || assignedPurchase(user, client)))
}

export function canEditClientGeneral(user, client, trainers) {
  if (managesOperations(user)) return adminAllows(user, 'clientDetails') && client?.status !== 'inactive'
  return client?.status === 'active' && Boolean(user?.trainerId) &&
    canAddClient(user, trainers) && assignedPurchase(user, client)
}

export function hasPackagePermission(user, trainers = []) {
  if (managesOperations(user)) return adminAllows(user, 'clientPackages')
  return user?.role === 'trainer' && Boolean(user.trainerId) && trainers.some(row =>
    row.id === user.trainerId && row.status === 'active' && row.approvalNeeded?.managePackages === true)
}

export function canManageClientPackage(user, client, trainers = [], purchase, sessions = []) {
  if (coverOnly(user, client) || !hasPackagePermission(user, trainers)) return false
  if (managesOperations(user)) return true
  return client?.status === 'active' &&
    (purchase ? purchase.trainerId === user.trainerId && !purchase.hasUnfinishedCover && !sessions.some(row =>
      row.clientId === client.id && !['completed', 'cancelled'].includes(row.status) &&
      row.trainerId !== user.trainerId && packageForRecord(client, row)?.id === purchase.id)
      : assignedPurchase(user, client))
}

export function canEditClientCoachingNotes(user, client) {
  return !client.temporaryCover && client.status !== 'inactive' && canReadClientCoachingNotes(user, client)
}

export function canReadClientCoachingNotes(user, client) {
  if (managesOperations(user)) return true
  if (user?.role !== 'trainer' || !user.trainerId) return false
  return client.temporaryCover === true || assignedPurchase(user, client, businessClock().date)
}

export function routeTrainerChange(approvalSettings, field) {
  return approvalSettings[field] ? 'blocked' : 'direct'
}
