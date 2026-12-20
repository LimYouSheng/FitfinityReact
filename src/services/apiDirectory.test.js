import { expect, it, vi } from 'vitest'
import { directorySnapshot } from './apiDirectory.js'
import { createApiPortalAdapter } from './apiPortalAdapter.js'
import { authPolicy, failure, jsonResponse, sessionInfo, staff } from '../test/api.js'
import { directoryData, directoryId } from '../test/directory.js'

const directoryDates = [
  ['business date', (raw, value) => { raw.businessDate = value }, result => result.businessDate],
  ['client birthday', (raw, value) => { raw.clients[0].people[0].birthday = value }, result => result.data.clients[0].people[0].birthday],
  ['trainer birthday', (raw, value) => { raw.trainers[0].birthday = value }, result => result.data.trainers[0].birthday],
  ['purchase start', (raw, value) => { raw.clients[0].purchases[0].start_date = value }, result => result.data.clients[0].package.startDate],
  ['purchase end', (raw, value) => { raw.clients[0].purchases[0].end_date = value }, result => result.data.clients[0].package.endDate],
]

it.each(directoryDates)('rejects impossible or malformed %s with the directory response error', (_label, setDate, getDate) => {
  for (const value of ['2026-02-31', '2026-04-31', '2026-02-29', '1900-02-29', '2100-02-29', '2026-13-01', '2026-00-10', '2026-01-00', '2026-01-32', '2026-2-01', '2026-02-01T00:00:00Z', ' 2026-02-01', '', null, undefined, 20260201]) {
    const raw = directoryData(); setDate(raw, value)
    if (['client birthday', 'trainer birthday'].includes(_label) && value === null) expect(getDate(directorySnapshot(raw, staff))).toBe('')
    else expect(() => directorySnapshot(raw, staff)).toThrow(expect.objectContaining({ code: 'API_RESPONSE', message: 'The staff directory could not be verified. Please reload.' }))
  }
})

it('represents cleared client contacts as empty without inventing dates or emergency names', () => {
  const raw = directoryData()
  Object.assign(raw.clients[0].people[0], { birthday: null, email: '', gender: '', emergency_name: '', emergency_number: '', emergency_relationship: '' })
  const client = directorySnapshot(raw, staff).data.clients[0]
  expect(client).toMatchObject({ birthday: '', email: '', gender: '', emergencyContact: { name: '', number: '', relationship: '' } })
  expect(client.people[0].birthday).toBe('')
})

it.each(directoryDates)('preserves real calendar dates and leap days in %s', (_label, setDate, getDate) => {
  for (const value of ['2000-02-29', '2024-02-29', '2026-02-28', '2026-04-30', '2026-12-31']) {
    const raw = directoryData(); setDate(raw, value)
    expect(getDate(directorySnapshot(raw, staff))).toBe(value)
  }
})

