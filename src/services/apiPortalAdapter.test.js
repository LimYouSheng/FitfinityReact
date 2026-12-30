import { businessClock } from '../app/clock.js'
import { calendarData } from '../test/sessionReads.js'
import { directoryData, directoryId, emptyDirectory, portalContextData } from '../test/directory.js'
import { afterEach, expect, it, vi } from 'vitest'
import { createConfiguredPortalServices } from './defaultPortalServices.js'
import { createPortalServices } from './portalService.js'
import { createApiPortalAdapter } from './apiPortalAdapter.js'
import { directoryPageKey } from './apiPortalDirectory.js'
import { authPolicy, challenge, csrfToken, failure, jsonResponse, sessionInfo } from '../test/api.js'

const adminBody = { name: 'New Admin', email: 'new@example.test', phone_country_code: '+65', phone_number: '91234567', birthday: '1990-01-01', gender: 'Other' }
afterEach(() => vi.restoreAllMocks())
const make = fetchImpl => createApiPortalAdapter({ baseUrl: 'https://api.example', fetchImpl })

const retiredReportActions = ['reviewReportEmail', 'sendReportEmail', 'retryReportEmail', 'recoverReportEmail']

it('provides PDF sharing without report email commands in the API adapter', () => {
  const adapter = make(vi.fn())
  expect(adapter.prepareReportSharing).toBeTypeOf('function')
  for (const name of retiredReportActions) expect(adapter).not.toHaveProperty(name)
})

it('keeps old email actions off the portal even when an older adapter supplies them', () => {
  const legacy = Object.fromEntries(retiredReportActions.map(name => [name, vi.fn()]))
  const services = createPortalServices({ ...legacy, prepareReportSharing: vi.fn() })
  for (const surface of [services, services.forSession(1)]) {
    expect(surface.prepareReportSharing).toBeTypeOf('function')
    for (const name of retiredReportActions) expect(surface).not.toHaveProperty(name)
  }
})

it('rechecks both mounted Trainer profiles without withdrawing independent access on a wake or a grant change', async () => {
  const source = { ...directoryData(), packages: [] }
  source.trainers[0].can_add_client = true
  const trainer = source.trainers[0], client = source.clients[0]
  const [original] = client.purchases
  client.purchases.push({ ...original, id: directoryId(8), stage: 'queued', used: 0, start_date: '2026-12-01', end_date: '2027-02-28', schedule: [] })
  client.trainer_id = original.trainer_id = original.purchased_trainer_id = directoryId(9)
  const identity = { ...sessionInfo(), readCaching: true,
    user: { ...sessionInfo().user, role: 'trainer', trainerId: trainer.id, selfProfileAuthority: 'a'.repeat(64) } }
  const fetchImpl = vi.fn(async raw => {
    const { pathname, searchParams } = new URL(raw)
    if (pathname === '/auth/policy') return jsonResponse(authPolicy)
    if (pathname === '/me') return jsonResponse(identity)
    if (pathname === '/api/portal/context') return jsonResponse(portalContextData(identity, source))
    if (pathname === '/api/portal/summary') return jsonResponse({ identity, unread: 0, renewalCount: 0, approvalCount: 0, renewals: [] })
    if (pathname === '/api/portal/alerts') return jsonResponse({ cursor: 'after', messages: [] })
    if (pathname === '/api/portal/directory') {
      const resource = searchParams.get('resource'), subject = searchParams.get('subject')
      const scope = { authority: identity.user.selfProfileAuthority, personalWrite: true, personalNameWrite: false,
        coachingNotes: resource === 'clients', temporaryCover: resource === 'clients', rates: false, ownAvailability: false }
      return jsonResponse({ identity, resource, subject, revision: 'b'.repeat(64), unchanged: false, scope, page: 1, pageCount: 1,
        total: 1, query: '', status: 'all', kind: '', gender: '', trainer: null, trainerChoices: [], typeChoices: [],
        value: resource === 'clients' ? source : { ...source, clients: [] } })
    }
    throw new Error('Unexpected request ' + pathname)
  })
  const services = createPortalServices(make(fetchImpl))
  await services.load({ resources: [] })
  const events = { clients: [], trainers: [] }
  const keys = {}, invalidated = []
  for (const [resource, subject] of [['clients', client.id], ['trainers', trainer.id]]) {
    const key = directoryPageKey({ resource, subject })
    keys[resource] = key
    await services.readDirectoryPage({ resource, subject })
    expect(services.peekRead({ key }).value.scope.authority).toBe('a'.repeat(64))
    await services.observeRead({ key, onChange: event => {
      if (!event?.invalidated) return
      events[resource].push(event)
      invalidated.push(services.peekRead({ key }))
    } })
  }
  await services.readMessageAlerts({ cursor: 'before', recheckAssignments: true })
  expect(events.clients).toEqual([{ invalidated: true, assignment: true, recheckAuthority: true }])
  await services.readDirectoryPage({ resource: 'clients', subject: client.id })
  identity.user = { ...identity.user, selfProfileAuthority: 'c'.repeat(64) }
  trainer.can_manage_packages = true
  const next = await services.load({ resources: [], fresh: true })
  expect(next.user.selfProfileAuthority).toBe(identity.user.selfProfileAuthority)
  for (const changes of Object.values(events)) {
    expect(changes.at(-1)).toEqual({ invalidated: true, recheckAuthority: true })
    expect(changes.some(change => change.withhold)).toBe(false)
  }
  // A full foreground refresh also fetches the Trainer's own updated profile.
  // The old entries must already be unavailable when each listener runs.
  expect(services.peekRead({ key: keys.clients })).toBeNull()
  const updated = services.peekRead({ key: keys.trainers })
  expect(updated.value.scope.authority).toBe(identity.user.selfProfileAuthority)
  expect(updated.value.items[0].approvalNeeded.managePackages).toBe(true)
  // A passive wake rechecks grants without warming the profile in advance.
  await services.load({ resources: [], passive: true, recheckGrants: 'signal', fresh: true })
  expect(events.trainers.at(-1)).toEqual({ invalidated: true, recheckAuthority: true })
  for (const key of Object.values(keys)) expect(services.peekRead({ key })).toBeNull()
  expect(invalidated.length).toBeGreaterThanOrEqual(4)
  for (const previous of invalidated) expect(previous).toBeNull()
})

