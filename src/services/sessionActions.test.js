import { clientProgressExercises, progressSessionSummary } from '../app/progress.js'
import { historicalSchedule } from '../test/historicalSchedule.js'
import { messageVisibleTo } from '../app/messageInbox.js'
import { prepareSessionSignatures } from '../test/sessionSignatures.js'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import * as database from './mockDb.js'
import * as media from './exerciseVideoStore.js'
import { mockPortalAdapter } from './mockPortalAdapter.js'
import { createPortalServices } from './portalService.js'
import { MOCK_SESSION_KEY } from './authService.js'
import { signatureFixture } from '../test/fixtures/signature.js'
import { hasSessionDebit } from '../app/sessionRules.js'
import { flushExerciseVideoDeletions } from './exerciseVideoRetention.js'

const { mockDb } = database
const api = createPortalServices(mockPortalAdapter)
const baseTime = Date.parse('2026-10-03T02:00:00Z')
const day = 86400000
const signed = { method: 'signature', signerName: 'Amanda', signature: signatureFixture }
const login = (id = 'u-owner') => localStorage.setItem(MOCK_SESSION_KEY, JSON.stringify({ userId: id, expiresAt: Date.now() + 30 * day }))
const session = (id = 's1') => mockDb.read().sessions.find(item => item.id === id)
const client = () => mockDb.read().clients.find(item => item.id === 'c1')
const latestMessage = () => mockDb.read().messages.at(-1)
const deleteBatch = () => api.clientService.deactivatePackage({ id: 'c1', options: { packageId: client().package.id, deleteUpcomingSessions: true } })
async function expectFinal(message = latestMessage()) {
  const projected = (await api.load()).data.messages.find(row => row.id === message.id)
  const before = mockDb.read()
  expect(projected?.undo ?? null).toBeNull()
  await expect(undo(message)).rejects.toThrow(/unavailable|no recoverable|Only deleted/)
  expect(mockDb.read()).toEqual(before)
}
const undo = message => api.messageService.undo({ id: (message ?? latestMessage()).id })
const defer = () => { let release; const promise = new Promise(resolve => { release = resolve }); return { promise, release } }

const acknowledgementMessage = () => mockDb.read().messages.findLast(item => ['session_completed', 'session_no_show', 'session_corrected'].includes(item.kind))
// Reproduce the stored journal shape from releases that allowed acknowledgement Undo.
function legacyAcknowledgement(before, actorId = 'u-owner') {
  const message = acknowledgementMessage()
  mockDb.mutate(db => {
    db.sessionMutations ??= []
    db.sessionMutations.push({ id: 'legacy-acknowledgement', operation: 'session.acknowledge',
      actor: structuredClone(db.users.find(item => item.id === actorId)), status: 'available',
      committedAt: new Date(baseTime).toISOString(), expiresAt: new Date(baseTime + day).toISOString(),
      sessions: [{ id: 's1', position: 0, before: before.sessions.find(item => item.id === 's1'), after: structuredClone(db.sessions.find(item => item.id === 's1')) }],
      patches: [], proposals: [], requests: [], dependencies: [], messageIds: [message.id],
      debits: db.packageCreditTransactions.filter(item => !before.packageCreditTransactions.some(prior => prior.id === item.id)) })
    db.messages.find(item => item.id === message.id).mutationId = 'legacy-acknowledgement'
  })
  return mockDb.read().messages.find(item => item.id === message.id)
}

function schedule(twice = false) {
  mockDb.mutate(db => {
    const person = db.clients.find(item => item.id === 'c1')
    person.fixedWeeklySchedule = [{ id: 'mon', day: 'Monday', from: '10:00', to: '11:00' }, ...(twice ? [{ id: 'thu', day: 'Thursday', from: '10:00', to: '11:00' }] : [])]
    person.package.fixedWeeklySchedule = structuredClone(person.fixedWeeklySchedule)
    const original = db.sessions[0]
    db.sessions = (twice ? ['2026-10-05', '2026-10-08', '2026-10-12', '2026-10-15'] : ['2026-10-05', '2026-10-12', '2026-10-19']).map((date, index) => ({ ...original,
      id: `s${index + 1}`, date, from: '10:00', to: '11:00', weeklySlotId: twice && index % 2 ? 'thu' : 'mon', sessionNumber: index + 1 }))
  })
}
async function postpone(sessionId = 's1', requestKey = 'postpone-test') {
  const preview = await api.sessionService.previewPostponement({ sessionId })
  return api.sessionService.postpone({ sessionId, expected: preview.expected, requestKey })
}
beforeEach(() => {
  localStorage.clear(); vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(baseTime)
  mockDb.reset('2026-10-03'); vi.spyOn(database, 'delay').mockResolvedValue()
  vi.spyOn(media, 'loadExerciseVideoBlob').mockResolvedValue(new Blob(['original'], { type: 'video/webm' }))
  vi.spyOn(media, 'removeExerciseVideoBlob').mockResolvedValue()
  vi.spyOn(media, 'pruneExerciseVideoBlobs').mockResolvedValue()
  mockDb.mutate(db => {
    db.users.push({ id: 'undo-admin', role: 'admin', status: 'active', name: 'Admin' })
    for (const trainer of db.trainers) { trainer.status = 'active'; trainer.approvalNeeded.availability = false; trainer.approvalNeeded.fixedWeeklySchedule = false; trainer.approvalNeeded.sessionTime = false; trainer.approvalNeeded.trainerReassignment = false }
    const person = db.clients.find(item => item.id === 'c1')
    person.status = 'active'; person.trainerId = 't1'
    Object.assign(person.package, { used: 0, status: 'active', startDate: '2026-09-01', endDate: '2026-12-31' })
    db.sessions = [{ ...db.sessions[0], id: 's1', clientId: 'c1', trainerId: 't1', packageId: person.package.id, date: '2026-10-05', from: '10:00', to: '11:00',
      status: 'planned', exercisePlan: [{ id: 'row', name: 'Row', weight: '20 kg', reps: '10', rounds: '3', rest: '30' }], acknowledgement: null, acknowledgementHistory: [], exerciseResults: undefined }]
    db.messages = []; db.packageCreditTransactions = []; db.remunerationApprovals = []
  })
  schedule(); login()
})
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); localStorage.clear() })

