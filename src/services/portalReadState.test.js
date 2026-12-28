import { expect, it } from 'vitest'
import { createPortalReadState } from './portalReadState.js'

it('checks mounted decisions without reloading pages held only for later navigation', async () => {
  const reads = createPortalReadState(() => 0)
  const session = 'view/session/one'
  const amount = 'details/remuneration/cycle=2026-11&trainerId=one'
  const prepared = 'view/session/two'
  const keys = [session, amount, prepared]
  reads.retain('warm pages', keys, 0)
  reads.retain('dialog', [session], 0, { mounted: true })
  reads.retain('profile', [session, amount], 0, { mounted: true })
  for (const key of keys) await reads.read(key, 0, 0, async () => 'previous')
  const returnToApp = () => reads.invalidate(0, name => name === 'context', { includeMounted: true })
  const check = key => reads.read(key, 0, 0, async () => 'current', undefined, { maxAge: 300000 })
  reads.retain('dialog', [], 0)
  returnToApp()
  expect(reads.value(session, 0)).toBe('previous')
  expect(await Promise.all(keys.map(check))).toEqual(['current', 'current', 'previous'])
  reads.retain('profile', [], 0)
  returnToApp()
  expect(reads.states(0)[amount].stale).toBe(false)
  expect(reads.states(0)[session].stale).toBe(false)
})

it('retires every page of an unavailable pay cycle while preserving other cycles', async () => {
  const reads = createPortalReadState(() => 0)
  const first = 'remuneration/cycle=2026-11&page=1'
  const second = 'remuneration/cycle=2026-11&page=2'
  const other = 'remuneration/cycle=2026-10&page=1'
  const history = 'remuneration/history=true&page=1'
  const child = 'details/remuneration/cycle=2026-11&trainerId=one'
  for (const key of [first, second, other, child]) await reads.read(key, 0, 0, async () => ['private'])
  await reads.read(history, 0, 0, async () => ({ items: [{ key: '2026-11' }] }))
  const denial = Object.assign(new Error('Unavailable'), { code: 'not_found', status: 404, resourceDenied: true })
  await expect(reads.read(first, 0, 0, async () => { throw denial }, undefined, { force: true })).rejects.toBe(denial)
  expect(reads.value(first, 0)).toBeUndefined()
  expect(reads.value(second, 0)).toBeUndefined()
  expect(reads.value(child, 0)).toBeUndefined()
  expect(reads.value(other, 0)).toEqual(['private'])
  expect(reads.retained(history, 0)).toBeNull()
  expect(await reads.read(history, 0, 0, async () => ['corrected membership'], undefined, { maxAge: 300000 })).toEqual(['corrected membership'])
})
it('does not withdraw a valid cycle when only one trainer report is unavailable', async () => {
  const reads = createPortalReadState(() => 0)
  const cycle = 'remuneration/cycle=2026-11&page=1'
  const child = 'details/remuneration/cycle=2026-11&trainerId=foreign'
  await reads.read(cycle, 0, 0, async () => ['authorized totals'])
  const denial = Object.assign(new Error('Unavailable'), { code: 'not_found', status: 404, resourceDenied: true })
  await expect(reads.read(child, 0, 0, async () => { throw denial })).rejects.toBe(denial)
  expect(reads.value(cycle, 0)).toEqual(['authorized totals'])
})

it('keeps the newer read when an older response arrives after a write', async () => {
  const reads = createPortalReadState(() => 0)
  let release
  const old = reads.read('inbox', 0, 0, () => new Promise(resolve => { release = resolve }), () => {})
  await Promise.resolve()
  await reads.read('inbox', 0, 1, async () => ['new'], () => {})
  const rejected = expect(old).rejects.toMatchObject({ code: 'READ_SUPERSEDED' })
  release(['old'])
  await rejected
  expect(reads.value('inbox', 0)).toEqual(['new'])
})

it('rejects old-login replies and clears cached private data on the next identity', async () => {
  let generation = 0, release
  const reads = createPortalReadState(() => generation)
  await reads.read('calendar', 0, 0, async () => ['private'], () => {})
  const pending = reads.read('inbox', 0, 0, () => new Promise(resolve => { release = resolve }), () => {})
  const rejected = expect(pending).rejects.toMatchObject({ code: 'SESSION_CHANGED' })
  await Promise.resolve()
  generation = 1
  expect(reads.value('calendar', 1)).toBeUndefined()
  release(['old account'])
  await rejected
  expect(reads.value('inbox', 1)).toBeUndefined()
})

