import { DAYS } from './constants.js'

export { DAYS } from './constants.js'
const TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/

/** Availability windows share one validation boundary in both onboarding flows. */
export function availabilityBlockError(block, existing = [], rejectOverlaps = false) {
  if (!Array.isArray(block?.days) || !block.days.length || block.days.some(day => !DAYS.includes(day))) {
    return 'Select at least one possible day.'
  }
  if (!TIME.test(block.from) || !TIME.test(block.to) || block.from >= block.to) {
    return 'Choose a From time earlier than To.'
  }
  const days = DAYS.filter(day => block.days.includes(day))
  if (existing.some(item => item.from === block.from && item.to === block.to &&
    DAYS.filter(day => item.days.includes(day)).join('|') === days.join('|'))) {
    return 'This availability block is already added.'
  }
  if (rejectOverlaps && existing.some(item => item.days.some(day => days.includes(day)) &&
    item.from < block.to && block.from < item.to)) {
    return 'This time overlaps another block on a selected day.'
  }
  return ''
}

/** Normalize trainer availability to the existing day -> [from, to][] contract. */
export function availabilityByDay(blocks) {
  return Object.fromEntries(DAYS.map(day => [day, blocks
    .filter(block => block.days.includes(day))
    .map(block => [block.from, block.to])
    .sort((a, b) => a[0].localeCompare(b[0]))]))
}

export const DEFAULT_SESSION_MINUTES = 60

export function validSessionMinutes(value) {
  return Number.isInteger(value) && value >= 1 && value < 1440
}

export function preferenceContains(block, slot) {
  return block.days.includes(slot.day) && block.from <= slot.from && slot.to <= block.to
}

const minutes = value => Number(value.slice(0, 2)) * 60 + Number(value.slice(3))
const clockTime = value => [Math.floor(value / 60), value % 60].map(part => String(part).padStart(2, '0')).join(':')

/** Intersect a client's preference with each declared trainer interval on that day. */
export function sharedWindows(trainer, block, day, duration) {
  if (!block.days?.includes(day)) return []
  return (trainer.availability?.[day] ?? []).map(([start, end]) => ({
    day, from: start > block.from ? start : block.from, to: end < block.to ? end : block.to,
  })).filter(window => minutes(window.to) - minutes(window.from) >= duration)
    .sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to))
}

/** Search for one interval that is free on all dates in the weekly cadence. */
export function firstFreeSession(windows, occupied, duration) {
  const busy = occupied.slice().sort((a, b) => a.from.localeCompare(b.from))
  for (const window of windows) {
    let start = minutes(window.from)
    const limit = minutes(window.to)
    for (const booking of busy) {
      if (minutes(booking.from) >= start + duration) break
      start = Math.max(start, minutes(booking.to))
      if (start + duration > limit) break
    }
    if (start + duration <= limit) return { day: window.day, from: clockTime(start), to: clockTime(start + duration) }
  }
  return null
}
