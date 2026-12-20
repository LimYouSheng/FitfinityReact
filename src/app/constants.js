export const OWNER_NAV = [
  { key: 'dashboard', label: 'Dashboard' },
  { key: 'sessions', label: 'Sessions', group: 'Operations' },
  { key: 'clients', label: 'Clients', group: 'Operations' },
  { key: 'trainers', label: 'Trainers', group: 'Operations' },
  { key: 'remuneration', label: 'Remuneration', group: 'Remuneration' },
  { key: 'owner-profile', label: 'Profile', group: 'System' },
  { key: 'messages', label: 'Messages', group: 'System' },
  { key: 'admins', label: 'Admin', group: 'System' },
  { key: 'packages', label: 'Packages', group: 'Management' },
  { key: 'exercises', label: 'Exercise Library', group: 'Management' },
  { key: 'content', label: 'Content Management', group: 'Management' },
]

export const ADMIN_NAV = OWNER_NAV.filter(item => item.key !== 'admins').map(item => item.key === 'owner-profile' ? { ...item, key: 'account' } : item)

export const TRAINER_NAV = [
  { key: 'dashboard', label: 'Dashboard' },
  { key: 'sessions', label: 'Sessions', group: 'Trainer' },
  { key: 'clients', label: 'Clients', group: 'Trainer' },
  { key: 'remuneration', label: 'Remuneration', group: 'Remuneration' },
  { key: 'my-profile', label: 'Profile', group: 'System' },
  { key: 'messages', label: 'Messages', group: 'System' },
]

export const CLIENT_LABEL = 'Add and Edit Clients'
export const CLIENT_PACKAGES_LABEL = 'Manage Client Packages'
export const EXCHANGE_LABEL = 'Manage Health Forms'
export const SCHEDULE_FIELDS = ['availability', 'sessionTime', 'trainerReassignment', 'fixedWeeklySchedule']
export const TRAINER_PERMISSIONS = [
  ['addClient', CLIENT_LABEL], ['healthFormExchange', EXCHANGE_LABEL],
  ['managePackages', CLIENT_PACKAGES_LABEL], ['availability', 'Manage Schedules', SCHEDULE_FIELDS],
]

// Keep the existing wire fields for clients that have different scheduling rules.
export const APPROVAL_FIELDS = [
  ...SCHEDULE_FIELDS.map(field => [field, 'Manage Schedules']),
  TRAINER_PERMISSIONS[0], TRAINER_PERMISSIONS[2], TRAINER_PERMISSIONS[1],
]
export const isTrainerGrant = field => ['addClient', 'managePackages', 'healthFormExchange'].includes(field)

export const DAYS = [
  'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday',
]