it('preserves purchased terms, credit counts and server date independently of the changed template', () => {
  const result = directorySnapshot(directoryData(), staff)
  expect(result.data.clients[0].package).toMatchObject({ name: 'Purchased Twelve', total: 12, used: 3, templateVersion: 1, freeGym: false })
  expect(result.data.packages[0]).toMatchObject({ total: 24, version: 1, revision: 2 })
  expect(result.data.clients[0].fixedWeeklySchedule[0]).toMatchObject({ day: 'Monday', from: '10:00', to: '11:00' })
  expect(result.data.trainers[0].approvalNeeded).toEqual({ availability: true, sessionTime: true, trainerReassignment: true, fixedWeeklySchedule: true, addClient: false, managePackages: false, healthFormExchange: false })
  expect(result.businessDate).toBe('2026-09-22')
  expect(result.data).not.toHaveProperty('sessions')
})
it('represents no current purchase explicitly while retaining queued and archived purchases', () => {
  const raw = directoryData(), original = raw.clients[0].purchases[0]
  raw.clients[0].purchases = [{ ...original, stage: 'archived' }, { ...original, id: directoryId(20), stage: 'queued', used: 0 }]
  const client = directorySnapshot(raw, staff).data.clients[0]
  expect(client.package).toBe(null)
  expect(client.fixedWeeklySchedule).toEqual([])
  expect(client.packageHistory[0].used).toBe(3)
  expect(client.additionalPackages[0].used).toBe(0)
})
it('retains both individual identities for a couple without synthesizing missing people', () => {
  const raw = directoryData()
  raw.clients[0].kind = 'couple'
  expect(() => directorySnapshot(raw, staff)).toThrow('could not be verified')
  raw.clients[0].people.push({ ...raw.clients[0].people[0], id: directoryId(21), position: 2, name: 'Second Person' })
  expect(directorySnapshot(raw, staff).data.clients[0].people.map(p => p.name)).toEqual(['API Client', 'Second Person'])
})
it('rejects mixed viewers, unsupported schema, partial records and invalid credit evidence', () => {
  for (const mutate of [raw => { raw.viewerId = directoryId(99) }, raw => { raw.schemaVersion = 2 }, raw => { delete raw.clients }, raw => { delete raw.clients[0].people[0].email }, raw => { raw.clients[0].purchases[0].used = 13 }, raw => { raw.clients.push(raw.clients[0]) }]) {
    const raw = directoryData(); mutate(raw)
    expect(() => directorySnapshot(raw, staff)).toThrow('could not be verified')
  }
})
it('accepts package-assigned clients without trusting the legacy client trainer or exposing other staff', () => {
  const user = { ...staff, role: 'trainer', trainerId: directoryId(1) }, raw = directoryData()
  raw.packages = []
  raw.clients[0].trainer_id = directoryId(22)
  const purchased = raw.clients[0].purchases[0]
  purchased.stage = 'archived'
  purchased.end_date = '2026-09-10'
  expect(directorySnapshot(raw, user).data.clients[0].packageHistory[0].trainerId).toBe(user.trainerId)
  for (const mutate of [
    data => { data.clients[0].purchases[0].status = 'inactive' },
    data => { data.clients[0].purchases[0].used = 12 },
    data => { data.clients[0].purchases[0].start_date = '2026-09-23' },
  ]) {
    const basic = structuredClone(raw); mutate(basic)
    expect(directorySnapshot(basic, user).data.clients).toHaveLength(1)
  }
  for (const mutate of [
    data => { data.clients[0].purchases[0].trainer_id = directoryId(22) },
    data => { data.trainers.push({ ...data.trainers[0], id: directoryId(22) }) },
    data => { data.packages = directoryData().packages },
  ]) {
    const invalid = structuredClone(raw); mutate(invalid)
    expect(() => directorySnapshot(invalid, user)).toThrow('could not be verified')
  }
  expect(() => directorySnapshot(raw, staff)).toThrow('could not be verified')
})
it('reads through the real transport and rejects every unimplemented write without sending it', async () => {
  const fetchImpl = vi.fn(async url => jsonResponse(url.endsWith('/me') ? sessionInfo() : directoryData()))
  const adapter = createApiPortalAdapter({ fetchImpl })
  expect((await adapter.invoke({ service: 'clientService', operation: 'getById', input: { id: directoryId(7) } })).name).toBe('API Client')
  const count = fetchImpl.mock.calls.length
  await expect(adapter.invoke({ service: 'clientService', operation: 'update', input: { id: directoryId(7), patch: { role: 'owner' } } })).rejects.toMatchObject({ code: 'OPERATION_UNAVAILABLE' })
  expect(fetchImpl).toHaveBeenCalledTimes(count)
})
it('fails visibly on a directory outage instead of returning an empty business snapshot', async () => {
  const fetchImpl = vi.fn(async url => url.endsWith('/api/directory') ? failure('service_unavailable', 503) : jsonResponse(url.endsWith('/auth/policy') ? authPolicy : sessionInfo()))
  await expect(createApiPortalAdapter({ fetchImpl }).load()).rejects.toMatchObject({ code: 'service_unavailable' })
})

it('rejects non-boolean public visibility values at the API boundary', () => {
  for (const value of ['Visible', 'Hidden', 'true', 1, 0, null, undefined]) {
    const raw = directoryData(); raw.trainers[0].public_profile = value
    expect(() => directorySnapshot(raw, staff)).toThrow(expect.objectContaining({ code: 'API_RESPONSE' }))
  }
})


