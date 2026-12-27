import { messageForUser, messageVisibleTo } from '../app/messageInbox.js'
import { historicalSchedule } from '../test/historicalSchedule.js'
import { prepareSessionSignatures } from '../test/sessionSignatures.js'
import { renumberPackageSessions } from '../app/sessionRules.js'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { mockDb } from './mockDb.js'
import { clientService } from './clientService.js'
import { sessionService } from './sessionService.js'
import { trainerService } from './trainerService.js'
import { mockPortalAdapter } from './mockPortalAdapter.js'
import { MOCK_SESSION_KEY } from './authService.js'
import { progressForPackage } from '../app/clientPackages.js'
import { updateClientProgress } from '../app/progress.js'
import { remunerationDraft } from '../app/remuneration.js'
import { signatureFixture } from '../test/fixtures/signature.js'
import { packageDraftForClient, renewalSource } from '../app/packageRenewal.js'
import { requestService } from './requestService.js'
import { clientReactivationSnapshot } from '../app/clientReactivation.js'
import { clientPackages } from '../app/clientPackages.js'
import { addDays } from '../app/clientOnboarding.js'

const owner = () => mockDb.read().users.find(item => item.role === 'owner')
const client = () => mockDb.read().clients.find(item => item.id === 'c1')
const draft = (patch = {}) => ({ ...packageDraftForClient(client(), mockDb.read().sessions, mockDb.read().packages, '2027-01-04'), requestId: 'renew-test', expectedPackageId: client().package.id,
  expectedTrainerId: client().trainerId, expectedSchedule: client().fixedWeeklySchedule,
  packageId: 'package-12', packageVersion: 1, startDate: '2027-01-04', sessionsPerWeek: 1,
  ...patch })
