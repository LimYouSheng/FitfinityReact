import { expect, it, vi } from 'vitest'
import { createConfiguredPortalServices } from './defaultPortalServices.js'
import { directoryId as id } from '../test/directory.js'
import { jsonResponse, sessionInfo, failure } from '../test/api.js'
const reviewed = outcome => ({ id: id(1), version: 2, expected: 'a'.repeat(64), outcome, session: { id: id(1), version: 2, sessionNumber: 1, scheduleState: 'booked', date: '2026-10-24', startsAt: '10:00', endsAt: '11:00', trainerId: id(2), slotId: id(3) } })
const saved = outcome => ({ outcome, session: outcome === 'requested' ? reviewed(outcome).session : { ...reviewed(outcome).session, version: 3, scheduleState: 'open', date: null, startsAt: null, endsAt: null, slotId: null, sessionNumber: null }, requestId: outcome === 'requested' ? id(4) : null, messageId: id(5), changedPositions: outcome === 'requested' ? 0 : 1 })
const input = outcome => ({ sessionId: id(1), expected: 'a'.repeat(64), requestKey: id(6), reviewed: reviewed(outcome) })

it.each(['applied', 'requested'])('keeps the %s postponement outcome and original booking evidence through configured services', async outcome => {
  const fetch = vi.fn(async (url, options) => jsonResponse(url.endsWith('/me') ? sessionInfo() : options.method === 'GET' ? reviewed(outcome) : saved(outcome)))
  const services = createConfiguredPortalServices({ mode: 'api', fetchImpl: fetch }).forSession(0)
  const preview = await services.sessionService.previewPostponement({ sessionId: id(1) })
  expect(preview.outcome).toBe(outcome)
  expect(preview.changes[0].next).toEqual({ scheduleState: 'open', date: null, from: null, to: null, weeklySlotId: null })
  expect(await services.sessionService.postpone(input(outcome))).toEqual(saved(outcome))
  const write = fetch.mock.calls.find(([, options]) => options.method === 'POST')
  expect(JSON.parse(write[1].body)).toEqual({ expected: 'a'.repeat(64) })
  expect(write[1].headers['Idempotency-Key']).toBe(id(6))
})

it('reopens an uncertain postponement with the same key and reconciles without another write', async () => {
  let writes = 0, checks = 0
  const fetch = vi.fn(async (url, options) => {
    if (url.endsWith('/me')) return jsonResponse(sessionInfo())
    if (options.method === 'POST') { writes += 1; throw new Error('lost response') }
    if (!url.endsWith('/api/session-postponements/' + id(6))) throw new Error('Unexpected request')
    checks++
    return checks <= 3 ? failure('not_found', 404) : jsonResponse(saved('applied'))
  })
  const services = createConfiguredPortalServices({ mode: 'api', fetchImpl: fetch }).forSession(0)
  vi.useFakeTimers()
  try {
    const timeout = expect(services.sessionService.postpone(input('applied'))).rejects.toMatchObject({ code: 'SAVE_UNCERTAIN', commandPending: true })
    await vi.advanceTimersByTimeAsync(10000)
    await timeout
  } finally { vi.useRealTimers() }
  expect(checks).toBe(3)
  expect(writes).toBe(1)
  const preview = await services.sessionService.previewPostponement({ sessionId: id(1) })
  expect(preview).toMatchObject({ requestKey: id(6), uncertain: true, reviewed: reviewed('applied') })
  expect(await services.sessionService.postpone(input('applied'))).toEqual(saved('applied'))
  expect(checks).toBe(4)
  expect(writes).toBe(1)
})