it.each([{ status: 'active' }, { status: 'inactive' }, {}])('evaluates trainer availability selection locally for %j after session verification', async trainer => {
  const fetchImpl = vi.fn(async url => {
    if (url.endsWith('/me')) return jsonResponse(sessionInfo())
    throw new Error('Selection must not fetch a directory or call a domain endpoint')
  })
  const adapter = createApiPortalAdapter({ baseUrl: 'https://api.example', fetchImpl })
  const original = structuredClone(trainer)
  expect(await adapter.invoke({ service: 'trainerService', operation: 'isSelectableForAvailability', input: { trainer } })).toBe(trainer.status !== 'inactive')
  expect(trainer).toEqual(original)
  expect(fetchImpl.mock.calls.every(([url]) => url.endsWith('/me'))).toBe(true)
})

it('requires complete onboarding policy and keeps default financial values Owner-only', () => {
  const raw = directoryData()
  raw.trainerCreation = true
  raw.personalMessages = true
  raw.trainerProfilePolicy = { defaultCountryCode: '+65', trainerTypes: ['Strength & Conditioning', 'Personal Trainer'] }
  expect(() => directorySnapshot(raw, staff)).toThrow('could not be verified')
  raw.trainerOnboardingPolicy = { availability: { from: '18:00', to: '19:00' }, approvalDefaults: { availability: true, sessionTime: true, trainerReassignment: true, fixedWeeklySchedule: true }, trainerRates: { peak: 80, offPeak: 55 } }
  expect(directorySnapshot(raw, staff).trainerCreation).toBe(true)
  raw.trainers.forEach(row => { delete row.peak_rate_cents; delete row.off_peak_rate_cents })
  const admin = { ...staff, role: 'admin' }
  expect(() => directorySnapshot(raw, admin)).toThrow('could not be verified')
  delete raw.trainerOnboardingPolicy.trainerRates
  expect(directorySnapshot(raw, admin).trainerOnboardingPolicy).not.toHaveProperty('trainerRates')
  raw.trainerOnboardingPolicy.approvalDefaults.availability = false
  expect(() => directorySnapshot(raw, admin)).toThrow('could not be verified')
})

it('accepts purchase templates only for the active self Trainer with explicit onboarding authority', () => {
  const user = { ...staff, role: 'trainer', trainerId: directoryId(1) }
  const raw = directoryData()
  expect(() => directorySnapshot(raw, user)).toThrow()
  raw.trainers[0].can_add_client = true
  expect(directorySnapshot(raw, user).data.packages).toHaveLength(1)
  raw.trainers[0].status = 'inactive'
  expect(() => directorySnapshot(raw, user)).toThrow()
  raw.trainers[0].status = 'active'
  raw.trainers[0].id = directoryId(99)
  expect(() => directorySnapshot(raw, user)).toThrow()
})

it('retains the latest attended Singapore booking and rejects malformed times', () => {
  const raw = directoryData()
  raw.clients[0].last_attended_at = '2026-09-02T18:00:00+08:00'
  expect(directorySnapshot(raw, staff).data.clients[0].lastAttendedAt).toBe(raw.clients[0].last_attended_at)
  for (const at of ['2026-09-02T24:00:00+08:00', '2026-02-30T10:00:00+08:00', '2026-09-02T10:00:00Z']) {
    raw.clients[0].last_attended_at = at
    expect(() => directorySnapshot(raw, staff)).toThrow('could not be verified')
  }
})

it('maps missing forms per person and pending availability approval from the directory', () => {
  const raw = directoryData()
  Object.assign(raw.clients[0], { intake_pending: true, intake_remaining: [3] })
  Object.assign(raw.trainers[0], { awaiting_first_sign_in: true, awaiting_availability: true, availability_pending_approval: true })
  const result = directorySnapshot(raw, staff).data
  expect(result.clients[0]).toMatchObject({ intakePending: true, intakeRemaining: [3] })
  expect(result.trainers[0]).toMatchObject({ awaitingFirstSignIn: true, awaitingAvailability: true, availabilityPendingApproval: true })
  for (const counts of [[12], [-1], [1.5], [1, 2], []]) {
    raw.clients[0].intake_remaining = counts
    expect(() => directorySnapshot(raw, staff)).toThrow(expect.objectContaining({ code: 'API_RESPONSE' }))
  }
})
