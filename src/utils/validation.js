import { today as businessToday } from '../app/clock.js'

// The API counts Unicode code points. Validate the supplied value without truncating it.
export function validText(value, maxLength, { required = false, multiline = false } = {}) {
  if (typeof value !== 'string' || !Number.isInteger(maxLength) || maxLength < 0) return false
  let length = 0
  for (const char of value) {
    if (++length > maxLength) return false
    if (multiline && (char === '\t' || char === '\r' || char === '\n')) continue
    if (/[\p{Cc}\p{Cs}]/u.test(char)) return false
  }
  return !required || /[^\s\p{Cf}]/u.test(value)
}

export function validBirthday(value, today = businessToday()) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    value.startsWith('0000') || value > today) return false
  const date = new Date(value + 'T00:00:00Z')
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

// Browser paste can include tabs and controls that cannot be used in a text query.
export function searchText(value) {
  return value.replace(/[\p{Cc}\p{Cs}]+/gu, ' ')
}

// Compare only. Keep the original input, labels and stored values intact.
export function searchKey(value) {
  return String(value ?? '').trim().replace(/[ \t]+/g, ' ').toLowerCase()
}
