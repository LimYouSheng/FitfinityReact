import { portalContextData } from '../test/directory.js'
import { expect, it, vi } from 'vitest'
import { createApiPortalAdapter } from './apiPortalAdapter.js'
import { authPolicy, jsonResponse, sessionInfo } from '../test/api.js'
import { directoryData, directoryId } from '../test/directory.js'
import { calendarData } from '../test/sessionReads.js'
import { businessClock } from '../app/clock.js'

it('reuses fresh Trainer pages and rechecks membership on explicit lifecycle refresh', async () => {
  let revoked = false
  const identity = sessionInfo()
  identity.user = { ...identity.user, role: 'trainer', trainerId: directoryId(1) }
  const directory = () => ({ ...directoryData(), serverAt: new Date().toISOString(), businessDate, packages: [], ...(revoked ? { clients: [] } : {}) })
  const businessDate = businessClock(new Date()).date
  const fetch = vi.fn(async url => {
    const path = new URL(url).pathname
    if (path === '/auth/policy') return jsonResponse(authPolicy)
    if (path === '/me') return jsonResponse(identity)
    if (path === '/api/directory') return jsonResponse(directory())
    if (path === '/api/portal/directory') return jsonResponse({ identity, resource: 'clients', subject: null, page: 1, pageCount: 1, total: revoked ? 0 : 1, query: '', status: 'all', kind: '', gender: '', trainer: null, trainerChoices: [], typeChoices: [], value: directory() })
    if (path === '/api/portal/sessions') {
      const value = calendarData()
      value.sessions[0] = { ...value.sessions[0], readAccess: 'assigned', date: businessDate }
      if (revoked) { value.sessions = []; value.clients = []; value.trainers = []; value.purchases = [] }
      return jsonResponse({ identity, page: 1, pageCount: 1, total: revoked ? 0 : 1, query: '', period: 'upcoming', status: '', start: null, end: null, businessDate, value })
    }
    throw new Error(`Unexpected request ${url}`)
  })
  const adapter = createApiPortalAdapter({ baseUrl: 'https://api.example', fetchImpl: fetch })
  await adapter.load({ resources: ['directory'], path: 'account' })
  expect((await adapter.readDirectoryPage({ resource: 'clients' })).items).toHaveLength(1)
  expect((await adapter.readSessionPage({})).items).toHaveLength(1)
  const cachedCalls = fetch.mock.calls.length
  await adapter.readDirectoryPage({ resource: 'clients' })
  await adapter.readSessionPage({})
  expect(fetch).toHaveBeenCalledTimes(cachedCalls)
  revoked = true
  await adapter.load({ resources: ['directory'], path: 'account', fresh: true })
  expect((await adapter.readDirectoryPage({ resource: 'clients' })).items).toEqual([])
  expect((await adapter.readSessionPage({})).items).toEqual([])
  for (const path of ['/api/portal/directory', '/api/portal/sessions']) expect(fetch.mock.calls.filter(([url]) => new URL(url).pathname === path)).toHaveLength(2)
})


it.each(['clientService', 'trainerService'])('rejects stale-generation legacy %s reads before identity or private requests', async service => {
  const { createPortalServices } = await import('./portalService.js')
  const fetch = vi.fn(async () => { throw new Error('An obsolete caller must not dispatch') })
  const services = createPortalServices(createApiPortalAdapter({ fetchImpl: fetch })).forSession(999)
  for (const operation of ['getAll', ...(service === 'trainerService' ? ['getActive'] : []), 'getById']) await expect(services[service][operation](operation === 'getById' ? { id: directoryId(1) } : {})).rejects.toMatchObject({ code: 'SESSION_CHANGED' })
  expect(fetch).not.toHaveBeenCalled()
})

