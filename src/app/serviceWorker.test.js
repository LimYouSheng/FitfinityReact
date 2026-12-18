// @vitest-environment node
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { describe, expect, it, vi } from 'vitest'

const origin = 'https://staff.example.test'
const resourcesFor = base => [base, `${base}assets/app-build.js`, `${base}assets/app-build.css`, `${base}icons/icon-192.png`]
const prefixFor = base => `fitfinity-react-shell-${encodeURIComponent(base)}-`

function worker(base, indexedDB) {
  const handlers = {}
  const cache = { addAll: vi.fn().mockResolvedValue(undefined), match: vi.fn().mockResolvedValue(undefined), put: vi.fn() }
  const caches = { open: vi.fn().mockResolvedValue(cache), keys: vi.fn().mockResolvedValue([]), delete: vi.fn().mockResolvedValue(true) }
  const self = { location: { origin }, addEventListener: (name, callback) => { handlers[name] = callback }, clients: { claim: vi.fn().mockResolvedValue(undefined), matchAll: vi.fn().mockResolvedValue([]) }, skipWaiting: vi.fn() }
  const fetch = vi.fn().mockResolvedValue(new Response('network response'))
  const source = readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8')
    .replace("'__BASE_PATH__'", JSON.stringify(base))
    .replace('__BUILD_REVISION__', 'test-release')
    .replace('/* __PRECACHE__ */ []', JSON.stringify(resourcesFor(base)))
  class BrowserRequest extends Request {
    constructor(input, options) { super(new URL(input, origin), options) }
  }
  runInNewContext(source, { self, indexedDB, caches, fetch, URL, Request: BrowserRequest })
  const lifecycle = name => {
    let pending
    handlers[name]({ waitUntil: promise => { pending = promise } })
    return pending
  }
  const request = (pathname, options = {}) => {
    const event = { request: { url: new URL(pathname, origin).href, method: 'GET', mode: 'cors', headers: new Headers(), ...options }, respondWith: vi.fn() }
    handlers.fetch(event)
    return event
  }
  return { cache, caches, self, fetch, lifecycle, request, handlers }
}

