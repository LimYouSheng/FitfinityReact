import { endBoundary } from '../utils/scheduleTime.js'
import { parseDateOnly } from '../utils/date.js'
import { validBirthday, validText } from '../utils/validation.js'
import { normaliseAssessments } from './assessmentForms.js'
import { freeGymEligible } from './packages.js'
import { DAYS, DEFAULT_SESSION_MINUTES, availabilityBlockError, firstFreeSession, freeWindows, offsetTime, preferenceContains, sharedWindows, validSessionMinutes } from './availability.js'
import { GENDERS, COUNTRY_CODES, RELATIONSHIPS, phoneDraft, validContactEmail, validPhoneNumber } from './contact.js'
import { sessionBookingConflict, sessionOccupiesTime } from './bookingAvailability.js'
export { DAYS } from './availability.js'
export { COUNTRY_CODES, RELATIONSHIPS } from './contact.js'

const DAY_INDEX = {
  Sunday: 0, Monday: 1, Tuesday: 2, Wednesday: 3,
  Thursday: 4, Friday: 5, Saturday: 6,
}

const clone = value => JSON.parse(JSON.stringify(value))

function parseIsoDate(value) {
  const date = parseDateOnly(value)
  return Number.isFinite(date.getTime()) ? date : null
}

function isoDate(date) {
  const year = date.getUTCFullYear()
  return year >= 1 && year <= 9999 ? date.toISOString().slice(0, 10) : ''
}

export function addDays(dateString, days) {
  const date = parseIsoDate(dateString)
  if (!date) return ''
  date.setUTCDate(date.getUTCDate() + days)
  return isoDate(date)
}

export function trainerCoversBlock(trainer, day, from, to) {
  return (trainer?.availability?.[day] ?? []).some(([availableFrom, availableTo]) =>
    availableFrom <= from && endBoundary(availableTo) >= endBoundary(to)
  )
}

/** Recheck the reviewed cadence and both parties' current windows at purchase. */
export function scheduleFitsWindows(trainer, preferences, schedule, frequency) {
  return schedule.length === Number(frequency) && new Set(schedule.map(slot => slot.day)).size === schedule.length &&
    schedule.every(slot => !availabilityBlockError({ days: [slot.day], from: slot.from, to: slot.to }) &&
      trainerCoversBlock(trainer, slot.day, slot.from, slot.to) &&
      preferences.some(block => preferenceContains(block, slot)))
}

export function matchTrainers(trainers, blocks, calendar) {
  const preferences = blocks ?? []
  const duration = calendar?.sessionMinutes ?? DEFAULT_SESSION_MINUTES
  if (!validSessionMinutes(duration)) return []

  return (trainers ?? [])
    .filter(trainer => (trainer.status ?? 'active') === 'active')
    .map(trainer => {
      const matches = preferences.reduce((count, block) => {
        const covered = (block.days ?? []).some(day => sharedWindows(trainer, block, day, duration).length > 0) ||
          (trainer.id === calendar?.trainerId && calendar?.fixedWeeklySchedule?.some(slot =>
            preferenceContains(block, slot) && trainerCoversBlock(trainer, slot.day, slot.from, slot.to)))
        return count + (covered ? 1 : 0)
      }, 0)

      return { trainer, matches, total: preferences.length }
    })
    .filter(result => result.matches > 0)
    .map(result => calendar ? { ...result, ...bookableWeeklySchedule(result.trainer, preferences, calendar) } : result)
    .filter(result => !calendar || result.schedule.length === Number(calendar.sessionsPerWeek))
    .sort((a, b) => b.matches - a.matches || a.trainer.name.localeCompare(b.trainer.name))
}

function matchingWindows(trainer, blocks, duration) {
  return DAYS.map(day => (blocks ?? []).flatMap(block => sharedWindows(trainer, block, day, duration)))
    .filter(windows => windows.length)
}

export function buildFixedWeeklySchedule(trainer, blocks, sessionsPerWeek) {
  const needed = Number.isInteger(Number(sessionsPerWeek)) && Number(sessionsPerWeek) >= 1 && Number(sessionsPerWeek) <= DAYS.length ? Number(sessionsPerWeek) : 1
  return matchingWindows(trainer, blocks, DEFAULT_SESSION_MINUTES).slice(0, needed)
    .map((windows, index) => ({ id: `new-slot-${index + 1}`, ...firstFreeSession(windows, [], DEFAULT_SESSION_MINUTES) }))
}