it.each([false, true].flatMap(twice => ['u-owner', 'undo-admin', 'u-marcus'].map(actor => ({ twice, actor }))))('postpones only the selected session ($actor / twice=$twice)', async ({ twice, actor }) => {
  schedule(twice); login(actor)
  const before = mockDb.read()
  expect((await postpone()).outcome).toBe('applied')
  expect(mockDb.read().sessions.map(item => item.date)).toEqual(twice ? [null, '2026-10-08', '2026-10-12', '2026-10-15'] : [null, '2026-10-12', '2026-10-19'])
  expect(mockDb.read().sessions.map(item => item.id)).toEqual(before.sessions.map(item => item.id))
  expect(mockDb.read().sessions.slice(1).map(({ sessionNumber, ...rest }) => rest)).toEqual(before.sessions.slice(1).map(({ sessionNumber, ...rest }) => rest))
  expect(mockDb.read().clients).toEqual(before.clients)
  expect(mockDb.read().packageCreditTransactions).toEqual(before.packageCreditTransactions)
  await expectFinal()
  expect(mockDb.reload().sessions[0].scheduleState).toBe('open')
  expect(client().package.used).toBe(0)
})
it('preserves other bookings and isolates chronological numbering to the current package', async () => {
  mockDb.mutate(db => {
    const person = db.clients.find(item => item.id === 'c1')
    person.additionalPackages = [{ ...person.package, id: 'additional' }]
    db.sessions.push({ ...db.sessions[0], id: 'another-package', packageId: 'additional', date: '2026-11-02' })
  })
  const before = session(), other = session('another-package')
  await postpone('s2')
  expect(session()).toEqual(before); expect(session('another-package')).toEqual(other)
  expect(session('s2')).toMatchObject({ date: null, scheduleState: 'open', sessionNumber: null })
})
it.each(['trainer', 'client'])('rejects scheduling an open session into another %s booking atomically', async subject => {
  mockDb.mutate(db => { db.sessions.push({ ...db.sessions[0], id: 'conflict', clientId: subject === 'client' ? 'c1' : 'c2', trainerId: subject === 'client' ? 't2' : 't1', packageId: subject === 'client' ? 'outside' : db.clients.find(item => item.id === 'c2').package.id, date: '2026-10-26' }) })
  await postpone()
  const open = mockDb.read()
  await expect(api.sessionService.updateDetails({ sessionId: 's1', patch: { date: '2026-10-26', from: '10:00', to: '11:00', trainerId: 't1' } })).rejects.toThrow('conflicts')
  expect(mockDb.read()).toEqual(open)
  await expectFinal()
})
it.each(['completed', 'cancelled', 'started', 'acknowledged', 'inactive client', 'inactive package', 'inactive trainer', 'invalid interval'])('rejects ineligible postponement: %s', async kind => {
  mockDb.mutate(db => {
    const first = db.sessions[0], person = db.clients.find(item => item.id === 'c1')
    if (['completed', 'cancelled'].includes(kind)) first.status = kind
    if (kind === 'started') first.date = '2026-10-03'
    if (kind === 'started') first.from = '08:00'
    if (kind === 'acknowledged') first.acknowledgement = { method: 'late_no_show' }
    if (kind === 'inactive client') person.status = 'inactive'
    if (kind === 'inactive package') person.package.status = 'inactive'
    if (kind === 'inactive trainer') db.trainers.find(item => item.id === 't1').status = 'inactive'
    if (kind === 'invalid interval') first.from = '11:15'
  })
  const before = mockDb.read(); await expect(postpone()).rejects.toThrow(); expect(mockDb.read()).toEqual(before)
})
it('postponement preserves individually rescheduled sessions', async () => {
  mockDb.mutate(db => { Object.assign(db.sessions[1], { date: '2026-10-13', from: '13:00', to: '14:00' }) })
  await postpone()
  expect(mockDb.read().sessions.map(({ date, from, to }) => ({ date, from, to }))).toEqual([
    { date: null, from: null, to: null },
    { date: '2026-10-13', from: '13:00', to: '14:00' },
    { date: '2026-10-19', from: '10:00', to: '11:00' },
  ])
  await expectFinal()
})
it('postponement previews an explicit undated state without writing or needing a free replacement slot', async () => {
  mockDb.mutate(db => { db.sessions.push({ ...db.sessions[0], id: 'conflict', clientId: 'c2', packageId: db.clients[1].package.id, date: '2026-10-26' }) })
  const before = mockDb.read()
  const preview = await api.sessionService.previewPostponement({ sessionId: 's1' })
  expect(preview.changes[0].next).toEqual({ scheduleState: 'open', date: null, from: null, to: null, weeklySlotId: null })
  expect(JSON.parse(preview.expected).version).toBe(4)
  expect(mockDb.read()).toEqual(before)
})
it('rejects a stale preview without moving any of the remaining sessions', async () => {
  const preview = await api.sessionService.previewPostponement({ sessionId: 's1' })
  mockDb.mutate(db => { db.sessions[2].date = '2026-10-20' })
  const before = mockDb.read()
  await expect(api.sessionService.postpone({ sessionId: 's1', expected: preview.expected, requestKey: 'stale' })).rejects.toThrow('changed')
  expect(mockDb.read()).toEqual(before)
})
it('deduplicates postponement retries and rejects reusing a key for different content', async () => {
  const preview = await api.sessionService.previewPostponement({ sessionId: 's1' })
  const input = { sessionId: 's1', expected: preview.expected, requestKey: 'repeat' }
  await api.sessionService.postpone(input)
  const after = mockDb.read()
  await api.sessionService.postpone(input)
  expect(mockDb.read()).toEqual(after)
  await expect(api.sessionService.postpone({ ...input, expected: 'other' })).rejects.toThrow('already been used')
})
async function historicalPostponement() {
  const { expected, changes } = await api.sessionService.previewPostponement({ sessionId: 's1' })
  historicalSchedule('session_postpone', { expected, changes }, 's1')
}

