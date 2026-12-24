import { messageVisibleTo } from '../app/messageInbox.js'
import { prepareSessionSignatures } from '../test/sessionSignatures.js'
import { signatureFixture } from '../test/fixtures/signature.js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clientService } from './clientService.js'
import { mockDb } from './mockDb.js'
import { sessionService } from './sessionService.js'
import { trainerService } from './trainerService.js'

const acknowledgementActor = () => mockDb.read().users.find(user => user.role === 'owner')

describe('saved edit messages', () => {
  beforeEach(() => {
    // Keep the schedule-change fixture before its seeded future sessions.
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-09-05T02:00:00Z'))
    mockDb.reset()
  })
  afterEach(() => vi.useRealTimers())

  it('adds related messages for saved client details and schedules', async () => {
    const owner = mockDb.read().users.find(user => user.role === 'owner')
    await clientService.update('c1', { notes: 'Prefers morning sessions.' }, owner)
    const before = mockDb.read()
    const [slot] = before.clients.find(client => client.id === 'c1').fixedWeeklySchedule
    const times = { day: 'Monday', from: '08:00', to: '09:00' }
    await expect(clientService.saveFixedWeeklySchedule('c1', [times], owner)).rejects.toThrow('Review the latest weekly schedule.')
    expect(mockDb.read()).toEqual(before)

    const edited = { ...slot, ...times }
    await clientService.saveFixedWeeklySchedule('c1', [edited], owner)
    const saved = mockDb.read()
    expect(saved.clients.find(client => client.id === 'c1').fixedWeeklySchedule).toEqual([edited])
    const messages = saved.messages.filter(message => message.clientId === 'c1' && ['client_notes', 'schedule_update'].includes(message.kind))
    const notes = messages.find(message => message.kind === 'client_notes')
    expect(notes.recipientTrainerIds).toContain('t1')
    expect(messageVisibleTo(owner, notes)).toBe(false)
    expect(notes.body).not.toContain('Prefers morning')
    expect(messages.filter(message => message.title === 'Weekly schedule updated · Amanda Lim')).toHaveLength(1)
    expect(Object.keys(messages.find(message => message.kind === 'schedule_update').readBy)).toEqual([owner.id])
  })

  it('adds messages for saved trainer profile and autonomy edits', async () => {
    await trainerService.update('t1', { qualifications: 'Strength and conditioning' }, mockDb.read().users.find(user => user.role === 'owner'))
    await trainerService.updateAutonomy('t1', {
      addClient: false, managePackages: false, healthFormExchange: false,
      availability: true,
      fixedWeeklySchedule: false,
      sessionTime: true,
      trainerReassignment: true,
    }, mockDb.read().users.find(user => user.role === 'owner'))

    expect(mockDb.read().trainers.find(row => row.id === 't1').approvalNeeded).toMatchObject({
      availability: true, sessionTime: true, trainerReassignment: true, fixedWeeklySchedule: true, healthFormExchange: false,
    })
    const messages = mockDb.read().messages.filter(message => message.recipientTrainerId === 't1')
    expect(messages.some(message => message.title === 'Trainer details saved: Marcus Tan')).toBe(true)
    const access = messages.find(message => message.title === 'Permissions updated · Marcus Tan')
    expect(access.body).toContain('Manage Health Forms · Disabled')
    const manager = { id: 'other', role: 'admin', dangerZone: { trainerGrants: true } }
    expect(messageVisibleTo(manager, access)).toBe(true)
    manager.dangerZone.trainerGrants = false
    expect(messageVisibleTo(manager, access)).toBe(false)
    const profile = messages.find(message => message.kind === 'trainer_profile')
    expect(messageVisibleTo(manager, profile)).toBe(true)
    manager.approvalNeeded = { trainerDetails: true }
    expect(messageVisibleTo(manager, profile)).toBe(false)
  })

  it('adds a routed message for each saved session section', async () => {
    await sessionService.updateDetails('s1', { date: '2026-09-03', from: '18:00', to: '19:00', trainerId: 't1' }, mockDb.read().users.find(user => user.role === 'owner'))
    await sessionService.saveExercisePlan('s1', [{ id: 'e1', name: 'Goblet Squat', weight: '8 kg', reps: '8', rounds: '2', rest: '60 sec', customDetails: [] }], mockDb.read().users.find(user => user.role === 'owner'))
    await sessionService.saveOutcome('s1', { durationMinutes: 60, trainerComments: 'Good control.' }, mockDb.read().users.find(user => user.role === 'owner'))
    await sessionService.saveClientSummary('s1', 'Strong session.', mockDb.read().users.find(user => user.role === 'owner'))
    await prepareSessionSignatures('s1', { method: 'signature', signerName: 'Amanda Lim', signature: signatureFixture });
    await sessionService.acknowledge('s1', { method: 'signature', signerName: 'Amanda Lim', signature: signatureFixture }, acknowledgementActor())

    const messages = mockDb.read().messages.filter(message => message.sessionId === 's1')
    expect(messages.map(message => message.kind)).toEqual(['session_update', 'session_plan', 'session_completed'])
    expect(messages.map(message => message.title)).toEqual(expect.arrayContaining([
      'Session details saved: Amanda Lim',
      expect.stringMatching(/^Exercise plan (created|updated) · Amanda Lim$/),
      'Session completed · Amanda Lim',
    ]))
    const plan = messages.find(message => message.kind === 'session_plan')
    expect(plan.body).toContain('Goblet Squat')
    for (const role of ['owner', 'admin', 'trainer']) {
      expect(messageVisibleTo({ id: role, role, trainerId: 't2' }, plan)).toBe(false)
    }
    expect(messageVisibleTo({ id: 'own', role: 'trainer', trainerId: 't1' }, plan)).toBe(true)
    expect(messages.some(message => /outcome|client-facing summary/i.test(message.title))).toBe(false)
    expect(messages.every(message => message.clientId === 'c1' && message.recipientTrainerId === 't1')).toBe(true)
  })
})
