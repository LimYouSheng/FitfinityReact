import { expect, it } from 'vitest'
import { quantity } from './count.js'

it('uses the reviewed unit count and preserves formatted values and ranges', () => {
  expect(quantity(0, 'session')).toBe('0 sessions')
  expect(quantity(1, 'session')).toBe('1 session')
  expect(quantity(2, 'session')).toBe('2 sessions')
  expect(quantity('01', 'rep')).toBe('01 rep')
  expect(quantity('1.00', 'round')).toBe('1.00 round')
  expect(quantity('1–3', 'rep')).toBe('1–3 reps')
})
