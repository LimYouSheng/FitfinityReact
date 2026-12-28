import { calendarData, sessionDetailData } from '../test/sessionReads.js'
import { directoryId } from '../test/directory.js'
import { payDetailKey } from './apiPortalPay.js'
import { portalViewKey } from './apiPortalViews.js'
import { expect, it, vi } from 'vitest'
import { createApiPortalAdapter } from './apiPortalAdapter.js'
import { authPolicy, failure, jsonResponse, sessionInfo } from '../test/api.js'
import { emptyDirectory, portalContextData } from '../test/directory.js'

function fixture(intercept = () => null) {
  const identity = { ...sessionInfo(), readCaching: true }
  const directory = { ...emptyDirectory(), readCaching: true, sessionReads: true, personalMessages: true, contentWorkflows: true }
  const fetch = vi.fn(async raw => {
    const url = new URL(raw), path = url.pathname, params = Object.fromEntries(url.searchParams)
    const overridden = intercept(path, params, identity, directory)
    if (overridden) return overridden
    const page = { identity, page: 1, pageCount: 1, total: 0, query: '', items: [] }
    if (path === '/auth/policy') return jsonResponse(authPolicy)
    if (path === '/me') return jsonResponse(identity)
    if (path === '/api/portal/context') return jsonResponse(portalContextData(identity, directory))
    if (path === '/api/owner-profile') return jsonResponse({ id: identity.user.id, version: 1, name: 'Owner', email: identity.user.email, phone_country_code: '+65', phone_number: '91234567', birthday: '1990-01-02', gender: 'Other' })
    if (path === '/auth/email-change') return jsonResponse({ change: null })
    if (path === '/api/portal/summary') return jsonResponse({ identity, unread: 0, renewalCount: 0, approvalCount: 0, renewals: [] })
    if (path === '/api/portal/view') return jsonResponse({ identity, view: 'calendar', subject: null, start: params.start, end: params.end, scope: null, unchanged: false, revision: 'a'.repeat(64), value: { viewerId: identity.user.id, sessions: [], clients: [], trainers: [], purchases: [] } })
    if (path === '/api/portal/sessions') return jsonResponse({ ...page, period: 'upcoming', status: '', start: null, end: null, businessDate: directory.businessDate, value: { viewerId: identity.user.id, sessions: [], clients: [], trainers: [], purchases: [] } })
    if (path === '/api/portal/directory') return jsonResponse({ ...page, resource: params.resource, subject: null, status: 'all', kind: '', gender: '', trainer: null, trainerChoices: [], typeChoices: [], value: directory })
    if (path === '/api/portal/catalogue/packages') return jsonResponse({ ...page, resource: 'packages', subject: null, status: '', category: '', categories: [] })
    if (path === '/api/portal/admins') return jsonResponse({ ...page, status: 'all', gender: '' })
    if (path === '/api/portal/inbox') return jsonResponse({ ...page, subject: null, category: 'all', start: null, end: null, unread: 0 })
    if (path === '/api/portal/approvals') return jsonResponse({ ...page, subject: null })
    if (path === '/api/portal/content') return jsonResponse({ ...page, subject: null, status: '' })
    throw new Error(`Unexpected request ${path}`)
  })
  return { fetch, adapter: createApiPortalAdapter({ baseUrl: 'https://api.example', fetchImpl: fetch }), content: () => jsonResponse({ identity, page: 1, pageCount: 1, total: 0, query: '', items: [], subject: null, status: '' }) }
}
const initial = { prepareInitial: true, path: 'dashboard', calendar: { mode: 'week', date: '2026-10-20' }, resources: ['calendar'] }

it('reuses Home on a short viewing return and refreshes the week and unread count once on reconnect', async () => {
  let changed = false
  const { adapter, fetch } = fixture((path, { start, end }, identity) => {
    if (path === '/api/portal/summary') return jsonResponse({ identity, unread: changed ? 1 : 0, renewalCount: 0, approvalCount: 0, renewals: [] })
    if (path !== '/api/portal/view' || start > initial.calendar.date || end < initial.calendar.date) return
    const value = calendarData()
    value.sessions[0].date = initial.calendar.date
    if (changed) Object.assign(value.sessions[0], { version: 2, startsAt: '13:00', endsAt: '14:00' })
    return jsonResponse({ identity, view: 'calendar', subject: null, start, end, scope: null, unchanged: false, revision: (changed ? 'b' : 'a').repeat(64), value })
  })
  const owner = {}
  adapter.setReadActivity({ owner, active: true })
  const first = await adapter.load({ ...initial, owner })
  expect(first.data.sessions[0].from).toBe('10:00')
  expect(first.homeSummary.unread).toBe(0)
  adapter.setReadActivity({ visible: false })
  changed = true
  fetch.mockClear()
  const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 5000)
  try {
    adapter.setReadActivity({ visible: true })
    const viewing = await adapter.load({ ...initial, owner, fresh: true })
    expect(viewing.data.sessions[0].from).toBe('10:00')
    expect(fetch.mock.calls.map(([raw]) => new URL(raw).pathname)).toEqual(['/me'])
    const next = await adapter.load({ ...initial, owner, fresh: true, recheckGrants: 'return' })
    expect(next.data.sessions[0].from).toBe('13:00')
    expect(next.homeSummary.unread).toBe(1)
    const paths = fetch.mock.calls.map(([raw]) => new URL(raw).pathname)
    expect(paths.filter(path => path === '/api/portal/view')).toHaveLength(1)
    expect(paths.filter(path => path === '/api/portal/summary')).toHaveLength(1)
  } finally { clock.mockRestore() }
})

