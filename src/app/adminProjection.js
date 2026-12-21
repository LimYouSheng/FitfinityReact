import { groupedRestrictions } from './adminApprovals.js'
import { adminAllows, canManageTrainerGrants, canViewRemuneration, canViewTrainerRates } from './permissions.js'

const rateFields = new Set(['rates', 'trainerRates', 'peak_rate_cents', 'off_peak_rate_cents'])
export function adminMessageAllowed(message, user) {
  const area = {
    trainer_created: 'trainerCreation', trainer_profile: 'trainerCreation', trainer_status: 'trainerLifecycle',
    availability_update: 'sessionScheduling', exercise_library_update: 'exerciseLibrary',
    package_setup: 'packageCatalogue', content_update: 'content',
  }[message.kind]
  if (area && !adminAllows({ ...user, approvalNeeded: groupedRestrictions(user.approvalNeeded) }, area)) return false
  if (message.kind === 'trainer_permissions') return canManageTrainerGrants(user)
  if (message.kind === 'trainer_rates') return canViewTrainerRates(user)
  return canViewRemuneration(user) || (message.category !== 'remuneration' && !message.remunerationCycle && !message.kind?.startsWith('remuneration'))
}

/** Keep rate settings independent from the amounts visible in pay reports. */
export function adminProjection(value, user) {
  const visible = key => {
    if (rateFields.has(key)) return canViewTrainerRates(user)
    if (key.startsWith('remuneration') || ['rateCents', 'amountCents'].includes(key)) return canViewRemuneration(user)
    return true
  }
  function project(item) {
    if (Array.isArray(item)) return item.map(project)
    if (!item || typeof item !== 'object' || item instanceof Blob) return item
    return Object.fromEntries(Object.entries(item).filter(([key]) => visible(key))
      .map(([key, data]) => [key, key === 'messages' && Array.isArray(data)
        ? data.filter(message => adminMessageAllowed(message, user)).map(project) : project(data)]))
  }
  return project(value)
}
