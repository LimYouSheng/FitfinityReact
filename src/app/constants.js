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

export const ADMIN_NAV = OWNER_NAV.filter(item => !['remuneration', 'admins'].includes(item.key)).map(item => item.key === 'owner-profile' ? { ...item, key: 'account' } : item)

export const TRAINER_NAV = [
  { key: 'dashboard', label: 'Dashboard' },
  { key: 'sessions', label: 'Sessions', group: 'Trainer' },
  { key: 'clients', label: 'Clients', group: 'Trainer' },
  { key: 'remuneration', label: 'Remuneration', group: 'Remuneration' },
  { key: 'my-profile', label: 'Profile', group: 'System' },
  { key: 'messages', label: 'Messages', group: 'System' },
]

export const APPROVAL_FIELDS = [
  ['availability', 'Availability changes'],
  ['sessionTime', 'Session time changes'],
  ['trainerReassignment', 'Trainer reassignment'],
  ['fixedWeeklySchedule', 'Fixed weekly schedule changes'],
  ['addClient', 'Add and Edit Clients'],
  ['managePackages', 'Manage Client Packages'],
]

export const isTrainerGrant = field => field === 'addClient' || field === 'managePackages'

export const DAYS = [
  'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday',
]
