import { endBoundary } from '../utils/scheduleTime.js'
import configuration from '../../backend/app/opening-hours.json' with { type: 'json' }
import { weekday } from '../utils/date.js'

// The selected date already represents a Singapore calendar day, even abroad.
export function openingHoursError(day, from, to) {
  if (configuration.weekly === null) return ''
  const hours = configuration.weekly[day]
  if (!hours) return `OneFitfinity is closed on ${day}.`
  if (from < hours[0] || endBoundary(to) > hours[1]) {
    const closing = hours[1] === '24:00' ? 'midnight' : hours[1]
    return `Choose a time within ${day} opening hours (${hours[0]}–${closing} SGT).`
  }
  return ''
}

export function bookingHoursError({ date, from, to }) {
  return configuration.weekly === null ? '' : openingHoursError(weekday(date), from, to)
}

export function matchingHours(day, start, end) {
  if (configuration.weekly === null) return [start, end]
  const hours = configuration.weekly[day]
  if (!hours) return null
  const from = start > hours[0] ? start : hours[0]
  const to = endBoundary(end) <= hours[1] ? end : hours[1]
  return from < endBoundary(to) ? [from, to] : null
}