it('rejects a pre-write result even when no replacement read has started', async () => {
  let revision = 0, release
  const reads = createPortalReadState(() => 0, { revision: () => revision })
  await reads.read('calendar', 0, 0, async () => ['retained'], () => {})
  const pending = reads.read('calendar', 0, 0, () => new Promise(resolve => { release = resolve }), () => {})
  await Promise.resolve()
  revision++
  const rejected = expect(pending).rejects.toMatchObject({ code: 'READ_SUPERSEDED' })
  release(['obsolete'])
  await rejected
  expect(reads.value('calendar', 0)).toEqual(['retained'])
})

it('shares fresh validated null values without moving their validation deadline', async () => {
  let now = 0, calls = 0
  const reads = createPortalReadState(() => 0, { now: () => now })
  const fetch = async () => { calls++; return null }
  await reads.read('email', 0, 0, fetch, () => {}, { maxAge: 300000 })
  now = 299999
  expect(await reads.read('email', 0, 0, fetch, () => {}, { maxAge: 300000 })).toBeNull()
  expect(calls).toBe(1)
  now = 300000
  await reads.read('email', 0, 0, fetch, () => {}, { maxAge: 300000 })
  expect(calls).toBe(2)
})

it('does not resurrect an evicted entry or publish it to subscribers', async () => {
  let release
  const reads = createPortalReadState(() => 0)
  const pending = reads.read('detail', 0, 0, () => new Promise(resolve => { release = resolve }), () => {})
  await Promise.resolve()
  reads.remove('detail', 0)
  const rejected = expect(pending).rejects.toMatchObject({ code: 'READ_SUPERSEDED' })
  release({ secret: 'retired' })
  await rejected
  expect(reads.value('detail', 0)).toBeUndefined()
})

it('invalidates in-flight query membership and notifies subscribers after a write', async () => {
  let release
  const notifications = []
  const reads = createPortalReadState(() => 0)
  const unsubscribe = reads.subscribe('list', 0, event => notifications.push(event))
  await reads.read('list', 0, 0, async () => ['old'], () => {})
  const pending = reads.read('list', 0, 0, () => new Promise(resolve => { release = resolve }), () => {})
  await Promise.resolve()
  reads.invalidate(0, name => name === 'list')
  const rejected = expect(pending).rejects.toMatchObject({ code: 'READ_SUPERSEDED' })
  release(['obsolete membership'])
  await rejected
  expect(reads.value('list', 0)).toEqual(['old'])
  expect(reads.states(0).list.stale).toBe(true)
  expect(notifications.filter(Boolean)).toEqual([{ invalidated: true }])
  unsubscribe()
})


it('never returns a replacement login value to a retired caller or joiner', async () => {
  let generation = 0, release
  const reads = createPortalReadState(() => generation)
  const first = reads.read('profile', 0, 0, () => new Promise(resolve => { release = resolve }))
  const joined = reads.read('profile', 0, 0, async () => 'not dispatched')
  const checks = [expect(first).rejects.toMatchObject({ code: 'SESSION_CHANGED' }), expect(joined).rejects.toMatchObject({ code: 'SESSION_CHANGED' })]
  await Promise.resolve()
  generation = 1
  await reads.read('profile', 1, 0, async () => 'new login')
  release('old login')
  await Promise.all(checks)
  expect(reads.value('profile', 1)).toBe('new login')
})

it('notifies mounted same-login subscribers on retirement and subsequent validation', async () => {
  const reads = createPortalReadState(() => 0)
  const values = []
  reads.subscribe('profile', 0, () => values.push(reads.value('profile', 0)))
  await reads.read('profile', 0, 0, async () => 'before')
  reads.clear()
  expect(values.at(-1)).toBeUndefined()
  await reads.read('profile', 0, 0, async () => 'after')
  expect(values.at(-1)).toBe('after')
})

