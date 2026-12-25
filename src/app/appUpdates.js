import { waitForReload } from './waitForReload.js'
import { recordReturnEvent } from './returnDiagnostics.js'

export const CHECK_APP_UPDATE = 'fitfinity:check-app-update'
export const RELOAD_APP = 'fitfinity:reload-app'
const base = import.meta.env.BASE_URL
const visible = () => !document.hidden && navigator.onLine !== false
const hour = 60 * 60 * 1000

export function reloadApp() {
  // Preserve the route and request initial preparation on older standalone WebKit.
  try { history.replaceState({ ...history.state, fitfinityUpdate: true }, '', location.href) }
  catch { /* Navigation timing also identifies reloads. */ }
  location.reload()
}

/** Resolve only the worker we asked to activate. Other tabs cannot reload this window. */
function activate(workers, reg, permitted, show, signal) {
  const worker = reg.waiting
  return new Promise(resolve => {
    let sent = false
    const finish = status => {
      clearTimeout(timer)
      workers.removeEventListener('message', message)
      workers.removeEventListener('controllerchange', controlled)
      signal.removeEventListener('abort', abort)
      resolve(status)
    }
    const abort = () => finish('deferred')
    const controlled = () => {
      if (sent && workers.controller === worker) finish('reload')
    }
    const message = event => {
      if (event.source !== worker) return
      if (event.data?.type === 'FITFINITY_UPDATE_BLOCKED') return finish('windows')
      if (event.data?.type !== 'FITFINITY_UPDATE_READY' || sent) return
      if (reg.waiting !== worker || !visible() || !permitted()) return abort()
      sent = true
      clearTimeout(timer)
      timer = setTimeout(() => finish('failed'), 4000)
      show('updating')
      recordReturnEvent('update-activating')
      try { worker.postMessage({ type: 'FITFINITY_ACTIVATE_UPDATE' }) }
      catch { finish('failed') }
    }
    let timer = setTimeout(() => finish('failed'), 1000)
    workers.addEventListener('controllerchange', controlled)
    workers.addEventListener('message', message)
    signal.addEventListener('abort', abort, { once: true })
    try { worker.postMessage({ type: 'FITFINITY_UPDATE_PROBE' }) }
    catch { finish('failed') }
  })
}

/** Only consult a local registration before mounting account preparation. */
async function localRegistration(workers) {
  if (!workers?.controller || !visible()) return
  let timer
  try {
    const reg = await Promise.race([
      workers.getRegistration(base),
      new Promise(resolve => { timer = setTimeout(resolve, 500) }),
    ])
    if (reg?.scope === new URL(base, location.href).href) return reg
  } catch { /* Restricted storage cannot prevent login. */ }
  finally { clearTimeout(timer) }
}