const renew = request => clientService.renewPackage('c1', request ?? draft(), owner())
// Historical assertions buy before the start date, then observe the same purchase later.
async function buyJanuaryPackageAndAdvanceToMay(request) {
  vi.setSystemTime(new Date('2027-01-03T04:00:00Z'))
  await renew(request)
  vi.setSystemTime(new Date('2027-05-01T04:00:00Z'))
  return mockDb.reload().clients.find(item => item.id === 'c1')
}
const addedPurchase = (record = client()) => record.additionalPackages.find(item => item.renewalRequest)
const reactivateOptions = packageId => ({ packageId, expected: clientReactivationSnapshot(client(), mockDb.read().sessions, mockDb.read().packageCreditTransactions) })
beforeEach(() => { localStorage.clear(); mockDb.reset(); vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2027-05-01T04:00:00Z')) })
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

it('renews atomically without creating a client, overwriting a package or colliding session IDs', async () => {
  const before = mockDb.read(), original = client()
  const result = await buyJanuaryPackageAndAdvanceToMay()
  const after = mockDb.reload()
  expect(after.clients).toHaveLength(before.clients.length)
  expect(addedPurchase(result)).toMatchObject({ total: 12, used: 0, startDate: '2027-01-04', validityDays: 90 })
  expect(result.package).toEqual(original.package)
  expect(result.packageHistory).toEqual(original.packageHistory)
  expect(result.phone).toEqual(original.phone)
  expect(result.startDate).toBe(original.startDate)
  expect(result.trainerId).toBe(original.trainerId)
  expect(result.fixedWeeklySchedule).toEqual(original.fixedWeeklySchedule)
  expect(result.strengthProgress).toEqual(original.strengthProgress)
  expect(after.sessions.filter(item => item.packageId === addedPurchase(result).id)).toHaveLength(12)
  expect(new Set(after.sessions.map(item => item.id)).size).toBe(after.sessions.length)
  expect(after.sessions.filter(item => before.sessions.some(old => old.id === item.id))).toEqual(before.sessions)
})

it.each([[12, 90], [24, 180], [36, 270]])('package validity gives a renewed %i-session purchase exactly %i days after reload', async (total, days) => {
  const result = await buyJanuaryPackageAndAdvanceToMay(draft({ packageId: `package-${total}`, startDate: '2027-01-05' }))
  const purchased = clientPackages(result).find(item => item.renewalRequest)
  expect(purchased).toMatchObject({ total, validityDays: days, startDate: '2027-01-11', endDate: addDays('2027-01-11', days - 1) })
  expect(mockDb.reload().sessions.filter(item => item.packageId === purchased.id)).toHaveLength(total)
  expect(clientPackages(client()).find(item => item.id === purchased.id)).toEqual(purchased)
})

it('handles concurrent duplicate renewals once and rejects changed or stale requests', async () => {
  vi.setSystemTime(new Date('2027-01-03T04:00:00Z'))
  const request = draft(), before = mockDb.read()
  const [first, second] = await Promise.all([renew(request), renew(request)])
  expect(second).toEqual(first)
  const saved = mockDb.read()
  expect(saved.sessions.length).toBe(before.sessions.length + 12)
  await expect(renew({ ...request, startDate: '2027-02-01' })).rejects.toThrow('already been used')
  await expect(renew({ ...request, requestId: 'another' })).rejects.toThrow('conflicts')
  await expect(renew({ ...request, requestId: 'stale-review', expectedPackageId: 'obsolete' })).rejects.toThrow('changed')
  expect(mockDb.read()).toEqual(saved)
})

it('preserves all data if renewal persistence fails and permits a safe retry', async () => {
  vi.setSystemTime(new Date('2027-01-03T04:00:00Z'))
  const request = draft(), before = mockDb.read()
  vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => { throw new Error('Storage full') })
  await expect(renew(request)).rejects.toThrow('Storage full')
  expect(mockDb.read()).toEqual(before)
  await renew(request)
  vi.setSystemTime(new Date('2027-05-01T04:00:00Z'))
  mockDb.reload()
  expect(client().packageHistory).toEqual(before.clients[0].packageHistory)
  expect(client().additionalPackages).toHaveLength(1)
})

it('validates package version, calendar date, cadence and schedule conflicts before writing', async () => {
  vi.setSystemTime(new Date('2027-01-03T04:00:00Z'))
  const before = mockDb.read()
  for (const change of [{ packageVersion: 0 }, { startDate: '2027-02-30' }, { sessionsPerWeek: 2.5 },
    { sessionsPerWeek: 2 }, { startDate: '2026-08-01' },
    { expectedTrainerId: 't2' }, { expectedSchedule: [] }]) {
    await expect(renew(draft(change))).rejects.toThrow()
    expect(mockDb.read()).toEqual(before)
  }
  mockDb.mutate(db => { db.sessions.push({ ...db.sessions[0], id: 'conflict', status: 'planned', date: '2027-01-04', from: '18:00', to: '19:00' }) })
  const conflict = mockDb.read()
  await expect(renew()).rejects.toThrow('conflicts')
  expect(mockDb.read()).toEqual(conflict)
})

it('keeps old-session progress and credit on the old package after renewal and reload', async () => {
  const previousId = client().package.id, previousUsed = client().package.used
  await sessionService.saveExercisePlan('s1', [{ id: 'row', name: 'Package Row', weight: '30 kg', reps: '8', rounds: '3' }], mockDb.read().users.find(user => user.role === 'owner'))
  const result = await buyJanuaryPackageAndAdvanceToMay()
  await prepareSessionSignatures('s1', { method: 'signature', signerName: 'Amanda', signature: signatureFixture });
  await sessionService.acknowledge('s1', { method: 'signature', signerName: 'Amanda', signature: signatureFixture }, owner())
  mockDb.reload()
  expect(addedPurchase().used).toBe(0)
  expect(clientPackages(client()).find(item => item.id === previousId).used).toBe(previousUsed + 1)
  expect(progressForPackage(client(), addedPurchase(result).id)).toEqual([])
  expect(progressForPackage(client(), previousId).find(item => item.name === 'Package Row').points).toMatchObject([{ sessionId: 's1', load: 30, packageId: previousId }])
  const nextSession = mockDb.read().sessions.find(item => item.packageId === addedPurchase(result).id)
  await sessionService.saveExercisePlan(nextSession.id, [{ id: 'row', name: 'Package Row', weight: '40 kg', reps: '8', rounds: '3' }], mockDb.read().users.find(user => user.role === 'owner'))
  await prepareSessionSignatures(nextSession.id, { method: 'signature', signerName: 'Amanda', signature: signatureFixture });
  await sessionService.acknowledge(nextSession.id, { method: 'signature', signerName: 'Amanda', signature: signatureFixture }, owner())
  expect(addedPurchase().used).toBe(1)
  expect(progressForPackage(client(), addedPurchase(result).id).find(item => item.name === 'Package Row').points).toMatchObject([{ sessionId: nextSession.id, load: 40 }])
  expect(mockDb.read().packageCreditTransactions.filter(item => ['s1', nextSession.id].includes(item.sessionId)).map(item => item.packageId)).toEqual([previousId, addedPurchase(result).id])
})

it('preserves unresolved legacy measurements outside reports across renewal and repeated loads', async () => {
  const point = { id: 'legacy-unmatched', date: '2024-01-01', load: 17, packageId: null }
  mockDb.mutate(db => {
    const target = db.clients[0]
    target.strengthProgress.push({ id: 'old-row', name: 'Old Row', points: [point] })
    target.progressBaseline = structuredClone(target.strengthProgress)
  })
  const archived = mockDb.read().progressMigrationArchive
  expect(archived).toEqual([{ clientId: 'c1', exerciseId: 'old-row', exerciseName: 'Old Row', point }])
  expect(progressForPackage(client(), null)).toEqual([])
  await buyJanuaryPackageAndAdvanceToMay()
  mockDb.mutate(db => updateClientProgress(db, 'c1'))
  mockDb.reload()
  expect(mockDb.read().progressMigrationArchive).toEqual(archived)
  expect(progressForPackage(client(), null)).toEqual([])
  expect(progressForPackage(client(), addedPurchase().id)).toEqual([])
  localStorage.setItem(MOCK_SESSION_KEY, JSON.stringify({ userId: 'u-owner', expiresAt: Date.now() + 3600000 }))
  expect((await mockPortalAdapter.load()).data).not.toHaveProperty('progressMigrationArchive')
})

it('repairs known seed sessions to their original purchase after renewal and resolves only reliable progress links', async () => {
  const originalId = client().package.id
  await buyJanuaryPackageAndAdvanceToMay()
  const db = mockDb.read(), target = db.clients[0], original = clientPackages(target).find(item => item.id === originalId)
  const session = db.sessions.find(item => item.id === 'history-c1-1')
  session.packageId = null
  session.exerciseResults = [{ id: 'legacy-result', name: 'Legacy Row', loadKg: 15, reps: 8, sets: 3 }]
  const credit = db.packageCreditTransactions.find(item => item.sessionId === session.id)
  delete credit.packageId
  target.additionalPackages = [{ id: 'overlap', startDate: '2026-08-01', endDate: '2026-10-01', status: 'inactive' }]
  const points = [
    { id: 'by-session', sessionId: session.id, packageId: null, date: session.date, load: 15 },
    { id: 'by-date', packageId: null, date: '2026-03-15', load: 20 },
    { id: 'overlap', packageId: null, date: '2026-09-01', load: 25 },
    { id: 'foreign', packageId: 'other-client-package', date: '2026-03-15', load: 30 },
    { id: 'missing-session', sessionId: 'deleted-session', packageId: original.id, date: '2026-03-15', load: 35 },
  ]
  target.strengthProgress = [{ id: 'legacy-row', name: 'Legacy Row', points }]
  delete target.progressBaseline
  localStorage.setItem('fitfinity-m2-demo-db-v4', JSON.stringify(db))
  const migrated = mockDb.reload(), repaired = migrated.clients[0]
  expect(migrated.sessions.find(item => item.id === session.id)).toEqual({ ...session, packageId: original.id })
  expect(migrated.packageCreditTransactions.find(item => item.id === credit.id)).toEqual({ ...credit, packageId: original.id })
  expect(repaired.strengthProgress.find(item => item.name === 'Legacy Row').points).toEqual([
    { id: `result-${session.id}-legacy-result`, sessionId: session.id, packageId: original.id, date: session.date, load: 15, reps: 8, sets: 3 },
  ])
  expect(migrated.progressMigrationArchive.map(entry => entry.point.id)).toEqual(['by-date', 'overlap', 'foreign', 'missing-session'])
  expect(migrated.progressMigrationArchive.find(entry => entry.point.id === 'foreign').point).toEqual(points[3])
  expect(migrated.progressMigrationArchive.find(entry => entry.point.id === 'missing-session').point).toEqual(points[4])
  expect(repaired.package).toEqual(target.package)
  expect(repaired.packageHistory).toEqual(target.packageHistory)
  expect(mockDb.reload()).toEqual(migrated)
})

it('does not publish Progress cleanup when its storage write fails and retries without duplicate archives', () => {
  const before = mockDb.read(), legacy = structuredClone(before)
  legacy.clients[0].strengthProgress.push({ id: 'unknown', name: 'Unknown Row', points: [{ id: 'unknown-point', date: '2024-01-01', load: 11 }] })
  const raw = JSON.stringify(legacy)
  localStorage.setItem('fitfinity-m2-demo-db-v4', raw)
  const save = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Migration storage unavailable') })
  expect(() => mockDb.reload()).toThrow('Migration storage unavailable')
  expect(mockDb.read()).toEqual(before)
  expect(localStorage.getItem('fitfinity-m2-demo-db-v4')).toBe(raw)
  save.mockRestore()
  const repaired = mockDb.reload()
  expect(repaired.progressMigrationArchive).toHaveLength(1)
  expect(progressForPackage(repaired.clients[0], null)).toEqual([])
  expect(mockDb.reload()).toEqual(repaired)
})

it('records report actions per purchase and preserves package-scoped idempotency and owner-only history', async () => {
  const previousId = client().package.id
  await buyJanuaryPackageAndAdvanceToMay()
  const action = { id: 'old-export', kind: 'pdf_export', packageId: previousId }
  await clientService.recordProgressReportAction('c1', action, owner())
  await clientService.recordProgressReportAction('c1', { id: 'new-export', kind: 'pdf_export', packageId: addedPurchase().id }, owner())
  expect((await clientService.progressReportHistory('c1', owner(), previousId)).map(item => item.id)).toEqual(['old-export'])
  await expect(clientService.recordProgressReportAction('c1', { ...action, packageId: addedPurchase().id }, owner())).rejects.toThrow('already been used')
  await expect(clientService.recordProgressReportAction('c1', { ...action, id: 'foreign', packageId: 'client-package-c2' }, owner())).rejects.toThrow('package not found')
  localStorage.setItem(MOCK_SESSION_KEY, JSON.stringify({ userId: 'u-marcus', expiresAt: Date.now() + 3600000 }))
  await expect(mockPortalAdapter.invoke({ service: 'clientService', operation: 'progressReportHistory', input: { id: 'c1', packageId: previousId } })).rejects.toThrow('owner')
  await expect(mockPortalAdapter.invoke({ service: 'clientService', operation: 'renewPackage', input: { id: 'c1', draft: draft() } })).rejects.toThrow('owner')
  for (const method of ['deactivate', 'deactivatePackage', 'deletePackageSessions']) await expect(mockPortalAdapter.invoke({ service: 'clientService', operation: method, input: { id: 'c1', ...(method === 'deactivate' ? {} : { options: { packageId: addedPurchase().id } }) } })).rejects.toThrow('owner')
  await expect(mockPortalAdapter.invoke({ service: 'clientService', operation: 'update', input: { id: 'c1', patch: { status: 'inactive' } } })).rejects.toThrow('owner')
})

it('keeps inactive sessions unchanged and rejects every session mutation through the authenticated adapter', async () => {
  // Exercise the full permission matrix without accumulating simulated network latency.
  vi.spyOn(await import('./mockDb.js'), 'delay').mockResolvedValue()
  const beforeSessions = mockDb.read().sessions
  await clientService.deactivate('c1', owner())
  expect(mockDb.read().sessions).toEqual(beforeSessions)
  const inactive = mockDb.read()
  const plan = [{ id: 'row', name: 'Row', weight: '10 kg', reps: '8', rounds: '3' }]
  for (const userId of ['u-owner', 'u-marcus']) {
    localStorage.setItem(MOCK_SESSION_KEY, JSON.stringify({ userId, expiresAt: Date.now() + 3600000 }))
    for (const [method, input] of [
      ['saveExercisePlan', { items: plan }], ['copyPreviousPlan', {}], ['saveOutcome', { outcome: { durationMinutes: 50 } }],
      ['saveClientSummary', { summary: 'Changed' }], ['markWhatsAppOpened', {}], ['acknowledge', { acknowledgement: { method: 'late_no_show' } }],
      ['saveVideo', { exerciseId: 'exercise-s1-1', file: new Blob(), metadata: {} }], ['removeVideo', { exerciseId: 'exercise-s1-1' }],
      ['updateDetails', { patch: { date: '2027-06-01', from: '10:00', to: '11:00', trainerId: 't1' } }],
      ['requestTimeChange', { patch: { date: '2027-06-01', from: '10:00', to: '11:00' } }],
      ['requestTrainerChange', { replacementTrainerId: 't2' }],
    ]) await expect(mockPortalAdapter.invoke({ service: 'sessionService', operation: method, input: { sessionId: 's1', ...input } })).rejects.toThrow()
    await expect(mockPortalAdapter.invoke({ service: 'clientService', operation: 'update', input: { id: 'c1', patch: { remarks: 'Changed' } } })).rejects.toThrow('inactive')
    await expect(mockPortalAdapter.invoke({ service: 'clientService', operation: 'saveFixedWeeklySchedule', input: { id: 'c1', slots: client().fixedWeeklySchedule } })).rejects.toThrow('active')
    expect(mockDb.read()).toEqual(inactive)
    await expect(mockPortalAdapter.invoke({ service: 'sessionService', operation: 'previousPlanFor', input: { sessionId: 's1' } })).resolves.toBeInstanceOf(Array)
  }
  await expect(renew()).rejects.toThrow('inactive')
  await clientService.reactivate('c1', owner())
  await sessionService.saveClientSummary('s1', 'Changed', mockDb.read().users.find(user => user.role === 'owner'))
  expect(client().package.status).toBe('active')
})

it('keeps inactive sessions immutable during trainer deactivation and retains completed pay', async () => {
  await clientService.deactivate('c1', owner())
  const before = mockDb.read(), inactiveSessions = before.sessions.filter(item => item.clientId === 'c1')
  const replacements = Object.fromEntries(before.sessions.filter(item => item.trainerId === 't1' && item.clientId !== 'c1' && !['completed', 'cancelled'].includes(item.status)).map(item => [item.id, 't2']))
  await trainerService.deactivate('t1', replacements, owner())
  const after = mockDb.read()
  expect(after.sessions.filter(item => item.clientId === 'c1')).toEqual(inactiveSessions)
  const pay = remunerationDraft(after, '2026-09', 't1')
  expect(pay.rows.filter(item => item.clientId === 'c1').every(item => item.status === 'completed')).toBe(true)
  expect(pay.rows.some(item => item.clientId === 'c1' && item.billable)).toBe(true)
})

it('deactivates a package once with owner evidence, retains sessions by default and freezes only its own sessions', async () => {
  const oldId = client().package.id
  await buyJanuaryPackageAndAdvanceToMay()
  const newId = addedPurchase().id, before = mockDb.read()
  await clientService.deactivatePackage('c1', { packageId: newId }, owner())
  const inactive = addedPurchase(), after = mockDb.read()
  expect(after.sessions).toEqual(before.sessions)
  expect(after.packageCreditTransactions).toEqual(before.packageCreditTransactions)
  expect(inactive).toMatchObject({ status: 'inactive', deactivatedAt: '2027-05-01T04:00:00.000Z', deactivatedBy: { id: owner().id, name: owner().name } })
  expect(clientPackages(client()).find(item => item.id === newId)).toEqual(inactive)
  await clientService.deactivatePackage('c1', { packageId: newId }, owner())
  expect(mockDb.read()).toEqual(after)
  const frozen = before.sessions.find(item => item.packageId === newId)
  await expect(sessionService.saveClientSummary(frozen.id, 'Changed', mockDb.read().users.find(user => user.role === 'owner'))).rejects.toThrow('Package inactive')
  await expect(sessionService.acknowledge(frozen.id, { method: 'late_no_show' }, owner())).rejects.toThrow('Package inactive')
  await sessionService.saveClientSummary('s1', 'Older active package remains editable', mockDb.read().users.find(user => user.role === 'owner'))
  expect(clientPackages(client()).find(item => item.id === oldId).status).not.toBe('inactive')
  await renew(draft({ requestId: 'corrected-renewal', startDate: '2027-05-03' }))
  vi.setSystemTime(new Date('2027-05-03T04:00:00Z'))
  mockDb.reload()
  expect(clientPackages(client()).find(item => item.id === newId)).toEqual(inactive)
})

it('hard-deletes only eligible future package sessions and preserves past, acknowledged, completed and credited evidence', async () => {
  vi.setSystemTime(new Date('2026-09-09T04:00:00Z'))
  const packageId = client().package.id
  mockDb.mutate(db => {
    db.sessions.find(item => item.clientId === 'c1' && item.date > '2026-09-09' && item.status === 'planned').trainerId = 't2'
    const source = db.sessions.find(item => item.id === 's1')
    for (const [id, extra] of [
      ['future-completed', { status: 'completed' }],
      ['future-signed', { acknowledgement: { method: 'signature', signature: signatureFixture } }],
      ['future-log', { acknowledgementHistory: [{ method: 'late_no_show', recordedAt: '2026-09-01T00:00:00Z' }] }],
      ['future-credited', {}],
    ]) db.sessions.push({ ...source, id, date: '2026-09-30', ...extra })
    db.packageCreditTransactions.push({ id: 'protected-credit', sessionId: 'future-credited', type: 'session_debit', amount: -1 })
  })
  const before = mockDb.read()
  await clientService.deactivatePackage('c1', { packageId, deleteUpcomingSessions: true }, owner())
  const after = mockDb.reload(), deleted = client().package.deletedUpcomingSessions
  const notice = after.messages.findLast(item => item.kind === 'package_updated')
  const cover = { role: 'trainer', id: 'cover', trainerId: 't2' }
  expect(messageVisibleTo(cover, notice)).toBe(true)
  const projected = messageForUser(notice, cover)
  expect(projected.title).toBe('Schedule updated')
  expect(projected.clientId).toBeUndefined()
  expect(projected.body).not.toContain('Undo')
  expect(deleted).toHaveLength(8)
  expect(after.sessions.some(item => deleted.includes(item.id))).toBe(false)
  expect(after.sessions).toEqual(before.sessions.filter(item => !deleted.includes(item.id)))
  expect(after.packageCreditTransactions).toEqual(before.packageCreditTransactions)
  expect(client().package.used).toBe(before.clients[0].package.used)
  expect(after.sessions.filter(item => item.id.startsWith('future-'))).toHaveLength(4)
})

it('rolls back package deactivation and optional deletion if storage fails and rejects trainer or forged owner calls', async () => {
  vi.setSystemTime(new Date('2026-09-09T04:00:00Z'))
  const options = { packageId: client().package.id, deleteUpcomingSessions: true }, before = mockDb.read()
  vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => { throw new Error('Storage full') })
  await expect(clientService.deactivatePackage('c1', options, owner())).rejects.toThrow('Storage full')
  expect(mockDb.read()).toEqual(before)
  localStorage.setItem(MOCK_SESSION_KEY, JSON.stringify({ userId: 'u-marcus', expiresAt: Date.now() + 3600000 }))
  await expect(mockPortalAdapter.invoke({ service: 'clientService', operation: 'deactivatePackage', input: { id: 'c1', options } })).rejects.toThrow('owner')
  await expect(clientService.deactivatePackage('c1', options, { ...owner(), id: 'u-marcus' })).rejects.toThrow('active staff')
  expect(mockDb.read()).toEqual(before)
})