it('does not let an old subject denial evict a newer authorized representation', async () => {
  let reject
  const reads = createPortalReadState(() => 0)
  const old = reads.read('detail', 0, 0, () => new Promise((_, fail) => { reject = fail }))
  const rejected = expect(old).rejects.toMatchObject({ code: 'READ_SUPERSEDED' })
  await Promise.resolve()
  await reads.read('detail', 0, 1, async () => 'current authorized')
  reject(Object.assign(new Error('old denial'), { status: 404, resourceDenied: true }))
  await rejected
  expect(reads.value('detail', 0)).toBe('current authorized')
})

it('retains only the bounded recent calendar working set and preserves the current view', async () => {
  const reads = createPortalReadState(() => 0)
  for (let index = 0; index < 8; index++) await reads.read(`view/calendar/${index}`, 0, 0, async () => ({ week: index }))
  expect(Object.keys(reads.states(0))).toHaveLength(5)
  expect(reads.value('view/calendar/0', 0)).toBeUndefined()
  expect(reads.value('view/calendar/7', 0)).toEqual({ week: 7 })
})

it('evicts unpinned speculative data before an oversized visible detail', async () => {
  const reads = createPortalReadState(() => 0, { maxBytes: 100 })
  reads.retain('mounted detail', ['view/session/visible'], 0)
  await reads.read('view/session/visible', 0, 0, async () => 'v'.repeat(60))
  await expect(reads.read('view/session/warm', 0, 0, async () => 'w'.repeat(60), undefined, { speculative: true })).rejects.toMatchObject({ code: 'READ_DEFERRED' })
  expect(reads.value('view/session/visible', 0)).toBe('v'.repeat(60))
  expect(reads.value('view/session/warm', 0)).toBeUndefined()
})

it('counts retained stale values against the memory budget after write invalidation', async () => {
  const reads = createPortalReadState(() => 0, { maxBytes: 300 })
  for (let index = 0; index < 5; index++) {
    await reads.read(`view/calendar/${index}`, 0, index, async () => 'x'.repeat(92))
    reads.invalidate(0)
  }
  expect(Object.keys(reads.states(0))).toEqual(['view/calendar/4'])
  expect(reads.value('view/calendar/4', 0)).toBe('x'.repeat(92))
})

it('promotes a shared speculative read before its deferred loader starts', async () => {
  const reads = createPortalReadState(() => 0)
  const lanes = []
  const warm = reads.read('ownProfile', 0, 0, async options => { lanes.push(options.speculative); return 'profile' }, undefined, { speculative: true })
  const selected = reads.read('ownProfile', 0, 0, async () => { throw new Error('duplicate fetch') })
  expect(await Promise.all([warm, selected])).toEqual(['profile', 'profile'])
  expect(lanes).toEqual([false])
})

it.each(['DAILY_MFA_REQUIRED', 'SESSION_RECHECK', 'CSRF_REJECTED'])('delivers current account evidence across an unrelated write: %s', async code => {
  let reject, revision = 0
  const reads = createPortalReadState(() => 0, { revision: () => revision })
  const pending = reads.read('view/session/current', 0, revision, () => new Promise((_, fail) => { reject = fail }))
  const check = expect(pending).rejects.toMatchObject({ code })
  await Promise.resolve()
  revision++
  reads.invalidate(0)
  reject(Object.assign(new Error('Authority changed'), { code }))
  await check
})

it('does not let a pre-unlock denial lock a newly verified daily session', async () => {
  let reject, authority = 0
  const reads = createPortalReadState(() => 0, { authority: () => authority })
  const pending = reads.read('view/session/current', 0, 0, () => new Promise((_, fail) => { reject = fail }))
  const check = expect(pending).rejects.toMatchObject({ code: 'READ_SUPERSEDED' })
  await Promise.resolve()
  authority++
  reject(Object.assign(new Error('Old lock'), { code: 'DAILY_MFA_REQUIRED', status: 423 }))
  await check
})