it.each(['session', 'pay'])('rechecks a mounted %s detail for an open decision while its cached value is still fresh', async kind => {
  const session = { view: 'session', subject: directoryId(30) }
  const pay = { cycle: '2026-09', trainerId: directoryId(1) }
  let trainerName = 'Original Trainer'
  const { adapter } = fixture((path, params, identity) => {
    const revision = (trainerName === 'Original Trainer' ? 'a' : 'b').repeat(64)
    if (path === '/api/portal/view' && params.view === 'session') {
      const value = sessionDetailData()
      value.trainer.name = trainerName
      const scope = { authority: 'c'.repeat(64), clientProfile: true, trainerProfile: true, limitedClient: false, outcomeCorrection: false }
      return jsonResponse({ identity, ...session, start: null, end: null, scope, revision, unchanged: false, value })
    }
    if (path === `/api/remuneration/${pay.cycle}/${pay.trainerId}`) return jsonResponse({
      cycle: { key: pay.cycle, start: '2026-08-16', end: '2026-09-15', payout: '2026-09-16' }, trainerId: pay.trainerId, trainerName,
      revision, rows: [], sessions: 0, totalSessions: 0, minutes: 0, amountCents: 0, reviewCount: 0, closed: true,
      status: 'No sessions', approvedAt: null, approvedBy: null, changed: false, current: null,
    })
  })
  await adapter.load(initial)
  const booking = kind === 'session'
  const readName = async () => booking ? (await adapter.readPortalView(session)).data.trainer.name : (await adapter.readPayDetail(pay)).items[0].trainerName
  adapter.retainReads({ owner: {}, keys: [booking ? portalViewKey(session) : payDetailKey(pay)] })
  expect(await readName()).toBe('Original Trainer')
  trainerName = 'Updated Trainer'
  const path = booking ? `sessions/${session.subject}` : `remuneration/${pay.cycle}/${pay.trainerId}`
  await adapter.load({ path, resources: [], fresh: true, recheckGrants: 'return' })
  expect(await readName()).toBe('Updated Trainer')
})

it('withholds Dashboard until the final prepared group succeeds and reuses prepared pages on navigation', async () => {
  let release
  const final = new Promise(resolve => { release = resolve })
  const { adapter, fetch, content } = fixture(path => path === '/api/portal/content' ? final : null)
  const publish = vi.fn(), finished = vi.fn()
  const loading = adapter.load({ ...initial, onSnapshot: publish }).then(value => { finished(); return value })
  await vi.waitFor(() => expect(fetch.mock.calls.some(([raw]) => new URL(raw).pathname === '/api/portal/content')).toBe(true))
  expect(publish).not.toHaveBeenCalled()
  expect(finished).not.toHaveBeenCalled()
  release(content())
  expect((await loading).user.role).toBe('owner')
  const count = fetch.mock.calls.length
  await adapter.readSessionPage({})
  await adapter.readDirectoryPage({ resource: 'clients' })
  await adapter.readDirectoryPage({ resource: 'trainers' })
  await adapter.readContentPage({})
  expect(fetch).toHaveBeenCalledTimes(count)
  await adapter.load({ ...initial, onSnapshot: publish })
  expect(publish).toHaveBeenCalled()
  expect(fetch).toHaveBeenCalledTimes(count)
})

it('does not mark failed preparation ready and allows a successful retry', async () => {
  let fail = true
  const { adapter, fetch } = fixture(path => path === '/api/portal/content' && fail ? failure('service_unavailable', 503) : null)
  const publish = vi.fn()
  await expect(adapter.load({ ...initial, onSnapshot: publish })).rejects.toMatchObject({ code: 'service_unavailable' })
  expect(publish).not.toHaveBeenCalled()
  fail = false
  expect((await adapter.load({ ...initial, onSnapshot: publish })).user.role).toBe('owner')
  expect(fetch.mock.calls.filter(([raw]) => new URL(raw).pathname === '/api/portal/content')).toHaveLength(2)
})

