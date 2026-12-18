// Only an opaque binding lives on the device. The encrypted endpoint stays on the server.
function bindingStore(mode, operation) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('fitfinity-device', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('bindings')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result
      const tx = db.transaction('bindings', mode)
      const store = tx.objectStore('bindings')
      const result = operation(store, new URL(import.meta.env.BASE_URL, location.origin).pathname)
      tx.oncomplete = () => { db.close(); resolve(result.result) }
      tx.onabort = () => { db.close(); reject(tx.error) }
    }
  })
}

export function supported() {
  return Boolean(window.isSecureContext && navigator.serviceWorker && window.PushManager && window.Notification && window.indexedDB)
}

export async function deviceState(bindings) {
  const binding = await bindingStore('readonly', (store, key) => store.get(key))
  if (!binding || !bindings.includes(binding) || Notification.permission !== 'granted') return null
  const registration = await navigator.serviceWorker.getRegistration()
  return await registration?.pushManager.getSubscription() ? binding : null
}

export async function enableDevice(services, publicKey) {
  // Safari needs the permission request to run inside the original user gesture.
  if (await Notification.requestPermission() !== 'granted') return false
  const registration = await navigator.serviceWorker.getRegistration()
  if (!registration?.active) throw new Error('Service worker unavailable')
  const old = await registration.pushManager.getSubscription()
  if (old && !await old.unsubscribe()) throw new Error('Subscription changed')
  const bytes = atob(publicKey.replace(/-/g, '+').replace(/_/g, '/') + '=')
  const subscription = await registration.pushManager.subscribe({
    applicationServerKey: Uint8Array.from(bytes, c => c.charCodeAt(0)), userVisibleOnly: true,
  })
  try {
    const { endpoint, keys } = subscription.toJSON()
    const result = await services.updateDevice({ endpoint, keys, applicationServerKey: publicKey })
    await bindingStore('readwrite', (store, key) => store.put(result.binding, key))
    return result.binding
  } catch (error) {
    await subscription.unsubscribe()
    throw error
  }
}

export async function disableDevice(services, binding) {
  await services.updateDevice({ binding })
  const current = await bindingStore('readonly', (store, key) => store.get(key))
  if (current !== binding) return
  await bindingStore('readwrite', (store, key) => store.delete(key))
  const registration = await navigator.serviceWorker.getRegistration()
  const subscription = await registration?.pushManager.getSubscription()
  await subscription?.unsubscribe()
}

// Retire queued notifications on sign-out. Only the binding read by this login can be removed.
export async function forgetDevice(binding) {
  if (!binding || !supported()) return
  await bindingStore('readwrite', (store, key) => {
    const current = store.get(key)
    current.onsuccess = () => { if (current.result === binding) store.delete(key) }
    return current
  })
}

export function notificationHelp(userAgent) {
  if (/Android/.test(userAgent)) {
    if (/Chrome\//.test(userAgent) && !/EdgA|SamsungBrowser|OPR/.test(userAgent)) {
      return 'In Chrome, open Settings → Site settings → Notifications and allow this site.'
    }
    return 'Allow notifications for this site in your browser and for the browser in Android settings.'
  }
  const name = document.querySelector('meta[name="application-name"]')?.content || 'OneFitfinity Staff'
  return 'Allow notifications for ' + name + ' in your browser or device settings.'
}
