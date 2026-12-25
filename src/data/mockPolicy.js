import { EXERCISE_LIBRARY } from './mockExercises.js'

export const mockPolicy = {
  timeZone: 'Asia/Singapore', currency: 'SGD', locale: 'en-SG',
  packageValidity: { 12: 90, 24: 180, 36: 270 },
  packageSessionCount: { minimum: 1, maximum: 365 },
  renewal: { remainingSessions: 2 },
  videoRetentionDays: 7,
  packageValidityRule: { sessions: 12, days: 90 },
  weeklyFrequencies: [1, 2, 3, 4, 5, 6, 7], freeGymMinimumFrequency: 2,
  availability: { from: '18:00', to: '19:00' },
  defaultCountryCode: '+65', defaultRelationship: 'Spouse',
  trainerTypes: ['Strength & Conditioning', 'Personal Trainer'],
  trainerRates: { peak: 80, offPeak: 55 },
  approvalDefaults: { healthFormExchange: true, availability: true, sessionTime: true, trainerReassignment: true, fixedWeeklySchedule: true, addClient: false, managePackages: false },
  exerciseCategories: Object.keys(EXERCISE_LIBRARY),
  sessionHours: 24,
  remuneration: { cycleEndDay: 15, payoutDay: 16, weekendDays: [0, 6], peakWindows: [[390, 510], [1080, 1230]] },
}

const defaultRules = { minimumLength: 15, maximumLength: 128, spacesAllowed: false }

// Defaults follow the installed build. Only explicit, typed overrides belong in demo storage.
export function normalizeDemoRules(settings) {
  const rules = settings.credentialRules ?? settings.password
  delete settings.password
  delete settings.credentialRules
  if (!rules) return
  const { minimumLength, maximumLength, spacesAllowed } = rules
  if (!Number.isSafeInteger(minimumLength) || minimumLength < 1 ||
      !Number.isSafeInteger(maximumLength) || maximumLength < minimumLength) return
  if (minimumLength === 12 && maximumLength === 128 && spacesAllowed === undefined) return
  if (minimumLength === defaultRules.minimumLength && maximumLength === defaultRules.maximumLength &&
      spacesAllowed === defaultRules.spacesAllowed) return
  settings.credentialRules = { minimumLength, maximumLength, spacesAllowed: spacesAllowed === true }
}

export function demoPasswordRules(settings) {
  return { ...(settings.credentialRules ?? defaultRules) }
}

export const mockAccountPassword = 'FitfinityDemo1!'
