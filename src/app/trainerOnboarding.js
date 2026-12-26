import { validBirthday, validText } from '../utils/validation.js'
import { APPROVAL_FIELDS, isTrainerGrant } from './constants.js'
import { COUNTRY_CODES, GENDERS, phoneDraft, phoneText, validContactEmail, validStaffEmail, validPhoneNumber } from './contact.js'
import { availabilityBlockError, availabilityByDay } from './availability.js'

export const TRAINER_ONBOARDING_STEPS = [
  { key: 'general', title: 'General Information' },
  { key: 'rates', title: 'Training & Rates' },
  { key: 'availability', title: 'Trainer Availability' },
  { key: 'autonomy', title: 'Permissions' },
]

export function createTrainerDraft(policy, { includeRates = true, owner = includeRates } = {}) {
  return {
    name: '', email: '', phone: { countryCode: policy.defaultCountryCode, number: '' },
    birthday: '', gender: '', trainerType: '', qualifications: '', publicProfile: 'Visible',
    ...(includeRates ? { rates: { peak: String(policy.trainerRates.peak), offPeak: String(policy.trainerRates.offPeak) } } : {}),
    availabilityBlocks: [],
    approvalNeeded: Object.fromEntries(APPROVAL_FIELDS.map(([field]) => [field, field === 'healthFormExchange' || (isTrainerGrant(field) ? owner : !owner)])),
  }
}

// Restart a changed review from the contact fields. Already dispatched
// invitations can only be checked by their original key once access changes.
export function trainerCreationForRates(form, includeRates, policy) {
  if (!form || includeRates === Object.hasOwn(form.draft, 'rates') || (includeRates && form.submitted)) return form
  const adjust = draft => {
    const { rates: _previousRates, ...details } = draft
    if (includeRates) details.rates = createTrainerDraft(policy).rates
    return details
  }
  const submitted = form.submitted ? { requestId: form.submitted.requestId, receiptOnly: true } : null
  return { ...form, initialDraft: adjust(form.initialDraft), draft: adjust(form.draft), submitted,
    stepIndex: submitted ? TRAINER_ONBOARDING_STEPS.length - 1 : 0, returningToReview: false,
    errors: { save: submitted ? 'Rate access changed while the original invitation was pending.'
      : 'Please review the Trainer details again because your rate access changed.' } }
}

const text = value => typeof value === 'string' ? value.trim() : ''
export const normalizeTrainerEmail = value => text(value).toLowerCase()

// Parse the decimal parts before converting to cents to avoid float rounding.
export function trainerRateCents(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return null
  const amount = String(value).trim()
  if (!/^\d+(?:\.\d{1,2})?$/.test(amount)) return null
  const [whole, fraction = ''] = amount.split('.')
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
  return Number.isSafeInteger(cents) ? cents : null
}

/** Continue and the service write enforce the same fields, without writing mid-flow. */
export function trainerStepErrors(draft, step, { requireComplete = true, today, existingEmail, self = false } = {}) {
  const errors = {}
  if (step === 'general') {
    if (!self && !text(draft.name)) errors.name = 'Trainer name is required.'
    else if (!self && !validText(draft.name, 200, { required: true })) errors.name = 'Enter a Trainer name of up to 200 characters.'
    const email = normalizeTrainerEmail(draft.email)
    const unchanged = !requireComplete && email === normalizeTrainerEmail(existingEmail)
    if (!self && !email) errors.email = 'Email is required.'
    else if (!self && !(unchanged ? validContactEmail : validStaffEmail)(draft.email)) errors.email = 'Enter a valid email address.'
    if (!GENDERS.includes(draft.gender)) errors.gender = 'Choose a gender.'
    if (!text(draft.trainerType)) errors.trainerType = 'Trainer type is required.'
    else if (!validText(draft.trainerType, 120, { required: true })) errors.trainerType = 'Enter a Trainer type of up to 120 characters.'
    if (!validText(draft.qualifications ?? '', 10000, { multiline: true })) errors.qualifications = 'Enter qualifications of up to 10,000 characters in total.'
    if (!COUNTRY_CODES.includes(draft.phone?.countryCode)) errors.phoneCountryCode = 'Choose a phone country code.'
    const number = text(draft.phone?.number)
    if (requireComplete && !number) errors.phoneNumber = 'Phone number is required.'
    else if (draft.phone?.number !== '' && !validPhoneNumber(draft.phone)) errors.phoneNumber = 'Enter a valid phone number.'
    if (requireComplete && !draft.birthday) errors.birthday = 'Birthday is required.'
    else if (draft.birthday != null && draft.birthday !== '' && !validBirthday(draft.birthday, today)) errors.birthday = 'Choose a valid birthday that is not in the future.'
    if (!self && !['Visible', 'Hidden'].includes(draft.publicProfile)) errors.publicProfile = 'Choose the public profile visibility.'
  }
  if (step === 'rates') {
    if (trainerRateCents(draft.rates?.peak) === null) errors.peak = 'Enter a non-negative peak rate with at most two decimal places.'
    if (trainerRateCents(draft.rates?.offPeak) === null) errors.offPeak = 'Enter a non-negative off-peak rate with at most two decimal places.'
  }
  if (step === 'availability') {
    const blocks = draft.availabilityBlocks
    if (!Array.isArray(blocks)) errors.availability = 'Review the availability slots.'
    else {
      for (let index = 0; index < blocks.length; index += 1) {
        const error = availabilityBlockError(blocks[index], blocks.slice(0, index), true)
        if (error) { errors.availability = error; break }
      }
    }
  }
  if (step === 'autonomy' && (Object.keys(draft.approvalNeeded ?? {}).length !== APPROVAL_FIELDS.length ||
    APPROVAL_FIELDS.some(([field]) => typeof draft.approvalNeeded?.[field] !== 'boolean'))) {
    errors.approvalNeeded = 'Set all Trainer permissions.'
  }
  return errors
}

export function validateTrainerDraft(draft, { includeRates = true } = {}) {
  return TRAINER_ONBOARDING_STEPS.filter(step => includeRates || step.key !== 'rates').flatMap(step => Object.values(trainerStepErrors(draft, step.key)))
}

export function nextTrainerId(trainers, users = []) {
  let next = trainers.reduce((max, trainer) => Math.max(max,
    Number(String(trainer.id).match(/^t(\d+)$/)?.[1] ?? 0)), 0) + 1
  while (users.some(user => user.id === `u-t${next}`)) next += 1
  return `t${next}`
}

export function trainerProfileDraft(trainer, policy) {
  return { ...trainer, phone: phoneDraft(trainer.phone, policy.defaultCountryCode) }
}

export function buildTrainerRecord(draft, id) {
  // Existing trainer profiles use a display phone string. Keep that contract;
  // capture country code and number separately in the form without a second source of truth.
  return {
    id, status: 'active', name: text(draft.name), email: normalizeTrainerEmail(draft.email),
    phone: phoneText(draft.phone),
    birthday: draft.birthday || '', gender: draft.gender, trainerType: text(draft.trainerType),
    qualifications: text(draft.qualifications), publicProfile: draft.publicProfile,
    rates: { peak: Number(draft.rates.peak), offPeak: Number(draft.rates.offPeak) },
    awaitingAvailability: !draft.availabilityBlocks.length, availability: availabilityByDay(draft.availabilityBlocks),
    approvalNeeded: Object.fromEntries(APPROVAL_FIELDS.map(([field]) => [field, draft.approvalNeeded[field]])),
  }
}