it('retires an in-flight self profile when a newer verified identity changes its grants', async () => {
  const self = directoryId(1), query = { resource: 'trainers', subject: self }
  let proof = 'a', release, onStart, profiles = 0, identities = 0
  const started = new Promise(resolve => { onStart = resolve })
  const identity = p => ({ ...sessionInfo(), readCaching: true, user: { ...sessionInfo().user, role: 'trainer', trainerId: self, selfProfileAuthority: p.repeat(64) } })
  const directory = p => ({ ...directoryData(), clients: [], packages: [], trainers: [{ ...directoryData().trainers[0], approve_availability: p === 'b' }] })
  const fetch = vi.fn(async raw => {
    const url = new URL(raw)
    if (url.pathname === '/auth/policy') return jsonResponse(authPolicy)
    if (url.pathname === '/me') { identities++; return jsonResponse(identity(proof)) }
    if (url.pathname === '/api/portal/context') return jsonResponse(portalContextData(identity(proof), directory(proof)))
    if (url.pathname === '/api/portal/summary') return jsonResponse({ identity: identity(proof), unread: 0, renewalCount: 0, approvalCount: 0, renewals: [] })
    if (url.pathname === '/api/portal/directory') {
      const p = proof
      const envelope = { identity: identity(p), ...query, page: 1, pageCount: 1, total: 1, query: '', status: 'all', kind: '', gender: '', trainer: null, trainerChoices: [], typeChoices: [], revision: p.repeat(64), unchanged: false, scope: { coachingNotes: false, personalWrite: true, personalNameWrite: false, rates: true, ownAvailability: true, authority: p.repeat(64) }, value: directory(p) }
      profiles++
      if (profiles === 1) { onStart(); return new Promise(resolve => { release = () => resolve(jsonResponse(envelope)) }) }
      return jsonResponse(envelope)
    }
    throw new Error(`Unexpected request ${raw}`)
  })
  const adapter = createApiPortalAdapter({ baseUrl: 'https://api.example', fetchImpl: fetch })
  const load = () => adapter.load({ resources: ['directory'], passive: true, fresh: true })
  await load()
  const old = adapter.readDirectoryPage(query).catch(error => error.code)
  await started
  proof = 'b'
  const latest = await load()
  const fresh = adapter.readDirectoryPage(query)
  release()
  expect(latest.user.selfProfileAuthority).toBe('b'.repeat(64))
  expect(await old).toBe('READ_SUPERSEDED')
  expect((await fresh).scope.authority).toBe('b'.repeat(64))
  expect([identities, profiles]).toEqual([2, 2])
})

it('starts Trainer profile and email at login and reuses the exact profile on first navigation', async () => {
  const value = { ...directoryData(), clients: [], packages: [], readCaching: true }
  const self = value.trainers[0].id, authority = 'c'.repeat(64)
  const identity = { ...sessionInfo(), readCaching: true, user: { ...sessionInfo().user, role: 'trainer', trainerId: self, selfProfileAuthority: authority } }
  let releaseProfile, releaseDirectory, emailStarted = false
  const fetch = vi.fn(async raw => {
    const url = new URL(raw)
    if (url.pathname === '/auth/policy') return jsonResponse(authPolicy)
    if (url.pathname === '/me') return jsonResponse(identity)
    if (url.pathname === '/auth/email-change') { emailStarted = true; return jsonResponse({ change: null }) }
    if (url.pathname === '/api/portal/context') return new Promise(resolve => { releaseDirectory = () => resolve(jsonResponse(portalContextData(identity, value))) })
    if (url.pathname === '/api/portal/summary') return jsonResponse({ identity, unread: 0, renewalCount: 0, approvalCount: 0, renewals: [] })
    if (url.pathname === '/api/portal/directory') return new Promise(resolve => { releaseProfile = () => resolve(jsonResponse({ identity, resource: 'trainers', subject: self, page: 1, pageCount: 1, total: 1, query: '', status: 'all', kind: '', gender: '', trainer: null, trainerChoices: [], typeChoices: [], revision: 'a'.repeat(64), unchanged: false, scope: { coachingNotes: false, personalWrite: true, personalNameWrite: false, rates: true, ownAvailability: true, authority }, value })) })
    throw new Error(`Unexpected request ${raw}`)
  })
  const adapter = createApiPortalAdapter({ baseUrl: 'https://api.example', fetchImpl: fetch })
  const loading = adapter.load({ resources: ['directory'], path: 'account' })
  await vi.waitFor(() => expect([Boolean(releaseProfile), Boolean(releaseDirectory), emailStarted]).toEqual([true, true, true]))
  const earlyClick = adapter.readDirectoryPage({ resource: 'trainers', subject: self })
  releaseProfile(); releaseDirectory()
  const snapshot = await loading
  expect((await earlyClick).items[0].id).toBe(self)
  expect(snapshot.accountReads.trainerProfile.items[0].id).toBe(self)
  expect((await adapter.readDirectoryPage({ resource: 'trainers', subject: self })).scope.authority).toBe(authority)
  expect(fetch.mock.calls.filter(([raw]) => new URL(raw).pathname === '/api/portal/directory')).toHaveLength(1)
  expect(fetch.mock.calls.filter(([raw]) => new URL(raw).pathname === '/auth/email-change')).toHaveLength(1)
  expect(fetch.mock.calls.filter(([raw]) => new URL(raw).pathname === '/me')).toHaveLength(1)
})