it('releases departed views across resource families and admits warming after pruning', async () => {
  const reads = createPortalReadState(() => 0, { maxBytes: 128 })
  reads.retain('home', ['view/calendar/month'], 0)
  await reads.read('view/calendar/month', 0, 0, async () => 'h'.repeat(40))
  reads.retain('detail', ['view/session/one'], 0)
  await reads.read('view/session/one', 0, 0, async () => 'd'.repeat(40))
  await expect(reads.read('clients/page1', 0, 0, async () => 'clients', undefined, { speculative: true })).rejects.toMatchObject({ code: 'READ_DEFERRED' })
  reads.retain('initial preparation', ['clients/required'], 0)
  await expect(reads.read('clients/required', 0, 0, async () => 'required', undefined, { speculative: true })).resolves.toBe('required')
  reads.retain('initial preparation', [], 0)
  reads.retain('home', [], 0)
  expect(reads.value('view/calendar/month', 0)).toBeUndefined()
  expect(reads.value('view/session/one', 0)).toBe('d'.repeat(40))
  reads.retain('detail', [], 0)
  await expect(reads.read('clients/page1', 0, 0, async () => 'clients', undefined, { speculative: true })).resolves.toBe('clients')
})

it('does not release another mounted owner or a newer login from an old cleanup', async () => {
  let generation = 0
  const reads = createPortalReadState(() => generation, { maxBytes: 50 })
  reads.retain('first', ['ownProfile'], 0)
  reads.retain('second', ['ownProfile'], 0)
  await reads.read('ownProfile', 0, 0, async () => 'p'.repeat(40))
  reads.retain('first', [], 0)
  expect(reads.value('ownProfile', 0)).toBe('p'.repeat(40))
  generation++
  reads.retain('second', ['ownProfile'], 1)
  await reads.read('ownProfile', 1, 0, async () => 'n'.repeat(40))
  reads.retain('second', [], 0)
  expect(reads.value('ownProfile', 1)).toBe('n'.repeat(40))
  reads.retain('second', [], 1)
  expect(reads.value('ownProfile', 1)).toBeUndefined()
})


it.each(['invalidate', 'clear'])('does not let a retired request pin its replacement after %s', async operation => {
  const reads = createPortalReadState(() => 0, { maxBytes: 128 })
  let release
  const old = reads.read('view/session/one', 0, 0, () => new Promise(resolve => { release = resolve }))
  const rejection = expect(old).rejects.toMatchObject({ code: 'READ_SUPERSEDED' })
  await Promise.resolve()
  reads[operation](0)
  await reads.read('view/session/one', 0, 1, async () => 'n'.repeat(90))
  expect(reads.value('view/session/one', 0)).toBeUndefined()
  await expect(reads.read('clients/page1', 0, 1, async () => ['client'], undefined, { speculative: true })).resolves.toEqual(['client'])
  release('retired')
  await rejection
  expect(reads.value('clients/page1', 0)).toEqual(['client'])
})


it('advances only the reviewed cached entity and fences a pre-commit reply', async () => {
  const reads = createPortalReadState(() => 0)
  await reads.read('ownProfile', 0, 0, async () => ({ id: 'owner', version: 1, name: 'Before' }))
  let release
  const old = reads.read('ownProfile', 0, 0, () => new Promise(resolve => { release = resolve }))
  const rejected = expect(old).rejects.toMatchObject({ code: 'READ_SUPERSEDED' })
  await Promise.resolve()
  expect(reads.commit('ownProfile', 0, 1, { id: 'owner', version: 2, name: 'Saved' }, 1)).toBe(true)
  release({ id: 'owner', version: 1, name: 'Before' })
  await rejected
  expect(reads.value('ownProfile', 0)).toEqual({ id: 'owner', version: 2, name: 'Saved' })
  expect(reads.commit('ownProfile', 0, 1, { id: 'owner', version: 2, name: 'Older receipt' }, 1)).toBe(false)
  expect(reads.commit('absent', 0, 1, { id: 'owner', version: 2 }, 1)).toBe(false)
  expect(reads.commit('ownProfile', 0, 1, { id: 'foreign', version: 3 }, 2)).toBe(false)
  expect(reads.value('ownProfile', 0).name).toBe('Saved')
})

