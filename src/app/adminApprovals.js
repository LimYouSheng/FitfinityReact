// Fixed Admin authority; these switches require Owner review before operational changes.
export const DEFAULT_PERMISSION_GROUPS = [
  ['Clients', [
    ['clientCreation', 'Create clients'], ['clientDetails', 'Edit client details and notes'],
    ['clientLifecycle', 'Deactivate or reactivate clients'], ['assessments', 'Save, correct or void assessments'],
  ]],
  ['Trainers', [
    ['trainerCreation', 'Create Trainers'], ['trainerDetails', 'Edit Trainer details'],
    ['trainerAssignment', 'Change Trainer assignments'], ['trainerLifecycle', 'Deactivate or reactivate Trainers'],
  ]],
  ['Sessions', [
    ['sessionScheduling', 'Change schedules or decide requests'], ['sessionContent', 'Change plans, outcomes or summaries'],
    ['sessionAcknowledgement', 'Acknowledge sessions'],
  ]],
  ['Packages', [['packageCatalogue', 'Manage the package catalogue'], ['clientPackages', 'Add or manage purchased packages']]],
  ['Sharing', [['progressReportSharing', 'Share progress reports'], ['sessionPdfSharing', 'Share session PDFs and recordings']]],
]

export const LIBRARY_CONTENT_FIELDS = [['exerciseLibrary', 'Manage the Exercise Library'], ['content', 'Manage content']]
const defaultFields = DEFAULT_PERMISSION_GROUPS.flatMap(([, fields]) => fields)
export const ADMIN_APPROVAL_FIELDS = [...defaultFields, ...LIBRARY_CONTENT_FIELDS]

// Approval requirements are the inverse of the direct-access checkboxes.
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
