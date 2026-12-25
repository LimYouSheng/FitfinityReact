import { ADMIN_APPROVAL_FIELDS, validDangerZone } from './adminApprovals.js'
import { validBirthday, validText } from '../utils/validation.js'
import { COUNTRY_CODES, GENDERS, validContactEmail, validStaffEmail, validPhoneNumber } from './contact.js'
import { createCreationState } from './creationState.js'

export const createAdminDraft = () => ({ name: '', email: '', phone: { countryCode: '+65', number: '' }, birthday: '', gender: '' })

// One in-memory workflow per verified Owner session. Directory views may unmount;
// retiring the session or deliberately leaving the workflow invalidates late writes.
export function createAdminCreationState(ownerId) {
  const empty = () => ({ draft: createAdminDraft(), errors: {}, saving: false, submitted: false, created: null, requestKey: null })
  return createCreationState(ownerId, empty)
}

export function adminErrors(draft, today, { existing = false } = {}) {
  const errors = {}
  if (!validText(draft.name, 200, { required: true })) errors.name = typeof draft.name === 'string' && draft.name.trim()
    ? 'Enter a staff name of up to 200 characters.' : 'Enter the staff name.'
  if (!(existing ? validContactEmail : validStaffEmail)(draft.email)) errors.email = 'Enter a valid email address.'
  if (!COUNTRY_CODES.includes(draft.phone?.countryCode)) errors.phoneCountryCode = 'Choose a phone country code.'
  if (!validPhoneNumber(draft.phone)) errors.phoneNumber = 'Enter a valid phone number.'
  if (!validBirthday(draft.birthday, today)) errors.birthday = 'Choose a valid birthday that is not in the future.'
  if (!GENDERS.includes(draft.gender)) errors.gender = 'Choose a gender.'
  return errors
}

export function adminPayload(draft) {
  return { name: draft.name.trim(), email: draft.email.trim().toLowerCase(), phone_country_code: draft.phone.countryCode,
    phone_number: draft.phone.number.trim(), birthday: draft.birthday, gender: draft.gender }
}

export function validStaffDetails(details, today, options) {
  if (!details || Object.keys(details).length !== 6) return false
  const phone = { countryCode: details.phone_country_code, number: details.phone_number }
  return !Object.keys(adminErrors({ ...details, phone }, today, options)).length
}

export function validAdminUpdate(body, today) {
  if (!Number.isSafeInteger(body?.expectedVersion) || body.expectedVersion < 1) return false
  const fields = Object.keys(body).filter(key => !['operation', 'expectedVersion'].includes(key))
  if (body.operation === 'details') return fields.length === 1 && validStaffDetails(body.details, today, { existing: true })
  if (body.operation === 'approvals') {
    return fields.every(key => ['approvalNeeded', 'dangerZone'].includes(key)) &&
      Object.keys(body.approvalNeeded ?? {}).length === ADMIN_APPROVAL_FIELDS.length &&
      ADMIN_APPROVAL_FIELDS.every(([key]) => typeof body.approvalNeeded[key] === 'boolean') &&
      (!Object.hasOwn(body, 'dangerZone') || validDangerZone(body.dangerZone))
  }
  return ['deactivate', 'reactivate'].includes(body.operation) && !fields.length
}