it('preserves a historical postponement through approval without offering Undo', async () => {
  mockDb.mutate(db => { db.trainers[0].approvalNeeded.sessionTime = true })
  const before = mockDb.read().sessions; login('u-marcus')
  await expect(postpone()).rejects.toThrow('Manage Schedules')
  expect(mockDb.read().messages.some(row => row.request?.type === 'session_postpone')).toBe(false)
  await historicalPostponement()
  expect(mockDb.read().sessions).toEqual(before)
  const request = latestMessage()
  await expect(postpone('s1', 'duplicate')).rejects.toThrow('pending')
  login(); await api.requestService.resolve({ id: request.id, decision: 'approved' })
  expect(session()).toMatchObject({ date: null, scheduleState: 'open' })
  await expectFinal()
  expect(mockDb.read().messages.find(item => item.id === request.id).status).toBe('approved')
})
it('pending postponements have no Undo', async () => {
  mockDb.mutate(db => { db.trainers[0].approvalNeeded.sessionTime = true }); login('u-marcus')
  const before = mockDb.read().sessions
  await historicalPostponement(); await expectFinal()
  expect(mockDb.read().sessions).toEqual(before)
  expect(mockDb.read().messages.find(item => item.request?.type === 'session_postpone').status).toBe('pending')
})
it('rechecks changed calendar when a postponement is approved', async () => {
  mockDb.mutate(db => { db.trainers[0].approvalNeeded.sessionTime = true }); login('u-marcus'); await historicalPostponement()
  const request = latestMessage(); login()
  mockDb.mutate(db => { db.sessions[1].date = '2026-10-13' })
  const before = mockDb.read()
  await expect(api.requestService.resolve({ id: request.id, decision: 'approved' })).rejects.toThrow('changed')
  expect(mockDb.read()).toEqual(before)
})
it.each([
  ['saveClientSummary', { summary: 'Changed summary' }],
  ['saveOutcome', { outcome: { trainerComments: 'Changed comments', exerciseResults: [{ id: 'row', name: 'Row', loadKg: 30, reps: 10, sets: 3 }] } }],
])('saves %s without creating a message or Undo', async (operation, input) => {
  const before = mockDb.read()
  await api.sessionService[operation]({ sessionId: 's1', ...input })
  expect(session()).not.toEqual(before.sessions[0])
  expect(mockDb.read().messages).toEqual(before.messages)
  expect(mockDb.read().sessionMutations).toEqual(before.sessionMutations)
})
it.each([
  ['updateDetails', { patch: { date: '2026-10-06', from: '11:00', to: '12:00', trainerId: 't2' } }],
  ['requestTimeChange', { patch: { date: '2026-10-06', from: '11:00', to: '12:00' } }],
])('keeps %s final after opening its message', async (operation, input) => {
  if (operation.startsWith('request')) login('u-marcus')
  const before = session()
  await api.sessionService[operation]({ sessionId: 's1', ...input })
  await expectFinal()
  expect(session()).not.toEqual(before)
})
it.each(['signature', 'late_no_show'])('acknowledgement finality keeps %s completion and its credit permanent for new and old Messages', async method => {
  mockDb.mutate(db => { db.sessions[0].date = '2026-10-03' })
  const before = mockDb.read()
  await prepareSessionSignatures('s1', method === 'signature' ? signed : { method });
  await api.sessionService.acknowledge({ sessionId: 's1', acknowledgement: method === 'signature' ? signed : { method } })
  const message = acknowledgementMessage(), completed = mockDb.read()
  expect(session().status).toBe('completed'); expect(client().package.used).toBe(1)
  expect(completed.sessionMutations?.some(item => item.operation === 'session.acknowledge') ?? false).toBe(false)
  expect((await api.load()).data.messages.find(item => item.id === message.id).undo).toBeUndefined()
  await expect(undo(message)).rejects.toThrow('no recoverable session change')
  expect(mockDb.read()).toEqual(completed)
  const legacy = legacyAcknowledgement(before), stored = mockDb.read()
  expect((await api.load()).data.messages.find(item => item.id === legacy.id).undo).toBeNull()
  await expect(undo(legacy)).rejects.toThrow(/Only deleted|unavailable/)
  expect(mockDb.read()).toEqual(stored)
  expect(hasSessionDebit(stored.packageCreditTransactions, 's1')).toBe(true)
})
it('acknowledgement finality permits no-show-to-signature correction without another credit or a reversible correction', async () => {
  mockDb.mutate(db => { db.sessions[0].date = '2026-10-03' })
  await prepareSessionSignatures('s1', { method: 'late_no_show' });
  await api.sessionService.acknowledge({ sessionId: 's1', acknowledgement: { method: 'late_no_show' } })
  const before = mockDb.read()
  await api.sessionService.acknowledge({ sessionId: 's1', acknowledgement: signed })
  const message = acknowledgementMessage()
  expect((await api.load()).data.messages.find(item => item.id === message.id).undo).toBeUndefined()
  expect(session().acknowledgement.method).toBe('signature'); expect(session().acknowledgementHistory).toHaveLength(2)
  expect(session().acknowledgementHistory[0]).toEqual(before.sessions[0].acknowledgement)
  expect(client().package.used).toBe(1); expect(mockDb.read().packageCreditTransactions).toHaveLength(1)
  const legacy = legacyAcknowledgement(before), stored = mockDb.read()
  expect((await api.load()).data.messages.find(item => item.id === legacy.id).undo).toBeNull()
  await expect(undo(legacy)).rejects.toThrow(/Only deleted|unavailable/)
  await expect(api.sessionService.acknowledge({ sessionId: 's1', acknowledgement: { method: 'late_no_show' } })).rejects.toThrow('permanent')
  expect(mockDb.read()).toEqual(stored)
})
it.each(['u-owner', 'undo-admin', 'u-marcus'])('acknowledgement finality refuses legacy Undo by %s after reload', async actor => {
  mockDb.mutate(db => { db.sessions[0].date = '2026-10-03' }); login('u-marcus')
  const before = mockDb.read()
  await prepareSessionSignatures('s1', signed);
  await api.sessionService.acknowledge({ sessionId: 's1', acknowledgement: signed })
  const legacy = legacyAcknowledgement(before, 'u-marcus')
  login(actor); mockDb.reload()
  const stored = mockDb.read()
  expect((await api.load()).data.messages.find(item => item.id === legacy.id).undo).toBeNull()
  await expect(undo(legacy)).rejects.toThrow(/Only deleted|unavailable/)
  expect(mockDb.read()).toEqual(stored)
})
function moveBooking(date = '2026-10-06') {
  return api.sessionService.updateDetails({ sessionId: 's1', patch: { date, from: '11:00', to: '12:00', trainerId: 't1' } })
}
it.each([-1, 0, 1])('enforces the exact 24-hour boundary (%s ms)', async offset => {
  await deleteBatch()
  const message = latestMessage(); vi.setSystemTime(baseTime + day + offset)
  if (offset < 0) { await undo(message); expect(session().date).toBe('2026-10-05') }
  else { const before = mockDb.read(); await expect(undo(message)).rejects.toThrow('expired'); expect(mockDb.read()).toEqual(before) }
})
it('returns an already committed reversal after expiry without a second write', async () => {
  await deleteBatch()
  const message = latestMessage(), result = await undo(message)
  const before = mockDb.read(); vi.setSystemTime(baseTime + 2 * day)
  expect(await undo(message)).toEqual(result); expect(mockDb.read()).toEqual(before)
})
it('does not reset the expiry when read, reloaded or refreshed across midnight', async () => {
  vi.setSystemTime(Date.parse('2026-10-03T15:59:00Z'))
  await deleteBatch()
  const message = latestMessage(), expiresAt = mockDb.read().sessionMutations.at(-1).expiresAt
  vi.setSystemTime(Date.parse('2026-10-03T16:01:00Z'))
  await api.messageService.markRead({ id: message.id }); mockDb.reload()
  const loaded = await api.load()
  expect(loaded.data.messages.find(item => item.id === message.id).undo.expiresAt).toBe(expiresAt)
  expect(expiresAt).toBe('2026-10-04T15:59:00.000Z')
  expect(loaded.data).not.toHaveProperty('sessionMutations')
})
it('keeps sequential booking changes final', async () => {
  await moveBooking(); const first = latestMessage()
  await moveBooking('2026-10-07')
  await expectFinal(first); await expectFinal()
  expect(session().date).toBe('2026-10-07')
})
it('preserves unrelated session edits and per-user Message read receipts', async () => {
  await moveBooking(); const first = latestMessage()
  await api.messageService.markRead({ id: first.id })
  await api.sessionService.saveClientSummary({ sessionId: 's2', summary: 'Other session' })
  await expectFinal(first)
  expect(session('s2').clientSummary).toBe('Other session')
  expect(mockDb.read().messages.find(item => item.id === first.id).readBy['u-owner']).toBeTruthy()
})
it('blocks restoring a now occupied slot without partial changes', async () => {
  const original = session()
  await deleteBatch(); const message = latestMessage()
  mockDb.mutate(db => { db.sessions.push({ ...original, id: 'occupied', date: '2026-10-05', from: '10:00', to: '11:00', scheduleState: 'scheduled', clientId: 'c2', packageId: db.clients[1].package.id }) })
  const before = mockDb.read(); await expect(undo(message)).rejects.toThrow('conflicts'); expect(mockDb.read()).toEqual(before)
})
it('blocks a reversal affecting an approved pay cycle without altering pay or credits', async () => {
  await deleteBatch()
  const message = latestMessage()
  mockDb.mutate(db => { db.remunerationApprovals = [{ trainerId: 't1', cycle: { key: '2026-10' }, amountCents: 9000 }] })
  const before = mockDb.read(); await expect(undo(message)).rejects.toThrow('approved remuneration'); expect(mockDb.read()).toEqual(before)
})
it.each(['disabled', 'permission revoked', 'replacement login'])('rejects a pending Undo after %s', async reason => {
  login('undo-admin'); await deleteBatch(); const message = latestMessage()
  const waiting = defer(); database.delay.mockImplementationOnce(() => waiting.promise)
  const pending = undo(message)
  await Promise.resolve()
  if (reason === 'disabled') mockDb.mutate(db => { db.users.find(item => item.id === 'undo-admin').status = 'inactive' })
  if (reason === 'permission revoked') mockDb.mutate(db => { db.users.find(item => item.id === 'undo-admin').approvalNeeded = { clientPackages: true } })
  if (reason === 'replacement login') localStorage.setItem(MOCK_SESSION_KEY, JSON.stringify({ userId: 'undo-admin', generation: 'replacement', expiresAt: Date.now() + day }))
  const before = mockDb.read(); waiting.release()
  await expect(pending).rejects.toThrow(/active|unavailable|session changed/); expect(mockDb.read()).toEqual(before)
})
it('rejects another trainer and does not expose a private inverse payload', async () => {
  await deleteBatch(); const message = latestMessage()
  login('u-daniel'); await expect(undo(message)).rejects.toThrow(/unavailable|original trainer/)
  login('undo-admin'); const loaded = await api.load()
  expect(loaded.data).not.toHaveProperty('sessionMutations')
  expect(JSON.stringify(loaded.data.messages.find(item => item.id === message.id).undo)).not.toContain('before')
})
it('does not publish a partial Undo when storage fails and allows an explicit retry', async () => {
  await deleteBatch(); const message = latestMessage(), before = mockDb.read()
  const failure = vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => { throw new Error('Quota') })
  await expect(undo(message)).rejects.toThrow('Quota'); expect(mockDb.read()).toEqual(before)
  failure.mockRestore(); await undo(message); expect(session().date).toBe('2026-10-05')
})
it.each(['saveVideo', 'removeVideo', 'saveClientSummary', 'saveOutcome', 'markWhatsAppOpened'])('refuses legacy %s Undo without rewriting history', async operation => {
  await deleteBatch()
  const message = latestMessage()
  mockDb.mutate(db => { db.sessionMutations.at(-1).operation = 'session.' + operation })
  const before = mockDb.read()
  expect((await api.load()).data.messages.find(item => item.id === message.id).undo).toBeNull()
  await expect(undo(message)).rejects.toThrow('Only deleted upcoming sessions can be restored')
  expect(mockDb.read()).toEqual(before)
})
it('releases removed media without waiting for an Undo window', async () => {
  mockDb.mutate(db => { db.sessions[0].exercisePlan[0] = { id: 'row', name: 'Row', videoAttached: true, video: { id: 'old-video', attachedAt: new Date(baseTime).toISOString(), expiresAt: new Date(baseTime + 7 * day).toISOString() } } })
  const before = mockDb.read()
  await api.sessionService.removeVideo({ sessionId: 's1', exerciseId: 'row' })
  await flushExerciseVideoDeletions()
  expect(media.removeExerciseVideoBlob).toHaveBeenCalledExactlyOnceWith('s1', 'row', 'old-video')
  expect(mockDb.read().messages).toEqual(before.messages)
})
it('keeps weekly schedule edits and client deactivation as complete operations', async () => {
  await api.clientService.saveFixedWeeklySchedule({ id: 'c1', slots: [{ id: 'mon', day: 'Monday', from: '12:00', to: '13:00' }] }); await expectFinal()
  expect(client().fixedWeeklySchedule[0].from).toBe('12:00')
  await api.clientService.deactivate({ id: 'c1' }); await expectFinal()
  expect(client().status).toBe('inactive'); expect(client().package.status).toBe('inactive')
})
it('acknowledgement finality preserves already-reopened legacy history and requires fresh completion', async () => {
  mockDb.mutate(db => { db.sessions[0].date = '2026-10-03' })
  const before = mockDb.read()
  await prepareSessionSignatures('s1', signed);
  await api.sessionService.acknowledge({ sessionId: 's1', acknowledgement: signed })
  const legacy = legacyAcknowledgement(before)
  mockDb.mutate(db => {
    const completed = db.sessions[0], debit = db.packageCreditTransactions[0]
    completed.acknowledgementReversals = [{ operationId: legacy.mutationId, at: new Date(baseTime).toISOString(), by: 'u-owner', acknowledgement: structuredClone(completed.acknowledgement) }]
    completed.acknowledgement = null; completed.status = 'planned'
    db.clients.find(item => item.id === 'c1').package.used = 0
    db.packageCreditTransactions.push({ id: 'legacy-credit-reversal', type: 'session_reversal', debitId: debit.id, sessionId: 's1', clientId: 'c1', packageId: debit.packageId, amount: 1, createdAt: new Date(baseTime).toISOString() })
    db.sessionMutations.find(item => item.id === legacy.mutationId).status = 'undone'
  })
  mockDb.reload(); const reopened = mockDb.read()
  await expect(undo(legacy)).rejects.toThrow(/Only deleted|unavailable/)
  await expect(api.sessionService.acknowledge({ sessionId: 's1', acknowledgement: signed })).rejects.toThrow('reopened')
  expect(mockDb.read()).toEqual(reopened)
  const acknowledgement = { ...signed, reversalId: legacy.mutationId }
  await prepareSessionSignatures('s1', acknowledgement);
  await api.sessionService.acknowledge({ sessionId: 's1', acknowledgement })
  await prepareSessionSignatures('s1', acknowledgement);
  await api.sessionService.acknowledge({ sessionId: 's1', acknowledgement })
  expect(client().package.used).toBe(1)
  expect(mockDb.read().packageCreditTransactions.map(item => item.amount)).toEqual([-1, 1, -1])
  expect(new Set(mockDb.read().packageCreditTransactions.map(item => item.id)).size).toBe(3)
  expect(session().acknowledgementHistory).toHaveLength(2)
  expect((await api.load()).data.messages.find(item => item.id === acknowledgementMessage().id).undo).toBeUndefined()
})
it('acknowledgement finality preserves credits consumed by both sessions when Undo is attempted', async () => {
  mockDb.mutate(db => { db.sessions[0].date = '2026-10-03'; db.sessions[1].date = '2026-10-02' })
  await prepareSessionSignatures('s1', signed);
  await api.sessionService.acknowledge({ sessionId: 's1', acknowledgement: signed }); const first = acknowledgementMessage()
  await prepareSessionSignatures('s2', { method: 'late_no_show' });
  await api.sessionService.acknowledge({ sessionId: 's2', acknowledgement: { method: 'late_no_show' } })
  const completed = mockDb.read()
  await expect(undo(first)).rejects.toThrow('no recoverable session change')
  expect(mockDb.read()).toEqual(completed)
  expect(client().package.used).toBe(2); expect(session('s2').status).toBe('completed')
  expect(hasSessionDebit(completed.packageCreditTransactions, 's1')).toBe(true)
  expect(hasSessionDebit(completed.packageCreditTransactions, 's2')).toBe(true)
  // A different signed booking must not consume beyond the purchased total.
  mockDb.mutate(db => {
    db.clients.find(item => item.id === 'c1').package.used = 12
    db.sessions.push({ ...db.sessions[0], id: 'exhausted-booking', status: 'planned', acknowledgement: null, signoffHistory: [] })
  })
  await prepareSessionSignatures('exhausted-booking', { method: 'late_no_show' })
  const exhausted = mockDb.read()
  await expect(api.sessionService.acknowledge({ sessionId: 'exhausted-booking', acknowledgement: { method: 'late_no_show' } })).rejects.toThrow('No remaining package credits')
  expect(mockDb.read()).toEqual(exhausted)
})
it('keeps a later quiet edit and the earlier booking', async () => {
  await moveBooking()
  const message = latestMessage()
  await api.sessionService.saveClientSummary({ sessionId: 's1', summary: 'Keep this' })
  await expectFinal(message)
  expect(session().clientSummary).toBe('Keep this')
})
it('saves exercise plans without creating Undo entries', async () => {
  const before = mockDb.read().sessionMutations
  await api.sessionService.saveExercisePlan({ sessionId: 's1', items: [{ id: 'new', name: 'Squat', weight: '25 kg' }] })
  expect(session().exercisePlan[0].name).toBe('Squat')
  expect(mockDb.read().sessionMutations).toEqual(before)
})
it('keeps copied plans after trainer changes with current-assignment authority', async () => {
  mockDb.mutate(db => { db.sessions.push({ ...db.sessions[0], id: 'prior', date: '2026-09-28', exercisePlan: [{ id: 'prior-row', name: 'Prior exercise' }] }) })
  const before = mockDb.read().sessionMutations
  await api.sessionService.copyPreviousPlan({ sessionId: 's1' })
  const original = session()
  expect(original.exercisePlan[0].name).toBe('Prior exercise')
  expect(mockDb.read().sessionMutations).toEqual(before)
  login('u-marcus'); await api.sessionService.requestTrainerChange({ sessionId: 's1', replacementTrainerId: 't2' }); const message = latestMessage()
  await expectFinal()
  login(); await expectFinal(message); expect(session().exercisePlan).toEqual(original.exercisePlan)
})
it('reverses deletion of an inactive package’s sessions without restoring media placeholders', async () => {
  mockDb.mutate(db => { db.clients.find(item => item.id === 'c1').package.status = 'inactive' })
  const before = mockDb.read().sessions
  await api.clientService.deletePackageSessions({ id: 'c1', options: { packageId: client().package.id } })
  expect(mockDb.read().sessions).toHaveLength(0)
  await undo(); expect(mockDb.read().sessions).toEqual(before)
  expect(client().package.status).toBe('inactive')
})
it('retains trainer deactivation and all its cover assignments atomically', async () => {
  await api.trainerService.deactivate({ id: 't1', replacements: { s1: 't2', s2: 't2', s3: 't2' } }); await expectFinal()
  expect(mockDb.read().sessions.every(item => item.trainerId === "t2")).toBe(true)
  expect(mockDb.read().trainers.find(item => item.id === 't1').status).toBe('inactive')
  expect(mockDb.read().users.find(item => item.id === 'u-marcus').status).toBe('inactive')
})
it('keeps a previously approved postponement final', async () => {
  mockDb.mutate(db => { db.trainers[0].approvalNeeded.sessionTime = true }); login('u-marcus'); await historicalPostponement(); const request = latestMessage()
  vi.setSystemTime(baseTime + day); login(); await api.requestService.resolve({ id: request.id, decision: 'approved' })
  await expectFinal()
  expect(session().scheduleState).toBe('open')
})
it('does not reverse a session underneath a newly pending change request', async () => {
  await deleteBatch(); const message = latestMessage()
  mockDb.mutate(db => { db.trainers[0].approvalNeeded.sessionTime = true }); login('u-marcus')
  historicalSchedule('fixed_weekly_schedule', { clientId: 'c1' }); login()
  await expect(undo(message)).rejects.toThrow('pending request')
})
it.each(['additionalPackages', 'packageHistory'])('acknowledgement finality preserves the debit in %s when Undo is attempted', async field => {
  mockDb.mutate(db => {
    const person = db.clients.find(item => item.id === 'c1')
    person[field] = [{ ...person.package, id: 'separate-purchase', used: 2 }]
    Object.assign(db.sessions[0], { packageId: 'separate-purchase', date: '2026-10-03' })
  })
  await prepareSessionSignatures('s1', signed);
  await api.sessionService.acknowledge({ sessionId: 's1', acknowledgement: signed })
  expect(client()[field][0].used).toBe(3)
  const completed = mockDb.read()
  await expect(undo(acknowledgementMessage())).rejects.toThrow('no recoverable session change')
  expect(mockDb.read()).toEqual(completed)
  expect(client()[field][0].used).toBe(3); expect(client().package.used).toBe(0)
})
it.each([false, true])('package deactivation is reversible only with a deletion (delete sessions=%s)', async deleteUpcomingSessions => {
  const original = mockDb.read()
  await api.clientService.deactivatePackage({ id: 'c1', options: { packageId: client().package.id, deleteUpcomingSessions } })
  const message = mockDb.read().messages.findLast(item => item.title.startsWith('Package deactivated · '))
  const inbox = (await api.load()).data.messages.filter(item => item.undo)
  expect(inbox).toHaveLength(deleteUpcomingSessions ? 1 : 0)
  expect(client().package.status).toBe('inactive')
  expect(mockDb.read().sessions).toEqual(deleteUpcomingSessions ? [] : original.sessions)
  if (deleteUpcomingSessions) {
    expect(inbox[0].undo).toMatchObject({ kind: 'package_deletion', count: original.sessions.length })
    mockDb.reload()
    await undo(message)
    expect(client().package.status).toBe('active')
    expect(client().package.statusHistory.map(item => item.status)).toEqual(['inactive','active'])
    expect(mockDb.read().sessions).toEqual(original.sessions)
  } else await expectFinal(message)
  expect(mockDb.read().packageCreditTransactions).toEqual(original.packageCreditTransactions)
})
it('preserves reactivation from retained Messages on reload', async () => {
  await api.clientService.deactivate({ id: 'c1' })
  await api.clientService.reactivate({ id: 'c1' }); await expectFinal()
  mockDb.reload(); expect(client().status).toBe('active'); expect(client().package.status).toBe('active')
  const notice = mockDb.read().messages.find(item => item.id.startsWith('client-on-'))
  expect(notice.reversedAt).toBeUndefined()
})

