export const COUNTRY_CODES = ['+65', '+60', '+62', '+63', '+66', '+84', '+86', '+91', '+44', '+61']
export const RELATIONSHIPS = ['Spouse', 'Parent', 'Sibling', 'Child', 'Partner', 'Friend', 'Guardian', 'Other']
export const GENDERS = ['Female', 'Male', 'Other', 'Prefer not to say']

export function phoneDraft(value, defaultCountryCode) {
  if (value && typeof value === 'object') return { countryCode: value.countryCode ?? defaultCountryCode, number: value.number ?? '' }
  const phone = typeof value === 'string' ? value.trim() : ''
  const code = [...COUNTRY_CODES].sort((a, b) => b.length - a.length).find(item => phone.startsWith(item))
  return { countryCode: code ?? defaultCountryCode, number: code ? phone.slice(code.length).trim() : phone }
}

export function validPhoneNumber(phone) {
  const number = typeof phone?.number === 'string' ? phone.number.trim() : ''
  return /^[\d\s()-]+$/.test(number) && number.replace(/\D/g, '').length >= 6 &&
    (String(phone?.countryCode ?? '').replace(/\D/g, '') + number.replace(/\D/g, '')).length <= 15
}

export function phoneText(phone) {
  const number = typeof phone?.number === 'string' ? phone.number.trim() : ''
  return number ? `${phone.countryCode} ${number}` : ''
}

export function staffProfilePhone(record) {
  return record?.phone ?? { countryCode: record?.phone_country_code, number: record?.phone_number }
}

// Keep display spacing separate from form drafts and persisted phone numbers.
export function profilePhone(phone) {
  const text = typeof phone === 'string' ? phone.trim() : phoneText({ ...phone, countryCode: phone?.countryCode ?? '' }).trim()
  return text.replace(/^\+65\s*(\d{4})\s*(\d{4})$/, '+65 $1 $2') || '—'
}