it('pauses initial speculative reads while hidden and resumes the same preparation when visible', async () => {
  const { adapter, fetch } = fixture()
  adapter.setReadActivity({ visible: false })
  const publish = vi.fn()
  const loading = adapter.load({ ...initial, onSnapshot: publish })
  await vi.waitFor(() => expect(fetch.mock.calls.some(([raw]) => new URL(raw).pathname === '/api/portal/context')).toBe(true))
  expect(fetch.mock.calls.some(([raw]) => new URL(raw).pathname === '/api/owner-profile')).toBe(false)
  expect(publish).not.toHaveBeenCalled()
  adapter.setReadActivity({ visible: true })
  expect((await loading).user.role).toBe('owner')
})

it('never publishes a prepared account after its login generation is retired', async () => {
  let release
  const last = new Promise(resolve => { release = resolve })
  const { adapter, fetch, content } = fixture(path => path === '/api/portal/content' ? last : null)
  const publish = vi.fn()
  const loading = adapter.load({ ...initial, onSnapshot: publish })
  const rejected = expect(loading).rejects.toMatchObject({ code: 'SESSION_CHANGED' })
  await vi.waitFor(() => expect(fetch.mock.calls.some(([raw]) => new URL(raw).pathname === '/api/portal/content')).toBe(true))
  adapter.endLocalSession()
  release(content())
  await rejected
  expect(publish).not.toHaveBeenCalled()
})

it('permits retained display after freshness expires but never after the login deadline', async () => {
  const { adapter, fetch } = fixture()
  await adapter.load(initial)
  const key = 'clients/gender=&kind=&page=1&query=&resource=clients&status=all'
  const retained = adapter.peekRead({ key })
  expect(retained?.value.items).toEqual([])
  const now = Date.now(), calls = fetch.mock.calls.length
  const clock = vi.spyOn(Date, 'now')
  try {
    clock.mockReturnValue(now + 301000)
    expect(adapter.peekRead({ key })?.value).toBe(retained.value)
    expect(fetch).toHaveBeenCalledTimes(calls)
    clock.mockReturnValue(now + 3600001)
    expect(adapter.peekRead({ key })).toBeNull()
  } finally { clock.mockRestore() }
})


it('prepares every full detail on Next and reopens them without another HTTP request', async () => {
  const ids = [directoryId(30), directoryId(31)]
  let interrupt = false, hold = false, release
  const { adapter, fetch } = fixture((path, params, identity, directory) => {
    if (path === '/api/portal/sessions' && params.page === '2') {
      const value = calendarData()
      value.sessions = ids.map(id => ({ ...value.sessions[0], id }))
      return jsonResponse({ identity, page: 2, pageCount: 2, total: 12, query: '', period: 'upcoming', status: '', start: null, end: null, businessDate: directory.businessDate, value })
    }
    if (path === '/api/portal/view' && params.view === 'session') {
      if (interrupt) return Promise.reject(new TypeError('Network unavailable'))
      const value = sessionDetailData(); value.session.id = params.subject
      const response = jsonResponse({ identity, view: 'session', subject: params.subject, start: null, end: null,
        scope: { authority: 'b'.repeat(64), clientProfile: true, trainerProfile: true, limitedClient: false, outcomeCorrection: false },
        revision: 'a'.repeat(64), unchanged: hold, value: hold ? null : value })
      if (hold) return new Promise(resolve => { release = () => resolve(response) })
      return response
    }
    return null
  })
  await adapter.load(initial)
  const page = await adapter.readSessionPage({ page: 2 })
  expect(page.items.map(item => item.id)).toEqual(ids)
  for (const subject of ids) await vi.waitFor(() => expect(adapter.peekRead({ key: portalViewKey({ view: 'session', subject }) })?.value.data.session.exercisePlan[0].name).toBe('Stored Squat'))
  const requests = fetch.mock.calls.length
  await adapter.readSessionPage({ page: 2 })
  for (const subject of ids) expect((await adapter.readPortalView({ view: 'session', subject })).data.session.outcome.trainerComments).toBe('Stored outcome')
  expect(fetch).toHaveBeenCalledTimes(requests)
  // Conflict recovery bypasses freshness for this detail only. Keep the
  // revision and key, without leaking the local option into the API query.
  await adapter.readPortalView({ view: 'session', subject: ids[0], revalidate: true })
  expect(fetch).toHaveBeenCalledTimes(requests + 1)
  const params = new URL(fetch.mock.calls.at(-1)[0]).searchParams
  expect(Object.fromEntries(params)).toEqual({ view: 'session', subject: ids[0], revision: 'a'.repeat(64) })
  for (const subject of ids) await adapter.readPortalView({ view: 'session', subject })
  expect(fetch).toHaveBeenCalledTimes(requests + 1)

  // The identity check may finish before the session retry. It must not retire the retry.
  const retry = () => adapter.readPortalView({ view: 'session', subject: ids[0], revalidate: true })
  interrupt = true
  await expect(retry()).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
  interrupt = false
  hold = true
  const pending = retry()
  await vi.waitFor(() => expect(release).toBeTypeOf('function'))
  try { await adapter.load({ fresh: true, path: 'sessions/' + ids[0], resources: [] }) }
  finally { release() }
  expect((await pending).data.session.id).toBe(ids[0])
})