it.each([false, true])('package finality preserves Add Package after normalized purchase selection (activated=%s)', async activated => {
  const { packageDraftForClient } = await import('../app/packageRenewal.js')
  if (activated) { vi.setSystemTime('2027-05-01T04:00:00Z'); login() }
  mockDb.mutate(db => {
    db.trainers.find(item => item.id === 't1').availability.Monday = [['06:00', '23:00']]
    db.clients.find(item => item.id === 'c1').clientPreferences = [{ id: 'mon', days: ['Monday'], from: '10:00', to: '11:00' }]
  })
  const original = mockDb.read(), person = client()
  const startDate = activated ? '2027-06-07' : '2027-01-04'
  const draft = { ...packageDraftForClient(person, original.sessions, original.packages, startDate), requestId: 'undo-renewal',
    expectedPackageId: person.package.id, expectedTrainerId: person.trainerId, expectedSchedule: person.fixedWeeklySchedule,
    packageId: 'package-12', packageVersion: 1, startDate, sessionsPerWeek: 1, genderPreference: 'No gender preference' }
  await api.clientService.renewPackage({ id: 'c1', draft })
  expect(mockDb.read().sessions.length).toBeGreaterThan(original.sessions.length)
  const message = mockDb.read().messages.findLast(item => item.title.startsWith('Package added ·'))
  expect(message.mutationId).toBeUndefined()
  expect((await api.load()).data.messages.find(item => item.id === message.id).undo).toBeUndefined()
  mockDb.reload(); const saved = mockDb.read()
  await expect(undo(message)).rejects.toThrow('no recoverable session change')
  expect(mockDb.read()).toEqual(saved)
  await api.clientService.renewPackage({ id: 'c1', draft })
  expect(mockDb.read()).toEqual(saved)
  expect(saved.packageCreditTransactions).toEqual(original.packageCreditTransactions)
})
it.each(['client.renewPackage', 'client.deactivatePackage', 'client.reactivatePackage'].flatMap(operation => ['u-owner', 'undo-admin', 'u-marcus'].map(actor => ({ operation, actor }))))('package finality refuses legacy $operation Undo by $actor without rewriting history', async ({ operation, actor }) => {
  const message = { id: 'legacy-package-message', title: 'Package history', kind: 'client_update', recipientRole: 'owner', recipientTrainerId: 't1',
    clientId: 'c1', mutationId: 'legacy-package-operation', readBy: {}, createdAt: new Date(baseTime).toISOString() }
  mockDb.mutate(db => {
    db.messages.push(message)
    db.sessionMutations ??= []
    db.sessionMutations.push({ id: message.mutationId, operation, actor: structuredClone(db.users.find(item => item.id === 'u-owner')),
      committedAt: new Date(baseTime).toISOString(), expiresAt: new Date(baseTime + day).toISOString(), status: 'available',
      sessions: [], patches: [], proposals: [], requests: [], dependencies: [], messageIds: [message.id] })
  })
  login(actor)
  for (const status of ['available', 'undone']) {
    mockDb.mutate(db => { db.sessionMutations.find(item => item.id === message.mutationId).status = status })
    mockDb.reload(); const saved = mockDb.read()
    expect((await api.load()).data.messages.find(item => item.id === message.id).undo).toBeNull()
    await expect(undo(message)).rejects.toThrow(/Only deleted|unavailable/)
    expect(mockDb.read()).toEqual(saved)
  }
})
it('keeps permanent trainer reassignment while retaining assignment history', async () => {
  const { trainerReassignmentSnapshot } = await import('../app/trainerReassignment.js')
  const { businessClock } = await import('../app/clock.js')
  mockDb.mutate(db => {
    db.trainers.find(item => item.id === 't2').availability = Object.fromEntries(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map(day => [day, [['06:00', '23:00']]]))
  })
  const before = mockDb.read()
  const draft = { requestId: 'undo-reassign', trainerId: 't2', expected: trainerReassignmentSnapshot(client(), before.sessions, before.packageCreditTransactions, businessClock(new Date(), before.settings.timeZone)) }
  await api.clientService.reassignTrainer({ id: 'c1', draft })
  expect(client().trainerId).toBe('t2')
  await expectFinal()
  mockDb.reload(); expect(client().trainerId).toBe('t2')
  expect(client().trainerAssignmentHistory).toHaveLength((before.clients[0].trainerAssignmentHistory?.length ?? 0) + 1)
})