// A new purchase starts on its first booked weekday. Historical purchases keep
// their original dates regardless of later calendar changes.
export function firstSessionDate(availableFrom, schedule) {
  const date = parseIsoDate(availableFrom)
  if (!date || !schedule?.length) return ''
  const offsets = schedule.map(slot => (DAY_INDEX[slot.day] - date.getUTCDay() + 7) % 7)
  return offsets.every(Number.isInteger) ? addDays(availableFrom, Math.min(...offsets)) : ''
}

/** Select an exact package cadence; declared hours remain unchanged by bookings. */
function bookableWeeklySchedule(trainer, blocks, calendar) {
  const { startDate, definition, sessionsPerWeek, clientId, fixedWeeklySchedule, trainerId } = calendar
  const needed = Number(sessionsPerWeek)
  if (!definition || !startDate || !Number.isInteger(needed) || needed < 1 || needed > DAYS.length) return { schedule: [] }
  const build = schedule => buildClientSessions({ id: clientId, trainerId: trainer.id, fixedWeeklySchedule: schedule,
    package: { id: 'matching-preview', startDate: firstSessionDate(startDate, schedule), total: definition.total, validityDays: definition.validityDays } })
  const fits = schedule => {
    const bookings = build(schedule)
    return bookings.length === definition.total && !bookings.some(booking => sessionBookingConflict(calendar, booking))
  }
  // A saved package schedule must never be silently replaced by another cadence.
  if (fixedWeeklySchedule && trainerId === trainer.id) {
    return { schedule: scheduleFitsWindows(trainer, blocks, fixedWeeklySchedule, needed) && fits(fixedWeeklySchedule)
      ? fixedWeeklySchedule : [] }
  }
  const duration = calendar.sessionMinutes ?? DEFAULT_SESSION_MINUTES
  const days = matchingWindows(trainer, blocks, duration)
  const occupied = (calendar.sessions ?? []).filter(booking =>
    (booking.trainerId === trainer.id || (clientId && booking.clientId === clientId)) &&
    sessionOccupiesTime(booking, calendar.clients ?? []))
  const windows = []
  const select = (chosen, offset) => {
    if (chosen.length === needed) {
      const schedule = chosen.map((slots, index) => ({ id: `new-slot-${index + 1}`, ...slots[0] }))
      const bookings = build(schedule)
      if (bookings.length !== definition.total) return null
      // Dates depend on the selected days, not their times. Avoid a Cartesian search
      // through time ranges: at most seven day groups need to be combined.
      const group = chosen.map((slots, index) => {
        const dates = new Set(bookings.filter(booking => booking.weeklySlotId === schedule[index].id).map(booking => booking.date))
        return freeWindows(slots, occupied.filter(booking => dates.has(booking.date)), duration)
      })
      if (group.every(day => day.length)) windows.push(group.flat())
      return
    }
    for (let index = offset; days.length - index >= needed - chosen.length; index++) {
      select([...chosen, days[index]], index + 1)
    }
  }
  select([], 0)
  const first = new Map()
  for (const window of windows[0] ?? []) if (!first.has(window.day)) first.set(window.day, window)
  const schedule = [...first.values()].map((window, i) => ({
    ...window, id: `new-slot-${i + 1}`, to: offsetTime(window.from, duration),
  }))
  return { schedule, windows }
}

/** Keep a valid choice; otherwise prefer a trainer covering the complete cadence. */
export function defaultMatchingTrainer(matches, blocks, sessionsPerWeek, previousId = '') {
  if (matches.some(result => result.trainer.id === previousId)) return previousId
  const eligible = matches.find(result =>
    (result.schedule ?? buildFixedWeeklySchedule(result.trainer, blocks, sessionsPerWeek)).length === Number(sessionsPerWeek))
  return eligible?.trainer.id ?? matches[0]?.trainer.id ?? ''
}

export function packageForDraft(draft, definition, minimumFrequency) {
  const start = firstSessionDate(draft.startDate, draft.fixedWeeklySchedule)
  return packageFor(start, draft.sessionsPerWeek, definition, minimumFrequency)
}

