import { canViewTrainerRates } from '../app/permissions.js'
import { directoryCapabilities } from './apiPortalContext.js'
import { clientPackages } from '../app/clientPackages.js'
import { ApiError } from './apiClient.js'
import { validSessionDate } from '../app/sessionRules.js'

const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const fail = () => { throw new ApiError('API_RESPONSE', 'The staff directory could not be verified. Please reload.') }
const list = value => Array.isArray(value) ? value : fail()
const text = value => typeof value === 'string' ? value : fail()
const number = value => Number.isSafeInteger(value) && value >= 0 ? value : fail()
const flag = value => typeof value === 'boolean' ? value : fail()
const choice = (value, options) => options.includes(value) ? value : fail()
const identity = value => /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(text(value)) ? value : fail()
const date = value => validSessionDate(value) ? value : fail()
const base = value => ({ id: identity(value.id), version: number(value.version) || fail(), name: text(value.name), status: choice(value.status, ['active', 'inactive']) })
const phone = person => ({ countryCode: text(person.phone_country_code), number: text(person.phone_number) })
const slot = row => ({ id: identity(row.id), day: days[choice(row.weekday, [0, 1, 2, 3, 4, 5, 6])], from: clockTime(row.starts_at), to: clockTime(row.ends_at) })
function clockTime(value) { if (!/^([01]\d|2[0-3]):[0-5]\d(:00)?$/.test(text(value))) fail(); return value.slice(0, 5) }
function unique(rows) { if (new Set(rows.map(row => row.id)).size !== rows.length) fail(); return rows }
function person(row) {
  return { id: identity(row.id), version: number(row.version) || fail(), name: text(row.name), email: text(row.email), birthday: row.birthday === null ? '' : date(row.birthday), gender: text(row.gender), phone: phone(row),
    emergencyContact: { name: text(row.emergency_name), relationship: text(row.emergency_relationship), countryCode: text(row.emergency_country_code), number: text(row.emergency_number) } }
}
function purchase(row) {
  const total = number(row.total_sessions), used = number(row.used)
  if (!total || used > total || !number(row.validity_days) || !number(row.sessions_per_week)) fail()
  if (row.fully_used_at != null && !Number.isFinite(Date.parse(row.fully_used_at))) fail()
  return { ...base(row), total, used, hasUnfinishedCover: row.has_unfinished_cover === undefined ? false : flag(row.has_unfinished_cover), fullyUsedAt: row.fully_used_at ?? null, validityDays: row.validity_days, sessionsPerWeek: row.sessions_per_week, freeGym: flag(row.free_gym),
    templateId: identity(row.template_id), templateVersion: number(row.template_revision), startDate: date(row.start_date), endDate: date(row.end_date),
    purchasedTrainerId: identity(row.purchased_trainer_id), trainerId: identity(row.trainer_id), trainerName: text(row.trainer_name),
    stage: choice(row.stage, ['queued', 'current', 'archived']), fixedWeeklySchedule: unique(list(row.schedule).map(slot)) }
}
function client(row) {
  const people = unique(list(row.people).map(person)), purchases = unique(list(row.purchases).map(purchase))
  const type = choice(row.kind, ['individual', 'couple']) === 'couple' ? 'Couple' : 'Individual'
  if (people.length !== (type === 'Couple' ? 2 : 1) || purchases.filter(p => p.stage === 'current').length > 1) fail()
  const intakeRemaining = row.intake_remaining == null ? null : list(row.intake_remaining).map(number)
  if (intakeRemaining && (intakeRemaining.length !== people.length || intakeRemaining.some(count => count > 11))) fail()
  const at = row.last_attended_at
  if (at != null && (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00\+08:00$/.test(text(at)) || !date(at.slice(0, 10)) || !clockTime(at.slice(11, 16)))) fail()
  const current = purchases.find(p => p.stage === 'current') ?? null
  return { ...people[0], ...base(row), type, people, lastAttendedAt: at ?? null, intakePending: row.intake_pending === true, intakeRemaining,
    trainerId: row.trainer_id === null && !purchases.length ? null : identity(row.trainer_id), remarks: text(row.remarks),
    genderPreference: ({ any: 'No gender preference', female: 'Female trainer preferred', male: 'Male trainer preferred' })[choice(row.gender_preference, ['any', 'female', 'male'])],
    package: current, additionalPackages: purchases.filter(p => p.stage === 'queued'), packageHistory: purchases.filter(p => p.stage === 'archived'),
    startDate: row.start_date == null ? current?.startDate ?? null : date(row.start_date), fixedWeeklySchedule: current?.fixedWeeklySchedule ?? [] }
}
function trainer(row, user) {
  if (!canViewTrainerRates(user) && ['peak_rate_cents', 'off_peak_rate_cents', 'rates'].some(key => Object.hasOwn(row, key))) fail()
  const availability = Object.fromEntries(days.map(day => [day, []]))
  for (const block of list(row.availability).map(slot)) availability[block.day].push([block.from, block.to])
  return { ...base(row), email: text(row.email), phone: `${text(row.phone_country_code)} ${text(row.phone_number)}`, birthday: row.birthday === null ? '' : date(row.birthday), gender: text(row.gender),
    availabilityPendingApproval: row.availability_pending_approval === true,
    awaitingFirstSignIn: row.awaiting_first_sign_in === true,
    awaitingAvailability: row.awaiting_availability === true, trainerType: text(row.trainer_type), qualifications: text(row.qualifications), availability,
    ...(user.role === 'trainer' ? {} : { publicProfile: flag(row.public_profile) ? 'Visible' : 'Hidden' }),
    ...(!canViewTrainerRates(user) ? {} : { rates: { peak: number(row.peak_rate_cents) / 100, offPeak: number(row.off_peak_rate_cents) / 100 } }),
    approvalNeeded: { availability: flag(row.approve_availability), sessionTime: flag(row.approve_session_time), trainerReassignment: flag(row.approve_session_trainer), fixedWeeklySchedule: flag(row.approve_weekly_schedule), addClient: row.can_add_client === true, managePackages: row.can_manage_packages === true, healthFormExchange: row.can_exchange_health_forms === true } }
}

