import { prepareSessionSignatures } from '../test/sessionSignatures.js'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { mockDb } from './mockDb.js'
import { sessionService } from './sessionService.js'
import { packageService } from './packageService.js'
import { clientService } from './clientService.js'
import { mockPortalAdapter } from './mockPortalAdapter.js'
import { MOCK_SESSION_KEY } from './authService.js'
import { signatureFixture } from '../test/fixtures/signature.js'

const acknowledgementActor = () => mockDb.read().users.find(user => user.role === 'owner')

const signature = { method: 'signature', signerName: 'Amanda Lim', signature: signatureFixture }
const client = () => mockDb.read().clients.find(item => item.id === 'c1')
const points = () => client().strengthProgress.flatMap(item => item.points).filter(point => point.sessionId === 's1')
beforeEach(() => {
  localStorage.clear(); mockDb.reset()
  mockDb.mutate(db => { db.sessions.find(item => item.id === 's1').date = '2026-09-02' })
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-09-01T15:59:59Z'))
})
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

it('rejects future signature, no-show and WhatsApp calls without changing sessions, credits or messages', async () => {
  const before = mockDb.read()
  await expect(sessionService.acknowledge('s1', signature, acknowledgementActor())).rejects.toThrow('start date')
  await expect(sessionService.acknowledge('s1', { method: 'late_no_show' }, acknowledgementActor())).rejects.toThrow('start date')
  await expect(sessionService.markWhatsAppOpened('s1', mockDb.read().users.find(user => user.role === 'owner'))).rejects.toThrow('start date')
  expect(mockDb.read()).toEqual(before)
})

it('keeps WhatsApp date-based and opens signing at the scheduled Singapore start', async () => {
  vi.setSystemTime(new Date('2026-09-01T16:00:00Z'))
  mockDb.mutate(db => { db.settings.timeZone = 'UTC' })
  await expect(sessionService.markWhatsAppOpened('s1', mockDb.read().users.find(user => user.role === 'owner'))).rejects.toThrow('start date')
  mockDb.mutate(db => { db.settings.timeZone = 'Asia/Singapore' })
  await sessionService.markWhatsAppOpened('s1', mockDb.read().users.find(user => user.role === 'owner'))
  vi.setSystemTime(new Date('2026-09-02T09:59:59Z'))
  await expect(prepareSessionSignatures('s1', signature)).rejects.toThrow('18:00')
  vi.setSystemTime(new Date('2026-09-02T10:00:00Z'))
  await prepareSessionSignatures('s1', signature);
  await sessionService.acknowledge('s1', signature, acknowledgementActor())
  expect(mockDb.read().sessions.find(item => item.id === 's1')).toMatchObject({ status: 'completed', whatsappOpenCount: 1 })
})

it('updates progress from a signed numeric plan, remains idempotent and corrects measured loads', async () => {
  vi.setSystemTime(new Date('2026-09-02T10:00:00Z'))
  await sessionService.saveExercisePlan('s1', [
    { id: 'squat', name: 'Test Squat', weight: '27.5 kg', reps: '8', rounds: '3' },
    { id: 'unknown', name: 'Test Carry', weight: 'light', reps: '8', rounds: '3' },
  ], mockDb.read().users.find(user => user.role === 'owner'))
  await prepareSessionSignatures('s1', signature);
  await sessionService.acknowledge('s1', signature, acknowledgementActor())
  await prepareSessionSignatures('s1', signature);
  await sessionService.acknowledge('s1', signature, acknowledgementActor())
  mockDb.reload()
  expect(points()).toHaveLength(1)
  expect(points()[0]).toMatchObject({ load: 27.5, reps: 8, sets: 3 })
  await sessionService.saveOutcome('s1', { durationMinutes: 55, exerciseResults: [{ id: 'squat', name: 'Test Squat', loadKg: 30, reps: 6, sets: 2 }] }, mockDb.read().users.find(user => user.role === 'owner'))
  expect(points()).toHaveLength(1)
  expect(points()[0]).toMatchObject({ load: 30, reps: 6, sets: 2 })
  expect(mockDb.read().packageCreditTransactions.filter(item => item.sessionId === 's1')).toHaveLength(1)
})

it('uses recorded results before planned loads when correcting a no-show and preserves its single debit', async () => {
  vi.setSystemTime(new Date('2026-09-02T10:00:00Z'))
  await sessionService.saveExercisePlan('s1', [{ id: 'row', name: 'Test Row', weight: '50 kg', reps: '8', rounds: '3' }], mockDb.read().users.find(user => user.role === 'owner'))
  await sessionService.saveOutcome('s1', { durationMinutes: 55, exerciseResults: [{ id: 'row', name: 'Test Row', loadKg: 35, reps: 8, sets: 2 }] }, mockDb.read().users.find(user => user.role === 'owner'))
  await prepareSessionSignatures('s1', { method: 'late_no_show' });
  await sessionService.acknowledge('s1', { method: 'late_no_show' }, acknowledgementActor())
  expect(points()).toEqual([])
  await prepareSessionSignatures('s1', signature);
  await sessionService.acknowledge('s1', signature, acknowledgementActor())
  expect(points()).toHaveLength(1)
  expect(points()[0].load).toBe(35)
  expect(mockDb.read().packageCreditTransactions.filter(item => item.sessionId === 's1')).toHaveLength(1)
})