it.each(['owner', 'admin'].flatMap(role => ['current', 'additional', 'past'].map(location => ({ role, location }))))('package reactivation restores only the $location purchase for $role without Messages Undo', async ({ role, location }) => {
  vi.setSystemTime(new Date('2026-09-09T04:00:00Z'))
  if (location === 'additional') await renew()
  if (role === 'admin') mockDb.mutate(db => db.users.push({ id: 'package-admin', name: 'Admin', role: 'admin', status: 'active' }))
  const actor = role === 'owner' ? owner() : mockDb.read().users.find(item => item.id === 'package-admin')
  const packageId = location === 'current' ? client().package.id : location === 'additional' ? client().additionalPackages[0].id : client().packageHistory[0].id
  await clientService.deactivatePackage('c1', { packageId }, actor)
  const before = mockDb.read(), purchased = clientPackages(client()).find(item => item.id === packageId), options = reactivateOptions(packageId)
  await clientService.reactivatePackage('c1', options, actor)
  const after = mockDb.reload(), restored = clientPackages(client()).find(item => item.id === packageId)
  expect(restored).toMatchObject({ status: 'active', used: purchased.used, startDate: purchased.startDate, endDate: purchased.endDate, validityDays: purchased.validityDays })
  expect(restored.statusHistory.at(-1)).toMatchObject({ status: 'active', reason: 'package_reactivated', by: { id: actor.id } })
  expect(after.sessions).toEqual(before.sessions)
  expect(after.packageCreditTransactions).toEqual(before.packageCreditTransactions)
  expect(clientPackages(client()).filter(item => item.id !== packageId)).toEqual(clientPackages(before.clients[0]).filter(item => item.id !== packageId))
  expect(after.sessionMutations).toEqual(before.sessionMutations)
  expect(after.messages.findLast(item => item.title === 'Package reactivated · Amanda Lim')).not.toHaveProperty('mutationId')
  await clientService.reactivatePackage('c1', options, actor)
  expect(mockDb.read()).toEqual(after)
})