it('postponement removes only the selected booking despite individually changed dates and a cancelled tail', async () => {
  mockDb.mutate(db => {
    Object.assign(db.sessions[0], { date: '2026-10-06', from: '12:00', to: '13:00' })
    Object.assign(db.sessions[2], { date: '2026-10-20', from: '14:00', to: '15:30' })
    db.sessions.push({ ...db.sessions[2], id: 'cancelled-tail', date: '2026-11-30', status: 'cancelled' })
  })
  const before = mockDb.read()
  await postpone()
  expect(session()).toMatchObject({ date: null, from: null, to: null, scheduleState: 'open', weeklySlotId: null, sessionNumber: null })
  expect(mockDb.read().sessions.slice(1).map(({ sessionNumber, ...rest }) => rest)).toEqual(before.sessions.slice(1).map(({ sessionNumber, ...rest }) => rest))
  expect(mockDb.read().clients).toEqual(before.clients)
  await expectFinal()
})
it.each(['s3', 'only'])('postponement permits the last or only current-package session: %s', async id => {
  if (id === 'only') mockDb.mutate(db => { db.sessions = [db.sessions[0]] })
  await postpone(id === 'only' ? 's1' : id)
  expect(session(id === 'only' ? 's1' : id)).toMatchObject({ scheduleState: 'open', date: null })
})
it('postpones a queued active purchase without touching the primary package bookings or credits', async () => {
  mockDb.mutate(db => {
    const person = db.clients.find(item => item.id === 'c1')
    person.additionalPackages = [{ ...person.package, id: 'additional', stage: 'queued' }]
    db.sessions[0].packageId = 'additional'
  })
  const before = mockDb.read()
  expect((await postpone()).outcome).toBe('applied')
  const saved = mockDb.reload()
  expect(saved.sessions[0]).toMatchObject({ packageId: 'additional', scheduleState: 'open', date: null, from: null, to: null })
  expect(saved.sessions.slice(1)).toEqual(before.sessions.slice(1))
  expect(saved.clients).toEqual(before.clients)
  expect(saved.packageCreditTransactions).toEqual(before.packageCreditTransactions)
})
it.each(['inactive', 'missing'])('postponement rejects an %s queued purchase without writing', async status => {
  mockDb.mutate(db => {
    const person = db.clients.find(item => item.id === 'c1')
    person.additionalPackages = status === 'missing' ? [] : [{ ...person.package, id: 'additional', status }]
    db.sessions[0].packageId = 'additional'
  })
  const before = mockDb.read()
  await expect(postpone()).rejects.toThrow(/package/i)
  expect(mockDb.read()).toEqual(before)
})
it('counts only signed results as measured progress, even with stale cached points', () => {
  const person = client()
  const completed = [null, { method: 'late_no_show' }, signed].map((acknowledgement, index) => ({
    ...session(), id: 'session-' + index, status: 'completed', acknowledgement,
    exerciseResults: [{ id: 'row', name: 'Row', loadKg: 20 + index, reps: 10, sets: 3 }],
  }))
  person.strengthProgress = [{ name: 'Row', points: completed.map(row => ({ sessionId: row.id, packageId: row.packageId })) }]
  const report = clientProgressExercises(person, completed)
  expect(report).toHaveLength(1)
  expect(report[0].points).toEqual([expect.objectContaining({ sessionId: 'session-2', load: 22 })])
  expect(progressSessionSummary(person, completed, person.package.id)).toEqual({ completed: 3, recorded: 1 })
})
it('schedules an open session without Undo for either action', async () => {
  await postpone()
  await api.sessionService.updateDetails({ sessionId: 's1', patch: { date: '2026-10-13', from: '13:00', to: '14:00', trainerId: 't1' } })
  expect(session()).toMatchObject({ scheduleState: 'scheduled', date: '2026-10-13', sessionNumber: 2 })
  expect(session('s2').sessionNumber).toBe(1)
  expect(session('s3').sessionNumber).toBe(3)
  await expectFinal()
  expect(mockDb.reload().sessions[0].date).toBe('2026-10-13')
})
it.each([
  { date: '2026-10-18', from: '10:00', to: '11:00' },
  { date: '2026-10-19', from: '10:30', to: '11:30' },
  { date: '2026-10-27', from: '14:00', to: '13:00' },
])('postponement rejects removed replacement-slot input regardless of its interval: $date $from', async lastSlot => {
  const before = mockDb.read()
  await expect(api.sessionService.previewPostponement({ sessionId: 's1', lastSlot })).rejects.toThrow()
  const preview = await api.sessionService.previewPostponement({ sessionId: 's1' })
  await expect(api.sessionService.postpone({ sessionId: 's1', expected: preview.expected, requestKey: 'obsolete-input', lastSlot })).rejects.toThrow()
  expect(mockDb.read()).toEqual(before)
})
it('rejects old version-3 postponed-slot tokens without a partial write', async () => {
  const before = mockDb.read()
  await expect(api.sessionService.postpone({ sessionId: 's1', expected: JSON.stringify({ version: 3 }), requestKey: 'legacy' })).rejects.toThrow('changed')
  expect(mockDb.read()).toEqual(before)
  mockDb.mutate(db => { db.trainers[0].approvalNeeded.sessionTime = true }); login('u-marcus')
  await historicalPostponement()
  const request = mockDb.read().messages.find(item => item.request?.type === 'session_postpone')
  mockDb.mutate(db => { const stored = db.messages.find(item => item.id === request.id); stored.request.expected = JSON.stringify({ version: 3 }); stored.request.lastSlot = { date: '2026-10-26', from: '10:00', to: '11:00' } })
  login(); const legacyPending = mockDb.read()
  await expect(api.requestService.resolve({ id: request.id, decision: 'approved' })).rejects.toThrow('obsolete')
  expect(mockDb.read()).toEqual(legacyPending)
})
it('repeated postponement cannot duplicate an open session or its credit', async () => {
  await postpone(); const before = mockDb.read()
  await expect(postpone('s1', 'new-key')).rejects.toThrow('upcoming')
  expect(mockDb.read()).toEqual(before)
})
it.each([false, true])('scheduling an open session revalidates approval (new conflict=%s)', async conflict => {
  await postpone(); mockDb.mutate(db => { db.trainers[0].approvalNeeded.sessionTime = true }); login('u-marcus')
  const next = { date: '2026-10-13', from: '13:00', to: '14:00' }
  historicalSchedule('session_time', { next }, 's1')
  const request = mockDb.read().messages.find(item => item.request?.type === 'session_time'); login()
  if (conflict) mockDb.mutate(db => { db.sessions.push({ ...db.sessions[1], ...next, id: 'occupied', clientId: 'c2', packageId: db.clients[1].package.id }) })
  const before = mockDb.read()
  expect(session().scheduleState).toBe('open')
  if (conflict) {
    await expect(api.requestService.resolve({ id: request.id, decision: 'approved' })).rejects.toThrow('conflicts')
    expect(mockDb.read()).toEqual(before)
  } else {
    await api.requestService.resolve({ id: request.id, decision: 'approved' })
    expect(session()).toMatchObject({ ...next, scheduleState: 'scheduled', sessionNumber: 2 })
  }
})