it('continues independent roster warming after a session page service failure', async () => {
  const identity = { ...sessionInfo(), user: { ...sessionInfo().user, role: 'admin' } }
  const directory = { ...emptyDirectory(), readCaching: true, sessionReads: true, personalMessages: true }
  const fetch = vi.fn(async raw => {
    const url = new URL(raw)
    if (url.pathname === '/auth/policy') return jsonResponse(authPolicy)
    if (url.pathname === '/me') return jsonResponse(identity)
    if (url.pathname === '/api/directory') return jsonResponse(directory)
    if (url.pathname === '/api/portal/summary') return jsonResponse({ identity, unread: 0, renewalCount: 0, approvalCount: 0, renewals: [] })
    if (url.pathname === '/api/portal/view') return jsonResponse({ identity, view: 'calendar', subject: null, start: url.searchParams.get('start'), end: url.searchParams.get('end'), scope: null, unchanged: false, revision: 'a'.repeat(64), value: { viewerId: identity.user.id, sessions: [], clients: [], trainers: [], purchases: [] } })
    if (url.pathname === '/api/portal/sessions') return failure('service_unavailable', 503)
    if (url.pathname === '/api/portal/directory') return jsonResponse({ identity, resource: url.searchParams.get('resource'), subject: null, page: 1, pageCount: 1, total: 0, query: '', status: 'all', kind: '', gender: '', trainer: null, trainerChoices: [], typeChoices: [], value: directory })
    throw new Error(`Unexpected request ${raw}`)
  })
  const adapter = make(fetch)
  await adapter.load({ path: 'dashboard', calendar: { mode: 'week', date: '2026-10-20' }, resources: ['calendar'] })
  await vi.waitFor(() => expect(fetch.mock.calls.filter(([raw]) => new URL(raw).pathname === '/api/portal/directory')).toHaveLength(2))
  const before = fetch.mock.calls.length
  await adapter.load({ path: 'dashboard', calendar: { mode: 'week', date: '2026-10-20' }, resources: ['calendar'] })
  expect(fetch.mock.calls.slice(before).filter(([raw]) => new URL(raw).pathname === '/api/portal/sessions')).toHaveLength(0)
})

it('does not fetch private resources when daily verification is required', async () => {
  const fetch = vi.fn(async url => jsonResponse(url.endsWith('/auth/policy') ? authPolicy : { ...sessionInfo(), dailyMfa: { state: 'locked', nextCheckAt: null, serverTime: new Date().toISOString() } }))
  const services = createConfiguredPortalServices({ mode: 'api', baseUrl: 'https://api.example', fetchImpl: fetch })
  const snapshot = await services.load()
  expect(snapshot.dailyMfa.state).toBe('locked')
  expect(snapshot.data).toBeNull()
  expect(fetch.mock.calls.map(([url]) => new URL(url).pathname)).toEqual(['/auth/policy', '/me'])
  expect(services.forSession(snapshot.sessionGeneration).verifyDailyMfa).toEqual(expect.any(Function))
})

it('uses verified live identity without reading or writing demo storage', async () => {
  const read = vi.spyOn(Storage.prototype, 'getItem'), write = vi.spyOn(Storage.prototype, 'setItem')
  const fetch = vi.fn(async url => jsonResponse(url.endsWith('/auth/policy') ? authPolicy : url.endsWith('/api/directory') ? emptyDirectory() : sessionInfo()))
  const services = createConfiguredPortalServices({ mode: 'api', baseUrl: 'https://api.example', fetchImpl: fetch })
  const snapshot = await services.load()
  expect(snapshot.user.email).toBe('owner@example.test')
  expect(snapshot).toMatchObject({ data: { clients: [], trainers: [], packages: [] }, capabilities: { demoControls: false, staffWorkflows: true, apiBackedWorkflows: true } })
  expect(read).not.toHaveBeenCalled(); expect(write).not.toHaveBeenCalled()
  for (const remuneration of [false, true]) {
    const dangerZone = { trainerRates: !remuneration, remuneration, trainerGrants: false, resetTrainerAuthenticators: false }
    const identity = { ...sessionInfo(), user: { ...sessionInfo().user, role: 'admin', dangerZone } }
    const authorized = make(async url => jsonResponse(url.endsWith('/auth/policy') ? authPolicy
      : url.endsWith('/api/directory') ? { ...emptyDirectory(), trainerRateWrites: true, remunerationWorkflows: remuneration } : identity))
    const admin = await authorized.load()
    expect(admin.capabilities).toMatchObject({ trainerRateWrites: !remuneration, remunerationWorkflows: remuneration })
  }
})
it('shows sign-in only for terminal expiry and does not hide backend failures', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(jsonResponse(authPolicy)).mockResolvedValueOnce(failure('SESSION_EXPIRED')).mockResolvedValueOnce(failure('service_unavailable', 503))
  const adapter = make(fetch)
  expect((await adapter.load()).user).toBe(null)
  await expect(adapter.load()).rejects.toMatchObject({ code: 'service_unavailable' })
})
it('fails closed on unknown mode and invalid API policy', async () => {
  await expect(createConfiguredPortalServices({ mode: 'production-typo' }).load()).rejects.toThrow('Unknown staff portal mode')
  await expect(make(vi.fn().mockResolvedValue(jsonResponse({ password: {} }))).load()).rejects.toMatchObject({ code: 'API_RESPONSE' })
})
it('uses the backend challenge, recovery and password contracts without caller authority', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(jsonResponse(challenge('NEW_PASSWORD_REQUIRED'))).mockResolvedValueOnce(jsonResponse(challenge('MFA_SETUP'))).mockResolvedValueOnce(jsonResponse(sessionInfo())).mockResolvedValueOnce(jsonResponse({ message: 'If eligible, check your email.' })).mockResolvedValueOnce(jsonResponse({ passwordReset: true, signedOut: true }))
  const adapter = make(fetch)
  await adapter.session({ operation: 'signIn', input: { identifier: ' owner@example.test ', password: 'unchanged:Test password!' } })
  await adapter.session({ operation: 'challenge', input: { newPassword: 'long-separator-passphrase' } })
  await adapter.session({ operation: 'challenge', input: { code: '123456' } })
  await adapter.session({ operation: 'forgotPassword', input: { identifier: 'owner@example.test' } })
  await adapter.session({ operation: 'resetPassword', input: { code: '123456', newPassword: 'new-separator-passphrase', confirmation: 'new-separator-passphrase' } })
  expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ email: 'owner@example.test', password: 'unchanged:Test password!' })
  expect(JSON.parse(fetch.mock.calls[4][1].body)).toEqual({ code: '123456', newPassword: 'new-separator-passphrase' })
  expect(fetch.mock.calls.every(([, options]) => options.credentials === 'include')).toBe(true)
})
it('changes a password with CSRF and clears the session after the server signs out', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(jsonResponse(sessionInfo())).mockResolvedValueOnce(jsonResponse({ passwordChanged: true, signedOut: true })), adapter = make(fetch)
  const result = await adapter.session({ operation: 'changePassword', input: { currentPassword: 'old', newPassword: 'new-separator-password', confirmation: 'new-separator-password' } })
  expect(result.signedOut).toBe(true)
  expect(fetch.mock.calls[1][1].headers['X-CSRF-Token']).toBe(csrfToken)
  expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ currentPassword: 'old', newPassword: 'new-separator-password' })
})
it('signs out after access expiry without consuming a refresh', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(jsonResponse({ csrfToken })).mockResolvedValueOnce(jsonResponse({ signedOut: true })), adapter = make(fetch)
  await adapter.session({ operation: 'signOut', input: {} })
  expect(fetch.mock.calls.map(([url]) => new URL(url).pathname)).toEqual(['/auth/session', '/auth/sign-out'])
  expect(fetch.mock.calls[1][1].headers['X-CSRF-Token']).toBe(csrfToken)
})
it('does not claim successful logout when the request failed', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(jsonResponse({ csrfToken })).mockRejectedValueOnce(new Error('offline')), adapter = make(fetch)
  await expect(adapter.session({ operation: 'signOut', input: {} })).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
})
it('denies mock reset, identity switching and unimplemented domains without any request', async () => {
  const fetch = vi.fn(), adapter = make(fetch)
  await expect(adapter.reset()).rejects.toMatchObject({ code: 'OPERATION_UNAVAILABLE' })
  await expect(adapter.session({ operation: 'switchDemoIdentity', input: { userId: 'owner' } })).rejects.toMatchObject({ code: 'OPERATION_UNAVAILABLE' })
  await expect(adapter.invoke({ service: 'clientService', operation: 'deactivatePackage', input: { id: 'unavailable', options: {} } })).rejects.toMatchObject({ code: 'INVALID_REQUEST' })
  await expect(adapter.invoke({ service: 'clientService', operation: 'reactivatePackage', input: { id: 'unavailable', options: {} } })).rejects.toMatchObject({ code: 'INVALID_REQUEST' })
  await expect(adapter.invoke({ service: 'clientService', operation: 'deactivate', input: { id: 'unavailable' } })).rejects.toMatchObject({ code: 'INVALID_REQUEST' })
  expect(fetch).not.toHaveBeenCalled()
})
it('coalesces initial loads and recovers from a failed policy request', async () => {
  const fetch = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(jsonResponse(authPolicy)).mockResolvedValueOnce(jsonResponse(sessionInfo())).mockResolvedValueOnce(jsonResponse(emptyDirectory()))
  const adapter = make(fetch)
  await expect(adapter.load()).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
  const [one, two] = await Promise.all([adapter.load(), adapter.load()])
  expect(one).toEqual(two); expect(fetch).toHaveBeenCalledTimes(4)
})
it('rejects unsupported MFA and missing enrollment secrets', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(jsonResponse(challenge('SMS_MFA'))).mockResolvedValueOnce(jsonResponse({ ...challenge('MFA_SETUP'), secretCode: null }))
  const adapter = make(fetch)
  for (let index = 0; index < 2; index++) await expect(adapter.session({ operation: 'signIn', input: { identifier: 'owner@example.test', password: 'password' } })).rejects.toMatchObject({ code: 'API_RESPONSE' })
})