it('restores an assigned Trainer purchase only with package access and retains the assignment', async () => {
  vi.setSystemTime(new Date('2026-09-09T04:00:00Z'))
  const packageId = client().package.id
  await clientService.deactivatePackage('c1', { packageId }, owner())
  const actor = mockDb.read().users.find(user => user.trainerId === 't1')
  const options = reactivateOptions(packageId)
  await expect(clientService.reactivatePackage('c1', options, actor)).rejects.toThrow('Manage Client Packages')
  mockDb.mutate(db => { db.trainers.find(t => t.id === actor.trainerId).approvalNeeded.managePackages = true })
  await clientService.reactivatePackage('c1', options, actor)
  expect(client().package).toMatchObject({ id: packageId, status: 'active', trainerId: actor.trainerId })
})

it('package reactivation preserves deleted bookings and credit evidence after reactivation', async () => {
  vi.setSystemTime(new Date('2026-09-09T04:00:00Z'))
  const packageId = client().package.id
  await clientService.deactivatePackage('c1', { packageId, deleteUpcomingSessions: true }, owner())
  const before = mockDb.read(), history = client().package.sessionDeletionHistory
  expect(history[0].sessionIds.length).toBeGreaterThan(0)
  await clientService.reactivatePackage('c1', reactivateOptions(packageId), owner())
  expect(client().package.status).toBe('active')
  expect(client().package.sessionDeletionHistory).toEqual(history)
  expect(mockDb.read().sessions).toEqual(before.sessions)
  expect(mockDb.read().packageCreditTransactions).toEqual(before.packageCreditTransactions)
})

it('package reactivation rechecks competing bookings and applies reviewed conflict dates atomically', async () => {
  vi.setSystemTime(new Date('2026-09-09T04:00:00Z'))
  const packageId = client().package.id
  await clientService.deactivatePackage('c1', { packageId }, owner())
  const original = mockDb.read().sessions.find(item => item.clientId === 'c1' && item.status !== 'completed'), options = reactivateOptions(packageId)
  mockDb.mutate(db => db.sessions.push({ ...original, id: 'new-conflict', clientId: 'c2', packageId: db.clients[1].package.id }))
  const before = mockDb.read()
  await expect(clientService.reactivatePackage('c1', options, owner())).rejects.toThrow('conflicts')
  expect(mockDb.read()).toEqual(before)
  const dates = { [original.id]: '2026-09-15' }
  await clientService.reactivatePackage('c1', { ...options, dates }, owner())
  expect(mockDb.read().sessions.find(item => item.id === original.id)).toMatchObject({ date: dates[original.id], trainerId: original.trainerId, from: original.from, to: original.to, packageId,
    reactivationDateHistory: [{ fromDate: original.date, toDate: dates[original.id] }] })
  const expectedSessions = structuredClone(before.sessions)
  expectedSessions.find(item => item.id === original.id).date = dates[original.id]
  renumberPackageSessions(expectedSessions, original.clientId, packageId)
  expect(mockDb.read().sessions.filter(item => item.id !== original.id)).toEqual(expectedSessions.filter(item => item.id !== original.id))
})

