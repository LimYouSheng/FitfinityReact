import { expect, it } from 'vitest'
import { clientActivity, lastAttendance } from './clientActivity.js'

const today = '2026-12-14'
const current = { status: 'active', startDate: '2026-12-01', endDate: '2027-01-01', used: 2, total: 3, sessionsPerWeek: 2 }
const off = { ...current, status: 'inactive' }
const finished = { ...current, used: 3 }
const queued = { ...current, startDate: '2027-01-01' }
const expired = { ...current, endDate: '2026-12-13' }
it.each([
  [current, [], true, '', true],
  [off, [current], true, '', true],
  [finished, [queued], true, 'Renewal booked', false],
  [expired, [], true, 'Credits left', false],
  [finished, [off], false, 'Package finished', false],
  [off, [off], false, 'Packages inactive', false],
  [off, [], false, 'Package inactive', false],
  [undefined, [], true, '', false],
  [{ ...current, sessionsPerWeek: 1 }, [off], true, '', false],
])('shows client state across purchases %#', (purchase, additionalPackages, active, reason, membership) => {
  expect(clientActivity({ package: purchase, additionalPackages }, today)).toEqual({ active, reason, membership })
})
it('includes legacy packages and respects manual deactivation over renewals', () => {
  const client = { package: finished, packageHistory: [current], additionalPackages: [queued] }
  expect(clientActivity(client, today).membership).toBe(true)
  expect(clientActivity({ ...client, requiresIntake: true }, today)).toEqual({ active: false, pending: true, reason: '', membership: true })
  expect(clientActivity({ package: queued, requiresIntake: true }, today).membership).toBe(false)
  expect(clientActivity({ ...client, status: 'inactive' }, today)).toEqual({ active: false, reason: 'Deactivated', membership: false })
})
it('uses the latest completed signed booking in Singapore, excluding other clients and no-shows', () => {
  const session = { clientId: 'c', status: 'completed', acknowledgement: { method: 'signature' }, date: today, from: '18:00' }
  const rows = [session, { ...session, from: '09:30' }, { ...session, from: '19:00', acknowledgement: { method: 'late_no_show' } }, { ...session, from: '20:00', clientId: 'b' }, { ...session, from: '21:00', status: 'cancelled' }]
  expect(lastAttendance({ id: 'c' }, rows)).toBe('14/12/2026 · 18:00 SGT')
  expect(lastAttendance({ id: 'c', lastAttendedAt: null }, rows)).toBe('No sessions yet')
  expect(lastAttendance({ id: 'c', lastAttendedAt: '2026-08-31T18:00:00' }, [])).toBe('31/08/2026 · 18:00 SGT')
})
