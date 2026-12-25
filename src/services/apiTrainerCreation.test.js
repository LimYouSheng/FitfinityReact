import { expect, it, vi } from 'vitest'
import { createApiPortalAdapter } from './apiPortalAdapter.js'
import { failure, jsonResponse, sessionInfo } from '../test/api.js'
import { directoryId } from '../test/directory.js'

const draft = () => ({ requestId: directoryId(40), name: 'New Trainer', email: 'trainer@example.test', phone: { countryCode: '+65', number: '91234567' }, birthday: '1990-01-01', gender: 'Other', trainerType: 'Personal Trainer', qualifications: 'Qualified', publicProfile: 'Visible', rates: { peak: '80.25', offPeak: '55' }, availabilityBlocks: [{ days: ['Monday'], from: '18:00', to: '19:00' }], approvalNeeded: { availability: true, sessionTime: true, trainerReassignment: true, fixedWeeklySchedule: true, addClient: false, managePackages: false, healthFormExchange: true } })
const created = { id: directoryId(41), invitation: 'sent' }
const request = (value = draft()) => ({ service: 'trainerService', operation: 'create', input: { draft: value } })

it('sends exact cents, reviewed controls and a stable request identity', async () => {
  const fetch = vi.fn(async url => jsonResponse(url.endsWith('/me') ? sessionInfo() : created))
  const adapter = createApiPortalAdapter({ fetchImpl: fetch })
  expect(await adapter.invoke(request())).toEqual(created)
  const [, options] = fetch.mock.calls.find(([url]) => url.endsWith('/api/staff/trainers'))
  expect(options.headers['Idempotency-Key']).toBe(draft().requestId)
  expect(JSON.parse(options.body)).toMatchObject({ rates: { peak: 8025, offPeak: 5500 }, slots: [{ weekday: 0, startsAt: '18:00', endsAt: '19:00' }] })
  expect(JSON.parse(options.body)).not.toHaveProperty('requestId')
})

it.each(['sent', 'unknown'])('recovers a %s receipt without resending the invitation', async invitation => {
  const fetch = vi.fn(async (url, options) => {
    if (url.endsWith('/me')) return jsonResponse(sessionInfo())
    if (options.method === 'POST') throw new Error('offline')
    return jsonResponse({ ...created, invitation })
  })
  const adapter = createApiPortalAdapter({ fetchImpl: fetch })
  await expect(adapter.invoke(request())).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
  await expect(adapter.invoke(request({ ...draft(), name: 'Changed' }))).rejects.toMatchObject({ code: 'SAVE_UNCERTAIN' })
  expect(await adapter.invoke(request())).toEqual({ ...created, invitation })
  expect(fetch.mock.calls.filter(([, o]) => o.method === 'POST')).toHaveLength(1)
})

it.each(['pending', 'sending'])('resumes %s only on an explicit identical retry', async invitation => {
  let writes = 0
  const fetch = vi.fn(async (url, options) => {
    if (url.endsWith('/me')) return jsonResponse(sessionInfo())
    if (options.method === 'GET') return jsonResponse({ ...created, invitation })
    return ++writes === 1 ? failure('INVITATION_BUSY', 409) : jsonResponse(created)
  })
  const adapter = createApiPortalAdapter({ fetchImpl: fetch })
  await expect(adapter.invoke(request())).rejects.toMatchObject({ code: 'SAVE_UNCERTAIN' })
  expect(writes).toBe(1)
  expect(await adapter.invoke(request())).toEqual(created)
  const posts = fetch.mock.calls.filter(([, o]) => o.method === 'POST')
  expect(posts).toHaveLength(2)
  expect(posts[0][1].body).toBe(posts[1][1].body)
  expect(posts[0][1].headers['Idempotency-Key']).toBe(posts[1][1].headers['Idempotency-Key'])
})

it('does not transmit financial fields for an Admin draft', async () => {
  const value = draft(); delete value.rates
  const fetch = vi.fn(async url => jsonResponse(url.endsWith('/me') ? { ...sessionInfo(), user: { ...sessionInfo().user, role: 'admin' } } : created))
  await createApiPortalAdapter({ fetchImpl: fetch }).invoke(request(value))
  expect(JSON.parse(fetch.mock.calls.find(([, o]) => o.method === 'POST')[1].body)).not.toHaveProperty('rates')
})

