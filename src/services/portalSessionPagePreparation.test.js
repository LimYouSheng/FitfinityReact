import { expect, it, vi } from 'vitest'
import { createSessionPagePreparation } from './portalSessionPagePreparation.js'
import { createPortalReadState } from './portalReadState.js'
import { portalViewKey } from './apiPortalViews.js'
import { sessionPageKey } from './apiPortalSessionPage.js'

function fixture(fetch = async id => ({ id })) {
  let generation = 0, visible = true
  const reads = createPortalReadState(() => generation)
  const network = vi.fn(fetch)
  const readDetail = (subject, expected) => reads.read(portalViewKey({ view: 'session', subject }), expected, 0, () => network(subject), undefined, { speculative: true, maxAge: 300000 })
  const onFailure = vi.fn()
  const prepare = createSessionPagePreparation({ reads, readDetail, scope: () => generation, available: () => visible, onFailure })
  return { reads, network, prepare, onFailure, readDetail,
    visible(value) { visible = value; prepare.resume() },
    retire() { generation++; prepare.resume() },
    async page(number, ids) {
      const key = sessionPageKey({ page: number })
      const value = await reads.read(key, generation, 0, async () => ({ items: ids.map(id => ({ id })) }))
      prepare.prepare(key, value, generation)
      return { key, value }
    },
  }
}

it('prepares every record on a later page and reuses the details on repeat visits', async () => {
  const f = fixture()
  const ids = Array.from({ length: 20 }, (_, i) => `session-${i}`)
  const page = await f.page(2, ids)
  await vi.waitFor(() => expect(f.network).toHaveBeenCalledTimes(20))
  await vi.waitFor(() => expect(f.reads.retained(portalViewKey({ view: 'session', subject: ids.at(-1) }), 0)?.value).toEqual({ id: ids.at(-1) }))
  f.prepare.prepare(page.key, page.value, 0)
  for (const id of ids) expect(await f.readDetail(id, 0)).toEqual({ id })
  expect(f.network).toHaveBeenCalledTimes(20)
})

it('bounds preparation and shares a detail request with an immediate foreground open', async () => {
  const release = new Map()
  const f = fixture(id => new Promise(resolve => release.set(id, resolve)))
  await f.page(2, ['a', 'b', 'c'])
  await vi.waitFor(() => expect(f.network).toHaveBeenCalledTimes(2))
  const opened = f.readDetail('a', 0)
  expect(f.network).toHaveBeenCalledTimes(2)
  release.get('a')({ id: 'a' })
  expect(await opened).toEqual({ id: 'a' })
  await vi.waitFor(() => expect(f.network).toHaveBeenCalledTimes(3))
  release.get('b')({ id: 'b' }); release.get('c')({ id: 'c' })
})

it('pauses queued records while hidden and resumes without refetching completed details', async () => {
  const f = fixture()
  f.visible(false)
  await f.page(2, ['a', 'b', 'c'])
  expect(f.network).not.toHaveBeenCalled()
  f.visible(true)
  await vi.waitFor(() => expect(f.network).toHaveBeenCalledTimes(3))
  f.visible(false); f.visible(true)
  expect(f.network).toHaveBeenCalledTimes(3)
})

it('retains full page details beyond the ordinary record budget, then releases evicted pages', async () => {
  const f = fixture()
  for (let page = 1; page <= 3; page++) {
    await f.page(page, Array.from({ length: 20 }, (_, i) => `${page}-${i}`))
    await vi.waitFor(() => expect(f.network).toHaveBeenCalledTimes(page * 20))
  }
  for (let page = 1; page <= 3; page++) for (let i = 0; i < 20; i++) expect(f.reads.retained(portalViewKey({ view: 'session', subject: `${page}-${i}` }), 0)).not.toBeNull()
  await f.page(4, Array.from({ length: 20 }, (_, i) => `4-${i}`))
  await vi.waitFor(() => expect(f.network).toHaveBeenCalledTimes(80))
  expect(f.reads.retained(sessionPageKey({ page: 1 }), 0)).toBeNull()
  for (let page = 2; page <= 4; page++) for (let i = 0; i < 20; i++) expect(f.reads.retained(portalViewKey({ view: 'session', subject: `${page}-${i}` }), 0)).not.toBeNull()
})

it('does not start obsolete queued records after a login change', async () => {
  const f = fixture()
  f.visible(false)
  await f.page(2, ['old'])
  f.retire(); f.visible(true)
  expect(f.network).not.toHaveBeenCalled()
})

it('discards invalidated page work instead of preparing an obsolete membership', async () => {
  const f = fixture()
  f.visible(false)
  const page = await f.page(2, ['removed'])
  f.reads.invalidate(0, key => key === page.key)
  f.visible(true)
  expect(f.network).not.toHaveBeenCalled()
})

it('keeps successful records after a partial failure and retries only the failed detail', async () => {
  let failed = false
  const f = fixture(async id => { if (id === 'b' && !failed) { failed = true; throw new Error('Unavailable') } return { id } })
  const page = await f.page(2, ['a', 'b', 'c'])
  await vi.waitFor(() => expect(f.onFailure).toHaveBeenCalledTimes(1))
  await vi.waitFor(() => expect(f.reads.retained(portalViewKey({ view: 'session', subject: 'c' }), 0)).not.toBeNull())
  f.prepare.prepare(page.key, page.value, 0)
  await vi.waitFor(() => expect(f.network).toHaveBeenCalledTimes(4))
  expect(f.network.mock.calls.map(([id]) => id)).toEqual(['a', 'b', 'c', 'b'])
})

it('leaves deferred network work paused until an explicit activity recovery', async () => {
  let offline = true
  const f = fixture(async id => { if (offline) throw Object.assign(new Error('Offline'), { code: 'NETWORK_ERROR' }); return { id } })
  await f.page(2, ['a'])
  await vi.waitFor(() => expect(f.onFailure).toHaveBeenCalledTimes(1))
  await Promise.resolve()
  expect(f.network).toHaveBeenCalledTimes(1)
  offline = false; f.visible(true)
  await vi.waitFor(() => expect(f.reads.retained(portalViewKey({ view: 'session', subject: 'a' }), 0)).not.toBeNull())
  expect(f.network).toHaveBeenCalledTimes(2)
})

it('forwards session expiry even when the transport already retired the generation', async () => {
  const f = fixture(async () => { f.retire(); throw Object.assign(new Error('Expired'), { code: 'SESSION_EXPIRED' }) })
  await f.page(2, ['a'])
  await vi.waitFor(() => expect(f.onFailure).toHaveBeenCalledWith(expect.objectContaining({ code: 'SESSION_EXPIRED' }), 0))
  expect(f.network).toHaveBeenCalledTimes(1)
})

it('finishes in-flight records but starts no further record while hidden', async () => {
  const release = new Map()
  const f = fixture(id => new Promise(resolve => release.set(id, resolve)))
  await f.page(2, ['a', 'b', 'c'])
  await vi.waitFor(() => expect(f.network).toHaveBeenCalledTimes(2))
  f.visible(false)
  release.get('a')({ id: 'a' }); release.get('b')({ id: 'b' })
  await vi.waitFor(() => expect(f.reads.retained(portalViewKey({ view: 'session', subject: 'b' }), 0)).not.toBeNull())
  expect(f.network).toHaveBeenCalledTimes(2)
  f.visible(true)
  await vi.waitFor(() => expect(f.network).toHaveBeenCalledTimes(3))
  release.get('c')({ id: 'c' })
})
