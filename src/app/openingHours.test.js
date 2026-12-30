import { describe, expect, it, vi } from 'vitest'
import { availabilityBlockError, sharedWindows, trainerBlockError } from './availability.js'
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