it.each(['createAdmin', 'changePassword', 'signOut'])('binds %s to its rendered session across preflight and permits a fresh action', async operation => {
  let token = csrfToken
  const fetch = vi.fn(async (url, options) => {
    if (options.method === 'POST') return jsonResponse(operation === 'createAdmin'
      ? { id: 'created', name: 'New Admin', email: 'new@example.test', role: 'admin', invitation: 'sent' }
      : { signedOut: true })
    return jsonResponse(url.endsWith('/auth/policy') ? authPolicy : url.endsWith('/api/directory') ? emptyDirectory() : { ...sessionInfo(), csrfToken: token })
  })
  const services = createPortalServices(make(fetch))
  const before = await services.load(), old = services.forSession(before.sessionGeneration)
  const action = scoped => operation === 'createAdmin' ? scoped.staffService.createAdmin({ body: adminBody, requestKey: 'stable-key' })
    : operation === 'changePassword' ? scoped.auth.changePassword({ currentPassword: 'old', newPassword: 'replacement-passphrase' }) : scoped.auth.signOut()
  token = 'b'.repeat(64)
  await expect(action(old)).rejects.toMatchObject({ code: 'SESSION_CHANGED' })
  expect(fetch.mock.calls.filter(([, options]) => options.method === 'POST')).toHaveLength(0)
  const current = await services.load()
  // A stale callback remains stale even after the adapter has loaded the replacement.
  const calls = fetch.mock.calls.length
  await expect(action(old)).rejects.toMatchObject({ code: 'SESSION_CHANGED' })
  expect(fetch).toHaveBeenCalledTimes(calls)
  await action(services.forSession(current.sessionGeneration))
  const posts = fetch.mock.calls.filter(([, options]) => options.method === 'POST')
  expect(posts).toHaveLength(1)
  expect(posts[0][1].headers['X-CSRF-Token']).toBe(token)
  expect(JSON.parse(posts[0][1].body)).not.toHaveProperty('expectedGeneration')
})

it.each(['signOut', 'changePassword', 'resetPassword', 'challenge', 'signIn', 'forgotPassword'])('rejects delayed %s completion after a newer verified login', async operation => {
  let token = csrfToken, finish, started
  const entered = new Promise(resolve => { started = resolve })
  const paths = { signOut: '/auth/sign-out', changePassword: '/auth/change-password', resetPassword: '/auth/reset-password', challenge: '/auth/challenge', signIn: '/auth/sign-in', forgotPassword: '/auth/forgot-password' }
  const inputs = {
    signOut: {}, changePassword: { currentPassword: 'old', newPassword: 'replacement-passphrase' },
    resetPassword: { code: '123456', newPassword: 'replacement-passphrase' }, challenge: { code: '123456' },
    signIn: { identifier: 'owner@example.test', password: 'old-password' }, forgotPassword: { identifier: 'owner@example.test' },
  }
  const fetch = vi.fn(async url => {
    if (new URL(url).pathname === paths[operation]) { started(); return new Promise(resolve => { finish = resolve }) }
    if (url.endsWith('/api/staff/admins')) return jsonResponse({ id: 'new', name: 'Current', email: 'current@example.test', role: 'admin', invitation: 'sent' })
    return jsonResponse(url.endsWith('/auth/policy') ? authPolicy : url.endsWith('/api/directory') ? emptyDirectory() : { ...sessionInfo(), csrfToken: token })
  })
  const services = createPortalServices(make(fetch)), before = await services.load()
  const old = services.forSession(before.sessionGeneration).auth[operation](inputs[operation])
  const rejected = expect(old).rejects.toMatchObject({ code: 'SESSION_CHANGED' })
  await entered
  token = 'b'.repeat(64)
  const current = await services.load()
  const result = operation === 'challenge' ? sessionInfo() : operation === 'signIn' ? challenge() : operation === 'forgotPassword' ? { message: 'Check your email.' } : { signedOut: true }
  finish(jsonResponse(result)); await rejected
  await services.forSession(current.sessionGeneration).staffService.createAdmin({ body: { ...adminBody, name: 'Current', email: 'current@example.test' }, requestKey: 'current-key' })
  expect(fetch.mock.calls.at(-1)[1].headers['X-CSRF-Token']).toBe(token)
  expect(fetch.mock.calls.filter(([url]) => new URL(url).pathname === paths[operation])).toHaveLength(1)
})