it.each(['postpone-and-schedule', 'bring-last-forward'])('keeps 12/2/10 credits and chronological identity in the agreed example: %s', async scenario => {
  mockDb.mutate(db => {
    const original = db.sessions[0], person = db.clients.find(item => item.id === 'c1')
    Object.assign(person.package, { total: 12, used: 2 })
    db.sessions = Array.from({ length: 12 }, (_, index) => ({ ...original, id: `example-${index + 1}`, sessionNumber: index + 1,
      date: `2026-10-${String(index < 2 ? index + 1 : index + 2).padStart(2, '0')}`, status: index < 2 ? 'completed' : 'planned',
      acknowledgement: index < 2 ? { method: 'late_no_show' } : null, exercisePlan: [{ id: `plan-${index + 1}`, name: `Plan ${index + 1}` }] }))
    db.sessions[2].date = '2026-10-04'; db.sessions[3].date = '2026-10-05'
    db.sessions[4].date = '2026-10-06'; db.sessions[5].date = '2026-10-07'
    db.packageCreditTransactions = db.sessions.slice(0, 2).map(item => ({ id: `debit-${item.id}`, type: 'session_debit', sessionId: item.id, clientId: 'c1', packageId: person.package.id, amount: -1 }))
  })
  const before = mockDb.read(), selected = scenario === 'bring-last-forward' ? 'example-12' : 'example-3'
  let postponementMessage
  if (scenario === 'postpone-and-schedule') {
    await postpone(selected); postponementMessage = latestMessage()
    expect(session(selected)).toMatchObject({ scheduleState: 'open', date: null, sessionNumber: null })
    expect(mockDb.read().sessions.slice(3).map(item => item.sessionNumber)).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 11])
  }
  // After postponement, current positions 5 and 6 are original IDs 6 and 7.
  const targetDate = scenario === 'bring-last-forward' ? '2026-10-06' : '2026-10-07'
  await api.sessionService.updateDetails({ sessionId: selected, patch: { date: targetDate, from: '13:00', to: '14:00', trainerId: 't1' } })
  expect(session(selected).sessionNumber).toBe(6)
  const after = mockDb.reload()
  expect(after.sessions).toHaveLength(12)
  expect(after.clients.find(item => item.id === 'c1').package).toEqual(before.clients.find(item => item.id === 'c1').package)
  expect(after.packageCreditTransactions).toEqual(before.packageCreditTransactions)
  for (const item of after.sessions) {
    const original = before.sessions.find(old => old.id === item.id)
    expect(item.exercisePlan).toEqual(original.exercisePlan)
    if (item.id !== selected) expect([item.date, item.from, item.to]).toEqual([original.date, original.from, original.to])
  }
  if (scenario === 'bring-last-forward') expect(after.sessions.slice(5, 11).map(item => item.sessionNumber)).toEqual([7, 8, 9, 10, 11, 12])
  await expectFinal()
  if (postponementMessage) await expectFinal(postponementMessage)
  expect(session(selected).date).toBe(targetDate)
})

