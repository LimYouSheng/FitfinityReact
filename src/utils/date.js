import { today as currentDate } from '../app/clock.js'
const WEEKDAY_FORMAT = new Intl.DateTimeFormat('en-SG', {
  weekday: 'long', timeZone: 'UTC',
})

/** Date.UTC maps years 0–99 into the 1900s. ISO parsing keeps the reviewed year. */
export function parseDateOnly(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return new Date(NaN)
  const date = new Date(value + 'T00:00:00Z')
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(value) ? date : new Date(NaN)
}

export function formatDate(value) {
  return Number.isFinite(parseDateOnly(value).getTime()) ? value.split('-').reverse().join('/') : '—'
}

// Short English month names differ across browser locale data, especially September.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec']

export function formatMonth(value) {
  const date = parseDateOnly(value)
  return Number.isFinite(date.getTime()) ? `${MONTHS[date.getUTCMonth()]} ${value.slice(0, 4)}` : '—'
}

export function formatDayMonth(value) {
  const date = parseDateOnly(value)
  return Number.isFinite(date.getTime()) ? `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}` : '—'
}

export function formatTimestamp(value, timeZone) {
  const date = new Date(value)
  if (!value || !Number.isFinite(date.getTime())) return '—'
  const parts = new Intl.DateTimeFormat('en-SG', {
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
    timeZone, timeZoneName: 'short',
  }).formatToParts(date)
  const valueOf = type => parts.find(part => part.type === type)?.value ?? ''
  return `${valueOf('day')}/${valueOf('month')}/${valueOf('year').padStart(4, '0')}, ${valueOf('hour')}:${valueOf('minute')} ${valueOf('dayPeriod')} ${valueOf('timeZoneName')}`.trim()
}

export function weekday(value) {
  const date = parseDateOnly(value)
  return Number.isFinite(date.getTime()) ? WEEKDAY_FORMAT.format(date) : '—'
}

export function packageDayProgress(startDate, validityDays, today = currentDate()) {
  const start = parseDateOnly(startDate)
  const now = parseDateOnly(today)
  const elapsed = Math.floor((now - start) / 86400000) + 1
  return Math.min(validityDays, Math.max(0, elapsed))
}