it('package reactivation refuses stale reviews, unknown sessions and inactive clients without changing data', async () => {
  const packageId = client().package.id
  await clientService.deactivatePackage('c1', { packageId }, owner())
  const options = reactivateOptions(packageId)
  mockDb.mutate(db => { db.sessions.find(item => item.clientId === 'c1').from = '01:00' })
  const stale = mockDb.read()
  await expect(clientService.reactivatePackage('c1', options, owner())).rejects.toThrow('changed')
  await expect(clientService.reactivatePackage('c1', { ...reactivateOptions(packageId), dates: { missing: '2027-01-01' } }, owner())).rejects.toThrow('no longer eligible')
  await expect(clientService.reactivatePackage('c1', { packageId }, owner())).rejects.toThrow('review')
  expect(mockDb.read()).toEqual(stale)
  await clientService.deactivate('c1', owner())
  const inactive = mockDb.read()
  await expect(clientService.reactivatePackage('c1', reactivateOptions(packageId), owner())).rejects.toThrow('Client inactive')
  expect(mockDb.read()).toEqual(inactive)
})

it('package reactivation allows overlapping validity but rejects inactive retained-session trainers', async () => {
  const packageId = client().package.id
  await clientService.deactivatePackage('c1', { packageId }, owner())
  const inactiveClient = client()
  mockDb.mutate(db => { db.clients[0].additionalPackages = [{ ...db.clients[0].package, id: 'overlap', status: 'active' }] })
  await clientService.reactivatePackage('c1', reactivateOptions(packageId), owner())
  expect(clientPackages(client()).find(item => item.id === packageId).status).toBe('active')
  expect(clientPackages(client()).find(item => item.id === 'overlap')).toMatchObject({ status: 'active' })
  mockDb.mutate(db => { db.clients[0] = inactiveClient; db.trainers[0].status = 'inactive' })
  const disabled = mockDb.read()
  await expect(clientService.reactivatePackage('c1', reactivateOptions(packageId), owner())).rejects.toThrow('assigned trainer')
  expect(mockDb.read()).toEqual(disabled)
})

it('package reactivation rolls back a failed save and coalesces duplicate retries', async () => {
  const packageId = client().package.id
  await clientService.deactivatePackage('c1', { packageId }, owner())
  const options = reactivateOptions(packageId), before = mockDb.read()
  vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => { throw new Error('Storage full') })
  await expect(clientService.reactivatePackage('c1', options, owner())).rejects.toThrow('Storage full')
  expect(mockDb.read()).toEqual(before)
  await Promise.all([clientService.reactivatePackage('c1', options, owner()), clientService.reactivatePackage('c1', options, owner())])
  expect(client().package.statusHistory.filter(item => item.reason === 'package_reactivated')).toHaveLength(1)
  expect(mockDb.read().messages.filter(item => item.title === 'Package reactivated · Amanda Lim')).toHaveLength(1)
})

it.each(['replacement login', 'disabled owner', 'trainer'])('package reactivation rejects %s without changing package data', async reason => {
  const packageId = client().package.id
  await clientService.deactivatePackage('c1', { packageId }, owner())
  localStorage.setItem(MOCK_SESSION_KEY, JSON.stringify({ userId: reason === 'trainer' ? 'u-marcus' : 'u-owner', expiresAt: Date.now() + 3600000 }))
  const pending = mockPortalAdapter.invoke({ service: 'clientService', operation: 'reactivatePackage', input: { id: 'c1', options: reactivateOptions(packageId) } })
  if (reason === 'replacement login') localStorage.setItem(MOCK_SESSION_KEY, JSON.stringify({ userId: 'u-owner', generation: 'replacement', expiresAt: Date.now() + 3600000 }))
  if (reason === 'disabled owner') mockDb.mutate(db => { db.users.find(item => item.id === 'u-owner').status = 'inactive' })
  const before = mockDb.read()
  await expect(pending).rejects.toThrow(/session changed|active staff|owner/)
  expect(mockDb.read()).toEqual(before)
})

it('blocks approval of a pending change after its package is deactivated', async () => {
  vi.setSystemTime(new Date('2026-09-02T04:00:00Z'))
  historicalSchedule('session_time', { next: { date: '2026-09-03', from: '19:00', to: '20:00' } }, 's1')
  const request = mockDb.read().messages.findLast(item => item.request?.sessionId === 's1')
  await clientService.deactivatePackage('c1', { packageId: client().package.id }, owner())
  const before = mockDb.read()
  await expect(requestService.resolve(request.id, 'approved', owner())).rejects.toThrow('eligible')
  expect(mockDb.read()).toEqual(before)
  await requestService.resolve(request.id, 'rejected', owner())
})

it('automatically freezes every package with the client and allows owner-only timestamped cleanup later', async () => {
  vi.setSystemTime(new Date('2026-09-09T04:00:00Z'))
  const before = mockDb.read()
  await clientService.deactivate('c1', owner())
  expect(mockDb.read().sessions).toEqual(before.sessions)
  expect(clientPackages(client()).every(item => item.status === 'inactive')).toBe(true)
  const inactive = mockDb.read(), packageId = client().package.id
  const trainer = inactive.users.find(item => item.role === 'trainer')
  await expect(clientService.deletePackageSessions('c1', { packageId }, trainer)).rejects.toThrow('owner')
  await expect(clientService.deactivate('c2', trainer)).rejects.toThrow('owner')
  expect(mockDb.read()).toEqual(inactive)
  const result = await clientService.deletePackageSessions('c1', { packageId }, owner())
  const audit = result.package.sessionDeletionHistory[0]
  expect(audit).toMatchObject({ at: new Date().toISOString(), by: { id: owner().id, name: owner().name } })
  expect(audit.sessionIds.length).toBeGreaterThan(0)
  expect(result.status).toBe('inactive')
  expect(mockDb.read().sessions.filter(item => item.clientId !== 'c1' || item.status === 'completed' || item.date < '2026-09-09'))
    .toEqual(before.sessions.filter(item => item.clientId !== 'c1' || item.status === 'completed' || item.date < '2026-09-09'))
  await clientService.deletePackageSessions('c1', { packageId }, owner())
  expect(client().package.sessionDeletionHistory).toEqual([audit])
  await clientService.reactivate('c1', owner())
  expect(client().package.status).toBe('active')
  expect(client().package.sessionDeletionHistory).toEqual([audit])
  expect(mockDb.read().sessions.some(session => audit.sessionIds.includes(session.id))).toBe(false)
})

