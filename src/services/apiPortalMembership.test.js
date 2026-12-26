import { assessmentRevision, assessmentSnapshot } from '../test/assessmentApi.js'
import { shiftCalendarDate } from '../app/calendar.js'
import { directoryPageKey } from './apiPortalDirectory.js'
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
  value.trainerPersonalWrites = true
  value.trainerProfilePolicy = { defaultCountryCode: '+65', trainerTypes: ['Strength & Conditioning', 'Personal Trainer'] }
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
  expect(snapshot.capabilities.trainerPersonalWrites).toBe(true)
  expect(snapshot.accountReads.trainerProfile.items[0]).not.toHaveProperty('publicProfile')
  expect(snapshot.accountReads.trainerProfile.items[0].id).toBe(self)
  expect((await adapter.readDirectoryPage({ resource: 'trainers', subject: self })).scope.authority).toBe(authority)
  expect(fetch.mock.calls.filter(([raw]) => new URL(raw).pathname === '/api/portal/directory')).toHaveLength(1)
  expect(fetch.mock.calls.filter(([raw]) => new URL(raw).pathname === '/auth/email-change')).toHaveLength(1)
  expect(fetch.mock.calls.filter(([raw]) => new URL(raw).pathname === '/me')).toHaveLength(1)
})

// Assemble a Trainer's login response with an unopened client and the two prepared session tabs.
function initialTrainerRead(profile) {
  const { identity, value, subject, scope } = profile
  const context = portalContextData(identity, value)
  const page = { identity, page: 1, pageCount: 1, total: 0, query: '', items: [] }
  const calendar = { viewerId: identity.user.id, sessions: [], clients: [], trainers: [], purchases: [] }
  const sessions = { ...page, period: 'upcoming', status: '', start: null, end: null, businessDate: value.businessDate, value: calendar, details: [] }
  const weeks = Array.from({ length: 4 }, (_, week) => {
    const start = shiftCalendarDate(value.businessDate, week * 7)
    return { identity, view: 'calendar', subject: null, start, end: shiftCalendarDate(start, 6), scope: null, unchanged: false, revision: profile.revision, value: calendar }
  })
  const own = { ...profile, resource: 'trainers', subject: identity.user.trainerId, value: { ...value, clients: [] }, scope: { ...scope, ownAvailability: true } }
  return {
    context, weeks, sessions, email: { change: null }, exerciseDetails: [], contentDetails: [],
    summary: { identity, unread: 0, renewalCount: 0, approvalCount: 0, renewals: [] },
    clients: { ...profile, subject: null, prepared: [{ profile, sessions: ['history', 'upcoming'].map(period => ({ ...sessions, client: subject, period })) }] },
    trainers: { ...own, subject: null, prepared: [{ profile: own }] },
    packages: { ...page, resource: 'packages', subject: null, status: '', category: '', categories: [] },
  }
}

it.each([
  [true, false, 'revisit'], [false, true, 'revisit'], [true, false, 'pending'], [true, false, 'prepared'],
])('rechecks client scope on Trainer access change %s to %s for %s', async (before, after, mode) => {
  const pending = mode === 'pending', prepared = mode === 'prepared'
  let grant = before, release, started
  const dispatched = new Promise(resolve => { started = resolve })
  const query = { resource: 'clients', subject: directoryId(7) }
  const fetch = vi.fn(async raw => {
    const authority = (grant ? 'a' : 'b').repeat(64)
    const identity = { ...sessionInfo(), readCaching: true, user: { ...sessionInfo().user, role: 'trainer', trainerId: directoryId(1), selfProfileAuthority: authority } }
    const value = directoryData()
    value.trainers[0].can_add_client = grant
    value.packages = []
    const path = new URL(raw).pathname
    if (path === '/auth/policy') return jsonResponse({ ...authPolicy, initialRead: prepared })
    if (path === '/me') return jsonResponse(identity)
    if (path === '/api/portal/context') return jsonResponse(portalContextData(identity, value))
    if (path === '/api/portal/summary') return jsonResponse({ identity, unread: 0, renewalCount: 0, approvalCount: 0, renewals: [] })
    if (path === '/api/portal/directory' || path === '/api/portal/initial') {
      const envelope = { identity, ...query, query: '', kind: '', gender: '', page: 1, total: 1, pageCount: 1, status: 'all', trainer: null, trainerChoices: [], typeChoices: [], unchanged: false, revision: authority, scope: { authority, coachingNotes: false, personalWrite: grant, personalNameWrite: false, rates: false, ownAvailability: false }, value }
      if (path === '/api/portal/initial') return jsonResponse(initialTrainerRead(envelope))
      if (pending && grant === before) { started(); await new Promise(resolve => { release = resolve }) }
      return jsonResponse(envelope)
    }
    throw new Error('Unexpected ' + path)
  })
  const adapter = createApiPortalAdapter({ baseUrl: 'https://api.example', fetchImpl: fetch })
  const load = () => adapter.load({ resources: ['directory'], passive: true, fresh: true })
  let first
  if (prepared) {
    await adapter.load({ prepareInitial: true, path: 'clients', calendar: { mode: 'week', date: directoryData().businessDate }, resources: ['directory'] })
    expect(adapter.peekRead({ key: directoryPageKey(query) })?.value.scope.personalWrite).toBe(before)
    expect(fetch.mock.calls.map(([raw]) => new URL(raw).pathname)).toContain('/api/portal/initial')
  } else {
    await load()
    first = adapter.readDirectoryPage(query).catch(error => error.code)
    if (pending) await dispatched
    else expect((await first).scope.personalWrite).toBe(before)
  }
  grant = after
  await load()
  if (pending) { release(); expect(await first).toBe('READ_SUPERSEDED') }
  const latest = await adapter.readDirectoryPage(query)
  expect(latest.scope.personalWrite).toBe(after)
  expect(latest.directory.data.trainers[0].approvalNeeded.addClient).toBe(after)
  const calls = fetch.mock.calls.length
  expect(await adapter.readDirectoryPage(query)).toBe(latest)
  expect(fetch).toHaveBeenCalledTimes(calls)
})