it('refreshes session-linked remuneration for both roles after no-show completion, correction and reload', async () => {
  vi.setSystemTime(new Date('2026-09-02T10:00:00Z'))
  localStorage.setItem(MOCK_SESSION_KEY, JSON.stringify({ userId: 'u-owner', expiresAt: Date.now() + 3600000 }))
  mockDb.mutate(db => {
    db.sessions = db.sessions.filter(session => ['s1', 's2', 's3'].includes(session.id))
    const session = db.sessions.find(item => item.id === 's1')
    session.outcome = null; session.whatsappOpenedAt = null
    db.sessions.push({ ...session, id: 'future-pay', date: '2026-11-20' })
  })
  const current = snapshot => snapshot.data.remunerationViews.find(view => view.isCurrent)
  const pay = snapshot => current(snapshot).trainers.find(record => record.trainerId === 't1')
  const before = await mockPortalAdapter.load(), used = client().package.used
  expect(current(before).key).toBe('2026-09')
  expect(pay(before)).toMatchObject({ sessions: 0, totalSessions: 2, amountCents: 0, status: 'In progress' })
  const complete = acknowledgement => mockPortalAdapter.invoke({ service: 'sessionService', operation: 'acknowledge', input: { sessionId: 's1', acknowledgement } })
  await prepareSessionSignatures('s1')
  await complete({ method: 'late_no_show' })
  const completed = await mockPortalAdapter.load()
  expect(pay(completed)).toMatchObject({ sessions: 1, totalSessions: 2, amountCents: 8000, minutes: 0 })
  expect(pay(completed).rows.find(row => row.sessionId === 's1')).toMatchObject({ clientId: 'c1', date: '2026-09-02', amountCents: 8000 })
  await prepareSessionSignatures('s1', signature)
  await complete(signature)
  await complete(signature)
  const corrected = await mockPortalAdapter.load()
  expect(pay(corrected)).toMatchObject({ sessions: 1, amountCents: 8000, minutes: 60 })
  expect(corrected.data.sessions.find(session => session.id === 's1')).toMatchObject({ status: 'completed', outcome: null, whatsappOpenedAt: null })
  expect(corrected.data.packageCreditTransactions.filter(item => item.sessionId === 's1')).toHaveLength(1)
  expect(client().package.used).toBe(used + 1)
  await mockPortalAdapter.session({ operation: 'switchDemoIdentity', input: { userId: 'u-marcus' } })
  const trainerView = await mockPortalAdapter.load()
  expect(current(trainerView).trainers).toHaveLength(1)
  expect(pay(trainerView)).toEqual(pay(corrected))
  expect(trainerView.data.remunerationViews.every(view => view.trainers.every(record => record.trainerId === 't1'))).toBe(true)
})

it('rebuilds older signed sessions in the snapshot without duplicating previously derived points', async () => {
  localStorage.setItem(MOCK_SESSION_KEY, JSON.stringify({ userId: 'u-owner', expiresAt: Date.now() + 3600000 }))
  mockDb.mutate(db => {
    const session = db.sessions.find(item => item.id === 's1')
    Object.assign(session, { status: 'completed', acknowledgement: signature, exercisePlan: [{ id: 'legacy', name: 'Legacy Row', weight: '40 kg', reps: '8', rounds: '3' }] })
    const person = db.clients.find(item => item.id === 'c1')
    delete person.progressBaseline
    person.strengthProgress = [{ id: 'legacy-row', name: 'Legacy Row', points: [{ id: 'old', sessionId: 's1', date: session.date, load: 40 }] }]
  })
  const before = mockDb.read()
  for (let i = 0; i < 2; i++) {
    const snapshot = await mockPortalAdapter.load()
    expect(snapshot.data.clients.find(item => item.id === 'c1').strengthProgress.find(item => item.name === 'Legacy Row').points).toHaveLength(1)
  }
  expect(mockDb.read()).toEqual(before)
})