it('prefills current settings and applies a reviewed new trainer and schedule only to the added purchase', async () => {
  const initial = draft(), before = mockDb.read()
  expect(initial).toMatchObject({ trainerId: client().trainerId, fixedWeeklySchedule: client().fixedWeeklySchedule,
    sessionsPerWeek: client().package.sessionsPerWeek })
  expect(initial).not.toHaveProperty('genderPreference')
  const trainer = before.trainers.find(item => item.id !== client().trainerId && item.status === 'active' && item.availability.Monday?.length)
  const [from, to] = trainer.availability.Monday[0]
  const schedule = [{ id: 'replacement-slot', day: 'Monday', from, to }]
  const preferences = [{ id: 'replacement-preference', days: ['Monday'], from, to }]
  const result = await buyJanuaryPackageAndAdvanceToMay({ ...initial, trainerId: trainer.id, fixedWeeklySchedule: schedule, clientPreferences: preferences })
  expect(result.trainerId).toBe(before.clients[0].trainerId)
  expect(result.fixedWeeklySchedule).toEqual(before.clients[0].fixedWeeklySchedule)
  expect(addedPurchase(result)).toMatchObject({ trainerId: trainer.id, fixedWeeklySchedule: schedule, clientPreferences: preferences })
  expect(result.phone).toEqual(client().phone)
  expect(addedPurchase(result)).toMatchObject({ trainerId: trainer.id, fixedWeeklySchedule: schedule })
  expect(mockDb.read().sessions.filter(item => item.packageId === addedPurchase(result).id)).toHaveLength(12)
  expect(mockDb.read().sessions.filter(item => item.packageId === addedPurchase(result).id).every(item => item.trainerId === trainer.id && item.from === from && item.to === to)).toBe(true)
  expect(mockDb.read().sessions.filter(item => before.sessions.some(old => old.id === item.id))).toEqual(before.sessions)
})

it('rejects tampered or unavailable trainer schedules atomically before adding a purchase', async () => {
  const before = mockDb.read()
  for (const patch of [{ status: 'inactive' }, { package: { status: 'inactive' } }, { trainerId: 't2' }, { fixedWeeklySchedule: [] }]) {
    await expect(clientService.update('c1', patch, mockDb.read().users.find(user => user.role === 'owner'))).rejects.toThrow('dedicated')
    expect(mockDb.read()).toEqual(before)
  }
  for (const patch of [{ trainerId: 'missing' }, { clientPreferences: [] },
    { fixedWeeklySchedule: [{ id: 'invalid', day: 'Monday', from: '23:00', to: '23:30' }] },
    { fixedWeeklySchedule: [{ id: 'invalid', day: 'Monday', from: '20:00', to: '19:00' }] }]) {
    await expect(renew(draft(patch))).rejects.toThrow()
    expect(mockDb.read()).toEqual(before)
  }
})

it('prefills legacy package terms without silently selecting an unrelated or ambiguous template', () => {
  const db = mockDb.read(), source = db.clients.find(item => item.package.total === 24)
  const make = (client = source, packages = db.packages) => packageDraftForClient(client, db.sessions, packages, '2026-09-09')
  const matching = db.packages.find(item => item.total === source.package.total)
  expect(make()).toMatchObject({ packageId: matching.id, sessionsPerWeek: source.package.sessionsPerWeek,
    trainerId: source.trainerId, fixedWeeklySchedule: source.fixedWeeklySchedule })
  expect(make(source, db.packages.filter(item => item.id !== matching.id)).packageId).toBe('')
  expect(make(source, [...db.packages, { ...matching, id: 'ambiguous' }]).packageId).toBe('')
  const legacy = { ...source, package: { ...source.package, validityDays: 90 } }
  expect(make(legacy, [...db.packages, { ...matching, id: 'exact-terms', validityDays: 90 }]).packageId).toBe('exact-terms')
  expect(make({ ...source, package: { ...source.package, templateId: 'retired-template' } }).packageId).toBe('')
  expect(make({ ...source, package: { ...source.package, templateId: matching.id } }, [...db.packages, { ...matching, id: 'ambiguous' }]).packageId).toBe(matching.id)
  expect(make(source, db.packages.map(item => item.id === matching.id ? { ...item, status: 'inactive' } : item)).packageId).toBe('')
  vi.stubGlobal('crypto', {})
  try {
    const first = make(), second = make()
    expect(first.requestId).toMatch(/^[a-zA-Z0-9_-]{1,120}$/)
    expect(second.requestId).not.toBe(first.requestId)
  } finally { vi.unstubAllGlobals() }
})

it('queues future purchases without replacing current terms, progress, trainer or preferences', async () => {
  vi.setSystemTime(new Date('2026-09-09T04:00:00Z'))
  const before = mockDb.read(), original = client()
  const result = await renew()
  expect(result.package).toEqual(original.package)
  expect(result.packageHistory).toEqual(original.packageHistory)
  for (const key of ['trainerId', 'fixedWeeklySchedule', 'clientPreferences', 'genderPreference', 'strengthProgress']) expect(result[key]).toEqual(original[key])
  expect(result.additionalPackages).toHaveLength(1)
  expect(result.additionalPackages[0]).toMatchObject({ startDate: '2027-01-04', used: 0, trainerId: original.trainerId })
  const newSessions = mockDb.read().sessions.filter(session => session.packageId === result.additionalPackages[0].id)
  expect(newSessions).toHaveLength(12)
  expect(mockDb.read().sessions.filter(session => before.sessions.some(old => old.id === session.id))).toEqual(before.sessions)
  const { purchaseId, ...savedProfile } = result
  expect(purchaseId).toBe(result.additionalPackages[0].id)
  expect(mockDb.reload().clients.find(item => item.id === 'c1')).toEqual(savedProfile)
})

it('allows overlapping purchases with independent Trainers and credits while rejecting actual booking conflicts', async () => {
  vi.setSystemTime(new Date('2026-09-09T04:00:00Z'))
  const initial = client()
  const first = await renew(), existing = first.additionalPackages[0]
  const saved = mockDb.read()
  await expect(renew(draft({ requestId: 'conflicting-slot' }))).rejects.toThrow('conflicts')
  expect(mockDb.read()).toEqual(saved)
  const result = await renew(draft({ requestId: 'parallel-purchase', trainerId: 't2',
    clientPreferences: [{ id: 'parallel', days: ['Monday'], from: '19:00', to: '20:00' }],
    fixedWeeklySchedule: [{ id: 'parallel', day: 'Monday', from: '19:00', to: '20:00' }] }))
  expect(result.package).toEqual(initial.package)
  expect(result.additionalPackages).toHaveLength(2)
  const parallel = result.additionalPackages.find(item => item.id !== existing.id)
  expect(parallel).toMatchObject({ startDate: existing.startDate, endDate: existing.endDate, trainerId: 't2', used: 0, total: 12 })
  expect(result.additionalPackages.find(item => item.id === existing.id)).toEqual(existing)
  const sessions = mockDb.reload().sessions
  expect(sessions.filter(item => item.packageId === parallel.id)).toHaveLength(12)
  expect(sessions.filter(item => item.packageId === parallel.id).every(item => item.trainerId === 't2' && item.from === '19:00')).toBe(true)
  expect(new Set(sessions.map(item => item.id)).size).toBe(sessions.length)
  const assigned = mockDb.read().users.find(item => item.id === 'u-marcus')
  localStorage.setItem(MOCK_SESSION_KEY, JSON.stringify({ userId: assigned.id, expiresAt: Date.now() + 3600000 }))
  const action = { id: 'other-package', kind: 'pdf_export', packageId: parallel.id }
  await expect(clientService.recordProgressReportAction('c1', action, assigned)).rejects.toThrow('Report package not found')
})

