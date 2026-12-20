import { CLIENT_LABEL, CLIENT_PACKAGES_LABEL, EXCHANGE_LABEL } from './constants.js'

// A grouped control updates every constituent field in one versioned save.
export const DEFAULT_PERMISSION_GROUPS = [
  ['Clients', [
    ['clientCreation', CLIENT_LABEL, ['clientCreation', 'clientDetails']],
    ['assessments', EXCHANGE_LABEL], ['clientPackages', CLIENT_PACKAGES_LABEL],
    ['clientLifecycle', 'Deactivate and Reactivate Clients'],
  ]],
  ['Trainers', [
    ['trainerCreation', 'Add and Edit Trainers', ['trainerCreation', 'trainerDetails']],
    ['trainerAssignment', 'Change Package Trainer'], ['trainerLifecycle', 'Deactivate and Reactivate Trainers'],
  ]],
  ['Sessions', [['sessionScheduling', 'Manage Sessions and Schedules', [
    'sessionScheduling', 'sessionContent', 'sessionAcknowledgement', 'progressReportSharing', 'sessionPdfSharing',
  ]]]],
  ['Packages', [['packageCatalogue', 'Manage Package Catalogue']]],
]

export const LIBRARY_CONTENT_FIELDS = [['exerciseLibrary', 'Manage Exercise Library'], ['content', 'Manage Content']]
const defaultFields = DEFAULT_PERMISSION_GROUPS.flatMap(([, fields]) => fields)
  .flatMap(([key, label, keys = [key]]) => keys.map(field => [field, label]))
export const ADMIN_APPROVAL_FIELDS = [...defaultFields, ...LIBRARY_CONTENT_FIELDS]

// Older records store one inverted flag per action. A disabled action blocks the entire group.
export function groupedRestrictions(requirements = {}) {
  const result = { ...requirements }
  for (const [, fields] of DEFAULT_PERMISSION_GROUPS) {
    for (const [, , keys] of fields) {
      if (keys?.some(key => requirements[key] === true)) {
        for (const key of keys) result[key] = true
      }
    }
  }
  return result
}

export const defaultAdminApprovals = () => Object.fromEntries([
  ...defaultFields.map(([key]) => [key, false]),
  ...LIBRARY_CONTENT_FIELDS.map(([key]) => [key, true]),
])

// Positive grants. Missing values never confer authority.
export const DANGER_ZONE = [
  ['trainerRates', 'Manage Trainer Rates', 'View and edit Trainer rates.'],
  ['remuneration', 'Manage Remuneration', 'View and approve Trainer remuneration.'],
  ['trainerGrants', 'Manage Trainer Permissions', 'Edit individual permissions on Trainer profiles.'],
  ['resetTrainerAuthenticators', 'Reset Trainer Authenticators', 'Reset a Trainer’s authenticator after verifying their identity.'],
]
export const emptyDangerZone = () => Object.fromEntries(DANGER_ZONE.map(([key]) => [key, false]))
export const validDangerZone = value => Boolean(value && Object.keys(value).length === DANGER_ZONE.length &&
  DANGER_ZONE.every(([key]) => typeof value[key] === 'boolean'))