it('checks a lost postponement receipt before previewing a later date on the same booking', async () => {
  const next = { ...reviewed('applied'), version: 4, expected: 'd'.repeat(64),
    session: { ...reviewed('applied').session, version: 4, date: '2026-10-26' } }
  let checks = 0
  const fetchImpl = vi.fn(async (url, options) => {
    if (url.endsWith('/me')) return jsonResponse(sessionInfo())
    if (options.method === 'POST') throw new Error('Lost reply')
    if (url.endsWith('/api/session-postponements/' + id(6))) return ++checks <= 3 ? failure('not_found', 404) : jsonResponse(saved('applied'))
    if (url.endsWith('/postponement-review')) return jsonResponse(next)
    throw new Error('Unexpected request')
  })
  const services = createConfiguredPortalServices({ mode: 'api', fetchImpl }).forSession(0)
  vi.useFakeTimers()
  try {
    const lost = expect(services.sessionService.postpone(input('applied'))).rejects.toMatchObject({ commandPending: true })
    await vi.advanceTimersByTimeAsync(10000)
    await lost
  } finally { vi.useRealTimers() }
  const preview = await services.sessionService.previewPostponement({ sessionId: id(1), expectedVersion: 4 })
  expect(preview).toMatchObject({ reviewed: next, uncertain: false })
  expect(preview.changes[0].before.date).toBe('2026-10-26')
  expect(preview.requestKey).toBeUndefined()
  expect(checks).toBe(4)
  expect(fetchImpl.mock.calls.filter(([, options]) => options.method === 'POST')).toHaveLength(1)
  expect(services.peekRecovery({ resource: 'update' })).toBe(false)
})

it('does not claim a supervised proposal changed the booking', async () => {
  const fetchImpl = vi.fn(async url => jsonResponse(url.endsWith('/me') ? sessionInfo() : { ...saved('applied'), outcome: 'requested', requestId: id(4) }))
  const services = createConfiguredPortalServices({ mode: 'api', fetchImpl }).forSession(0)
  vi.useFakeTimers()
  try {
    const invalid = expect(services.sessionService.postpone(input('requested'))).rejects.toMatchObject({ code: 'SAVE_UNCERTAIN', commandPending: true })
    await vi.advanceTimersByTimeAsync(10000)
    await invalid
  } finally { vi.useRealTimers() }
  expect(fetchImpl.mock.calls.filter(([, options]) => options.method === 'POST')).toHaveLength(1)
  expect(fetchImpl.mock.calls.filter(([url]) => url.endsWith('/api/session-postponements/' + id(6)))).toHaveLength(3)
  expect(await services.sessionService.previewPostponement({ sessionId: id(1) })).toMatchObject({ requestKey: id(6), uncertain: true, reviewed: reviewed('requested') })
})

it('keeps definitive stale-review errors while permitting a newly reviewed request', async () => {
  const fetch = vi.fn(async (url, options) => url.endsWith('/me') ? jsonResponse(sessionInfo()) : options.method === 'POST' ? failure('state_conflict', 409) : jsonResponse(reviewed('applied')))
  const services = createConfiguredPortalServices({ mode: 'api', fetchImpl: fetch }).forSession(0)
  await expect(services.sessionService.postpone(input('applied'))).rejects.toMatchObject({ status: 409 })
  expect((await services.sessionService.previewPostponement({ sessionId: id(1) })).uncertain).toBe(false)
})

it('reconciles a committed Open booking when Postpone is opened on a different session', async () => {
  const other = { ...reviewed('applied'), id: id(7), session: { ...reviewed('applied').session, id: id(7) } }
  let checks = 0
  const fetchImpl = vi.fn(async (url, options) => {
    if (url.endsWith('/me')) return jsonResponse(sessionInfo())
    if (options.method === 'POST') throw new Error('lost response')
    if (url.endsWith('/api/session-postponements/' + id(6))) return ++checks <= 3 ? failure('not_found', 404) : jsonResponse(saved('applied'))
    if (url.endsWith('/api/sessions/' + id(7) + '/postponement-review')) return jsonResponse(other)
    throw new Error('Unexpected request')
  })
  const services = createConfiguredPortalServices({ mode: 'api', fetchImpl }).forSession(0)
  vi.useFakeTimers()
  try {
    const timeout = expect(services.sessionService.postpone(input('applied'))).rejects.toMatchObject({ code: 'SAVE_UNCERTAIN' })
    await vi.advanceTimersByTimeAsync(10000)
    await timeout
  } finally { vi.useRealTimers() }
  expect(checks).toBe(3)
  await expect(services.sessionService.previewPostponement({ sessionId: id(7) })).resolves.toMatchObject({ reviewed: other, uncertain: false })
  expect(checks).toBe(4)
  expect(services.peekRecovery({ resource: 'update' })).toBe(false)
  expect(fetchImpl.mock.calls.filter(([, options]) => options.method === 'POST')).toHaveLength(1)
})
