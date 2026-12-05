import { expect, it, vi } from 'vitest'
import { createApiClient } from './apiClient.js'
import { createPortalReadState } from './portalReadState.js'
import { portalViews } from './apiPortalViews.js'
import { jsonResponse, sessionInfo, failure, csrfToken } from '../test/api.js'
import { calendarData, sessionDetailData } from '../test/sessionReads.js'

const query = { view: 'calendar', start: '2026-10-13', end: '2026-10-19' }
const response = (patch = {}) => ({ identity: sessionInfo(), ...query, subject: null, scope: null, revision: 'a'.repeat(64), unchanged: false, value: calendarData(), ...patch })

function setup(fetch) {
  const http = createApiClient({ baseUrl: 'https://api.example', fetchImpl: fetch })
  http.acceptSession(sessionInfo())
  const reads = createPortalReadState(http.generation)
  return { http, reads, read: portalViews(http, reads, () => 0) }
}

it('reuses an exact verified representation while rechecking current identity and scope', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(jsonResponse(response())).mockResolvedValueOnce(jsonResponse(response({ unchanged: true, value: null })))
  const { read } = setup(fetch)
  const first = await read(query, 0)
  const second = await read(query, 0, { force: true })
  expect(second.data).toBe(first.data)
  expect(second.data.sessions).toHaveLength(1)
  expect(new URL(fetch.mock.calls[1][0]).searchParams.get('revision')).toBe('a'.repeat(64))
  expect(fetch.mock.calls[1][1].headers['X-CSRF-Token']).toBe(csrfToken)
  expect(fetch.mock.calls).toHaveLength(2)
})

it('rejects an unchanged response with no owned complete value', async () => {
  const { read } = setup(async () => jsonResponse(response({ unchanged: true, value: null })))
  await expect(read(query, 0)).rejects.toMatchObject({ code: 'API_RESPONSE' })
})

it('removes denied private values without treating another resource as signed out', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(jsonResponse(response())).mockResolvedValueOnce(failure('not_found', 404))
  const { read, reads, http } = setup(fetch)
  await read(query, 0)
  await expect(read(query, 0, { force: true })).rejects.toMatchObject({ resourceDenied: true, status: 404 })
  expect(Object.values(reads.states(0))).toEqual([])
  expect(http.generation()).toBe(0)
})

it('cannot adopt a retired envelope or clear a replacement login binding', async () => {
  let http
  const fetch = async () => {
    const value = response()
    return { ...jsonResponse(value), json: async () => {
      queueMicrotask(() => queueMicrotask(() => http.acceptSession({ ...sessionInfo(), csrfToken: 'b'.repeat(64) })))
      return value
    } }
  }
  const configured = setup(fetch)
  http = configured.http
  await expect(configured.read(query, 0)).rejects.toMatchObject({ code: 'SESSION_CHANGED' })
  expect(http.generation()).toBe(1)
  // The old response must not move generation again by remembering its retired cookie.
  expect(http.acceptSession({ ...sessionInfo(), csrfToken: 'b'.repeat(64) }, { adopt: false }).sessionGeneration).toBe(1)
})

it.each(['2026-10-12', '2026-10-20', null])('rejects rows outside the complete requested window: %s', async date => {
  const value = calendarData()
  value.sessions[0].date = date
  const { read } = setup(async () => jsonResponse(response({ value })))
  await expect(read(query, 0)).rejects.toMatchObject({ code: 'API_RESPONSE' })
})


it('reuses a fresh exact query without repeating its business request', async () => {
  const fetch = vi.fn(async () => jsonResponse(response()))
  const { read } = setup(fetch)
  const first = await read(query, 0)
  expect(await read(query, 0)).toBe(first)
  expect(fetch).toHaveBeenCalledTimes(1)
})


it.each(['owner', 'admin', 'trainer'])('caches a complete session detail for %s and drops it after current denial', async role => {
  const identity = sessionInfo()
  const value = sessionDetailData()
  identity.user = { ...identity.user, role, ...(role === 'trainer' ? { trainerId: value.trainer.id } : {}) }
  if (role === 'trainer') value.session.readAccess = 'assigned'
  const query = { view: 'session', subject: value.session.id }
  const scope = { authority: 'b'.repeat(64), clientProfile: true, trainerProfile: true, limitedClient: false, outcomeCorrection: false }
  const fetch = vi.fn().mockResolvedValueOnce(jsonResponse({ identity, ...query, start: null, end: null, scope, revision: 'a'.repeat(64), unchanged: false, value })).mockResolvedValueOnce(failure('not_found', 404))
  const http = createApiClient({ baseUrl: 'https://api.example', fetchImpl: fetch })
  http.acceptSession(identity)
  const reads = createPortalReadState(http.generation)
  const read = portalViews(http, reads, () => 0)
  const [first, concurrent] = await Promise.all([read(query, 0), read(query, 0)])
  expect(first.data.session.exercisePlan[0].name).toBe('Stored Squat')
  expect(concurrent).toBe(first)
  expect(await read(query, 0)).toBe(first)
  expect(fetch).toHaveBeenCalledTimes(1)
  reads.invalidate(0)
  await expect(read(query, 0)).rejects.toMatchObject({ resourceDenied: true })
  expect(Object.keys(reads.states(0))).toEqual([])
})
