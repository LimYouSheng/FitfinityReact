import { describe, expect, it } from 'vitest'
import { isSessionHistory, sessionActionError, sessionScheduleError, sessionStatus, sortSessions, validateExercisePlan, visibleSessionsForUser } from './sessionRules.js'

const sessions = [
  { id: 'future', trainerId: 't1', date: '2026-09-07', from: '18:00', status: 'not_planned' },
  { id: 'today', trainerId: 't1', date: '2026-09-02', from: '18:00', status: 'planned' },
  { id: 'past', trainerId: 't2', date: '2026-08-29', from: '18:00', status: 'completed' },
]

describe('session rules', () => {
  it('filters trainer sessions without restricting the owner', () => {
    expect(visibleSessionsForUser({ role: 'owner' }, sessions)).toHaveLength(3)
    expect(visibleSessionsForUser({ role: 'trainer', trainerId: 't1' }, sessions).map(item => item.id)).toEqual(['future', 'today'])
  })

  it('orders All by Open, earliest unfinished and latest completed with stable ties', () => {
    expect(sortSessions(sessions, '2026-09-02').map(item => item.id)).toEqual(['today', 'future', 'past'])
    const mixed = [
      ...sessions,
      { ...sessions[0], id: 'earlier-time', from: '08:00' },
      { ...sessions[0], id: 'future-z' },
      { ...sessions[0], id: 'future-a' },
      { ...sessions[2], id: 'late', from: '20:00', acknowledgement: { method: 'late_no_show' } },
      { id: 'open', scheduleState: 'open', date: null },
      { ...sessions[2], id: 'future-completed', date: '2026-10-01' },
      { ...sessions[0], id: 'older-unplanned', date: '2026-08-20' },
    ]
    const original = mixed.map(item => item.id)
    const expected = ['open', 'older-unplanned', 'today', 'earlier-time', 'future', 'future-a', 'future-z', 'future-completed', 'late', 'past']
    expect(sortSessions(mixed, '2026-09-02', 'all').map(item => item.id)).toEqual(expected)
    expect(sortSessions([...mixed].reverse(), '2026-09-02', 'all').map(item => item.id)).toEqual(expected)
    const history = mixed.filter(item => isSessionHistory(item, '2026-09-02'))
    expect(sortSessions(history, '2026-09-02', 'history').map(item => item.id)).toEqual(['future-completed', 'late', 'past', 'older-unplanned'])
    expect(mixed.map(item => item.id)).toEqual(original)
    expect(isSessionHistory(sessions[2])).toBe(true)
  })

  it('uses the approved three-state status labels', () => {
    expect(sessionStatus('not_planned').label).toBe('Not planned')
    expect(sessionStatus('planned').label).toBe('Planned')
    expect(sessionStatus('completed').label).toBe('Completed')
  })

  it('can clear a saved plan but rejects empty new plans and blank names', () => {
    expect(validateExercisePlan([], [{ name: 'Squat' }])).toBeNull()
    expect(validateExercisePlan([{ name: ' ' }], [{ name: 'Squat' }])).toMatch(/needs a name/i)
    expect(validateExercisePlan([])).toMatch(/at least one/i)
    expect(validateExercisePlan([{ name: '   ' }])).toMatch(/needs a name/i)
    expect(validateExercisePlan([{ name: 'Goblet Squat' }])).toBeNull()
  })
})

it('places explicit open sessions first deterministically without treating invalid dates as open', () => {
  const records = [{ id: 'b', scheduleState: 'open', date: null }, { id: 'dated', date: '2026-10-10', from: '10:00' }, { id: 'a', scheduleState: 'open', date: null }]
  for (const period of ['upcoming', 'all']) expect(sortSessions(records, '2026-10-03', period).map(item => item.id)).toEqual(['a', 'b', 'dated'])
  expect(isSessionHistory(records[0], '2026-10-03')).toBe(false)
  expect(sessionActionError(records[0], '2026-10-03')).toContain('Schedule this open session')
  expect(sessionScheduleError({ date: null, from: null, to: null })).toBeTruthy()
})

it('respects plan, exercise and detail limits without treating prescriptions as measured values', () => {
  const item = { name: '🏋'.repeat(200), weight: 'Bodyweight', reps: '8–10', rounds: 'As needed', rest: 'Until ready' }
  expect(validateExercisePlan([{ ...item, customDetails: ['x'.repeat(10000)] }])).toBeNull()
  for (const name of ['\u200b', item.name + 'x']) expect(validateExercisePlan([{ ...item, name }])).toMatch(/name/)
  for (const key of ['weight', 'reps', 'rounds', 'rest']) {
    expect(validateExercisePlan([{ ...item, [key]: 'x'.repeat(101) }])).toContain(key)
  }
  for (const detail of ['x'.repeat(10001), null, { value: 5 }]) {
    expect(validateExercisePlan([{ ...item, customDetails: [detail] }])).toMatch(/detail 1/)
  }
  expect(validateExercisePlan([{ ...item, customDetails: Array(101).fill('a') }])).toMatch(/100 details/)
  expect(validateExercisePlan(Array(2001).fill(item))).toMatch(/2,000/)
})

it('rejects impossible dates and missing, reversed or invalid clock values', () => {
  const booking = { date: '2028-02-29', from: '00:00', to: '23:59' }
  expect(sessionScheduleError(booking)).toBeNull()
  for (const invalid of [{ date: '2027-02-29' }, { date: '0000-01-01' }, { to: '24:00' }, { from: '' }, { from: '23:59' }, { from: '12:00', to: '11:30' }]) {
    expect(sessionScheduleError({ ...booking, ...invalid })).toBeTruthy()
  }
})

it('retains original multiline exercise details only on their reviewed item and identity', () => {
  const item = { id: 'squat', name: 'Squat', customDetails: [{ id: 'note', value: 'Lower\tthen\nbrace' }] }
  expect(validateExercisePlan([{ ...item, reps: '3' }], [item])).toBeNull()
  for (const change of [
    { id: 'draft-squat' },
    { customDetails: [{ ...item.customDetails[0], id: 'different' }] },
    { customDetails: [{ id: 'note', value: 'New\nline' }] },
  ]) expect(validateExercisePlan([{ ...item, ...change }], [item])).toMatch(/detail/)
})