export function directoryPackage(row) {
  return { ...base(row), revision: number(row.revision) || fail(), total: number(row.total_sessions) || fail(), validityDays: number(row.validity_days) || fail() }
}

export function directorySnapshot(value, user, coverSubject = null) {
  try {
    if (value.schemaVersion !== 1 || value.viewerId !== user.id || value.timeZone !== 'Asia/Singapore' || !Number.isFinite(Date.parse(value.serverAt))) fail()
    const clients = unique(list(value.clients).map(client)), trainers = unique(list(value.trainers).map(row => trainer(row, user)))
    const packages = unique(list(value.packages).map(directoryPackage))
    if (user.role === 'trainer') {
      date(value.businessDate)
      if (trainers.some(row => row.id !== user.trainerId) || (packages.length && !trainers.some(row => row.id === user.trainerId && row.status === 'active' && (row.approvalNeeded.addClient || row.approvalNeeded.managePackages))) || clients.some(row =>
        !(row.id === coverSubject && row.status === 'active' && clientPackages(row).some(p => p.status === 'active')) && !((row.intakePending || row.status === 'inactive') && !clientPackages(row).length && row.trainerId === user.trainerId) && !clientPackages(row).some(purchased => purchased.trainerId === user.trainerId))) fail()
    } else if (clients.some(row => row.trainerId != null && !trainers.some(t => t.id === row.trainerId))) fail()
    if (coverSubject) {
      if (user.role !== 'trainer' || clients.length !== 1 || clients[0].id !== coverSubject || clients[0].status !== 'active') fail()
      clients[0].temporaryCover = true
    }
    const ownTrainer = trainers.find(row => row.id === user.trainerId && row.status === 'active')
    return { ...directoryCapabilities(value, user),
      ...(user.role === 'trainer' && { canManagePackages: ownTrainer?.approvalNeeded.managePackages === true }),
      data: { clients, trainers, packages }, serverAt: value.serverAt, businessDate: date(value.businessDate) }
  } catch (error) { if (error instanceof ApiError) throw error; fail() }
}