describe.each(['/', '/FitfinityReact/'])('production service-worker boundaries at %s', base => {
  const resources = resourcesFor(base)
  const prefix = prefixFor(base), revision = `${prefix}test-release`
  it('prepares the entire release with fresh requests without interrupting active windows', async () => {
    const w = worker(base)
    await w.lifecycle('install')
    expect(w.caches.open).toHaveBeenCalledWith(revision)
    const requests = w.cache.addAll.mock.calls[0][0]
    expect(requests.map(item => new URL(item.url).pathname)).toEqual(resources)
    expect(requests.every(item => item.cache === 'reload')).toBe(true)
    expect(w.self.skipWaiting).not.toHaveBeenCalled()
    expect(w.self.clients.claim).not.toHaveBeenCalled()
  })

  it('rejects a failed installation without deleting or claiming the active release', async () => {
    const w = worker(base)
    w.cache.addAll.mockRejectedValue(new Error('Failed static asset'))
    await expect(w.lifecycle('install')).rejects.toThrow('Failed static asset')
    expect(w.caches.delete).not.toHaveBeenCalled()
    expect(w.self.clients.claim).not.toHaveBeenCalled()
  })

  it('counts cached files only for clients in scope and never auto-activates', async () => {
    const w = worker(base)
    w.self.registration = { active: {} }
    w.caches.has = vi.fn().mockResolvedValue(false)
    const owner = { url: origin + base, postMessage: vi.fn() }
    const outside = { url: 'https://unrelated.test/', postMessage: vi.fn() }
    w.self.clients.matchAll.mockResolvedValue([owner, outside])
    w.cache.add = vi.fn().mockResolvedValue(undefined)
    await w.lifecycle('install')
    expect(owner.postMessage.mock.calls.map(([message]) => message)).toEqual(resources.map((_, index) =>
      ({ type: 'FITFINITY_UPDATE_PROGRESS', completed: index + 1, total: resources.length })))
    expect(w.cache.add.mock.calls.map(([r]) => new URL(r.url).pathname)).toEqual(resources)
    expect(w.cache.add.mock.calls.every(([r]) => r.cache === 'reload')).toBe(true)
    expect(outside.postMessage).not.toHaveBeenCalled()
    expect(w.self.skipWaiting).not.toHaveBeenCalled()
  })

  it('removes a partial new cache after every pending file settles', async () => {
    const w = worker(base)
    w.self.registration = { active: {} }
    w.caches.has = vi.fn().mockResolvedValue(false)
    let saved = false
    w.cache.add = vi.fn().mockRejectedValueOnce(new Error('Missing icon')).mockImplementation(async () => { await Promise.resolve(); saved = true })
    w.caches.delete.mockImplementation(async () => { expect(saved).toBe(true) })
    await expect(w.lifecycle('install')).rejects.toThrow('Missing icon')
    expect(w.caches.delete).toHaveBeenCalledExactlyOnceWith(revision)
    expect(w.self.clients.claim).not.toHaveBeenCalled()
    expect(w.self.skipWaiting).not.toHaveBeenCalled()
  })

  it('cleans only older owned caches before claiming clients on activation', async () => {
    const w = worker(base)
    w.caches.keys.mockResolvedValue([revision, `${prefix}old-release`, `${prefixFor('/another-app/')}old-release`, 'fitfinity-react-shell-legacy', 'fitfinity-member-cache', 'other-app-cache'])
    await w.lifecycle('activate')
    expect(w.caches.delete.mock.calls).toEqual([[`${prefix}old-release`]])
    expect(w.self.clients.claim).toHaveBeenCalledTimes(1)
    expect(w.caches.delete.mock.invocationCallOrder[0]).toBeLessThan(w.self.clients.claim.mock.invocationCallOrder[0])
  })

  it('pins root navigation to matching cached HTML while a newer release is on the network', async () => {
    const w = worker(base)
    const current = new Response('current release')
    w.cache.match.mockResolvedValue(current)
    const event = w.request(base, { mode: 'navigate' })
    const response = await event.respondWith.mock.calls[0][0]
    expect(await response.text()).toBe('current release')
    expect(w.cache.match).toHaveBeenCalledWith(base)
    expect(w.fetch).not.toHaveBeenCalled()
  })

  it('leaves API, auth, uploaded media, external, POST, query and range requests to the network', () => {
    const w = worker(base)
    const examples = [
      [`${base}api/clients`], [`${base}auth/callback`, { mode: 'navigate' }], [`${base}private/video.mp4`],
      ['/another-app/', { mode: 'navigate' }], ['/another-app/assets/app-build.js'],
      ['https://media.example.test/video.mp4'], [`${base}assets/app-build.js`, { method: 'POST' }],
      [`${base}?code=secret`, { mode: 'navigate' }], [`${base}assets/app-build.js?token=secret`],
      [`${base}assets/app-build.js`, { headers: new Headers({ range: 'bytes=0-10' }) }],
    ]
    for (const [url, options] of examples) expect(w.request(url, options).respondWith).not.toHaveBeenCalled()
    expect(w.caches.open).not.toHaveBeenCalled()
  })

  it('serves the precached build bundle without a network dependency', async () => {
    const w = worker(base)
    w.cache.match.mockResolvedValue(new Response('offline bundle'))
    const event = w.request(`${base}assets/app-build.js`)
    expect(await (await event.respondWith.mock.calls[0][0]).text()).toBe('offline bundle')
    expect(w.fetch).not.toHaveBeenCalled()
  })

  it('falls back to the network for an evicted asset without caching an error response', async () => {
    const w = worker(base)
    w.fetch.mockResolvedValue(new Response('unavailable', { status: 503 }))
    const event = w.request(`${base}assets/app-build.js`)
    expect((await event.respondWith.mock.calls[0][0]).status).toBe(503)
    expect(w.fetch).toHaveBeenCalledWith(event.request)
    expect(w.cache.put).not.toHaveBeenCalled()
  })
})