it('does not let a pending anonymous account read erase completed MFA', async () => {
  let release, entered, signedIn = false
  const waiting = new Promise(resolve => { entered = resolve })
  const fetch = vi.fn(async (url, options) => {
    if (url.endsWith('/auth/policy')) return jsonResponse(authPolicy)
    if (url.endsWith('/auth/sign-in')) return jsonResponse(challenge())
    if (url.endsWith('/auth/challenge')) { signedIn = true; return jsonResponse(sessionInfo()) }
    if (url.endsWith('/api/directory')) return jsonResponse(emptyDirectory())
    if (url.endsWith('/me') && !signedIn) { entered(); return new Promise(resolve => { release = resolve }) }
    if (options.method === 'POST') return jsonResponse({ id: 'new', name: 'Current', email: 'current@example.test', role: 'admin', invitation: 'sent' })
    return jsonResponse(sessionInfo())
  })
  const adapter = make(fetch)
  await adapter.session({ operation: 'signIn', input: { identifier: 'owner@example.test', password: 'old-password' } })
  const anonymous = adapter.load(), rejected = expect(anonymous).rejects.toMatchObject({ code: 'SESSION_CHANGED' })
  await waiting
  await adapter.session({ operation: 'challenge', input: { code: '123456' } })
  // Account loading for the completed login cannot join the held anonymous read.
  const current = await adapter.load()
  release(failure('SESSION_EXPIRED')); await rejected
  expect(current.user.role).toBe('owner')
  await createPortalServices(adapter).forSession(current.sessionGeneration).staffService.createAdmin({ body: { ...adminBody, name: 'Current', email: 'current@example.test' }, requestKey: 'current-key' })
  expect(fetch.mock.calls.filter(([url]) => url.endsWith('/auth/challenge'))).toHaveLength(1)
})

const packageDraft = { name: 'Custom', total: 18, status: 'active' }
const packageRecord = { id: '10000000-0000-4000-8000-000000000099', version: 1, revision: 1, name: 'Custom', total_sessions: 18, validity_days: 135, status: 'active' }
const savePackageRequest = draft => ({ service: 'packageService', operation: 'save', input: { draft: draft ?? packageDraft } })

it.each(['owner', 'admin'])('saves a package for %s with CSRF and a stable server receipt key', async role => {
  const fetch = vi.fn(async (url, options) => jsonResponse(options.method === 'POST' ? packageRecord : { ...sessionInfo(), user: { ...sessionInfo().user, role } }))
  const result = await make(fetch).invoke(savePackageRequest())
  expect(result).toMatchObject({ id: packageRecord.id, total: 18, validityDays: 135 })
  const [, post] = fetch.mock.calls.at(-1)
  expect(post.headers['X-CSRF-Token']).toBe(csrfToken)
  expect(post.headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/)
  expect(JSON.parse(post.body)).toEqual({ draft: packageDraft })
})
it('denies trainer package writes before a mutation', async () => {
  const fetch = vi.fn(async () => jsonResponse({ ...sessionInfo(), user: { ...sessionInfo().user, role: 'trainer' } }))
  await expect(make(fetch).invoke(savePackageRequest())).rejects.toMatchObject({ code: 'forbidden' })
  expect(fetch).toHaveBeenCalledTimes(1)
})
it('binds package writes to the rendered login even when the cookie changes during preflight', async () => {
  let token = csrfToken
  const fetch = vi.fn(async url => jsonResponse(url.endsWith('/auth/policy') ? authPolicy : url.endsWith('/api/directory') ? emptyDirectory() : { ...sessionInfo(), csrfToken: token }))
  const adapter = make(fetch), snapshot = await adapter.load()
  token = 'b'.repeat(64)
  await expect(adapter.invoke(savePackageRequest(), { expectedGeneration: snapshot.sessionGeneration })).rejects.toMatchObject({ code: 'SESSION_CHANGED' })
  expect(fetch.mock.calls.some(([, options]) => options.method === 'POST')).toBe(false)
})
it('reconciles a lost package response without issuing a second mutation', async () => {
  const fetch = vi.fn(async (url, options) => {
    if (options.method === 'POST') throw new Error('Response lost after commit')
    return jsonResponse(url.includes('/packages/saves/') ? packageRecord : sessionInfo())
  })
  const adapter = make(fetch)
  await expect(adapter.invoke(savePackageRequest())).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
  expect(await adapter.invoke(savePackageRequest())).toMatchObject({ id: packageRecord.id })
  const posts = fetch.mock.calls.filter(([, options]) => options.method === 'POST')
  expect(posts).toHaveLength(1)
  expect(fetch.mock.calls.at(-1)[0]).toContain(posts[0][1].headers['Idempotency-Key'])
})
it('retries the identical package key only after a receipt read proves no committed save', async () => {
  let posts = 0
  const fetch = vi.fn(async (url, options) => {
    if (url.includes('/packages/saves/')) return failure('not_found', 404)
    if (options.method === 'POST') { if (++posts === 1) throw new Error('Not received'); return jsonResponse(packageRecord) }
    return jsonResponse(sessionInfo())
  })
  const adapter = make(fetch)
  await expect(adapter.invoke(savePackageRequest())).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
  await adapter.invoke(savePackageRequest())
  const keys = fetch.mock.calls.filter(([, options]) => options.method === 'POST').map(([, options]) => options.headers['Idempotency-Key'])
  expect(keys).toHaveLength(2); expect(new Set(keys).size).toBe(1)
  expect(fetch.mock.calls.at(-2)[0]).toContain('/packages/saves/')
})
it('blocks changed values while the previous package command is uncertain', async () => {
  const fetch = vi.fn(async (url, options) => { if (options.method === 'POST') throw new Error('offline'); return jsonResponse(sessionInfo()) })
  const adapter = make(fetch)
  await expect(adapter.invoke(savePackageRequest())).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
  await expect(adapter.invoke(savePackageRequest({ ...packageDraft, name: 'Another' }))).rejects.toMatchObject({ code: 'SAVE_UNCERTAIN' })
  expect(fetch.mock.calls.filter(([, options]) => options.method === 'POST')).toHaveLength(1)
})
it('does not accept malformed package evidence or resend an uncertain command', async () => {
  const fetch = vi.fn(async (url, options) => jsonResponse(options.method === 'POST' ? { ...packageRecord, total_sessions: 0 } : url.includes('/packages/saves/') ? packageRecord : sessionInfo()))
  const adapter = make(fetch)
  await expect(adapter.invoke(savePackageRequest())).rejects.toMatchObject({ code: 'API_RESPONSE' })
  expect(await adapter.invoke(savePackageRequest())).toMatchObject({ total: 18 })
  expect(fetch.mock.calls.filter(([, options]) => options.method === 'POST')).toHaveLength(1)
})

it.each([false, true])('post-write refresh cannot reuse a snapshot begun before the write (lost response: %s)', async lost => {
  let releaseOld, signalStarted, directoryReads = 0, writes = 0
  const started = new Promise(resolve => { signalStarted = resolve })
  const fetch = vi.fn(async (url, options) => {
    if (url.endsWith('/auth/policy')) return jsonResponse(authPolicy)
    if (url.endsWith('/me')) return jsonResponse(sessionInfo())
    if (url.endsWith('/api/directory')) {
      if (++directoryReads === 1) return new Promise(resolve => { releaseOld = () => resolve(jsonResponse(emptyDirectory())); signalStarted() })
      return jsonResponse({ ...emptyDirectory(), packages: [packageRecord] })
    }
    if (options.method === 'POST' && url.endsWith('/api/packages')) {
      writes++
      if (lost) throw new Error('Lost committed response')
      return jsonResponse(packageRecord)
    }
    throw new Error(`Unexpected request: ${url}`)
  })
  const services = createPortalServices(make(fetch))
  const beforeWrite = services.load()
  await started
  const save = services.packageService.save({ draft: packageDraft })
  if (lost) await expect(save).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
  else await expect(save).resolves.toMatchObject({ id: packageRecord.id })
  const afterWrite = services.load()
  releaseOld()
  const [old, fresh] = await Promise.all([beforeWrite.catch(error => error), afterWrite])
  expect(old).toMatchObject({ code: 'READ_SUPERSEDED' })
  expect(fresh.data.packages).toEqual([expect.objectContaining({ id: packageRecord.id, name: packageRecord.name })])
  expect(directoryReads).toBe(2)
  expect(writes).toBe(1)
})

