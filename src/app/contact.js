import { validText } from '../utils/validation.js'

export const COUNTRY_CODES = ['+65', '+60', '+62', '+63', '+66', '+84', '+86', '+91', '+44', '+61']
export const RELATIONSHIPS = ['Spouse', 'Parent', 'Sibling', 'Child', 'Partner', 'Friend', 'Guardian', 'Other']
export const GENDERS = ['Female', 'Male', 'Other', 'Prefer not to say']

export function phoneDraft(value, defaultCountryCode) {
  if (value && typeof value === 'object') return { countryCode: value.countryCode ?? defaultCountryCode, number: value.number ?? '' }
  const phone = typeof value === 'string' ? value.trim() : ''
  const code = [...COUNTRY_CODES].sort((a, b) => b.length - a.length).find(item => phone.startsWith(item))
  return { countryCode: code ?? defaultCountryCode, number: code ? phone.slice(code.length).trim() : phone }
}

export function validContactEmail(value) {
  if (!validText(value, 320, { required: true })) return false
  const email = value.trim().toLowerCase()
  return validText(email, 320) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
}

// Keep historical contacts readable when introducing a new staff login.
export function validStaffEmail(value) {
  return validContactEmail(value) && value.trim().split('@')[1].split('.').every(Boolean)
}

export function validPhoneNumber(phone, { optional = false } = {}) {
  if (!COUNTRY_CODES.includes(phone?.countryCode) || !validText(phone.number, 32)) return false
  if (optional && !phone.number.trim()) return true
  const digits = phone.number.replace(/\D/g, '').length
  return /^[\d ()-]+$/.test(phone.number) && digits >= 6 && digits + phone.countryCode.length - 1 <= 15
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