it('retains multiple open sessions after reload without making them completable', async () => {
  await postpone('s1', 'first'); await postpone('s2', 'second')
  const before = mockDb.reload()
  expect(before.sessions.slice(0, 2).map(item => [item.scheduleState, item.date, item.sessionNumber])).toEqual([['open', null, null], ['open', null, null]])
  await expect(api.sessionService.acknowledge({ sessionId: 's1', acknowledgement: signed })).rejects.toThrow('Schedule this open session')
  expect(mockDb.read()).toEqual(before)
})

it('deduplicates pending and applied open-session scheduling submissions', async () => {
  await postpone(); mockDb.mutate(db => { db.trainers[0].approvalNeeded.sessionTime = true }); login('u-marcus')
  const input = { sessionId: 's1', patch: { date: '2026-10-13', from: '13:00', to: '14:00' } }
  historicalSchedule('session_time', { next: { ...input.patch, scheduleState: 'scheduled' } }, 's1'); const pending = mockDb.read()
  await api.sessionService.requestTimeChange(input); expect(mockDb.read()).toEqual(pending)
  login(); await api.requestService.resolve({ id: pending.messages.find(item => item.request?.type === 'session_time').id, decision: 'approved' })
  const applied = mockDb.read(); login('u-marcus')
  await api.sessionService.requestTimeChange(input); expect(mockDb.read()).toEqual(applied)
})