it('reads authorized notes without a directory reload and rejects mismatched reviewed versions', async () => {
  const client = { id: '00000000-0000-4000-8000-000000000111', version: 2, people: [] }
  let version = 2, holdNotes = false, releaseNotes, enteredNotes
  const pendingRead = new Promise(resolve => { enteredNotes = resolve })
  const identity = { ...sessionInfo(), readCaching: true, user: { ...sessionInfo().user, role: 'admin' } }
  const fetch = vi.fn(async raw => {
    const path = new URL(raw).pathname
    if (path === '/me') return jsonResponse(identity)
    if (path === '/auth/policy') return jsonResponse(authPolicy)
    if (path === '/api/portal/context') return jsonResponse(portalContextData(identity))
    if (path === '/api/portal/summary') return jsonResponse({ identity, unread: 0, renewalCount: 0, approvalCount: 0, renewals: [] })
    if (path === `/api/clients/${client.id}/notes`) {
      if (holdNotes) await new Promise(resolve => { releaseNotes = resolve; enteredNotes() })
      return jsonResponse({ id: client.id, version, people: [], healthNotes: 'Private note', remarks: '' })
    }
    throw new Error(`Unexpected read ${raw}`)
  })
  const services = createPortalServices(make(fetch))
  expect(await services.readClientNotes(client)).toMatchObject({ healthNotes: 'Private note', notesAvailable: true })
  expect(fetch.mock.calls.map(([url]) => new URL(url).pathname)).toEqual(['/me', `/api/clients/${client.id}/notes`])
  const requestCount = fetch.mock.calls.length
  await services.readClientNotes(client)
  expect(fetch).toHaveBeenCalledTimes(requestCount)
  version = 3
  await expect(services.readClientNotes({ ...client, version: 4 })).rejects.toMatchObject({ code: 'API_RESPONSE' })
  await expect(services.readClientNotes({ ...client, id: '../other' })).rejects.toMatchObject({ code: 'INVALID_REQUEST' })
  const failedChanged = vi.fn(), freshChanged = vi.fn()
  await services.observeRead({ key: `details/clients/${client.id}/notes/[4,[]]`, onChange: failedChanged })
  await services.observeRead({ key: `details/clients/${client.id}/notes/[2,[]]`, onChange: freshChanged })
  failedChanged.mockClear(); freshChanged.mockClear()
  version = 4
  holdNotes = true
  const overlapping = services.readClientNotes({ ...client, version: 4 }).catch(error => error)
  await pendingRead
  try {
    await services.load({ fresh: true, resources: [] })
    expect(failedChanged).toHaveBeenCalledWith({ invalidated: true })
    expect(freshChanged).not.toHaveBeenCalled()
  } finally { holdNotes = false; releaseNotes() }
  expect(await overlapping).toMatchObject({ code: 'READ_SUPERSEDED' })
  expect(await services.readClientNotes({ ...client, version: 4 })).toMatchObject({ version: 4, notesAvailable: true })
  const afterRecovery = fetch.mock.calls.length
  await services.readClientNotes({ ...client, version: 4 })
  await services.readClientNotes(client)
  expect(fetch).toHaveBeenCalledTimes(afterRecovery)
  failedChanged.mockClear()
  await services.load({ fresh: true, resources: [] })
  expect(failedChanged).not.toHaveBeenCalled()
})


it('shares the verified portal identity with library and inbox reads', async () => {
  const fetch = vi.fn(async url => {
    if (url.endsWith('/auth/policy')) return jsonResponse(authPolicy)
    if (url.endsWith('/me')) return jsonResponse(sessionInfo())
    if (url.endsWith('/api/directory')) return jsonResponse({ ...emptyDirectory(), personalMessages: true, exerciseLibraryWorkflows: true })
    if (url.endsWith('/api/exercise-library')) return jsonResponse({ items: [], categories: ['Core'] })
    if (url.endsWith('/api/messages')) return jsonResponse([])
    throw new Error(`Unexpected request: ${url}`)
  })
  const services = createConfiguredPortalServices({ mode: 'api', baseUrl: 'https://api.example', fetchImpl: fetch })
  const snapshot = await services.load()
  expect(snapshot.data.exerciseLibrary).toEqual([])
  expect(snapshot.data.messages).toEqual([])
  expect(fetch.mock.calls.filter(([url]) => url.endsWith('/me'))).toHaveLength(1)
  expect(fetch.mock.calls.filter(([url]) => url.includes('/api/'))).toHaveLength(3)
})

it('publishes the directory before a held inbox and reports its failure without losing the directory', async () => {
  let release, entered
  const held = new Promise(resolve => { release = resolve })
  const requested = new Promise(resolve => { entered = resolve })
  const fetch = vi.fn(async url => {
    if (url.endsWith('/auth/policy')) return jsonResponse(authPolicy)
    if (url.endsWith('/me')) return jsonResponse(sessionInfo())
    if (url.endsWith('/api/directory')) return jsonResponse({ ...emptyDirectory(), personalMessages: true })
    if (url.endsWith('/api/messages')) { entered(); await held; return failure('service_unavailable', 503) }
    throw new Error(`Unexpected request: ${url}`)
  })
  const services = createConfiguredPortalServices({ mode: 'api', baseUrl: 'https://api.example', fetchImpl: fetch })
  const updates = []
  const loading = services.load({ onSnapshot: snapshot => updates.push(snapshot) })
  const joinedUpdates = []
  const joined = services.load({ onSnapshot: snapshot => joinedUpdates.push(snapshot) })
  await requested
  expect(joinedUpdates.at(-1).resources.inbox).toMatchObject({ ready: false, loading: true })
  expect(updates.at(-1).user.email).toBe('owner@example.test')
  expect(updates.at(-1).data.clients).toEqual([])
  expect(updates.at(-1).resources.inbox).toMatchObject({ ready: false, loading: true })
  release()
  const result = await loading
  expect(await joined).toEqual(result)
  expect(result.user.email).toBe('owner@example.test')
  expect(result.resources.inbox).toMatchObject({ ready: false, loading: false, error: expect.any(String) })
  expect(result.resources.inbox.error).not.toBe('')
})

it('revalidates only requested resources while retaining other loaded data for the same session', async () => {
  const fetch = vi.fn(async url => {
    if (url.endsWith('/auth/policy')) return jsonResponse(authPolicy)
    if (url.endsWith('/me')) return jsonResponse(sessionInfo())
    if (url.endsWith('/api/directory')) return jsonResponse({ ...emptyDirectory(), personalMessages: true, exerciseLibraryWorkflows: true })
    if (url.endsWith('/api/exercise-library')) return jsonResponse({ items: [], categories: ['Core'] })
    if (url.endsWith('/api/messages')) return jsonResponse([])
    throw new Error(`Unexpected request: ${url}`)
  })
  const adapter = make(fetch)
  await adapter.load()
  fetch.mockClear()
  const result = await adapter.load({ resources: ['inbox'] })
  expect(fetch.mock.calls.map(([url]) => new URL(url).pathname)).toEqual(['/me', '/api/messages'])
  expect(result.data.exerciseLibrary).toEqual([])
  expect(result.resources.library.ready).toBe(true)
})