export function packageFor(startDate, sessionsPerWeek, definition, minimumFrequency) {
  const frequency = Number(sessionsPerWeek)
  return {
    durationWeeks: Math.ceil(definition.total / frequency),
    sessionsPerWeek: frequency,
    total: definition.total,
    freeGym: freeGymEligible(frequency, minimumFrequency),
    used: 0,
    startDate,
    validityDays: definition.validityDays,
    endDate: addDays(startDate, definition.validityDays - 1),
  }
}

export function nextClientId(clients) {
  const highest = (clients ?? []).reduce((max, client) => {
    const numeric = Number(String(client.id ?? '').match(/^c(\d+)$/)?.[1] ?? 0)
    return Math.max(max, numeric)
  }, 0)
  return `c${highest + 1}`
}

export const CLIENT_ONBOARDING_STEPS = [
  { key: 'general', title: 'General Information' },
  { key: 'package', title: 'Package Details' },
  { key: 'availability', title: 'Client Availability' },
  { key: 'matching', title: 'Trainer Matching' },
]

export const MAX_CLIENT_PREFERENCES = 100
export const validClientNote = value => validText(value, 10000, { multiline: true })
const blank = value => value === undefined || typeof value === 'string' && !value.trim()

/** Step and final validation share the same rules; Continue never writes records. */
export function clientStepErrors(draft, step, { requireComplete = true, today } = {}) {
  const errors = {}
  const people = draft.people ?? []
  const requiredSlots = typeof draft.sessionsPerWeek === 'string' && /^[1-7]$/.test(draft.sessionsPerWeek)
    ? Number(draft.sessionsPerWeek) : draft.sessionsPerWeek

  if (step === 'general') {
    if (!['Individual', 'Couple'].includes(draft.type)) errors.type = 'Choose a client type.'
    const count = draft.type === 'Couple' ? 2 : 1
    for (let index = 0; index < count; index += 1) {
      if (blank(people[index]?.name)) {
        errors[`people.${index}.name`] = `${count === 2 ? `Client ${index + 1}` : 'Client'} name is required.`
      } else if (!validText(people[index].name, 200, { required: true })) {
        errors[`people.${index}.name`] = 'Enter a name of 200 characters or fewer.'
      }
      if ((requireComplete || people[index]?.gender) && !GENDERS.includes(people[index]?.gender)) errors[`people.${index}.gender`] = 'Choose a gender.'
      const person = people[index] ?? {}
      const key = field => `people.${index}.${field}`
      if ((requireComplete || person.phone?.countryCode || person.phone?.number) && !COUNTRY_CODES.includes(person.phone?.countryCode)) errors[key('phoneCountryCode')] = 'Choose a phone country code.'
      if (requireComplete && blank(person.phone?.number)) errors[key('phoneNumber')] = 'Phone number is required.'
      else if (person.phone?.number !== undefined && !validPhoneNumber(person.phone, { optional: !requireComplete })) errors[key('phoneNumber')] = 'Enter a valid phone number.'
      if (person.email !== undefined && (!validText(person.email, 320) || !blank(person.email) && !validContactEmail(person.email))) errors[key('email')] = 'Enter a valid email address.'
      if (person.birthday == null || person.birthday === '') { if (requireComplete) errors[key('birthday')] = 'Birthday is required.' }
      else if (!validBirthday(person.birthday, today)) errors[key('birthday')] = 'Choose a valid birthday on or before today.'
      const emergency = person.emergencyContact ?? {}
      if (requireComplete && blank(emergency.name)) errors[key('emergencyName')] = 'Emergency contact name is required.'
      else if (emergency.name !== undefined && !validText(emergency.name, 200, { required: requireComplete })) errors[key('emergencyName')] = 'Enter an emergency contact name of 200 characters or fewer.'
      if ((requireComplete || emergency.relationship) && !RELATIONSHIPS.includes(emergency.relationship)) errors[key('emergencyRelationship')] = 'Choose an emergency contact relationship.'
      if ((requireComplete || emergency.countryCode || emergency.number) && !COUNTRY_CODES.includes(emergency.countryCode)) errors[key('emergencyCountryCode')] = 'Choose an emergency contact country code.'
      if (requireComplete && blank(emergency.number)) errors[key('emergencyNumber')] = 'Emergency contact phone number is required.'
      else if (emergency.number !== undefined && !validPhoneNumber(emergency, { optional: !requireComplete })) errors[key('emergencyNumber')] = 'Enter a valid emergency contact phone number.'
      if (person.healthNotes !== undefined && !validClientNote(person.healthNotes)) errors[key('healthNotes')] = 'Enter health notes of 10,000 characters or fewer.'
    }
    if (draft.remarks !== undefined && !validClientNote(draft.remarks)) errors.remarks = 'Enter remarks of 10,000 characters or fewer.'
    if (count === 2 && !errors['people.0.name'] && !errors['people.1.name'] &&
        Array.from(people.slice(0, count).map(person => person.name.trim()).join(' & ')).length > 400) {
      errors['people.1.name'] = 'Shorten the combined client name to 400 characters or fewer.'
    }
  }

  if (step === 'assessments') {
    people.slice(0, draft.type === 'Couple' ? 2 : 1).forEach((person, index) => {
      try { normaliseAssessments(person.assessments) }
      catch (error) { errors[`people.${index}.assessments`] = error.message }
    })
  }

  if (step === 'package') {
    const date = parseIsoDate(draft.startDate)
    if (!draft.startDate) errors.startDate = 'Choose an availability date.'
    else if (!date) {
      errors.startDate = 'Choose a valid availability date.'
    } else if (draft.packageDefinition && !addDays(draft.startDate, draft.packageDefinition.validityDays - 1)) {
      errors.startDate = 'Choose an earlier date so the package ends by 31/12/9999.'
    } else if (draft.minimumStartDate && draft.startDate < draft.minimumStartDate) {
      errors.startDate = `Choose ${draft.minimumStartDate} or later.`
    }
    if (!Number.isInteger(requiredSlots) || requiredSlots < 1 || requiredSlots > DAYS.length) errors.sessionsPerWeek = 'Choose between one and seven sessions per week.'
  }

  if (step === 'availability') {
    const duration = draft.sessionMinutes ?? DEFAULT_SESSION_MINUTES
    if (!validSessionMinutes(duration)) {
      errors.sessionMinutes = 'Enter a session length between 1 and 1439 whole minutes.'
    }
    const blocks = draft.clientPreferences ?? []
    if (!Array.isArray(blocks) || !blocks.length) errors.availability = 'Add at least one availability block.'
    else if (blocks.length > MAX_CLIENT_PREFERENCES) errors.availability = 'Add up to 100 availability blocks.'
    else if (blocks.some(block => availabilityBlockError(block))) {
      errors.availability = 'Each block needs distinct weekdays and a From time earlier than To.'
    } else if (new Set(blocks.flatMap(block => block.days)).size < requiredSlots) {
      errors.availability = requiredSlots === 2 ? 'Twice-weekly training needs at least two possible days.' : `Add at least ${requiredSlots} possible training days.`
    }
  }

  if (step === 'matching') {
    if (!draft.trainerId) errors.trainerId = 'Choose a matched trainer.'
    const schedule = draft.fixedWeeklySchedule
    if (!Array.isArray(schedule) || schedule.length !== requiredSlots || new Set(schedule.map(slot => slot?.day)).size !== schedule.length ||
        schedule.some(slot => !slot || availabilityBlockError({ days: [slot.day], from: slot.from, to: slot.to }))) {
      errors.fixedWeeklySchedule = `The selected trainer needs ${requiredSlots} matching fixed weekly ${requiredSlots === 1 ? 'day' : 'days'}.`
    } else if (!Array.isArray(draft.clientPreferences) || schedule.some(slot =>
      !draft.clientPreferences.some(block => !availabilityBlockError(block) && preferenceContains(block, slot)))) {
      errors.fixedWeeklySchedule = 'Choose a time within the client’s availability.'
    }
  }
  return errors
}

