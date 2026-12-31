import { describe, expect, it, vi } from 'vitest'
import { sessionDurationMinutes, sessionScheduleError } from './sessionRules.js'
import { sessionBookingConflict } from './bookingAvailability.js'
import { availabilityBlockError, freeWindows, matchingChoice, offsetTime, sharedWindows, trainerBlockError } from './availability.js'
import { bookingHoursError, openingHoursError } from './openingHours.js'

vi.mock('../../backend/app/opening-hours.json', () => ({
  default: { weekly: {
    Monday: ['07:30', '21:30'], Tuesday: ['08:00', '20:00'], Wednesday: ['08:00', '20:00'],
    Thursday: ['08:00', '20:00'], Friday: ['08:00', '20:00'], Saturday: ['05:00', '24:00'], Sunday: null,
  } },
}))

describe('Singapore gym hours', () => {
  it('checks the full booking on its selected date and allows both boundaries', () => {
    expect(bookingHoursError({ date: '2026-12-28', from: '07:30', to: '21:30' })).toBe('')
    expect(bookingHoursError({ date: '2026-12-27', from: '10:00', to: '11:00' })).toContain('closed on Sunday')
    expect(openingHoursError('Monday', '07:29', '08:00')).toContain('07:30–21:30 SGT')
    expect(openingHoursError('Monday', '21:00', '21:31')).toContain('07:30–21:30 SGT')
    expect(openingHoursError('Saturday', '04:59', '06:00')).toContain('05:00–midnight SGT')
    expect(openingHoursError('Saturday', '05:00', '23:59')).toBe('')
  })
  it('requires every selected Trainer day to fit and keeps client preferences flexible', () => {
    const block = { days: ['Monday', 'Tuesday'], from: '07:30', to: '08:30' }
    expect(trainerBlockError(block, [])).toContain('Tuesday')
    expect(availabilityBlockError(block)).toBe('')
    expect(trainerBlockError({ ...block, from: '08:00' }, [])).toBe('')
  })
  it('limits a previously saved Trainer window to opening hours before matching', () => {
    const availability = { Tuesday: [['06:00', '23:00']], Sunday: [['09:00', '13:00']] }
    const block = { days: ['Tuesday', 'Sunday'], from: '06:00', to: '21:00' }
    expect(sharedWindows({ availability }, block, 'Tuesday', 60)).toEqual([{ day: 'Tuesday', from: '08:00', to: '20:00' }])
    expect(sharedWindows({ availability }, { ...block, to: '08:50' }, 'Tuesday', 60)).toEqual([])
    expect(sharedWindows({ availability }, block, 'Sunday', 60)).toEqual([])
  })
})

it('allows the closing minute only at midnight and counts the full last hour', () => {
  const late = { day: 'Saturday', date: '2027-01-02', from: '23:00', to: '00:00' }
  expect(sessionScheduleError(late)).toBeNull()
  expect(bookingHoursError(late)).toBe('')
  expect(bookingHoursError({ ...late, date: '2027-01-01', from: '19:00' })).toContain('08:00–20:00')
  expect(sessionDurationMinutes(late)).toBe(60)
  expect(sessionDurationMinutes({ ...late, from: '23:59' })).toBe(1)
  expect(sessionScheduleError({ ...late, to: '00:01' })).toBeTruthy()
  expect(sessionScheduleError({ ...late, from: '00:00' })).toBeTruthy()
  const booked = { ...late, id: '1', trainerId: 't1', clientId: 'c1', status: 'completed' }
  const next = { ...late, trainerId: 't1', clientId: 'c2', from: '23:59' }
  expect(sessionBookingConflict({ sessions: [booked] }, next)).toBe(booked)
  const deferred = { ...booked, status: 'planned', trainerId: null }
  expect(sessionBookingConflict({ sessions: [deferred] }, { ...next, trainerId: null })).toBeUndefined()
  expect(sessionBookingConflict({ sessions: [deferred] }, { ...next, trainerId: null, clientId: 'c1' })).toBe(deferred)
})

it('offers the last matching slot and blocks overlaps without rolling past midnight', () => {
  const block = { days: ['Saturday'], from: '21:00', to: '00:00' }
  expect(trainerBlockError(block, [])).toBe('')
  expect(trainerBlockError({ ...block, from: '23:00', to: '23:30' }, [block])).toContain('overlaps')
  const trainer = { availability: { Saturday: [['23:00', '00:00']] } }
  const windows = sharedWindows(trainer, block, 'Saturday', 60)
  expect(windows).toEqual([{ day: 'Saturday', from: '23:00', to: '00:00' }])
  expect(matchingChoice({ windows: [windows] }, null, 60).schedule[0].to).toBe('00:00')
  expect(offsetTime('00:00', -60)).toBe('23:00')
  expect(offsetTime('23:01', 60)).toBe('')
  expect(freeWindows(windows, [{ from: '22:00', to: '00:00' }], 60)).toEqual([])
})