it('ends the session immediately when one resource expires while another is still held', async () => {
  let release
  const held = new Promise(resolve => { release = resolve })
  const fetch = async url => {
    if (url.endsWith('/auth/policy')) return jsonResponse(authPolicy)
    if (url.endsWith('/me')) return jsonResponse(sessionInfo())
    if (url.endsWith('/api/directory')) return jsonResponse({ ...emptyDirectory(), personalMessages: true, exerciseLibraryWorkflows: true })
    if (url.endsWith('/api/exercise-library')) { await held; return jsonResponse({ items: [], categories: [] }) }
    return failure('SESSION_EXPIRED')
  }
  const updates = []
  try {
    const result = await make(fetch).load({ onSnapshot: snapshot => updates.push(snapshot) })
    expect(result.user).toBeNull()
    const published = updates.length
    release()
    await Promise.resolve()
    await Promise.resolve()
    expect(updates).toHaveLength(published)
  } finally { release() }
})

it.each([undefined, { mode: 'week', date: '2026-10-20' }])('warms four complete weeks from the selected anchor %j sequentially and shares fresh windows', async calendar => {
  const identity = { ...sessionInfo(), user: { ...sessionInfo().user, role: 'admin' } }
  const directory = { ...emptyDirectory(), readCaching: true, sessionReads: true, personalMessages: true }
  const windows = [], releases = []
  const fetch = vi.fn(async raw => {
    const url = new URL(raw)
    if (url.pathname === '/auth/policy') return jsonResponse(authPolicy)
    if (url.pathname === '/me') return jsonResponse(identity)
    if (url.pathname === '/api/directory') return jsonResponse(directory)
    if (url.pathname === '/api/portal/summary') return jsonResponse({ identity, unread: 0, renewalCount: 0, approvalCount: 0, renewals: [] })
    if (url.pathname === '/api/portal/view') {
      windows.push([url.searchParams.get('start'), url.searchParams.get('end')])
      const result = jsonResponse({ identity, view: 'calendar', subject: null, start: windows.at(-1)[0], end: windows.at(-1)[1], scope: null, unchanged: false, revision: 'a'.repeat(64), value: { viewerId: identity.user.id, sessions: [], clients: [], trainers: [], purchases: [] } })
      if (windows.length === 1) return result
      return new Promise(resolve => releases.push(() => resolve(result)))
    }
    throw new Error(`Unexpected request ${raw}`)
  })
  const adapter = make(fetch)
  const snapshots = []
  await adapter.load({ path: 'dashboard', calendar, resources: ['calendar'], onSnapshot: value => snapshots.push(value) })
  expect(snapshots[0].pendingResources).toContain('calendar')
  expect(snapshots[0].resources.calendar).toMatchObject({ ready: false, loading: true })
  expect(snapshots.at(-1).resources.calendar.ready).toBe(true)
  await vi.waitFor(() => expect(windows).toHaveLength(2))
  expect(releases).toHaveLength(1)
  releases[0]()
  await vi.waitFor(() => expect(windows).toHaveLength(3))
  releases[1]()
  await vi.waitFor(() => expect(windows).toHaveLength(4))
  releases[2]()
  await Promise.resolve(); await Promise.resolve()
  await adapter.load({ path: 'dashboard', calendar, resources: ['calendar'] })
  expect(windows).toHaveLength(4)
  for (let index = 0; index < windows.length; index++) {
    expect(Date.parse(windows[index][1]) - Date.parse(windows[index][0])).toBe(6 * 86400000)
    if (index) expect(Date.parse(windows[index][0]) - Date.parse(windows[index - 1][0])).toBe(7 * 86400000)
  }
  expect(fetch.mock.calls.filter(([url]) => url.endsWith('/api/messages'))).toHaveLength(0)
})


it('warms permitted catalogue, Admin, inbox and content pages in order and reuses them on opening', async () => {
  const identity = sessionInfo()
  const directory = { ...emptyDirectory(), readCaching: true, sessionReads: true, personalMessages: true, exerciseLibraryWorkflows: true, contentWorkflows: true }
  const fetch = vi.fn(async raw => {
    const url = new URL(raw), path = url.pathname, params = Object.fromEntries(url.searchParams)
    const page = { identity, page: 1, pageCount: 1, total: 0, query: '', items: [] }
    if (path === '/auth/policy') return jsonResponse(authPolicy)
    if (path === '/me') return jsonResponse(identity)
    if (path === '/api/owner-profile') return jsonResponse({ id: identity.user.id, version: 1, name: 'Owner', email: identity.user.email, phone_country_code: '+65', phone_number: '91234567', birthday: '1990-01-02', gender: 'Other' })
    if (path === '/auth/email-change') return jsonResponse({ change: null })
    if (path === '/api/directory') return jsonResponse(directory)
    if (path === '/api/portal/summary') return jsonResponse({ identity, unread: 0, renewalCount: 0, approvalCount: 0, renewals: [] })
    if (path === '/api/portal/view') return jsonResponse({ identity, view: 'calendar', subject: null, start: params.start, end: params.end, scope: null, unchanged: false, revision: 'a'.repeat(64), value: { viewerId: identity.user.id, sessions: [], clients: [], trainers: [], purchases: [] } })
    if (path === '/api/portal/sessions') return failure('service_unavailable', 503)
    if (path === '/api/portal/directory') return jsonResponse({ ...page, resource: params.resource, subject: null, status: 'all', kind: '', gender: '', trainer: null, trainerChoices: [], typeChoices: [], value: directory })
    if (path.startsWith('/api/portal/catalogue/')) return jsonResponse({ ...page, resource: path.split('/').at(-1), subject: null, status: params.status ?? '', category: '', categories: [] })
    if (path === '/api/portal/admins') return jsonResponse({ ...page, status: 'all', gender: '' })
    if (path === '/api/portal/inbox') return jsonResponse({ ...page, subject: null, category: 'all', start: null, end: null, unread: 0 })
    if (path === '/api/portal/approvals') return jsonResponse({ identity, page: 1, pageCount: 1, total: 0, subject: null, items: [] })
    if (path === '/api/portal/content') return jsonResponse({ ...page, subject: null, status: '' })
    throw new Error(`Unexpected request ${raw}`)
  })
  const adapter = make(fetch)
  await adapter.load({ path: 'dashboard', calendar: { mode: 'week', date: '2026-10-20' }, resources: ['calendar', 'library'] })
  const expected = ['/api/portal/catalogue/packages', '/api/portal/catalogue/exercises', '/api/portal/admins', '/api/portal/inbox', '/api/portal/approvals', '/api/portal/content']
  await vi.waitFor(() => expect(fetch.mock.calls.map(([raw]) => new URL(raw).pathname).filter(path => expected.includes(path))).toEqual(expected))
  // Join any final in-flight warm read, then every re-open must be wholly local.
  await adapter.readContentPage({})
  const count = fetch.mock.calls.length
  await adapter.readCataloguePage({ resource: 'packages' })
  await adapter.readCataloguePage({ resource: 'exercises', status: 'active' })
  await adapter.readAdminPage({})
  await adapter.readAdminRequests({})
  await adapter.readInboxPage({})
  await adapter.readContentPage({})
  expect(fetch).toHaveBeenCalledTimes(count)
  expect(fetch.mock.calls.some(([url]) => new URL(url).pathname === '/api/exercise-library')).toBe(false)
})