export function validateClientDraft(draft) {
  if (draft.pendingOnly) return Object.values(clientStepErrors(draft, 'general'))
  // Imported client data can contain historical assessments outside the wizard.
  return [...CLIENT_ONBOARDING_STEPS.flatMap(step => Object.values(clientStepErrors(draft, step.key))),
    ...Object.values(clientStepErrors(draft, 'assessments'))]
}

function normalisePerson(person, policy, persisted = false) {
  return {
    name: person?.name?.trim() ?? '',
    phone: {
      countryCode: person?.phone?.countryCode ?? policy.defaultCountryCode,
      number: person?.phone?.number?.trim() ?? '',
    },
    email: person?.email?.trim() ?? '',
    birthday: person?.birthday ?? '',
    gender: person?.gender ?? '',
    emergencyContact: {
      name: person?.emergencyContact?.name?.trim() ?? '',
      relationship: person?.emergencyContact?.relationship ?? (persisted ? '' : policy.defaultRelationship),
      countryCode: person?.emergencyContact?.countryCode ?? policy.defaultCountryCode,
      number: person?.emergencyContact?.number?.trim() ?? '',
    },
    healthNotes: person?.healthNotes?.trim() ?? '',
    assessments: normaliseAssessments(person?.assessments, { persisted }),
  }
}