it('keeps numbering-only effects on another trainer session final for the original trainer', async () => {
  mockDb.mutate(db => { db.sessions[1].trainerId = 't2' }); login('u-marcus')
  await postpone(); await expectFinal()
  expect(session('s2')).toMatchObject({trainerId:'t2',sessionNumber:1})
})


it('retains undated sessions through client deactivation and reactivation without inventing bookings', async () => {
  await postpone()
  const open = session(), credits = mockDb.read().packageCreditTransactions
  await api.clientService.deactivate({ id: 'c1' })
  await expect(api.sessionService.updateDetails({ sessionId: 's1', patch: { date: '2026-10-13', from: '13:00', to: '14:00', trainerId: 't1' } })).rejects.toThrow()
  await api.clientService.reactivate({ id: 'c1' })
  expect(session()).toEqual(open)
  expect(mockDb.reload().packageCreditTransactions).toEqual(credits)
})

it('permanently reassigns open sessions without dates without Undo', async () => {
  const { trainerReassignmentSnapshot } = await import('../app/trainerReassignment.js')
  const { businessClock } = await import('../app/clock.js')
  await postpone()
  mockDb.mutate(db => { db.trainers.find(item => item.id === 't2').availability = Object.fromEntries(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map(day => [day, [['06:00', '23:00']]])) })
  const before = mockDb.read()
  await api.clientService.reassignTrainer({ id: 'c1', draft: { requestId: 'open-reassign', trainerId: 't2', expected: trainerReassignmentSnapshot(client(), before.sessions, before.packageCreditTransactions, businessClock(new Date(), before.settings.timeZone)) } })
  expect(session()).toMatchObject({ scheduleState: 'open', trainerId: 't2', date: null, from: null, to: null, sessionNumber: null })
  await expectFinal()
  mockDb.reload(); expect(session().trainerId).toBe('t2')
  expect(mockDb.read().packageCreditTransactions).toEqual(before.packageCreditTransactions)
})

it('gives the package Trainer one complete receipt for a simultaneous cover and time change', async () => {
  const input = { sessionId: 's1', patch: { date: '2026-10-06', from: '11:00', to: '12:00', trainerId: 't2' } }
  const saved = await api.sessionService.updateDetails(input)
  await api.sessionService.updateDetails(input)
  const inbox = async () => {
    const { user, data } = await api.load()
    return data.messages.filter(row => messageVisibleTo(user, row))
  }
  const ownerMessages = await inbox()
  expect(ownerMessages.map(row => row.id)).toEqual([saved.messageId])
  expect(ownerMessages[0].body).toContain('Marcus Tan → Rachel')
  expect(ownerMessages[0].body).toContain('05/10/2026 · 10:00–11:00 → 06/10/2026 · 11:00–12:00')
  login('u-marcus')
  const messages = await inbox()
  expect(messages).toHaveLength(1)
  expect(messages[0]).toMatchObject({ id: saved.messageId, body: ownerMessages[0].body, sessionId: 's1', clientId: 'c1' })
  expect(messages[0].undo).toBeUndefined()
})

it('retires prior cover messages when the cover passes the session on, while the package Trainer keeps oversight', async () => {
  login('u-marcus')
  const first = await api.sessionService.requestTrainerChange({ sessionId: 's1', replacementTrainerId: 't3' })
  expect((await api.load()).data.messages).toMatchObject([{ id: first.messageId, read: true }])
  login('u-daniel')
  const incoming = (await api.load()).data.messages
  expect(incoming).toMatchObject([{ id: first.messageId, title: 'Session assigned · Amanda Lim', read: false }])
  expect(incoming[0].body).not.toContain(' → ')
  const next = await api.sessionService.requestTrainerChange({ sessionId: 's1', replacementTrainerId: 't2' })
  const removed = (await api.load()).data.messages
  expect(removed).toHaveLength(1)
  expect(removed[0]).toMatchObject({ id: next.messageId, title: 'Session reassigned', body: '05/10/2026 · 10:00–11:00\nThis session is no longer assigned to you.' })
  for (const key of ['sessionId', 'trainerId', 'clientId', 'purchaseId', 'undo', 'mutationId']) expect(removed[0][key] == null).toBe(true)
  await expect(api.messageService.markRead({ id: first.messageId })).rejects.toThrow(/unavailable/)
  login('u-marcus')
  const oversight = (await api.load()).data.messages
  expect(oversight.map(row => row.kind)).toEqual(['session_transfer', 'session_transfer'])
  expect(oversight[1]).toMatchObject({ actorName: 'Daniel Lee', read: false, sessionId: 's1', clientId: 'c1' })
  expect(oversight[1].body).toContain('Daniel Lee → Rachel Ong')
})

it.each(['signature', 'late_no_show'])('copies cover %s and any correction to the package Trainer exactly once', async method => {
  mockDb.mutate(db => { Object.assign(db.sessions[0], { date: '2026-10-03', trainerId: 't3' }) })
  login('u-daniel')
  const acknowledgement = method === 'signature' ? signed : { method }
  await prepareSessionSignatures('s1', acknowledgement)
  await api.sessionService.acknowledge({ sessionId: 's1', acknowledgement })
  if (method === 'late_no_show') {
    login()
    await api.sessionService.acknowledge({ sessionId: 's1', acknowledgement: signed })
  }
  for (const account of ['u-marcus', 'u-daniel', 'u-owner']) {
    login(account)
    const messages = (await api.load()).data.messages
    expect(messages.map(row => row.kind)).toEqual(method === 'signature' ? ['session_completed'] : ['session_no_show', 'session_corrected'])
    expect(messages[0]).toMatchObject({ actorName: 'Daniel Lee', trainerId: 't3', read: account === 'u-daniel' })
    expect(messages[0].body).toContain('Trainer · Daniel Lee')
  }
  expect(client().package.used).toBe(1)
})

it.each(['active', 'inactive'])('sends an undated removal only to an active outgoing cover login (%s)', async status => {
  mockDb.mutate(db => { db.sessions[0].trainerId = 't3' })
  await postpone()
  mockDb.mutate(db => { db.users.find(user => user.id === 'u-daniel').status = status })
  await api.sessionService.updateDetails({ sessionId: 's1', patch: { date: '2026-10-13', from: '13:00', to: '14:00', trainerId: 't2' } })
  const removals = mockDb.read().messages.filter(row => row.kind === 'session_reassigned')
  if (status === 'inactive') expect(removals).toEqual([])
  else expect(removals).toEqual([expect.objectContaining({ recipientUserId: 'u-daniel', body: 'An open session is no longer assigned to you.' })])
})