it('bootstraps negotiated caching with bounded policy and reuses it without full directory or library reads', async () => {
  const identity = { ...sessionInfo(), readCaching: true }
  const context = portalContextData(identity, { ...emptyDirectory(), exerciseLibraryWorkflows: true })
  const fetch = vi.fn(async raw => {
    const path = new URL(raw).pathname
    if (path === '/auth/policy') return jsonResponse(authPolicy)
    if (path === '/me') return jsonResponse(identity)
    if (path === '/api/portal/context') return jsonResponse(context)
    if (path === '/api/portal/summary') return jsonResponse({ identity, unread: 0, renewalCount: 0, approvalCount: 0, renewals: [] })
    if (path === '/api/owner-profile') return jsonResponse({ id: identity.user.id, version: 1, name: 'Owner', email: identity.user.email, phone_country_code: '+65', phone_number: '91234567', birthday: '1990-01-02', gender: 'Other' })
    if (path === '/auth/email-change') return jsonResponse({ change: null })
    throw new Error(`Unexpected request ${raw}`)
  })
  const adapter = make(fetch)
  const first = await adapter.load({ resources: ['directory', 'library'] })
  expect(first.data.clients).toEqual([])
  expect(first.capabilities.readCaching).toBe(true)
  const businessCalls = () => fetch.mock.calls.map(([raw]) => new URL(raw).pathname)
  const initial = businessCalls()
  await adapter.load({ resources: ['directory', 'library'] })
  expect(businessCalls()).toEqual(initial)
  expect(initial.filter(path => path === '/api/portal/context')).toHaveLength(1)
  expect(initial).not.toContain('/api/directory')
  expect(initial).not.toContain('/api/exercise-library')
  await adapter.load({ resources: ['directory'], fresh: true })
  expect(businessCalls().filter(path => path === '/me')).toHaveLength(2)
  const later = Date.now() + 120001
  vi.spyOn(Date, 'now').mockReturnValue(later)
  await adapter.load({ resources: ['directory'] })
  expect(businessCalls().filter(path => path === '/me')).toHaveLength(3)
})

it.each(['freshness', 'dailyMfa', 'session'])('does not reuse identity beyond its %s boundary', async boundary => {
  const started = Date.now()
  let now = started
  vi.spyOn(Date, 'now').mockImplementation(() => now)
  const identity = { ...sessionInfo(), readCaching: true,
    expiresAt: new Date(started + (boundary === 'session' ? 1000 : 3600000)).toISOString(),
    dailyMfa: { state: 'ready', serverTime: new Date(started).toISOString(), nextCheckAt: new Date(started + (boundary === 'dailyMfa' ? 1000 : 3600000)).toISOString() } }
  const fetch = vi.fn(async raw => {
    const path = new URL(raw).pathname
    if (path === '/auth/policy') return jsonResponse(authPolicy)
    if (path === '/me') {
      if (now > started && boundary === 'session') return failure('SESSION_EXPIRED')
      return jsonResponse(now > started && boundary === 'dailyMfa' ? { ...identity, dailyMfa: { ...identity.dailyMfa, state: 'locked', nextCheckAt: null } } : identity)
    }
    if (path === '/api/portal/context') return jsonResponse(portalContextData(identity))
    if (path === '/api/portal/summary') return jsonResponse({ identity, unread: 0, renewalCount: 0, approvalCount: 0, renewals: [] })
    if (path === '/api/owner-profile') return jsonResponse({ id: identity.user.id, version: 1, name: 'Owner', email: identity.user.email, phone_country_code: '+65', phone_number: '91234567', birthday: '1990-01-02', gender: 'Other' })
    if (path === '/auth/email-change') return jsonResponse({ change: null })
    throw new Error(`Unexpected request ${raw}`)
  })
  const adapter = make(fetch)
  await adapter.load({ resources: ['directory'] })
  const before = fetch.mock.calls.length
  await adapter.load({ resources: ['directory'] })
  expect(fetch).toHaveBeenCalledTimes(before)
  now += boundary === 'freshness' ? 120000 : 1000
  const result = await adapter.load({ resources: ['directory'] })
  expect(fetch.mock.calls.filter(([raw]) => new URL(raw).pathname === '/me')).toHaveLength(2)
  if (boundary === 'dailyMfa') expect(result).toMatchObject({ data: null, dailyMfa: { state: 'locked' } })
  if (boundary === 'session') expect(result.user).toBeNull()
})

it('keeps exercise reads available while three inbox queries compete for the read slots', async () => {
  const identity = sessionInfo()
  const started = []
  let release
  const held = new Promise(resolve => { release = resolve })
  const adapter = make(async raw => {
    const url = new URL(raw)
    if (url.pathname === '/auth/policy') return jsonResponse(authPolicy)
    if (url.pathname === '/me') return jsonResponse(identity)
    if (url.pathname === '/api/directory') return jsonResponse(emptyDirectory())
    const page = { identity, page: 1, pageCount: 1, total: 0, subject: null, items: [], query: url.searchParams.get('query') }
    if (url.pathname === '/api/portal/inbox') {
      started.push(page.query)
      await held
      return jsonResponse({ ...page, category: 'all', start: null, end: null, unread: 0 })
    }
    if (url.pathname === '/api/portal/catalogue/exercises') {
      started.push('exercises')
      return jsonResponse({ ...page, resource: 'exercises', categories: [], category: '', status: 'active' })
    }
    throw new Error('Unexpected read ' + raw)
  })
  await adapter.load({ resources: [] })
  const inbox = ['first', 'second', 'third'].map(query => adapter.readInboxPage({ query }))
  const library = adapter.readCataloguePage({ resource: 'exercises', status: 'active' })
  try {
    await vi.waitFor(() => expect(started).toEqual(['first', 'second', 'exercises']))
    await expect(library).resolves.toMatchObject({ items: [] })
  } finally {
    release()
    await Promise.all([...inbox, library])
  }
  expect(started).toEqual(['first', 'second', 'exercises', 'third'])
})

it.each(['owner', 'admin', 'trainer'])('checks the current %s session before authenticator recovery', async role => {
  const session = sessionInfo()
  const input = { role: 'admin', profileId: 'target', email: 'admin@example.test', requestId: crypto.randomUUID(), code: '123456' }
  const result = { completedAt: new Date().toISOString() }
  const writes = []
  const adapter = make(async (url, init) => {
    if (init.method === 'POST') { writes.push([url, init]); return jsonResponse(result) }
    return jsonResponse({ ...session, user: { ...session.user, role } })
  })
  if (role !== 'owner') {
    await expect(adapter.resetAuthenticator(input)).rejects.toMatchObject({ code: 'RESET_FORBIDDEN' })
    expect(writes).toHaveLength(0)
    return
  }
  await expect(adapter.resetAuthenticator(input)).resolves.toEqual(result)
  expect(writes).toHaveLength(1)
  const [[path, init]] = writes
  expect(path).toBe('https://api.example/auth/authenticator/reset')
  expect(init.headers['X-CSRF-Token']).toBe(csrfToken)
  expect(JSON.parse(init.body)).toEqual(input)
})