it('retires all cached query variants on a current domain forbidden but preserves unrelated reads', async () => {
  const reads = createPortalReadState(() => 0)
  for (const key of ['admins/page1', 'admins/search', 'details/admins/id', 'content/page1']) await reads.read(key, 0, 0, async () => ['private'])
  const denial = Object.assign(new Error('Denied'), { code: 'forbidden', status: 403 })
  await expect(reads.read('admins/page1', 0, 0, async () => { throw denial })).rejects.toMatchObject({ resourceDenied: true })
  for (const key of ['admins/page1', 'admins/search', 'details/admins/id']) expect(reads.value(key, 0)).toBeUndefined()
  expect(reads.value('content/page1', 0)).toEqual(['private'])
})

it('retains three pages per client and tab collection instead of three Sessions queries globally', async () => {
  const reads = createPortalReadState(() => 0)
  const key = (client, period, page) => `sessions/client=${client}&page=${page}&period=${period}`
  const put = name => reads.read(name, 0, 0, async () => ({ items: [name] }), undefined, { maxAge: 120000 })
  for (const client of ['a', 'b']) for (const period of ['history', 'upcoming']) for (const page of [1, 2, 3]) await put(key(client, period, page))
  expect(Object.keys(reads.states(0))).toHaveLength(12)
  await put(key('a', 'history', 4))
  expect(reads.retained(key('a', 'history', 1), 0)).toBeNull()
  for (const client of ['a', 'b']) for (const period of ['history', 'upcoming']) {
    if (client === 'a' && period === 'history') continue
    expect(reads.retained(key(client, period, 1), 0)?.value.items).toEqual([key(client, period, 1)])
  }
})


it('keeps an ordinary on-demand detail window alongside protected initial views', async () => {
  let tick = 0
  const reads = createPortalReadState(() => 0, { now: () => ++tick })
  const initial = Array.from({ length: 30 }, (_, index) => `details/clients/prepared-${index}`)
  reads.retain('prepared views', initial, 0)
  for (const key of initial) await reads.read(key, 0, 0, async () => ({ id: key }))
  for (let index = 0; index < 24; index++) await reads.read(`details/clients/opened-${index}`, 0, 0, async () => ({ id: index }))
  expect(reads.retained('details/clients/opened-0', 0)?.value.id).toBe(0)
  await reads.read('details/clients/opened-24', 0, 0, async () => ({ id: 24 }))
  expect(initial.every(key => reads.retained(key, 0))).toBe(true)
  expect(reads.retained('details/clients/opened-0', 0)?.value.id).toBe(0)
  expect(reads.retained('details/clients/opened-1', 0)).toBeNull()
  expect(reads.retained('details/clients/opened-24', 0)?.value.id).toBe(24)
})


it('does not reauthorize invalidated display values merely by starting a replacement read', async () => {
  const reads = createPortalReadState(() => 0)
  const key = 'details/clients/assigned'
  await reads.read(key, 0, 0, async () => ({ id: 'former assignment' }))
  reads.invalidate(0)
  let finish
  const replacement = reads.read(key, 0, 0, () => new Promise(resolve => { finish = resolve }))
  await Promise.resolve()
  expect(reads.retained(key, 0)).toBeNull()
  finish({ id: 'current assignment' })
  await replacement
  expect(reads.retained(key, 0)?.value.id).toBe('current assignment')
})

it('publishes every prepared child together and keeps newer independent reads', async () => {
  const reads = createPortalReadState(() => 0)
  const observed = []
  reads.subscribe('summary', 0, () => observed.push([reads.value('context', 0), reads.value('inbox', 0)]))
  await reads.read('context', 0, 0, async ({ stage }) => {
    stage(new Map([['summary', 1], ['inbox', 'old']]))
    await reads.read('inbox', 0, 0, async () => 'new')
    expect(reads.value('summary', 0)).toBeUndefined()
    return 'ready'
  }, undefined, { bundle: true })
  expect(observed).toEqual([['ready', 'new']])
  expect(reads.value('summary', 0)).toBe(1)
})

it('discards staged children after a write invalidates even one bundled resource', async () => {
  const reads = createPortalReadState(() => 0)
  await reads.read('inbox', 0, 0, async () => 'previous')
  const pending = reads.read('context', 0, 0, async ({ stage }) => {
    stage(new Map([['summary', 1], ['inbox', 'late']]))
    reads.invalidate(0, name => name === 'inbox')
    return 'late'
  }, undefined, { bundle: true })
  await expect(pending).rejects.toMatchObject({ code: 'READ_SUPERSEDED' })
  expect(reads.value('inbox', 0)).toBe('previous')
  expect(reads.value('summary', 0)).toBeUndefined()
  expect(reads.value('context', 0)).toBeUndefined()
})