/** Automatic activation is limited to startup and the interval before a daily unlock prompt. */
export function watchUpdates({ workers, blocker, onChange, show, reload, signal }) {
  let reg, installing, checking, switching, manual, deadline, lastCheck = -Infinity
  let entry = { startup: true }
  let requested
  const cancelRequest = () => {
    requested?.stop?.()
    requested = undefined
  }
  const ready = () => Boolean(workers?.controller && reg?.active && reg.waiting && reg.waiting !== reg.active)
  const finish = status => {
    if (signal.aborted || switching) return
    clearTimeout(deadline)
    deadline = undefined
    const completed = entry
    entry = undefined
    show(ready() ? 'ready' : 'idle', manual ? status : undefined)
    manual = false
    completed?.resume?.()
  }
  const defer = () => {
    if (!requested?.current() || !ready()) {
      cancelRequest()
      return finish()
    }
    const reason = navigator.onLine === false ? 'offline' : blocker() ?? 'busy'
    if (!requested.notified || (reason === 'recovery' && requested.notified !== reason)) {
      recordReturnEvent('update-wait-' + reason)
      requested.notified = reason
      show('ready', reason)
    }
    manual = false
    requested.stop ??= waitForReload(() => {
      if (!requested?.current() || !ready()) return cancelRequest()
      if (visible() && !blocker()) void switchVersion()
      else if (visible() && requested.notified !== 'recovery' && blocker() === 'recovery') defer()
    }, onChange)
  }
  const switchVersion = async () => {
    if (signal.aborted || switching) return
    const request = entry
    const permitted = () => request === entry && (request?.startup || (!blocker() && (request || requested?.current())))
    if (!visible() || !ready() || !permitted()) return requested ? defer() : finish()
    if (requested) {
      requested.stop?.()
      requested.stop = null
      manual = true
    }
    switching = true
    clearTimeout(deadline)
    const result = await activate(workers, reg, permitted, request?.resume ? () => {} : show, signal)
    if (signal.aborted) return
    if (result === 'reload') {
      recordReturnEvent('update-reload')
      reload()
      return
    }
    switching = false
    if (result === 'deferred' && requested) return defer()
    cancelRequest()
    finish(result)
  }
  const checked = () => {
    if (entry && ready()) return switchVersion()
    finish(ready() ? undefined : 'current')
  }
  const progress = event => {
    if (switching || !reg?.active || !workers.controller || !installing || event.source !== installing
      || installing !== reg.installing || event.data?.type !== 'FITFINITY_UPDATE_PROGRESS') return
    const { completed, total } = event.data
    if (Number.isSafeInteger(completed) && Number.isSafeInteger(total) && completed > 0 && completed <= total) {
      show({ completed, total })
    }
  }
  const changed = () => {
    if (installing.state === 'installed') checked()
    if (installing.state === 'redundant') finish('failed')
  }
  const found = () => {
    installing?.removeEventListener('statechange', changed)
    installing = reg.installing
    installing?.addEventListener('statechange', changed)
  }
  const attach = registration => {
    reg = registration
    reg.addEventListener('updatefound', found)
    found()
  }
  const check = async event => {
    if (signal.aborted || switching || document.hidden) return
    if (event?.type === CHECK_APP_UPDATE) {
      manual = true
      if (!entry && !reg?.installing) show('checking')
    }
    if (!visible() || !workers) return finish('failed')
    if (ready()) return checked()
    // Timeout releases only the current entry. A late install then uses the ordinary Reload prompt.
    if ((entry || manual) && !deadline) deadline = setTimeout(() => finish('failed'), 15000)
    if (checking || reg?.installing) return
    if (!entry && !manual && performance.now() - lastCheck < hour) return
    checking = true
    lastCheck = performance.now()
    try {
      if (!reg) {
        const registration = await workers.register(import.meta.env.BASE_URL + 'sw.js', { scope: base, updateViaCache: 'none' })
        if (signal.aborted) return
        attach(registration)
      }
      if (!reg.installing && !ready()) await reg.update()
      if (!reg.installing) checked()
    } catch {
      finish('failed')
    } finally { checking = false }
  }
  const requestReload = () => {
    if (switching || requested || !ready()) return
    const worker = reg.waiting
    const shell = document.querySelector('.portal-shell')
    const user = shell?.dataset.userId
    requested = { current: () => worker === reg.waiting && shell?.isConnected && shell.dataset.userId === user && !shell.closest('[hidden]') }
    void switchVersion()
  }
  async function start() {
    const registration = await localRegistration(workers)
    if (signal.aborted) return
    if (registration) attach(registration)
    workers?.addEventListener('message', progress)
    window.addEventListener(CHECK_APP_UPDATE, check)
    window.addEventListener(RELOAD_APP, requestReload)
    document.addEventListener('visibilitychange', check)
    window.addEventListener('online', check)
    // First installation has no older controlled shell. Do not loop after our own reload.
    if (history.state?.fitfinityUpdate === true) {
      lastCheck = performance.now()
      return finish()
    }
    if (!workers?.controller) finish()
    void check()
  }
  signal.addEventListener('abort', () => {
    cancelRequest()
    clearTimeout(deadline)
    installing?.removeEventListener('statechange', changed)
    reg?.removeEventListener('updatefound', found)
    workers?.removeEventListener('message', progress)
    window.removeEventListener(CHECK_APP_UPDATE, check)
    window.removeEventListener(RELOAD_APP, requestReload)
    document.removeEventListener('visibilitychange', check)
    window.removeEventListener('online', check)
  }, { once: true })
  void start()
  return resume => {
    cancelRequest()
    const request = { resume }
    entry = request
    void check()
    return () => {
      if (entry !== request) return
      entry = undefined
      clearTimeout(deadline)
      deadline = undefined
    }
  }
}