it('keeps both package assignments unchanged across Singapore midnight', async () => {
  const { visibleClientsForUser } = await import('../app/status.js')
  vi.setSystemTime(new Date('2026-09-09T04:00:00Z'))
  const original = client(), trainer = mockDb.read().trainers.find(item => item.id !== original.trainerId && item.status === 'active' && item.availability.Monday?.length)
  const [from, to] = trainer.availability.Monday[0]
  await renew(draft({ trainerId: trainer.id, clientPreferences: [{ id: 'next', days: ['Monday'], from, to }], fixedWeeklySchedule: [{ id: 'next', day: 'Monday', from, to }] }))
  const queued = client().additionalPackages[0]
  vi.setSystemTime(new Date('2027-01-03T15:59:00Z'))
  mockDb.reload()
  expect(client().package).toEqual(original.package)
  vi.setSystemTime(new Date('2027-01-03T16:00:00Z'))
  const db = mockDb.reload()
  expect(client().package).toEqual(original.package)
  expect(client().packageHistory).toEqual(original.packageHistory)
  expect(client().trainerId).toBe(original.trainerId)
  expect(client().fixedWeeklySchedule).toEqual(original.fixedWeeklySchedule)
  expect(client().additionalPackages).toEqual([queued])
  for (const trainerId of [original.trainerId, trainer.id]) expect(visibleClientsForUser({ role: 'trainer', trainerId }, db.clients, db.sessions).some(item => item.id === 'c1')).toBe(true)
  expect(mockDb.reload()).toEqual(db)
})

it('reactivation restores automatically frozen sessions while preserving separate deactivation and deletion evidence', async () => {
  vi.setSystemTime(new Date('2026-09-09T04:00:00Z'))
  await renew()
  const futureId = client().additionalPackages[0].id
  await clientService.deactivatePackage('c1', { packageId: futureId, deleteUpcomingSessions: true }, owner())
  const future = structuredClone(client().additionalPackages[0])
  await clientService.deactivate('c1', owner())
  const sessions = mockDb.read().sessions
  await clientService.reactivate('c1', owner())
  expect(client().package.status).toBe('active')
  expect(client().additionalPackages[0]).toEqual(future)
  expect(client().package.statusHistory.map(item => item.reason)).toEqual(['client', 'client_reactivated'])
  expect(mockDb.read().sessions).toEqual(sessions)
  const { sessionIsInactive } = await import('../app/clientPackages.js')
  expect(sessions.filter(item => item.clientId === 'c1' && item.packageId === client().package.id).every(item => !sessionIsInactive(client(), item))).toBe(true)
  vi.setSystemTime(new Date('2027-01-05T04:00:00Z'))
  mockDb.reload()
  expect(client().package.id).not.toBe(futureId)
})

it('repairs identifiable legacy reactivations without enabling separately deactivated packages', async () => {
  vi.setSystemTime(new Date('2026-09-09T04:00:00Z'))
  const db = mockDb.read(), target = db.clients[0], at = '2026-09-08T04:00:00.000Z'
  Object.assign(target.package, { status: 'inactive', deactivatedAt: at, deactivatedBy: owner() })
  Object.assign(target.packageHistory[0], { status: 'inactive', deactivatedAt: '2026-09-01T04:00:00.000Z' })
  db.messages.push({ id: 'client-off-legacy', clientId: target.id, kind: 'client_status', createdAt: at },
    { id: 'client-on-legacy', clientId: target.id, kind: 'client_status', createdAt: '2026-09-08T05:00:00.000Z' })
  localStorage.setItem('fitfinity-m2-demo-db-v4', JSON.stringify(db))
  mockDb.reload()
  expect(client().package.status).toBe('active')
  expect(client().package.statusHistory.at(-1)).toMatchObject({ reason: 'client_reactivated', at: '2026-09-08T05:00:00.000Z' })
  expect(client().packageHistory[0].status).toBe('inactive')
  expect(mockDb.reload().clients[0]).toEqual(client())
})

it('repairs missing historical trainer evidence without moving purchases or profile assignment', async () => {
  vi.setSystemTime(new Date('2026-09-09T04:00:00Z'))
  await renew()
  const db = mockDb.read(), target = db.clients[0], original = structuredClone(target.package)
  target.packageHistory.unshift(target.package)
  target.package = target.additionalPackages[0]
  target.additionalPackages = []
  target.trainerId = 't2'
  delete target.packageHistory[0].trainerId
  delete target.packageHistory[0].fixedWeeklySchedule
  localStorage.setItem('fitfinity-m2-demo-db-v4', JSON.stringify(db))
  mockDb.reload()
  expect(client().package.id).toBe(target.package.id)
  expect(client().trainerId).toBe('t2')
  expect(client().additionalPackages).toEqual([])
  expect(client().packageHistory.find(item => item.id === original.id).trainerId).toBe(original.trainerId)
  expect(mockDb.read().sessions).toEqual(db.sessions)
})

it('keeps client visibility from saved session assignment even when current assignment changes and client is inactive', async () => {
  const { visibleClientsForUser } = await import('../app/status.js')
  const db = mockDb.read(), target = db.clients[0]
  target.trainerId = 't2'; target.package.trainerId = 't2'; target.status = 'inactive'
  target.packageHistory = []
  expect(visibleClientsForUser({ role: 'trainer', trainerId: 't1' }, [target], db.sessions)).toEqual([target])
  expect(visibleClientsForUser({ role: 'trainer', trainerId: 'unassigned' }, [target], db.sessions)).toEqual([])
})

it('renames clients and trainer accounts without changing IDs, bookings or historical signatures and enforces ownership', async () => {
  const before = mockDb.read()
  localStorage.setItem(MOCK_SESSION_KEY, JSON.stringify({ userId: 'u-owner', expiresAt: Date.now() + 3600000 }))
  await mockPortalAdapter.invoke({ service: 'clientService', operation: 'update', input: { id: 'c1', patch: { name: ' Amanda Updated ' } } })
  await mockPortalAdapter.invoke({ service: 'trainerService', operation: 'update', input: { id: 't1', patch: { name: ' Marcus Updated ' } } })
  expect(client().name).toBe('Amanda Updated')
  expect(mockDb.read().trainers.find(item => item.id === 't1').name).toBe('Marcus Updated')
  expect(mockDb.read().users.find(item => item.id === 'u-marcus').name).toBe('Marcus Updated')
  expect(mockDb.read().sessions).toEqual(before.sessions)
  for (const [domain, id] of [['clientService', 'c1'], ['trainerService', 't1']]) await expect(mockPortalAdapter.invoke({ service: domain, operation: 'update', input: { id, patch: { name: ' ' } } })).rejects.toThrow('name')
  localStorage.setItem(MOCK_SESSION_KEY, JSON.stringify({ userId: 'u-marcus', expiresAt: Date.now() + 3600000 }))
  await expect(mockPortalAdapter.invoke({ service: 'clientService', operation: 'update', input: { id: 'c1', patch: { name: 'Changed' } } })).rejects.toThrow('owner')
  await expect(mockPortalAdapter.invoke({ service: 'trainerService', operation: 'update', input: { id: 't1', patch: { name: 'Changed' } } })).rejects.toThrow('owner')
  mockDb.mutate(db => {
    db.trainers.find(item => item.id === 't1').approvalNeeded.addClient = true
    const assigned = db.clients.find(item => item.id === 'c1')
    assigned.remarks = 'Preserve the coaching record'
    assigned.healthNotes = 'Existing limitation'
  })
  const edit = patch => mockPortalAdapter.invoke({ service: 'clientService', operation: 'update', input: { id: 'c1', patch } })
  await expect(edit({ name: 'Changed', remarks: 'Overwrite' })).rejects.toThrow('coaching notes')
  await edit({ name: 'Amanda Corrected', remarks: '' })
  expect(mockDb.reload().clients.find(item => item.id === 'c1')).toMatchObject({
    name: 'Amanda Corrected', remarks: 'Preserve the coaching record', healthNotes: 'Existing limitation',
  })
  expect(mockDb.read().sessions).toEqual(before.sessions)
  expect((await mockPortalAdapter.load()).user.name).toBe('Marcus Updated')
})

