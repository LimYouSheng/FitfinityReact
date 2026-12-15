import { today as currentDate } from '../app/clock.js'
const DATE_FORMAT = new Intl.DateTimeFormat('en-SG', {
  day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC',
})
const WEEKDAY_FORMAT = new Intl.DateTimeFormat('en-SG', {
  weekday: 'long', timeZone: 'UTC',
})

export function parseDateOnly(value) {
  const [year, month, day] = String(value ?? '').split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, day))
}

export function formatDate(value) {
  const date = parseDateOnly(value)
  return Number.isFinite(date.getTime()) ? DATE_FORMAT.formatToParts(date).filter(part => ['day', 'month', 'year'].includes(part.type)).map(part => part.value).join('/') : '—'
}

// Short English month names differ across browser locale data, especially September.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec']

export function formatMonth(value) {
  const date = parseDateOnly(value)
  return Number.isFinite(date.getTime()) ? `${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}` : '—'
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
  return `${valueOf('day')}/${valueOf('month')}/${valueOf('year')}, ${valueOf('hour')}:${valueOf('minute')} ${valueOf('dayPeriod')} ${valueOf('timeZoneName')}`.trim()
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