it('retains an uncertain request after malformed receipt evidence', async () => {
  const fetch = vi.fn(async url => jsonResponse(url.endsWith('/me') ? sessionInfo() : { ...created, rates: { peak: 8000 } }))
  const adapter = createApiPortalAdapter({ fetchImpl: fetch })
  await expect(adapter.invoke(request())).rejects.toMatchObject({ code: 'API_RESPONSE' })
  await expect(adapter.invoke(request({ ...draft(), email: 'changed@example.test' }))).rejects.toMatchObject({ code: 'SAVE_UNCERTAIN' })
})

it('rejects incomplete input and null rates before transport', async () => {
  const fetch = vi.fn(), adapter = createApiPortalAdapter({ fetchImpl: fetch })
  for (const value of [{}, { ...draft(), rates: null }]) await expect(adapter.invoke(request(value))).rejects.toMatchObject({ code: 'INVALID_REQUEST' })
  expect(fetch).not.toHaveBeenCalled()
})

it('checks the original invitation after daily verification interrupts a pending creation', async () => {
  let writes = 0
  const fetch = vi.fn(async (url, options) => {
    if (url.endsWith('/me')) return jsonResponse(sessionInfo())
    if (options.method === 'POST') return ++writes === 1 ? failure('INVITATION_BUSY', 409) : failure('DAILY_MFA_REQUIRED', 423)
    if (url.endsWith('/api/staff/trainer-creations/' + draft().requestId)) return jsonResponse({ ...created, invitation: writes === 1 ? 'pending' : 'sent' })
    throw new Error('Unexpected read')
  })
  const adapter = createApiPortalAdapter({ fetchImpl: fetch })
  await expect(adapter.invoke(request())).rejects.toMatchObject({ code: 'SAVE_UNCERTAIN' })
  await expect(adapter.invoke(request())).rejects.toMatchObject({ code: 'DAILY_MFA_REQUIRED', status: 423, commandPending: true })
  expect(writes).toBe(2)
  await expect(adapter.invoke(request())).resolves.toEqual(created)
  expect(writes).toBe(2)
  const posts = fetch.mock.calls.filter(([, options]) => options.method === 'POST')
  const [[url, original], [retryUrl, retry]] = posts
  expect(retryUrl).toBe(url)
  expect(original.signal).toBeInstanceOf(AbortSignal)
  expect(retry.signal).toBeInstanceOf(AbortSignal)
  expect(retry.signal).not.toBe(original.signal)
  expect(retry).toEqual({ ...original, signal: retry.signal })
})

it('can only read the original Trainer invitation after rate access changes', async () => {
  let found = false
  const fetch = vi.fn(async (url, options) => {
    if (url.endsWith('/me')) return jsonResponse(sessionInfo())
    if (options.method === 'POST') throw new Error('Interrupted')
    if (url.endsWith('/api/staff/trainer-creations/' + draft().requestId)) return found ? jsonResponse(created) : failure('not_found', 404)
    throw new Error('Unexpected request')
  })
  const adapter = createApiPortalAdapter({ fetchImpl: fetch })
  const read = (requestId = draft().requestId) => adapter.invoke(request({ requestId, receiptOnly: true }))
  await expect(adapter.invoke(request())).rejects.toMatchObject({ commandPending: true })
  await expect(read(directoryId(99))).rejects.toMatchObject({ code: 'SAVE_UNCERTAIN' })
  await expect(read()).rejects.toMatchObject({ code: 'SAVE_UNCERTAIN' })
  found = true
  await expect(read()).resolves.toEqual(created)
  await expect(read()).rejects.toMatchObject({ code: 'SAVE_UNCERTAIN' })
  expect(fetch.mock.calls.filter(([, options]) => options.method === 'POST')).toHaveLength(1)
})

it('rejects invalid contact, qualification, rate, slot and permission inputs before creating an invitation', async () => {
  const fetch = vi.fn()
  const adapter = createApiPortalAdapter({ fetchImpl: fetch })
  for (const patch of [
    { name: '   ' }, { birthday: '2999-12-01' }, { trainerType: 'x'.repeat(121) },
    { qualifications: 'ab\x00cd' }, { rates: { peak: '90071992547409.92', offPeak: '0' } },
    { availabilityBlocks: [{ days: ['Monday', 'Monday'], from: '09:00', to: '10:00' }] },
    { approvalNeeded: { ...draft().approvalNeeded, sessionTime: 'yes' } },
  ]) await expect(adapter.invoke(request({ ...draft(), ...patch }))).rejects.toMatchObject({ code: 'INVALID_REQUEST' })
  expect(fetch).not.toHaveBeenCalled()
})