it('keeps reactivation atomic when storage fails and includes actionable package handling in deactivation Messages', async () => {
  await clientService.deactivate('c1', owner())
  const before = mockDb.read()
  const message = before.messages.findLast(item => item.clientId === 'c1' && item.recipientRole === 'owner')
  expect(message.body).toContain('Package tab')
  expect(message.body).toContain('undone from their Message within 24 hours')
  vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => { throw new Error('Storage full') })
  await expect(clientService.reactivate('c1', owner())).rejects.toThrow('Storage full')
  expect(mockDb.read()).toEqual(before)
  await clientService.reactivate('c1', owner())
  expect(client().package.status).toBe('active')
  await expect(clientService.reactivate('c1', before.users.find(item => item.role === 'trainer'))).rejects.toThrow('owner')
})

it('changes current weekly times without altering a separately scheduled additional package', async () => {
  vi.setSystemTime(new Date('2026-09-09T04:00:00Z'))
  mockDb.mutate(db => { db.sessions = db.sessions.filter(item => item.clientId === 'c1') })
  await renew()
  const before = mockDb.read(), futureId = client().additionalPackages[0].id
  const slots = client().fixedWeeklySchedule.map(item => ({ ...item, from: '19:00', to: '20:15' }))
  await clientService.saveFixedWeeklySchedule('c1', slots, owner())
  expect(mockDb.read().sessions.filter(item => item.packageId === futureId)).toEqual(before.sessions.filter(item => item.packageId === futureId))
  expect(client().additionalPackages).toEqual(before.clients[0].additionalPackages)
  expect(mockDb.read().sessions.filter(item => item.packageId === client().package.id && item.date > '2026-09-09' && item.status !== 'completed').every(item => item.from === '19:00' && item.to === '20:15')).toBe(true)
})

it('defaults Add Package to the first future saved weekly slot independently of other purchase validity', () => {
  const db = mockDb.read(), source = client()
  const make = (input, today = '2026-09-09') => packageDraftForClient(input, db.sessions, db.packages, today)
  expect(make(source)).toMatchObject({ minimumStartDate: '2026-09-10', startDate: '2026-09-14' })
  const twice = { ...source, fixedWeeklySchedule: [{ id: 'wed', day: 'Wednesday', from: '18:00', to: '19:00' }, { id: 'sat', day: 'Saturday', from: '10:00', to: '11:00' }] }
  expect(make(twice).startDate).toBe('2026-09-12')
  expect(make(twice, '2027-01-02').startDate).toBe('2027-01-06')
  const queued = { ...source, additionalPackages: [{ ...source.package, id: 'next', endDate: '2027-02-01' }] }
  expect(make(queued)).toMatchObject({ minimumStartDate: '2026-09-10', startDate: '2026-09-14' })
  expect(make({ ...queued, additionalPackages: [{ ...queued.additionalPackages[0], status: 'inactive' }] }).startDate).toBe('2026-09-14')
  // A server-reviewed Monday minimum is already tomorrow, not a date to increment again.
  expect(packageDraftForClient(source, db.sessions, db.packages, '2026-09-13', '2026-09-14'))
    .toMatchObject({ minimumStartDate: '2026-09-14', startDate: '2026-09-14' })
})

it('preserves future bookings on a separate active purchase held in legacy history during a weekly edit', async () => {
  vi.setSystemTime(new Date('2026-09-09T04:00:00Z'))
  mockDb.mutate(db => { db.sessions = db.sessions.filter(item => item.clientId === 'c1') })
  await renew()
  const purchase = addedPurchase().id
  mockDb.mutate(db => {
    const target = db.clients.find(c => c.id === 'c1')
    const bought = target.additionalPackages.pop()
    target.packageHistory = [...(target.packageHistory ?? []), { ...bought, status: 'active' }]
  })
  const before = mockDb.read()
  const slots = client().fixedWeeklySchedule.map(item => ({ ...item, from: '19:00', to: '20:15' }))
  await clientService.saveFixedWeeklySchedule('c1', slots, owner())
  const sessions = db => db.sessions.filter(item => item.packageId === purchase)
  expect(sessions(before)).toHaveLength(12)
  expect(sessions(mockDb.reload())).toEqual(sessions(before))
  expect(client().fixedWeeklySchedule).toEqual(slots)
})

it('uses the second assigned Trainer’s own package for coaching edits and renewal, preserving the first', async () => {
  const trainer = mockDb.read().users.find(item => item.trainerId === 't3')
  localStorage.setItem(MOCK_SESSION_KEY, JSON.stringify({ userId: trainer.id, expiresAt: Date.now() + 3600000 }))
  const slots = [{ id: 'own-slot', day: 'Wednesday', from: '10:00', to: '11:00' }]
  mockDb.mutate(db => {
    const coach = db.trainers.find(item => item.id === trainer.trainerId)
    coach.approvalNeeded.managePackages = true
    coach.availability.Wednesday = [['09:00', '12:00']]
    const row = db.clients.find(item => item.id === 'c1')
    row.additionalPackages = [{ ...row.package, id: 'own', trainerId: trainer.trainerId, status: 'active',
      startDate: '2027-04-01', endDate: '2027-09-27', used: 0, total: 24, templateId: 'package-24',
      validityDays: 180, sessionsPerWeek: 1, fixedWeeklySchedule: slots, clientPreferences: [] }]
  })
  const initial = client()
  const invoke = (operation, input) => mockPortalAdapter.invoke({ service: 'clientService', operation, input: { id: 'c1', ...input } })
  await invoke('update', { patch: { remarks: 'Updated by second trainer' } })
  expect(client().remarks).toBe('Updated by second trainer')
  const draft = packageDraftForClient(renewalSource(client(), trainer), [], mockDb.read().packages, '2027-09-27')
  expect(draft).toMatchObject({ trainerId: trainer.trainerId, packageId: 'package-24', expectedPackageId: 'own',
    fixedWeeklySchedule: slots, startDate: '2027-09-29' })
  await invoke('renewPackage', { draft: { ...draft, packageVersion: 1 } })
  expect(client().package).toEqual(initial.package)
  expect(client().additionalPackages).toHaveLength(2)
  expect(addedPurchase()).toMatchObject({ trainerId: trainer.trainerId, total: 24, fixedWeeklySchedule: slots })
})
