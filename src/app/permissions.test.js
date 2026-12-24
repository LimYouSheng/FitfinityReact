import { describe, expect, it } from 'vitest'
import { isTemporaryCover } from './sessionCover.js'
import { canAddClient, hasPackagePermission, canEditClientGeneral, canEditClientCoachingNotes, canReadClientCoachingNotes, directChangeAllowed, routeTrainerChange } from './permissions.js'

describe('legacy inverse schedule restrictions', () => {
  it('a stored restriction blocks a direct change', () => {
    expect(directChangeAllowed(true)).toBe(false)
  })

  it('a cleared restriction allows a direct change', () => {
    expect(directChangeAllowed(false)).toBe(true)
  })

  it('blocks a disabled change', () => {
    expect(routeTrainerChange({ sessionTime: true }, 'sessionTime')).toBe('blocked')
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

  // Covering another Trainer's booking is an independent read grant until our own package starts.
  const shared = { ...client, id: 'client', package: { ...purchase, id: 'original', trainerId: 'original-trainer' } }
  const future = { ...shared, additionalPackages: [{ ...purchase, id: 'next', startDate: '2099-01-01' }] }
  const booking = { clientId: shared.id, packageId: 'original', trainerId: trainer.trainerId, status: 'planned' }
  const profile = row => ({ ...future, temporaryCover: isTemporaryCover(trainer, future, [row]) })
  expect(profile(booking).temporaryCover).toBe(true)
  expect(canReadClientCoachingNotes(trainer, profile(booking))).toBe(true)
  expect(canEditClientCoachingNotes(trainer, profile(booking))).toBe(false)
  for (const change of [{ trainerId: 'replacement' }, { status: 'completed' }, { status: 'cancelled' }]) {
    expect(canReadClientCoachingNotes(trainer, profile({ ...booking, ...change }))).toBe(false)
  }
  expect(isTemporaryCover(trainer, shared, [booking])).toBe(false)
  expect(canEditClientCoachingNotes(trainer, shared)).toBe(true)
})

it('uses the current grant for creation and editing assigned clients, independently of coaching', () => {
  const user = { role: 'trainer', trainerId: 'self' }
  const trainer = { id: 'self', status: 'active', approvalNeeded: { addClient: true } }
  expect(canAddClient(user, [trainer])).toBe(true)
  expect(hasPackagePermission(user, [trainer])).toBe(false)
  expect(hasPackagePermission(user, [{ ...trainer, approvalNeeded: { managePackages: true } }])).toBe(true)
  const admin = { role: 'admin', approvalNeeded: { clientPackages: true } }
  expect(canAddClient(admin)).toBe(true)
  expect(hasPackagePermission(admin)).toBe(false)
  expect(hasPackagePermission({ ...admin, approvalNeeded: { clientCreation: true } })).toBe(true)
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