it('keeps prepared records private when validation fails or the login changes', async () => {
  let generation = 0
  const reads = createPortalReadState(() => generation)
  const prepare = change => reads.read('context', 0, 0, async ({ stage }) => {
    stage(new Map([['ownProfile', 'private']]))
    if (!change) throw new Error('Invalid page')
    generation++
    return 'private'
  }, undefined, { bundle: true })
  await expect(prepare(false)).rejects.toThrow('Invalid page')
  expect(reads.value('ownProfile', 0)).toBeUndefined()
  await expect(prepare(true)).rejects.toMatchObject({ code: 'SESSION_CHANGED' })
  expect(reads.value('ownProfile', 1)).toBeUndefined()
  expect(reads.value('context', 1)).toBeUndefined()
})

it('evicts revoked cover details, health data and matching sessions without losing unrelated clients', async () => {
  const reads = createPortalReadState(() => 0)
  const client = 'details/clients/resource=clients&subject=A'
  const session = 'view/session/subject=B&view=session'
  const calendar = 'view/calendar/start=today&view=calendar'
  const nested = ['details/clients/A/notes/1', 'details/clients/A/assessments/1', 'details/clients/A/progress', 'sessions/client=A&page=1']
  const other = 'details/clients/resource=clients&subject=C'
  const denied = Object.assign(new Error('Unavailable'), { resourceDenied: true, status: 404 })
  const fail = key => expect(reads.read(key, 0, 0, async () => { throw denied }, undefined, { force: true })).rejects.toBe(denied)
  for (const key of [client, ...nested, other, session]) await reads.read(key, 0, 0, async () => ({ scope: { temporaryCover: key === client } }))
  await reads.read(calendar, 0, 0, async () => ({ data: { sessions: [{ id: 'B' }] } }))
  const signals = []
  reads.subscribe(client, 0, event => { if (event) signals.push(event) })
  reads.invalidate(0, key => key === client, { assignment: true })
  expect(signals).toEqual([{ invalidated: true, withhold: true, assignment: true }])
  await fail(client)
  for (const key of [client, ...nested]) expect(reads.value(key, 0)).toBeUndefined()
  expect(reads.retained(other, 0)).not.toBeNull()
  expect(reads.retained(session, 0)).not.toBeNull()
  await fail(session)
  expect(reads.retained(session, 0)).toBeNull()
  expect(reads.retained(calendar, 0)).toBeNull()
})

it('withholds stale cover links on a quiet wake and removes denied messages from their inbox pages', async () => {
  const reads = createPortalReadState(() => 0)
  const detail = 'details/message/subject=handoff'
  const other = 'details/message/subject=pay'
  const first = 'inbox/category=all&page=1'
  const second = 'inbox/category=all&page=2'
  const booking = { id: 'handoff', relatedLinks: [{ type: 'session', id: 'cover' }, { type: 'client', id: 'client' }] }
  const pay = { id: 'pay', relatedLinks: [{ type: 'remuneration', id: 'pay' }] }
  for (const [key, row] of [[detail, booking], [first, booking], [second, pay], [other, pay]]) {
    await reads.read(key, 0, 0, async () => ({ items: [row] }))
  }
  const events = []
  for (const key of [detail, first, second, other]) reads.subscribe(key, 0, event => { if (event) events.push([key, event]) })
  // A quiet socket wake can change access without adding a message.
  reads.invalidate(0, name => name.startsWith('view/session/'), { assignment: true })
  expect(reads.retained(detail, 0)).toBeNull()
  expect(events).toEqual([[detail, { invalidated: true, withhold: true, assignment: true }]])
  const denied = Object.assign(new Error('Unavailable'), { resourceDenied: true, status: 404 })
  await expect(reads.read(detail, 0, 0, async () => { throw denied })).rejects.toBe(denied)
  expect(reads.retained(first, 0)).toBeNull()
  expect(events).toContainEqual([first, { invalidated: true, withhold: true }])
  for (const key of [other, second]) expect(reads.value(key, 0)).toEqual({ items: [pay] })
})
