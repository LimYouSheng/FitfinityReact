const BASE = '__BASE_PATH__'
const CACHE_PREFIX = `fitfinity-react-shell-${encodeURIComponent(BASE)}-`
const CACHE = `${CACHE_PREFIX}__BUILD_REVISION__`
const CORE = /* __PRECACHE__ */ []

function inScope(client) {
  const url = new URL(client.url)
  return url.origin === self.location.origin && url.pathname.startsWith(BASE)
}

async function installShell() {
  const requests = CORE.map(url => new Request(url, { cache: 'reload' }))
  // Keep initial installation atomic. Only a separate new release can report
  // progress. Never delete an existing cache on a failed install.
  if (!self.registration?.active || await caches.has(CACHE)) {
    return (await caches.open(CACHE)).addAll(requests)
  }
  const cache = await caches.open(CACHE)
  const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    .then(clients => clients.filter(inScope), () => [])
  let completed = 0
  const results = await Promise.allSettled(requests.map(async request => {
    await cache.add(request)
    completed++
    for (const client of windows) {
      try { client.postMessage({ type: 'FITFINITY_UPDATE_PROGRESS', completed, total: requests.length }) }
      catch { /* Closing a tab must not fail installation. */ }
    }
  }))
  const failure = results.find(result => result.status === 'rejected')
  if (failure) {
    await caches.delete(CACHE)
    throw failure.reason
  }
}

self.addEventListener('install', event => {
  event.waitUntil(installShell())
})

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys
        .filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE)
        .map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  )
})

self.addEventListener('fetch', event => {
  const request = event.request
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin) return
  if (request.headers.has('range')) return

  // Only this deployment's document and build assets belong to this worker.
  const install = /^\?install=(owner|admin|trainer)$/.test(url.search)
  const shellNavigation = request.mode === 'navigate' && [BASE, `${BASE}index.html`].includes(url.pathname) && (!url.search || install)
  const shellAsset = !url.search && CORE.includes(url.pathname) && url.pathname !== BASE
  if (!shellNavigation && !shellAsset) return

  event.respondWith(caches.open(CACHE).then(async cache => {
    // Keep HTML and bundles on one release, even while a newer worker is waiting.
    const cached = await cache.match(shellNavigation ? BASE : request)
    return cached || fetch(request)
  }))
  // No runtime cache: API responses, credentials and uploaded media never enter this cache.
})

// Never activate over another window that could contain an unsaved edit or recording.
self.addEventListener('message', event => {
  const probe = event.data?.type === 'FITFINITY_UPDATE_PROBE'
  if ((!probe && event.data?.type !== 'FITFINITY_ACTIVATE_UPDATE') || !event.source?.id) return
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(windows => {
    const scoped = windows.filter(inScope)
    if (scoped.length !== 1 || scoped[0].id !== event.source.id) {
      event.source.postMessage({ type: 'FITFINITY_UPDATE_BLOCKED' })
      return
    }
    // Recheck on the activation request in case another tab opened after the probe.
    if (probe) return event.source.postMessage({ type: 'FITFINITY_UPDATE_READY' })
    return self.skipWaiting()
  }))
})

// Compare the opaque binding even after all windows have closed or a login changed.
function currentBinding() {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('fitfinity-device', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('bindings')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result
      const request = db.transaction('bindings').objectStore('bindings').get(BASE)
      request.onsuccess = () => { db.close(); resolve(request.result) }
      request.onerror = () => { db.close(); reject(request.error) }
    }
  })
}

async function showAlert(data) {
  if (!data?.binding || typeof data.title !== 'string' || typeof data.body !== 'string' ||
      !Number.isFinite(data.expires) || Date.now() > data.expires || await currentBinding() !== data.binding) return
  await self.registration.showNotification(data.title, { body: data.body, tag: data.id })
  const windows = await self.clients.matchAll({ type: 'window' })
  for (const client of windows.filter(inScope)) client.postMessage({ type: 'FITFINITY_NEW_MESSAGE' })
}

self.addEventListener('push', event => {
  if (event.data) event.waitUntil(showAlert(event.data.json()))
})

self.addEventListener('notificationclick', event => {
  event.notification.close()
  // Do not replace a draft or trust an object URL from a push. The app checks login and MFA.
  event.waitUntil(self.clients.openWindow(new URL(BASE + '#/messages', self.location.origin).href))
})