it('accepts arbitrary whole session counts and keeps each created client package and schedule consistent', async () => {
  const owner = mockDb.read().users.find(user => user.role === 'owner')
  for (const total of [1, 18, 365]) {
    mockDb.reset() // Independent package-size examples use a free calendar period.
    const definition = await packageService.save({ draft: { name: `Custom ${total}`, total: String(total) } }, owner)
    expect(definition).toMatchObject({ total, validityDays: Math.ceil(total * 90 / 12) })
    const created = await clientService.create({
      type: 'Individual', people: [{ name: `Custom ${total} client`, phone: { countryCode: '+65', number: '91234567' }, email: 'client@example.com', birthday: '1990-01-02', gender: 'Female', emergencyContact: { name: 'Emergency Contact', relationship: 'Spouse', countryCode: '+65', number: '98765432' } }], startDate: '2027-06-07', trainerId: 't1',
      sessionsPerWeek: 1, packageId: definition.id, packageVersion: definition.version,
      clientPreferences: [{ days: ['Monday'], from: '18:00', to: '19:00' }],
      fixedWeeklySchedule: [{ day: 'Monday', from: '18:00', to: '19:00' }],
    }, mockDb.read().users.find(user => user.role === 'owner'))
    const sessions = mockDb.read().sessions.filter(item => item.clientId === created.id)
    const notice = mockDb.read().messages.find(item => item.clientId === created.id && item.kind === 'client_assignment')
    expect(notice).toMatchObject({
      title: `New client and package · Custom ${total} client`,
      recipientTrainerId: 't1',
      body: `${total} session${total === 1 ? '' : 's'} · ${definition.validityDays} days\n07/06/2027 – ${created.package.endDate.split('-').reverse().join('/')}\nAdded by ${owner.name} (Owner)`,
    })
    expect(sessions).toHaveLength(total)
    expect(sessions.every(item => item.date <= created.package.endDate)).toBe(true)
  }
})

it('rejects blank, fractional, signed, exponential and out-of-range package counts atomically', async () => {
  const owner = mockDb.read().users.find(user => user.role === 'owner'), before = mockDb.read()
  for (const total of ['', ' ', 0, -1, 366, 1.5, '12.0', '1e2', '+12', 'abc', null, true]) {
    await expect(packageService.save({ draft: { name: 'Invalid count', total } }, owner)).rejects.toThrow('whole number')
  }
  expect(mockDb.read()).toEqual(before)
})


it('records report actions with the authenticated staff and service timestamp, scoped to the client', async () => {
  localStorage.setItem(MOCK_SESSION_KEY, JSON.stringify({ userId: 'u-marcus', expiresAt: Date.now() + 3600000 }))
  const owner = mockDb.read().users.find(user => user.role === 'owner')
  const event = await mockPortalAdapter.invoke({ service: 'clientService', operation: 'recordProgressReportAction', input: { id: 'c1', action: { id: 'report-one', kind: 'pdf_export', at: '2000-01-01', by: owner } } })
  expect(event).toEqual({ id: 'report-one', clientId: 'c1', packageId: 'client-package-c1', kind: 'pdf_export', at: '2026-09-01T15:59:59.000Z', by: { id: 'u-marcus', name: 'Marcus Tan' } })
  vi.setSystemTime(new Date('2026-09-03T04:00:00Z'))
  await clientService.recordProgressReportAction('c1', { id: 'report-two', kind: 'whatsapp_opened' }, owner)
  vi.setSystemTime(new Date('2026-09-03T04:00:01Z'))
  await clientService.recordProgressReportAction('c1', { id: 'report-share', kind: 'pdf_share_opened' }, owner)
  await clientService.recordProgressReportAction('c2', { id: 'report-other', kind: 'pdf_export' }, owner)
  mockDb.reload()
  const rows = await clientService.progressReportHistory('c1', owner)
  expect(rows.map(row => row.id)).toEqual(['report-share', 'report-two', 'report-one'])
  expect(rows[0]).toMatchObject({ kind: 'pdf_share_opened', at: '2026-09-03T04:00:01.000Z', by: { id: owner.id, name: owner.name } })
  expect(rows[2]).toEqual(event)
})

it('retries the same action without duplicate history or messages and rejects ID reuse', async () => {
  const owner = mockDb.read().users.find(user => user.role === 'owner')
  const action = { id: 'report-repeat', kind: 'pdf_export' }
  await clientService.recordProgressReportAction('c1', action, owner)
  const before = mockDb.read()
  vi.setSystemTime(new Date('2026-09-03T04:00:00Z'))
  await clientService.recordProgressReportAction('c1', action, owner)
  expect(mockDb.read()).toEqual(before)
  await expect(clientService.recordProgressReportAction('c1', { ...action, kind: 'whatsapp_opened' }, owner)).rejects.toThrow('already been used')
  expect(mockDb.read()).toEqual(before)
})

