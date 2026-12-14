import { describe, expect, it } from 'vitest'
import { canAddClient, canEditClientGeneral, canEditClientCoachingNotes, canReadClientCoachingNotes, directChangeAllowed, routeTrainerChange } from './permissions.js'

describe('trainer autonomy checkbox semantics', () => {
  it('checked approval-needed means direct change is not allowed', () => {
    expect(directChangeAllowed(true)).toBe(false)
  })

  it('unchecked approval-needed means direct change is allowed', () => {
    expect(directChangeAllowed(false)).toBe(true)
  })

  it('routes a supervised change into a request', () => {
    expect(routeTrainerChange({ sessionTime: true }, 'sessionTime')).toBe('request')
  })
})

it('grants coaching notes for a started concurrent purchase without general or future assignment powers', () => {
  const trainer = { role: 'trainer', trainerId: 'parallel-trainer' }
  const purchase = { trainerId: trainer.trainerId, status: 'active', used: 0, total: 12, startDate: '2020-01-01', endDate: '2099-12-31' }
  const client = { trainerId: 'default-trainer', status: 'active', additionalPackages: [purchase] }
  expect(canReadClientCoachingNotes(trainer, client)).toBe(true)
  expect(canReadClientCoachingNotes(trainer, { ...client, additionalPackages: [{ ...purchase, startDate: '2099-01-01' }] })).toBe(false)
  expect(canEditClientCoachingNotes(trainer, client)).toBe(true)
  expect(canEditClientCoachingNotes(trainer, { ...client, trainerId: trainer.trainerId, additionalPackages: [] })).toBe(false)
  expect(canEditClientCoachingNotes(trainer, { ...client, additionalPackages: [{ ...purchase, endDate: '2020-12-31' }] })).toBe(true)
  for (const patch of [{ used: 12 }, { status: 'inactive' }, { startDate: '2099-01-01' }, { trainerId: 'foreign' }]) {
    expect(canEditClientCoachingNotes(trainer, { ...client, additionalPackages: [{ ...purchase, ...patch }] })).toBe(false)
  }
  expect(canEditClientCoachingNotes(trainer, { ...client, status: 'inactive' })).toBe(false)
  expect(canEditClientCoachingNotes({ role: 'unknown', trainerId: trainer.trainerId }, client)).toBe(false)
})

it('uses the current grant for creation and editing assigned clients, independently of coaching', () => {
  const user = { role: 'trainer', trainerId: 'self' }
  const trainer = { id: 'self', status: 'active', approvalNeeded: { addClient: true } }
  expect(canAddClient(user, [trainer])).toBe(true)
  const purchase = { trainerId: user.trainerId, status: 'active', startDate: '2099-01-01', total: 10, used: 0 }
  const client = { status: 'active', additionalPackages: [purchase] }
  expect(canEditClientGeneral(user, client, [trainer])).toBe(true)
  expect(canEditClientCoachingNotes(user, client)).toBe(false)
  expect(canEditClientGeneral(user, client, [])).toBe(false)
  expect(canEditClientGeneral(user, { ...client, status: 'inactive' }, [trainer])).toBe(false)
  for (const patch of [{ trainerId: 'other' }, { status: 'inactive' }, { used: 10 }]) {
    expect(canEditClientGeneral(user, { ...client, additionalPackages: [{ ...purchase, ...patch }] }, [trainer])).toBe(false)
  }
  for (const row of [{ ...trainer, id: 'foreign' }, { ...trainer, status: 'inactive' }, { ...trainer, approvalNeeded: {} }]) {
    expect(canAddClient(user, [row])).toBe(false)
    expect(canEditClientGeneral(user, client, [row])).toBe(false)
  }
  expect(canAddClient({ role: 'owner' }, [])).toBe(true)
})
