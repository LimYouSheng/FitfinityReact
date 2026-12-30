import { clockMinutes, endBoundary, intervalsOverlap, isClockTime, validInterval } from '../utils/scheduleTime.js'
import { matchingHours, openingHoursError } from './openingHours.js'
import { DAYS } from './constants.js'

export { DAYS } from './constants.js'

/** Availability windows share one validation boundary in both onboarding flows. */
export function availabilityBlockError(block, existing = [], rejectOverlaps = false) {
  if (!Array.isArray(block?.days) || !block.days.length || block.days.some(day => !DAYS.includes(day))) {
    return 'Select at least one possible day.'
  }
  if (new Set(block.days).size !== block.days.length) return 'Choose each day only once.'
  if (!validInterval(block.from, block.to)) {
    return 'Choose a From time earlier than To.'
  }
  const days = DAYS.filter(day => block.days.includes(day))
  if (existing.some(item => item.from === block.from && item.to === block.to &&
    DAYS.filter(day => item.days.includes(day)).join('|') === days.join('|'))) {
    return 'This availability block is already added.'
  }
  if (rejectOverlaps && existing.some(item => item.days.some(day => days.includes(day)) &&
    intervalsOverlap(item.from, item.to, block.from, block.to))) {
    return 'This time overlaps another block on a selected day.'
  }
  return ''
}

/** Client preferences may be wider. Only Trainer shifts must fit in full. */
export function trainerBlockError(block, existing) {
  const error = availabilityBlockError(block, existing, true)
  if (error) return error
  for (const day of block.days) {
    const problem = openingHoursError(day, block.from, block.to)
    if (problem) return problem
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
  return block.days.includes(slot.day) && block.from <= slot.from && endBoundary(slot.to) <= endBoundary(block.to)
}

const clockTime = value => [Math.floor(value / 60), value % 60].map(part => String(part).padStart(2, '0')).join(':')

/** Intersect a client's preference with each declared trainer interval on that day. */
export function sharedWindows(trainer, block, day, duration) {
  if (!block.days?.includes(day)) return []
  const window = matchingHours(day, block.from, block.to)
  if (!window) return []
  return (trainer.availability?.[day] ?? []).map(([start, end]) => ({
    day, from: start > window[0] ? start : window[0], to: endBoundary(end) < endBoundary(window[1]) ? end : window[1],
  })).filter(window => clockMinutes(endBoundary(window.to)) - clockMinutes(window.from) >= duration)
    .sort((a, b) => a.from.localeCompare(b.from) || endBoundary(a.to).localeCompare(endBoundary(b.to)))
}

export function offsetTime(value, delta) {
  const result = clockMinutes(delta < 0 ? endBoundary(value) : value) + delta
  if (result === 1440) return '00:00'
  return result >= 0 && result < 1440 ? clockTime(result) : ''
}

/** Keep every common free interval without bridging separate shifts or preferences. */
export function freeWindows(windows, occupied, duration) {
  const busy = occupied.slice().sort((a, b) => a.from.localeCompare(b.from))
  const gaps = []
  for (const window of windows) {
    let start = clockMinutes(window.from)
    const limit = clockMinutes(endBoundary(window.to))
    for (const booking of busy) {
      const stop = clockMinutes(booking.from)
      if (stop >= limit) break
      if (stop - start >= duration) gaps.push({ ...window, from: clockTime(start), to: booking.from })
      start = Math.max(start, clockMinutes(endBoundary(booking.to)))
      if (start + duration > limit) break
    }
    if (start + duration <= limit) gaps.push({ ...window, from: clockTime(start) })
  }
  let latest = ''
  return gaps.sort((a, b) => a.from.localeCompare(b.from) || endBoundary(b.to).localeCompare(endBoundary(a.to))).filter(gap => {
    if (endBoundary(gap.to) <= latest) return false
    latest = endBoundary(gap.to)
    return true
  })
}

export function firstFreeSession(windows, occupied, duration) {
  const first = freeWindows(windows, occupied, duration)[0]
  return first ? { ...first, to: offsetTime(first.from, duration) } : null
}

/** A weekday combination determines the purchased dates. Never mix windows from different combinations. */
export function matchingChoice(match, choice, duration) {
  if (!match?.windows) return { schedule: match?.schedule ?? [] }
  const groups = match.windows
  const days = group => [...new Set(group.map(slot => slot.day))]
  const current = groups.find(group => days(group).join() === choice?.days) ?? groups[0]
  const weekdays = days(current)
  const options = weekdays.map(day => {
    const windows = weekdays.length === 1 ? groups.flat() : current.filter(w => w.day === day)
    const selected = choice?.slots.find(s => weekdays.length === 1 || s.day === day)
    const index = selected ? windows.findIndex(w => w.day === selected.day && w.from === selected.from && w.to === selected.to) : 0
    const window = windows[Math.max(index, 0)]
    const from = selected?.start ?? window.from
    const to = offsetTime(from, duration)
    const valid = index >= 0 && isClockTime(from) && from >= window.from && to && endBoundary(to) <= endBoundary(window.to)
    return { windows, index, window, from, to, valid }
  })
  const valid = options.every(option => option.valid) && (!choice || choice.days === weekdays.join())
  return {
    groups, weekdays, options,
    schedule: valid ? options.map(({ window, from, to }, i) => ({ id: `new-slot-${i + 1}`, day: window.day, from, to })) : [],
  }
}