it.each([
  ['1990', 'Annual\tcheck'], ['0090', 'Annual check'], ['0001', 'Annual check'], ['0100', 'Annual check'], ['2001', 'Annual check', true],
])('prepares the Admin dashboard and retains the original v1 answer and birthday for %s', async (year, answer, deferred = false) => {
  const identity = { ...sessionInfo(), readCaching: true, user: { ...sessionInfo().user, role: 'admin' } }
  const authority = 'a'.repeat(64)
  const value = { ...directoryData(), packages: [], businessDate: '2026-10-13', serverAt: '2026-10-13T12:00:00Z' }
  delete value.trainers[0].peak_rate_cents
  delete value.trainers[0].off_peak_rate_cents
  const client = value.clients[0]
  const birthday = year + '-01-02'
  client.people[0].birthday = birthday
  const query = { resource: 'clients', subject: client.id }
  const profile = { ...query, identity, query: '', kind: '', gender: '', page: 1, total: 1, pageCount: 1, status: 'all', trainer: null,
    trainerChoices: [], typeChoices: [], unchanged: false, revision: authority, value,
    scope: { authority, coachingNotes: true, personalWrite: true, personalNameWrite: false, rates: false, ownAvailability: false } }
  const data = initialTrainerRead(profile)
  data.email = null
  data.approvals = { identity, subject: null, page: 1, pageCount: 1, total: 0, items: [] }
  data.trainers = { ...data.trainers, total: 0, value: { ...data.trainers.value, trainers: [] }, prepared: [] }
  const row = data.clients.prepared[0]
  row.notes = { id: client.id, version: client.version, healthNotes: '', remarks: '',
    people: client.people.map(({ id, version }) => ({ id, version, healthNotes: '' })) }
  data.context.sessionOutcomeWrites = true
  const progress = { clientId: client.id, exercises: [], completedByPackage: {} }
  row.progress = deferred ? null : progress
  row.progressDeferred = deferred
  row.assessments = assessmentSnapshot(client, [assessmentRevision({
    form_id: 'health_history', client_birthday: birthday, answers: { physician_visit: answer },
  })])
  const responses = { '/auth/policy': { ...authPolicy, initialRead: true }, '/me': identity,
    '/api/portal/initial': data, '/api/portal/context': data.context,
    [`/api/clients/${client.id}/progress`]: progress }
  const fetchImpl = vi.fn(async raw => jsonResponse(responses[new URL(raw).pathname]))
  const adapter = createApiPortalAdapter({ baseUrl: 'https://api.example', fetchImpl })
  await adapter.load({ prepareInitial: true, path: 'dashboard', calendar: { mode: 'week', date: value.businessDate }, resources: ['directory'] })
  const cachedCalls = fetchImpl.mock.calls.length
  const profileClient = (await adapter.readDirectoryPage(query)).items[0]
  expect(profileClient.people[0].birthday).toBe(birthday)
  const forms = await adapter.readClientAssessments(profileClient)
  expect(forms.people[0].assessments.health_history).toMatchObject({ clientBirthday: birthday, answers: { physician_visit: answer } })
  const progressRequests = () => fetchImpl.mock.calls.filter(([raw]) => new URL(raw).pathname.endsWith('/progress'))
  expect(progressRequests()).toHaveLength(0)
  expect(fetchImpl).toHaveBeenCalledTimes(cachedCalls)
  const input = { id: client.id, includeCounts: true }
  const current = await adapter.readClientProgress(input)
  expect(current).toEqual({ exercises: [], completedByPackage: {} })
  expect(await adapter.readClientProgress(input)).toBe(current)
  expect(progressRequests()).toHaveLength(deferred ? 1 : 0)
})