it('distinguishes a failed preflight from a lost reset response', async () => {
  const fetch = vi.fn().mockRejectedValue(new Error('Offline'))
  await expect(make(fetch).resetAuthenticator({})).rejects.toMatchObject({ code: 'RESET_NOT_SENT' })
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(fetch.mock.calls[0][1].method).toBe('GET')
})

it('permits delegated Trainer reset only with the explicit grant and a current Admin session', async () => {
  const session = sessionInfo()
  const input = { role: 'trainer', profileId: 'trainer', email: 'trainer@example.test', requestId: crypto.randomUUID(), code: '123456' }
  const dangerZone = { trainerRates: false, remuneration: false, trainerGrants: false, resetTrainerAuthenticators: true }
  const calls = []
  const adapter = make(async (url, init) => {
    if (init.method !== 'POST') return jsonResponse({ ...session, user: { ...session.user, role: 'admin', dangerZone } })
    calls.push(JSON.parse(init.body))
    return jsonResponse({ completedAt: new Date().toISOString() })
  })
  await expect(adapter.resetAuthenticator({ ...input, role: 'admin' })).rejects.toMatchObject({ code: 'RESET_FORBIDDEN' })
  await adapter.resetAuthenticator(input)
  expect(calls).toEqual([input])
})

it.each([true, false])('checks the same daily verification session without replaying the code (ready: %s)', async ready => {
  const locked = { ...sessionInfo(), dailyMfa: { state: 'locked', nextCheckAt: null, serverTime: new Date().toISOString() } }
  const unlocked = { ...locked, dailyMfa: { ...locked.dailyMfa, state: 'ready', nextCheckAt: new Date(Date.now() + 86400000).toISOString() } }
  let checks = 0
  const fetch = vi.fn(async (url, options) => {
    if (options.method === 'POST') throw new Error('Lost response')
    if (url.endsWith('/auth/policy')) return jsonResponse(authPolicy)
    if (url.endsWith('/me')) {
      if (options.signal && fetch.mock.calls.some(([, request]) => request.method === 'POST')) checks++
      return jsonResponse(ready && checks === 2 ? unlocked : locked)
    }
    throw new Error('Unexpected read')
  })
  const services = createConfiguredPortalServices({ mode: 'api', baseUrl: 'https://api.example', fetchImpl: fetch })
  const snapshot = await services.load()
  vi.useFakeTimers()
  try {
    const verification = services.forSession(snapshot.sessionGeneration).verifyDailyMfa({ code: '123456', requestId: crypto.randomUUID() })
    const result = ready ? expect(verification).resolves.toEqual({ sessionReady: true }) : expect(verification).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
    await vi.advanceTimersByTimeAsync(2100)
    await result
    expect(checks).toBe(ready ? 2 : 3)
    expect(fetch.mock.calls.filter(([, options]) => options.method === 'POST')).toHaveLength(1)
  } finally { vi.useRealTimers() }
})

it('rejects malformed account inputs before contacting the authentication service', async () => {
  const fetch = vi.fn()
  const adapter = make(fetch)
  for (const [operation, input] of [
    ['signIn', { identifier: 'a@example.test', password: 'x'.repeat(257) }],
    ['forgotPassword', { identifier: 'a'.repeat(321) + '@x' }],
    ['resetPassword', { code: '   ', newPassword: 'replacement-password' }],
    ['challenge', { code: '1234567' }],
    ['resetPassword', { code: '123456', newPassword: 'replacement-password', confirmation: 'other' }],
    ['changePassword', { currentPassword: 'previous', newPassword: 'replacement-password', confirmation: 'other' }],
    ['challenge', { newPassword: '14'.repeat(7) }],
    ['changePassword', { currentPassword: 'previous', newPassword: 'password with spaces' }],
  ]) await expect(adapter.session({ operation, input })).rejects.toMatchObject({ status: 422 })
  await expect(adapter.session({ operation: 'challenge', input: { code: '123456', newPassword: 'replacement-password' } })).rejects.toThrow('Provide one challenge answer.')
  expect(fetch).not.toHaveBeenCalled()
})
it('blocks invalid staff contacts and mixed permissions before a profile write', async () => {
  const fetch = vi.fn()
  const adapter = make(fetch), id = sessionInfo().user.id
  const details = { ...adminBody, phone_number: '123456' + '-'.repeat(27) }
  for (const [service, operation, input] of [
    ['ownerService', 'saveProfile', { id, expectedVersion: 1, details }],
    ['staffService', 'createAdmin', { body: details, requestKey: crypto.randomUUID() }],
    ['staffService', 'update', { id, body: { operation: 'details', expectedVersion: 1, details } }],
    ['staffService', 'update', { id, body: { operation: 'deactivate', expectedVersion: 1, approvalNeeded: {} } }],
    ['staffService', 'update', { id, body: { operation: 'approvals', expectedVersion: 1, approvalNeeded: { clientCreation: 1 } } }],
  ]) await expect(adapter.invoke({ service, operation, input })).rejects.toMatchObject({ status: 422 })
  expect(fetch).not.toHaveBeenCalled()
})

it.each(['owner', 'admin', 'trainer'])('refreshes the %s session list after a quiet wake without prematurely clearing its cache', async role => {
  const identity = sessionInfo()
  identity.user = { ...identity.user, role, trainerId: role === 'trainer' ? directoryId(1) : null }
  const businessDate = businessClock(new Date()).date
  let reads = 0
  const fetch = vi.fn(async raw => {
    const { pathname } = new URL(raw)
    if (pathname === '/me') return jsonResponse(identity)
    if (pathname === '/auth/policy') return jsonResponse(authPolicy)
    if (pathname === '/api/directory') return jsonResponse({ ...(role === 'trainer' ? directoryData() : emptyDirectory()), businessDate, serverAt: new Date().toISOString(), packages: [] })
    if (pathname === '/api/portal/alerts') return jsonResponse({ cursor: 'next', messages: [] })
    if (pathname === '/api/portal/sessions') {
      const value = calendarData()
      value.sessions[0] = { ...value.sessions[0], ...(role === 'trainer' && { readAccess: 'assigned' }), date: businessDate, version: ++reads }
      return jsonResponse({ identity, page: 1, pageCount: 1, total: 1, query: '', period: 'upcoming', status: '', start: null, end: null, businessDate, value })
    }
    throw new Error('Unexpected route ' + pathname)
  })
  const adapter = make(fetch)
  await adapter.load({ resources: ['directory'], path: 'account' })
  await adapter.readSessionPage({})
  await adapter.readMessageAlerts({ cursor: 'first' })
  await adapter.readSessionPage({})
  expect(reads).toBe(1)
  await adapter.readMessageAlerts({ cursor: 'next', recheckAssignments: true })
  await adapter.readSessionPage({})
  expect(reads).toBe(2)
})
