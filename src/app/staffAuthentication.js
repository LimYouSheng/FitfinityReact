import { validText } from '../utils/validation.js'

// Existing accounts may use single-label domains and older passwords. Only
// newly chosen passwords must meet the current policy.
export function validLoginEmail(value) {
  return validText(value, 320, { required: true }) && /^[^\s@]+@[^\s@]+$/.test(value.trim())
}

export function validCurrentPassword(value) {
  return typeof value === 'string' && value.length > 0 && Array.from(value).length <= 256
}

export function validNewPassword(value, { minimumLength = 15, maximumLength = 128, spacesAllowed = false } = {}) {
  if (typeof value !== 'string') return false
  const length = Array.from(value).length
  return length >= minimumLength && length <= maximumLength && (spacesAllowed || !/\s/u.test(value))
}

export const validVerificationCode = value => typeof value === 'string' && /^[0-9]{6}$/.test(value)
export const validRecoveryCode = value => validText(value, 64, { required: true }) && !/\s/u.test(value)
