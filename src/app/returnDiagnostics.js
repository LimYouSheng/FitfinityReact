// Local, opt-in lifecycle evidence. Never record routes, identities, payloads or credentials.
const key = 'fitfinity.return-diagnostics'
const lifetime = 24 * 60 * 60 * 1000
const page = globalThis.crypto?.randomUUID?.() ?? String(Date.now())
let recording = false
let shimmerObserver

// Record the appearance of a visible placeholder once per group. Never store
// the label, route, data or DOM. Leave no observer running outside opt-in.
function observeShimmers() {
  if (!recording || shimmerObserver || !document.body) return
  let showing = false
  shimmerObserver = new MutationObserver(() => {
    if (!recording) return
    const visible = !document.hidden && [...document.querySelectorAll('.resource-loading-bar')].some(node => node.getClientRects().length)
    if (visible && !showing) recordReturnEvent('shimmer-visible')
    showing = visible
  })
  shimmerObserver.observe(document.body, { childList: true, subtree: true })
}
function stopObserving() {
  shimmerObserver?.disconnect()
  shimmerObserver = undefined
}
let counters = { hit: 0, miss: 0 }
function read() {
  try {
    const value = JSON.parse(localStorage.getItem(key))
    if (value?.until > Date.now() && Array.isArray(value.rows)) return value
    localStorage.removeItem(key)
  } catch { /* Diagnostics must not interrupt the app when storage is unavailable. */ }
  return { until: 0, rows: [] }
}
function save(value) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true } catch { return false }
}
export function readReturnDiagnostics() { return read() }
export function recordReturnEvent(event, duration) {
  if (!recording) return
  const value = read()
  if (!value.until) { recording = false; stopObserving(); return }
  const row = { at: new Date().toISOString(), page, event, ...counters }
  if (Number.isFinite(duration)) row.durationMs = Math.round(duration)
  value.rows.push(row)
  value.rows = value.rows.slice(-100)
  save(value)
}
export function countReturnCache(hit) { if (recording) counters[hit ? 'hit' : 'miss']++ }
function boot(event = 'page-start') {
  recordReturnEvent(event)
  recordReturnEvent(document.wasDiscarded === true ? 'discarded:true' : document.wasDiscarded === false ? 'discarded:false' : 'discarded:unsupported')
  const type = performance.getEntriesByType?.('navigation')?.[0]?.type
  recordReturnEvent(['navigate', 'reload', 'back_forward'].includes(type) ? `navigation:${type}` : 'navigation:unknown')
}
export function enableReturnDiagnostics() {
  if (!save({ until: Date.now() + lifetime, rows: [] })) return false
  recording = true
  observeShimmers()
  counters = { hit: 0, miss: 0 }
  boot('recording-start')
  return true
}
export function clearReturnDiagnostics() {
  recording = false
  stopObserving()
  try { localStorage.removeItem(key) } catch { /* Storage may be disabled. */ }
}
export function startReturnDiagnostics() {
  recording = Boolean(read().until)
  observeShimmers()
  boot()
  const visibility = () => recordReturnEvent(document.hidden ? 'hidden' : 'visible')
  const hide = event => recordReturnEvent(event.persisted ? 'pagehide:cached' : 'pagehide')
  const show = event => recordReturnEvent(event.persisted ? 'pageshow:restored' : 'pageshow')
  const focus = () => recordReturnEvent('focus')
  document.addEventListener('visibilitychange', visibility)
  window.addEventListener('pagehide', hide)
  window.addEventListener('pageshow', show)
  window.addEventListener('focus', focus)
  return () => {
    stopObserving()
    document.removeEventListener('visibilitychange', visibility)
    window.removeEventListener('pagehide', hide)
    window.removeEventListener('pageshow', show)
    window.removeEventListener('focus', focus)
  }
}