it('blocks report recording for another trainer or an unavailable client and validates action types', async () => {
  const db = mockDb.read(), owner = db.users.find(user => user.role === 'owner')
  const other = db.users.find(user => user.role === 'trainer' && user.trainerId !== 't1')
  await expect(clientService.recordProgressReportAction('c1', { id: 'report-unauthorized', kind: 'pdf_export' }, other)).rejects.toThrow('unavailable')
  await expect(clientService.recordProgressReportAction('missing', { id: 'report-missing', kind: 'pdf_export' }, owner)).rejects.toThrow('unavailable')
  for (const kind of ['sent', 'renewed', '__proto__']) {
    await expect(clientService.recordProgressReportAction('c1', { id: 'report-invalid', kind }, owner)).rejects.toThrow('valid progress report action')
  }
  await expect(clientService.recordProgressReportAction('c1', { id: 'report-new-csv', kind: 'csv_export' }, owner)).rejects.toThrow('PDF')
  expect(mockDb.read()).toEqual(db)
})

it('keeps report history and messages unchanged if storage fails and permits one successful retry', async () => {
  const owner = mockDb.read().users.find(user => user.role === 'owner'), before = mockDb.read()
  const action = { id: 'report-storage', kind: 'pdf_export' }
  const storage = vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => { throw new Error('Storage full') })
  await expect(clientService.recordProgressReportAction('c1', action, owner)).rejects.toThrow('Storage full')
  expect(mockDb.read()).toEqual(before)
  storage.mockRestore()
  await clientService.recordProgressReportAction('c1', action, owner)
  expect((await clientService.progressReportHistory('c1', owner))).toHaveLength(1)
  expect(mockDb.read().messages).toEqual(before.messages)
})

it('exposes report history only through the owner operation and ignores a forged owner argument', async () => {
  const owner = mockDb.read().users.find(user => user.role === 'owner')
  await clientService.recordProgressReportAction('c1', { id: 'report-private', kind: 'pdf_export' }, owner)
  localStorage.setItem(MOCK_SESSION_KEY, JSON.stringify({ userId: 'u-marcus', expiresAt: Date.now() + 3600000 }))
  await expect(mockPortalAdapter.invoke({ service: 'clientService', operation: 'progressReportHistory', input: { id: 'c1' } })).rejects.toThrow('owner')
  expect((await mockPortalAdapter.load()).data).not.toHaveProperty('progressReportEvents')
  localStorage.setItem(MOCK_SESSION_KEY, JSON.stringify({ userId: 'u-owner', expiresAt: Date.now() + 3600000 }))
  expect(await mockPortalAdapter.invoke({ service: 'clientService', operation: 'progressReportHistory', input: { id: 'c1' } })).toHaveLength(1)
})

it('does not invent report activity from legacy renewal records or expose another client history', async () => {
  const owner = mockDb.read().users.find(user => user.role === 'owner')
  mockDb.mutate(db => { db.clients.find(item => item.id === 'c1').renewalTracking = { status: 'progress_report_sent', history: [{ at: '2026-09-01T04:00:00Z' }] } })
  expect(await clientService.progressReportHistory('c1', owner)).toEqual([])
  await clientService.recordProgressReportAction('c2', { id: 'report-other-client', kind: 'pdf_export' }, owner)
  expect(await clientService.progressReportHistory('c1', owner)).toEqual([])
  expect(mockDb.read().clients.find(item => item.id === 'c1').renewalTracking.status).toBe('progress_report_sent')
  const legacy = { id: 'report-legacy-csv', clientId: 'c1', kind: 'csv_export', at: '2026-08-01T04:00:00.000Z', by: { id: owner.id, name: owner.name } }
  mockDb.mutate(db => { db.progressReportEvents.push(legacy) })
  expect(await clientService.progressReportHistory('c1', owner)).toEqual([legacy])
  expect(await clientService.recordProgressReportAction('c1', { id: legacy.id, kind: legacy.kind }, owner)).toEqual(legacy)
  expect(await clientService.progressReportHistory('c1', owner)).toEqual([legacy])
})

it('sends one Owner message for a Trainer-created client awaiting a package', async () => {
  mockDb.mutate(db => { db.trainers.find(t => t.id === 't1').approvalNeeded.addClient = true })
  const actor = mockDb.read().users.find(user => user.trainerId === 't1')
  const created = await clientService.create({
    pendingOnly: true, trainerId: 't1', type: 'Individual',
    people: [{ name: 'New intake', birthday: '1990-01-02', gender: 'Female', phone: { countryCode: '+65', number: '91234567' },
      emergencyContact: { name: 'Emergency Contact', relationship: 'Spouse', countryCode: '+65', number: '98765432' } }],
  }, actor)
  const notices = mockDb.read().messages.filter(m => m.clientId === created.id)
  expect(notices).toHaveLength(1)
  expect(notices[0]).toMatchObject({ recipientRole: 'owner', kind: 'client_created',
    title: 'New client · New intake', body: `Package pending\nCreated by ${actor.name} (Trainer)` })
  expect(notices[0].readBy).toEqual({ [actor.id]: { readAt: notices[0].createdAt } })
})