export function clientPersonalDetails(draft, policy, { persisted = false } = {}) {
  const isCouple = draft.type === 'Couple'
  const people = (isCouple ? draft.people.slice(0, 2) : draft.people.slice(0, 1)).map(person => normalisePerson(person, policy, persisted))
  const primary = people[0]
  const displayName = isCouple
    ? people.map(person => person.name).filter(Boolean).join(' & ')
    : primary.name
  const healthNotes = isCouple
    ? people.filter(person => person.healthNotes).map(person => `${person.name}: ${person.healthNotes}`).join('\n')
    : primary.healthNotes
  return { name: displayName, phone: clone(primary.phone), email: primary.email, birthday: primary.birthday,
    gender: isCouple ? 'Couple' : primary.gender, emergencyContact: clone(primary.emergencyContact), people, healthNotes }
}

export function clientProfileDraft(client, policy) {
  const primary = normalisePerson({ ...client, assessments: client.people?.[0]?.assessments, phone: phoneDraft(client.phone, policy.defaultCountryCode),
    gender: client.type === 'Couple' ? '' : client.gender }, policy, true)
  const people = client.type === 'Couple'
    ? (client.people?.length === 2 ? client.people.map(person => normalisePerson(person, policy, true)) : [primary, normalisePerson({}, policy)])
    : [primary]
  return { ...client, people }
}

export function buildClientRecord(draft, id, definition, policy) {
  const isCouple = draft.type === 'Couple'
  const packageRecord = packageForDraft(draft, definition, policy.freeGymMinimumFrequency)

  return {
    id,
    status: 'active',
    requiresIntake: true,
    type: isCouple ? 'Couple' : 'Individual',
    ...clientPersonalDetails(draft, policy),
    startDate: packageRecord.startDate,
    trainerId: draft.trainerId,
    remarks: draft.remarks?.trim() ?? '',
    clientPreferences: clone(draft.clientPreferences ?? []),
    fixedWeeklySchedule: (draft.fixedWeeklySchedule ?? []).map((slot, index) => ({
      id: `${id}-slot-${index + 1}`,
      day: slot.day,
      from: slot.from,
      to: slot.to,
    })),
    package: { id: `client-package-${id}`, ...packageRecord, ...(definition ? { templateId: definition.id, name: definition.name, templateVersion: definition.version } : {}) },
    packageHistory: [],
    strengthProgress: [],
    lastTrained: null,
  }
}

export function buildClientSessions(client) {
  const schedule = client.fixedWeeklySchedule ?? []
  const target = client.package?.total ?? 0
  const start = parseIsoDate(client.package?.startDate)
  const validityDays = client.package?.validityDays ?? 0
  if (!start || !schedule.length || !target || !addDays(client.package.startDate, validityDays - 1)) return []

  const candidates = []
  for (let offset = 0; offset < validityDays; offset += 1) {
    const date = new Date(start)
    date.setUTCDate(start.getUTCDate() + offset)
    schedule.forEach(slot => {
      if (date.getUTCDay() === DAY_INDEX[slot.day]) {
        candidates.push({ date: isoDate(date), from: slot.from, to: slot.to, weeklySlotId: slot.id })
      }
    })
  }

  return candidates
    .sort((a, b) => `${a.date}T${a.from}`.localeCompare(`${b.date}T${b.from}`))
    .slice(0, target)
    .map((slot, index) => ({
      id: `${client.package.id}-session-${index + 1}`,
      packageId: client.package.id,
      weeklySlotId: slot.weeklySlotId,
      clientId: client.id,
      trainerId: client.trainerId,
      date: slot.date,
      from: slot.from,
      to: slot.to,
      sessionNumber: index + 1,
      packageTotal: target,
      status: 'not_planned',
      exercisePlan: [],
    }))
}
