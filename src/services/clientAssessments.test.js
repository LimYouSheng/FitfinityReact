import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { mockDb } from './mockDb.js'
import { clientService } from './clientService.js'
import { mockPortalAdapter } from './mockPortalAdapter.js'
import { MOCK_SESSION_KEY } from './authService.js'
import { clientProfileDraft } from '../app/clientOnboarding.js'

const owner = () => mockDb.read().users.find(item => item.role === 'owner')
const request = (index = 0) => {
  const db = mockDb.read(), client = db.clients.find(item => item.id === 'c1')
  const person = clientProfileDraft(client, db.settings).people[index]
  return { personId: 'c1:' + index, formId: 'balance', formVersion: 1, event: 'completed',
    expectedPersonVersion: JSON.stringify([person.name, person.birthday]),
    record: { date: '2000-01-01', assessor: 'Spoofed name', answers: { eyes_open_1: 0 } } }
}
const save = options => clientService.saveAssessment('c1', options ?? request(), owner())
beforeEach(() => { localStorage.clear(); mockDb.reset(); vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-09-21T04:00:00Z')) })
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

it('records one unfilled profile form with canonical metadata and preserves unrelated data across reload', async () => {
  const before = mockDb.read(), saved = await save()
  expect(saved).toMatchObject({ status: 'filled', date: '2026-09-21', assessor: owner().name, answers: { eyes_open_1: 0 } })
  const after = mockDb.reload()
  expect(after.clients.find(item => item.id === 'c1').people[0].assessments.balance).toEqual(saved)
  expect(after.messages).toHaveLength(before.messages.length + 1)
  expect(after.messages.at(-1)).toMatchObject({ kind: 'health_update', recipientTrainerIds: ['t1'], readBy: {} })
  expect(after.messages.at(-1)).not.toHaveProperty('recipientRole')
  expect(JSON.stringify(after.messages.at(-1))).not.toContain('eyes_open_1')
  for (const key of ['sessions', 'trainers', 'packageCreditTransactions']) expect(after[key]).toEqual(before[key])
  expect(await save()).toEqual(saved)
  await expect(save({ ...request(), record: { answers: { eyes_open_1: 9 } } })).rejects.toThrow('Client details changed')
  const corrected = await save({ ...request(), assessmentId: saved.assessmentId, expectedVersion: saved.revision,
    event: 'correction', reason: 'Correct value', record: { answers: { eyes_open_1: 9 } } })
  expect(corrected).toMatchObject({ revision: 2, status: 'filled', answers: { eyes_open_1: 9 } })
})

it('preserves the unsaved snapshot on persistence failure and rejects stale people and inactive clients', async () => {
  const before = mockDb.read()
  vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => { throw new Error('Storage full') })
  await expect(save()).rejects.toThrow('Storage full')
  expect(mockDb.read()).toEqual(before)
  await expect(save({ ...request(), expectedPersonVersion: 'stale' })).rejects.toThrow('Client details changed')
  mockDb.mutate(db => { db.clients.find(item => item.id === 'c1').status = 'inactive' })
  await expect(save()).rejects.toThrow(/inactive/i)
})

it('denies trainer actor spoofing at the adapter and keeps couple records independent', async () => {
  const db = mockDb.read(), trainer = db.users.find(item => item.role === 'trainer')
  mockDb.mutate(state => { state.trainers.find(row => row.id === trainer.trainerId).approvalNeeded.healthFormExchange = false })
  localStorage.setItem(MOCK_SESSION_KEY, JSON.stringify({ userId: trainer.id, expiresAt: Date.now() + 3600000 }))
  await expect(mockPortalAdapter.invoke({ service: 'clientService', operation: 'saveAssessment', input: { id: 'c1', assessment: request() } })).rejects.toThrow('Manage Health Forms')
  mockDb.mutate(state => {
    const client = state.clients.find(item => item.id === 'c1')
    const first = clientProfileDraft(client, state.settings).people[0]
    client.type = 'Couple'; client.people = [first, { ...first, name: 'Second Person', assessments: {} }]
  })
  const original = mockDb.read().clients.find(item => item.id === 'c1').people[0]
  const draft = await save({ ...request(1), event: 'draft' })
  expect(draft.status).toBe('draft')
  await save({ ...request(1), assessmentId: draft.assessmentId, expectedVersion: draft.revision })
  const people = mockDb.reload().clients.find(item => item.id === 'c1').people
  expect(people[0]).toEqual(original)
  expect(people[1].assessments.balance.answers.eyes_open_1).toBe(0)
})

it.each(['1993-02-10', ''])('keeps the completed identity when correcting after a changed birthday of %j', async birthday => {
  const initial = await save()
  mockDb.mutate(db => {
    const client = db.clients.find(item => item.id === 'c1')
    client.name = 'Updated Name'
    client.birthday = birthday
  })
  vi.setSystemTime(new Date('2026-09-22T04:00:00Z'))
  const correction = await save({ ...request(), assessmentId: initial.assessmentId, expectedVersion: initial.revision,
    event: 'correction', reason: 'Correct answer', record: { answers: { eyes_open_1: 15 } } })
  expect(correction).toMatchObject({ date: '2026-09-22', status: 'filled', clientName: initial.clientName,
    clientBirthday: initial.clientBirthday, answers: { eyes_open_1: 15 } })
  expect(mockDb.reload().clients.find(row => row.id === 'c1').people[0].assessments.balance).toEqual(correction)
})