describe('explicit update activation', () => {
  it('activates only for an explicit request from the sole app window', async () => {
    const w = worker('/')
    w.self.clients.matchAll.mockResolvedValue([{ id: 'app', url: `${origin}/` }])
    let pending
    w.handlers.message({ data: { type: 'FITFINITY_ACTIVATE_UPDATE' }, source: { id: 'app', postMessage: vi.fn() }, waitUntil: task => { pending = task } })
    await pending
    expect(w.self.skipWaiting).toHaveBeenCalledTimes(1)
  })
  it('blocks activation over another open window and reports why to the requester', async () => {
    const w = worker('/')
    const source = { id: 'app', postMessage: vi.fn() }
    w.self.clients.matchAll.mockResolvedValue([{ id: 'app', url: `${origin}/` }, { id: 'edit', url: `${origin}/#/clients/c1` }])
    let pending
    w.self.clients.matchAll.mockResolvedValueOnce([{ id: 'app', url: origin + '/' }])
    w.handlers.message({ data: { type: 'FITFINITY_UPDATE_PROBE' }, source, waitUntil: task => { pending = task } })
    await pending
    expect(source.postMessage).toHaveBeenCalledWith({ type: 'FITFINITY_UPDATE_READY' })
    expect(w.self.skipWaiting).not.toHaveBeenCalled()
    w.handlers.message({ data: { type: 'FITFINITY_ACTIVATE_UPDATE' }, source, waitUntil: task => { pending = task } })
    await pending
    expect(w.self.skipWaiting).not.toHaveBeenCalled()
    expect(source.postMessage).toHaveBeenCalledWith({ type: 'FITFINITY_UPDATE_BLOCKED' })
  })
  it('ignores unrelated or unowned messages', () => {
    const w = worker('/')
    w.handlers.message({ data: { type: 'OTHER' }, source: { id: 'app' } })
    w.handlers.message({ data: { type: 'FITFINITY_ACTIVATE_UPDATE' } })
    expect(w.self.clients.matchAll).not.toHaveBeenCalled()
    expect(w.self.skipWaiting).not.toHaveBeenCalled()
  })
})

it('only displays a live push for this binding and opens the scoped inbox without a write', async () => {
  function operation(result) {
    const request = { result }
    queueMicrotask(() => request.onsuccess())
    return request
  }
  const get = vi.fn(() => operation('current'))
  const db = { transaction: () => ({ objectStore: () => ({ get }) }), close: vi.fn() }
  const { handlers, self, fetch } = worker('/FitfinityReact/', { open: () => operation(db) })
  self.registration = { showNotification: vi.fn() }
  self.clients.openWindow = vi.fn()
  let pending
  const waitUntil = promise => { pending = promise }
  const push = (binding, expires) => {
    handlers.push({ waitUntil, data: { json: () => ({ binding, expires, title: 'Permissions updated', body: 'Sign in.', id: 'opaque' }) } })
    return pending
  }
  await push('previous', Date.now() + 10000)
  await push('current', Date.now() - 1)
  expect(self.registration.showNotification).not.toHaveBeenCalled()
  await push('current', Date.now() + 10000)
  expect(get).toHaveBeenCalledWith('/FitfinityReact/')
  expect(self.registration.showNotification).toHaveBeenCalledWith('Permissions updated', { body: 'Sign in.', tag: 'opaque' })
  handlers.notificationclick({ waitUntil, notification: { close: vi.fn() } })
  expect(self.clients.openWindow).toHaveBeenCalledWith(origin + '/FitfinityReact/#/messages')
  expect(fetch).not.toHaveBeenCalled()
})
